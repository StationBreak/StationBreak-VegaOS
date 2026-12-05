// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { CollectionNames, type CanonicalId } from "../../../model/types";
import { SERVER } from "../../../testing/catalogFixtures";
import { Library } from "../../../testing/curationFixtures";
import { evaluatePool } from "../../poolEvaluator";
import { policyOfRecipe } from "../kidStatus";
import { LibraryNames } from "../libraryNames";
import type { Recipe } from "../recipe";
import { RecipeResolver } from "../recipeResolver";
import { StarterCatalog } from "../starterCatalog";

// The recipes catalogs 21 to 32 add or change, through the real resolver and the real pool evaluation under each recipe's own
// policy. Items are invented. Fire tests these in its audit harness and manifests; these pin what each recipe airs, with the young
// ones (Ink & Paint, Fireside, Snowglobe) held to their band's tiers and ceiling.

const NAMES = new CollectionNames(new Map());
const recipe = (key: string): Recipe => {
  const found = StarterCatalog.recipe(key);
  if (found === null || found === undefined) throw new Error(key);
  return found;
};

function pool(key: string, lib: Library): Set<CanonicalId> {
  const snap = lib.snapshot();
  const r = recipe(key);
  const rules = RecipeResolver.resolve(
    r,
    SERVER,
    0,
    NAMES,
    new LibraryNames(snap, NAMES),
  );
  return new Set(
    evaluatePool(rules, snap, policyOfRecipe(r)).items.map((i) => i.id),
  );
}

describe("Ink & Paint (Family 54)", () => {
  it("airs PG-or-below films of the named studios, by exact name or prefix, and nothing a look-alike or above PG", () => {
    const l = new Library();
    const pixar = l.film({
      genres: ["Animation"],
      rating: "PG",
      studios: ["Pixar"],
    });
    const pixarFull = l.film({
      genres: ["Animation"],
      rating: "PG",
      studios: ["Pixar Animation Studios"],
    });
    const dreamworks = l.film({
      genres: ["Animation"],
      rating: "PG",
      studios: ["DreamWorks Animation SKG"],
    });
    const disney = l.film({
      genres: ["Animation"],
      rating: "PG",
      studios: ["Walt Disney Animation Studios"],
    });
    // A G-rated film is at kid level, and with a kid studio (made-for-kids evidence) it is kids tier: the kid channels' title, not a
    // Family-band (grown-up) recipe's.
    const disneyG = l.film({
      genres: ["Animation"],
      rating: "G",
      studios: ["Walt Disney Animation Studios"],
    });
    const pixarG = l.film({
      genres: ["Animation"],
      rating: "G",
      studios: ["Pixar"],
    });
    const lookAlike = l.film({
      genres: ["Animation"],
      rating: "PG",
      studios: ["Pixar Fan Films Ltd"],
    });
    const bareDisney = l.film({
      genres: ["Animation"],
      rating: "PG",
      studios: ["Disney Channel"],
    });
    const teen = l.film({
      genres: ["Animation"],
      rating: "PG-13",
      studios: ["Pixar"],
    });
    const adult = l.film({
      genres: ["Animation"],
      rating: "R",
      studios: ["Pixar"],
    });
    const unrated = l.film({ genres: ["Animation"], studios: ["Pixar"] });
    const got = pool("ink-and-paint", l);
    for (const [name, id, expected] of [
      ["pixar", pixar, true],
      ["pixarFull", pixarFull, true],
      ["dreamworks", dreamworks, true],
      // PG is family level, so a PG Walt Disney Animation film is family tier and airs here (under the PG ceiling); a G one is at kid
      // level and, with the kid studio, kids tier, which a Family-band (grown-up) recipe drops: it airs on the kid channels.
      ["disney", disney, true],
      ["disneyG", disneyG, false],
      ["pixarG", pixarG, false],
      ["lookAlike", lookAlike, false],
      ["bareDisney", bareDisney, false],
      ["teen", teen, false],
      ["adult", adult, false],
      ["unrated", unrated, false],
    ] as const) {
      expect({ name, in: got.has(id) }).toEqual({ name, in: expected });
    }
  });

  it("resolves each anchor studio the library holds as a source, by exact name or prefix only", () => {
    const l = new Library();
    l.film({
      genres: ["Animation"],
      rating: "PG",
      studios: ["Walt Disney Animation Studios"],
    });
    l.film({
      genres: ["Animation"],
      rating: "PG",
      studios: ["Pixar Fan Films Ltd"],
    });
    l.film({
      genres: ["Animation"],
      rating: "PG",
      studios: ["Pixar Animation Studios"],
    });
    const snap = l.snapshot();
    const rules = RecipeResolver.resolve(
      recipe("ink-and-paint"),
      SERVER,
      0,
      NAMES,
      new LibraryNames(snap, NAMES),
    );
    const studios = rules.sources.flatMap((x) =>
      x.kind === "studio" ? [x.name] : [],
    );
    // The anchors resolve to the library's own studio keys, folded.
    expect(studios).toContain("walt disney animation studios");
    expect(studios).toContain("pixar animation studios");
    expect(studios).not.toContain("pixar fan films ltd");
  });

  it("keeps a horror film and a series out, and an anime", () => {
    const l = new Library();
    const horror = l.film({
      genres: ["Animation", "Horror"],
      rating: "PG",
      studios: ["Pixar"],
    });
    const show = l.show(2, {
      genres: ["Animation"],
      rating: "PG",
      studios: ["Pixar"],
    });
    const anime = l.film({
      genres: ["Animation", "Anime"],
      rating: "PG",
      studios: ["Pixar"],
    });
    const got = pool("ink-and-paint", l);
    expect(got.has(horror)).toBe(false);
    expect(got.has(show)).toBe(false);
    expect(got.has(anime)).toBe(false);
  });
});

describe("Fireside (Family 63) and Snowglobe (Kids 20)", () => {
  it("Fireside airs a PG family-tier Christmas title, not a kids-tier one, and nothing above PG", () => {
    const l = new Library();
    const pgFamily = l.film({
      genres: ["Comedy"],
      rating: "PG",
      tags: ["Christmas"],
    });
    const kidsGenreFamily = l.film({
      genres: ["Comedy", "Kids"],
      rating: "PG",
      tags: ["Christmas"],
    });
    const kidsTier = l.film({
      genres: ["Animation", "Family"],
      rating: "G",
      tags: ["Christmas"],
    });
    const teen = l.film({
      genres: ["Comedy"],
      rating: "PG-13",
      tags: ["Christmas"],
    });
    const adult = l.film({
      genres: ["Comedy"],
      rating: "R",
      tags: ["winter holiday"],
    });
    const holidayOnly = l.film({
      genres: ["Comedy"],
      rating: "PG",
      tags: ["holiday"],
    });
    // Fireside is plain (no hold of its own beyond the PG ceiling): an unrated or NR title still fails a ceiling.
    const unrated = l.film({ genres: ["Comedy"], tags: ["Christmas"] });
    const nr = l.film({
      genres: ["Comedy"],
      rating: "NR",
      tags: ["Christmas"],
    });
    const got = pool("fireside", l);
    for (const [name, id, expected] of [
      ["pgFamily", pgFamily, true],
      ["kidsGenreFamily", kidsGenreFamily, true],
      ["kidsTier", kidsTier, false],
      ["teen", teen, false],
      ["adult", adult, false],
      ["holidayOnly", holidayOnly, false],
      ["unrated", unrated, false],
      ["nr", nr, false],
    ] as const) {
      expect({ name, in: got.has(id) }).toEqual({ name, in: expected });
    }
  });

  it("Snowglobe is kids-only at TV-Y7: a kids-tier Christmas title is in, a PG family-tier one is out, the bare holiday tag is no source", () => {
    const l = new Library();
    const kids = l.film({
      genres: ["Animation", "Family"],
      rating: "G",
      tags: ["Christmas"],
    });
    const y7 = l.film({
      genres: ["Animation", "Family"],
      rating: "TV-Y7",
      tags: ["winter holiday"],
    });
    const pgFamily = l.film({
      genres: ["Comedy"],
      rating: "PG",
      tags: ["Christmas"],
    });
    const holidayOnly = l.film({
      genres: ["Animation", "Family"],
      rating: "G",
      tags: ["holiday"],
    });
    const got = pool("snowglobe", l);
    expect(recipe("snowglobe").maxRating).toBe("TV-Y7");
    expect(got.has(kids)).toBe(true);
    expect(got.has(y7)).toBe(true);
    expect(got.has(pgFamily)).toBe(false);
    expect(got.has(holidayOnly)).toBe(false);
  });

  it("Always December drops the bare holiday tag too", () => {
    const l = new Library();
    const xmas = l.film({
      genres: ["Comedy"],
      rating: "PG",
      tags: ["Christmas"],
    });
    const holiday = l.film({
      genres: ["Comedy"],
      rating: "PG",
      tags: ["holiday"],
    });
    const got = pool("always-december", l);
    expect(got.has(xmas)).toBe(true);
    expect(got.has(holiday)).toBe(false);
  });
});

describe("the grown-up recipes of catalogs 21 to 32", () => {
  it("Wrong Side takes Crime without Mystery and without the detective tags", () => {
    const l = new Library();
    const caper = l.film({ genres: ["Crime"], rating: "R" });
    const mystery = l.film({ genres: ["Crime", "Mystery"], rating: "R" });
    const detective = l.film({
      genres: ["Crime"],
      rating: "R",
      tags: ["detective"],
    });
    const got = pool("wrong-side", l);
    expect(got.has(caper)).toBe(true);
    expect(got.has(mystery)).toBe(false);
    expect(got.has(detective)).toBe(false);
  });

  it("the new grown-up recipes keep the kids' genres and anime out", () => {
    const l = new Library();
    const kidsCrime = l.film({ genres: ["Crime", "Kids"], rating: "PG" });
    const animeDoc = l.film({
      genres: ["Documentary", "Anime"],
      tags: ["nature"],
    });
    expect(pool("wrong-side", l).has(kidsCrime)).toBe(false);
    expect(pool("wild-hours", l).has(animeDoc)).toBe(false);
    const kidsNature = l.film({
      genres: ["Documentary", "Kids"],
      tags: ["nature"],
    });
    const nature = l.film({ genres: ["Documentary"], tags: ["nature"] });
    const natureDrama = l.film({ genres: ["Drama"], tags: ["nature"] });
    const got = pool("wild-hours", l);
    expect(got.has(nature)).toBe(true);
    expect(got.has(kidsNature)).toBe(false);
    expect(got.has(natureDrama)).toBe(false);
  });

  it("Banners & Battlements and Smoke-Filled Room keep a documentary out; Short Stack takes movies on its genre or tag only", () => {
    const l = new Library();
    const epic = l.film({ genres: ["History"], rating: "R" });
    const historyDoc = l.film({ genres: ["History", "Documentary"] });
    const politics = l.film({ genres: ["Drama"], tags: ["politics"] });
    const politicsDoc = l.film({ genres: ["Documentary"], tags: ["politics"] });
    expect(pool("banners-and-battlements", l).has(epic)).toBe(true);
    expect(pool("banners-and-battlements", l).has(historyDoc)).toBe(false);
    expect(pool("smoke-filled-room", l).has(politics)).toBe(true);
    expect(pool("smoke-filled-room", l).has(politicsDoc)).toBe(false);
    // The runtime cap (movies under 40 minutes) is applied by the scheduler's item filters, not the pool evaluation; the recipe's
    // filter is pinned by its fingerprint (`catalogManifest.test.ts`). Here: the genre and the tag are the sources, a series is out.
    const shortFilm = l.film({ genres: ["Short"] });
    const tagged = l.film({ genres: ["Drama"], tags: ["short film"] });
    const series = l.show(2, { genres: ["Short"] });
    const got = pool("short-stack", l);
    expect(got.has(shortFilm)).toBe(true);
    expect(got.has(tagged)).toBe(true);
    expect(got.has(series)).toBe(false);
  });

  it("Docs & Dusters airs the Documentary genre or the biography tag, and History alone does not qualify", () => {
    const l = new Library();
    const doc = l.film({ genres: ["Documentary"] });
    const bio = l.film({ genres: ["Drama"], tags: ["biography"] });
    const history = l.film({ genres: ["History"] });
    const docTagOnly = l.film({ genres: ["Drama"], tags: ["documentary"] });
    const got = pool("docs-and-dusters", l);
    expect(got.has(doc)).toBe(true);
    expect(got.has(bio)).toBe(true);
    expect(got.has(history)).toBe(false);
    expect(got.has(docTagOnly)).toBe(false);
  });

  it("Fjord & Fog needs a Nordic tag or network AND a crime genre; the short network names are exact", () => {
    const l = new Library();
    const noir = l.show(2, {
      genres: ["Crime", "Drama"],
      tags: ["nordic noir"],
    });
    const comedy = l.show(2, { genres: ["Comedy"], tags: ["nordic noir"] });
    const dr = l.show(2, { genres: ["Crime"], studios: ["DR1"] });
    const yle = l.show(2, { genres: ["Thriller"], studios: ["Yle TV1"] });
    const tv2 = l.show(2, { genres: ["Crime"], studios: ["TV 2"] });
    const tv2au = l.show(2, { genres: ["Crime"], studios: ["TV 2 Australia"] });
    const got = pool("fjord-and-fog", l);
    for (const [name, id, expected] of [
      ["noir", noir, true],
      ["comedy", comedy, false],
      ["dr", dr, true],
      ["yle", yle, true],
      ["tv2", tv2, true],
      ["tv2au", tv2au, false],
    ] as const) {
      const members = [...got].filter(
        (i) =>
          l.snapshot().items.find((e) => e.item.id === i)?.item.seriesId === id,
      );
      expect({ name, in: members.length > 0 }).toEqual({ name, in: expected });
    }
  });

  it("Continental Drift no longer takes Wild Bunch or Constantin Film", () => {
    const names = (recipe("continental-drift").theme?.themeStudios ?? []).map(
      (m) => m.folded,
    );
    expect(names).toEqual(
      ["canal+", "studiocanal", "gaumont", "pathé", "rai cinema", "toho"]
        .map((n) => n.normalize("NFKC"))
        .map(String),
    );
  });
});
