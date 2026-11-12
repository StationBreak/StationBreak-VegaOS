// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { ChannelRules } from "../../rules/types";
import type { ChannelSourceStarter } from "./lineup";

// The day-boundary machinery (spec 23, D1, F2) of `LineupRoll.kt`. Only `rulesFor` is ported so far, because
// `lineupDay.ts` reads it; `householdFor`, `rolled`, `withNewRules` and `isDayStart` come with the planner.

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
