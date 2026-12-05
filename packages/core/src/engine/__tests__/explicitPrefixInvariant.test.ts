// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { BOARD_PREFIXES, FSK } from "../boardRatings";
import { tidy } from "../noiseTidy";
import { EXPLICIT, isExplicit } from "../ratingMap";

// Ported from ExplicitPrefixInvariantTest.kt: the shared country-prefix rule of `kid-hold-10` (#987 review) never makes an
// Explicit rating stop being Explicit: over spacing, case, separator and prefix variants of every `EXPLICIT` entry,
// `isExplicit` is true wherever the rule before it was. The earlier rule is copied here as the reference, without its level-7
// term (every level-7 spelling it reached is in `EXPLICIT` itself).

const isUpper = (c: string): boolean => c >= "A" && c <= "Z";

// The kid-hold-9 `withoutCountry`: two letters A to Z, then `-` or `:` at position 2, and something after it.
function referenceWithoutCountry(key: string): string {
  const coded = key.length > 3 && isUpper(key[0]) && isUpper(key[1]);
  return coded && (key[2] === "-" || key[2] === ":")
    ? key.slice(3).replace(/^ +| +$/g, "")
    : key;
}

function referencePart(key: string): boolean {
  const bare = referenceWithoutCountry(key);
  return (
    EXPLICIT.has(key) ||
    EXPLICIT.has(bare) ||
    EXPLICIT.has(bare.replace(/ /g, ""))
  );
}

// The kid-hold-9 clean of `isExplicit`: ASCII upper case, the any-space tidy, a leading `RATED ` dropped.
function referenceClean(raw: string): string {
  const upper = raw.replace(/[a-z]/g, (c) => c.toUpperCase());
  const tidied = tidy(upper, true);
  return tidied.startsWith("RATED ")
    ? tidied.slice("RATED ".length).replace(/^ +| +$/g, "")
    : tidied;
}

function referenceIsExplicit(raw: string): boolean {
  const key = referenceClean(raw);
  return (
    referencePart(key) ||
    (key.includes("/") &&
      key
        .split("/")
        .some((part) => referencePart(part.replace(/^ +| +$/g, ""))))
  );
}

function variantsOf(entry: string): Set<string> {
  const spaced = new Set([entry, entry.toLowerCase()]);
  for (let i = 1; i < entry.length; i++) {
    spaced.add(`${entry.slice(0, i)} ${entry.slice(i)}`);
  }
  const separators = [
    "-",
    " - ",
    " -",
    "- ",
    "  -  ",
    "\t-\t",
    " - ",
    ":",
    " : ",
    "/",
    " / ",
  ];
  const withSeparators = new Set(spaced);
  for (const form of spaced) {
    if (form.includes("-")) {
      for (const sep of separators)
        withSeparators.add(form.split("-").join(sep));
    }
  }
  const prefixes = ["", "GB-", "gb:", "AU/", "DE - ", "NZ : ", "R/", "Rated "];
  const ends: ReadonlyArray<readonly [string, string]> = [
    ["", ""],
    [" ", " "],
    ["\t", ""],
    [" ", " "],
  ];
  const out = new Set<string>();
  for (const form of withSeparators) {
    for (const prefix of prefixes) {
      for (const [start, end] of ends) out.add(start + prefix + form + end);
    }
  }
  return out;
}

describe("ExplicitPrefixInvariant", () => {
  // #1128: a country code and a space in front of an Explicit rating reads as the hyphen spelling does.
  it("anExplicitRatingWithACountryCodeAndASpaceIsExplicit", () => {
    for (const entry of EXPLICIT) {
      for (const prefix of ["GB ", "au ", "NZ  "]) {
        expect({
          rating: prefix + entry,
          explicit: isExplicit(prefix + entry),
        }).toEqual({
          rating: prefix + entry,
          explicit: true,
        });
      }
    }
  });

  // #987: the explicit check reads the prefix rule of the map: UK, a country name, FSK, and `US:` too.
  it("anExplicitRatingWithACountryNamePrefixIsExplicit", () => {
    const names = [...BOARD_PREFIXES]
      .filter(([, code]) => code !== FSK)
      .map(([name]) => name);
    for (const entry of ["R18", "R18+", "X18+", "R-18", "NC-17", "X"]) {
      for (const name of names) {
        for (const separator of ["-", ":", "/", " : ", "- "]) {
          const lower = name.toLowerCase();
          const title = lower.charAt(0).toUpperCase() + lower.slice(1);
          for (const spelling of [name, lower, title]) {
            const rating = spelling + separator + entry;
            expect({ rating, explicit: isExplicit(rating) }).toEqual({
              rating,
              explicit: true,
            });
          }
        }
      }
    }
    for (const rating of [
      "United Kingdom:R18",
      "Australia:X18+",
      "Japan:R18+",
      "Australia:R18+",
      "Germany:R18",
    ]) {
      expect(isExplicit(rating)).toBe(true);
    }
    for (const rating of [
      "United Kingdom:18",
      "Australia:MA15+",
      "Japan:R15+",
      "Germany:FSK 18",
      "FSK-18",
    ]) {
      expect(isExplicit(rating)).toBe(false);
    }
  });

  it("anExplicitRatingStaysExplicitUnderTheSharedPrefixRule", () => {
    let reference = 0;
    for (const entry of EXPLICIT) {
      for (const variant of variantsOf(entry)) {
        if (!referenceIsExplicit(variant)) continue;
        reference++;
        if (!isExplicit(variant))
          throw new Error(`[${variant}] was Explicit and is not`);
      }
    }
    expect(reference).toBeGreaterThan(2_000);
  });
});
