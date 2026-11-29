// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { ChannelId } from "../../../model/channelId";
import type { RuleSnapshot } from "../../../model/types";
import type { ShelfReason } from "../lineup";
import {
  CHANNEL_ORDER,
  Curation,
  type ChannelStats,
  type CurationChannel,
  type Homes,
  type Homing,
} from "./curation";
import { CurationDefaults, minLong, wrapLong } from "./curationDefaults";
import {
  runAsync,
  runSync,
  type StepOptions,
  type Steps,
} from "../../stepping";

/**
 * The starters chosen to be on, and why each other candidate is on the shelf. Both are in channel-number order (ties
 * by ID), pinned channels that were not candidates and opt-in IDs that were not candidates last, in ID order. The sets
 * and maps hold the `ChannelId` objects the caller passed in (a candidate's own, else the pinned or opt-in one).
 */
export interface Selected {
  readonly on: ReadonlySet<ChannelId>;
  readonly shelf: ReadonlyMap<ChannelId, ShelfReason>;
}

/** The `Selected` of `input`: a plain carrier, with no checks. */
export function createSelected(input: Selected): Selected {
  return { ...input };
}

const SCORE_MS_UNIT = 36_000n;

// The natural order of two IDs' text: code unit by code unit, as Kotlin's `String.compareTo`.
function byValue(a: ChannelId, b: ChannelId): number {
  if (a.value < b.value) return -1;
  if (a.value > b.value) return 1;
  return 0;
}

function keysOf(ids: Iterable<ChannelId>): Map<string, ChannelId> {
  const out = new Map<string, ChannelId>();
  for (const id of ids) if (!out.has(id.value)) out.set(id.value, id);
  return out;
}

/**
 * Chooses the starter channels to switch on by identity (spec 23, A10, Resolution 28): each round re-homes every title
 * over all candidates but the dropped ones, scores the channels that qualify (the pinned ones too), orders them all as
 * one (score, then channel order), takes the top room, then re-homes over the chosen set and drops any chosen channel
 * that no longer qualifies. A pinned channel inside the top room uses one of its places; one outside it, or with no
 * score, is on and costs none, so the free places are the room less the pinned channels inside the top. An unranked
 * pinned channel (one the viewer added, or an opt-in one) is homed with the rest but never ranked, so it never uses a
 * place and the free places are not reduced for it. At most `CurationDefaults.ROUNDS` rounds; after the last, the set
 * stands. Integer arithmetic only; ties go to the lower channel number, so input order never matters.
 *
 * The drop never happens with the real homing, so the rounds do not repeat: removing channels only adds homes. A
 * channel's lane (its candidates, hours, anchors and scores) does not depend on the other channels, and a title's home
 * is its best-fitting candidate channel, ties to the lower number. Over a subset that still holds a title's old home,
 * that home is still the best; where the old home is gone, the title moves to another channel of the subset, which can
 * only gain. A kid or guest-only channel counts every candidate whatever the homes. So a chosen channel's titles,
 * hours and anchors never fall, and it still qualifies. The loop stays as a safety net, and a property test holds the
 * claim over generated libraries.
 */
export const Selection = {
  /**
   * `candidates` are the channels in play (their pools under their own policy); `pinned` are on whatever their
   * stats and never dropped, and are ranked with the rest: one in the top `room` of the order uses a place, one
   * outside it (or unscored) costs none. `optIn` channels are on only when pinned, and are left out of the rounds
   * otherwise, so they take no titles; a pinned one takes part in the homing but never in the ranking, so it always
   * costs no place. `room` is how many places the top has, the planner's picks (`LineupDefaults.PLANNER_PICKS`).
   * `unranked` are pinned channels that are never ranked, so they use no place wherever their score falls: the starters
   * the viewer switched on that the planner had not picked ("added"). They take part in the homing like any pinned
   * channel; unlike `optIn` they do not leave the rounds when unpinned and give no opt-in shelf reason, so a pinned
   * opt-in channel's ID in either set gives the same selection. `homingOf` is the homing to use; a test
   * replaces it (the Kotlin's `internal` overload), and it defaults to `Curation.homing`.
   *
   * Channel IDs are compared by their text, as the Kotlin value type is.
   */
  select(
    snapshot: RuleSnapshot,
    candidates: readonly CurationChannel[],
    pinned: ReadonlySet<ChannelId>,
    optIn: ReadonlySet<ChannelId>,
    room: number,
    unranked: ReadonlySet<ChannelId> = new Set(),
    homingOf: (
      snapshot: RuleSnapshot,
      channels: readonly CurationChannel[],
    ) => Homing = Curation.homing,
  ): Selected {
    return runSync(
      Selection.selectSteps(snapshot, candidates, {
        pinned,
        optIn,
        room,
        unranked,
        homing: function* (snap, channels) {
          return homingOf(snap, channels);
        },
      }),
    );
  },

  /**
   * `select`, paced for a caller on a thread that must stay responsive (see `runAsync`): the same choice. The arguments are
   * `select`'s, then the pacing; the lanes it builds are steps. (No production caller yet: the planner's first choice will
   * call it.)
   */
  selectAsync(
    snapshot: RuleSnapshot,
    candidates: readonly CurationChannel[],
    pinned: ReadonlySet<ChannelId>,
    optIn: ReadonlySet<ChannelId>,
    room: number,
    unranked: ReadonlySet<ChannelId>,
    options: StepOptions,
  ): Promise<Selected> {
    return runAsync(
      Selection.selectSteps(snapshot, candidates, {
        pinned,
        optIn,
        room,
        unranked,
        homing: Curation.homingSteps,
      }),
      options,
    );
  },

  /**
   * The one algorithm behind `select` and `selectAsync`: the lanes are built by `inputs.homing` (steps: the long part, which
   * yields); the rounds that follow are one slice. The snapshot and the candidates must not be mutated while it is paused.
   */
  *selectSteps(
    snapshot: RuleSnapshot,
    candidates: readonly CurationChannel[],
    inputs: {
      readonly pinned: ReadonlySet<ChannelId>;
      readonly optIn: ReadonlySet<ChannelId>;
      readonly room: number;
      readonly unranked: ReadonlySet<ChannelId>;
      readonly homing: (
        snapshot: RuleSnapshot,
        channels: readonly CurationChannel[],
      ) => Steps<Homing>;
    },
  ): Steps<Selected> {
    const { pinned, optIn, room, unranked } = inputs;
    const places = Math.max(room, 0);
    const pinnedKeys = keysOf(pinned);
    const optInKeys = keysOf(optIn);
    const notRanked = keysOf([...optIn, ...unranked]);
    let all = candidates.filter(
      (c) => pinnedKeys.has(c.id.value) || !optInKeys.has(c.id.value),
    );
    // The lanes are built once: every later homing is of a subset of these channels.
    const homing = yield* inputs.homing(snapshot, all);
    let on = new Map<string, ChannelId>(pinnedKeys);
    let scores = new Map<string, bigint>();
    let first: Homes | null = null;
    let rounds = 0;
    let settled = false;
    while (!settled && rounds < CurationDefaults.ROUNDS) {
      rounds++;
      const homes = homing.homes(idsOf(all));
      if (first === null) first = homes;
      scores = scoresOf(all, homes);
      // `pinned + top(...)`: the pinned first, then each chosen channel not already there.
      on = new Map<string, ChannelId>(pinnedKeys);
      for (const id of top(all, scores, pinnedKeys, notRanked, places)) {
        if (!on.has(id.value)) on.set(id.value, id);
      }
      const chosen = all.filter((c) => on.has(c.id.value));
      // Everything chosen means the same channels as the first homing: no need to work it out again.
      const homesOn =
        chosen.length === all.length ? homes : homing.homes(idsOf(chosen));
      const bad = new Set<string>();
      for (const c of chosen) {
        if (!pinnedKeys.has(c.id.value) && !homesOn.stats(c.id).qualifies) {
          bad.add(c.id.value);
        }
      }
      if (bad.size > 0) all = all.filter((c) => !bad.has(c.id.value));
      settled = bad.size === 0;
    }
    const order = [...candidates].sort(CHANNEL_ORDER);
    return {
      on: onInOrder(order, on),
      shelf: shelfOf(order, on, optInKeys, scores, first),
    };
  },

  /** min(capped, 80 h) in 36 s units (a hundredth of an hour), 1500 per anchor to 4, 100 per title to 30. */
  channelScore(s: ChannelStats): bigint {
    return wrapLong(
      minLong(s.cappedMs, CurationDefaults.SCORE_HOURS_CAP_MS) / SCORE_MS_UNIT +
        wrapLong(
          CurationDefaults.SCORE_ANCHOR_POINTS *
            BigInt(Math.min(s.anchors, CurationDefaults.SCORE_ANCHOR_CAP)),
        ) +
        wrapLong(
          CurationDefaults.SCORE_TITLE_POINTS *
            BigInt(Math.min(s.titles, CurationDefaults.SCORE_TITLE_CAP)),
        ),
    );
  },
};

function idsOf(channels: readonly CurationChannel[]): Set<ChannelId> {
  const ids = new Set<ChannelId>();
  for (const c of channels) ids.add(c.id);
  return ids;
}

function scoresOf(
  all: readonly CurationChannel[],
  homes: Homes,
): Map<string, bigint> {
  const scores = new Map<string, bigint>();
  for (const c of all) {
    const stats = homes.stats(c.id);
    if (stats.qualifies) scores.set(c.id.value, Selection.channelScore(stats));
  }
  return scores;
}

// The free channels in the top `places` of one order of every ranked channel, the pinned ones among them: score high to
// low, then number low to high, then ID, so the order is total. A pinned channel in the top holds its place there, so
// the free ones that fit around it are the best free ones. An opt-in or unranked channel is never ranked.
function top(
  all: readonly CurationChannel[],
  scores: ReadonlyMap<string, bigint>,
  pinned: ReadonlyMap<string, ChannelId>,
  optIn: ReadonlyMap<string, ChannelId>,
  places: number,
): ChannelId[] {
  const scored = all.filter(
    (c) => scores.has(c.id.value) && !optIn.has(c.id.value),
  );
  const ordered = [...scored].sort((a, b) => {
    const sa = scores.get(a.id.value) as bigint;
    const sb = scores.get(b.id.value) as bigint;
    // `scores[b].compareTo(scores[a])`: descending.
    if (sb !== sa) return sb < sa ? -1 : 1;
    return CHANNEL_ORDER(a, b);
  });
  return ordered
    .slice(0, places)
    .map((c) => c.id)
    .filter((id) => !pinned.has(id.value));
}

function onInOrder(
  order: readonly CurationChannel[],
  on: ReadonlyMap<string, ChannelId>,
): Set<ChannelId> {
  const out = new Map<string, ChannelId>();
  for (const c of order) if (on.has(c.id.value)) out.set(c.id.value, c.id);
  for (const id of [...on.values()].sort(byValue)) {
    if (!out.has(id.value)) out.set(id.value, id);
  }
  return new Set(out.values());
}

// Off the lineup: opt-in, else no candidate title at all, else it qualified but missed the room, else too thin.
function shelfOf(
  order: readonly CurationChannel[],
  on: ReadonlyMap<string, ChannelId>,
  optIn: ReadonlyMap<string, ChannelId>,
  scores: ReadonlyMap<string, bigint>,
  first: Homes | null,
): Map<ChannelId, ShelfReason> {
  const shelf = new Map<string, { id: ChannelId; reason: ShelfReason }>();
  for (const c of order) {
    if (on.has(c.id.value)) continue;
    let reason: ShelfReason;
    if (optIn.has(c.id.value)) {
      reason = "optIn";
    } else if (first === null || first.candidates(c.id) === 0) {
      reason = "empty";
    } else if (scores.has(c.id.value)) {
      reason = "belowCap";
    } else {
      reason = "tooThin";
    }
    shelf.set(c.id.value, { id: c.id, reason });
  }
  // An opt-in starter the caller did not pass as a candidate is still on the shelf for being opt-in.
  for (const id of [...optIn.values()].sort(byValue)) {
    if (!on.has(id.value) && !shelf.has(id.value)) {
      shelf.set(id.value, { id, reason: "optIn" });
    }
  }
  const out = new Map<ChannelId, ShelfReason>();
  for (const { id, reason } of shelf.values()) out.set(id, reason);
  return out;
}
