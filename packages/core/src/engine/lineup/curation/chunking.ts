// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

/**
 * How many ITEMS (not how much time) a long loop of the curation goes through before it yields (engine/stepping.ts): the
 * loops are written once as generators that yield about every this many items, so a caller on a thread that must stay
 * responsive can pause between chunks, and a sync caller drives them to the end. A chunk is a count of items, so where the
 * yields fall is the same on every run and never changes the order the items are visited in or any tie-break. The time one
 * chunk takes depends on the loop: a pool pass is cheap per item, while `anchorsOf` builds a source matcher and `scoresOf`
 * does BigInt arithmetic for every candidate, so a chunk of those is dearer. 500 is a first guess to be tuned from stick
 * numbers; it is not a promise of a time.
 */
export const CURATION_CHUNK_ITEMS = 500;

/**
 * Counts items across ALL the loops of one generator, so that several short loops in a row cannot each run almost a chunk
 * without a yield: `due()` is true once every `CURATION_CHUNK_ITEMS` calls, whichever loop makes them.
 */
export class Chunker {
  private count = 0;

  /** Call once per item: true when a chunk of items has gone by since the last true, and the loop should `yield`. */
  due(): boolean {
    if (++this.count < CURATION_CHUNK_ITEMS) return false;
    this.count = 0;
    return true;
  }
}
