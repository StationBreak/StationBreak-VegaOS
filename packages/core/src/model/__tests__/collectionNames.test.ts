// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { CollectionNames, canonicalId } from "../types";

// Ported from CollectionNamesTest.kt. Spec 12: the current names of the collections, by ID. A name is typed by a
// person, so it never prints.

const id = (n: number) => canonicalId(n.toString(16).padStart(32, "0"));

describe("CollectionNames", () => {
  it("aNameIsFoundByItsIdAndAnUnknownIdHasNone", () => {
    const names = new CollectionNames(
      new Map([
        [id(1), "Synthetic One"],
        [id(2), "Synthetic Two"],
      ]),
    );

    expect(names.get(id(1))).toBe("Synthetic One");
    expect(names.get(id(3))).toBeNull();
    expect(names.ids).toEqual(new Set([id(1), id(2)]));
  });

  it("toStringHoldsNoName", () => {
    const names = new CollectionNames(
      new Map([
        [id(1), "Synthetic One"],
        [id(2), "Synthetic Two"],
      ]),
    );

    expect(names.toString()).toBe("CollectionNames(2)");
    expect(names.toString().includes("Synthetic")).toBe(false);
  });

  it("theMapIsCopiedSoLaterChangesToItAreNotSeen", () => {
    const source = new Map([[id(1), "Synthetic One"]]);
    const names = new CollectionNames(source);

    source.set(id(2), "Synthetic Two");

    expect(names.ids).toEqual(new Set([id(1)]));
  });

  it("idsAreInCanonicalIdOrderWhateverTheOrderGiven", () => {
    const names = new CollectionNames(
      new Map([
        [id(3), "C"],
        [id(1), "A"],
        [id(2), "B"],
      ]),
    );

    expect([...names.ids]).toEqual([id(1), id(2), id(3)]);
  });
});
