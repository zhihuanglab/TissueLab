/**
 * Download every `community:<id>` classifier referenced by a workflow's
 * panel states and rewrite the panels in place to point at the freshly
 * written local copies. Pure utility — no React hooks, no Redux, no
 * viewer state — so it can be called from Cohort Analysis as well as
 * from the Image Viewer's WorkflowGraph (the Image Viewer keeps its
 * own resolver for now because it threads in viewer-specific toasts /
 * loading modals; behaviour matches one-to-one).
 *
 * Caller hands in:
 *   - panelStates + nodes from the chosen workflow
 *   - the destination folder where `.tlcls` files should land
 *
 * Returns the rewritten panel states plus counts so the caller can
 * tell the user "downloaded 3/4 classifiers — one failed". On
 * complete failure the original panel states are returned untouched
 * so the caller can decide to block the run or proceed with whatever
 * still resolves.
 */

import type { GraphNode } from "@/types/graph.types"
import type { WorkflowPanel } from "@/store/slices/chat/workflowSlice"
import {
  extractClassifierPathRefs,
  rewriteCommunityRefsToLocalPaths,
  rewriteLoadedClassifierRefsToLocalInNodes,
} from "@/utils/agent/workflow/publishScan"
import { saveCommunityClassifier } from "@/utils/agent/workflow/saveCommunityClassifier"

export interface ResolveCommunityClassifiersOptions {
  panelStates: Record<string, WorkflowPanel>
  nodes: GraphNode[]
  /** Folder where downloaded `.tlcls` files are written. Storage-relative
   *  (`samples/...`) or absolute — same rules as the seg classifier
   *  API expects. The function joins `<folder>/<file>` itself. */
  destinationFolder: string
  /** When true, paths sent to the seg API are normalized via
   *  `normalizePathForSegClassifierApi` (web-mode convention). Defaults
   *  to true when `window.electron` is absent so the browser build
   *  works out of the box. */
  isWebMode?: boolean
  onProgress?: (done: number, total: number) => void
}

export interface ResolveCommunityClassifiersResult {
  /** Rewritten panel states — same identity as input when no refs were
   *  rewritten (zero matches or every download failed). */
  panelStates: Record<string, WorkflowPanel>
  /** Rewritten nodes — `loadedClassifier.path` updated to point at the
   *  freshly-downloaded UUID local copies so the audit snapshot matches
   *  what's on disk. Same identity as input when nothing was rewritten. */
  nodes: GraphNode[]
  /** Unique community refs successfully downloaded + rewritten. */
  downloaded: number
  /** Refs that errored. These are NOT rewritten and remain as
   *  `community:<id>` literals in the returned panel states. */
  failed: number
  /** Total unique community refs the function tried to resolve. */
  totalRefs: number
  /** Per-communityId failure messages, for surfacing in toasts. */
  errors: Record<string, string>
}

function detectWebMode(explicit?: boolean): boolean {
  if (typeof explicit === "boolean") return explicit
  if (typeof window === "undefined") return true
  return !(window as any).electron
}

export async function resolveCommunityClassifiers(
  opts: ResolveCommunityClassifiersOptions,
): Promise<ResolveCommunityClassifiersResult> {
  const refs = extractClassifierPathRefs(opts.panelStates, opts.nodes || [])

  // Unique refs by raw path — the same shared classifier referenced by
  // multiple nodes should only download once.
  const refPathToId = new Map<string, string>()
  for (const r of refs) {
    if (r.kind !== "community" || !r.communityId) continue
    if (!refPathToId.has(r.path)) refPathToId.set(r.path, r.communityId)
  }
  const totalRefs = refPathToId.size
  if (totalRefs === 0) {
    return {
      panelStates: opts.panelStates,
      nodes: opts.nodes,
      downloaded: 0,
      failed: 0,
      totalRefs: 0,
      errors: {},
    }
  }

  const webMode = detectWebMode(opts.isWebMode)
  const errors: Record<string, string> = {}
  const refPathToLocalPath = new Map<string, string>()

  let done = 0
  for (const [refPath, communityId] of refPathToId.entries()) {
    done += 1
    opts.onProgress?.(done, totalRefs)
    try {
      // Cloud filename wins (legacy responses without file_name fall back
      // to `<communityId>.tlcls`). Never overwrites a same-named file (it
      // may have been trained into): the same bytes are reused, else the
      // service saves "name(N)". Its returned path is the one to use.
      const destFull = await saveCommunityClassifier({
        id: communityId,
        folder: opts.destinationFolder,
        isWebMode: webMode,
      })
      refPathToLocalPath.set(refPath, destFull)
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      errors[communityId] = message
    }
  }

  if (refPathToLocalPath.size === 0) {
    return {
      panelStates: opts.panelStates,
      nodes: opts.nodes,
      downloaded: 0,
      failed: totalRefs,
      totalRefs,
      errors,
    }
  }

  const rewritten = rewriteCommunityRefsToLocalPaths(
    opts.panelStates,
    refPathToLocalPath,
  ) as unknown as Record<string, WorkflowPanel>
  const rewrittenNodes = rewriteLoadedClassifierRefsToLocalInNodes(
    opts.nodes,
    refPathToLocalPath,
  )

  return {
    panelStates: rewritten,
    nodes: rewrittenNodes,
    downloaded: refPathToLocalPath.size,
    failed: totalRefs - refPathToLocalPath.size,
    totalRefs,
    errors,
  }
}
