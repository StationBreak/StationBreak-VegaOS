import {
  canonicalId,
  CollectionNames,
} from "@stationbreak/core/src/model/types";
import { SyntheticLibrary } from "@stationbreak/core/src/synthetic/syntheticLibrary";
import {
  createLineup,
  createLineupChannel,
  customSource,
} from "@stationbreak/core/src/engine/lineup/lineup";
import { channelId } from "@stationbreak/core/src/model/channelId";
import { householdFor } from "@stationbreak/core/src/engine/lineup/lineupRoll";
import { snapshotOf } from "../runEngine";
import { planAndBuild, type PlanArgs } from "./plan";

// "Use my collections" at library setup, as Fire's `LineupService.chooseAtSetup` does it (core/domain HouseholdSettingTest, the
// `setup*` cases): a lineup planned from nothing takes the switch, one not finalised is flipped at once, one finalised waits for the
// next broadcast-day boundary. Synthetic data only.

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

describe("the setup switch in the plan", () => {
  it("setupWithNoLineupPlansTheFirstOneWithTheSwitch: off is kept on the first lineup", () => {
    const planned = planAndBuild(snapshot, names, {
      ...ARGS,
      useMyCollections: false,
    });
    expect(planned.lineup.useMyCollections).toBe(false);
    expect(planned.lineup.finalised).toBe(true);
  });

  it("setupWithNoLineupAndTheSwitchOnKeepsTheDefault, and no switch is on", () => {
    expect(
      planAndBuild(snapshot, names, { ...ARGS, useMyCollections: true }).lineup
        .useMyCollections,
    ).toBe(true);
    expect(planAndBuild(snapshot, names, ARGS).lineup.useMyCollections).toBe(
      true,
    );
  });

  it("setupFlipsALineupThatIsNotFinalisedAtOnce", () => {
    const first = planAndBuild(snapshot, names, ARGS);
    const unfinalised = createLineup({ ...first.lineup, finalised: false });
    const planned = planAndBuild(snapshot, names, {
      ...ARGS,
      stored: { lineup: unfinalised, meta: first.meta },
      useMyCollections: false,
    });
    expect(planned.lineup.useMyCollections).toBe(false);
    expect(householdFor(planned.lineup, NOW)).toBe(false);
  });

  it("a lineup that is not finalised keeps a channel the viewer built, on the shelf too", () => {
    const first = planAndBuild(snapshot, names, ARGS);
    const source = first.lineup.channels.find(
      (c) => c.source.kind === "starter",
    )!.source;
    if (source.kind !== "starter") throw new Error("setup");
    const mine = createLineupChannel({
      id: channelId("custom:mine"),
      defaultNumber: 900,
      numberOverride: null,
      nameOverride: "Mine",
      state: "shelf",
      source: customSource(source.rules),
      onSinceMs: 5n,
    });
    const unfinalised = createLineup({
      ...first.lineup,
      finalised: false,
      channels: [mine],
    });
    const planned = planAndBuild(snapshot, names, {
      ...ARGS,
      stored: { lineup: unfinalised, meta: first.meta },
    });
    expect(planned.lineup.channels.map((c) => c.id.value)).toContain(
      "custom:mine",
    );
  });

  it("setupOnAFinalisedLineupWaitsForTomorrow: today keeps the flag, the next boundary takes the change", () => {
    const first = planAndBuild(snapshot, names, ARGS);
    expect(first.lineup.finalised).toBe(true);
    const planned = planAndBuild(snapshot, names, {
      ...ARGS,
      stored: { lineup: first.lineup, meta: first.meta },
      useMyCollections: false,
    });
    expect(planned.lineup.useMyCollections).toBe(false);
    expect(householdFor(planned.lineup, NOW)).toBe(true);
    expect(householdFor(planned.lineup, planned.boundaryMs)).toBe(false);
    expect(householdFor(planned.lineup, NOW + DAY)).toBe(false);
    expect(planned.meta.replanFromMs).toBe(planned.boundaryMs);
  });

  it("an unchanged switch leaves a finalised lineup's own flag alone", () => {
    const off = planAndBuild(snapshot, names, {
      ...ARGS,
      useMyCollections: false,
    });
    const again = planAndBuild(snapshot, names, {
      ...ARGS,
      stored: { lineup: off.lineup, meta: off.meta },
    });
    expect(again.lineup.useMyCollections).toBe(false);
    expect(again.meta.replanFromMs).toBeNull();
  });

  it("a replan (the Channels screen's close) keeps the switch", async () => {
    const first = planAndBuild(snapshot, names, ARGS);
    const planned = planAndBuild(snapshot, names, {
      ...ARGS,
      stored: { lineup: first.lineup, meta: first.meta },
      useMyCollections: false,
    });
    const again = await planned.replanAsync([], NOW);
    expect(again.lineup.useMyCollections).toBe(false);
  });

  it("a replan given the switch applies it as at setup, and the next replan keeps it", async () => {
    const first = planAndBuild(snapshot, names, ARGS);
    const planned = planAndBuild(snapshot, names, {
      ...ARGS,
      stored: { lineup: first.lineup, meta: first.meta },
    });
    const off = await planned.replanAsync([], NOW, false);
    expect(off.lineup.useMyCollections).toBe(false);
    expect(householdFor(off.lineup, NOW)).toBe(true);
    expect(householdFor(off.lineup, planned.boundaryMs)).toBe(false);
    expect(off.meta.replanFromMs).toBe(planned.boundaryMs);
    expect((await off.replanAsync([], NOW)).lineup.useMyCollections).toBe(
      false,
    );
    expect((await off.replanAsync([], NOW, true)).lineup.useMyCollections).toBe(
      true,
    );
  });
});
