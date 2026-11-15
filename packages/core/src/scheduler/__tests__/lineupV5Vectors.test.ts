import { loadVectorFile } from "../../testing/vectors";
import { failuresOf, tilingFailures, type J } from "../../testing/dayCases";

// Ported from LineupV5VectorsTest.kt: docs/rules-format/vectors/lineup-v5.json against `buildDay` and `whatsOn`: whole
// days of rules format version 5, the spread end of the day, worked out by hand from docs/rules-format.md. A case is
// never changed to suit the code; a disagreement is reported with the case's name.

const all = loadVectorFile<{ cases: J[] }>("lineup-v5.json").cases;
const names = all.map((c) => String(c.name));

const PLANNED = [
  "spread curated",
  "spread curated same-series short",
  "spread curated collection",
  "spread curated wrapped group",
  "spread all movies",
  "spread one film",
  "spread aired short",
  "spread ordered grouped",
  "spread grid curated",
  "spread grid ordered",
  "spread one-hour epoch",
  "spread shuffle",
  "spread S2 point skipped",
  "spread S2 nearest tie",
  "spread fewer cards than breaks",
  "spread short remainder",
  "spread first fit beats best fit",
  "spread grouped several prefixes",
  "spread unit dropped",
  "spread plan tie",
  "spread repeat gap unshifted",
  "spread grid all items fill more",
];

const settingsOf = (c: J): J => c.settings as J;

describe("whole days: lineup-v5.json", () => {
  test("theCaseNamesAreUniqueAndEveryCaseIsADay", () => {
    expect(new Set(names).size).toBe(all.length);
    expect(all.filter((c) => c.inputError !== undefined)).toEqual([]);
    expect(all.filter((c) => "dayEnd" in settingsOf(c))).toEqual([]);
  });

  test("theFileCoversWhatThePlanAsks", () => {
    expect(PLANNED.filter((n) => !names.includes(n))).toEqual([]);
    const grid = (aligned: boolean): number =>
      all.filter(
        (c) => (settingsOf(c).timing as J | undefined)?.alignToGrid === aligned,
      ).length;
    expect(grid(true)).toBeGreaterThan(0);
    expect(grid(false)).toBeGreaterThan(0);
    const breaks = all
      .flatMap((c) => c.blocks as J[])
      .filter((b) => b.break === true).length;
    expect(breaks).toBeGreaterThan(0);
  });

  test("everyCaseAgreesWithTheReference", () => {
    expect(all.flatMap((c) => failuresOf(c, true))).toEqual([]);
  });

  test("everyV5DayTilesItsEpoch", () => {
    expect(tilingFailures(all, true)).toEqual([]);
  });
});
