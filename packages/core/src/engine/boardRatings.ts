// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// Ported from BoardRatings.kt. The ratings of the boards that the Android TV XML does not carry (`kid-hold-13`, #987):
// StationBreak's own table on top of `androidTvRatingSystems.ts`, by system code, then spelling, to a ladder level. Each
// tier is the board's own published definition, not a copy of any other table: the BBFC age ratings, the FSK ages of
// JuSchG section 14, Eirin's categories and the Australian Classification ratings. Fail up where two tiers meet: 12A,
// FSK 12 and PG12 are 13, not 10; AU M is 16, not 14; BBFC 15 is 16. An adult-only label (BBFC R18, AU X18+, R18+ and R,
// JP R18+) is level 7, Explicit. A label a board does not define is not here, so it is unknown. `countryRatingTables.ts`
// reads this over the XML, so these win. Pure.

/** The key of the FSK-only table: the prefix `FSK` reads only FSK's five official values, so `FSK-7` is unknown. */
export const FSK = "FSK";

// FSK's five official ages and their levels (FSK 6 is 7, FSK 12 is 13, FSK 16 is 16, FSK 18 is 18 and up).
const FSK_AGES: ReadonlyMap<string, number> = new Map([
  ["0", 0],
  ["6", 1],
  ["12", 3],
  ["16", 5],
  ["18", 6],
]);

// The FSK spellings with a system word in them: `FSK 12`, `FSK-12`, `ab 12` (cleaned, so upper case).
const FSK_WORDED: ReadonlyMap<string, number> = (() => {
  const map = new Map<string, number>();
  for (const [age, level] of FSK_AGES) {
    for (const word of ["FSK ", "FSK-", "AB "]) map.set(word + age, level);
  }
  map.set("KEINE JUGENDFREIGABE", 6);
  return map;
})();

/** System code to spelling to level, over the XML's table of that country. */
export const BOARD_RATINGS_BY_SYSTEM: ReadonlyMap<
  string,
  ReadonlyMap<string, number>
> = new Map<string, ReadonlyMap<string, number>>([
  [
    "GB",
    new Map([
      ["U", 0],
      ["PG", 2],
      ["12A", 3],
      ["12", 3],
      ["15", 5],
      ["18", 6],
      ["R18", 7],
    ]),
  ],
  [FSK, FSK_AGES],
  ["DE", new Map([...FSK_WORDED, ["0", 0]])],
  [
    "JP",
    new Map([
      ["G", 0],
      ["PG12", 3],
      ["PG 12", 3],
      ["R15+", 5],
      ["R 15+", 5],
      ["R15", 5],
      ["R-15", 5],
      ["R18+", 7],
      ["R 18+", 7],
    ]),
  ],
  [
    "AU",
    new Map([
      ["MA15+", 5],
      ["MA 15+", 5],
      ["MA15", 5],
      ["R18+", 7],
      ["R 18+", 7],
      ["X18+", 7],
      ["X 18+", 7],
      ["X18", 7],
    ]),
  ],
]);

/**
 * The code or name before a `-`, `:` or `/` to the system it reads: `UK` is GB, the countries of the XML by name, and
 * `FSK` for FSK's own table. A two-letter code is its own system (`countryPrefix`).
 */
export const BOARD_PREFIXES: ReadonlyMap<string, string> = new Map([
  ["UK", "GB"],
  ["UNITED KINGDOM", "GB"],
  ["GREAT BRITAIN", "GB"],
  ["UNITED STATES", "US"],
  ["GERMANY", "DE"],
  ["DEUTSCHLAND", "DE"],
  ["FSK", FSK],
  ["ARGENTINA", "AR"],
  ["ARMENIA", "AM"],
  ["AUSTRALIA", "AU"],
  ["BRAZIL", "BR"],
  ["BULGARIA", "BG"],
  ["CANADA", "CA"],
  ["CHINA", "CN"],
  ["DENMARK", "DK"],
  ["FINLAND", "FI"],
  ["FRANCE", "FR"],
  ["GREECE", "GR"],
  ["HUNGARY", "HU"],
  ["ICELAND", "IS"],
  ["INDONESIA", "ID"],
  ["IRELAND", "IE"],
  ["ISRAEL", "IL"],
  ["JAPAN", "JP"],
  ["KOREA", "KR"],
  ["SOUTH KOREA", "KR"],
  ["MALAYSIA", "MY"],
  ["NETHERLANDS", "NL"],
  ["NEW ZEALAND", "NZ"],
  ["POLAND", "PL"],
  ["PORTUGAL", "PT"],
  ["ROMANIA", "RO"],
  ["RUSSIA", "RU"],
  ["SERBIA", "RS"],
  ["SINGAPORE", "SG"],
  ["SLOVENIA", "SI"],
  ["SPAIN", "ES"],
  ["SWITZERLAND", "CH"],
  ["TAIWAN", "TW"],
  ["THAILAND", "TH"],
  ["TURKEY", "TR"],
  ["UKRAINE", "UA"],
]);
