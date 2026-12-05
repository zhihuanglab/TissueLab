import type { MutableRefObject } from 'react';

/**
 * Runs `fn` unless an earlier call sharing `busyRef` is still in flight, in
 * which case the call is dropped. Guards actions a double-click would repeat.
 */
export default async function runExclusive(
  busyRef: MutableRefObject<boolean>,
  fn: () => Promise<unknown>
): Promise<void> {
  if (busyRef.current) return;
  busyRef.current = true;
  try {
    await fn();
  } finally {
    busyRef.current = false;
  }
}

/**
 * Same as `runExclusive`, but only calls for the same `key` exclude each other,
 * e.g. one convert per file while other files can still start.
 */
export async function runExclusiveByKey(
  busyKeys: Set<string>,
  key: string,
  fn: () => Promise<unknown>
): Promise<void> {
  if (busyKeys.has(key)) return;
  busyKeys.add(key);
  try {
    await fn();
  } finally {
    busyKeys.delete(key);
  }
}
