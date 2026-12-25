// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// Runs in the app's Jest so core is compiled by the app's Babel, as on the device: `{ ...fields, get day() }` there became
// Object.assign, which read the getter and laid out every restored day during the restore (#903).
import { channelDays, dayRestorer, scheduledAt } from "@stationbreak/core";
import {
  canonicalId,
  CollectionNames,
} from "@stationbreak/core/src/model/types";
import { SyntheticLibrary } from "@stationbreak/core/src/synthetic/syntheticLibrary";
import { snapshotOf } from "../runEngine";
import { daysOptions, planAndBuild } from "./plan";

it("a restored day is not laid out until it is read", () => {
  const { snapshot, names } = snapshotOf(new SyntheticLibrary(300));
  const nowMs = 1_794_427_200_000n;
  const { lineup } = planAndBuild(snapshot, names, {
    server: canonicalId("5e".padStart(32, "0")),
    user: canonicalId("5f".padStart(32, "0")),
    nowMs,
    offsetMinutes: -300,
    collectionNames: new CollectionNames(new Map()),
    clock: () => 0,
  });
  const built = [
    ...channelDays(
      lineup,
      nowMs,
      (cutoffMs) => ({ ...snapshot, cutoffMs }),
      daysOptions(),
    ),
  ];
  const [s] = scheduledAt(lineup, nowMs, daysOptions());
  const day = built.find((d) => d.channel.id.value === s.channel.id.value)!;
  // Laying a day out reads its pool; making the day back must not.
  let reads = 0;
  const pool = new Proxy(day.pool, {
    get: (target, key, receiver) => {
      reads += 1;
      return Reflect.get(target, key, receiver) as unknown;
    },
  });
  const restored = dayRestorer(lineup, daysOptions())(s, {
    pool,
    films: day.films,
    weights: day.weights,
    keeps: day.keeps!,
    homed: day.homed!,
    hidden: day.hidden,
  });
  expect(reads).toBe(0);
  expect(restored.day.blocks).toEqual(day.day.blocks);
  expect(reads).toBeGreaterThan(0);
});
