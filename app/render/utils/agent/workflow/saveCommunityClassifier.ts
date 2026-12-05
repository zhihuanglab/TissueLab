/**
 * Download a community classifier's `.tlcls` and write it into a folder on the
 * server. Shared by the workflow graph's Load Classifier / workflow import and
 * `resolveCommunityClassifiers`.
 *
 * Never overwrites: a file already under the name (e.g. a downloaded copy that
 * was trained into) is kept, and the service saves under a free "name(N)"
 * instead. Picking the same classifier again reuses a file in the folder that
 * holds exactly these bytes rather than writing another copy. Callers must use
 * the returned path, not the name they asked for.
 */
import { classifiersService } from "@/services/classifier/community"
import { saveClassifierFileOnServer } from "@/services/classifier/storage"
import { normalizePathForSegClassifierApi } from "@/utils/agent/graph/classifierExport"

/** The name the cloud stores the classifier under, else `<id>.tlcls`. */
export function cloudClassifierFileName(id: string, cloudFileName?: string | null): string {
  return cloudFileName || (id.toLowerCase().endsWith(".tlcls") ? id : `${id}.tlcls`)
}

/** Base64-encode in chunks to avoid `Maximum call stack size` on large weights. */
function toBase64(bytes: Uint8Array): string {
  let binary = ""
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(binary)
}

/**
 * The path the caller should refer to: the service may have saved under a
 * suffixed name or pointed at an identical copy, so its file name wins, kept in
 * the caller's folder form (storage-relative on web, absolute on desktop).
 */
export function savedClassifierPath(folder: string, requestedName: string, respPath?: string | null): string {
  const trimmed = folder.replace(/[/\\]+$/, "")
  const sep = trimmed.includes("\\") ? "\\" : "/"
  const serverName = (respPath || "").split(/[/\\]/).pop()
  return `${trimmed}${sep}${serverName || requestedName}`
}

export async function saveCommunityClassifier(args: {
  id: string
  /** Destination folder (storage-relative on web, absolute on desktop). */
  folder: string
  isWebMode: boolean
  onProgress?: (received: number, total: number) => void
}): Promise<string> {
  const { id, isWebMode } = args
  const folder = args.folder.replace(/[/\\]+$/, "")
  const sep = folder.includes("\\") ? "\\" : "/"
  const { bytes, fileName: cloudFileName } = await classifiersService.downloadClassifier(id, args.onProgress)
  const fileName = cloudClassifierFileName(id, cloudFileName)
  const dest = `${folder}${sep}${fileName}`
  const apiPath = isWebMode ? normalizePathForSegClassifierApi(dest) : dest.replace(/\\/g, "/")
  const resp = await saveClassifierFileOnServer({
    path: apiPath,
    content_base64: toBase64(bytes),
    fail_if_exists: true,
    reuse_if_identical: true,
  })
  return savedClassifierPath(folder, fileName, resp?.path)
}
