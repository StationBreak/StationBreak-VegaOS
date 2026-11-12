// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { ExampleFiles } from "../../testing/exampleFiles";
import {
  copyRules,
  minimalRules,
  readOk,
  source,
  textWithRaw,
  withField,
} from "../../testing/rulesSupport";
import { Src } from "../../testing/snapshots";
import { readRulesText } from "../reader";
import {
  effectiveCaps,
  effectivePairUpToMinutes,
  effectiveExclusions,
  effectiveRepeatGapMinutes,
  orderingMode,
  requiredVersion,
} from "../types";
import { RulesTypeError } from "../vocabulary";
import { writeRules } from "../writer";

// Ported from V3ReaderTest.kt. Format version 3 is read only in a file that says 3 (docs/rules-format.md, "Format
// version").

type Tree = Record<string, unknown>;

function example(name: string): string {
  return ExampleFiles.validV3.get(name) as string;
}

function v(version: number, change: (tree: Tree) => Tree): string {
  return textWithRaw(
    change(withField(minimalRules(), "formatVersion", version)),
  );
}

const studioSources = [source("studio", { name: "Studio A" })];

describe("V3Reader", () => {
  it("aStudioSourceReadsAndWritesByteForByte", () => {
    const text = example("studio.json");
    const rules = readOk(text);
    expect(rules.formatVersion).toBe(3);
    expect(rules.sources).toEqual([Src.studio("Studio A")]);
    expect(effectiveExclusions(rules)).toEqual([Src.studio("Studio B")]);
    expect(writeRules(rules)).toBe(text);
  });

  it("everyNewFilterPartRoundTrips", () => {
    for (const name of [
      "filters-tags-studios.json",
      "not-genres.json",
      "runtime-per-kind.json",
    ]) {
      const text = example(name);
      expect([name, writeRules(readOk(text))]).toEqual([name, text]);
    }
    const tags = readOk(example("filters-tags-studios.json")).filters;
    expect(tags?.tags).toEqual(["Tag A", "Tag B"]);
    expect(tags?.studios).toEqual(["Studio A", "Studio C"]);
    expect(readOk(example("not-genres.json")).filters?.notGenres).toEqual([
      "Horror",
      "Thriller",
    ]);
    const runtime = readOk(example("runtime-per-kind.json")).filters;
    expect(runtime).not.toBeNull();
    expect(runtime?.minRuntimeMinutes).toBeNull();
    expect(runtime?.maxRuntimeMinutes).toBe(180);
    expect(runtime?.episodeMinRuntimeMinutes).toBeNull();
    expect(runtime?.episodeMaxRuntimeMinutes).toBe(30);
    expect(runtime?.movieMinRuntimeMinutes).toBe(80);
    expect(runtime?.movieMaxRuntimeMinutes).toBe(150);
  });

  it("aRuntimeWithOnlyAKindWindowAndAnUnknownFieldReadsOk", () => {
    const text = example("runtime-kind-window-with-unknown-field.json");
    const rules = readOk(text);
    expect(rules.filters?.episodeMaxRuntimeMinutes).toBe(30);
    expect(new Set(rules.filters?.runtimeExtras.keys())).toEqual(
      new Set(["future"]),
    );
    expect(writeRules(rules)).toBe(text);
  });

  it("aRuntimeWithAnUnknownFieldAndNoWindowIsInvalid", () => {
    const filters = { runtime: { future: 1 } };
    expect(
      readRulesText(v(3, (it) => withField(it, "filters", filters))).kind,
    ).toBe("invalid");
  });

  it("aPerKindRuntimeAloneIsAWholeRuntimePart", () => {
    const filters = { runtime: { episode: { minMinutes: 5 } } };
    const text = v(3, (it) => withField(it, "filters", filters));
    const rules = readOk(text);
    expect(rules.filters?.episodeMinRuntimeMinutes).toBe(5);
    expect(requiredVersion(rules)).toBe(3);
    expect(writeRules(readOk(writeRules(rules)))).toBe(writeRules(rules));
  });

  it("curatedWithAndWithoutTunablesRoundTrips", () => {
    const plain = example("curated.json");
    const rules = readOk(plain);
    expect(orderingMode(rules)).toBe("curated");
    expect(rules.ordering?.repeatGapMinutes).toBeNull();
    expect(
      rules.ordering === null
        ? null
        : effectiveRepeatGapMinutes(rules.ordering),
    ).toBe(180);
    expect(
      rules.ordering === null ? null : effectivePairUpToMinutes(rules.ordering),
    ).toBe(35);
    expect(writeRules(rules)).toBe(plain);

    const tunedText = example("curated-tuned.json");
    const tuned = readOk(tunedText);
    expect(tuned.ordering?.repeatGapMinutes).toBe(120);
    expect(tuned.ordering?.pairUpToMinutes).toBe(25);
    expect(
      tuned.ordering === null
        ? null
        : effectiveRepeatGapMinutes(tuned.ordering),
    ).toBe(120);
    expect(
      tuned.ordering === null ? null : effectivePairUpToMinutes(tuned.ordering),
    ).toBe(25);
    expect(effectiveCaps(tuned)).toBeNull();
    expect(writeRules(tuned)).toBe(tunedText);
  });

  it("aV2FileWithAStudioSourceIsUnsupported", () => {
    for (const version of [1, 2]) {
      const text = v(version, (it) => withField(it, "sources", studioSources));
      expect([`version ${version}`, readRulesText(text).kind]).toEqual([
        `version ${version}`,
        "unsupported",
      ]);
    }
  });

  it("aV2FileWithCuratedIsUnsupported", () => {
    const text = v(2, (it) => withField(it, "ordering", { mode: "curated" }));
    expect(readRulesText(text).kind).toBe("unsupported");
  });

  it("aV2FileWithTagsInFiltersKeepsThemAsExtras", () => {
    const filters = {
      genres: ["Comedy"],
      tags: ["Tag A"],
      studios: ["Studio A"],
      notGenres: ["Horror"],
    };
    const text = v(2, (it) => withField(it, "filters", filters));
    const rules = readOk(text);
    const read = rules.filters;
    expect(read).not.toBeNull();
    expect(read?.tags).toBeNull();
    expect(read?.studios).toBeNull();
    expect(read?.notGenres).toBeNull();
    expect(new Set(read?.extras.keys())).toEqual(
      new Set(["tags", "studios", "notGenres"]),
    );
    expect(requiredVersion(rules)).toBe(2);
    expect(writeRules(readOk(writeRules(rules)))).toBe(writeRules(rules));
    expect(writeRules(rules)).toContain('"tags"');
  });

  it("aV2FileKeepsAPerKindRuntimeAndTheTunablesAsExtras", () => {
    const runtime = { maxMinutes: 40, episode: { maxMinutes: 20 } };
    const ordering = { mode: "shuffle", repeatGapMinutes: 60 };
    const text = v(2, (it) =>
      withField(withField(it, "filters", { runtime }), "ordering", ordering),
    );
    const rules = readOk(text);
    expect(rules.filters?.episodeMaxRuntimeMinutes).toBeNull();
    expect(new Set(rules.filters?.runtimeExtras.keys())).toEqual(
      new Set(["episode"]),
    );
    expect(rules.ordering?.repeatGapMinutes).toBeNull();
    expect(new Set(rules.ordering?.extras.keys())).toEqual(
      new Set(["repeatGapMinutes"]),
    );
    expect(requiredVersion(rules)).toBe(2);
  });

  it("aV2RuntimeWithOnlyAPerKindWindowIsInvalid", () => {
    const runtime = { episode: { maxMinutes: 20 } };
    const text = v(2, (it) => withField(it, "filters", { runtime }));
    expect(readRulesText(text).kind).toBe("invalid");
  });

  it("aV3FileMustSayThree", () => {
    const rules = readOk(example("studio.json"));
    expect(requiredVersion(rules)).toBe(3);
    expect(() => copyRules(rules, { formatVersion: 2 })).toThrow(
      RulesTypeError,
    );
    expect(() => copyRules(rules, { formatVersion: 1 })).toThrow(
      RulesTypeError,
    );
    const tagged = readOk(example("filters-tags-studios.json"));
    expect(() => copyRules(tagged, { formatVersion: 2 })).toThrow(
      RulesTypeError,
    );
    const curated = readOk(example("curated.json"));
    expect(() => copyRules(curated, { formatVersion: 2 })).toThrow(
      RulesTypeError,
    );
    const tuned = readOk(example("curated-tuned.json"));
    expect(() => copyRules(tuned, { formatVersion: 2 })).toThrow(
      RulesTypeError,
    );
  });

  it("curatedWithCapsIsInvalid", () => {
    const ordering = { mode: "curated", caps: { series: 2 } };
    expect(
      readRulesText(v(3, (it) => withField(it, "ordering", ordering))).kind,
    ).toBe("invalid");
  });

  it("theTunablesAreCheckedWhateverTheMode", () => {
    const ok = { mode: "shuffle", repeatGapMinutes: 0, pairUpToMinutes: 1440 };
    expect(
      readRulesText(v(3, (it) => withField(it, "ordering", ok))).kind,
    ).toBe("ok");
    const cases: [string, number][] = [
      ["repeatGapMinutes", 1441],
      ["repeatGapMinutes", -1],
      ["pairUpToMinutes", 0],
    ];
    for (const [field, value] of cases) {
      const bad = { mode: "curated", [field]: value };
      expect([
        `${field} ${value}`,
        readRulesText(v(3, (it) => withField(it, "ordering", bad))).kind,
      ]).toEqual([`${field} ${value}`, "invalid"]);
    }
  });

  it("aUnknownFieldInAVersion3FileIsStillKept", () => {
    const filters = { tags: ["Tag A"], future: true };
    const text = v(3, (it) => withField(it, "filters", filters));
    const rules = readOk(text);
    expect(new Set(rules.filters?.extras.keys())).toEqual(new Set(["future"]));
    expect(writeRules(rules)).toContain('"future"');
  });

  it("aFillerSourceCannotBeAStudio", () => {
    const filler = {
      mode: "padToGrid",
      source: source("studio", { name: "Studio A" }),
    };
    expect(
      readRulesText(v(3, (it) => withField(it, "filler", filler))).kind,
    ).toBe("invalid");
  });
});
