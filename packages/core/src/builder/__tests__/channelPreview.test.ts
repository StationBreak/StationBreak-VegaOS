// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { createLineup, createLineupChannel } from "../../engine/lineup/lineup";
import { customSource, starterSource } from "../../engine/lineup/lineup";
import { runSync } from "../../engine/stepping";
import { channelId } from "../../model/channelId";
import { canonicalId, type RuleSnapshot } from "../../model/types";
import { readRulesText } from "../../rules/reader";
import type { ChannelRules } from "../../rules/types";
import { movie, snapshot } from "../../testing/snapshots";
import { draftFromRules, type ChannelDraft } from "../channelDraft";
import { previewSteps, type PreviewRequest } from "../channelPreview";

// The cases of the reference's `ChannelPreviewsTest.kt` (Fire v1.0.0) that bear on the pure preview.

const id = (n: number) => canonicalId(n.toString(16).padStart(32, "0"));
const HOUR = 3_600_000n;
const NOON = 1_750_000_000_000n;

const film = (n: number, genre = "Comedy", rating = "G") => ({
  ...movie(id(n), { genres: [genre], rating, runtimeMs: 2n * HOUR }),
  name: `Film ${n}`,
});

const library = snapshot({
  items: [1, 2, 3, 4, 5, 6, 7]
    .map((n) => film(n))
    .concat(film(8, "Horror", "R")),
});

function draft(change: Partial<ChannelDraft> = {}): ChannelDraft {
  return {
    name: "Mine",
    sources: [{ kind: "genre", key: "Comedy", label: "Comedy" }],
    leaveOut: [],
    filters: {
      genres: [],
      yearFrom: null,
      yearTo: null,
      minMinutes: null,
      maxMinutes: null,
      only: null,
      maxRating: null,
    },
    order: "shuffle",
    seriesCap: 3,
    filmCap: 1,
    kept: [],
    tier: null,
    number: null,
    numberChosen: false,
    seed: 42n,
    adult: false,
    ...change,
  };
}

function rulesOf(extra: object = {}): ChannelRules {
  const result = readRulesText(
    JSON.stringify({
      formatVersion: 3,
      seed: "7",
      sources: [{ type: "genre", name: "Comedy" }],
      timing: { broadcastDay: { utcOffsetMinutes: 0, start: "06:00" } },
      ...extra,
    }),
  );
  if (result.kind !== "ok") throw new Error(result.kind);
  return result.rules;
}

const lineupChannel = (
  key: string,
  number: number,
  source: ReturnType<typeof customSource | typeof starterSource>,
) =>
  createLineupChannel({
    id: channelId(key),
    defaultNumber: number,
    numberOverride: null,
    nameOverride: null,
    state: "on",
    source,
    onSinceMs: 0n,
  });

const lineup = createLineup({
  serverId: id(100),
  userId: id(101),
  catalogVersion: 34,
  utcOffsetMinutes: 0,
  finalised: true,
  channels: [
    lineupChannel("custom:a", 600, customSource(rulesOf())),
    lineupChannel(
      "starter:after-hours",
      500,
      starterSource({
        recipeKey: "after-hours",
        edited: false,
        rules: rulesOf(),
      }),
    ),
  ],
});

function preview(
  change: Partial<PreviewRequest> = {},
  read: (cutoffMs: bigint) => RuleSnapshot = () => library,
) {
  return runSync(
    previewSteps({
      draft: draft(),
      editing: null,
      origin: null,
      lineup,
      atMs: NOON,
      readSnapshot: read,
      adultAllowed: false,
      ...change,
    }),
  );
}

describe("previewSteps", () => {
  it("counts the pool and lists what airs next", () => {
    const result = preview();
    if (result.kind !== "ready") throw new Error(result.kind);
    expect(result.itemCount).toBe(7);
    expect(result.totalRuntimeMinutes).toBe(7 * 120);
    expect(result.next).toHaveLength(12);
    expect(result.next[0].name).toMatch(/^Film /);
    expect(result.next[0].minutes).toBe(120);
    expect(result.skipped).toEqual([]);
  });

  it("uses the draft's seed", () => {
    const names = (seed: bigint) => {
      const result = preview({ draft: draft({ seed }) });
      return result.kind === "ready" ? result.next.map((i) => i.name) : [];
    };
    expect(names(42n)).toEqual(names(42n));
    expect(names(42n)).not.toEqual(names(43n));
  });

  it("says nothing fits, after one read", () => {
    let reads = 0;
    const result = preview(
      {
        draft: draft({
          sources: [{ kind: "genre", key: "Western", label: "Western" }],
        }),
      },
      () => (reads++, library),
    );
    expect(result).toEqual({ kind: "nothingFits", skipped: [] });
    expect(reads).toBe(1);
  });

  it("lists the pick a kids channel leaves out", () => {
    const result = preview({
      draft: draft({
        tier: "tots",
        sources: [
          { kind: "genre", key: "Comedy", label: "Comedy" },
          { kind: "pick", key: id(8), label: "Scary" },
        ],
      }),
    });
    if (result.kind === "unavailable") throw new Error(result.kind);
    expect(result.skipped).toEqual([
      { label: "Scary", reason: "notMadeForKids" },
    ]);
  });

  it("is unavailable, not empty, when it cannot be worked out", () => {
    const failing = () => {
      throw new Error("no library");
    };
    expect(preview({}, failing)).toEqual({ kind: "unavailable" });
    expect(preview({ editing: channelId("custom:gone") }).kind).toBe(
      "unavailable",
    );
    const kept = draftFromRules(
      rulesOf({ ordering: { mode: "chronological" } }),
      (s) => s.key,
    );
    expect(preview({ draft: kept }).kind).toBe("unavailable");
  });

  it("previews an edit of a custom channel and a copy of it", () => {
    const a = channelId("custom:a");
    expect(preview({ editing: a }).kind).toBe("ready");
    expect(preview({ origin: a }).kind).toBe("ready");
  });

  it("makes no copy of an adult channel without Pro", () => {
    const origin = channelId("starter:after-hours");
    expect(preview({ origin }).kind).toBe("unavailable");
    expect(preview({ origin, adultAllowed: true }).kind).toBe("ready");
  });
});
