import { trace, traceError, traceFieldsLine, traceLine } from "./debugTrace";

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

  it("drops a line whose stage is not a word, and marks any other bad field invalid", () => {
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
      expect(traceLine(true, "focus", bad)).toBe(
        "[sb-debug] focus kind=invalid",
      );
    }
    expect(traceLine(true, "load:done", undefined, 1.5)).toBe(
      "[sb-debug] load:done n=invalid",
    );
    expect(traceLine(true, "load:done", undefined, Number.NaN)).toBe(
      "[sb-debug] load:done n=invalid",
    );
  });
});

describe("a trace never changes control flow", () => {
  it("does not throw when the console does", () => {
    const log = jest.spyOn(console, "log").mockImplementation(() => {
      throw new Error("synthetic");
    });
    const error = jest.spyOn(console, "error").mockImplementation(() => {
      throw new Error("synthetic");
    });
    try {
      expect(() => trace("signin:start")).not.toThrow();
      expect(() => traceError("keystore:missing")).not.toThrow();
    } finally {
      log.mockRestore();
      error.mockRestore();
    }
  });
});

describe("traceFieldsLine", () => {
  it("prints one compact line of word=whole-number fields, in order", () => {
    expect(
      traceFieldsLine(true, "live:tick", { rs: 4, pa: 0, bf: -120, tn: 7 }),
    ).toBe("[sb-debug] live:tick rs=4 pa=0 bf=-120 tn=7");
  });

  it("prints nothing in a release build or for a stage that is not a word", () => {
    expect(traceFieldsLine(false, "live:tick", { a: 1 })).toBeNull();
    expect(traceFieldsLine(true, "http://x", { a: 1 })).toBeNull();
  });

  it("marks a value that is not a whole number, and a field name that is not a word, invalid", () => {
    expect(traceFieldsLine(true, "live:tick", { a: 1.5, b: Number.NaN })).toBe(
      "[sb-debug] live:tick a=invalid b=invalid",
    );
    expect(traceFieldsLine(true, "live:tick", { "Bad Name": 1 })).toBe(
      "[sb-debug] live:tick invalid=1",
    );
  });
});
