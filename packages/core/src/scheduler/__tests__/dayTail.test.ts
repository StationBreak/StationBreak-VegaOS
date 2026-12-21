// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { epochMs } from "../../model/schedule";
import type { ScheduleBlock, SchedulerSettings } from "../../model/schedule";
import {
  ModelError,
  type CanonicalId,
  type ScheduleItem,
} from "../../model/types";
import {
  MS_HOUR,
  MS_MINUTE,
  idOf,
  movie,
  noFilms,
  noKeeps,
  noWeights,
  testSettings,
} from "../../testing/schedulerSupport";
import { KotlinRandom } from "../../synthetic/kotlinRandom";
import { buildDay } from "../day";
import { composedDay, layoutTail } from "../dayTail";
import { epochStart } from "../epochs";

// Ported from DayTailTest.kt.

const settings: SchedulerSettings = testSettings({
  orderingMode: "chronological",
});
const pool = [movie("a", 30), movie("b", 30), movie("c", 60), movie("d", 30)];
const n = 20_000n;
const dayStart = epochStart(settings, n);
const dayEnd = dayStart + epochMs(settings);

function tail(
  from: bigint,
  aired: ReadonlySet<CanonicalId> = new Set(),
  items: readonly ScheduleItem[] = pool,
  s: SchedulerSettings = settings,
): readonly ScheduleBlock[] {
  return layoutTail(
    s,
    items,
    n,
    noFilms(),
    noWeights(),
    from,
    aired,
    [],
    noKeeps(),
  );
}

function ids(blocks: readonly ScheduleBlock[]): CanonicalId[] {
  return blocks.flatMap((it) =>
    it.content.kind === "Program" ? [it.content.itemId] : [],
  );
}

/** Kotlin's `List.shuffled(Random(seed))`: Fisher-Yates from the end, each swap partner drawn with `nextInt(i + 1)`. */
function shuffledWith(items: readonly ScheduleItem[], seed: number) {
  const random = new KotlinRandom(seed);
  const out = [...items];
  for (let i = out.length - 1; i >= 1; i--) {
    const j = random.nextInt(i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

describe("DayTail", () => {
  it("tail_coversFromToDayEnd_contiguous", () => {
    for (const from of [
      dayStart,
      dayStart + 7n * MS_HOUR + 10n * MS_MINUTE,
      dayEnd - 40n * MS_MINUTE,
    ]) {
      const blocks = tail(from);
      expect(blocks[0].startMs).toBe(from);
      expect(blocks[blocks.length - 1].endMs).toBe(dayEnd);
      for (let index = 1; index < blocks.length; index++) {
        expect(blocks[index - 1].endMs).toBe(blocks[index].startMs);
      }
    }
    expect(tail(dayEnd)).toEqual([]);
  });

  it("tail_skipsAiredRuns_unlessCycleWouldEmpty", () => {
    const from = dayStart + 3n * MS_HOUR;
    const aired = new Set([idOf("a"), idOf("b")]);
    const blocks = tail(from, aired);
    expect(ids(blocks).every((it) => !aired.has(it))).toBe(true);
    expect(ids(blocks).length).toBeGreaterThan(0);
    const all = new Set(pool.map((it) => it.id));
    const full = tail(from, all);
    expect(full).toEqual(tail(from));
    expect(full[full.length - 1].endMs).toBe(dayEnd);
  });

  it("tail_isDeterministic_anyPoolOrder", () => {
    const from = dayStart + 5n * MS_HOUR;
    for (const mode of ["shuffle", "chronological"] as const) {
      const s = testSettings({ orderingMode: mode });
      expect(tail(from, new Set(), [...pool].reverse(), s)).toEqual(
        tail(from, new Set(), pool, s),
      );
      const mixed = shuffledWith(pool, 3);
      expect(tail(from, new Set(), mixed, s)).toEqual(
        tail(from, new Set(), pool, s),
      );
    }
  });

  it("tail_fromDayStart_noneAired_equalsBuildDay", () => {
    for (const mode of ["shuffle", "chronological"] as const) {
      const s = testSettings({ orderingMode: mode });
      const built = buildDay(s, pool, n, noFilms(), noWeights());
      expect(tail(dayStart, new Set(), built.pool, s)).toEqual(built.blocks);
    }
  });

  it("tail_emptyPool_isOneSlate", () => {
    const from = dayStart + MS_HOUR;
    expect(tail(from, new Set(), [])).toEqual([
      { startMs: from, endMs: dayEnd, content: { kind: "Slate" } },
    ]);
  });

  // Port guards (not in the reference): a past airing must have ended by the tail's start, and the pool must be the
  // day's airable pool, so a spread tail never meets an on-air airing or a runtime under a second.
  it("port_tail_rejectsAPastAiringStillOnAirOrAnUnairablePool", () => {
    const from = dayStart + 2n * MS_HOUR;
    const spread = { ...settings, leftover: "Spread" as const };
    const onAir = { item: pool[0], endMs: from + MS_MINUTE };
    expect(() =>
      layoutTail(
        spread,
        pool,
        n,
        noFilms(),
        noWeights(),
        from,
        new Set([pool[0].id]),
        [onAir],
        noKeeps(),
      ),
    ).toThrow(ModelError);
    const ended = { item: pool[0], endMs: from };
    expect(() =>
      layoutTail(
        spread,
        pool,
        n,
        noFilms(),
        noWeights(),
        from,
        new Set([pool[0].id]),
        [ended],
        noKeeps(),
      ),
    ).not.toThrow();
    const tooShort = { ...movie("e", 30), runtimeMs: 500n };
    expect(() => tail(from, new Set(), [...pool, tooShort], spread)).toThrow(
      ModelError,
    );
  });

  it("composedDay_rejectsAGapOrOverlap", () => {
    const day = buildDay(settings, pool, n, noFilms(), noWeights());
    const b = day.blocks;
    const gap = [{ ...b[0], endMs: b[0].endMs - 1n }, ...b.slice(1)];
    // The production code throws the model's own error for a rejected input (the Kotlin `require`).
    expect(() => composedDay(n, day.startMs, day.endMs, gap, day.pool)).toThrow(
      ModelError,
    );
    const overlap = [{ ...b[0], endMs: b[0].endMs + 1n }, ...b.slice(1)];
    expect(() =>
      composedDay(n, day.startMs, day.endMs, overlap, day.pool),
    ).toThrow(ModelError);
    expect(() =>
      composedDay(n, day.startMs, day.endMs, b.slice(0, -1), day.pool),
    ).toThrow(ModelError);
    expect(() => composedDay(n, day.startMs, day.endMs, [], day.pool)).toThrow(
      ModelError,
    );
  });

  it("composedDay_whatsOnMatchesBlocks", () => {
    const built = buildDay(settings, pool, n, noFilms(), noWeights());
    const day = composedDay(
      n,
      built.startMs,
      built.endMs,
      built.blocks,
      built.pool,
    );
    expect(day.n).toBe(n);
    expect(day.pool).toEqual(built.pool);
    for (const block of day.blocks) {
      for (const t of [block.startMs, block.endMs - 1n]) {
        const on = day.whatsOn(t, 2);
        expect(on.block).toEqual(block);
        expect(on).toEqual(built.whatsOn(t, 2));
      }
    }
  });
});
