// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { valueEquals } from "../engine/valueEquals";
import { FAIR_WALK } from "./fairWalk";
import { readRulesText } from "./reader";
import { checkChannelRules, type ChannelRules } from "./types";
import { RulesTypeError } from "./vocabulary";
import { writeRules } from "./writer";

// The move to format 7 (reference docs/adr/0034-curated-passes-format-6.md, "What moves", carried to 7 by
// docs/adr/0035-curated-fair-walk-format-7.md), from FormatSevenMove.kt and `ChannelRules.atFormat7`. The reference's
// legacy move to 6 is not ported: no build of this app recorded a move marker.

// The move test writes and reads the rules again, so a path that asks every day pays for it once.
const moves = new WeakMap<ChannelRules, ChannelRules>();

/**
 * `rules` at format 7 when they pass the move test, else `rules` itself; rules that say 7 are returned as they are.
 * Both must hold:
 * - (a) the rules at 7 build with nothing dropped: no extra is lost to the version 7 vocabulary, and
 * - (b) the same text read again as a version 7 file equals the rules as they are, every field but `formatVersion` (a
 *   read that fails counts as not equal). So no dormant field (a v1 `filters`, a v2 `pairUpToMinutes`) becomes live.
 */
export function atFormat7(rules: ChannelRules): ChannelRules {
  let result = moves.get(rules);
  if (result === undefined) {
    result = movedToFormat7(rules) ?? rules;
    moves.set(rules, result);
  }
  return result;
}

function movedToFormat7(rules: ChannelRules): ChannelRules | null {
  if (rules.formatVersion >= FAIR_WALK.FORMAT_VERSION) return null;
  const moved = { ...rules, formatVersion: FAIR_WALK.FORMAT_VERSION };
  try {
    checkChannelRules(moved);
  } catch (error) {
    if (error instanceof RulesTypeError) return null;
    throw error;
  }
  const read = readRulesText(writeRules(moved));
  return read.kind === "ok" && valueEquals(read.rules, moved) ? moved : null;
}
