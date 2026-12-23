import {
  StarterCatalog,
  channelPropertiesOf,
  type ChannelDay,
  type ChannelProperties,
} from "@stationbreak/core";
import { runEngine } from "../runEngine";
import { holdingsLine, holdingsList, holdingsOfDay } from "../guide/holdings";
import { playRows, runRows, sheetWords } from "./channelSheetText";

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

  it("says what a day holds, and nothing for a hidden one", async () => {
    const held = (await holdingsOfDay(day, describeItem))!;
    expect(holdingsLine(held)).toMatch(/^\d+ hours? of programmes.* titles?$/);
    expect(holdingsList(held)?.names).toMatch(/^(Title|Series) /);
    expect(holdingsList({ ...held, names: [] })).toBeNull();
    const hidden = { ...day, pool: [] } as ChannelDay;
    expect(await holdingsOfDay(hidden, describeItem)).toBeNull();
  });
});
