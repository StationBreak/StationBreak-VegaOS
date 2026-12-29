import {
  canonicalId,
  CollectionNames,
} from "@stationbreak/core/src/model/types";
import { SyntheticLibrary } from "@stationbreak/core/src/synthetic/syntheticLibrary";
import {
  decodeLineup,
  encodeLineup,
} from "@stationbreak/core/src/engine/lineup/lineupCodec";
import {
  channelNumber,
  copyLineupChannel,
  customSource,
  starterSource,
  type ChannelSource,
} from "@stationbreak/core/src/engine/lineup/lineup";
import {
  genre,
  rules,
} from "@stationbreak/core/src/testing/lineupCodecFixtures";
import {
  MovedNotice,
  movedNotice,
} from "@stationbreak/core/src/engine/lineup/movedNotice";
import { refreshMeta } from "@stationbreak/core/src/engine/lineup/refreshMeta";
import { snapshotOf } from "../runEngine";
import type { ViewerChoices } from "../channels/viewerChoices";
import { planAndBuild, planAndBuildAsync, type PlanArgs } from "./plan";

// The lineup planned from the stored one (Fire's `LineupService.plannedFrom`: the planner's refresh of a rolled stored lineup),
// not from nothing. Synthetic data only.

type StarterSource = Extract<ChannelSource, { kind: "starter" }>;

const SERVER = canonicalId("5e".padStart(32, "0"));
const USER = canonicalId("5f".padStart(32, "0"));
const NOW = 1_794_427_200_000n;
const DAY = 24n * 3_600_000n;
const { snapshot, names } = snapshotOf(new SyntheticLibrary(300));

const ARGS: PlanArgs = {
  server: SERVER,
  user: USER,
  nowMs: NOW,
  offsetMinutes: -300,
  collectionNames: new CollectionNames(new Map()),
  clock: () => 0,
};

// What a restart sees: the lineup and its meta through the file's own bytes.
function stored(planned: ReturnType<typeof planAndBuild>) {
  const back = decodeLineup(encodeLineup(planned.lineup, planned.meta));
  if (back.kind !== "loaded") throw new Error("the file did not read back");
  return { lineup: back.lineup, meta: back.meta };
}
const bytes = (p: ReturnType<typeof planAndBuild>) =>
  new TextDecoder().decode(encodeLineup(p.lineup, p.meta));

describe("planning from the stored lineup", () => {
  it("an unchanged library refreshes to the lineup that was stored, at the same moment and the next day", () => {
    const first = planAndBuild(snapshot, names, ARGS);
    for (const nowMs of [NOW, NOW + DAY]) {
      const again = planAndBuild(snapshot, names, {
        ...ARGS,
        nowMs,
        stored: stored(first),
      });
      const fromMemory = planAndBuild(snapshot, names, {
        ...ARGS,
        nowMs,
        stored: { lineup: first.lineup, meta: first.meta },
      });
      // The file changes nothing: the decoded lineup refreshes exactly as the one in memory does.
      expect(bytes(again)).toBe(bytes(fromMemory));
      expect(again.lineup.channels.map((c) => c.id.value)).toEqual(
        first.lineup.channels.map((c) => c.id.value),
      );
    }
    const sameMoment = planAndBuild(snapshot, names, {
      ...ARGS,
      stored: stored(first),
    });
    expect(bytes(sameMoment)).toBe(bytes(first));
  });

  it("the async build refreshes to the same lineup as the sync one", async () => {
    const first = planAndBuild(snapshot, names, ARGS);
    const sync = planAndBuild(snapshot, names, {
      ...ARGS,
      nowMs: NOW + DAY,
      stored: stored(first),
    });
    const paced = await planAndBuildAsync(
      snapshot,
      names,
      { ...ARGS, nowMs: NOW + DAY, stored: stored(first) },
      { pause: async () => undefined, now: () => 0 },
    );
    expect(bytes(paced)).toBe(bytes(sync));
  });

  it("keeps what the stored lineup holds that a plan from nothing would not: the viewer's number and mark", () => {
    const first = planAndBuild(snapshot, names, ARGS);
    const on = first.lineup.channels.find((c) => c.state === "on")!;
    const choices: ViewerChoices = [
      {
        id: on.id.value,
        state: "on",
        numberOverride: 991,
        optInConfirmed: false,
      },
    ];
    const edited = planAndBuild(snapshot, names, { ...ARGS, choices });
    const restart = planAndBuild(snapshot, names, {
      ...ARGS,
      nowMs: NOW + DAY,
      stored: stored(edited),
    });
    const kept = restart.lineup.channels.find(
      (c) => c.id.value === on.id.value,
    )!;
    expect(channelNumber(kept)).toBe(991);
    expect(kept.chosenByViewer).toBe(true);
  });

  it("records the libraries the plan used, sorted, and the give-up of a plan without collections", () => {
    const planned = planAndBuild(snapshot, names, {
      ...ARGS,
      libraries: ["b".repeat(32), "a".repeat(32)],
      withoutCollections: true,
    });
    expect(planned.meta.plannedLibraries).toEqual([
      "a".repeat(32),
      "b".repeat(32),
    ]);
    // A finalised lineup never goes back to waiting for a pass, so the flag says nothing and is not recorded.
    expect(planned.lineup.finalised).toBe(true);
    expect(planned.meta.plannedWithoutCollections).toBe(false);
  });

  it("carries the stored meta's fields a plan here does not own", () => {
    const first = planAndBuild(snapshot, names, ARGS);
    const meta = refreshMeta({ extrasFromMs: 7n, plannedGeneration: 9n });
    const again = planAndBuild(snapshot, names, {
      ...ARGS,
      stored: { lineup: first.lineup, meta },
    });
    expect(again.meta.extrasFromMs).toBe(7n);
  });

  describe("replan", () => {
    it("with the viewer's choices plans from the stored lineup again and tells the saver", async () => {
      const first = planAndBuild(snapshot, names, ARGS);
      const told: string[] = [];
      const loaded = planAndBuild(snapshot, names, {
        ...ARGS,
        stored: stored(first),
        onReplanned: (lineup) => told.push(`${lineup.channels.length}`),
      });
      const on = loaded.lineup.channels.find((c) => c.state === "on")!;
      const hidden = await loaded.replanAsync(
        [
          {
            id: on.id.value,
            state: "userHidden",
            numberOverride: null,
            optInConfirmed: false,
          },
        ],
        NOW,
      );
      expect(
        hidden.lineup.channels.find((c) => c.id.value === on.id.value)!.state,
      ).toBe("userHidden");
      expect(told).toHaveLength(1);
      // Told once more for each further replan, from the same stored base.
      await hidden.replanAsync([], NOW);
      expect(told).toHaveLength(2);
    });

    it("with no choices (Reset channels) plans from nothing: the stored marks do not come back", async () => {
      const first = planAndBuild(snapshot, names, ARGS);
      const on = first.lineup.channels.find((c) => c.state === "on")!;
      const edited = planAndBuild(snapshot, names, {
        ...ARGS,
        choices: [
          {
            id: on.id.value,
            state: "on",
            numberOverride: 992,
            optInConfirmed: false,
          },
        ],
      });
      const loaded = planAndBuild(snapshot, names, {
        ...ARGS,
        stored: stored(edited),
      });
      const reset = await loaded.replanAsync([], NOW);
      expect(bytes(reset)).toBe(bytes(first));
    });

    it("Reset channels keeps the moved notice of a channel it keeps", () => {
      const first = planAndBuild(snapshot, names, ARGS);
      const mine = first.lineup.channels.find(
        (c) => c.source.kind === "starter" && c.state === "on",
      )!;
      const notice = movedNotice(mine.id, 40, 12, MovedNotice.dayOf(NOW));
      const replaced = {
        ...first.lineup,
        channels: first.lineup.channels.map((c) =>
          c === mine
            ? copyLineupChannel(c, {
                source: customSource(rules("Mine", [genre("Drama")])),
              })
            : c,
        ),
        movedNotices: [notice],
      };
      const reset = planAndBuild(snapshot, names, {
        ...ARGS,
        replacedOnReset: replaced,
      });
      expect(reset.lineup.movedNotices).toEqual([notice]);
    });
  });
});

describe("the move marker (rules format 7)", () => {
  it("moves a stored edited starter once its day starts after the marker, and not without one", () => {
    const first = planAndBuild(snapshot, names, ARGS);
    const target = first.lineup.channels.find(
      (c) => c.source.kind === "starter" && c.state === "on",
    )!;
    const lineup = {
      ...first.lineup,
      channels: first.lineup.channels.map((c) =>
        c === target
          ? copyLineupChannel(c, {
              source: starterSource({
                recipeKey: (c.source as StarterSource).recipeKey,
                edited: true,
                rules: rules("Mine", [genre("Drama")]),
              }),
            })
          : c,
      ),
    };
    const formatAt = (moveMarkerMs: bigint | null) => {
      const planned = planAndBuild(snapshot, names, {
        ...ARGS,
        nowMs: NOW + 2n * DAY,
        stored: { lineup, meta: first.meta },
        moveMarkerMs,
      });
      const c = planned.lineup.channels.find(
        (x) => x.id.value === target.id.value,
      )!;
      return (c.source as StarterSource).rules.formatVersion;
    };
    expect(formatAt(null)).toBe(1);
    expect(formatAt(NOW)).toBe(7);
    expect(formatAt(NOW + 3n * DAY)).toBe(1);
  });
});
