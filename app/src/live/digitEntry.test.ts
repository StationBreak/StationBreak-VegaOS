import { commitTyped, maxDigitsOf, typeDigit } from "./digitEntry";

// Typing a channel number on the live picture: a pure rule over the numbers the lineup has. Not in the Fire (it has no digit entry);
// a Vega addition. A number commits at once when it can only be that channel, or when the digits reach the longest number; one that no
// channel starts with is unknown at once; anything else waits for more digits or for the delay (`commitTyped`).

const ONE_TO_TWENTY = Array.from({ length: 20 }, (_, i) => i + 1);

describe("maxDigitsOf", () => {
  it("is the length of the longest channel number, at least 1 and at most 4", () => {
    expect(maxDigitsOf([1, 2, 3])).toBe(1);
    expect(maxDigitsOf(ONE_TO_TWENTY)).toBe(2);
    expect(maxDigitsOf([5, 120, 7])).toBe(3);
    expect(maxDigitsOf([12345])).toBe(4);
    expect(maxDigitsOf([])).toBe(1);
  });
});

describe("typeDigit", () => {
  it("waits when more channels start with what is typed (1 of 1 to 20)", () => {
    expect(typeDigit("", 1, ONE_TO_TWENTY)).toEqual({
      kind: "typing",
      text: "1",
    });
  });

  it("commits at once when the digits can only be one channel (5 of 1 to 20)", () => {
    expect(typeDigit("", 5, ONE_TO_TWENTY)).toEqual({
      kind: "tune",
      number: 5,
      text: "5",
    });
  });

  it("commits when the digits reach the longest number: 2 waits (20 starts with it), 20 tunes", () => {
    expect(typeDigit("", 2, ONE_TO_TWENTY)).toEqual({
      kind: "typing",
      text: "2",
    });
    expect(typeDigit("2", 0, ONE_TO_TWENTY)).toEqual({
      kind: "tune",
      number: 20,
      text: "20",
    });
  });

  it("a number no channel has is unknown: at the longest length (21), or at once when nothing starts with it", () => {
    expect(typeDigit("2", 1, ONE_TO_TWENTY)).toEqual({
      kind: "unknown",
      text: "21",
    });
    expect(typeDigit("", 3, [1, 12, 15])).toEqual({
      kind: "unknown",
      text: "3",
    });
  });

  it("a gap in the lineup: 3 of [3, 12, 15] is a channel, 2 is none", () => {
    expect(typeDigit("", 3, [3, 12, 15])).toEqual({
      kind: "tune",
      number: 3,
      text: "3",
    });
    expect(typeDigit("", 2, [3, 12, 15])).toEqual({
      kind: "unknown",
      text: "2",
    });
    expect(typeDigit("", 1, [3, 12, 15])).toEqual({
      kind: "typing",
      text: "1",
    });
    expect(typeDigit("1", 2, [3, 12, 15])).toEqual({
      kind: "tune",
      number: 12,
      text: "12",
    });
  });

  it("a one-digit lineup commits or refuses at the first digit", () => {
    expect(typeDigit("", 2, [1, 2, 3])).toEqual({
      kind: "tune",
      number: 2,
      text: "2",
    });
    expect(typeDigit("", 7, [1, 2, 3])).toEqual({ kind: "unknown", text: "7" });
  });

  it("leading zeros: 0 waits, then 05 is channel 5; 00 is none", () => {
    expect(typeDigit("", 0, ONE_TO_TWENTY)).toEqual({
      kind: "typing",
      text: "0",
    });
    expect(typeDigit("0", 5, ONE_TO_TWENTY)).toEqual({
      kind: "tune",
      number: 5,
      text: "05",
    });
    expect(typeDigit("0", 0, ONE_TO_TWENTY)).toEqual({
      kind: "unknown",
      text: "00",
    });
  });

  it("a zero in a one-digit lineup is unknown at once", () => {
    expect(typeDigit("", 0, [1, 2, 3])).toEqual({ kind: "unknown", text: "0" });
  });

  it("an empty lineup has nothing to type", () => {
    expect(typeDigit("", 1, [])).toEqual({ kind: "unknown", text: "1" });
  });

  it("three digits in a three-digit lineup: 1 waits, 12 waits (120 starts with it), 120 tunes", () => {
    const numbers = [1, 12, 120];
    expect(typeDigit("", 1, numbers)).toEqual({ kind: "typing", text: "1" });
    expect(typeDigit("1", 2, numbers)).toEqual({ kind: "typing", text: "12" });
    expect(typeDigit("12", 0, numbers)).toEqual({
      kind: "tune",
      number: 120,
      text: "120",
    });
  });
});

describe("commitTyped (the delay ended)", () => {
  it("tunes the number typed if it is a channel", () => {
    expect(commitTyped("1", ONE_TO_TWENTY)).toEqual({
      kind: "tune",
      number: 1,
      text: "1",
    });
    expect(commitTyped("12", ONE_TO_TWENTY)).toEqual({
      kind: "tune",
      number: 12,
      text: "12",
    });
  });

  it("is unknown if it is not (and for zero)", () => {
    expect(commitTyped("25", ONE_TO_TWENTY)).toEqual({
      kind: "unknown",
      text: "25",
    });
    expect(commitTyped("0", ONE_TO_TWENTY)).toEqual({
      kind: "unknown",
      text: "0",
    });
  });

  it("is nothing for an empty buffer", () => {
    expect(commitTyped("", ONE_TO_TWENTY)).toBeNull();
  });
});
