// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  StarterCatalog,
  channelPropertiesOf,
  canonicalId,
  CollectionNames,
  type ChannelDay,
  type ChannelProperties,
} from "@stationbreak/core";
import { runEngine } from "../runEngine";
import { holdingsLine, holdingsList, holdingsOfDay } from "../guide/holdings";
import { playRows, playsLine, runRows, sheetWords } from "./channelSheetText";
import type { ChannelLibrary } from "./channelSources";

// The sheet's blocks, from the synthetic library.

const RUN = runEngine({
  librarySize: 400,
  nowMs: BigInt(Date.UTC(2026, 10, 12, 20, 0, 0)),
  offsetMinutes: 0,
  clock: () => 0,
});
const day = RUN.days.find((d) => d.hidden === null && d.pool.length > 0)!;
const channel = RUN.lineup.channels.find(
  (c) => c.id.value === day.channel.id.value,
)!;
const describeItem = (id: string) => {
  const item = day.pool.find((i) => i.id === id);
  if (item === undefined) return null;
  return {
    title: `Title ${id}`,
    seriesName: item.seriesId === null ? null : `Series ${item.seriesId}`,
    kind: item.seriesId === null ? "Movie" : "Episode",
    seasonNumber: null,
    episodeNumber: null,
    productionYear: null,
    runtimeMs: null,
  } as const;
};

describe("the sheet's words", () => {
  it("says what a starter plays and how it runs, with no ID in it", async () => {
    const properties = await channelPropertiesOf(
      channel,
      StarterCatalog,
      sheetWords(day, describeItem),
    );
    expect(playRows(properties).length).toBeGreaterThan(0);
    const runs = runRows(properties);
    expect(runs.map(([label]) => label)).toEqual(
      expect.arrayContaining(["Order", "Matching code"]),
    );
    expect(runs[runs.length - 1]?.[1]).toMatch(/^[0-9A-F]{4}-[0-9A-F]{4}$/);
  });

  it("names a collection and a show from the library, whether or not on today", async () => {
    const id = "c".repeat(32);
    const show = "a".repeat(32);
    const library = {
      snapshot: {
        items: [],
        series: new Map([[canonicalId(show), { name: "Quiet Show" }]]),
      },
      collectionNames: new CollectionNames(
        new Map([[canonicalId(id), "Saturday"]]),
      ),
    } as unknown as ChannelLibrary;
    const words = sheetWords(undefined, undefined, library);
    expect([
      ...(
        await words.sourceLabels([
          { kind: "collection", key: id },
          { kind: "show", key: show },
          { kind: "collection", key: "d".repeat(32) },
        ])
      ).values(),
    ]).toEqual(["Saturday", "Quiet Show", ""]);
  });

  it("counts a source it cannot name, and never shows its ID", async () => {
    const words = sheetWords(day, describeItem);
    const asked = [
      { kind: "collection", key: "c1" },
      { kind: "show", key: "nowhere" },
      { kind: "genre", key: "Drama" },
    ] as const;
    expect([...(await words.sourceLabels(asked)).values()]).toEqual([
      "",
      "",
      "Drama",
    ]);
    const properties = {
      description: {
        sources: [
          { kind: "collection", key: "c1", label: "" },
          { kind: "show", key: "s1", label: "Named\u202e Show" },
          { kind: "show", key: "s2", label: "" },
        ],
        leaveOut: [{ kind: "show", key: "s3", label: "" }],
        kept: [],
        narrowing: {
          genres: ["Drama"],
          notGenres: [],
          tags: [],
          studios: [],
          yearFrom: 1990,
          yearTo: 1999,
          runtime: { min: null, max: 40 },
          episodeRuntime: null,
          movieRuntime: null,
          only: "films",
        },
        ceiling: "PG",
        order: { kind: "kept", mode: "curated" },
        showsCaps: false,
        seriesCap: null,
        filmCap: null,
      },
      anchors: [],
      leftoversCeiling: null,
      timing: { dayStart: "06:00", blockLength: 3, scheduleCode: "AAAA-BBBB" },
      personality: null,
    } as ChannelProperties;
    expect(playRows(properties)).toEqual([
      ["Collections", "1 not named here"],
      ["Shows", "Named Show + 1 more"],
      ["Never", "Anything rated above PG + 1 more"],
      [
        "Only includes",
        "Films only, In Drama, From 1990 to 1999, up to 40 min",
      ],
    ]);
    expect(runRows(properties)).toEqual([
      ["Order", "Programmed  \u00B7  New day at 06:00"],
      ["Block length", "3 in a row"],
      ["Matching code", "AAAA-BBBB"],
    ]);
  });

  it("names a show by its series and a picked title by itself", async () => {
    const episode = { id: "e1", seriesId: "s1" };
    const words = sheetWords(
      { pool: [episode] } as unknown as ChannelDay,
      (id) =>
        id === "e1" || id === "m1"
          ? { ...describeItem(day.pool[0].id)!, title: id, seriesName: "Show" }
          : null,
    );
    const asked = [
      { kind: "show", key: "s1" },
      { kind: "pick", key: "m1" },
    ] as const;
    expect([...(await words.sourceLabels(asked)).values()]).toEqual([
      "Show",
      "m1",
    ]);
  });

  it("words the days, the titles not listed and which list it is", async () => {
    const held = (await holdingsOfDay(day, describeItem))!;
    const many = { ...held, days: 9, names: ["A"], more: 2 };
    expect(holdingsLine(many)).toContain("(about 9 days)");
    expect(holdingsList({ ...many, homeTo: true })).toEqual({
      label: "Home to:",
      names: "A + 2 more",
    });
    expect(holdingsList({ ...many, homeTo: false })?.label).toBe("Mostly:");
  });

  it("says what a day holds, and nothing for a hidden one", async () => {
    const held = (await holdingsOfDay(day, describeItem))!;
    expect(holdingsLine(held)).toMatch(/^\d+ hours? of programmes.* titles?$/);
    expect(holdingsList(held)?.names).toMatch(/^(Title|Series) /);
    expect(holdingsList({ ...held, names: [] })).toBeNull();
    const hidden = { ...day, pool: [] } as ChannelDay;
    expect(await holdingsOfDay(hidden, describeItem)).toBeNull();
  });
});

describe("playsLine", () => {
  const properties = (over: Partial<ChannelProperties>): ChannelProperties => ({
    personality: null,
    description: null,
    anchors: [],
    timing: null,
    leftoversCeiling: null,
    ...over,
  });

  it("is the sheet's first row, label and values", async () => {
    const read = await channelPropertiesOf(
      channel,
      StarterCatalog,
      sheetWords(day, describeItem),
    );
    const [label, value] = playRows({ ...read, anchors: [] })[0];
    expect(playsLine(read)).toBe(`${label}: ${value}`);
  });

  it("is null for a row with nothing the day can name", () => {
    expect(
      playsLine(
        properties({
          description: {
            sources: [{ kind: "collection", key: "c1", label: "" }],
            kept: [],
            leaveOut: [],
            ceiling: null,
          } as unknown as ChannelProperties["description"],
        }),
      ),
    ).toBeNull();
  });

  it("is not the anchors, and null with no row", () => {
    expect(playsLine(properties({ anchors: ["An anchor"] }))).toBeNull();
    expect(playsLine(properties({ leftoversCeiling: "PG" }))).toBe(
      "Never: Anything rated above PG",
    );
  });
});
