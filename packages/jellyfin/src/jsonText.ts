// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

/**
 * A JSON value as the serializer here takes it. `JSON.stringify` cannot write a bigint (a 64-bit
 * `StartTimeTicks`), so the body is written by hand; an object is a [JsonObject] so its members keep the Kotlin's
 * order, which a plain object literal would not promise.
 */
export type JsonValue =
  string | boolean | bigint | number | readonly JsonValue[] | JsonObject;

/** A JSON object as its members in order, so the serializer writes them in the order they were added. */
export class JsonObject {
  private readonly fields: (readonly [string, JsonValue])[] = [];

  member(name: string, value: JsonValue): void {
    this.fields.push([name, value]);
  }

  entries(): readonly (readonly [string, JsonValue])[] {
    return this.fields;
  }
}

/** `value` as JSON text: no whitespace, strings through `JSON.stringify`, a bigint as its decimal digits. */
export function writeJson(value: JsonValue): string {
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "number") {
    // NaN, Infinity and a fraction are not what the server's integer fields read; the Kotlin's `Int` can't hold them.
    if (!Number.isSafeInteger(value)) {
      throw new RangeError(
        "A number in the request body is not a whole number",
      );
    }
    return String(value);
  }
  if (value instanceof JsonObject) return writeMembers(value.entries());
  if (!Array.isArray(value)) {
    throw new RangeError("A value in the request body is not JSON text");
  }
  // `Array.from` fills any hole, so a sparse array can never write `[,]`.
  return `[${Array.from(value, writeJson).join(",")}]`;
}

function writeMembers(
  members: readonly (readonly [string, JsonValue])[],
): string {
  const parts: string[] = [];
  for (const [name, value] of members) {
    parts.push(`${JSON.stringify(name)}:${writeJson(value)}`);
  }
  return `{${parts.join(",")}}`;
}
