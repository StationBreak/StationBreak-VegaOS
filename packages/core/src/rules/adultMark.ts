// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { JsonObject } from "./strictJson";
import type { ChannelRules } from "./types";

// Ported from AdultMark.kt (#984). The mark of a custom channel that is adult content: an unknown top-level field of the rules,
// `ADULT_MARK_KEY`, set to `true`. It is not a rules-format feature, so the format version does not change; the rules carry it
// as any unknown field is carried. Rules without it are not adult. Only the builder sets it (a copy of an adult built-in
// channel), and it never clears it. Nothing here reads or writes a file.

/** The recipe key of After Hours, the one built-in channel whose copies are adult. */
export const AFTER_HOURS_KEY = "after-hours";

/** The name of the unknown field. */
export const ADULT_MARK_KEY = "stationbreakAdult";

/** True when `rules` (or an `extras` object) carry the mark: the field is the boolean `true`, and nothing else counts. */
export function isAdultMarked(rules: ChannelRules | JsonObject): boolean {
  const extras = rules instanceof Map ? rules : rules.extras;
  return extras.get(ADULT_MARK_KEY) === true;
}

/** `rules` with the mark set when `adult`, and with no mark otherwise. The input is not changed. */
export function withAdultMark(
  rules: ChannelRules,
  adult: boolean,
): ChannelRules {
  const extras: JsonObject = new Map(rules.extras);
  if (adult) extras.set(ADULT_MARK_KEY, true);
  else extras.delete(ADULT_MARK_KEY);
  return { ...rules, extras };
}
