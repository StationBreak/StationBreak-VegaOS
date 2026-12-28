// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

/** The most inputs one memo keeps: past it, a new input is worked out each time, so junk cannot grow it without end. */
export const MEMO_LIMIT = 4096;

/**
 * `of`, keeping its answer per input (#464). Only for a pure function whose inputs repeat: a library of thousands of
 * items holds few distinct rating strings and studio names, and planning asks about each item over and over. Past
 * `MEMO_LIMIT` inputs the first
 * ones stay kept and later ones are not. `V` leaves out `undefined`, which is how a miss reads.
 */
export function memoByString<
  K extends string | null | undefined,
  V extends boolean | number | object | string | null,
>(of: (key: K) => V): (key: K) => V {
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
