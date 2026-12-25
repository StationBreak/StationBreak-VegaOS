import {
  canonicalId,
  CollectionNames,
} from "@stationbreak/core/src/model/types";
import { SyntheticLibrary } from "@stationbreak/core/src/synthetic/syntheticLibrary";
import {
  dayRestorer,
  scheduledAt,
} from "@stationbreak/core/src/engine/lineup/channelDays";
import { TITLE_KEEPS_NONE } from "@stationbreak/core/src/model/schedule";
import { snapshotOf } from "../runEngine";
import { daysOptions, planAndBuild } from "./plan";

// The app's Babel preset compiles core here as Metro does, so this sees what the core tests (tsc) cannot.
describe("a restored day", () => {
  it("is not laid out until it is read", () => {
    const { snapshot, names } = snapshotOf(new SyntheticLibrary(300));
    const nowMs = 1_794_427_200_000n;
    const planned = planAndBuild(snapshot, names, {
      server: canonicalId("5e".padStart(32, "0")),
      user: canonicalId("5f".padStart(32, "0")),
      nowMs,
      offsetMinutes: -300,
      collectionNames: new CollectionNames(new Map()),
      clock: () => 0,
    });
    const built = planned.days.find((d) => d.hidden === null)!;
    const s = scheduledAt(planned.lineup, nowMs, daysOptions()).find(
      (x) => x.channel.id.value === built.channel.id.value,
    )!;
    const restored = dayRestorer(planned.lineup, daysOptions())(s, {
      ...built,
      keeps: built.keeps ?? TITLE_KEEPS_NONE,
    });

    expect(Object.getOwnPropertyDescriptor(restored, "day")?.get).toBeDefined();
    expect(restored.day.blocks).toEqual(built.day.blocks);
    expect(restored.day).toBe(restored.day);
  });
});
