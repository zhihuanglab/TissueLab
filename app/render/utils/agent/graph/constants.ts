import modelRegistryFallback from "@/constants/modelRegistryFallback.json"
import type { CommunityClassifierOption } from "@/types/graph.types"

/** Cell / nuclei segmentation nodes: SSE `node_progress` 0–100 → first 50% segmentation, second 50% embedding. */
const CELL_SEG_PIPELINE_SUBSTAGES: Array<{
  key: string
  label: string
  description?: string
  preProcessed?: boolean
  rerunnable?: boolean
  autoRunNext?: boolean
}> = [
  {
    key: "segmentation",
    label: "Segmentation",
    description: "Segmentation phase (first half of overall progress).",
  },
  {
    key: "embedding",
    label: "Embedding",
    description: "Embedding phase (second half of overall progress).",
  },
]

/**
 * Models composed of multiple sequential stages. Each stage renders its own progress bar,
 * and steps marked rerunnable get a Re-run button in the configuration view. When a stage is
 * marked autoRunNext the runner immediately fires the following stage on completion.
 */
export const MODEL_SUBSTAGES: Record<
  string,
  Array<{
    key: string
    label: string
    description?: string
    preProcessed?: boolean
    rerunnable?: boolean
    autoRunNext?: boolean
  }>
> = {
  NuClass: [
    {
      key: "segmentation",
      label: "Cell Segmentation",
      description: "Detect every nucleus / cell. Pre-computed once per slide.",
      preProcessed: true,
    },
    {
      key: "embedding",
      label: "Embedding",
      description: "Compute per-cell feature embeddings. Pre-computed once per slide.",
      preProcessed: true,
    },
    {
      key: "classification",
      label: "NuClass",
      description: "Assign each cell a class. Re-run any time you update labels or class definitions.",
      rerunnable: true,
    },
  ],
  // Same 3-bar pipeline as NuClass; the only difference is the organ input.
  CytoformerClassification: [
    {
      key: "segmentation",
      label: "Cell Segmentation",
      description: "Detect every nucleus / cell (Cytoformer seg). Pre-computed once per slide.",
      preProcessed: true,
    },
    {
      key: "embedding",
      label: "Embedding",
      description: "H-optimus-0 per-cell embeddings [N,1536]. Pre-computed once per slide.",
      preProcessed: true,
    },
    {
      key: "classification",
      label: "Cytoformer Classification",
      description: "Select an organ to pick the zero-shot head. Re-run any time you update labels or class definitions.",
      rerunnable: true,
    },
  ],
  MuskClassification: [
    {
      key: "embedding",
      label: "Embedding",
      description: "MUSK patch embeddings in Patch-Segmentation. Pre-computed once per slide (run Patch Embedding node first).",
      preProcessed: true,
    },
    {
      key: "classification",
      label: "MUSK Classification",
      description: "Assign each patch a class. Re-run any time you update labels or class definitions.",
      rerunnable: true,
    },
  ],
  MuskEmbedding: [
    {
      key: "embedding",
      label: "Patch embedding",
      description: "Compute MUSK patch embeddings and store under Patch-Segmentation.",
      rerunnable: true,
    },
  ],
  // H-optimus-0 — same patch embedding/classification UI as MUSK (1536-d).
  HOptimusClassification: [
    {
      key: "embedding",
      label: "Embedding",
      description: "H-optimus-0 patch embeddings in Patch-Segmentation. Pre-computed once per slide (run Patch Embedding node first).",
      preProcessed: true,
    },
    {
      key: "classification",
      label: "H-optimus-0 Classification",
      description: "Assign each patch a class. Re-run any time you update labels or class definitions.",
      rerunnable: true,
    },
  ],
  HOptimusEmbedding: [
    {
      key: "embedding",
      label: "Patch embedding",
      description: "Compute H-optimus-0 patch embeddings and store under Patch-Segmentation.",
      rerunnable: true,
    },
  ],
  // Virchow — same patch embedding/classification UI as MUSK (2560-d).
  VirchowClassification: [
    {
      key: "embedding",
      label: "Embedding",
      description: "Virchow patch embeddings in Patch-Segmentation. Pre-computed once per slide (run Patch Embedding node first).",
      preProcessed: true,
    },
    {
      key: "classification",
      label: "Virchow Classification",
      description: "Assign each patch a class. Re-run any time you update labels or class definitions.",
      rerunnable: true,
    },
  ],
  VirchowEmbedding: [
    {
      key: "embedding",
      label: "Patch embedding",
      description: "Compute Virchow patch embeddings and store under Patch-Segmentation.",
      rerunnable: true,
    },
  ],
  VISTA: [
    {
      key: "embedding",
      label: "Patch embedding",
      description: "MUSK patch embeddings in Patch-Segmentation. Pre-computed once per slide (run Patch Embedding first).",
      preProcessed: true,
    },
    {
      key: "classification",
      label: "Patch Classification",
      description: "Assign each patch a tissue class. Pre-computed (run Patch Classification first).",
      preProcessed: true,
    },
    {
      key: "segmentation",
      label: "VISTA Tissue Segmentation",
      description: "Connect classified patches into dense tissue masks. Re-run any time you change classes/colors.",
      rerunnable: true,
    },
  ],
  StarDist: CELL_SEG_PIPELINE_SUBSTAGES,
  InstanSegNode: CELL_SEG_PIPELINE_SUBSTAGES,
  CellCast: CELL_SEG_PIPELINE_SUBSTAGES,
}

/**
 * Multi-stage models whose runtime bars must start from the template at 0%
 * (saved `subStages` often still show 100% from a prior run).
 */
export const RUNTIME_SUBSTAGE_FROM_TEMPLATE_IDS = new Set<string>(Object.keys(MODEL_SUBSTAGES))

/** Models that benefit from active learning loops — get a wider card with an AL trigger button.
 *  NucleiClassify / TissueClassify come from the registry; VISTA is TissueSeg but still AL. */
export const ACTIVE_LEARNING_MODEL_IDS = new Set<string>(["VISTA"])

export const NODE_W = 140
export const NODE_W_WIDE = 196
export const NODE_W_MAX = 300
/** Slightly wider/taller than default so status text (e.g. “Running…”) fits on the canvas card. */
export const NODE_W_CODING = 176
export const NODE_H = 64
export const NODE_H_CODING = 72
export const TERMINAL_SIZE = 56

export const CODING_GRAPH_MODEL_ID = "GPT-4o Agent"

export const PROGRESS_BAR_H = 18

export const START_NODE_ID = "__start__"
export const END_NODE_ID = "__end__"

export type RegistryNodeMeta = {
  displayName?: string
  description?: string
  icon?: string
  factory?: string
  panel?: Array<{
    key: string
    type: string
    value?: unknown
    label?: string
    placeholder?: string
    readOnly?: boolean
  }>
  /** Set by the service once the node is installed (env, service path, port). */
  runtime?: unknown
}

type RegistrySnapshot = {
  nodes?: Record<string, RegistryNodeMeta>
  category_map?: Record<string, string[]>
  category_display_names?: Record<string, string>
}

/**
 * The model registry as the frontend sees it. Seeded from the bundled snapshot
 * (modelRegistryFallback.json) for the first render, then overlaid in place with
 * the service's live registry (`applyRegistrySnapshot`), which wins for every node
 * it lists. Every importer holds these same objects, so a node registered at
 * runtime (e.g. CellposeSAM, a custom node) is known everywhere once it is in.
 */
export const registryNodes: Record<string, RegistryNodeMeta> = {
  ...(modelRegistryFallback.nodes as Record<string, RegistryNodeMeta>),
}
export const registryCategoryNames: Record<string, string> = {
  ...(modelRegistryFallback.category_display_names as Record<string, string>),
}

/** Same node names as backend `node_status` / `stage_progress`; values are grouped per registry category (not factory strings). */
export const registryCategoryMap: Record<string, string[]> = {
  ...((modelRegistryFallback as { category_map?: Record<string, string[]> }).category_map ?? {}),
}

/** True for ANY cell-segmentation node (registry factory "NucleiSeg") — StarDist,
 *  InstanSeg, CellCast, Cytoformer, and any future one. Seg-node UI/logic keys off the
 *  FACTORY, not a hardcoded modelId list, so every cell-seg model is treated identically. */
export const isCellSegModelId = (modelId?: string | null): boolean =>
  !!modelId && registryNodes[modelId]?.factory === "NucleiSeg"

/** NuClass + CytoformerClassification. Factory matches the cell-classifier pipeline. */
export const isNucleiClassifyModelId = (modelId?: string | null): boolean =>
  !!modelId && registryNodes[modelId]?.factory === "NucleiClassify"

/** Pathology patch classifiers (MUSK / H-optimus-0 / Virchow).
 *  Factory "TissueClassify" also contains radiology (BiomedParse, TotalSegmentator);
 *  those have no patch substages and must not use the .tlcls / patch-overlay path. */
export const isTissueClassifyModelId = (modelId?: string | null): boolean =>
  !!modelId &&
  registryNodes[modelId]?.factory === "TissueClassify" &&
  !!MODEL_SUBSTAGES[modelId]

const derivedSubstages = new Set<string>()

/** Substage bars and active learning, computed from the registry. */
function deriveFromRegistry() {
  for (const id of derivedSubstages) {
    delete MODEL_SUBSTAGES[id]
    RUNTIME_SUBSTAGE_FROM_TEMPLATE_IDS.delete(id)
  }
  derivedSubstages.clear()
  for (const [id, meta] of Object.entries(registryNodes)) {
    // Every cell-segmentation node shares the same two-bar substage pipeline
    // (segmentation + embedding): a new seg model shows the identical bars
    // without editing MODEL_SUBSTAGES.
    if (meta?.factory === "NucleiSeg" && !MODEL_SUBSTAGES[id]) {
      MODEL_SUBSTAGES[id] = CELL_SEG_PIPELINE_SUBSTAGES
      RUNTIME_SUBSTAGE_FROM_TEMPLATE_IDS.add(id)
      derivedSubstages.add(id)
    }
    if (isNucleiClassifyModelId(id) || isTissueClassifyModelId(id)) {
      ACTIVE_LEARNING_MODEL_IDS.add(id)
    }
  }
}

const registryListeners = new Set<() => void>()
let registryVersion = 0

/** Bumped on every applied snapshot (for `useSyncExternalStore`). */
export const getRegistryVersion = () => registryVersion
export const subscribeRegistry = (listener: () => void) => {
  registryListeners.add(listener)
  return () => {
    registryListeners.delete(listener)
  }
}

const bundledNodes = modelRegistryFallback.nodes as Record<string, RegistryNodeMeta>
const bundledCategoryMap = (modelRegistryFallback as { category_map?: Record<string, string[]> }).category_map ?? {}
const bundledCategoryNames = modelRegistryFallback.category_display_names as Record<string, string>

const replaceContents = <T,>(target: Record<string, T>, next: Record<string, T>) => {
  for (const key of Object.keys(target)) delete target[key]
  Object.assign(target, next)
}

type PanelField = NonNullable<RegistryNodeMeta["panel"]>[number] & { options?: unknown; ask?: unknown }

/** The live entry, with the select `options` / agent `ask` of its fields taken
 *  from the bundled entry where the server's has none. */
function overlayNode(live: RegistryNodeMeta, bundled: RegistryNodeMeta | undefined): RegistryNodeMeta {
  if (!bundled?.panel || !Array.isArray(live.panel)) return bundled ? { ...bundled, ...live } : live
  const bundledFields = new Map((bundled.panel as PanelField[]).map((f) => [f.key, f]))
  const panel = (live.panel as PanelField[]).map((field) => {
    const known = bundledFields.get(field.key)
    if (!known) return field
    return {
      ...field,
      ...(field.options === undefined && known.options !== undefined ? { options: known.options } : {}),
      ...(field.ask === undefined && known.ask !== undefined ? { ask: known.ask } : {}),
    }
  })
  return { ...bundled, ...live, panel }
}

/** Nodes the service listed in its last snapshot (the bundled snapshot also
 *  holds nodes this edition does not ship, e.g. CellCast in the open edition). */
const liveNodeIds = new Set<string>()

/** Whether the service's registry has been loaded (else only the bundled one is known). */
export const isRegistryLive = () => registryVersion > 0

/** Whether the service lists `id` (installed or not). */
export const liveRegistryHas = (id: string) => liveNodeIds.has(id)

/** Whether the service lists `id` as installed (it carries a runtime). */
export const isNodeInstalled = (id: string) => liveNodeIds.has(id) && !!registryNodes[id]?.runtime

/** Apply the service's registry (list_nodes_extended payload). Nodes and
 *  categories it lists win; the bundled snapshot keeps the ones it does not list.
 *  A payload without nodes (error envelope, offline stub) is ignored. */
export function applyRegistrySnapshot(snapshot: RegistrySnapshot | null | undefined): boolean {
  const nodes = snapshot?.nodes
  if (!nodes || typeof nodes !== "object" || Object.keys(nodes).length === 0) return false
  const merged: Record<string, RegistryNodeMeta> = { ...bundledNodes }
  for (const [id, meta] of Object.entries(nodes)) {
    if (meta && typeof meta === "object") merged[id] = overlayNode(meta, bundledNodes[id])
  }
  replaceContents(registryNodes, merged)
  liveNodeIds.clear()
  for (const id of Object.keys(nodes)) liveNodeIds.add(id)
  const categories = snapshot.category_map && typeof snapshot.category_map === "object" ? snapshot.category_map : {}
  replaceContents(registryCategoryMap, { ...bundledCategoryMap, ...categories })
  const names =
    snapshot.category_display_names && typeof snapshot.category_display_names === "object"
      ? snapshot.category_display_names
      : {}
  replaceContents(registryCategoryNames, { ...bundledCategoryNames, ...names })
  deriveFromRegistry()
  registryVersion += 1
  for (const listener of Array.from(registryListeners)) listener()
  return true
}

deriveFromRegistry()

// Community classifiers shown in the Load Classifier dialog while offline.
export const COMMUNITY_CLASSIFIERS_FALLBACK: CommunityClassifierOption[] = [
  {
    id: "comm-clf-tumor-lymph",
    name: "Tumor vs Lymphocyte (Pan-cancer)",
    description: "Per-cell classifier distinguishing tumor cells from lymphocytes across pan-cancer H&E.",
    author: "TissueLab Team",
    modelId: "NuClass",
    tags: ["pathology", "nuclei", "tumor"],
  },
  {
    id: "comm-clf-her2-patch",
    name: "HER2 Status — Patch (BRCA)",
    description: "Patch-level HER2 IHC scoring across 4 classes, trained on BRCA cases.",
    author: "TissueLab Team",
    modelId: "MuskClassification",
    tags: ["pathology", "her2", "patch"],
  },
  {
    id: "comm-clf-vista-prostate",
    name: "VISTA — Prostate gland boundaries",
    description: "VISTA-PATH model fine-tuned to delineate prostate gland boundaries.",
    author: "Demo User",
    modelId: "VISTA",
    tags: ["pathology", "prostate", "vista"],
  },
  {
    id: "comm-clf-nuclei-breast",
    name: "Breast — Nuclei subtype panel",
    description: "5-class per-cell classifier for breast tumor microenvironment review.",
    author: "Demo User",
    modelId: "NuClass",
    tags: ["pathology", "breast", "nuclei"],
  },
]

export const SAVED_CLASSIFIERS_KEY = "tl.workflowGraph.classifiers.saved"
