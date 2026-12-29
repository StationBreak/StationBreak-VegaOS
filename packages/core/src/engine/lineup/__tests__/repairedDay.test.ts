// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { ScheduleBlock } from "../../../model/schedule";
import type { CanonicalId } from "../../../model/types";
import { NO_EXTRAS, type ChannelRules } from "../../../rules/types";
import { SERVER, USER } from "../../../testing/catalogFixtures";
import { idOf, movie, snapshot } from "../../../testing/snapshots";
import { channelDays, type ChannelDay } from "../channelDays";
import {
  createLineup,
  createLineupChannel,
  customSource,
} from "../lineup";
import { lostRepairedDay } from "../lostRepair";
import { repairedDay } from "../repairedDay";
import { StarterCatalog } from "../starterCatalog";

const HALF = 30n * 60n * 1000n;
// Noon UTC, and ten minutes past a half hour of it.
const AT = 1_792_411_200_000n + 10n * 60n * 1000n;

function rules(formatVersion: number): ChannelRules {
  return {
    formatVersion,
    name: null,
    seed: 7n,
    sources: [{ kind: "genre", name: "Comedy", extras: NO_EXTRAS }],
    exclusions: null,
    maxRating: null,
    ordering: null,
    timing: {
      blockLength: null,
      alignToGrid: null,
      epochHours: null,
      graceHours: null,
      gridMinutes: null,
      minRuntimeSeconds: null,
      broadcastDay: { utcOffsetMinutes: 0, start: null, extras: NO_EXTRAS },
      extras: NO_EXTRAS,
    },
    filler: null,
    filters: null,
    extras: NO_EXTRAS,
  };
}

function day(formatVersion: number): ChannelDay {
  const lineup = createLineup({
    serverId: SERVER,
    userId: USER,
    catalogVersion: StarterCatalog.VERSION,
    utcOffsetMinutes: 0,
    finalised: true,
    channels: [
      createLineupChannel({
        id: { idKind: "ChannelId", value: "custom-1" },
        defaultNumber: 100,
        numberOverride: null,
        nameOverride: null,
        state: "on",
        source: customSource(rules(formatVersion)),
        onSinceMs: 0n,
      }),
    ],
  });
  const items = [1, 2, 3, 4, 5, 6].map((n) =>
    movie(idOf(n), { genres: ["Comedy"], rating: "G" }),
  );
  const library = snapshot({ items });
  return channelDays(
    lineup,
    AT,
    (cutoffMs) => ({ ...library, cutoffMs }),
    { extrasFromMs: null },
  )[0];
}

const programme = (b: ScheduleBlock): CanonicalId | null =>
  b.content.kind === "Program" ? b.content.itemId : null;
const on = (d: ChannelDay, at: bigint): ScheduleBlock =>
  d.day.blocks.find((b) => at >= b.startMs && at < b.endMs)!;

describe.each([1, 5])("repairedDay, rules format %i", (format) => {
  const before = day(format);
  const pin = on(before, AT);
  // Everything goes but two titles, the one on air among the removed.
  const onAir = programme(pin)!;
  const stay = before.pool.map((i) => i.id).filter((id) => id !== onAir).slice(0, 2);
  const gone = new Set(
    before.pool.map((i) => i.id).filter((id) => !stay.includes(id)),
  );
  const after = repairedDay(before, AT, gone);
  const from = AT - (AT % HALF);

  it("keeps the removed programme on air to its end, and airs none after it", () => {
    expect(programme(on(after, AT))).toBe(onAir);
    expect(on(after, AT).endMs).toBeGreaterThanOrEqual(pin.endMs);
    const later = after.day.blocks.filter((b) => b.startMs >= pin.endMs);
    expect(later.some((b) => programme(b) !== null)).toBe(true);
    for (const b of later) {
      const id = programme(b);
      if (id !== null) expect(stay).toContain(id);
    }
    expect(after.pool.map((i) => i.id).sort()).toEqual([...stay].sort());
  });

  it("is a slate before the half hour, and the same from there at the same place", () => {
    expect(after.day.blocks[0]).toEqual({
      startMs: before.day.startMs,
      endMs: from,
      content: { kind: "Slate" },
    });
    for (let at = from; at < pin.endMs; at += 60_000n) {
      const was = on(before, at);
      const is = on(after, at);
      expect(programme(is)).toBe(programme(was));
      if (is.content.kind === "Program" && was.content.kind === "Program") {
        expect(is.content.mediaStartOffsetMs + at - is.startMs).toBe(
          was.content.mediaStartOffsetMs + at - was.startMs,
        );
      }
    }
  });

  it("covers the whole day with no gap", () => {
    const { blocks, startMs, endMs } = after.day;
    expect(blocks[0].startMs).toBe(startMs);
    expect(blocks[blocks.length - 1].endMs).toBe(endMs);
    for (let i = 1; i < blocks.length; i++) {
      expect(blocks[i].startMs).toBe(blocks[i - 1].endMs);
    }
  });

  it("does not lay out a day with nothing gone", () => {
    const lazy = {
      ...day(format),
      get day(): ChannelDay["day"] {
        throw new Error("laid out");
      },
    };
    expect(repairedDay(lazy, AT, new Set())).toBe(lazy);
  });

  it("is the same day when nothing of it is gone, or the moment is outside it", () => {
    expect(repairedDay(before, AT, new Set([idOf(99)]))).toBe(before);
    expect(repairedDay(before, before.day.endMs, gone)).toBe(before);
  });
});

describe("lostRepairedDay (Fire `LostRepair`)", () => {
  const before = day(5);
  const onAir = on(before, AT);
  const later = before.day.blocks.find(
    (b) => b.startMs >= onAir.endMs && programme(b) !== null,
  )!;

  it("changes only the blocks of the programmes gone, on air or later", () => {
    const gone = new Set([programme(later)!]);
    const after = lostRepairedDay(before, AT, gone);
    const changed = (b: ScheduleBlock) =>
      b.endMs > AT && gone.has(programme(b)!);
    const kept = before.day.blocks.filter((b) => !changed(b));
    for (const block of kept) expect(after.day.blocks).toContainEqual(block);
    expect(
      after.day.blocks.some((b) => b.endMs > AT && gone.has(programme(b)!)),
    ).toBe(false);
    for (let i = 1; i < after.day.blocks.length; i++) {
      expect(after.day.blocks[i]!.startMs).toBe(after.day.blocks[i - 1]!.endMs);
    }
    expect(after.pool.some((item) => gone.has(item.id))).toBe(false);
  });

  it("airs a successor in the slot of a block not yet on air, never in the one on air", () => {
    const successor = {
      ...before.pool.find((i) => i.id === programme(later))!,
      id: idOf(777),
    };
    const gone = new Set([programme(later)!, programme(onAir)!]);
    const after = lostRepairedDay(
      before,
      AT,
      gone,
      new Map([...gone].map((id) => [id, successor])),
    );
    expect(programme(on(after, later.startMs))).toBe(successor.id);
    expect(programme(on(after, AT))).not.toBe(successor.id);
    expect(after.pool).toContainEqual(successor);
  });

  it("fills the block on air too", () => {
    const gone = new Set([programme(onAir)!]);
    const after = lostRepairedDay(before, AT, gone);
    expect(programme(on(after, AT))).not.toBe(programme(onAir));
  });

  it("is the same day when nothing of it is gone", () => {
    expect(lostRepairedDay(before, AT, new Set([idOf(999)]))).toBe(before);
  });
});
