// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import * as fs from "fs";
import * as path from "path";
import {
  canonicalId,
  CollectionNames,
  type CanonicalId,
  type RuleItem,
  type RuleSeries,
  type RuleSnapshot,
} from "../model/types";
import type { Lineup, LineupChannel } from "../engine/lineup/lineup";
import { writeRules } from "../rules/writer";
import { channelDays } from "../engine/lineup/channelDays";

// The reference's published lineup fixture (`docs/rules-format/fixtures/synthetic-lineup.json`, reference docs/
// rules-format.md, "A reference lineup fixture"): its reader, its snapshot as the engine's input, and the diff helpers
// the agreement test uses. Test support only: nothing here is the engine. A Kotlin `Long` is decimal text in the file
// and a `bigint` here.

/** The environment variable that points the agreement test at another copy of the fixture. */
export const FIXTURE_PATH_VARIABLE = "SB_FIXTURE_PATH";

/** Where the reference checkout keeps the fixture, relative to the reference root. */
export const FIXTURE_REFERENCE_PATH =
  "docs/rules-format/fixtures/synthetic-lineup.json";

/** The fixture file this run reads: `SB_FIXTURE_PATH` if set, else the one in the pinned `../stationbreaktv` checkout. */
export function fixturePath(): string {
  const given = process.env[FIXTURE_PATH_VARIABLE];
  if (given !== undefined && given !== "") return path.resolve(given);
  const repoRoot = path.resolve(__dirname, "../../../..");
  return path.join(repoRoot, "../stationbreaktv", FIXTURE_REFERENCE_PATH);
}

export interface FixtureItem {
  readonly id: string;
  readonly kind: "movie" | "episode";
  readonly runtimeMs: string;
  readonly createdAtMs: string;
  readonly productionYear?: number;
  readonly rating?: string;
  readonly genres: readonly string[];
  readonly tags: readonly string[];
  readonly seriesId?: string;
  readonly season?: number;
  readonly episode?: number;
}

export interface FixtureSeries {
  readonly id: string;
  readonly rating: string | null;
  readonly genres: readonly string[];
  readonly tags: readonly string[];
}

export interface FixtureChannel {
  readonly id: string;
  readonly number: number | null;
  readonly source: {
    readonly kind: string;
    readonly recipeKey: string | null;
    readonly edited?: boolean;
    readonly maxRating?: string | null;
  };
  readonly state: string;
  readonly shelfReason: string | null;
  readonly onSinceMs: string;
  readonly seed: string | null;
  readonly rules: string | null;
  readonly previousRules: string | null;
}

export interface FixtureBlock {
  readonly startMs: string;
  readonly endMs: string;
  readonly itemId?: string;
  readonly mediaStartOffsetMs?: string;
  readonly slate?: true;
  /** A station break (rules format 5, the spread day end). */
  readonly break?: true;
}

export interface FixtureDayChannel {
  readonly id: string;
  readonly number: number;
  readonly name: string;
  readonly n: string;
  readonly epochStartMs: string;
  readonly epochEndMs: string;
  readonly ordering: string;
  readonly seed: string;
  readonly ceilingRank: number | null;
  readonly hidden: string | null;
  readonly blocks: readonly FixtureBlock[];
}

export interface FixtureDay {
  readonly index: number;
  readonly atMs: string;
  readonly channels: readonly FixtureDayChannel[];
}

export interface FixtureLineup {
  readonly serverId: string;
  readonly userId: string;
  readonly catalogVersion: number;
  readonly utcOffsetMinutes: number;
  readonly finalised: boolean;
  readonly useMyCollections: boolean;
  readonly channels: readonly FixtureChannel[];
}

export interface Fixture {
  readonly fixtureFormat: number;
  readonly versions: Readonly<Record<string, string | number>>;
  readonly inputs: {
    readonly serverId: string;
    readonly userId: string;
    readonly libraries: readonly string[];
    readonly standardOffsetMinutes: number;
    readonly nowMs: string;
    readonly days: number;
    readonly planner: {
      readonly current: null;
      readonly useMyCollections: boolean;
      readonly withoutCollections: boolean;
      readonly kept: readonly string[];
      readonly catalog: number;
    };
  };
  readonly snapshot: {
    readonly libraryId: string;
    readonly collectionsSynced: boolean;
    readonly collections: readonly unknown[];
    readonly series: readonly FixtureSeries[];
    readonly items: readonly FixtureItem[];
  };
  readonly lineup: FixtureLineup;
  readonly days: readonly FixtureDay[];
}

/** The only fixture format this reader knows. */
export const SUPPORTED_FIXTURE_FORMAT = 1;

/** Reads the fixture at `file`. Throws when its `fixtureFormat` is not one this reader knows. */
export function loadFixture(file: string): Fixture {
  const fixture = JSON.parse(fs.readFileSync(file, "utf-8")) as Fixture;
  if (fixture.fixtureFormat !== SUPPORTED_FIXTURE_FORMAT) {
    throw new Error(
      `fixtureFormat ${String(fixture.fixtureFormat)} is not one this test reads (${SUPPORTED_FIXTURE_FORMAT}): the file's shape changed`,
    );
  }
  return fixture;
}

/** The fixture's snapshot as the engine reads it (names are never an input, so none is set). */
export function snapshotOf(fixture: Fixture, cutoffMs: bigint): RuleSnapshot {
  const library = canonicalId(fixture.snapshot.libraryId);
  const items: RuleItem[] = fixture.snapshot.items.map((item) => ({
    item: {
      id: canonicalId(item.id),
      kind: item.kind === "episode" ? "Episode" : "Movie",
      runtimeMs: BigInt(item.runtimeMs),
      createdAtMs: BigInt(item.createdAtMs),
      deletedAtMs: null,
      premiereDate: null,
      productionYear: item.productionYear ?? null,
      seriesId: item.seriesId === undefined ? null : canonicalId(item.seriesId),
      seasonNumber: item.season ?? null,
      episodeNumber: item.episode ?? null,
    },
    libraryId: library,
    seasonId: null,
    officialRating: item.rating ?? null,
    genres: item.genres,
    tags: item.tags,
    studios: [],
    name: null,
  }));
  const series = new Map<CanonicalId, RuleSeries>();
  for (const s of fixture.snapshot.series) {
    const id = canonicalId(s.id);
    series.set(id, {
      id,
      officialRating: s.rating,
      genres: s.genres,
      tags: s.tags,
      studios: [],
      name: null,
      providerIds: new Map(),
    });
  }
  return {
    cutoffMs,
    libraries: new Set([library]),
    items,
    series,
    collections: new Map(),
    collectionsSynced: fixture.snapshot.collectionsSynced,
  };
}

/** No collection has a name: the fixture's library has none. */
export function noCollectionNames(): CollectionNames {
  return new CollectionNames(new Map());
}

/** `text` with its first letter upper-case: the Kotlin enum name of a TypeScript union member (`tooThin`: `TooThin`). */
export function enumName(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** A Vega lineup in the fixture's shape (`lineup`), for the field-by-field diff. */
export function fixtureLineupOf(lineup: Lineup): FixtureLineup {
  return {
    serverId: lineup.serverId,
    userId: lineup.userId,
    catalogVersion: lineup.catalogVersion,
    utcOffsetMinutes: lineup.utcOffsetMinutes,
    finalised: lineup.finalised,
    useMyCollections: lineup.useMyCollections,
    channels: lineup.channels.map(fixtureChannelOf),
  };
}

function fixtureChannelOf(channel: LineupChannel): FixtureChannel {
  const source = channel.source;
  const number = channel.numberOverride ?? channel.defaultNumber;
  const common = {
    id: channel.id.value,
    number,
    state: enumName(channel.state),
    shelfReason:
      channel.shelfReason === null ? null : enumName(channel.shelfReason),
    onSinceMs: channel.onSinceMs.toString(),
  };
  switch (source.kind) {
    case "starter":
      return {
        ...common,
        source: {
          kind: "starter",
          recipeKey: source.recipeKey,
          edited: source.edited,
        },
        seed: source.rules.seed.toString(),
        rules: writeRules(source.rules),
        previousRules:
          source.previousRules === null
            ? null
            : writeRules(source.previousRules),
      };
    case "leftovers":
      return {
        ...common,
        source: {
          kind: "leftovers",
          recipeKey: source.recipeKey,
          maxRating: source.maxRating,
        },
        seed: null,
        rules: null,
        previousRules: null,
      };
    case "custom":
      return {
        ...common,
        source: { kind: "custom", recipeKey: null },
        seed: source.rules.seed.toString(),
        rules: writeRules(source.rules),
        previousRules: null,
      };
    case "unusable":
      return {
        ...common,
        source: { kind: "unusable", recipeKey: null },
        seed: null,
        rules: null,
        previousRules: null,
      };
  }
}

/** One place where the Vega result is not the fixture: where it is, which field, and the two values. */
export interface Difference {
  readonly where: string;
  readonly field: string;
  readonly expected: string;
  readonly actual: string;
}

/** `d` as one readable line. */
export function describeDifference(d: Difference): string {
  return `${d.where}: ${d.field}: expected ${d.expected}, actual ${d.actual}`;
}

const SHOWN = 120;

function shown(value: unknown): string {
  const text = JSON.stringify(value) ?? "undefined";
  return text.length > SHOWN ? `${text.slice(0, SHOWN)}...` : text;
}

// A multi-line text (rules): the first line that differs, with its number, so a long file is not printed twice.
function firstLineDifference(
  expected: string,
  actual: string,
): [string, string] {
  const a = expected.split("\n");
  const b = actual.split("\n");
  const at = a.findIndex((line, i) => line !== b[i]);
  const line = at >= 0 ? at : Math.min(a.length, b.length);
  return [
    `line ${line + 1} ${shown(a[line])}`,
    `line ${line + 1} ${shown(b[line])}`,
  ];
}

/**
 * The fields of `expected` that `actual` does not hold equal, one `Difference` each, in the fixture's field order.
 * Nested objects are walked with a dotted field name, arrays are compared by their JSON text, and a text with a
 * newline is reported at its first differing line. A field only `actual` has is reported too.
 */
export function diffFields(
  where: string,
  expected: Readonly<Record<string, unknown>>,
  actual: Readonly<Record<string, unknown>>,
  prefix = "",
): Difference[] {
  const found: Difference[] = [];
  const keys = [...Object.keys(expected)];
  for (const key of Object.keys(actual))
    if (!keys.includes(key)) keys.push(key);
  for (const key of keys) {
    const field = `${prefix}${key}`;
    const e = expected[key];
    const a = actual[key];
    if (isRecord(e) && isRecord(a)) {
      found.push(...diffFields(where, e, a, `${field}.`));
    } else if (typeof e === "string" && typeof a === "string" && e !== a) {
      const [shownE, shownA] = e.includes("\n")
        ? firstLineDifference(e, a)
        : [shown(e), shown(a)];
      found.push({ where, field, expected: shownE, actual: shownA });
    } else if (JSON.stringify(e) !== JSON.stringify(a)) {
      found.push({ where, field, expected: shown(e), actual: shown(a) });
    }
  }
  return found;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** `channels` of the lineup, channel by channel (by position, naming each by number and ID), as `Difference`s. */
export function diffLineup(
  expected: FixtureLineup,
  actual: FixtureLineup,
): Difference[] {
  const found = diffFields(
    "lineup",
    withoutChannels(expected),
    withoutChannels(actual),
  );
  const count = Math.max(expected.channels.length, actual.channels.length);
  if (expected.channels.length !== actual.channels.length) {
    found.push({
      where: "lineup",
      field: "channels.length",
      expected: String(expected.channels.length),
      actual: String(actual.channels.length),
    });
  }
  for (let i = 0; i < count; i++) {
    const e = expected.channels[i];
    const a = actual.channels[i];
    if (e === undefined || a === undefined) continue;
    const where = `channel ${String(e.number)} (${e.id})`;
    found.push(
      ...diffFields(
        where,
        e as unknown as Record<string, unknown>,
        a as unknown as Record<string, unknown>,
      ),
    );
  }
  return found;
}

function withoutChannels(lineup: FixtureLineup): Record<string, unknown> {
  const { channels: _channels, ...rest } = lineup;
  void _channels;
  return rest;
}

/** The fixture's days against `actual`, day by day and channel by channel, down to the first differing block. */
export function diffDays(
  expected: readonly FixtureDay[],
  actual: readonly FixtureDay[],
): Difference[] {
  const found: Difference[] = [];
  if (expected.length !== actual.length) {
    found.push({
      where: "days",
      field: "length",
      expected: String(expected.length),
      actual: String(actual.length),
    });
  }
  for (let i = 0; i < Math.min(expected.length, actual.length); i++) {
    const e = expected[i];
    const a = actual[i];
    const day = `day ${e.index}`;
    if (e.index !== a.index || e.atMs !== a.atMs) {
      found.push(
        ...diffFields(
          day,
          { index: e.index, atMs: e.atMs },
          { index: a.index, atMs: a.atMs },
        ),
      );
    }
    found.push(...diffDayChannels(day, e.channels, a.channels));
  }
  return found;
}

function diffDayChannels(
  day: string,
  expected: readonly FixtureDayChannel[],
  actual: readonly FixtureDayChannel[],
): Difference[] {
  const found: Difference[] = [];
  const have = new Map(actual.map((c) => [c.id, c]));
  const wanted = new Set(expected.map((c) => c.id));
  for (const e of expected) {
    const where = `${day}, channel ${e.number} (${e.id})`;
    const a = have.get(e.id);
    if (a === undefined) {
      found.push({
        where,
        field: "channel",
        expected: "present",
        actual: "missing",
      });
      continue;
    }
    const { blocks: expectedBlocks, ...expectedRest } = e;
    const { blocks: actualBlocks, ...actualRest } = a;
    found.push(...diffFields(where, expectedRest, actualRest));
    found.push(...diffBlocks(where, expectedBlocks, actualBlocks));
  }
  for (const a of actual) {
    if (!wanted.has(a.id)) {
      found.push({
        where: `${day}, channel ${a.number} (${a.id})`,
        field: "channel",
        expected: "absent",
        actual: "present",
      });
    }
  }
  return found;
}

// The block count, then the first block that differs (the rest of a day after a difference follows from it).
function diffBlocks(
  where: string,
  expected: readonly FixtureBlock[],
  actual: readonly FixtureBlock[],
): Difference[] {
  const found: Difference[] = [];
  if (expected.length !== actual.length) {
    found.push({
      where,
      field: "blocks.length",
      expected: String(expected.length),
      actual: String(actual.length),
    });
  }
  for (let i = 0; i < Math.min(expected.length, actual.length); i++) {
    const fields = diffFields(
      `${where}, block ${i}`,
      expected[i] as unknown as Record<string, unknown>,
      actual[i] as unknown as Record<string, unknown>,
    );
    if (fields.length > 0) {
      found.push(...fields);
      break;
    }
  }
  return found;
}

/** The first `limit` differences as a report; empty text for none. */
export function report(found: readonly Difference[], limit = 20): string {
  if (found.length === 0) return "";
  const lines = found.slice(0, limit).map(describeDifference);
  const more = found.length - lines.length;
  if (more > 0) lines.push(`... and ${more} more`);
  return `${found.length} difference(s):\n${lines.join("\n")}`;
}

const DAY_MS = 86_400_000n;

/** The first moment the extras filter does not apply to: an account's first lineup filters from the start of time. */
export const FILTER_FROM_THE_START: bigint = -(1n << 63n);

/**
 * The days of `lineup` as the fixture lists them (`days`): for each of `fixture.inputs.days` days, `index` days of 24
 * hours after `inputs.nowMs`, every switched-on channel's day from the Vega day build. The snapshot of a day is the
 * fixture's, read at that day's cut-off (the reference's in-memory library holds every item at any cut-off).
 */
export function fixtureDaysOf(lineup: Lineup, fixture: Fixture): FixtureDay[] {
  const nowMs = BigInt(fixture.inputs.nowMs);
  const base = snapshotOf(fixture, nowMs);
  const libraries = new Set(fixture.inputs.libraries.map(canonicalId));
  const out: FixtureDay[] = [];
  for (let index = 0; index < fixture.inputs.days; index++) {
    const at = nowMs + BigInt(index) * DAY_MS;
    const days = channelDays(
      lineup,
      at,
      (cutoffMs) => ({ ...base, cutoffMs }),
      { extrasFromMs: FILTER_FROM_THE_START, libraries },
    );
    out.push({
      index,
      atMs: at.toString(),
      channels: days.map((day) => ({
        id: day.channel.id.value,
        number: day.channel.numberOverride ?? day.channel.defaultNumber ?? -1,
        name: day.name,
        n: day.n.toString(),
        epochStartMs: day.epochStartMs.toString(),
        epochEndMs: day.epochEndMs.toString(),
        ordering: enumName(day.settings.orderingMode),
        seed: day.settings.seed.toString(),
        ceilingRank: day.ceilingRank,
        hidden: day.hidden,
        blocks: day.day.blocks.map((block): FixtureBlock => {
          const times = {
            startMs: block.startMs.toString(),
            endMs: block.endMs.toString(),
          };
          const content = block.content;
          return content.kind === "Program"
            ? {
                ...times,
                itemId: content.itemId,
                mediaStartOffsetMs: content.mediaStartOffsetMs.toString(),
              }
            : content.kind === "Break"
              ? { ...times, break: true }
              : { ...times, slate: true };
        }),
      })),
    });
  }
  return out;
}
