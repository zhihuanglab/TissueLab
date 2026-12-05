import { CHILD_TO_PARENT, panelMap } from "@/constants/workflow.constants"
import type { WorkflowPanel } from "@/store/slices/chat/workflowSlice"
import { getZarrStructure, type ZarrObject, type ZarrStructure } from "@/services/data.service"
import { isNodeInstalled, isRegistryLive, liveRegistryHas } from "@/utils/agent/graph/constants"

type PrereqNode = { modelId?: string }

const PREREQ_OUTPUT_GROUP: Record<string, string> = {
  MuskEmbedding: "Patch-Segmentation",
  HOptimusEmbedding: "Patch-Segmentation",
  VirchowEmbedding: "Patch-Segmentation",
  MuskClassification: "Patch-Classification",
  CellCast: "Cell-Segmentation",
  StarDist: "Cell-Segmentation",
  Cytoformer: "Cell-Segmentation",
  NuClass: "Cell-Classification",
  CytoformerClassification: "Cell-Classification",
}

// Cytoformer's own reuse check is stricter (hasCytoformerEmbeddings); every
// other Cell-Segmentation producer just needs the embeddings array present.
const PREREQ_OUTPUT_REQUIRED_ARRAYS: Record<string, string[]> = {
  "Cell-Segmentation": ["embeddings"],
  "Patch-Segmentation": ["embeddings"],
  "Cell-Classification": ["class_indices"],
  "Patch-Classification": ["class_indices"],
}

function findZarrObject(root: ZarrObject | undefined, path: string): ZarrObject | undefined {
  const target = path.replace(/^\/+/, "").toLowerCase()
  const visit = (node: ZarrObject | undefined): ZarrObject | undefined => {
    if (!node) return undefined
    if ((node.full_path || node.name).replace(/^\/+/, "").toLowerCase() === target) return node
    for (const child of node.children ?? []) {
      const match = visit(child)
      if (match) return match
    }
    return undefined
  }
  return visit(root)
}

/**
 * `/data/v1/structure` wraps every zarr attribute as `{ value, dtype, shape }`
 * (ZarrFileHandler._get_attributes). Read through the envelope, but accept a
 * bare value too so a plain attrs map keeps working.
 */
function zarrAttrValue(attrs: Record<string, unknown> | undefined, key: string): unknown {
  const raw = attrs?.[key]
  if (raw && typeof raw === "object" && !Array.isArray(raw) && "value" in (raw as object)) {
    return (raw as { value?: unknown }).value
  }
  return raw
}

/**
 * Cell-Segmentation/embeddings is a slot shared by every segmentation node, so
 * look at who wrote it. The whole `embedding_*` contract is checked, not just
 * the model name: it has to agree with the backend's stage bar (tasks.py
 * `_compute_stage_progress_for_node`, same conditions), and the classification
 * tasknode only validates width + centroid count — so an older, L2-normalized
 * store would sail past it and hand the per-organ head features it was never
 * trained on. `embedding_norm=feat_norm` is exactly the marker for that.
 */
export function hasCytoformerEmbeddings(structure: ZarrStructure | undefined): boolean {
  const dataset = findZarrObject(structure?.root, "Cell-Segmentation/embeddings")
  if (!dataset) return false
  const shape = dataset.shape
  if (!Array.isArray(shape) || shape.length !== 2 || shape[0] <= 0 || shape[1] !== 1536) return false
  const centroids = findZarrObject(structure?.root, "Cell-Segmentation/centroids")?.shape
  if (!Array.isArray(centroids) || centroids[0] !== shape[0]) return false
  const attrs = dataset.attributes
  const str = (key: string) => String(zarrAttrValue(attrs, key) ?? "").trim().toLowerCase()
  return (
    str("embedding_model") === "cytoformer" &&
    str("embedding_backbone") === "h-optimus-0" &&
    Number(zarrAttrValue(attrs, "embedding_dim")) === 1536 &&
    str("embedding_norm") === "feat_norm"
  )
}

/**
 * NuClass-space embeddings: the PLIP 768-d vectors StarDist / CellCast /
 * InstanSeg write (no `embedding_*` attrs). Only these make NuClass the right
 * classifier; anything else (no store, Cytoformer, legacy UNI2 1536-d) goes to
 * Cytoformer.
 */
export function hasNuClassEmbeddings(structure: ZarrStructure | undefined): boolean {
  const dataset = findZarrObject(structure?.root, "Cell-Segmentation/embeddings")
  if (!dataset) return false
  const shape = dataset.shape
  if (!Array.isArray(shape) || shape.length !== 2 || shape[0] <= 0 || shape[1] !== 768) return false
  const centroids = findZarrObject(structure?.root, "Cell-Segmentation/centroids")?.shape
  if (!Array.isArray(centroids) || centroids[0] !== shape[0]) return false
  const model = String(zarrAttrValue(dataset.attributes, "embedding_model") ?? "").trim().toLowerCase()
  return model !== "cytoformer"
}

/**
 * Patch-Segmentation/embeddings is one slot shared by every patch embedding
 * node, and the feature width is the only thing that identifies the producer
 * (MUSK 1024, H-optimus-0 1536, Virchow 2560 — the embedding tasknodes use the
 * same rule to decide whether to reuse the store). A classifier handed another
 * model's width raises "requires [N, D] embeddings", so "Run all" must re-run
 * the embedding step unless the width already matches.
 */
const PATCH_EMBEDDING_DIM: Record<string, number> = {
  MuskEmbedding: 1024,
  HOptimusEmbedding: 1536,
  VirchowEmbedding: 2560,
}

export function hasPatchEmbeddingsFor(structure: ZarrStructure | undefined, embeddingModelId: string): boolean {
  const dim = PATCH_EMBEDDING_DIM[embeddingModelId]
  if (!dim) return false
  const dataset = findZarrObject(structure?.root, "Patch-Segmentation/embeddings")
  if (!dataset) return false
  const shape = dataset.shape
  return Array.isArray(shape) && shape.length === 2 && shape[0] > 0 && shape[1] === dim
}

/** StarDist / CellCast / InstanSeg all write the 768-d NuClass-space embeddings. */
const NUCLASS_SPACE_SEG_NODES = new Set(["CellCast", "StarDist", "InstanSegNode"])

/** Whether the graph already has a node writing what `pType` would: StarDist
 *  before NuClass does CellCast's job, so CellCast is not added (and need not
 *  be installed). */
function graphCoversPrereq(pType: string, presentTypes: Set<string>): boolean {
  if (presentTypes.has(pType)) return true
  if (!NUCLASS_SPACE_SEG_NODES.has(pType)) return false
  return Array.from(NUCLASS_SPACE_SEG_NODES).some((t) => presentTypes.has(t))
}

/**
 * The node to run for a synthesized `pType` step. NuClass's prerequisite is
 * CellCast, which not every edition ships (the open one has none); any
 * NuClass-space segmentation node writes the same embeddings, so when the
 * service says CellCast is not installed, take one that is (StarDist first).
 * With none installed, name one the service lists, so the run fails on a node
 * the user can install. Before the service's registry is loaded: `pType`.
 */
export function resolvePrereqNode(pType: string): string {
  if (!NUCLASS_SPACE_SEG_NODES.has(pType) || !isRegistryLive() || isNodeInstalled(pType)) return pType
  const preferred = [pType, "StarDist", "CellCast", "InstanSegNode"]
  return preferred.find(isNodeInstalled) ?? preferred.find(liveRegistryHas) ?? pType
}

function synthesizeDefaultPanelByKey(panelKey: string): WorkflowPanel | null {
  const cfg = panelMap[panelKey]
  if (!cfg) return null
  return {
    id: `synth-${panelKey}-${Date.now()}`,
    title: cfg.title,
    type: cfg.defaultType,
    progress: 0,
    content: cfg.defaultContent.map((item) => ({ ...item, value: item.value })),
    ui: null,
    stepName: panelKey,
  }
}

/**
 * Prepend missing prerequisite backend steps. Walk CHILD_TO_PARENT; if an
 * upstream step is neither present nor already in `zarrPath`, synthesize it.
 * Shared by the graph Run button, Pipeline "Run all", and workflow batch runs.
 */
export async function augmentPanelsWithPrereqs(
  orderedGraphNodes: PrereqNode[],
  basePanels: WorkflowPanel[],
  baseTaskDeps: Record<string, string[]> | undefined,
  zarrPath: string,
  structure?: ZarrStructure,
): Promise<{ panelsToRun: WorkflowPanel[]; taskDeps: Record<string, string[]> | undefined }> {
  const presentTypes = new Set(orderedGraphNodes.map((n) => n.modelId).filter(Boolean) as string[])
  const existingPaths = new Set<string>()
  let hasReusableCytoformerEmbeddings = false
  let hasReusableNuClassEmbeddings = false
  let resolvedStructure: ZarrStructure | undefined
  try {
    const resolved = structure ?? (await getZarrStructure(zarrPath, "/", true, 2))
    resolvedStructure = resolved
    hasReusableCytoformerEmbeddings = hasCytoformerEmbeddings(resolved)
    hasReusableNuClassEmbeddings = hasNuClassEmbeddings(resolved)
    const walk = (obj: ZarrStructure["root"] | undefined, parentPath = "") => {
      if (!obj || typeof obj !== "object") return
      const children = Array.isArray(obj.children) ? obj.children : []
      for (const child of children) {
        const name = typeof child?.name === "string" ? child.name : ""
        const fullPath =
          typeof child?.full_path === "string"
            ? child.full_path
            : parentPath
              ? `${parentPath}/${name}`
              : name
        if (fullPath) {
          existingPaths.add(fullPath.toLowerCase())
        }
        walk(child, fullPath)
      }
    }
    walk(resolved.root, "")
  } catch {
    /* can't read the structure → prepend every missing prereq to be safe */
  }

  const outputGroupHasData = (group: string, modelType: string): boolean => {
    const g = group.toLowerCase()
    // Shared embedding slots: "the array exists" is not enough, it has to be
    // the right producer's, or the downstream classifier rejects its width.
    if (modelType === "Cytoformer") {
      return hasReusableCytoformerEmbeddings
    }
    if (NUCLASS_SPACE_SEG_NODES.has(modelType)) {
      return hasReusableNuClassEmbeddings
    }
    if (PATCH_EMBEDDING_DIM[modelType]) {
      return hasPatchEmbeddingsFor(resolvedStructure, modelType)
    }
    const required = PREREQ_OUTPUT_REQUIRED_ARRAYS[group]
    if (!required || required.length === 0) {
      return Array.from(existingPaths).some((p) => p === g || p.endsWith(`/${g}`))
    }
    return required.every((arr) =>
      Array.from(existingPaths).some((p) => p.includes(`${g}/${arr.toLowerCase()}`)),
    )
  }

  const synthByType = new Map<string, WorkflowPanel>()
  const prereqDeps: Record<string, string[]> = {}
  // Synthesized step at the top of a node's chain → that node. It takes over the
  // node's graph predecessors: CellposeSAM → NuClass becomes CellposeSAM →
  // CellCast → NuClass, so CellCast reuses CellposeSAM's cells.
  const chainTopFor = new Map<string, string>()
  const addPrereqDep = (child: string, on: string) => {
    if (!prereqDeps[child]) prereqDeps[child] = []
    if (!prereqDeps[child].includes(on)) prereqDeps[child].push(on)
  }
  for (const node of orderedGraphNodes) {
    const childType = node.modelId
    if (!childType) continue
    let lastRunning = childType
    let cur = childType
    const walked = new Set<string>([childType])
    while (true) {
      const parent = CHILD_TO_PARENT[cur]
      if (!parent || walked.has(parent.parentType)) break
      walked.add(parent.parentType)
      const pType = parent.parentType
      if (graphCoversPrereq(pType, presentTypes)) break
      const outGroup = PREREQ_OUTPUT_GROUP[pType]
      const outExists = !!(outGroup && outputGroupHasData(outGroup, pType))
      if (!outExists) {
        const runType = resolvePrereqNode(pType)
        if (!synthByType.has(runType)) {
          const synth = synthesizeDefaultPanelByKey(parent.parentPanelKey)
          if (synth) {
            synth.type = runType
            synthByType.set(runType, synth)
          }
        }
        if (synthByType.has(runType)) {
          addPrereqDep(lastRunning, runType)
          lastRunning = runType
        }
      }
      cur = pType
    }
    if (lastRunning !== childType && !chainTopFor.has(lastRunning)) chainTopFor.set(lastRunning, childType)
  }

  if (synthByType.size === 0) return { panelsToRun: basePanels, taskDeps: baseTaskDeps }

  const panels = [...synthByType.values(), ...basePanels]
  if (!baseTaskDeps) return { panelsToRun: orderPanelsByDeps(panels, prereqDeps), taskDeps: baseTaskDeps }

  const merged: Record<string, string[]> = { ...baseTaskDeps }
  for (const t of synthByType.keys()) if (!merged[t]) merged[t] = []
  for (const [k, v] of Object.entries(prereqDeps)) {
    merged[k] = Array.from(new Set([...(merged[k] || []), ...v]))
  }
  for (const [top, child] of chainTopFor) {
    const inherited = (baseTaskDeps[child] || []).filter((d) => !synthByType.has(d))
    merged[top] = Array.from(new Set([...(merged[top] || []), ...inherited]))
  }
  return { panelsToRun: orderPanelsByDeps(panels, merged), taskDeps: merged }
}

/** Stable dependency order: a step comes after every step it depends on
 *  (steps are numbered in this order). Cycles keep their given order. */
function orderPanelsByDeps(panels: WorkflowPanel[], deps: Record<string, string[]>): WorkflowPanel[] {
  const types = new Set(panels.map((p) => p.type))
  const placedTypes = new Set<string>()
  const remaining = [...panels]
  const out: WorkflowPanel[] = []
  while (remaining.length > 0) {
    const idx = remaining.findIndex((p) =>
      (deps[p.type] || []).every((d) => d === p.type || !types.has(d) || placedTypes.has(d)),
    )
    const [next] = remaining.splice(idx === -1 ? 0 : idx, 1)
    out.push(next)
    // A type is placed once its last panel is (duplicates are deduped server-side).
    if (!remaining.some((p) => p.type === next.type)) placedTypes.add(next.type)
  }
  return out
}
