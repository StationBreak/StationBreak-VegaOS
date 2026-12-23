// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  playsRowsOf,
  type ChannelDay,
  type ChannelProperties,
  type ChannelWords,
  type PlaysItem,
  type PlaysKind,
  type RulesDescription,
} from "@stationbreak/core";
import type { Describe } from "../guide/holdings";

// The words of the properties sheet's "What it plays" and "How it runs" (Fire `ChannelPropertiesRows.kt`).

/** A row of the sheet: its label and its value. */
export type PropertyRow = readonly [label: string, value: string];

/**
 * The library's names for the sources of a channel, as far as its day tells them: genres and tags are their own names,
 * a title by the library, a show by the day's programmes. A collection, a library or a show not on today has no name
 * here and comes back empty, so it is left off the sheet rather than shown as an ID (docs/parity.md).
 */
export function sheetWords(
  day: ChannelDay | undefined,
  describe: Describe | undefined,
): ChannelWords {
  const nameOf = (kind: string, key: string): string => {
    if (kind === "genre" || kind === "tag") return key;
    if (kind !== "show" && kind !== "pick") return "";
    if (kind === "pick") return describe?.(key)?.title ?? "";
    const item = day?.pool.find((i) => i.seriesId === key);
    const info = item === undefined ? null : describe?.(item.id);
    return info?.seriesName ?? "";
  };
  return {
    sourceLabels: async (sources) =>
      new Map(sources.map((s) => [s, nameOf(s.kind, s.key)])),
    studioNames: async () => new Map(),
  };
}

const PLAYS_LABEL: Record<PlaysKind, string> = {
  genres: "Genres",
  tags: "Tags",
  collections: "Collections",
  shows: "Shows",
  titles: "Titles",
  libraries: "Libraries",
  studios: "Studios",
  years: "Years",
  always: "Always",
  never: "Never",
};

function itemText(item: PlaysItem): string {
  switch (item.kind) {
    case "name":
      return item.text;
    case "years":
      return `${item.from} to ${item.to}`;
    case "ratedAbove":
      return `Anything rated above ${item.rating}`;
  }
}

function windowText(window: {
  readonly min: number | null;
  readonly max: number | null;
}): string {
  const { min, max } = window;
  if (min !== null && max !== null) return `${min} to ${max} min`;
  return max !== null ? `up to ${max} min` : `at least ${min} min`;
}

function narrowed(description: RulesDescription | null): string[] {
  const n = description?.narrowing;
  if (n === undefined) return [];
  const list = (prefix: string, names: readonly string[]) =>
    names.length > 0 ? `${prefix} ${names.join(", ")}` : null;
  return [
    n.only === null ? null : n.only === "films" ? "Films only" : "Shows only",
    list("In", n.genres),
    list("Not", n.notGenres),
    list("Tagged", n.tags),
    list("From", n.studios),
    n.yearFrom === null || n.yearTo === null
      ? null
      : `From ${n.yearFrom} to ${n.yearTo}`,
    n.runtime && windowText(n.runtime),
    n.episodeRuntime && `Episodes ${windowText(n.episodeRuntime)}`,
    n.movieRuntime && `Films ${windowText(n.movieRuntime)}`,
  ].filter((part): part is string => part !== null);
}

/** "What it plays": core's rows, then what narrows the rest. */
export function playRows(properties: ChannelProperties): PropertyRow[] {
  const rows = playsRowsOf(
    properties.description,
    properties.anchors,
    properties.leftoversCeiling,
  ).flatMap((row): PropertyRow[] => {
    const value = row.items.map(itemText).filter((t) => t !== "");
    return value.length === 0
      ? []
      : [[PLAYS_LABEL[row.kind], value.join(", ")]];
  });
  const only = narrowed(properties.description);
  return only.length === 0
    ? rows
    : [...rows, ["Only includes", only.join(", ")]];
}

const ORDER = {
  shuffle: "Shuffle",
  rotation: "Rotation",
  inOrder: "In order",
  chronological: "By air date",
  randomInOrder: "Shows in turn, in order",
  curated: "Programmed",
} as const;

/** "How it runs": the order with the day's start, the block length, and the code two TVs compare. */
export function runRows(properties: ChannelProperties): PropertyRow[] {
  const { timing, description } = properties;
  if (timing === null) return [];
  const order = description?.order;
  const name = order && ORDER[order.kind === "play" ? order.order : order.mode];
  const rows: PropertyRow[] = [
    [
      "Order",
      [name, `New day at ${timing.dayStart}`]
        .filter(Boolean)
        .join("  \u00B7  "),
    ],
  ];
  if (timing.blockLength !== null) {
    rows.push(["Block length", `${timing.blockLength} in a row`]);
  }
  rows.push(["Matching code", timing.scheduleCode]);
  return rows;
}
