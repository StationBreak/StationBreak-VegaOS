// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import * as fs from "fs";
import * as path from "path";
import { channelId } from "../model/channelId";
import { canonicalId } from "../model/types";
import {
  createLineup,
  createLineupChannel,
  leftoversSource,
  LineupIds,
  starterSource,
  type ChannelSource,
  type ChannelState,
  type Lineup,
  type LineupChannel,
} from "../engine/lineup/lineup";
import { NO_EXTRAS, type ChannelRules, type Source } from "../rules/types";
import { timingOf } from "./snapshots";

// The parts of `LineupFixtures.kt` (a test file in the reference) that the lineup codec tests read. Synthetic data only.

export const SERVER = canonicalId("a0".repeat(16));
export const USER = canonicalId("b0".repeat(16));

/** 2026-01-01T00:00:00Z: every fixture channel was added then. */
export const ADDED_MS = 1_767_225_600_000n;

export const genre = (name: string): Source => ({
  kind: "genre",
  name,
  extras: NO_EXTRAS,
});
export const tag = (name: string): Source => ({
  kind: "tag",
  name,
  extras: NO_EXTRAS,
});
export const studio = (name: string): Source => ({
  kind: "studio",
  name,
  extras: NO_EXTRAS,
});

/** Kotlin's `String.hashCode`. */
function hashCode(text: string): number {
  let h = 0;
  for (let i = 0; i < text.length; i++) {
    h = (Math.imul(h, 31) + text.charCodeAt(i)) | 0;
  }
  return h;
}

/** The Kotlin `rules(name, sources...)`: format 1, the seed `name.hashCode().toULong()`, 06:00 at `offset`. */
export function rules(
  name: string,
  sources: readonly Source[],
  o: {
    maxRating?: string | null;
    exclusions?: readonly Source[] | null;
  } = {},
): ChannelRules {
  return {
    formatVersion: 1,
    name,
    seed: BigInt.asUintN(64, BigInt(hashCode(name))),
    sources,
    exclusions: o.exclusions ?? null,
    maxRating: o.maxRating ?? null,
    ordering: null,
    timing: timingOf(0, "06:00"),
    filler: null,
    filters: null,
    extras: NO_EXTRAS,
  };
}

export function channel(
  id: string,
  number: number | null,
  state: ChannelState,
  source: ChannelSource,
  onSinceMs: bigint = ADDED_MS,
): LineupChannel {
  return createLineupChannel({
    id: channelId(id),
    defaultNumber: number,
    numberOverride: null,
    nameOverride: null,
    state,
    source,
    onSinceMs,
  });
}

export function starter(
  key: string,
  number: number | null,
  state: ChannelState,
  channelRules: ChannelRules,
): LineupChannel {
  return channel(
    LineupIds.starter(key).value,
    number,
    state,
    starterSource({ recipeKey: key, edited: false, rules: channelRules }),
  );
}

export function leftovers(
  key: string,
  number: number,
  maxRating: string | null,
  state: ChannelState = "on",
): LineupChannel {
  return channel(
    LineupIds.leftovers(key).value,
    number,
    state,
    leftoversSource({ recipeKey: key, maxRating }),
  );
}

export function lineupOf(
  channels: readonly LineupChannel[],
  offset = 0,
): Lineup {
  return createLineup({
    serverId: SERVER,
    userId: USER,
    catalogVersion: 1,
    utcOffsetMinutes: offset,
    finalised: true,
    channels,
  });
}

// The reference's lineup file fixtures are read where they are, as the rules examples are.
const FIXTURES = path.resolve(
  __dirname,
  "../../../../../stationbreaktv/core/domain/src/test/resources/lineup",
);

export function lineupFileFixture(name: string): Uint8Array {
  return new Uint8Array(fs.readFileSync(path.join(FIXTURES, name)));
}
