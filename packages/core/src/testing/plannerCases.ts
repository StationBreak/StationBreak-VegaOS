// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { CollectionNames, type RuleSnapshot } from "../model/types";
import { NO_EXTRAS, type ChannelRules } from "../rules/types";
import {
  createLineupChannel,
  customSource,
  type Lineup,
} from "../engine/lineup/lineup";
import type { PlanOptions } from "../engine/lineup/lineupPlanner";
import { SERVER, USER } from "./catalogFixtures";
import { nextDayStart } from "./plannerFixtures";
import { syntheticSnapshot } from "../synthetic/syntheticSnapshot";

// The planner's cases for the sync-versus-steps comparison: the same inputs for every way of driving the planner. A case is
// given a `plan` function and gives back the lineup it makes (sync or paced: the cases do not know which).

export type Plan = (
  current: Lineup | null,
  snap: RuleSnapshot,
  nowMs: bigint,
  options?: PlanOptions,
) => Lineup | Promise<Lineup>;

export interface PlannerCase {
  readonly name: string;
  readonly run: (plan: Plan) => Promise<Lineup>;
}

export const NAMES = new CollectionNames(new Map());

export const planSyncWith = (
  current: Lineup | null,
  snap: RuleSnapshot,
  nowMs: bigint,
  options: PlanOptions = {},
  planner: {
    plan: (
      ...args: [
        Lineup | null,
        typeof SERVER,
        typeof USER,
        number,
        RuleSnapshot,
        CollectionNames,
        bigint,
        bigint,
        PlanOptions,
      ]
    ) => Lineup;
  },
): Lineup =>
  planner.plan(
    current,
    SERVER,
    USER,
    0,
    snap,
    NAMES,
    nowMs,
    nextDayStart(nowMs),
    options,
  );

function keptChannel() {
  const rules: ChannelRules = {
    formatVersion: 1,
    name: null,
    seed: 7n,
    sources: [{ kind: "genre", name: "Drama", extras: NO_EXTRAS }],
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
  return createLineupChannel({
    id: { idKind: "ChannelId", value: "custom:kept" },
    defaultNumber: 150,
    numberOverride: null,
    nameOverride: null,
    state: "on",
    source: customSource(rules),
    onSinceMs: 0n,
  });
}

const NOW = 1n;
const LATER = 60n * 86_400_000n;

export const PLANNER_CASES: readonly PlannerCase[] = [
  {
    name: "first plan, 600 items",
    run: async (plan) => plan(null, syntheticSnapshot(600), NOW),
  },
  {
    name: "first plan, 1500 items",
    run: async (plan) => plan(null, syntheticSnapshot(1500), NOW),
  },
  {
    name: "first plan with a kept (custom) channel",
    run: async (plan) =>
      plan(null, syntheticSnapshot(1500), NOW, { kept: [keptChannel()] }),
  },
  {
    name: "collections not synced and not waited for (withoutCollections)",
    run: async (plan) =>
      plan(
        null,
        { ...syntheticSnapshot(1500), collectionsSynced: false },
        NOW,
        {
          withoutCollections: true,
        },
      ),
  },
  {
    name: "collections not synced and waited for: nothing on yet (unfinalised early return)",
    run: async (plan) =>
      plan(null, { ...syntheticSnapshot(1500), collectionsSynced: false }, NOW),
  },
  {
    name: "a small library (it finalises too, #1246)",
    run: async (plan) => plan(null, syntheticSnapshot(40), NOW),
  },
  {
    name: "a small library planned again against a big library (a refresh of the finalised lineup)",
    run: async (plan) => {
      const small = await plan(null, syntheticSnapshot(40), NOW);
      return plan(small, syntheticSnapshot(1500), 2n);
    },
  },
  {
    name: "a refresh that changes the lineup (a smaller library, 60 days on)",
    run: async (plan) => {
      const first = await plan(null, syntheticSnapshot(1500), NOW);
      return plan(first, syntheticSnapshot(300), LATER);
    },
  },
];
