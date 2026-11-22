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

  // Case-folding is not in the reference: a key that is not exactly an engine key is dropped, as before, and a dropped `IMDB`
  // cannot displace the real `imdb` whatever order the server sent them in.
  it("aKeyThatIsNotExactlyAnEngineKeyIsDroppedWhateverTheOrder", () => {
    for (const ids of [
      [
        ["IMDB", "junk"],
        ["imdb", "tt0101178"],
      ],
      [
        ["imdb", "tt0101178"],
        ["IMDB", "junk"],
      ],
    ] as const) {
      expect(pickEngineProviderIds(ids)).toEqual(
        new Map([["imdb", "tt0101178"]]),
      );
    }
    expect(
      pickEngineProviderIds([
        ["Tvdb", "9"],
        ["\u0130MDB", "1"],
        ["tmd\u212a", "1"],
        [" imdb", "1"],
        ["imdb ", "1"],
      ]).size,
    ).toBe(0);
  });

  it("aKeyThatIsNotAStringIsSkipped", () => {
    const picked = pickEngineProviderIds([
      [null, "x"],
      [undefined, "y"],
      [5, "z"],
      ["imdb", "tt1"],
    ] as unknown as Iterable<readonly [unknown, string]>);
    expect(picked).toEqual(new Map([["imdb", "tt1"]]));
  });

  it("aValueIsKeptWholeNeverTrimmed", () => {
    const picked = pickEngineProviderIds([["imdb", " tt1 "]]);
    expect(picked.get("imdb")).toBe(" tt1 ");
  });
});
