import { runEngine } from "../runEngine";
import { hiddenReasons } from "./plan";
import {
  channelNumber,
  type Lineup,
  type LineupChannel,
} from "@stationbreak/core/src/engine/lineup/lineup";
import type { ChannelDay } from "@stationbreak/core/src/engine/lineup/channelDays";
import type { ViewerChoices } from "../channels/viewerChoices";

// The Channels screen's close path: a lineup already in hand, planned again with the viewer's choices, with no second
// look at the library. Synthetic data only.

// 2026-11-11T20:00:00Z, a Wednesday evening: the moment runEngine.test.ts uses.
const NOW_MS = 1_794_427_200_000n;

type Run = ReturnType<typeof runEngine>;

/** A run over a small synthetic library, at a fixed moment, with a fixed clock. */
function setup(): Run {
  return runEngine({
    librarySize: 1000,
    nowMs: NOW_MS,
    offsetMinutes: 0,
    clock: () => 0,
  });
}

/** The first channel the lineup has on, in the lineup's own order. */
function firstOn(lineup: Lineup): LineupChannel {
  const on = lineup.channels.find((c) => c.state === "on");
  if (on === undefined) {
    throw new Error("The synthetic lineup has no channel on.");
  }
  return on;
}

/** The lineup's channel with `id`; the tests only ask for channels the lineup is known to hold. */
function channelWith(lineup: Lineup, id: string): LineupChannel {
  const found = lineup.channels.find((c) => c.id.value === id);
  if (found === undefined) {
    throw new Error("The lineup does not hold that channel.");
  }
  return found;
}

/** The ids of a lineup's channels, in the lineup's own order. */
function channelIds(lineup: Lineup): readonly string[] {
  return lineup.channels.map((c) => c.id.value);
}

describe("replan", () => {
  it("carries the boundary of the next day past the moment planned", () => {
    const run = setup();
    expect(run.boundaryMs).toBeGreaterThan(NOW_MS);
  });

  it("plans the same lineup again when the viewer changes nothing", async () => {
    const run = setup();
    const again = await run.replanAsync([], NOW_MS);
    expect(channelIds(again.lineup)).toEqual(channelIds(run.lineup));
  });

  it("hides a channel the viewer switches off, leaving the first run alone", async () => {
    const run = setup();
    const first = firstOn(run.lineup);
    const choices: ViewerChoices = [
      {
        id: first.id.value,
        state: "userHidden",
        numberOverride: null,
        optInConfirmed: false,
      },
    ];
    const again = await run.replanAsync(choices, NOW_MS);
    expect(channelWith(again.lineup, first.id.value).state).not.toBe("on");
    // The lineup the screen already holds is not touched by a replan.
    expect(channelWith(run.lineup, first.id.value).state).toBe("on");
  });

  it("gives a channel the number the viewer chose", async () => {
    const run = setup();
    const first = firstOn(run.lineup);
    const choices: ViewerChoices = [
      {
        id: first.id.value,
        state: "on",
        numberOverride: 777,
        optInConfirmed: false,
      },
    ];
    const again = await run.replanAsync(choices, NOW_MS);
    expect(channelNumber(channelWith(again.lineup, first.id.value))).toBe(777);
  });

  it("reports why each hidden day is hidden", () => {
    const run = setup();
    expect(hiddenReasons([]).size).toBe(0);
    // Every day of this run is shown, so none of them carries a reason.
    const shown = run.days.filter((day) => day.hidden === null);
    expect(hiddenReasons(shown).size).toBe(0);
    // A day the engine marked hidden, cast from the two fields the reasons map reads.
    const hidden = {
      channel: { id: { value: "starter:example-one" } },
      hidden: "NoMatches",
    } as unknown as ChannelDay;
    const reasons = hiddenReasons([hidden]);
    expect(reasons.get("starter:example-one")).toBe("NoMatches");
    expect(reasons.size).toBe(1);
  });
});
