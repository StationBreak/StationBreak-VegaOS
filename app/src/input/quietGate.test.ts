import { isQuiet, monotonicMs, YES_ARM_MS } from "./quietGate";

describe("isQuiet", () => {
  it("is false until YES_ARM_MS has passed since the last key, true from then on", () => {
    expect(isQuiet(1000, 1000)).toBe(false);
    expect(isQuiet(1000, 1000 + YES_ARM_MS - 1)).toBe(false);
    expect(isQuiet(1000, 1000 + YES_ARM_MS)).toBe(true);
    expect(isQuiet(1000, 1000 + 10 * YES_ARM_MS)).toBe(true);
  });

  it("a clock that went backwards is never quiet", () => {
    expect(isQuiet(5000, 4999)).toBe(false);
    expect(isQuiet(5000, 0)).toBe(false);
  });
});

describe("monotonicMs", () => {
  it("is a number from the platform's clock", () => {
    expect(typeof monotonicMs()).toBe("number");
  });
});
