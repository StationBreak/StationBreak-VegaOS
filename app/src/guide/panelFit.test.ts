// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  fitSlots,
  KEEP_ORDER,
  overviewRoom,
  type PanelSlotKey,
} from "./panelFit";

// What the panel keeps when it is short (Fire `DropOrder`): the last of the order goes first, each whole. Synthetic heights.

const ALL = new Set<PanelSlotKey>(KEEP_ORDER);
const tens = Object.fromEntries(KEEP_ORDER.map((k) => [k, 10])) as Record<
  PanelSlotKey,
  number
>;
const names = (kept: ReadonlySet<PanelSlotKey>) =>
  KEEP_ORDER.filter((k) => kept.has(k));

describe("fitSlots", () => {
  test("keeps them all when the room holds them all", () => {
    const fit = fitSlots(ALL, tens, 60);
    expect(names(fit.kept)).toEqual([...KEEP_ORDER]);
    expect(fit.used).toBe(60);
  });

  test("drops from the last of the order: tags, meta, episode, time, title, channel", () => {
    expect(names(fitSlots(ALL, tens, 59).kept)).toEqual([
      "channel",
      "title",
      "time",
      "episode",
      "meta",
    ]);
    expect(names(fitSlots(ALL, tens, 49).kept)).toEqual([
      "channel",
      "title",
      "time",
      "episode",
    ]);
    expect(names(fitSlots(ALL, tens, 39).kept)).toEqual([
      "channel",
      "title",
      "time",
    ]);
    expect(names(fitSlots(ALL, tens, 29).kept)).toEqual(["channel", "title"]);
    expect(names(fitSlots(ALL, tens, 19).kept)).toEqual(["channel"]);
    expect(names(fitSlots(ALL, tens, 9).kept)).toEqual([]);
  });

  test("a line that does not fit is left out whole while a shorter one after it is kept", () => {
    const fit = fitSlots(ALL, { ...tens, title: 50, meta: 5 }, 40);
    expect(names(fit.kept)).toEqual(["channel", "time", "episode", "meta"]);
    expect(fit.used).toBe(35);
  });

  test("only the slots present count", () => {
    const some = new Set<PanelSlotKey>(["title", "channel", "time"]);
    expect(names(fitSlots(some, tens, 25).kept)).toEqual(["channel", "title"]);
  });

  test("with no room known, or a size missing, everything present is kept", () => {
    expect(names(fitSlots(ALL, tens, null).kept)).toEqual([...KEEP_ORDER]);
    const partial: Partial<Record<PanelSlotKey, number>> = { channel: 10 };
    const fit = fitSlots(ALL, partial, 5);
    expect(names(fit.kept)).toEqual([...KEEP_ORDER]);
    expect(fit.measured).toBe(false);
  });
});

describe("overviewRoom", () => {
  test("is what the kept lines leave, never below zero", () => {
    expect(overviewRoom(100, fitSlots(ALL, tens, 100))).toBe(40);
    expect(overviewRoom(60, fitSlots(ALL, tens, 60))).toBe(0);
  });

  test("is the whole room when nothing is kept, and null while unknown", () => {
    expect(overviewRoom(5, fitSlots(ALL, tens, 5))).toBe(5);
    expect(overviewRoom(null, fitSlots(ALL, tens, null))).toBeNull();
    expect(overviewRoom(100, fitSlots(ALL, {}, 100))).toBeNull();
  });
});
