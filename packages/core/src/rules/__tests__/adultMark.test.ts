// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { Src, rules } from "../../testing/snapshots";
import {
  ADULT_MARK_KEY,
  AFTER_HOURS_KEY,
  isAdultMarked,
  withAdultMark,
} from "../adultMark";
import { NO_EXTRAS } from "../types";

// Ported from AdultMark.kt (#984): the mark of a custom channel that is adult content, an unknown top-level field of the rules.

describe("the adult mark", () => {
  const plain = rules([Src.genre("drama")]);

  it("names the field and the key as the reference does", () => {
    expect(ADULT_MARK_KEY).toBe("stationbreakAdult");
    expect(AFTER_HOURS_KEY).toBe("after-hours");
  });

  it("rules without it are not adult", () => {
    expect(isAdultMarked(plain)).toBe(false);
  });

  it("marks, and with(false) clears, without touching the other fields", () => {
    const marked = withAdultMark(plain, true);
    expect(isAdultMarked(marked)).toBe(true);
    expect(marked.sources).toBe(plain.sources);
    expect(marked.extras.get(ADULT_MARK_KEY)).toBe(true);
    expect(isAdultMarked(withAdultMark(marked, false))).toBe(false);
    expect(isAdultMarked(withAdultMark(plain, false))).toBe(false);
  });

  it("keeps other unknown fields and never edits its input", () => {
    const other = { ...plain, extras: new Map([["other", "x"]]) };
    const marked = withAdultMark(other, true);
    expect(marked.extras.get("other")).toBe("x");
    expect(other.extras.has(ADULT_MARK_KEY)).toBe(false);
    expect(NO_EXTRAS.size).toBe(0);
    expect(withAdultMark(marked, false).extras.get("other")).toBe("x");
  });

  it("only the boolean true marks (the reference compares to JsonPrimitive(true))", () => {
    for (const value of [false, "true", null, 1]) {
      const r = {
        ...plain,
        extras: new Map<string, never>([[ADULT_MARK_KEY, value as never]]),
      };
      expect({ value, got: isAdultMarked(r) }).toEqual({ value, got: false });
    }
  });
});
