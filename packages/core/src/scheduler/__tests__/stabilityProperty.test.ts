// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { graceMs } from "../../model/schedule";
import { canonicalId, type ScheduleItem } from "../../model/types";
import { valueEquals } from "../../engine/valueEquals";
import { generateCase } from "../../testing/generatedCases";
import {
  MS_MINUTE,
  idOf,
  movie,
  noFilms,
  noKeeps,
  noWeights,
  testItem,
  testSettings,
} from "../../testing/schedulerSupport";
import { forAllCases, type SeededGen } from "../../testing/seededGen";
import { buildDay } from "../day";
import { epochStart } from "../epochs";

// Ported from StabilityPropertyTest.kt. For one device: nothing that happens at or after the cut-off `S - G` changes day
// `n` (spec 08, Unit 3). The changes are the ones a library can see: an item added, an item deleted (the device first
// sees it gone), a deletion moved to another moment, and an item re-created at a later moment. Each is dated at or after
// the cut-off.

// Up to 60 hours after the cut-off, in whole minutes.
function later(gen: SeededGen, cutoff: bigint): bigint {
  return cutoff + BigInt(gen.nextIntIn(0, 60 * 60)) * 1000n * 60n;
}

function addedItem(gen: SeededGen, cutoff: bigint): ScheduleItem {
  const id = canonicalId(gen.hexId());
  const runtimeMs = BigInt(gen.pick([10, 25, 40, 90])) * MS_MINUTE;
  return testItem(id, { runtimeMs, createdAtMs: later(gen, cutoff) });
}

function deletedLater(
  item: ScheduleItem,
  gen: SeededGen,
  cutoff: bigint,
): ScheduleItem {
  return { ...item, deletedAtMs: later(gen, cutoff) };
}

function createdLater(
  item: ScheduleItem,
  gen: SeededGen,
  cutoff: bigint,
): ScheduleItem {
  return { ...item, createdAtMs: later(gen, cutoff) };
}

function isDeletedAtOrAfter(item: ScheduleItem, cutoff: bigint): boolean {
  return item.deletedAtMs !== null && item.deletedAtMs >= cutoff;
}

function notDeletedBefore(item: ScheduleItem, cutoff: bigint): boolean {
  return item.deletedAtMs === null || item.deletedAtMs >= cutoff;
}

function changeOne(
  items: readonly ScheduleItem[],
  gen: SeededGen,
  change: (item: ScheduleItem) => ScheduleItem,
): ScheduleItem[] {
  if (items.length === 0) return [...items];
  const at = gen.nextInt(items.length);
  return items.map((item, i) => (i === at ? change(item) : item));
}

/** Changes `items` with events dated at or after `cutoff`. */
function mutate(
  gen: SeededGen,
  items: readonly ScheduleItem[],
  cutoff: bigint,
): ScheduleItem[] {
  let out: ScheduleItem[] = [...items];
  const times = gen.nextIntIn(1, 5);
  for (let step = 0; step < times; step++) {
    switch (gen.nextInt(5)) {
      case 0:
        out = [...out, addedItem(gen, cutoff)];
        break;
      // Deleted (first seen gone) at or after the cut-off. An item deleted earlier stays as it was.
      case 1:
        out = changeOne(out, gen, (it) =>
          notDeletedBefore(it, cutoff) ? deletedLater(it, gen, cutoff) : it,
        );
        break;
      // Seen again after a deletion that was itself at or after the cut-off.
      case 2:
        out = changeOne(out, gen, (it) =>
          isDeletedAtOrAfter(it, cutoff) ? { ...it, deletedAtMs: null } : it,
        );
        break;
      // Re-created at a later moment, but still at or after the cut-off.
      case 3:
        out = changeOne(out, gen, (it) =>
          it.createdAtMs >= cutoff ? createdLater(it, gen, cutoff) : it,
        );
        break;
      // A deletion moved to another moment at or after the cut-off.
      default:
        out = changeOne(out, gen, (it) =>
          isDeletedAtOrAfter(it, cutoff) ? deletedLater(it, gen, cutoff) : it,
        );
    }
  }
  return out;
}

describe("StabilityProperty", () => {
  it("changesAtOrAfterTheCutOffNeverChangeTheDay", () => {
    let withChange = 0;
    forAllCases("stability", 0x57ab1en, 1000, (gen) => {
      const generated = generateCase(gen);
      const s = generated.settings;
      const cutoff = epochStart(s, generated.n) - graceMs(s);
      // Some items are already late (created or deleted at or after the cut-off), some deleted earlier (excluded).
      const base = generated.items.map((item): ScheduleItem => {
        switch (gen.nextInt(6)) {
          case 0:
            return { ...item, createdAtMs: later(gen, cutoff) };
          case 1:
            return { ...item, deletedAtMs: later(gen, cutoff) };
          case 2:
            return {
              ...item,
              deletedAtMs:
                cutoff - 1n - BigInt(gen.nextIntIn(0, 600)) * MS_MINUTE,
            };
          default:
            return item;
        }
      });
      const changed = mutate(gen, base, cutoff);
      if (!valueEquals(changed, base)) withChange++;
      const before = buildDay(
        s,
        base,
        generated.n,
        noFilms(),
        noWeights(),
        noKeeps(),
      );
      const after = buildDay(
        s,
        changed,
        generated.n,
        noFilms(),
        noWeights(),
        noKeeps(),
      );
      expect(after.blocks).toEqual(before.blocks);
    });
    expect(withChange).toBeGreaterThan(600);
  });

  it("aChangeBeforeTheCutOffDoesChangeTheDay", () => {
    // The control: an item created before S - G joins the pool, so the lineup of day n changes.
    const s = testSettings({
      alignToGrid: false,
      epochHours: 1,
      startMinuteOfDay: 0,
    });
    const cutoff = epochStart(s, 0n) - graceMs(s);
    const base = [movie("1", 20), movie("2", 20)];
    const withNew = [
      ...base,
      testItem(idOf("3"), {
        runtimeMs: 20n * MS_MINUTE,
        createdAtMs: cutoff - 1n,
      }),
    ];
    const control = buildDay(s, base, 0n, noFilms(), noWeights(), noKeeps());
    expect(
      buildDay(s, withNew, 0n, noFilms(), noWeights(), noKeeps()).blocks,
    ).not.toEqual(control.blocks);
    const atCutoff = [
      ...base,
      testItem(idOf("3"), { runtimeMs: 20n * MS_MINUTE, createdAtMs: cutoff }),
    ];
    expect(
      buildDay(s, atCutoff, 0n, noFilms(), noWeights(), noKeeps()).blocks,
    ).toEqual(control.blocks);
  });
});
