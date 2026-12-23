// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { canonicalId, CollectionNames } from "../../model/types";
import { movie, series, snapshot } from "../../testing/snapshots";
import {
  pickerCollections,
  pickerGenres,
  pickerTags,
  searchTitles,
  sourceLabelsOf,
  studioSpellingsOf,
} from "../catalogPicker";

const id = (n: number) => canonicalId(n.toString(16).padStart(32, "0"));
const named = (n: number, name: string, year: number | null = null) => {
  const film = movie(id(n), { genres: ["Drama"] });
  return { ...film, name, item: { ...film.item, productionYear: year } };
};

const library = snapshot({
  items: [named(1, "Zulu"), named(2, "alien", 1979), named(3, "100% Wool")],
  series: [
    {
      ...series(id(9), {
        genres: ["drama", "Comedy"],
        tags: ["b", "A", ""],
        studios: ["Aardman Animations", "aardman animations"],
      }),
      name: "Aliens Abroad",
    },
  ],
});
const collections = new CollectionNames(
  new Map([
    [id(20), "westerns"],
    [id(21), "Heists"],
  ]),
);

describe("the builder's pickers", () => {
  it("lists collections, genres and tags by folded name", () => {
    expect(pickerCollections(collections).map((e) => e.label)).toEqual([
      "Heists",
      "westerns",
    ]);
    expect(pickerGenres(library).map((e) => e.key)).toEqual([
      "Comedy",
      "Drama",
    ]);
    expect(pickerTags(library).map((e) => e.key)).toEqual(["A", "b"]);
  });

  it("finds shows and films by a part of their name", () => {
    expect(searchTitles(library, "  ALIEN ")).toEqual([
      { id: id(2), name: "alien", kind: "film", year: 1979 },
      { id: id(9), name: "Aliens Abroad", kind: "show", year: null },
    ]);
    expect(searchTitles(library, "0%")).toHaveLength(1);
    expect(searchTitles(library, "a")).toEqual([]);
    expect(searchTitles(library, "a".repeat(65))).toEqual([]);
  });

  it("gives at most 30 titles", () => {
    const many = snapshot({
      items: Array.from({ length: 40 }, (_, i) => named(i + 1, `Film ${i}`)),
    });
    expect(searchTitles(many, "film")).toHaveLength(30);
  });

  it("labels each source, and keeps the key of one that is gone", () => {
    const sources = [
      { kind: "library", key: "lib1" },
      { kind: "collection", key: id(21) },
      { kind: "show", key: id(9) },
      { kind: "pick", key: id(2) },
      { kind: "pick", key: id(99) },
      { kind: "genre", key: "Drama" },
    ] as const;
    const labels = sourceLabelsOf(
      library,
      collections,
      new Map([["lib1", "Movies"]]),
      sources,
    );
    expect(sources.map((s) => labels.get(s))).toEqual([
      "Movies",
      "Heists",
      "Aliens Abroad",
      "alien",
      id(99),
      "Drama",
    ]);
  });

  it("shows a folded studio in the library's spelling", () => {
    const names = ["aardman animations", "Gone"];
    expect([...studioSpellingsOf(library, names).values()]).toEqual([
      "Aardman Animations",
      "Gone",
    ]);
  });
});
