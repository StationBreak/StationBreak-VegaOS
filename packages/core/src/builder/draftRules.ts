// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { isAfterHoursStarter } from "../engine/lineup/kidStatus";
import type { LineupChannel } from "../engine/lineup/lineup";
import { LineupDefaults } from "../engine/lineup/lineupDefaults";
import { normaliseId } from "../primitives/canonicalId";
import { trimWhitespace } from "../model/kotlinText";
import { canonicalId } from "../model/types";
import { isAdultMarked, withAdultMark } from "../rules/adultMark";
import type { JsonObject } from "../rules/strictJson";
import {
  DEFAULT_FILM_CAP,
  DEFAULT_SERIES_CAP,
  checkChannelRules,
  effectiveEpochHours,
  filtersIsEmpty,
  newRulesWriteVersion,
  normalised,
  requiredVersion,
  withVersion,
  writeVersion,
  type ChannelRules,
  type Filters,
  type Ordering,
  type OrderingCaps,
  type Source,
  type Timing,
} from "../rules/types";
import { STUDIO_FOLD_2_GATE } from "../rules/studioFold2Gate";
import {
  RULES_LIMITS,
  RULES_VOCABULARY,
  type OrderingMode,
} from "../rules/vocabulary";
import {
  keepsOrder,
  keepsUncapped,
  type ChannelDraft,
  type DraftFilters,
  type DraftSource,
} from "./channelDraft";

// Ported from the reference's `DraftRules.toRules` and `RulesTarget.kt`. What the builder cannot show (a built-in's
// order, year-range and studio sources, block length, grid layout, filler, unknown settings) is carried over from the
// previous rules while the draft keeps it. An edit is written at the lowest version that holds the rules; a new
// channel, a copy included, at the version of new rules.

/**
 * What a draft's rules are written for. `carry` is the rules of the channel a new channel was opened from (null from
 * scratch), and `adult` says that channel is an adult built-in; `previous` is the edited channel's stored rules.
 */
export type RulesTarget =
  | {
      readonly kind: "new";
      readonly carry: ChannelRules | null;
      readonly adult?: boolean;
    }
  | { readonly kind: "edit"; readonly previous: ChannelRules };

const EPOCH_HOURS = 24;
const FORMAT_3 = RULES_VOCABULARY.VERSION_3;
const NEWEST = RULES_LIMITS.SUPPORTED_FORMAT_VERSION;
const NO_EXTRAS: JsonObject = new Map();

/**
 * What a new channel takes from the channel it was opened from: its rules (a starter's or a custom channel's), whether
 * it is an adult built-in (After Hours), and whether a copy of it is adult content at all (that, or the adult mark).
 * Read from the stored channel, never from a draft; the one reading, for create and previews.
 */
export function originOf(channel: LineupChannel | undefined): {
  readonly carry: ChannelRules | null;
  readonly adult: boolean;
  readonly marked: boolean;
} {
  const source = channel?.source;
  const carry =
    source?.kind === "starter" || source?.kind === "custom"
      ? source.rules
      : null;
  const adult = channel !== undefined && isAfterHoursStarter(channel);
  const marked = adult || (carry !== null && isAdultMarked(carry));
  return { carry, adult, marked };
}

/** The rules of `draft`, under the lineup's `utcOffsetMinutes`. `gatePassed` is the format 4 gate. */
export function draftToRules(
  draft: ChannelDraft,
  utcOffsetMinutes: number,
  target: RulesTarget,
  gatePassed: boolean = STUDIO_FOLD_2_GATE.WRITES_FORMAT_4,
): ChannelRules {
  const previous = target.kind === "new" ? target.carry : target.previous;
  if (draft.kept.length > 0 && previous === null) {
    throw new RangeError(
      "Kept settings come from the rules they were read from",
    );
  }
  const carry = draft.kept.length > 0 ? previous : null;
  const build = (version: number, from: ChannelRules | null) =>
    assemble(draft, utcOffsetMinutes, version, from);
  // Built at the newest version first, so that everything a copy carries is there; then written at its write version.
  const carryNewest = carry === null ? null : withVersion(carry, NEWEST);
  const newest = build(NEWEST, carryNewest);
  const write = target.kind === "new" ? newRulesWriteVersion : writeVersion;
  const version = write(newest, previous?.formatVersion ?? null, gatePassed);
  // The adult mark is put on last, from the stored channel, never from the draft.
  const adult =
    target.kind === "new"
      ? target.adult === true || (previous !== null && isAdultMarked(previous))
      : isAdultMarked(target.previous);
  const finish = (rules: ChannelRules) => {
    checkChannelRules(rules);
    return withAdultMark(rules, adult);
  };
  if (version >= FORMAT_3) return finish(withVersion(newest, version));
  // Version 2 next, with the carried extras version 2 knows left out. A carry that needed 3 has lost it by now.
  const carry2 =
    carry === null
      ? null
      : requiredVersion(carry) >= FORMAT_3
        ? carryNewest
        : withVersion(carry, 2);
  const v2 = build(2, carry2);
  const staysV1 =
    carry !== null && carry.formatVersion === 1 && requiredVersion(v2) === 1;
  return finish(staysV1 ? build(1, carry) : normalised(v2));
}

function assemble(
  draft: ChannelDraft,
  utcOffsetMinutes: number,
  version: number,
  carry: ChannelRules | null,
): ChannelRules {
  const ordering = orderingOf(draft, carry);
  const sources = draft.sources.map(consuming(carry?.sources ?? null));
  const leftOut = draft.leaveOut.map(consuming(carry?.exclusions ?? null));
  const exclusions = withHidden(leftOut, carry?.exclusions ?? null);
  const name = trimWhitespace(draft.name);
  return {
    formatVersion: version,
    name: name === "" ? null : name,
    seed: draft.seed,
    sources: withHidden(sources, carry?.sources ?? null),
    exclusions: exclusions.length === 0 ? null : exclusions,
    maxRating: draft.filters.maxRating,
    ordering,
    timing: timingOf(utcOffsetMinutes, carry, ordering),
    filler: carry?.filler ?? null,
    filters: filtersOf(draft.filters, carry?.filters ?? null),
    extras: carry?.extras ?? NO_EXTRAS,
  };
}

// The year ranges and studios of the stored list go back at their places: the builder cannot show them.
function withHidden(
  built: readonly Source[],
  stored: readonly Source[] | null,
): Source[] {
  const out = [...built];
  stored?.forEach((source, index) => {
    if (source.kind === "yearRange" || source.kind === "studio") {
      out.splice(Math.min(index, out.length), 0, source);
    }
  });
  return out;
}

// Each source with the unknown fields of the stored source it came from. Each stored source is used once, in order, so
// duplicates with different extras keep their own.
function consuming(stored: readonly Source[] | null) {
  const remaining = [...(stored ?? [])];
  return (draft: DraftSource): Source => {
    const fresh = bareSourceOf(draft);
    const key = keyOf(fresh);
    const at = remaining.findIndex((source) => keyOf(source) === key);
    if (at < 0) return fresh;
    const [found] = remaining.splice(at, 1);
    return { ...fresh, extras: found.extras };
  };
}

// What makes two sources the same one, their extras aside.
function keyOf(source: Source): string {
  if (source.kind === "yearRange") return `years ${source.from} ${source.to}`;
  return `${source.kind} ${"id" in source ? source.id : source.name}`;
}

/** The rules' source of `draft`, with no unknown fields. */
export function bareSourceOf({ kind, key }: DraftSource): Source {
  const extras = NO_EXTRAS;
  // As Fire's `CanonicalId.parse`: a braced, hyphenated or upper-case ID is the same one.
  const id = () => canonicalId(normaliseId(key) ?? key);
  switch (kind) {
    case "library":
    case "collection":
      return { kind, id: id(), extras };
    case "show":
      return { kind: "series", id: id(), extras };
    case "pick":
      return { kind: "item", id: id(), extras };
    case "genre":
    case "tag":
      return { kind, name: key, extras };
  }
}

function orderingOf(
  draft: ChannelDraft,
  carry: ChannelRules | null,
): Ordering | null {
  if (carry !== null && keepsOrder(draft)) return carry.ordering;
  if (carry !== null && keepsUncapped(draft)) {
    return carry.ordering === null ? null : ordered(carry, "shuffle");
  }
  const order = draft.order ?? "shuffle";
  if (order === "inOrder") return ordered(carry, "inOrder");
  return ordered(carry, order, {
    series: draft.seriesCap ?? DEFAULT_SERIES_CAP,
    film: draft.filmCap ?? DEFAULT_FILM_CAP,
    extras: carry?.ordering?.caps?.extras ?? NO_EXTRAS,
  });
}

// The two curated tunables are read only by `curated`, so a copy keeps them while the viewer leaves the carried mode
// alone, and drops them when the mode changes.
function ordered(
  carry: ChannelRules | null,
  mode: OrderingMode,
  caps: OrderingCaps | null = null,
): Ordering {
  const carried = carry?.ordering ?? null;
  const tuned = carried !== null && carried.mode === mode ? carried : null;
  return {
    mode,
    caps,
    repeatGapMinutes: tuned?.repeatGapMinutes ?? null,
    pairUpToMinutes: tuned?.pairUpToMinutes ?? null,
    extras: carried?.extras ?? NO_EXTRAS,
  };
}

function timingOf(
  utcOffsetMinutes: number,
  carry: ChannelRules | null,
  ordering: Ordering | null,
): Timing {
  if (carry === null) {
    return {
      blockLength: null,
      alignToGrid: false,
      epochHours: EPOCH_HOURS,
      graceHours: null,
      gridMinutes: null,
      minRuntimeSeconds: null,
      broadcastDay: {
        utcOffsetMinutes,
        start: LineupDefaults.DAY_START,
        extras: NO_EXTRAS,
      },
      extras: NO_EXTRAS,
    };
  }
  // Caps need a 24-hour epoch; a shorter carried one gives way when caps are written.
  const short = effectiveEpochHours(carry.timing) < EPOCH_HOURS;
  return ordering !== null && ordering.caps !== null && short
    ? { ...carry.timing, epochHours: EPOCH_HOURS }
    : carry.timing;
}

function filtersOf(
  draft: DraftFilters,
  carried: Filters | null,
): Filters | null {
  const years = draft.yearFrom !== null && draft.yearTo !== null;
  const runtime = draft.minMinutes !== null || draft.maxMinutes !== null;
  const built: Filters = {
    genres: draft.genres.length === 0 ? null : draft.genres,
    yearFrom: years ? draft.yearFrom : null,
    yearTo: years ? draft.yearTo : null,
    minRuntimeMinutes: draft.minMinutes,
    maxRuntimeMinutes: draft.maxMinutes,
    kind:
      draft.only === null ? null : draft.only === "films" ? "movie" : "episode",
    extras: carried?.extras ?? NO_EXTRAS,
    tags: carried?.tags ?? null,
    studios: carried?.studios ?? null,
    notGenres: carried?.notGenres ?? null,
    episodeMinRuntimeMinutes: carried?.episodeMinRuntimeMinutes ?? null,
    episodeMaxRuntimeMinutes: carried?.episodeMaxRuntimeMinutes ?? null,
    movieMinRuntimeMinutes: carried?.movieMinRuntimeMinutes ?? null,
    movieMaxRuntimeMinutes: carried?.movieMaxRuntimeMinutes ?? null,
    episodeRuntimeExtras: carried?.episodeRuntimeExtras ?? NO_EXTRAS,
    movieRuntimeExtras: carried?.movieRuntimeExtras ?? NO_EXTRAS,
    yearsExtras: (years ? carried?.yearsExtras : undefined) ?? NO_EXTRAS,
    runtimeExtras: (runtime ? carried?.runtimeExtras : undefined) ?? NO_EXTRAS,
  };
  return filtersIsEmpty(built) && built.extras.size === 0 ? null : built;
}
