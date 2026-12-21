// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { atFormat7 } from "../../rules/formatSevenMove";
import type { ChannelRules } from "../../rules/types";
import { epochNumber, epochStart } from "../../scheduler/epochs";
import {
  isSettingsRefusal,
  schedulerSettingsFromRules,
} from "../schedulerSettingsFromRules";
import {
  customSource,
  starterSource,
  type ChannelSource,
  type LineupChannel,
} from "./lineup";
import { rulesFor } from "./lineupRoll";

// The move marker (reference docs/adr/0034-curated-fair-walk-format-7.md), from MoveMarker.kt: when a channel the planner
// never re-resolves (a custom channel, an edited starter) reads as rules format 7. The marker is the instant of the
// first start of the release that writes 7 on this device: kept outside the lineup, so it is a parameter here, never a
// field of the lineup. Null: no marker known, so nothing moves.

/**
 * `rules` of such a channel as it airs on the day that starts at `dayStartMs`: at format 7 for a day that starts after
 * `moveMarkerMs` when they pass the move test, else as they are.
 */
export function movedFor(
  moveMarkerMs: bigint | null,
  rules: ChannelRules,
  dayStartMs: bigint,
): ChannelRules {
  return moveMarkerMs !== null && dayStartMs > moveMarkerMs
    ? atFormat7(rules)
    : rules;
}

/**
 * The rules `source` airs on the day that starts at `dayStartMs`: a starter's for that day (`rulesFor`; an edited one
 * is also moved, `movedFor`), a custom channel's own (moved), none for a leftovers or unusable channel.
 */
export function rulesAt(
  moveMarkerMs: bigint | null,
  source: ChannelSource,
  dayStartMs: bigint,
): ChannelRules | null {
  switch (source.kind) {
    case "starter": {
      const rules = rulesFor(source, dayStartMs);
      return source.edited ? movedFor(moveMarkerMs, rules, dayStartMs) : rules;
    }
    case "custom":
      return movedFor(moveMarkerMs, source.rules, dayStartMs);
    case "leftovers":
    case "unusable":
      return null;
  }
}

/**
 * The source of `channel` as the lineup should hold it at `nowMs`: a custom channel, or an edited starter, at format 7
 * once the day it is on (its own rules' timing) has started after the marker and the rules pass the move test. The
 * source itself when nothing moves.
 */
export function movedSource(
  channel: LineupChannel,
  nowMs: bigint,
  moveMarkerMs: bigint,
): ChannelSource {
  const source = channel.source;
  if (
    source.kind !== "custom" &&
    !(source.kind === "starter" && source.edited)
  ) {
    return source;
  }
  const started = dayStartOrNull(source.rules, nowMs);
  if (started === null || started <= moveMarkerMs) return source;
  const moved = atFormat7(source.rules);
  if (moved === source.rules) return source;
  return source.kind === "starter"
    ? starterSource({ ...source, rules: moved })
    : customSource(moved);
}

// The start of the day of `rules` that holds `nowMs`, or null for settings the scheduler refuses.
function dayStartOrNull(rules: ChannelRules, nowMs: bigint): bigint | null {
  try {
    const settings = schedulerSettingsFromRules(rules);
    return epochStart(settings, epochNumber(settings, nowMs));
  } catch (error) {
    if (isSettingsRefusal(error)) return null;
    throw error;
  }
}
