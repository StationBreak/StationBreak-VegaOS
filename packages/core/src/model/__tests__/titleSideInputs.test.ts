// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  TITLE_KEEPS_NONE,
  TITLE_WEIGHTS_NONE,
  titleCapOf,
  titleKeepsEntries,
  titleKeepsOf,
  titleWeightOf,
  titleWeightsEntries,
  titleWeightsOf,
} from "../schedule";
import { ModelError, canonicalId } from "../types";

// Ported from TitleSideInputsTest.kt.

const a = canonicalId("a".repeat(32));
const b = canonicalId("b".repeat(32));

describe("TitleSideInputs", () => {
  it("anAbsentTitleHasWeightOne", () => {
    expect(titleWeightOf(TITLE_WEIGHTS_NONE, a)).toBe(1);
    expect(titleWeightOf(titleWeightsOf(new Map([[a, 3]])), a)).toBe(3);
    expect(titleWeightOf(titleWeightsOf(new Map([[a, 3]])), b)).toBe(1);
  });

  it("weightsAreOneToThree", () => {
    expect(() => titleWeightsOf(new Map([[a, 0]]))).toThrow(ModelError);
    expect(() => titleWeightsOf(new Map([[a, 4]]))).toThrow(ModelError);
  });

  it("entriesAreSortedByIdWhateverTheInsertionOrder", () => {
    expect(
      titleWeightsEntries(
        titleWeightsOf(
          new Map([
            [b, 3],
            [a, 2],
          ]),
        ),
      ),
    ).toEqual([
      [a, 2],
      [b, 3],
    ]);
    expect(
      titleKeepsEntries(
        titleKeepsOf(
          new Map([
            [b, 9n],
            [a, 5n],
          ]),
        ),
      ),
    ).toEqual([
      [a, 5n],
      [b, 9n],
    ]);
  });

  it("aKeepIsAtLeastOneMillisecond", () => {
    expect(titleCapOf(TITLE_KEEPS_NONE, a)).toBeNull();
    expect(titleCapOf(titleKeepsOf(new Map([[a, 1n]])), a)).toBe(1n);
    expect(() => titleKeepsOf(new Map([[a, 0n]]))).toThrow(ModelError);
  });
});
