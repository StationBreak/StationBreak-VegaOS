// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { filterExtras } from "../engine/extrasFilter";
import { groupCollectionsOf } from "../engine/groupCollections";
import { isMadeForKids } from "../engine/kidHold";
import { evaluatePoolSteps } from "../engine/poolEvaluator";
import { POOL_OPEN } from "../engine/poolPolicy";
import { schedulerSettingsFromRules } from "../engine/schedulerSettingsFromRules";
import type { Steps } from "../engine/stepping";
import { Ceilings, policyRules } from "../engine/lineup/channelDays";
import {
  createLineupChannel,
  customSource,
  type Lineup,
  type LineupChannel,
} from "../engine/lineup/lineup";
import { LineupDefaults } from "../engine/lineup/lineupDefaults";
import { LineupEdits } from "../engine/lineup/lineupEdits";
import { BAND_NUMBERS, type StarterCatalogView } from "../engine/lineup/recipe";
import { StarterCatalog } from "../engine/lineup/starterCatalog";
import { channelId, type ChannelId } from "../model/channelId";
import { TITLE_WEIGHTS_NONE } from "../model/schedule";
import {
  canonicalIdOrNull,
  type CanonicalId,
  type RuleSnapshot,
} from "../model/types";
import { AFTER_HOURS_KEY, isAdultMarked } from "../rules/adultMark";
import type { ChannelRules, Source } from "../rules/types";
import { build as epochPoolOf } from "../scheduler/epochPool";
import { buildDay, type Day } from "../scheduler/day";
import { cutoff, epochNumber } from "../scheduler/epochs";
import type { ChannelDraft, DraftSource } from "./channelDraft";
import { tierNormalised } from "./draftProblems";
import { draftToRules, type RulesTarget } from "./draftRules";
import { tierOfNumber, type FamilyTier } from "./familyTier";

// Ported from the reference's `ChannelPreviews.kt` (spec 22, Fire v1.0.0): what a channel being built would air, from
// the same pool, ceiling, policy and day layout the lineup's days use. Nothing is saved.

/** How many items a preview lists. */
export const PREVIEW_NEXT = 12;

// The most epochs a preview reads to find its programs: a day with nothing to air must not loop.
const MAX_EPOCHS = 3;

const PREVIEW_ID = channelId("preview");

/** One item the previewed channel airs. Structured: the screen words the line. */
export interface PreviewItem {
  readonly id: CanonicalId;
  /** Null when this device holds no name for it. */
  readonly name: string | null;
  readonly seriesName: string | null;
  readonly season: number | null;
  readonly episode: number | null;
  readonly minutes: number;
}

/** A show or film the viewer picked that the channel's hold leaves out; `label` is the source's. */
export interface SkippedPick {
  readonly label: string;
  readonly reason: "notMadeForKids" | "aboveKidsRating";
}

/**
 * What a draft would air. `nothingFits` is an empty pool; `unavailable` is a preview that could not be worked out,
 * which is not "nothing fits".
 */
export type ChannelPreview =
  | {
      readonly kind: "ready";
      readonly itemCount: number;
      readonly totalRuntimeMinutes: number;
      readonly next: readonly PreviewItem[];
      readonly skipped: readonly SkippedPick[];
    }
  | { readonly kind: "nothingFits"; readonly skipped: readonly SkippedPick[] }
  | { readonly kind: "unavailable" };

export interface PreviewRequest {
  readonly draft: ChannelDraft;
  /** The custom channel being edited, or null for a new channel: the preview is of the flow that will save it. */
  readonly editing: ChannelId | null;
  /** The channel a new channel was opened from (its kept settings are read from it), or null. */
  readonly origin: ChannelId | null;
  readonly lineup: Lineup;
  readonly atMs: bigint;
  /** The chosen libraries as of `cutoffMs`, as `channelDays` reads them. */
  readonly readSnapshot: (cutoffMs: bigint) => RuleSnapshot;
  /** Whether a copy of an adult built-in channel may be made (Pro), as create refuses it. */
  readonly adultAllowed: boolean;
  readonly catalog?: StarterCatalogView;
}

const UNAVAILABLE: ChannelPreview = { kind: "unavailable" };

/**
 * The channel `draft` would air from `atMs`, as steps (see `runAsync`: a preview reads the whole library). A draft the
 * scheduler refuses or a failed read is `unavailable`.
 */
export function* previewSteps(request: PreviewRequest): Steps<ChannelPreview> {
  try {
    return yield* previewOf(request);
  } catch {
    return UNAVAILABLE;
  }
}

function* previewOf(request: PreviewRequest): Steps<ChannelPreview> {
  const { lineup, atMs, catalog = StarterCatalog } = request;
  // A family draft previews under the ceiling create and save would write.
  const draft = tierNormalised(request.draft);
  const target = targetOf(request);
  if (target === null) return UNAVAILABLE;
  // Kept settings come from the rules they were read from: without them the draft cannot be previewed.
  const previous = target.kind === "new" ? target.carry : target.previous;
  if (draft.kept.length > 0 && previous === null) return UNAVAILABLE;

  const rules = draftToRules(draft, lineup.utcOffsetMinutes, target);
  const channel = syntheticChannel(lineup, draft, rules, atMs, catalog);
  const ceilings = new Ceilings(catalog);
  const settings = schedulerSettingsFromRules(rules);
  const first = epochNumber(settings, atMs);

  let today: { pool: Day["pool"]; snapshot: RuleSnapshot } | null = null;
  const aired: { id: CanonicalId; runtimeMs: bigint; day: RuleSnapshot }[] = [];
  // The epoch that holds `atMs`, and the next ones until there are enough programs.
  for (let n = first; n < first + BigInt(MAX_EPOCHS); n++) {
    // A preview always leaves the extras out (spec 23).
    const snapshot = filterExtras(
      request.readSnapshot(cutoff(settings, n)),
    ).snapshot;
    const ruled = policyRules(ceilings, rules, channel);
    const pool = yield* evaluatePoolSteps(ruled.rules, snapshot, ruled.policy);
    const items = epochPoolOf(settings, pool.items, n);
    const films = groupCollectionsOf(ruled.rules, snapshot, items);
    const day = buildDay(settings, items, n, films, TITLE_WEIGHTS_NONE);
    today ??= { pool: items, snapshot };
    aired.push(
      ...airedFrom(day, n === first ? atMs : null).map((program) => ({
        ...program,
        day: snapshot,
      })),
    );
    if (aired.length >= PREVIEW_NEXT || items.length === 0) break;
    yield "preview-day";
  }
  if (today === null) return UNAVAILABLE;
  const skipped = yield* skippedPicks(
    draft,
    rules,
    today.snapshot,
    channel,
    ceilings,
  );
  if (today.pool.length === 0) return { kind: "nothingFits", skipped };
  const totalMs = today.pool.reduce((sum, item) => sum + item.runtimeMs, 0n);
  return {
    kind: "ready",
    itemCount: today.pool.length,
    totalRuntimeMinutes: Number(totalMs / 60_000n),
    next: aired.slice(0, PREVIEW_NEXT).map(previewItem),
    skipped,
  };
}

// The programs of `day` from `atMs` on, the one on air first (from its start when null): slates are not programs.
function airedFrom(day: Day, atMs: bigint | null) {
  const runtimes = new Map(day.pool.map((i) => [i.id, i.runtimeMs]));
  const from = atMs ?? day.startMs;
  return day.blocks.flatMap((block) => {
    if (block.endMs <= from || block.content.kind !== "Program") return [];
    const id = block.content.itemId;
    const runtimeMs = runtimes.get(id);
    return runtimeMs === undefined ? [] : [{ id, runtimeMs }];
  });
}

function previewItem(program: {
  id: CanonicalId;
  runtimeMs: bigint;
  day: RuleSnapshot;
}): PreviewItem {
  const held = program.day.items.find((e) => e.item.id === program.id);
  const seriesId = held?.item.seriesId ?? null;
  const minutes = Number(program.runtimeMs / 60_000n);
  return {
    id: program.id,
    name: held?.name ?? null,
    seriesName:
      seriesId === null
        ? null
        : (program.day.series.get(seriesId)?.name ?? null),
    season: held?.item.seasonNumber ?? null,
    episode: held?.item.episodeNumber ?? null,
    minutes: Math.max(minutes, 1),
  };
}

// What the draft's rules are written for, as the flow the caller names writes them: an edit of the custom channel
// `editing` (null when it is gone or not custom: save refuses it), or a new channel carrying the rules of its origin.
function targetOf(request: PreviewRequest): RulesTarget | null {
  const { lineup, editing, origin } = request;
  const sourceOf = (id: ChannelId | null) =>
    lineup.channels.find((c) => c.id.value === id?.value)?.source;
  if (editing !== null) {
    const source = sourceOf(editing);
    return source?.kind === "custom"
      ? { kind: "edit", previous: source.rules }
      : null;
  }
  const held = sourceOf(origin);
  const carry =
    held?.kind === "starter" || held?.kind === "custom" ? held.rules : null;
  // A built-in whose copies are adult content (#984): After Hours. Read from the stored channel, never from a draft.
  const adult = held?.kind === "starter" && held.recipeKey === AFTER_HOURS_KEY;
  if (
    (adult || (carry !== null && isAdultMarked(carry))) &&
    !request.adultAllowed
  ) {
    return null;
  }
  return { kind: "new", carry, adult };
}

const TIER_BAND = { tots: "kids", kids: "family", teens: "teen" } as const;

// A channel as the lineup would hold it: the draft's number (a family draft in its tier's band, so the hold and the
// ceiling follow from it), or the first free one.
function syntheticChannel(
  lineup: Lineup,
  draft: ChannelDraft,
  rules: ChannelRules,
  atMs: bigint,
  catalog: StarterCatalogView,
): LineupChannel {
  const tier: FamilyTier | null = draft.tier;
  const band = tier === null ? null : TIER_BAND[tier];
  const picked =
    draft.number !== null && tierOfNumber(draft.number) === tier
      ? draft.number
      : null;
  const fallback = (
    band === null ? LineupDefaults.CUSTOM_NUMBERS : BAND_NUMBERS[band]
  ).first;
  return createLineupChannel({
    id: PREVIEW_ID,
    defaultNumber:
      picked ?? LineupEdits.firstFreeCustom(lineup, band, catalog) ?? fallback,
    numberOverride: null,
    nameOverride: null,
    state: "on",
    source: customSource(rules),
    onSinceMs: atMs,
  });
}

// Picks the channel's hold leaves out: a show or film source that has items under no policy and none under the hold.
// Both pools are evaluated once, over all the picks, and split by source.
function* skippedPicks(
  draft: ChannelDraft,
  rules: ChannelRules,
  snapshot: RuleSnapshot,
  channel: LineupChannel,
  ceilings: Ceilings,
): Steps<readonly SkippedPick[]> {
  const picks = draft.sources.flatMap((pick) => {
    const source = pickSource(pick);
    return source === null ? [] : [{ pick, source }];
  });
  if (picks.length === 0) return [];
  const all: ChannelRules = {
    ...rules,
    sources: picks.map((p) => p.source),
    maxRating: null,
  };
  const open = (yield* evaluatePoolSteps(all, snapshot, POOL_OPEN)).items;
  const held = policyRules(ceilings, all, channel);
  const kept = new Set(
    (yield* evaluatePoolSteps(held.rules, snapshot, held.policy)).items.map(
      (item) => item.id,
    ),
  );
  return picks.flatMap(({ pick, source }) => {
    const own = open.filter((item) =>
      source.kind === "series"
        ? item.seriesId === source.id
        : source.kind === "item" && item.id === source.id,
    );
    if (own.length === 0 || own.some((item) => kept.has(item.id))) return [];
    return [{ label: pick.label, reason: reasonOf(own, snapshot) }];
  });
}

// Not made for kids when none of the source's items is; otherwise it is the rating that holds it back.
function reasonOf(
  items: readonly { readonly id: CanonicalId }[],
  snapshot: RuleSnapshot,
): SkippedPick["reason"] {
  const wanted = new Set(items.map((i) => i.id));
  const madeForKids = snapshot.items.some((entry) => {
    const seriesId = entry.item.seriesId;
    const series =
      seriesId === null ? null : (snapshot.series.get(seriesId) ?? null);
    return wanted.has(entry.item.id) && isMadeForKids(entry, series);
  });
  return madeForKids ? "aboveKidsRating" : "notMadeForKids";
}

// Only a show or a single film is a pick; the other sources are not listed as skipped.
function pickSource({ kind, key }: DraftSource): Source | null {
  const id = canonicalIdOrNull(key);
  if (id === null || (kind !== "show" && kind !== "pick")) return null;
  return {
    kind: kind === "show" ? "series" : "item",
    id,
    extras: new Map(),
  };
}
