import { traceLine } from "./debugTrace";

describe("traceLine", () => {
  it("prints fixed words and whole numbers in a debug build", () => {
    expect(traceLine(true, "signin:start")).toBe("[sb-debug] signin:start");
    expect(traceLine(true, "focus", "sign-in")).toBe(
      "[sb-debug] focus kind=sign-in",
    );
    expect(traceLine(true, "load:done", undefined, 10)).toBe(
      "[sb-debug] load:done n=10",
    );
  });

  it("prints nothing in a release build", () => {
    expect(traceLine(false, "signin:start")).toBeNull();
  });

  it("drops anything that is not a short lower-case word or a whole number", () => {
    for (const bad of [
      "http://192.168.0.20",
      "192.168.0.20",
      "Sign in",
      "a b",
      "token=abc",
      "x".repeat(41),
      "",
      "é",
      "a\nb",
    ]) {
      expect(traceLine(true, bad)).toBeNull();
      expect(traceLine(true, "focus", bad)).toBeNull();
    }
    expect(traceLine(true, "load:done", undefined, 1.5)).toBeNull();
    expect(traceLine(true, "load:done", undefined, Number.NaN)).toBeNull();
  });
});
