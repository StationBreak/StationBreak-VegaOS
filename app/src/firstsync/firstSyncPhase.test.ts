// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { LoadProgress } from "../data";
import {
  countLine,
  fractionOf,
  groupDigits,
  phaseOf,
  progressDescription,
  type FirstSyncPhase,
} from "./firstSyncPhase";

const progress = (over: Partial<LoadProgress>): LoadProgress => ({
  phase: "items",
  libraries: 1,
  items: 0,
  itemsTotal: null,
  series: 0,
  collections: 0,
  ...over,
});

describe("the first sync's phases, from the real load's progress", () => {
  it("is starting until the server has sent an item", () => {
    expect(phaseOf(null)).toEqual({ kind: "Starting" });
    expect(phaseOf(progress({ phase: "libraries" }))).toEqual({
      kind: "Starting",
    });
    expect(phaseOf(progress({ phase: "items", items: 0 }))).toEqual({
      kind: "Starting",
    });
  });

  it("counts the items in so far, with the total once the server has said it", () => {
    expect(phaseOf(progress({ items: 200 }))).toEqual({
      kind: "Syncing",
      copied: 200,
      total: null,
    });
    expect(phaseOf(progress({ items: 200, itemsTotal: 470 }))).toEqual({
      kind: "Syncing",
      copied: 200,
      total: 470,
    });
    // Series and collections are read after the items: the count stays as it was.
    expect(
      phaseOf(progress({ phase: "series", items: 470, itemsTotal: 470 })),
    ).toMatchObject({ kind: "Syncing", copied: 470, total: 470 });
  });

  it("is building the channels once the lineup is being planned", () => {
    expect(phaseOf(progress({ phase: "planning", items: 470 }))).toEqual({
      kind: "Building",
    });
  });
});

describe("the bar", () => {
  const syncing = (copied: number, total: number | null): FirstSyncPhase => ({
    kind: "Syncing",
    copied,
    total,
  });

  it("is empty until the total is known, then copied over total, never past the end", () => {
    expect(fractionOf({ kind: "Starting" })).toBe(0);
    expect(fractionOf(syncing(200, null))).toBe(0);
    expect(fractionOf(syncing(200, 0))).toBe(0);
    expect(fractionOf(syncing(200, 400))).toBe(0.5);
    expect(fractionOf(syncing(500, 400))).toBe(1);
    expect(fractionOf({ kind: "Done" })).toBe(1);
  });
});

describe("the words under the bar (Fire's first_sync_* strings)", () => {
  it("says what it is doing at each point, with the plural following the total", () => {
    expect(countLine({ kind: "Starting" })).toBe(
      "Asking your server for your library…",
    );
    expect(countLine({ kind: "WaitingForNetwork" })).toBe(
      "Waiting for your network…",
    );
    expect(countLine({ kind: "Syncing", copied: 1, total: null })).toBe(
      "1 programme so far",
    );
    expect(countLine({ kind: "Syncing", copied: 1200, total: null })).toBe(
      "1,200 programmes so far",
    );
    expect(countLine({ kind: "Syncing", copied: 200, total: 12345 })).toBe(
      "200 of 12,345 programmes",
    );
    expect(countLine({ kind: "Syncing", copied: 1, total: 1 })).toBe(
      "1 of 1 programme",
    );
  });

  it("describes the bar for a screen reader", () => {
    expect(progressDescription({ kind: "Starting" })).toBe(
      "Getting your library ready",
    );
    expect(
      progressDescription({ kind: "Syncing", copied: 200, total: 470 }),
    ).toBe("Getting your library ready: 200 of 470 programmes");
  });

  it("groups thousands", () => {
    expect([0, 999, 1000, 1234567].map(groupDigits)).toEqual([
      "0",
      "999",
      "1,000",
      "1,234,567",
    ]);
  });
});
