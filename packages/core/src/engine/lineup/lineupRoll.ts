// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { ChannelId } from "../../model/channelId";
import { epochMs, offsetMs, startMs } from "../../model/schedule";
import type { ChannelRules } from "../../rules/types";
import { schedulerSettingsFromRules } from "../schedulerSettingsFromRules";
import { valueEquals } from "../valueEquals";
import {
  createLineup,
  copyLineupChannel,
  createLineupChannel,
  starterSource,
  starterWithoutPrevious,
  starterWithPrevious,
  type ChannelSourceStarter,
  type Lineup,
  type LineupChannel,
} from "./lineup";
import { curatedOn, lineupDayEndingAt, lineupDayStartingAt } from "./lineupDay";

// The day-boundary machinery (spec 23, D1, F2) of `LineupRoll.kt`: what the planner and the edits change for an
// unedited starter, for the curated on-set and for "Use my collections" starts at the next broadcast-day start, never
// in the middle of a day.

/**
 * The rules for the broadcast day that starts at `dayStartMs`: the previous rules before `starter.rulesFromMs`, else
 * the current ones.
 */
export function rulesFor(
  starter: ChannelSourceStarter,
  dayStartMs: bigint,
): ChannelRules {
  const from = starter.rulesFromMs;
  const previous = starter.previousRules;
  return from !== null && previous !== null && dayStartMs < from
    ? previous
    : starter.rules;
}

/**
 * The "Use my collections" flag in force for the broadcast day that starts at `dayStartMs`: the flag before the
 * basis's boundary was `CurationBasis.household`, from it on `Lineup.useMyCollections`.
 */
export function householdFor(lineup: Lineup, dayStartMs: bigint): boolean {
  const basis = lineup.curationBasis;
  return basis !== null && dayStartMs < basis.fromMs
    ? basis.household
    : lineup.useMyCollections;
}

/**
 * The lineup with what is past at `nowMs` taken off, and `lineup` itself when nothing is: an untouched starter that was
 * to leave (`leavesAtMs` at or before `nowMs`) goes to the shelf, previous rules whose boundary has passed are
 * dropped, and a basis whose boundary has passed is cleared. A starter the viewer hid leaves its hidden state at its
 * boundary (`leavesAtMs`, set by the switch-off): that clears the time, and a hidden channel marked "added" (the viewer
 * switched a leaving starter off, which holds "added" only to make the same-day switch-on an undo) is lowered to
 * "touched": after the boundary a switch-on is an addition again by the edit rules, and the lineup file no longer needs
 * the version that holds the mark. This does not depend on a curation basis. Pure and idempotent.
 *
 * Dropping a starter's previous rules changes its day key once (they sit inside its source, which feeds every day
 * key), so its days rebuild. That is accepted and deterministic: the rules for every day after the boundary are the
 * same before and after.
 *
 * `nowMs` is the device clock. A clock that jumps forward (set wrong, then put right) rolls what is pending early:
 * the new rules, the leaving starters and the new on-set and flag then apply from that moment instead of at their
 * boundary. That is accepted: it is deterministic (the same lineup and time give the same result on every TV) and
 * recoverable (nothing is lost; the next plan works from what the lineup holds then).
 */
export function rolled(lineup: Lineup, nowMs: bigint): Lineup {
  const basis = lineup.curationBasis;
  const basisPast = basis !== null && basis.fromMs <= nowMs;
  // Checked first, so a lineup with nothing past (nearly always) allocates nothing.
  if (!basisPast && !lineup.channels.some((c) => isPast(c, nowMs))) {
    return lineup;
  }
  return createLineup({
    ...lineup,
    channels: lineup.channels.map((c) => rolledChannel(c, nowMs)),
    curationBasis: basisPast ? null : basis,
  });
}

function leavesBy(channel: LineupChannel, nowMs: bigint): boolean {
  return channel.leavesAtMs !== null && channel.leavesAtMs <= nowMs;
}

function dropsPrevious(channel: LineupChannel, nowMs: bigint): boolean {
  const source = channel.source;
  return (
    source.kind === "starter" &&
    source.rulesFromMs !== null &&
    source.rulesFromMs <= nowMs
  );
}

function isPast(channel: LineupChannel, nowMs: bigint): boolean {
  return leavesBy(channel, nowMs) || dropsPrevious(channel, nowMs);
}

// A hidden channel's "added", once the boundary it was hidden at has passed (its leave time, which a switch-off of an
// on-air starter sets): the viewer's mark goes down to "touched".
function lowered(channel: LineupChannel): LineupChannel {
  return channel.state === "userHidden" && channel.viewerChoice === "added"
    ? copyLineupChannel(channel, { viewerChoice: "touched" })
    : channel;
}

function rolledChannel(channel: LineupChannel, nowMs: bigint): LineupChannel {
  const leaves = leavesBy(channel, nowMs);
  const drops = dropsPrevious(channel, nowMs);
  if (!leaves && !drops) return channel;
  let next = leaves ? lowered(channel) : channel;
  if (leaves) {
    next = createLineupChannel({
      ...next,
      state: channel.state === "on" ? "shelf" : channel.state,
      leavesAtMs: null,
    });
  }
  if (drops) {
    next = createLineupChannel({
      ...next,
      source: starterWithoutPrevious(channel.source as ChannelSourceStarter),
    });
  }
  return next;
}

/**
 * `starter` with `rules` as its rules, starting at `boundaryMs`, for a starter that is on the air: nothing of one that
 * is not on today (a shelved starter being switched on) needs protecting, so that one takes new rules at once
 * (`starterWithRulesNow`). `boundaryMs` must be after `nowMs` and a broadcast-day start of the starter's own timing.
 * `rules` must keep the current timing (a timing change is not a re-resolve) and the starter must be unedited. Equal to
 * the current rules: unchanged. While a boundary is pending (`rulesFromMs` after `nowMs`) the previous rules stay and
 * the rules are replaced, so a second change before the boundary does not show today a third version; a change back to
 * the previous rules drops them. Otherwise the current rules become the previous ones until `boundaryMs`.
 * Throws `RangeError` where the Kotlin `require` fails.
 */
export function withNewRules(
  starter: ChannelSourceStarter,
  rules: ChannelRules,
  nowMs: bigint,
  boundaryMs: bigint,
): ChannelSourceStarter {
  if (starter.edited) {
    throw new RangeError("Only an unedited starter follows new rules");
  }
  if (!valueEquals(rules.timing, starter.rules.timing)) {
    throw new RangeError("New rules keep the current timing");
  }
  if (valueEquals(rules, starter.rules)) return starter;
  // Checked only for a change: no change needs a boundary.
  if (!(boundaryMs > nowMs)) throw new RangeError("The boundary is after now");
  if (!isDayStart(starter.rules, boundaryMs)) {
    throw new RangeError("The boundary is a broadcast-day start");
  }
  const pending = starter.rulesFromMs !== null && starter.rulesFromMs > nowMs;
  const replaced = starterSource({ ...starter, rules });
  if (pending && valueEquals(rules, starter.previousRules)) {
    return starterWithoutPrevious(replaced);
  }
  if (pending) return replaced;
  return starterWithPrevious(replaced, starter.rules, boundaryMs);
}

/**
 * Whether `t` is the start of a broadcast day of `rules`' timing, by the epoch arithmetic of docs/rules-format.md
 * ("Timing"): a day starts where (t + offset - start) is a whole epoch. The offset is the fixed one the rules hold, so
 * a daylight-saving change moves nothing.
 */
export function isDayStart(rules: ChannelRules, t: bigint): boolean {
  const settings = schedulerSettingsFromRules(rules);
  const epoch = epochMs(settings);
  // Kotlin's `Long.mod` is a floor modulo; the epoch is positive, so a zero remainder is the same either way.
  return (t + offsetMs(settings) - startMs(settings)) % epoch === 0n;
}

/** Whether two sets of channel IDs hold the same IDs, by value (a Kotlin `Set<ChannelId>` `==`). */
function sameIds(
  a: ReadonlySet<ChannelId>,
  b: ReadonlySet<ChannelId>,
): boolean {
  const left = new Set([...a].map((id) => id.value));
  const right = new Set([...b].map((id) => id.value));
  return left.size === right.size && [...left].every((v) => right.has(v));
}

/**
 * `change`, a lineup made from `lineup` at `nowMs`, with the basis that keeps the days before `boundaryMs` as they
 * were when its curated on-set or "Use my collections" differs from `lineup`'s. The on-sets are the shared ones
 * (`curatedOn`, with `recipeKeys`, the catalog's recipe keys): `lineup`'s of today (the day that ends at `boundaryMs`)
 * and `change`'s of the day that starts at `boundaryMs`, so a starter that starts at the boundary is only in the second
 * and one that leaves at it only in the first. A basis still pending is kept (the days before its boundary are already
 * those of the oldest on-set), and so is `change` when neither differs.
 */
export function withBasisFor(
  lineup: Lineup,
  change: Lineup,
  nowMs: bigint,
  boundaryMs: bigint,
  recipeKeys: ReadonlySet<string>,
): Lineup {
  const basis = lineup.curationBasis;
  const pending = basis !== null && basis.fromMs > nowMs;
  // Worked out only when no basis is pending (nearly every edit and plan of a day after its first change).
  const before = pending
    ? null
    : curatedOn(lineup, lineupDayEndingAt(boundaryMs), recipeKeys);
  const differs =
    before !== null &&
    (!sameIds(
      before,
      curatedOn(change, lineupDayStartingAt(boundaryMs), recipeKeys),
    ) ||
      lineup.useMyCollections !== change.useMyCollections);
  return differs && before !== null
    ? createLineup({
        ...change,
        curationBasis: {
          fromMs: boundaryMs,
          on: before,
          household: lineup.useMyCollections,
        },
      })
    : change;
}
