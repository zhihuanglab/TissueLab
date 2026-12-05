/**
 * Loads the service's model registry into the shared registry objects
 * (`registryNodes` & co. in ./constants). The bundled snapshot only covers the
 * first render: a node registered at runtime (CellposeSAM, a custom node)
 * has to come from here, or the graph cannot build its panel
 * and drops it from a run.
 */
import { useEffect, useSyncExternalStore } from "react"
import { AI_SERVICE_API_ENDPOINT } from "@/config/api.config"
import { apiFetch, payloadFromAxiosAppResponse } from "@/utils/common/apiFetch"
import { applyRegistrySnapshot, getRegistryVersion, subscribeRegistry } from "@/utils/agent/graph/constants"

let inFlight: Promise<boolean> | null = null

/** Fetch list_nodes_extended and apply it. Concurrent callers share one request;
 *  a failed request leaves the registry as it was. */
export function loadLiveRegistry(): Promise<boolean> {
  if (inFlight) return inFlight
  inFlight = (async () => {
    try {
      const resp = await apiFetch(`${AI_SERVICE_API_ENDPOINT}/tasks/v1/list_nodes_extended`, {
        method: "GET",
        returnAxiosFormat: true,
      })
      return applyRegistrySnapshot(payloadFromAxiosAppResponse<Parameters<typeof applyRegistrySnapshot>[0]>(resp))
    } catch (error) {
      console.warn("[registry] live registry not loaded:", error)
      return false
    }
  })().finally(() => {
    inFlight = null
  })
  return inFlight
}

/** Re-render when the live registry lands (or changes). */
export function useRegistryVersion(): number {
  return useSyncExternalStore(subscribeRegistry, getRegistryVersion, getRegistryVersion)
}

/** Load the live registry once (later calls reuse it); for code that reads it
 *  outside React, e.g. detecting a slide's classifier. */
export function ensureLiveRegistry(): Promise<boolean> {
  return getRegistryVersion() > 0 ? Promise.resolve(true) : loadLiveRegistry()
}

/** Load the live registry on mount and re-render when it lands. */
export function useLiveRegistry(): number {
  useEffect(() => {
    void loadLiveRegistry()
  }, [])
  return useRegistryVersion()
}
