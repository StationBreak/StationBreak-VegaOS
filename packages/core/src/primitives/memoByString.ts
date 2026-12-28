// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

/** The most inputs one memo keeps: past it, a new input is worked out each time, so junk cannot grow it without end. */
export const MEMO_LIMIT = 4096;

/**
 * `of`, keeping its answer per input (#464). Only for a pure function whose inputs repeat: a library of thousands of
 * items holds a few dozen rating strings, and planning asks about each item over and over.
 */
export function memoByString<K extends string | null | undefined, V>(
  of: (key: K) => V,
): (key: K) => V {
  const kept = new Map<K, V>();
  return (key) => {
    let value = kept.get(key);
    if (value === undefined) {
      value = of(key);
      if (kept.size < MEMO_LIMIT) kept.set(key, value);
    }
    return value;
  };
}
