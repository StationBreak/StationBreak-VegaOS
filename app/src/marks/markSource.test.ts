import { markSourceOf } from "./markSource";

const assets = {
  both: {
    colour: { 48: "c48", 64: "c64" },
    mono: { 48: "m48", 64: "m64" },
  },
  small: { colour: { 48: "s48" }, mono: {} },
};

describe("markSourceOf", () => {
  it("picks the colour render at the bucket that covers the box at density 2", () => {
    expect(markSourceOf("both", "colour", assets)).toBe("c64");
    expect(markSourceOf("both", "mono", assets)).toBe("m64");
  });

  it("uses a key's one size", () => {
    expect(markSourceOf("small", "colour", assets)).toBe("s48");
  });

  it("gives null for no key, an unknown key, an inherited name or a missing variant", () => {
    expect(markSourceOf(null, "colour", assets)).toBeNull();
    expect(markSourceOf("nope", "colour", assets)).toBeNull();
    expect(markSourceOf("toString", "colour", assets)).toBeNull();
    expect(markSourceOf("small", "mono", assets)).toBeNull();
  });

  it("finds a source for the bundled starter key and none for a custom channel", () => {
    expect(markSourceOf("little-farm", "colour")).not.toBeNull();
    expect(markSourceOf(null, "colour")).toBeNull();
  });
});
