// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  PROVIDER_ID_KEYS,
  PROVIDER_ID_KEYS_ENGINE,
  pickEngineProviderIds,
  type ProviderIdKey,
} from "../providerIdKeys";

// #218: the keys come from one tuple, and one function filters what a snapshot producer may carry.

describe("providerIdKeys", () => {
  it("theEngineKeysAreTheTupleAndNothingElse", () => {
    expect([...PROVIDER_ID_KEYS]).toEqual(["imdb", "tmdb", "tvdb"]);
    expect(PROVIDER_ID_KEYS_ENGINE).toEqual(new Set(PROVIDER_ID_KEYS));
    expect(Object.isFrozen(PROVIDER_ID_KEYS)).toBe(true);
  });

  it("aKeyOutsideTheTupleDoesNotTypeCheck", () => {
    // A type check, never run: `@ts-expect-error` fails to compile when the key is accepted.
    const never = (): void => {
      const ok: ProviderIdKey = "imdb";
      // @ts-expect-error zap2it is not a key the engine reads
      const bad: ProviderIdKey = "zap2it";
      expect([ok, bad]).toBeDefined();
    };
    expect(typeof never).toBe("function");
  });

  it("pickEngineProviderIdsKeepsOnlyTheEngineKeys", () => {
    const picked = pickEngineProviderIds(
      new Map([
        ["tvdb", "111"],
        ["imdb", "tt222"],
        ["tmdb", "333"],
        ["zap2it", "444"],
        ["tvrage", "555"],
      ]),
    );
    expect(picked).toEqual(
      new Map([
        ["tvdb", "111"],
        ["imdb", "tt222"],
        ["tmdb", "333"],
      ]),
    );
    expect(pickEngineProviderIds(new Map()).size).toBe(0);
  });

  it("pickEngineProviderIdsLowerCasesTheKeysAtTheBoundaryAndTakesTheFirstOfADuplicate", () => {
    const picked = pickEngineProviderIds([
      ["IMDB", "tt1"],
      ["Tvdb", "9"],
      ["imdb", "tt2"],
      ["ZAP2IT", "x"],
    ]);
    expect(picked).toEqual(
      new Map([
        ["imdb", "tt1"],
        ["tvdb", "9"],
      ]),
    );
  });

  it("aKeyIsLowerCasedByAsciiOnlyAndNeverMatchesByAnotherScript", () => {
    // A Turkish dotted capital I and a Kelvin sign fold to ASCII letters under toLowerCase on some engines; they must not.
    const picked = pickEngineProviderIds([
      ["İMDB", "tt1"],
      ["tmdK", "1"],
    ]);
    expect(picked.size).toBe(0);
  });

  it("aValueIsKeptWholeNeverTrimmed", () => {
    const picked = pickEngineProviderIds([["imdb", " tt1 "]]);
    expect(picked.get("imdb")).toBe(" tt1 ");
  });
});
