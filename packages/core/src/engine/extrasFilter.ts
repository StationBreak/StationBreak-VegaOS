// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { foldNameAscii } from "../model/nameFold";
import type { RuleItem, RuleSnapshot } from "../model/types";

/** Why the extras filter dropped an item. The first reason that applies is the one counted. */
export const EXTRAS_REASONS = [
  "NamedExtra",
  "RuntimeUnderAMinute",
  "RuntimeOverLimit",
  "ShorterDuplicate",
] as const;

export type ExtrasReason = (typeof EXTRAS_REASONS)[number];

/** What `filterExtras` gives back: the `snapshot` without the extras, and how many went for each reason. */
export interface FilteredSnapshot {
  readonly snapshot: RuleSnapshot;
  readonly dropped: ReadonlyMap<ExtrasReason, number>;
}

/** The name of this version of the patterns and limits. */
export const EXTRAS_VERSION_NAME = "extras-1";

/** Under this an item is unairable. */
export const MIN_RUNTIME_MS = 60_000n;

/** An episode longer than this (3 hours) is dropped. */
export const EPISODE_LIMIT_MS = 10_800_000n;

/** A film longer than this (4.5 hours) is dropped. */
export const FILM_LIMIT_MS = 16_200_000n;

/** The name patterns apply to items of this length (10 minutes) or less. */
export const NAME_RULE_UP_TO_MS = 600_000n;

/**
 * The extras filter (spec 23, Resolution 15): it takes out of a snapshot what a channel should never air, whatever its
 * rules say: a clip under a minute, an item past the sanity limit, a creditless opening or ending, trailer or
 * featurette that is short, and the shorter copies of one episode number. It is pure, keeps the item order and every
 * other field of the snapshot, and reads only runtimes, kinds, series and episode numbers and the item name. The lists
 * and limits above are frozen under `EXTRAS_VERSION_NAME`; a change to either is a new version name.
 */
export function filterExtras(snapshot: RuleSnapshot): FilteredSnapshot {
  const items = snapshot.items;
  const counts = new Map<ExtrasReason, number>();
  const alive = new Array<boolean>(items.length).fill(false);
  const numbered: number[] = [];
  for (let index = 0; index < items.length; index++) {
    const reason = runtimeOrNameReason(items[index]);
    if (reason !== null) {
      bump(counts, reason);
      continue;
    }
    alive[index] = true;
    if (isNumberedEpisode(items[index])) numbered.push(index);
  }
  dropShorterDuplicates(items, numbered, alive, counts);
  let droppedTotal = 0;
  for (const count of counts.values()) droppedTotal += count;
  if (droppedTotal === 0) {
    return { snapshot, dropped: new Map<ExtrasReason, number>() };
  }
  const kept: RuleItem[] = [];
  for (let index = 0; index < items.length; index++) {
    if (alive[index]) kept.push(items[index]);
  }
  const dropped = new Map<ExtrasReason, number>();
  for (const reason of EXTRAS_REASONS) {
    const count = counts.get(reason);
    if (count !== undefined && count > 0) dropped.set(reason, count);
  }
  return { snapshot: { ...snapshot, items: kept }, dropped };
}

function bump(counts: Map<ExtrasReason, number>, reason: ExtrasReason): void {
  const held = counts.get(reason);
  counts.set(reason, held === undefined ? 1 : held + 1);
}

function isNumberedEpisode(entry: RuleItem): boolean {
  const item = entry.item;
  const hasKey =
    item.seriesId !== null &&
    item.seasonNumber !== null &&
    item.episodeNumber !== null;
  return item.kind === "Episode" && hasKey;
}

function runtimeOrNameReason(entry: RuleItem): ExtrasReason | null {
  const runtime = entry.item.runtimeMs;
  const limit =
    entry.item.kind === "Movie" ? FILM_LIMIT_MS : EPISODE_LIMIT_MS;
  if (runtime < MIN_RUNTIME_MS) return "RuntimeUnderAMinute";
  if (runtime > limit) return "RuntimeOverLimit";
  if (runtime <= NAME_RULE_UP_TO_MS && isNamedExtra(entry.name)) {
    return "NamedExtra";
  }
  return null;
}

// One sort of the surviving numbered episodes by (series, season, episode); in each run of equal keys the longest
// stays, and the smaller canonical ID among equals.
function dropShorterDuplicates(
  items: readonly RuleItem[],
  numbered: number[],
  alive: boolean[],
  counts: Map<ExtrasReason, number>,
): void {
  if (numbered.length < 2) return;
  numbered.sort(episodeKeyOrder(items));
  let runStart = 0;
  for (let position = 1; position <= numbered.length; position++) {
    if (
      position < numbered.length &&
      sameEpisode(items[numbered[runStart]], items[numbered[position]])
    ) {
      continue;
    }
    if (position - runStart > 1) {
      let best = numbered[runStart];
      for (let k = runStart + 1; k < position; k++) {
        if (beats(items[numbered[k]], items[best])) best = numbered[k];
      }
      for (let k = runStart; k < position; k++) {
        if (numbered[k] !== best) {
          alive[numbered[k]] = false;
          bump(counts, "ShorterDuplicate");
        }
      }
    }
    runStart = position;
  }
}

function sameEpisode(a: RuleItem, b: RuleItem): boolean {
  return (
    a.item.seriesId === b.item.seriesId &&
    a.item.seasonNumber === b.item.seasonNumber &&
    a.item.episodeNumber === b.item.episodeNumber
  );
}

// Longer wins; as long, the smaller canonical ID.
function beats(candidate: RuleItem, best: RuleItem): boolean {
  return (
    candidate.item.runtimeMs > best.item.runtimeMs ||
    (candidate.item.runtimeMs === best.item.runtimeMs &&
      candidate.item.id < best.item.id)
  );
}

// Only numbered episodes are sorted, so the fallbacks are never read.
function episodeKeyOrder(
  items: readonly RuleItem[],
): (a: number, b: number) => number {
  return (a: number, b: number): number => {
    const x = items[a].item;
    const y = items[b].item;
    const xs = x.seriesId === null ? "" : x.seriesId;
    const ys = y.seriesId === null ? "" : y.seriesId;
    let order = xs < ys ? -1 : xs > ys ? 1 : 0;
    if (order === 0) order = (x.seasonNumber ?? 0) - (y.seasonNumber ?? 0);
    if (order === 0) order = (x.episodeNumber ?? 0) - (y.episodeNumber ?? 0);
    return order;
  };
}

/**
 * Whether `name` is a creditless opening or ending, trailer or featurette by its words: folded, split on every
 * character outside `a-z0-9`, and a word is `creditless`, `opening`, `ending`, `trailer`, `featurette`, `ncop` or
 * `nced` (with digits or without), or `op` or `ed` followed by digits. "nc op1" matches through its `op1` word. `op`
 * and `ed` alone never match. A null name matches nothing.
 */
export function isNamedExtra(name: string | null): boolean {
  const text = name === null ? "" : foldNameAscii(name);
  let found = false;
  let start = -1;
  for (let i = 0; i <= text.length && !found; i++) {
    if (i < text.length && isWordChar(text[i])) {
      if (start < 0) start = i;
    } else if (start >= 0) {
      found = wordMatches(text, start, i);
      start = -1;
    }
  }
  return found;
}

function isWordChar(c: string): boolean {
  return (c >= "a" && c <= "z") || (c >= "0" && c <= "9");
}

function wordMatches(text: string, start: number, end: number): boolean {
  return (
    isWholeWord(text, start, end) ||
    isNumbered(text, start, end, "ncop", true) ||
    isNumbered(text, start, end, "nced", true) ||
    isNumbered(text, start, end, "op", false) ||
    isNumbered(text, start, end, "ed", false)
  );
}

function isWholeWord(text: string, start: number, end: number): boolean {
  for (const word of WORDS) {
    if (end - start === word.length && text.startsWith(word, start)) {
      return true;
    }
  }
  return false;
}

// `prefix` then only digits; at least one digit unless `digitsOptional`.
function isNumbered(
  text: string,
  start: number,
  end: number,
  prefix: string,
  digitsOptional: boolean,
): boolean {
  const digits = end - start - prefix.length;
  let matches = digits >= 0 && text.startsWith(prefix, start);
  if (matches && digits === 0) matches = digitsOptional;
  let i = start + prefix.length;
  while (matches && i < end) {
    const code = text.charCodeAt(i);
    matches = code >= 0x30 && code <= 0x39;
    i++;
  }
  return matches;
}

const WORDS: readonly string[] = [
  "creditless",
  "opening",
  "ending",
  "trailer",
  "featurette",
];
