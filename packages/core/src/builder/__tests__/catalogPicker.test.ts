// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { canonicalId, CollectionNames } from "../../model/types";
import { episode, movie, series, snapshot } from "../../testing/snapshots";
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

  it("sorts by folded name and keeps the smallest spelling", () => {
    const mixed = snapshot({
      items: [
        movie(id(1), { genres: ["drama", "b"], studios: ["pixar"] }),
        movie(id(2), { genres: ["Drama", "A", "Éte", "éte"] }),
      ],
      series: [series(id(3), { genres: ["C"], studios: ["  Pixar  "] })],
    });
    // Folded order, not plain string order; letters beyond ASCII are not folded.
    expect(pickerGenres(mixed).map((e) => e.key)).toEqual([
      "A",
      "b",
      "C",
      "Drama",
      "Éte",
      "éte",
    ]);
    expect([...studioSpellingsOf(mixed, ["pixar"]).values()]).toEqual([
      "Pixar",
    ]);
  });

  it("takes the first 30 by stored name, then sorts by folded name", () => {
    const upper = Array.from({ length: 30 }, (_, i) =>
      named(i + 1, `Film ${String(i).padStart(2, "0")}`),
    );
    const lower = named(40, "a film");
    const titles = searchTitles(snapshot({ items: [lower, ...upper] }), "film");
    expect(titles.map((t) => t.name)).not.toContain("a film");
    expect(titles[0].name).toBe("Film 00");
  });

  it("counts code points and takes _ and \\ as letters", () => {
    const odd = snapshot({ items: [named(1, "a_b\\c " + "😀".repeat(64))] });
    expect(searchTitles(odd, "😀".repeat(64))).toHaveLength(1);
    expect(searchTitles(odd, "😀".repeat(65))).toEqual([]);
    expect(searchTitles(odd, "_b\\")).toHaveLength(1);
    expect(searchTitles(odd, "a.b")).toEqual([]);
  });

  it("never finds or labels an episode as a film", () => {
    const one = { ...episode(id(5), id(9)), name: "Pilot" };
    const held = snapshot({ items: [one] });
    expect(searchTitles(held, "pilot")).toEqual([]);
    const pick = { kind: "pick", key: id(5) } as const;
    const labels = sourceLabelsOf(held, collections, new Map(), [pick]);
    expect(labels.get(pick)).toBe(id(5));
  });
});
