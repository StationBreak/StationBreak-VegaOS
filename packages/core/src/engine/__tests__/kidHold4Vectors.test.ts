// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
// Ported from KidHold4Test.kt. `kid-hold-4` and `grown-up-hold-3` (ADR-0026): the kid studio list is matched by
// studio fold 2 key, against `docs/rules-format/vectors/kid-hold-4.json`. Invented names only.
//
// The `kidHold4` and `grownUpHold3Drops` answers are asserted against the CURRENT isMadeForKids and dropsFromGrownUp
// (`kid-hold-6`, `grown-up-hold-5`), on purpose: those versions keep studio fold 2 unchanged, and no row here has an
// episode whose own rating differs from its series', so the series-rating rule of `kid-hold-5` cannot change an
// answer. `kid-hold-6` (ADR-0028) narrows the grown-up drop to the kids tier, so `grownUpHold3Drops` holds only for a row
// whose rating is a kid one (ALL or 7); a made-for-kids row rated PG or TV-PG is family now and is kept.

import { foldStudioNames } from "../../model/nameFold";
import { studioKey2 } from "../../model/studioFold2";
import {
  ruleItemFoldedStudios,
  ruleSeriesFoldedStudios,
  type RuleItem,
  type RuleSeries,
} from "../../model/types";
import { episode, idOf, movie, series } from "../../testing/snapshots";
import { loadVectorFile } from "../../testing/vectors";
import { isKidRated } from "../episodeRating";
import { dropsFromGrownUp } from "../grownUpHold";
import {
  KID_STUDIOS,
  isAnimatedFamily,
  isMadeForKids,
  isSeriesMadeForKids,
} from "../kidHold";

const showId = idOf(0x500);

interface KidHold4Series {
  readonly officialRating: string | null;
  readonly studios: readonly string[];
}

interface KidHold4Case {
  readonly name: string;
  readonly kind: string;
  readonly officialRating: string | null;
  readonly studios: readonly string[];
  readonly series: KidHold4Series | null;
  readonly kidHold3: boolean;
  readonly kidHold4: boolean;
  readonly grownUpHold3Drops: boolean;
}

interface KidHold4VectorFile {
  readonly kidStudios: readonly string[];
  readonly cases: readonly KidHold4Case[];
}

const file = loadVectorFile<KidHold4VectorFile>("kid-hold-4.json");
const cases = file.cases;

// The kid studios by studio fold 1 key, which is how `kid-hold-3` matched them: `cleanStudioName` then `foldNameAscii`,
// one key per name.
const KID_STUDIOS_FOLD_1 = new Set(foldStudioNames(KID_STUDIOS));

// What kid-hold-3 answered for a case: the cases have no genres and no children's rating, so only the studio list
// decided it, matched by studio fold 1.
function kidHold3(entry: RuleItem, show: RuleSeries | null): boolean {
  const folded =
    show === null
      ? ruleItemFoldedStudios(entry)
      : [...ruleItemFoldedStudios(entry), ...ruleSeriesFoldedStudios(show)];
  return folded.some((key) => KID_STUDIOS_FOLD_1.has(key));
}

// The case as the engine reads it: a film (id 1), or an episode (id 2) of the case's series (id 0x500); a case whose
// series is null is read with no series at all.
function entryOf(kase: KidHold4Case): {
  entry: RuleItem;
  show: RuleSeries | null;
} {
  const show =
    kase.series === null
      ? null
      : series(showId, {
          rating: kase.series.officialRating,
          studios: kase.series.studios,
        });
  const rating = kase.officialRating;
  const studios = kase.studios;
  const entry =
    kase.kind === "movie"
      ? movie(idOf(1), { rating, studios })
      : episode(idOf(2), showId, { rating, studios });
  return { entry, show };
}

describe("KidHold4", () => {
  it("theFileCoversEveryKidStudioWithEnoughCases", () => {
    expect(cases.length).toBeGreaterThanOrEqual(MIN_CASES);
    for (const studio of file.kidStudios) {
      expect(KID_STUDIOS).toContain(studio);
    }
  });

  it.each(cases)("$name", (kase) => {
    const { entry, show } = entryOf(kase);
    // kid-hold-5 judges an episode of a rated series on the series' rating alone, so the answers below stay true
    // under it only while an episode's own rating equals its series' rating.
    if (show !== null && kase.kind === "episode") {
      expect(entry.officialRating).toBe(show.officialRating);
    }
    expect(entry.genres.length === 0 && !isAnimatedFamily(entry, show)).toBe(
      true,
    );
    expect(kidHold3(entry, show)).toBe(kase.kidHold3);
    expect(isMadeForKids(entry, show)).toBe(kase.kidHold4);
    const drops = kase.grownUpHold3Drops && isKidRated(entry, show);
    expect(dropsFromGrownUp(entry, show)).toBe(drops);
  });

  // A series that holds the look-alike counts for the curation's tone too.
  it("aSeriesWithALookAlikeKidStudioIsMadeForKids", () => {
    expect(
      isSeriesMadeForKids(
        series(showId, { studios: ["Cartoon\u3164Network"] }),
      ),
    ).toBe(true);
    expect(
      isSeriesMadeForKids(series(showId, { studios: ["Nick\u00a0Jr."] })),
    ).toBe(true);
    expect(isSeriesMadeForKids(series(showId, { studios: ["\u3164"] }))).toBe(
      false,
    );
  });

  it("everyKidStudioHasANonEmptyKeyThatIsAFixedPointOfFoldTwo", () => {
    for (const studio of KID_STUDIOS) {
      const key = studioKey2(studio);
      expect([studio, key.length > 0]).toEqual([studio, true]);
      expect([studio, studioKey2(key)]).toEqual([studio, key]);
    }
  });

  // Two entries that differ only by a space now share one key: harmless, they name the same studio.
  it("entriesThatDifferOnlyByASpaceShareOneKey", () => {
    expect(studioKey2("BabyTV")).toBe(studioKey2("Baby TV"));
    const byKey = new Map<string, string[]>();
    for (const studio of KID_STUDIOS) {
      const key = studioKey2(studio);
      const group = byKey.get(key);
      if (group === undefined) byKey.set(key, [studio]);
      else group.push(studio);
    }
    const shared = [...byKey.values()]
      .filter((group) => group.length > 1)
      .map((group) => new Set(group));
    expect(shared).toContainEqual(new Set(["BabyTV", "Baby TV"]));
  });

  // Every fold-1 match is still a match: fold 2 never splits what fold 1 joins.
  it("everyKidStudioSpellingFoldOneMatchedStillMatches", () => {
    for (const studio of KID_STUDIOS) {
      for (const spelling of [
        studio,
        studio.toUpperCase(),
        `\u00A0${studio}\u3000`,
        `\u200B${studio}`,
      ]) {
        expect([
          spelling,
          isMadeForKids(movie(idOf(1), { studios: [spelling] }), null),
        ]).toEqual([spelling, true]);
      }
    }
  });
});

const MIN_CASES = 50;
