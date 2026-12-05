export { toWorkflowZarrPath as getDefaultOutputPath } from "@/utils/agent/workflow/pathNorm";
import { setIsGenerating as setIsChatGenerating } from "@/store/slices/chat/chatSlice";
import {
  clearWorkflowCompletionHints,
  resetWorkflowStatus,
  setIsRunning,
  setNodeProgress,
  setWorkflowCompletionHints,
} from "@/store/slices/chat/workflowSlice";
import { AppDispatch, store } from "@/store";
import eventBus from "@/utils/common/eventBus";
import { parseOvrClassifierPaths, withoutUnmarkedLoadedSaves, type OvrMarkedClass } from "@/utils/agent/workflow/panelContent";
import { isNegativeControl } from "@/utils/agent/patchClassification.utils";

/**
 * Resets workflow state and closes SSE connection before starting a new workflow.
 * Emits `close-sse-connection` so `useWorkflowRuntimeStatus` can drop the prior EventSource
 * before a new get_status stream is opened. Emit is synchronous — no macrotask delay needed.
 */
export const resetWorkflowBeforeStart = async (dispatch: AppDispatch): Promise<void> => {
  dispatch(resetWorkflowStatus());
  dispatch(setNodeProgress({}));
  eventBus.emit("close-sse-connection");
};

export type StartClassificationWorkflowOptions = {
  dispatch: AppDispatch;
  /** Graph-injected or hook `startWorkflow` (opens get_status SSE). */
  startWorkflow: (payload: Record<string, unknown>) => Promise<unknown>;
  payload: Record<string, unknown>;
  refreshTissuePatches: boolean;
  /** ClassificationPanel sets chat "generating" around the start POST; Graph auto-update does not. */
  trackChatGenerating?: boolean;
};

/**
 * Shared reset → hints → startWorkflow → cleanup for Cell/Tissue classification updates.
 * Does not build the payload (OvR / class_operations stay at the call site).
 */
export async function prepareAndStartClassificationWorkflow(
  options: StartClassificationWorkflowOptions
): Promise<void> {
  const {
    dispatch,
    startWorkflow,
    payload,
    refreshTissuePatches,
    trackChatGenerating = false,
  } = options;

  await resetWorkflowBeforeStart(dispatch);
  if (trackChatGenerating) {
    dispatch(setIsChatGenerating(true));
  }
  dispatch(setWorkflowCompletionHints({ refreshTissuePatches }));

  try {
    await startWorkflow(payload);
    if (trackChatGenerating) {
      dispatch(setIsChatGenerating(false));
    }
  } catch (error) {
    eventBus.emit("workflow-graph-run-aborted");
    if (trackChatGenerating) {
      dispatch(setIsChatGenerating(false));
    }
    dispatch(setIsRunning(false));
    dispatch(clearWorkflowCompletionHints());
    throw error;
  }
}

/** Pending rename/add ops from classification panels, for Graph-owned auto-update. */
export type PendingClassOperations = {
  renames: Array<{ from: string; to: string }>;
  adds: Array<{ name: string; color?: string }>;
};

type OpsProvider = () => PendingClassOperations;

let nucleiOpsProvider: OpsProvider | null = null;
let patchOpsProvider: OpsProvider | null = null;
let nucleiClear: (() => void) | null = null;
let patchClear: (() => void) | null = null;

export function registerNucleiClassOperationsBridge(
  provider: OpsProvider | null,
  clear?: (() => void) | null
): void {
  nucleiOpsProvider = provider;
  nucleiClear = clear ?? null;
}

export function registerPatchClassOperationsBridge(
  provider: OpsProvider | null,
  clear?: (() => void) | null
): void {
  patchOpsProvider = provider;
  patchClear = clear ?? null;
}

/** Normalize/filter pending rename+add ops (shared by panels and Graph auto-update). */
export function normalizePendingClassOperations(
  ops: PendingClassOperations | null | undefined
): PendingClassOperations | null {
  if (!ops) return null;
  const renames = (ops.renames || [])
    .map((op) => ({ from: String(op.from || "").trim(), to: String(op.to || "").trim() }))
    .filter((op) => op.from && op.to && op.from !== op.to);
  const adds = (ops.adds || [])
    .map((op) => ({ name: String(op.name || "").trim(), color: op.color }))
    .filter((op) => op.name);
  if (!renames.length && !adds.length) return null;
  return { renames, adds };
}

export function peekNucleiClassOperations(): PendingClassOperations | null {
  return normalizePendingClassOperations(nucleiOpsProvider?.() ?? null);
}

export function peekPatchClassOperations(): PendingClassOperations | null {
  return normalizePendingClassOperations(patchOpsProvider?.() ?? null);
}

/**
 * Which of the slide's listed tissue types stay when the server's patch
 * classifications do not list them. The server lists the last result's types
 * and a run lists every type marked "is X", so a type it leaves out stays only
 * while it is still the user's: added in the panel and not yet sent with a run
 * (its queued add, renames followed), or used by a "not X" mark. An earlier
 * result's unmarked types (a Breast type after a Colon run) go.
 */
export function keepsUnlistedPatchClass(
  negativeCounts: Record<string, number>,
  ops?: PendingClassOperations | null,
): (name: string) => boolean {
  if (ops === undefined) {
    // The queued adds live in the Patch panel. With it closed they cannot be
    // read, and a type added there may already have "is X" marks the server
    // does not report: keep the slide's local types rather than lose one.
    if (!patchOpsProvider) return () => true;
    ops = peekPatchClassOperations();
  }
  const added = new Set((ops?.adds ?? []).map((op) => op.name));
  // A queued add renamed in the panel before a run is still that add.
  for (let grew = added.size > 0; grew; ) {
    grew = false;
    for (const { from, to } of ops?.renames ?? []) {
      if (added.has(from) && !added.has(to)) {
        added.add(to);
        grew = true;
      }
    }
  }
  return (name: string) =>
    isNegativeControl(name) || (negativeCounts[name] ?? 0) > 0 || added.has(name);
}

export function clearNucleiClassOperations(): void {
  nucleiClear?.();
}

export function clearPatchClassOperations(): void {
  patchClear?.();
}

/** Minimal args for coalesced auto-update; Graph builds the full start payload. */
export type CoalescedWorkflowTriggerParams = {
  zarrPath: string;
  source?: string;
};

let pendingCoalescedNucleiClassification = false;
let pendingCoalescedPatchClassification = false;
let latestCoalescedNucleiGetParams: (() => CoalescedWorkflowTriggerParams | null) | null = null;
let latestCoalescedPatchGetParams: (() => CoalescedWorkflowTriggerParams | null) | null = null;
let coalescedWorkflowFollowupListenerInstalled = false;

function flushCoalescedWorkflowFollowupsAfterRun(): void {
  const st = store.getState();

  if (pendingCoalescedNucleiClassification) {
    pendingCoalescedNucleiClassification = false;
    if (st.workflow.updateAfterEveryAnnotation && st.annotations.nucleiClasses?.length) {
      const p = latestCoalescedNucleiGetParams?.();
      if (p?.zarrPath) {
        eventBus.emit("trigger-nuclei-update", {
          zarrPath: p.zarrPath,
          source: p.source ?? "coalesced-nuclei-follow-up",
          afterAnnotation: true,
        });
      }
    }
  }

  if (pendingCoalescedPatchClassification) {
    pendingCoalescedPatchClassification = false;
    if (st.workflow.updatePatchAfterEveryAnnotation) {
      const p = latestCoalescedPatchGetParams?.();
      if (p?.zarrPath) {
        eventBus.emit("trigger-patch-update", {
          zarrPath: p.zarrPath,
          source: p.source ?? "coalesced-patch-follow-up",
        });
      }
    }
  }
}

function ensureCoalescedWorkflowFollowupListener(): void {
  if (coalescedWorkflowFollowupListenerInstalled) return;
  coalescedWorkflowFollowupListenerInstalled = true;
  eventBus.on("workflow-graph-run-finished", flushCoalescedWorkflowFollowupsAfterRun);
  eventBus.on("workflow-graph-run-aborted", flushCoalescedWorkflowFollowupsAfterRun);
}

/**
 * Nuclei: if a workflow is already running, defer a single follow-up; otherwise emit
 * `trigger-nuclei-update` for WorkflowGraph to start the same classification update path.
 */
export function scheduleCoalescedClassificationAfterAnnotation(
  getParams: () => CoalescedWorkflowTriggerParams | null
): void {
  latestCoalescedNucleiGetParams = getParams;
  const params = getParams();
  if (!params?.zarrPath) return;
  if (!store.getState().workflow.updateAfterEveryAnnotation) return;
  if (!store.getState().annotations.nucleiClasses?.length) return;

  ensureCoalescedWorkflowFollowupListener();

  if (!store.getState().workflow.isRunning) {
    pendingCoalescedNucleiClassification = false;
    eventBus.emit("trigger-nuclei-update", {
      zarrPath: params.zarrPath,
      source: params.source ?? "coalesced-nuclei",
      // Fired by a mark: the counts may not show it yet (see buildStartWorkflowPayload).
      afterAnnotation: true,
    });
    return;
  }

  pendingCoalescedNucleiClassification = true;
}

/**
 * Patch/tissue: same coalescing as nuclei, emits `trigger-patch-update` for WorkflowGraph.
 */
export function scheduleCoalescedPatchClassificationAfterAnnotation(
  getParams: () => CoalescedWorkflowTriggerParams | null
): void {
  latestCoalescedPatchGetParams = getParams;
  const params = getParams();
  if (!params?.zarrPath) return;
  if (!store.getState().workflow.updatePatchAfterEveryAnnotation) return;

  ensureCoalescedWorkflowFollowupListener();

  if (!store.getState().workflow.isRunning) {
    pendingCoalescedPatchClassification = false;
    eventBus.emit("trigger-patch-update", {
      zarrPath: params.zarrPath,
      source: params.source ?? "coalesced-patch",
    });
    return;
  }

  pendingCoalescedPatchClassification = true;
}

/**
 * Race-free injection of classifier save paths into a start_workflow payload.
 * Used so kickoff can emit synchronously without waiting for panel sync effects.
 */
export type ClassifierSaveInjectOptions = {
  /** One-vs-rest: { className: absolutePath } */
  ovrSavePaths?: Record<string, string> | null;
  /** Single-file save destination */
  saveClassifierPath?: string | null;
  /** When false, force-clear save_classifier_path (matches Redux updateClassifier). */
  updateClassifier?: boolean;
  /** One-vs-rest: the slide's types with their counted marks. A loaded type
   *  with none gets no save destination (see withoutUnmarkedLoadedSaves). Omit
   *  when the counts may not show a mark just made. Not applied to `ovrSavePaths`. */
  ovrClassMarks?: ReadonlyArray<OvrMarkedClass> | null;
};

export function injectClassifierSaveIntoPayload(
  payload: Record<string, any>,
  options: ClassifierSaveInjectOptions
): Record<string, any> {
  const ovr = options.ovrSavePaths;
  if (ovr && Object.keys(ovr).length > 0) {
    for (const key of Object.keys(payload)) {
      if (key.startsWith("step") && payload[key]?.input) {
        payload[key].input.classifier_mode = "one-vs-rest";
        payload[key].input.save_classifier_paths = JSON.stringify(ovr);
      }
    }
  }

  const single = options.saveClassifierPath?.trim();
  if (single) {
    for (const key of Object.keys(payload)) {
      if (key.startsWith("step") && payload[key]?.input) {
        payload[key].input.save_classifier_path = single;
      }
    }
  }

  // "Update Classifier" writes back into the loaded classifier unless a
  // separate destination is set — the same rule as the panels' Update button.
  if (options.updateClassifier === true) {
    for (const key of Object.keys(payload)) {
      const input = key.startsWith("step") ? payload[key]?.input : undefined;
      if (input?.classifier_mode === "one-vs-rest" && !parseOvrClassifierPaths(input.save_classifier_paths)) {
        const paths = parseOvrClassifierPaths(input.classifier_paths);
        if (paths) input.save_classifier_paths = paths;
        else delete input.save_classifier_paths;
      } else if (input && input.classifier_mode !== "one-vs-rest" && !input.save_classifier_path && input.classifier_path) {
        input.save_classifier_path = input.classifier_path;
      }
    }
  }

  // Learn only the types this slide marks: a loaded type with no marks keeps
  // its file as it is. A Save just made names its own files and is left alone.
  const marks = options.ovrClassMarks;
  if (marks && !(ovr && Object.keys(ovr).length > 0)) {
    for (const key of Object.keys(payload)) {
      const input = key.startsWith("step") ? payload[key]?.input : undefined;
      if (input?.classifier_mode !== "one-vs-rest") continue;
      const save = parseOvrClassifierPaths(input.save_classifier_paths);
      if (!save) continue;
      const kept = withoutUnmarkedLoadedSaves(save, input.classifier_paths, marks);
      if (kept === save) continue;
      if (kept) input.save_classifier_paths = kept;
      else delete input.save_classifier_paths;
    }
  }

  if (options.updateClassifier === false) {
    for (const key of Object.keys(payload)) {
      if (key.startsWith("step") && payload[key]?.input) {
        payload[key].input.save_classifier_path = null;
        // The per-class OvR map is a save destination too, and it reaches the
        // payload straight from panel.content — without dropping it here, "don't
        // update the classifier" still let every annotation retrain and overwrite
        // each .tlcls.
        delete payload[key].input.save_classifier_paths;
      }
    }
  }

  // A previous multiclass path must not become the fallback model (or save
  // destination) if an OvR run has no usable per-class classifiers.
  for (const key of Object.keys(payload)) {
    const input = key.startsWith("step") ? payload[key]?.input : undefined;
    if (input?.classifier_mode === "one-vs-rest") {
      input.classifier_path = null;
      input.save_classifier_path = null;
    }
  }

  return payload;
}
