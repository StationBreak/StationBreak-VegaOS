// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { readRulesText, type RulesResult } from "../rules/reader";
import { checkChannelRules, type ChannelRules } from "../rules/types";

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

// ---- the rest of the Kotlin `RulesTestSupport.kt`: JSON trees are plain objects ----

/** The tree without `key`. */
export function withoutField(
  tree: Record<string, unknown>,
  key: string,
): Record<string, unknown> {
  const copy = { ...tree };
  delete copy[key];
  return copy;
}

/** Changes the object at `key` (a nested object) with `change`. */
export function edit(
  tree: Record<string, unknown>,
  key: string,
  change: (nested: Record<string, unknown>) => Record<string, unknown>,
): Record<string, unknown> {
  return withField(tree, key, change(tree[key] as Record<string, unknown>));
}

/** A source object: `type` first, then `fields`. */
export function source(
  type: string,
  fields: Record<string, unknown> = {},
): Record<string, unknown> {
  return { type, ...fields };
}

export function libraryJson(
  id: string = PLACEHOLDER_ID,
): Record<string, unknown> {
  return source("library", { id });
}

/**
 * `base` with `changes`, checked as the Kotlin `copy(...)` of a data class with an `init` block checks it: a result
 * the file could not hold throws `RulesTypeError`.
 */
export function copyRules(
  base: ChannelRules,
  changes: Partial<ChannelRules>,
): ChannelRules {
  const copy: ChannelRules = { ...base, ...changes };
  checkChannelRules(copy);
  return copy;
}

/** A number written exactly as `text` in a tree's JSON, for a spelling such as `60.0` that a JS number cannot keep. */
export class RawNumber {
  readonly text: string;

  constructor(text: string) {
    this.text = text;
  }
}

/** The compact JSON text of `tree`, with each `RawNumber` written as its own text. */
export function textWithRaw(tree: Record<string, unknown>): string {
  const marked = JSON.stringify(tree, (_key, value: unknown) =>
    value instanceof RawNumber ? `@@raw:${value.text}@@` : value,
  );
  return marked.replace(/"@@raw:(.*?)@@"/g, "$1");
}
