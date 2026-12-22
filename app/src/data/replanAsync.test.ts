import {
  canonicalId,
  CollectionNames,
} from "@stationbreak/core/src/model/types";
import { StepsCancelled } from "@stationbreak/core/src/engine/stepping";
import { SyntheticLibrary } from "@stationbreak/core/src/synthetic/syntheticLibrary";
import { snapshotOf } from "../runEngine";
import { planAndBuild } from "./plan";
import type { ViewerChoices } from "../channels/viewerChoices";

// The replan when the Channels screen closes is paced (the JS thread answers between steps) and gives what the sync one gives.
const NOW = 1_794_427_200_000n;
const LATER = NOW + 60_000n;
const ARGS = {
  server: canonicalId("5e".padStart(32, "0")),
  user: canonicalId("5f".padStart(32, "0")),
  nowMs: NOW,
  offsetMinutes: -300,
  collectionNames: new CollectionNames(new Map()),
  clock: () => 0,
};
/** A pacing clock that moves 100 ms per read: every step spends the budget, so every step ends in a pause. */
const busy = () => {
  let t = 0;
  return () => (t += 100);
};

describe("replanAsync on a big synthetic lineup", () => {
  const { snapshot, names } = snapshotOf(new SyntheticLibrary(1500));
  const loaded = planAndBuild(snapshot, names, ARGS);
  const first = loaded.lineup.channels.find((c) => c.state === "on");
  if (first === undefined) throw new Error("No channel is on.");
  const choices: ViewerChoices = [
    {
      id: first.id.value,
      state: "userHidden",
      numberOverride: null,
      optInConfirmed: false,
    },
  ];

  it("yields between steps (a pause for every channel's day) and equals the sync replan", async () => {
    const sync = planAndBuild(snapshot, names, {
      ...ARGS,
      choices,
      nowMs: LATER,
    });
    let pauses = 0;
    const paced = await loaded.replanAsync(
      choices,
      LATER,
      undefined,
      undefined,
      {
        pause: () => {
          pauses += 1;
          return Promise.resolve();
        },
        now: busy(),
      },
    );
    expect(pauses).toBeGreaterThanOrEqual(paced.days.length);
    expect(paced.lineup).toEqual(sync.lineup);
    expect(paced.days).toEqual(sync.days);
    expect(paced.channels).toEqual(sync.channels);
    expect(paced.boundaryMs).toBe(sync.boundaryMs);
  });

  it("a Reset channels plan is stored only when its keep is called", async () => {
    const told = jest.fn();
    const mine = planAndBuild(snapshot, names, { ...ARGS, onReplanned: told });
    const reset = await mine.replanAsync([], LATER, undefined, true);
    expect(told).not.toHaveBeenCalled();
    reset.keep?.();
    expect(told).toHaveBeenCalledWith(reset.lineup, reset.meta);
  });

  it("stops with StepsCancelled when given up, and tells the saver nothing", async () => {
    const told = jest.fn();
    const mine = planAndBuild(snapshot, names, { ...ARGS, onReplanned: told });
    let live = true;
    const done = mine.replanAsync(choices, LATER, undefined, undefined, {
      pause: () => {
        live = false;
        return Promise.resolve();
      },
      now: busy(),
      isLive: () => live,
    });
    await expect(done).rejects.toBeInstanceOf(StepsCancelled);
    expect(told).not.toHaveBeenCalled();
  });
});
