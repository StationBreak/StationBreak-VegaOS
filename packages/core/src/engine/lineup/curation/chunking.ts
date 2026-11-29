// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

/**
 * How many items a long loop of the curation goes through before it yields (engine/stepping.ts): the loops are written once
 * as generators that yield every this many items, so a caller on a thread that must stay responsive can pause between
 * chunks, and a sync caller drives them to the end. A chunk is a count of items, not of time, so where the yields fall is
 * the same on every run and never changes the order the items are visited in or any tie-break. Tuned from stick numbers
 * (about 0.1 ms per 100 items on a JIT; a Hermes interpreter is tens of times slower, so 500 items stay under a second).
 */
export const CURATION_CHUNK_ITEMS = 500;
