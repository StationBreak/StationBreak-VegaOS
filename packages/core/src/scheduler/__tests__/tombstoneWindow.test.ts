// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { graceMs } from "../../model/schedule";
import type { CanonicalId, ScheduleItem } from "../../model/types";
import { generateCase } from "../../testing/generatedCases";
import {
  idOf,
  movie,
  noFilms,
  noKeeps,
  noWeights,
  testSettings,
} from "../../testing/schedulerSupport";
import { forAllCases, type SeededGen } from "../../testing/seededGen";
import { buildDay } from "../day";
import { build as buildEpochPool } from "../epochPool";
import { epochStart } from "../epochs";

// Ported from TombstoneWindowTest.kt. Two devices see the same library but first notice a deletion at different moments
// (spec 08, Unit 1 and 3). If each syncs at least every G, a device's `deletedAt` is its true deletion time `d` plus a
// delay in `[0, G]`. They can then disagree about whether day n's pool holds the item only when `d` is in
// `[S - 2G, S - G)`.

function device(
  items: readonly ScheduleItem[],
  deletedAt: ReadonlyMap<number, bigint>,
  delays: ReadonlyMap<number, bigint>,
): ScheduleItem[] {
  return items.map((item, i) => {
    const d = deletedAt.get(i);
    return d === undefined
      ? item
      : { ...item, deletedAtMs: d + (delays.get(i) as bigint) };
  });
}

function idsOfPool(
  s: Parameters<typeof buildEpochPool>[0],
  items: readonly ScheduleItem[],
  n: bigint,
): Set<CanonicalId> {
  return new Set(buildEpochPool(s, items, n).map((it) => it.id));
}

function delaysFor(
  gen: SeededGen,
  deletedAt: ReadonlyMap<number, bigint>,
  g: bigint,
): Map<number, bigint> {
  const out = new Map<number, bigint>();
  for (const index of deletedAt.keys()) {
    // The list is built first, so the draw is made whichever element is picked.
    const options = [
      0n,
      g,
      BigInt(gen.nextIntIn(0, Number(g / 1000n))) * 1000n,
    ];
    out.set(index, gen.pick(options));
  }
  return out;
}

describe("TombstoneWindow", () => {
  it("devicesDisagreeOnlyForDeletionsInTheWindow", () => {
    let windowCases = 0;
    let agreeingDays = 0;
    forAllCases("tombstone window", 0x70b5n, 1000, (gen) => {
      const base = generateCase(gen);
      const s = { ...base.settings, graceHours: gen.nextIntIn(1, 12) };
      const g = graceMs(s);
      const cutoff = epochStart(s, base.n) - g;
      // True deletion moments from 3G before the cut-off to G after it, with edges over-represented.
      const deletedAt = new Map<number, bigint>();
      base.items.forEach((_, index) => {
        if (!gen.chance(60)) return;
        let moment: bigint;
        switch (gen.nextInt(6)) {
          case 0:
            moment = cutoff - g; // the window's first moment, S - 2G
            break;
          case 1:
            moment = cutoff - 1n; // the window's last moment
            break;
          case 2:
            moment = cutoff; // just outside
            break;
          case 3:
            moment = cutoff - g - 1n; // just before the window
            break;
          default:
            moment =
              cutoff -
              3n * g +
              BigInt(gen.nextIntIn(0, 4 * Number(g / 1000n))) * 1000n;
        }
        deletedAt.set(index, moment);
      });
      const delaysA = delaysFor(gen, deletedAt, g);
      const delaysB = delaysFor(gen, deletedAt, g);
      const a = device(base.items, deletedAt, delaysA);
      const b = device(base.items, deletedAt, delaysB);

      const poolA = idsOfPool(s, a, base.n);
      const poolB = idsOfPool(s, b, base.n);
      const disagree = new Set<CanonicalId>();
      for (const id of poolA) if (!poolB.has(id)) disagree.add(id);
      for (const id of poolB) if (!poolA.has(id)) disagree.add(id);
      const inWindow = new Set<CanonicalId>();
      for (const [index, moment] of deletedAt) {
        if (moment >= cutoff - g && moment < cutoff) {
          inWindow.add(base.items[index].id);
        }
      }
      const outside = [...disagree].filter((id) => !inWindow.has(id));
      expect(outside).toEqual([]);
      if (disagree.size > 0) windowCases++;

      if (inWindow.size === 0) {
        agreeingDays++;
        expect(
          buildDay(s, a, base.n, noFilms(), noWeights(), noKeeps()).blocks,
        ).toEqual(
          buildDay(s, b, base.n, noFilms(), noWeights(), noKeeps()).blocks,
        );
      }
    });
    expect(windowCases).toBeGreaterThan(50);
    expect(agreeingDays).toBeGreaterThan(50);
  });

  it("theWindowsEdgesAreExact", () => {
    const s = testSettings({
      alignToGrid: false,
      epochHours: 1,
      startMinuteOfDay: 0,
      graceHours: 6,
    });
    const g = graceMs(s);
    const cutoff = epochStart(s, 0n) - g;
    const items = [movie("1", 20), movie("2", 20)];

    // d = S - 2G: device A sees it at once (deletedAt S - 2G, before the cut-off: out); device B sees it a full G
    // later (deletedAt S - G, at the cut-off: in).
    function pools(d: bigint): [Set<string>, Set<string>] {
      const seenAtOnce = items.map((it) =>
        it.id === idOf("2") ? { ...it, deletedAtMs: d } : it,
      );
      const seenLate = items.map((it) =>
        it.id === idOf("2") ? { ...it, deletedAtMs: d + g } : it,
      );
      return [
        new Set(buildEpochPool(s, seenAtOnce, 0n).map((it) => it.id.charAt(0))),
        new Set(buildEpochPool(s, seenLate, 0n).map((it) => it.id.charAt(0))),
      ];
    }
    const [atOnceFirst, lateFirst] = pools(cutoff - g);
    expect(atOnceFirst).toEqual(new Set(["1"]));
    expect(lateFirst).toEqual(new Set(["1", "2"]));
    // d = S - G - 1 (the last moment of the window): the same disagreement.
    const [atOnceLast, lateLast] = pools(cutoff - 1n);
    expect(atOnceLast).toEqual(new Set(["1"]));
    expect(lateLast).toEqual(new Set(["1", "2"]));
    // d = S - 2G - 1: even a G delay leaves deletedAt < S - G, so both leave the item out.
    const [atOnceBefore, lateBefore] = pools(cutoff - g - 1n);
    expect(atOnceBefore).toEqual(lateBefore);
    // d = S - G: both are at or after the cut-off, so both keep the item.
    const [atOnceAfter, lateAfter] = pools(cutoff);
    expect(atOnceAfter).toEqual(lateAfter);
    expect(atOnceAfter).toEqual(new Set(["1", "2"]));

    // And a disagreement in the pool is a different lineup.
    function deletedAt(at: bigint): ScheduleItem[] {
      return items.map((it) =>
        it.id === idOf("2") ? { ...it, deletedAtMs: at } : it,
      );
    }
    const fromA = buildDay(
      s,
      deletedAt(cutoff - g),
      0n,
      noFilms(),
      noWeights(),
      noKeeps(),
    );
    const fromB = buildDay(
      s,
      deletedAt(cutoff),
      0n,
      noFilms(),
      noWeights(),
      noKeeps(),
    );
    expect(fromA.blocks).not.toEqual(fromB.blocks);
  });
});
