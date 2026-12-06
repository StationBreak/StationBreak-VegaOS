import React from "react";
import { Text } from "react-native";
import { act, create } from "react-test-renderer";
import { withTheme } from "../layout/testing";
import { GUIDE_COLORS } from "../layout/guideTheme";
import { paletteFor, useGuidePalette } from "./guidePalette";

// One palette object per theme: every cell, on every render, takes the same one.

const seen: unknown[] = [];
const Cell = () => {
  seen.push(useGuidePalette());
  return <Text>cell</Text>;
};

describe("useGuidePalette", () => {
  it("gives every cell, on every render, the same object as paletteFor for the viewer's palette", async () => {
    seen.length = 0;
    let tree!: ReturnType<typeof create>;
    await act(async () => {
      tree = create(
        withTheme(
          <>
            <Cell />
            <Cell />
            <Cell />
          </>,
          "light",
        ),
      );
    });
    await act(async () => {
      tree.update(
        withTheme(
          <>
            <Cell />
            <Cell />
            <Cell />
          </>,
          "light",
        ),
      );
    });
    expect(seen.length).toBeGreaterThanOrEqual(3);
    expect(new Set(seen).size).toBe(1);
    expect(seen[0]).toBe(paletteFor(GUIDE_COLORS.light));
    act(() => tree.unmount());
  });
});
