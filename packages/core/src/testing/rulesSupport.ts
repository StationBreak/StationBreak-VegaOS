// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { readRulesText, type RulesResult } from "../rules/reader";
import type { ChannelRules } from "../rules/types";

// The parts of the Kotlin `RulesTestSupport.kt` the ported rules tests use. A JSON tree is a plain object here, whose
// members keep the order they were added in; `JSON.stringify` of it is the Kotlin `text()`.

export const PLACEHOLDER_ID = "11111111111111111111111111111111";

/** The smallest valid rules file, as a JSON tree that tests change one thing in. */
export function minimalRules(): Record<string, unknown> {
  return {
    formatVersion: 1,
    seed: "1",
    sources: [{ type: "library", id: PLACEHOLDER_ID }],
    timing: { broadcastDay: { utcOffsetMinutes: 0 } },
  };
}

/** `tree` with `key` set to `value`: in place if it is there, else last. */
export function withField(
  tree: Record<string, unknown>,
  key: string,
  value: unknown,
): Record<string, unknown> {
  return { ...tree, [key]: value };
}

/** The compact JSON text of `tree`. */
export function textOf(tree: Record<string, unknown>): string {
  return JSON.stringify(tree);
}

/** Reads `text`, which must be Ok, and returns the rules. */
export function readOk(text: string): ChannelRules {
  const result = readRulesText(text);
  if (result.kind !== "ok") {
    throw new Error(`expected Ok, got ${JSON.stringify(result)}`);
  }
  return result.rules;
}

/** The rules of a result that decoded fully: Ok, or Unsupported only because of a filler mode that is not scheduled. */
export function rulesOf(result: RulesResult): ChannelRules | null {
  switch (result.kind) {
    case "ok":
      return result.rules;
    case "unsupported":
      return result.rules;
    default:
      return null;
  }
}
