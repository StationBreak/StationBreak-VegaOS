// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
// Ported from StudioFold2FormatTest.kt. Format version 4, `writeVersion` and the upgrade behind the gate
// (docs/adr/0026-studio-fold-2.md, Versioning). Every case of the Kotlin file is at the rules layer, so none about the
// engine's pool or source matching is skipped: there is no such case to skip.
import {
  copyRules,
  minimalRules,
  readOk,
  source,
  textOf,
  withField,
} from "../../testing/rulesSupport";
import { readRulesText } from "../reader";
import { STUDIO_FOLD_2_GATE } from "../studioFold2Gate";
import type { ChannelRules } from "../types";
import {
  matchesStudiosByFold2,
  newRulesWriteVersion,
  normalised,
  orderingMode,
  requiredVersion,
  upgradedToStudioFold2,
  usesStudios,
  writeVersion,
} from "../types";
import { writeRules } from "../writer";

describe("StudioFold2Format", () => {
  const studio = source("studio", { name: "Studio A" });
  const library = readOk(textOf(minimalRules())).sources[0];

  function at(version: number): Record<string, unknown> {
    return withField(minimalRules(), "formatVersion", version);
  }

  function studioFile(version: number): Record<string, unknown> {
    return withField(at(version), "sources", [studio]);
  }

  function studioRules(version: number): ChannelRules {
    return readOk(textOf(studioFile(version)));
  }

  it("theGateHasPassedInThisRelease", () => {
    expect(STUDIO_FOLD_2_GATE.WRITES_FORMAT_4).toBe(true);
    expect(STUDIO_FOLD_2_GATE.FORMAT_VERSION).toBe(4);
  });

  it("aFormat4FileReadsAndWritesByteForByte", () => {
    const text = writeRules(studioRules(4));
    const rules = readOk(text);
    expect(rules.formatVersion).toBe(4);
    expect(matchesStudiosByFold2(rules)).toBe(true);
    expect(writeRules(rules)).toBe(text);
  });

  it("aFormat8FileNeedsAnUpdate", () => {
    expect(readRulesText(textOf(studioFile(8)))).toEqual({
      kind: "updateRequired",
      version: 8n,
    });
  });

  // Version 5 (the spread day end) keeps studio fold 2: fold 2 is "4 or more", not "exactly 4".
  it("aV4StudioFileStillUsesFold2AtV5", () => {
    expect(matchesStudiosByFold2(studioRules(4))).toBe(true);
    expect(matchesStudiosByFold2(studioRules(5))).toBe(true);
    // requiredVersion never reports 5.
    expect(requiredVersion(studioRules(5))).toBe(3);
  });

  it("normalisingAV5FileKeepsV5", () => {
    const tags = readOk(
      textOf(
        withField(at(5), "filters", {
          tags: ["Tag A"],
        }),
      ),
    );
    const plain = readOk(textOf(at(5)));
    for (const rules of [studioRules(5), tags, plain]) {
      for (const gate of [false, true]) {
        // A v5 file is left as it is.
        expect(normalised(rules, gate)).toEqual(rules);
      }
      expect(normalised(rules).formatVersion).toBe(5);
    }
  });

  it("writeVersionNeverLowersAV5File", () => {
    const plain = readOk(textOf(at(5)));
    for (const gate of [false, true]) {
      expect(writeVersion(studioRules(5), 5, gate)).toBe(5);
      expect(writeVersion(plain, 5, gate)).toBe(5);
      // Keyed on the stored file's version, not on the version the rules object was built at.
      expect(writeVersion(studioRules(5), 4, true)).toBe(4);
      expect(writeVersion(plain, null, gate)).toBe(1);
      expect(writeVersion(plain, 4, gate)).toBe(1);
    }
    expect(writeVersion(studioRules(5), null, true)).toBe(4);
    expect(writeVersion(studioRules(5), null, false)).toBe(3);
    expect(writeVersion(studioRules(5))).toBe(5);
    expect(writeVersion(plain)).toBe(5);
  });

  // ADR-0027: new rules (a new channel, a copy, a resolved starter) are written at writeVersion with a floor of 5,
  // whatever they need, whatever the format 4 gate says and whatever the rules they were copied from said.
  it("newRulesAreWrittenAt7", () => {
    const plain = readOk(textOf(at(1)));
    const tags = readOk(
      textOf(
        withField(at(3), "filters", {
          tags: ["Tag A"],
        }),
      ),
    );
    for (const rules of [
      plain,
      tags,
      studioRules(3),
      studioRules(4),
      studioRules(5),
    ]) {
      for (const previous of [null, 1, 2, 3, 4, 5]) {
        for (const gate of [false, true]) {
          const written = newRulesWriteVersion(rules, previous, gate);
          expect([requiredVersion(rules), previous, gate, written]).toEqual([
            requiredVersion(rules),
            previous,
            gate,
            7,
          ]);
          expect(written).toBe(
            Math.max(7, writeVersion(rules, previous, gate)),
          );
          // While the format 7 gate is shut the floor is 6, and 5 with both shut.
          expect(newRulesWriteVersion(rules, previous, gate, true, false)).toBe(
            Math.max(6, writeVersion(rules, previous, gate)),
          );
          expect(
            newRulesWriteVersion(rules, previous, gate, false, false),
          ).toBe(Math.max(5, writeVersion(rules, previous, gate)));
        }
      }
    }
    expect(newRulesWriteVersion(plain, null)).toBe(7);
    // An edit keeps the lowest version.
    expect(writeVersion(plain, null)).toBe(1);
  });

  // ADR-0026's one-time rewrite and its invariant touch only files that say 3.
  it("adr0026RewriteLeavesAV5StudioFileAlone", () => {
    const five = studioRules(5);
    expect(upgradedToStudioFold2(five, true)).toBe(five);
    expect(upgradedToStudioFold2(five)).toBe(five);
  });

  it("version4KnowsTheVersion3FieldsAndNothingMore", () => {
    const curated = { mode: "curated", repeatGapMinutes: 60 };
    const text = textOf(
      withField(
        withField(studioFile(4), "ordering", curated),
        "futureField",
        "x",
      ),
    );
    const rules = readOk(text);
    expect(orderingMode(rules)).toBe("curated");
    expect(rules.ordering?.repeatGapMinutes).toBe(60);
    expect(new Set(rules.extras.keys())).toEqual(new Set(["futureField"]));
  });

  it("aFormat3StudioFileStaysValidAndMatchesUnderFold1", () => {
    const rules = studioRules(3);
    expect([
      "requiredVersion stays 3 for studio features",
      requiredVersion(rules),
    ]).toEqual(["requiredVersion stays 3 for studio features", 3]);
    expect(matchesStudiosByFold2(rules)).toBe(false);
    expect(readRulesText(textOf(studioFile(3))).kind).toBe("ok");
  });

  it("everyStudioFeatureCounts", () => {
    const exclusion = readOk(textOf(withField(at(3), "exclusions", [studio])));
    const filter = readOk(
      textOf(
        withField(withField(minimalRules(), "formatVersion", 3), "filters", {
          studios: ["Studio A"],
        }),
      ),
    );
    const tags = readOk(
      textOf(
        withField(withField(minimalRules(), "formatVersion", 3), "filters", {
          tags: ["Tag A"],
        }),
      ),
    );
    expect(usesStudios(studioRules(3))).toBe(true);
    expect(usesStudios(exclusion)).toBe(true);
    expect(usesStudios(filter)).toBe(true);
    expect([
      "a version 3 feature that is not a studio",
      usesStudios(tags),
    ]).toEqual(["a version 3 feature that is not a studio", false]);
  });

  it("withTheGateOffTheWriteVersionNeverLowersAStudioFile", () => {
    expect(writeVersion(studioRules(3), 3, false)).toBe(3);
    expect(writeVersion(studioRules(4), 4, false)).toBe(4);
    expect(normalised(studioRules(4), false).formatVersion).toBe(4);
    expect(normalised(studioRules(3), false).formatVersion).toBe(3);
    expect(writeVersion(studioRules(4), null, false)).toBe(3);
    expect(writeVersion(studioRules(4), 4, false)).toBe(4);
    expect(writeVersion(studioRules(4), 2, false)).toBe(3);
  });

  it("withTheGateOnAStudioFileIsWrittenAt4", () => {
    // The app's defaults: the gate has passed.
    expect(writeVersion(studioRules(3))).toBe(4);
    expect(writeVersion(studioRules(4))).toBe(4);
    expect(normalised(studioRules(3)).formatVersion).toBe(4);
    expect(writeVersion(studioRules(3), 3, true)).toBe(4);
    expect(writeVersion(studioRules(3), null, true)).toBe(4);
    expect(normalised(studioRules(3), true).formatVersion).toBe(4);
    expect(normalised(studioRules(4), true).formatVersion).toBe(4);
  });

  it("rulesWithoutStudiosAreWrittenAtTheirRequiredVersionEitherWay", () => {
    const tags = readOk(
      textOf(
        withField(withField(minimalRules(), "formatVersion", 4), "filters", {
          tags: ["Tag A"],
        }),
      ),
    );
    const plain = readOk(textOf(withField(minimalRules(), "formatVersion", 4)));
    for (const gate of [false, true]) {
      expect(writeVersion(tags, 4, gate)).toBe(3);
      expect(writeVersion(plain, 4, gate)).toBe(1);
      expect(normalised(plain, gate).formatVersion).toBe(1);
    }
    expect(plain.sources[0]).toEqual(library);
  });

  it("theUpgradeIsHeldBehindTheGate", () => {
    const three = studioRules(3);
    expect(upgradedToStudioFold2(three, false)).toBe(three);
    const upgraded = upgradedToStudioFold2(three, true);
    expect([
      "the app's default: the gate has passed",
      upgradedToStudioFold2(three),
    ]).toEqual(["the app's default: the gate has passed", upgraded]);
    expect([
      "only the version changes",
      copyRules(three, { formatVersion: 4 }),
    ]).toEqual(["only the version changes", upgraded]);
    expect(["idempotent", upgradedToStudioFold2(upgraded, true)]).toEqual([
      "idempotent",
      upgraded,
    ]);
  });

  it("theUpgradeLeavesOtherFilesAlone", () => {
    const noStudios = readOk(
      textOf(withField(minimalRules(), "formatVersion", 3)),
    );
    const one = readOk(textOf(minimalRules()));
    const two = readOk(textOf(withField(minimalRules(), "formatVersion", 2)));
    const four = studioRules(4);
    for (const rules of [noStudios, one, two, four]) {
      expect(upgradedToStudioFold2(rules, true)).toBe(rules);
    }
  });
});
