// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

/**
 * A value's class name for a log line: "Watching" for a `LiveState.Watching`, and "" for an anonymous class. Call it on
 * a value (`logName(state)`).
 *
 * TypeScript has no `Class<*>` or binary name, so the closest honest translation reads the constructor's name and
 * takes the part after the last `$` or `.`, exactly where the Kotlin binary name keeps the class's own name. A name
 * that starts with a digit is anonymous, as in the Kotlin version.
 */
export function logName(value: unknown): string {
  const constructor = Object(value).constructor;
  const name = typeof constructor === "function" ? constructor.name : "";
  const last =
    name
      .substring(name.lastIndexOf(".") + 1)
      .split("$")
      .pop() ?? "";
  return last.length > 0 && /^[0-9]/.test(last) ? "" : last;
}
