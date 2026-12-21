// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { valueEquals } from "../engine/valueEquals";
import { CURATED_ACROSS_DAYS } from "./curatedAcrossDays";
import { readRulesText } from "./reader";
import { checkChannelRules, type ChannelRules } from "./types";
import { RulesTypeError } from "./vocabulary";
import { writeRules } from "./writer";

// The move to format 6 (reference docs/adr/0034-curated-passes-format-6.md, "What moves"), from FormatSixMove.kt and
// `ChannelRules.atFormat6`.

// The move test writes and reads the rules again, so a path that asks every day pays for it once.
const moves = new WeakMap<ChannelRules, ChannelRules>();

/**
 * `rules` at format 6 when they pass the move test, else `rules` itself; rules that say 6 are returned as they are.
 * Both must hold:
 * - (a) the rules at 6 build with nothing dropped: no extra is lost to the version 6 vocabulary, and
 * - (b) the same text read again as a version 6 file equals the rules as they are, every field but `formatVersion` (a
 *   read that fails counts as not equal). So no dormant field (a v1 `filters`, a v2 `pairUpToMinutes`) becomes live.
 */
export function atFormat6(rules: ChannelRules): ChannelRules {
  let result = moves.get(rules);
  if (result === undefined) {
    result = movedToFormat6(rules) ?? rules;
    moves.set(rules, result);
  }
  return result;
}

function movedToFormat6(rules: ChannelRules): ChannelRules | null {
  if (rules.formatVersion >= CURATED_ACROSS_DAYS.FORMAT_VERSION) return null;
  const moved = { ...rules, formatVersion: CURATED_ACROSS_DAYS.FORMAT_VERSION };
  try {
    checkChannelRules(moved);
  } catch (error) {
    if (error instanceof RulesTypeError) return null;
    throw error;
  }
  const read = readRulesText(writeRules(moved));
  return read.kind === "ok" && valueEquals(read.rules, moved) ? moved : null;
}
