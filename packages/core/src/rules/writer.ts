// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { JsonNumber, JsonObject, JsonValue } from "./strictJson";
import type {
  ChannelRules,
  Filler,
  Filters,
  Ordering,
  Source,
  Timing,
} from "./types";
import {
  FILLER_MODE_WIRE_NAME,
  FILTER_KIND_WIRE_NAME,
  filtersHasAnyRuntime,
} from "./types";
import { ORDERING_MODE_WIRE_NAME } from "./vocabulary";

/**
 * Writes rules in one stable form: fixed field order, two-space indent, a closing newline. A field that has a default
 * is written only if the rules hold it, and fields in an `extras` come after the known ones, so a file read and written
 * again keeps its text. The seed is written as the canonical decimal string it was read from.
 *
 * Translated from the Kotlin `RulesWriter.kt` and `FiltersWriter.kt`. The Kotlin builds a `kotlinx.serialization` tree
 * and prints it with `prettyPrint` on and a two-space indent; the printer is written out here, because `JSON.stringify`
 * keeps no number's spelling and cannot print an object in a given member order for every key. A string is quoted by
 * `JSON.stringify`, which escapes the same characters the Kotlin does (`"`, `\`, the C0 controls, as `\b \t \n \f \r` or
 * lower-case `\u00xx`) and leaves every other character as it is.
 */

const INDENT = "  ";

/** What [writeRules] puts between two entries of the `sources` list. */
export const SOURCE_SEPARATOR = ",\n";

/** `rules` as text: one stable form, ending in a newline. */
export function writeRules(rules: ChannelRules): string {
  return `${print(tree(rules), 0)}\n`;
}

const NESTED_OPEN = "[\n  [\n";
const NESTED_CLOSE = "\n  ]\n]";

/**
 * The text `source` takes as one entry of the `sources` list in [writeRules]' output, indent included and without the
 * [SOURCE_SEPARATOR] before or after it. Rules with one more source are written [SOURCE_SEPARATOR] plus this longer,
 * so a caller can add up the size of rules source by source without writing them whole each time.
 */
export function sourceEntry(source: Source): string {
  // A list in a list puts the entry at the depth of the `sources` entries: the top-level object, then the list.
  const nested = print([[sourceTree(source)]], 0);
  return nested.slice(NESTED_OPEN.length, nested.length - NESTED_CLOSE.length);
}

/* ---------------------------------------------------------------------------------------------------------------- */
/* The printer                                                                                                       */
/* ---------------------------------------------------------------------------------------------------------------- */

function print(value: JsonValue, depth: number): string {
  if (value === null) return "null";
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "boolean") return value ? "true" : "false";
  if (Array.isArray(value)) {
    if (value.length === 0) return "[]";
    const inner = INDENT.repeat(depth + 1);
    const items = value.map((item) => inner + print(item, depth + 1));
    return `[\n${items.join(",\n")}\n${INDENT.repeat(depth)}]`;
  }
  if (value instanceof Map) {
    if (value.size === 0) return "{}";
    const inner = INDENT.repeat(depth + 1);
    const members: string[] = [];
    for (const [key, member] of value) {
      members.push(
        `${inner}${JSON.stringify(key)}: ${print(member, depth + 1)}`,
      );
    }
    return `{\n${members.join(",\n")}\n${INDENT.repeat(depth)}}`;
  }
  // A number keeps the spelling it was read with.
  return value.text;
}

/* ---------------------------------------------------------------------------------------------------------------- */
/* The tree                                                                                                          */
/* ---------------------------------------------------------------------------------------------------------------- */

function int(n: number): JsonNumber {
  return { kind: "number", text: String(n) };
}

/** Known fields first, in the order `known` puts them, then each extra that does not reuse a known key. */
function obj(
  extras: JsonObject,
  known: (fields: JsonObject) => void,
): JsonObject {
  const fields: JsonObject = new Map();
  known(fields);
  for (const [key, value] of extras) {
    if (!fields.has(key)) fields.set(key, value);
  }
  return fields;
}

function tree(rules: ChannelRules): JsonObject {
  return obj(rules.extras, (f) => {
    f.set("formatVersion", int(rules.formatVersion));
    if (rules.name !== null) f.set("name", rules.name);
    f.set("seed", rules.seed.toString());
    f.set("sources", rules.sources.map(sourceTree));
    if (rules.exclusions !== null) {
      f.set("exclusions", rules.exclusions.map(sourceTree));
    }
    if (rules.maxRating !== null) f.set("maxRating", rules.maxRating);
    if (rules.ordering !== null) {
      f.set("ordering", orderingTree(rules.ordering));
    }
    if (rules.filters !== null) f.set("filters", filtersTree(rules.filters));
    f.set("timing", timingTree(rules.timing));
    if (rules.filler !== null) f.set("filler", fillerTree(rules.filler));
  });
}

function orderingTree(ordering: Ordering): JsonObject {
  return obj(ordering.extras, (f) => {
    f.set("mode", ORDERING_MODE_WIRE_NAME[ordering.mode]);
    const caps = ordering.caps;
    if (caps !== null) {
      f.set(
        "caps",
        obj(caps.extras, (c) => {
          if (caps.series !== null) c.set("series", int(caps.series));
          if (caps.film !== null) c.set("film", int(caps.film));
        }),
      );
    }
    if (ordering.repeatGapMinutes !== null) {
      f.set("repeatGapMinutes", int(ordering.repeatGapMinutes));
    }
    if (ordering.pairUpToMinutes !== null) {
      f.set("pairUpToMinutes", int(ordering.pairUpToMinutes));
    }
  });
}

function timingTree(timing: Timing): JsonObject {
  return obj(timing.extras, (f) => {
    if (timing.blockLength !== null) {
      f.set("blockLength", int(timing.blockLength));
    }
    if (timing.alignToGrid !== null) f.set("alignToGrid", timing.alignToGrid);
    if (timing.epochHours !== null) f.set("epochHours", int(timing.epochHours));
    if (timing.graceHours !== null) f.set("graceHours", int(timing.graceHours));
    if (timing.gridMinutes !== null) {
      f.set("gridMinutes", int(timing.gridMinutes));
    }
    if (timing.minRuntimeSeconds !== null) {
      f.set("minRuntimeSeconds", int(timing.minRuntimeSeconds));
    }
    f.set(
      "broadcastDay",
      obj(timing.broadcastDay.extras, (d) => {
        d.set("utcOffsetMinutes", int(timing.broadcastDay.utcOffsetMinutes));
        if (timing.broadcastDay.start !== null) {
          d.set("start", timing.broadcastDay.start);
        }
      }),
    );
  });
}

function fillerTree(filler: Filler): JsonObject {
  return obj(filler.extras, (f) => {
    f.set("mode", FILLER_MODE_WIRE_NAME[filler.mode]);
    if (filler.every !== null) f.set("every", int(filler.every));
    if (filler.source !== null) f.set("source", sourceTree(filler.source));
  });
}

function sourceTree(source: Source): JsonObject {
  return obj(source.extras, (f) => {
    f.set("type", source.kind);
    switch (source.kind) {
      case "library":
      case "collection":
      case "series":
      case "item":
        f.set("id", source.id);
        return;
      case "genre":
      case "tag":
      case "studio":
        f.set("name", source.name);
        return;
      case "yearRange":
        f.set("from", int(source.from));
        f.set("to", int(source.to));
        return;
    }
  });
}

/** The `filters` object, in the field order of docs/rules-format.md, "Filters" (the Kotlin `FiltersWriter`). */
function filtersTree(filters: Filters): JsonObject {
  return obj(filters.extras, (f) => {
    if (filters.genres !== null) f.set("genres", [...filters.genres]);
    if (filters.notGenres !== null) f.set("notGenres", [...filters.notGenres]);
    if (filters.tags !== null) f.set("tags", [...filters.tags]);
    if (filters.studios !== null) f.set("studios", [...filters.studios]);
    const from = filters.yearFrom;
    const to = filters.yearTo;
    if (from !== null && to !== null) {
      f.set(
        "years",
        obj(filters.yearsExtras, (y) => {
          y.set("from", int(from));
          y.set("to", int(to));
        }),
      );
    }
    if (filtersHasAnyRuntime(filters)) f.set("runtime", runtimeTree(filters));
    if (filters.kind !== null) {
      f.set("kind", FILTER_KIND_WIRE_NAME[filters.kind]);
    }
  });
}

function runtimeTree(filters: Filters): JsonObject {
  return obj(filters.runtimeExtras, (f) => {
    if (filters.minRuntimeMinutes !== null) {
      f.set("minMinutes", int(filters.minRuntimeMinutes));
    }
    if (filters.maxRuntimeMinutes !== null) {
      f.set("maxMinutes", int(filters.maxRuntimeMinutes));
    }
    const episode = minutesWindow(
      filters.episodeMinRuntimeMinutes,
      filters.episodeMaxRuntimeMinutes,
      filters.episodeRuntimeExtras,
    );
    if (episode !== null) f.set("episode", episode);
    const movie = minutesWindow(
      filters.movieMinRuntimeMinutes,
      filters.movieMaxRuntimeMinutes,
      filters.movieRuntimeExtras,
    );
    if (movie !== null) f.set("movie", movie);
  });
}

function minutesWindow(
  min: number | null,
  max: number | null,
  extras: JsonObject,
): JsonObject | null {
  if (min === null && max === null) return null;
  return obj(extras, (f) => {
    if (min !== null) f.set("minMinutes", int(min));
    if (max !== null) f.set("maxMinutes", int(max));
  });
}
