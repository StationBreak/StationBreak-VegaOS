// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { Lineup } from "./lineup";

/**
 * What the refresher remembers about a stored lineup (spec 12), kept in the same file as the lineup (the Kotlin
 * `RefreshMeta`). A null field is "unknown", which never equals what the library says now, so it reads as behind. The
 * 64-bit fields are bigint.
 *
 * - `plannedGeneration`: the library's `contentGeneration` read just before the plan that produced the lineup.
 * - `collectionPassActedOn`: the start, in epoch milliseconds, of the latest collection pass that plan held, or null.
 * - `plannedLibraries`: the sorted set of library IDs the plan used.
 * - `extrasFromMs`: when the extras filter (spec 23) starts to apply. The minimum 64-bit value filters from the start
 *   (a new account); null is a file from before the filter.
 * - `replanFromMs`: the boundary at which a pending household change (spec 23) takes effect, or null.
 * - `plannedWithoutCollections`: true once a plan gave up waiting for the collection pass (see `givenUpMatters`).
 */
export interface RefreshMeta {
  readonly plannedGeneration: bigint | null;
  readonly collectionPassActedOn: bigint | null;
  readonly plannedLibraries: readonly string[] | null;
  readonly extrasFromMs: bigint | null;
  readonly replanFromMs: bigint | null;
  readonly plannedWithoutCollections: boolean;
}

/** The fields of a `RefreshMeta` that are given; the rest default to null, and false. */
export function refreshMeta(input: Partial<RefreshMeta> = {}): RefreshMeta {
  return {
    plannedGeneration: input.plannedGeneration ?? null,
    collectionPassActedOn: input.collectionPassActedOn ?? null,
    plannedLibraries: input.plannedLibraries ?? null,
    extrasFromMs: input.extrasFromMs ?? null,
    replanFromMs: input.replanFromMs ?? null,
    plannedWithoutCollections: input.plannedWithoutCollections ?? false,
  };
}

/**
 * Whether `RefreshMeta.plannedWithoutCollections` still says something about `lineup`: no pass taken in and not
 * finalised. Once either is so, it never goes back, so the first choice stays made without it.
 */
export function givenUpMatters(meta: RefreshMeta, lineup: Lineup): boolean {
  return (
    meta.plannedWithoutCollections &&
    meta.collectionPassActedOn === null &&
    !lineup.finalised
  );
}
