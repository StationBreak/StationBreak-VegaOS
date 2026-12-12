// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { CanonicalId } from "@stationbreak/core/src/model/types";
import {
  dayRestorer,
  scheduledAt,
  type ChannelDay,
} from "@stationbreak/core/src/engine/lineup/channelDays";
import { lineupDayInputs } from "@stationbreak/core/src/engine/lineup/dayInputs";
import type { Lineup } from "@stationbreak/core/src/engine/lineup/lineup";
import {
  digestOf,
  type PersistedDays,
} from "@stationbreak/core/src/engine/lineup/persistedDays";
import { StarterCatalog } from "@stationbreak/core/src/engine/lineup/starterCatalog";
import type { StepOptions } from "@stationbreak/core/src/engine/stepping";
import { backgroundYield } from "./yieldNow";
import {
  BACKGROUND_BUDGET_MS,
  daysOptions,
  LOAD_BUDGET_MS,
  stepOptionsOf,
} from "./plan";

// The built days kept between starts (Fire's `PersistedDays`, core/engine/lineup/persistedDays.ts), as the server source uses them:
// the key of a set of days is made from the account, the libraries, the snapshot they were built from and the lineup; the set is
// loaded at a launch in place of a planner run and a pool pass, and saved after a build. Handed in as a port, so serverSource.ts names
// no storage API (noStorage.test.ts).

/** What the source asks of the kept days: `PersistedDays`' key, load and save. */
export type StoredDays = Pick<PersistedDays, "keyOf" | "load" | "save">;

/** What the days of one load are kept under: whose they are, which libraries and which snapshot they were built from. */
export interface DayContext {
  readonly server: CanonicalId;
  readonly user: CanonicalId;
  readonly libraries: readonly string[];
  /** `BuiltSnapshot.stamp`: the fetch that made the snapshot. */
  readonly stamp: string;
}

function keyedFor(
  days: StoredDays,
  ctx: DayContext,
  lineup: Lineup,
  atMs: bigint,
) {
  const scheduled = scheduledAt(lineup, atMs, daysOptions);
  const key = days.keyOf({
    account: { server: ctx.server, user: ctx.user },
    libraries: ctx.libraries,
    stamp: ctx.stamp,
    utcOffsetMinutes: lineup.utcOffsetMinutes,
    inputs: digestOf(lineupDayInputs(lineup, daysOptions.extrasFromMs)),
    catalog: StarterCatalog.VERSION,
    scheduled,
  });
  return { scheduled, key };
}

/** The days kept for `lineup` at `atMs` (Fire's `PersistedDays.load`): null for none. Paced by `pacing`. */
export function loadDays(
  days: StoredDays,
  ctx: DayContext,
  lineup: Lineup,
  atMs: bigint,
  pacing: Partial<StepOptions>,
): Promise<ChannelDay[] | null> {
  const { scheduled, key } = keyedFor(days, ctx, lineup, atMs);
  return days.load(
    { server: ctx.server, user: ctx.user },
    key,
    scheduled,
    dayRestorer(lineup, daysOptions),
    stepOptionsOf(pacing, LOAD_BUDGET_MS),
  );
}

/** Keeps `built`, the days of `lineup` at `atMs` (Fire's `PersistedDays.save`). Paced by `pacing`; false when not written. */
export function saveDays(
  days: StoredDays,
  ctx: DayContext,
  lineup: Lineup,
  atMs: bigint,
  built: readonly ChannelDay[],
  pacing: Partial<StepOptions>,
): Promise<boolean> {
  const { key } = keyedFor(days, ctx, lineup, atMs);
  return days.save(
    { server: ctx.server, user: ctx.user },
    key,
    built,
    // Behind the screen, while the viewer plays: the shorter slices of the background preparation.
    stepOptionsOf(pacing, BACKGROUND_BUDGET_MS, backgroundYield),
  );
}
