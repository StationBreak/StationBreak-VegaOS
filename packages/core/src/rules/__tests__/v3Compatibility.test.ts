// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { ExampleFiles } from "../../testing/exampleFiles";
import {
  copyRules,
  minimalRules,
  readOk,
  rulesOf,
  textWithRaw,
  withField,
} from "../../testing/rulesSupport";
import { Src, filtersOf, orderingOf } from "../../testing/snapshots";
import { readRulesText } from "../reader";
import {
  normalised,
  requiredVersion,
  usesStudios,
  withVersion,
} from "../types";
import { writeRules } from "../writer";

// Ported from V3CompatibilityTest.kt. A version 3 reader reads version 1 and 2 files as before (docs/rules-format.md,
// "Format version").

describe("V3Compatibility", () => {
  it("everyV1AndV2ExampleReadsAndWritesUnchanged", () => {
    for (const [name, text] of ExampleFiles.valid) {
      const rules = rulesOf(readRulesText(text));
      expect([name, rules?.formatVersion]).toEqual([name, 1]);
      expect([name, writeRules(rules as NonNullable<typeof rules>)]).toEqual([
        name,
        text,
      ]);
    }
    for (const [name, text] of ExampleFiles.validV2) {
      const rules = readOk(text);
      expect([name, rules.formatVersion]).toEqual([name, 2]);
      expect([name, writeRules(rules)]).toEqual([name, text]);
      expect([name, requiredVersion(rules)]).toEqual([name, 2]);
      expect([name, normalised(rules).formatVersion]).toEqual([name, 2]);
    }
  });

  it("everyV3ExampleNeedsVersionThree", () => {
    for (const [name, text] of ExampleFiles.validV3) {
      const rules = readOk(text);
      expect([name, rules.formatVersion]).toEqual([name, 3]);
      expect([name, requiredVersion(rules)]).toEqual([name, 3]);
      expect([name, normalised(rules, false).formatVersion]).toEqual([name, 3]);
      // Past the gate (ADR-0026) a file with a studio feature is written at 4, any other at 3.
      expect([name, normalised(rules).formatVersion]).toEqual([
        name,
        usesStudios(rules) ? 4 : 3,
      ]);
      expect([name, writeRules(rules)]).toEqual([name, text]);
    }
  });

  it("normalisedPicksThreeOnlyForAV3Feature", () => {
    const STUDIO_FEATURES = [0, 1, 3];
    const plain = readOk(
      textWithRaw(withField(minimalRules(), "formatVersion", 3)),
    );
    expect(requiredVersion(plain)).toBe(1);
    expect(normalised(plain).formatVersion).toBe(1);

    const v2 = copyRules(plain, { ordering: orderingOf("inOrder") });
    expect(requiredVersion(v2)).toBe(2);
    expect(normalised(v2).formatVersion).toBe(2);

    const features = [
      copyRules(plain, { sources: [Src.studio("Studio A")] }),
      copyRules(plain, { exclusions: [Src.studio("Studio A")] }),
      copyRules(plain, { filters: filtersOf({ tags: ["Tag A"] }) }),
      copyRules(plain, { filters: filtersOf({ studios: ["Studio A"] }) }),
      copyRules(plain, { filters: filtersOf({ notGenres: ["Horror"] }) }),
      copyRules(plain, {
        filters: filtersOf({ episodeMaxRuntimeMinutes: 30 }),
      }),
      copyRules(plain, { filters: filtersOf({ movieMinRuntimeMinutes: 80 }) }),
      copyRules(plain, { ordering: orderingOf("curated") }),
      copyRules(plain, {
        ordering: orderingOf("shuffle", null, { repeatGapMinutes: 60 }),
      }),
      copyRules(plain, {
        ordering: orderingOf("shuffle", null, { pairUpToMinutes: 20 }),
      }),
    ];
    features.forEach((rules, i) => {
      expect([`feature ${i}`, requiredVersion(rules)]).toEqual([
        `feature ${i}`,
        3,
      ]);
      expect([`feature ${i}`, normalised(rules, false).formatVersion]).toEqual([
        `feature ${i}`,
        3,
      ]);
      // Past the gate (ADR-0026) the studio features (the first, second and fourth) are written at 4.
      expect([`feature ${i}`, normalised(rules).formatVersion]).toEqual([
        `feature ${i}`,
        STUDIO_FEATURES.includes(i) ? 4 : 3,
      ]);
    });
  });

  it("moveToVersionThreeTurnsKnownExtrasIntoNothingSoTheyCanBeSetAsRealFields", () => {
    const filters = { tags: ["Tag A"] };
    const v2 = readOk(
      textWithRaw(
        withField(
          withField(minimalRules(), "formatVersion", 2),
          "filters",
          filters,
        ),
      ),
    );
    expect(new Set(v2.filters?.extras.keys())).toEqual(new Set(["tags"]));
    const moved = withVersion(v2, 3);
    expect(moved.formatVersion).toBe(3);
    expect(new Set(moved.filters?.extras.keys())).toEqual(new Set());
    const withTags = copyRules(moved, {
      filters:
        moved.filters === null ? null : { ...moved.filters, tags: ["Tag A"] },
    });
    expect(requiredVersion(withTags)).toBe(3);
    expect(writeRules(readOk(writeRules(withTags)))).toBe(writeRules(withTags));
  });
});
