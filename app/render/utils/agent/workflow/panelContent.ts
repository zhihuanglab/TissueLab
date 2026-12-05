import { ContentItem } from "@/store/slices/chat/workflowSlice";

/** Helpers for reading and updating workflow panel `ContentItem[]` arrays. */

export const getContentStringValue = (content: ContentItem[], key: string): string | null => {
  const value = content.find(item => item.key === key)?.value;
  return typeof value === "string" ? value : null;
};

/** True when a classifier has been loaded into the panel (guards file-browser
 *  sync from wiping loaded paths). Used to be a separate `classifier_display_name`
 *  signal, which we dropped because the field carried no info beyond what
 *  `classifier_path` already does — it was just the file basename, and
 *  shared the cleanup state-machine via empty-string sentinels. Now we ask
 *  the source of truth directly. */
export const hasClassifierLoaded = (content: ContentItem[]): boolean => {
  const v = getContentStringValue(content, "classifier_path");
  return v != null && v.trim() !== "";
};

/** UI label for a loaded classifier — just the basename of `classifier_path`.
 *  Returns null when no path is set. With the `classifier_display_name` field
 *  removed, this is the single source of truth for "what to show the user". */
export const getClassifierDisplayBasename = (content: ContentItem[]): string | null => {
  const p = getContentStringValue(content, "classifier_path");
  if (p == null) return null;
  const normalized = p.replace(/\\/g, "/").trim();
  if (!normalized) return null;
  const idx = normalized.lastIndexOf("/");
  return idx >= 0 ? normalized.slice(idx + 1) : normalized;
};

export const removeClassifierPathContent = (content: ContentItem[]): ContentItem[] =>
  content.filter(
    (item) =>
      item.key !== "classifier_path" &&
      item.key !== "save_classifier_path" &&
      item.key !== "classifier_download_link"
  );

export const upsertContentStringValue = (
  content: ContentItem[],
  key: string,
  value: string
): ContentItem[] => {
  const index = content.findIndex(item => item.key === key);
  if (index > -1) {
    if (content[index].value === value) return content;
    return content.map((item, itemIndex) => itemIndex === index ? { ...item, value } : item);
  }
  return [...content, { key, type: "input", value }];
};

/** OvR task inputs accept JSON or objects. NC never owns a binary classifier.
 *  Undefined when the map names no class: an emptied map is no destination. */
export const parseOvrClassifierPaths = (value: unknown): Record<string, string> | undefined => {
  let parsed = value;
  if (typeof parsed === "string") {
    try { parsed = JSON.parse(parsed); } catch { return undefined; }
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return undefined;
  const map = Object.fromEntries(Object.entries(parsed).filter(([name, path]) =>
    name.trim().toLowerCase() !== "negative control" && typeof path === "string" && path.trim().length > 0,
  ));
  return Object.keys(map).length ? map : undefined;
};

/** A type as the slide counts its marks: as the type, or as "not" it. */
export type OvrMarkedClass = { name: string; count?: number; negativeCount?: number };

const marksType = (c: OvrMarkedClass) => (c.count ?? 0) > 0 || (c.negativeCount ?? 0) > 0;
const sameTypeName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * A one-vs-rest save map without the loaded types nothing on this slide marks
 * (as the type or as "not" it). Retrained, such a type learns the slide's other
 * cells as its "rest", its own among them, and can collapse (Macrophage marked
 * alone took Tumor from 199,637 cells to 18): it is used as its file has it.
 * Applies only when the slide has counted marks; types with no file stay.
 * Undefined when no destination is left.
 */
export function withoutUnmarkedLoadedSaves(
  save: Record<string, string> | undefined,
  load: unknown,
  classes: ReadonlyArray<OvrMarkedClass>,
): Record<string, string> | undefined {
  if (!save || !classes.some(marksType)) return save;
  const loaded = Object.keys(parseOvrClassifierPaths(load) ?? {});
  const unmarked = classes
    .filter((c) => !marksType(c) && loaded.some((type) => sameTypeName(type, c.name)))
    .map((c) => c.name);
  const entries = Object.entries(save);
  const kept = entries.filter(([type]) => !unmarked.some((name) => sameTypeName(name, type)));
  if (kept.length === entries.length) return save;
  return kept.length ? Object.fromEntries(kept) : undefined;
}
