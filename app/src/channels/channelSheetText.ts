// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  playsRowsOf,
  sourceLabelsOf,
  type ChannelDay,
  type ChannelProperties,
  type ChannelWords,
  type DraftSource,
  type PlaysItem,
  type PlaysKind,
  type PlaysRow,
  type RulesDescription,
} from "@stationbreak/core";
import { displayText } from "../data/titles";
import type { Describe } from "../guide/holdings";
import type { ChannelLibrary } from "./channelSources";

// The words of the properties sheet's "What it plays" and "How it runs" (Fire `ChannelPropertiesRows.kt`).

/** A row of the sheet: its label and its value. */
export type PropertyRow = readonly [label: string, value: string];

/**
 * The library's names for the sources of a channel: genres and tags are their own names; a collection, show or film by
 * `library`, else a film or show as far as the day's programmes tell it. A source neither names (a whole library above
 * all, which no run holds a name for) comes back empty: the sheet counts it, and never shows an ID (docs/parity.md).
 */
export function sheetWords(
  day: ChannelDay | undefined,
  describe: Describe | undefined,
  library?: ChannelLibrary,
): ChannelWords {
  const nameOf = (kind: DraftSource["kind"], key: string): string => {
    if (kind === "genre" || kind === "tag") return key;
    if (kind === "pick") return describe?.(key)?.title ?? "";
    if (kind !== "show") return "";
    const item = day?.pool.find((i) => i.seriesId === key);
    const info = item === undefined ? null : describe?.(item.id);
    return info?.seriesName ?? "";
  };
  return {
    sourceLabels: async (sources) => {
      const named =
        library &&
        sourceLabelsOf(
          library.snapshot,
          library.collectionNames,
          new Map(),
          sources,
        );
      return new Map(
        sources.map((s) => {
          // The core gives a source it cannot name its own key back.
          const known = named?.get(s);
          return [
            s,
            known !== undefined && known !== s.key
              ? known
              : nameOf(s.kind, s.key),
          ];
        }),
      );
    },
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
    names.length > 0 ? `${prefix} ${listed(names)}` : null;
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

// The names of a row, cleaned as every server name is; those with none are counted, so no list looks whole that is not.
function listed(texts: readonly string[]): string {
  const named = texts.flatMap((t) => displayText(t) ?? []);
  const unnamed = texts.length - named.length;
  if (unnamed === 0) return named.join(", ");
  return named.length === 0
    ? `${unnamed} not named here`
    : `${named.join(", ")} + ${unnamed} more`;
}

const rowOf = (row: PlaysRow): PropertyRow => [
  PLAYS_LABEL[row.kind],
  listed(row.items.map(itemText)),
];

/**
 * The guide box's line for a channel with no personality (Fire `ChannelBoxText.playsLine`): the first row of what it
 * plays as "Label: values"; null with no row. The theme's anchors and what narrows the pool are not such rows there.
 */
export function playsLine(properties: ChannelProperties): string | null {
  const first = playsRowsOf(
    properties.description,
    [],
    properties.leftoversCeiling,
  )[0];
  // A row the day names nothing of would only count what it lists: no line.
  if (first === undefined) return null;
  if (first.items.every((i) => displayText(itemText(i)) === null)) return null;
  return rowOf(first).join(": ");
}

/** "What it plays": core's rows, then what narrows the rest. */
export function playRows(properties: ChannelProperties): PropertyRow[] {
  const rows = playsRowsOf(
    properties.description,
    properties.anchors,
    properties.leftoversCeiling,
  ).map(rowOf);
  const only = narrowed(properties.description);
  return only.length === 0
    ? rows
    : [...rows, ["Only includes", only.join(", ")]];
}

export const ORDER_NAMES = {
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
  const name =
    order && ORDER_NAMES[order.kind === "play" ? order.order : order.mode];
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
