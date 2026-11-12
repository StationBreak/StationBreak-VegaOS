import { runEngine } from "../runEngine";
import { displayText, MAX_TITLE_CHARS } from "./titles";

describe("displayText", () => {
  it("leaves an ordinary title alone", () => {
    expect(displayText("A Synthetic Movie")).toBe("A Synthetic Movie");
  });

  it("turns controls and line breaks into single spaces", () => {
    expect(displayText("One\n\nTwo\tThree\u0000Four")).toBe(
      "One Two Three Four",
    );
  });

  it("takes out bidirectional and zero-width characters", () => {
    const text = displayText("ab‮cd​ef⁦gh﻿");
    expect(text).toBe("ab cd ef gh");
  });

  it("takes out the Arabic letter mark and the interlinear annotation characters", () => {
    expect(displayText("ab\u061ccd\ufff9ef\ufffag\ufffbh")).toBe(
      "ab cd ef g h",
    );
  });

  it("is null for nothing visible", () => {
    expect(displayText("")).toBeNull();
    expect(displayText(" \n\t​ ")).toBeNull();
  });

  it("caps a long title at MAX_TITLE_CHARS, ending in an ellipsis", () => {
    const shown = displayText("x".repeat(10_000));
    expect(shown).not.toBeNull();
    expect(Array.from(shown ?? "")).toHaveLength(MAX_TITLE_CHARS);
    expect(shown?.endsWith("…")).toBe(true);
  });

  it("keeps a title of exactly the cap whole", () => {
    const exact = "y".repeat(MAX_TITLE_CHARS);
    expect(displayText(exact)).toBe(exact);
  });

  it("never cuts a surrogate pair in half", () => {
    const shown = displayText("\u{1f600}".repeat(MAX_TITLE_CHARS + 20)) ?? "";
    expect(Array.from(shown)).toHaveLength(MAX_TITLE_CHARS);
    // `encodeURIComponent` throws on a lone surrogate.
    expect(() => encodeURIComponent(shown)).not.toThrow();
  });
});

describe("describe, from a real engine run", () => {
  const nowMs = Date.UTC(2026, 10, 12, 20, 0, 0);
  const run = runEngine({
    librarySize: 300,
    nowMs: BigInt(nowMs),
    offsetMinutes: 0,
    clock: () => 0,
  });

  it("describes what is on air, with kind and runtime", () => {
    let described = 0;
    for (const day of run.days) {
      if (day.hidden !== null) continue;
      const { block } = day.day.whatsOn(BigInt(nowMs), 0);
      if (block.content.kind !== "Program") continue;
      const info = run.describe(block.content.itemId);
      expect(info).not.toBeNull();
      expect(info?.title.length).toBeGreaterThan(0);
      expect(Array.from(info?.title ?? "").length).toBeLessThanOrEqual(
        MAX_TITLE_CHARS,
      );
      expect(["Movie", "Episode"]).toContain(info?.kind);
      expect(info?.runtimeMs).toBeGreaterThan(0);
      described++;
    }
    expect(described).toBeGreaterThan(0);
  });

  it("is null for an item it does not hold", () => {
    expect(run.describe("ffffffffffffffffffffffffffffffff")).toBeNull();
  });
});
