import React from "react";
import { Text } from "react-native";
import { act, create } from "react-test-renderer";
import type { GuideColors } from "./guideTheme";
import { withTheme } from "./testing";
import { useThemedStyles } from "./useThemedStyles";

// The themed sheets are shared: many rows of a screen take the same sheet, and a theme builds each once.

const made: GuideColors[] = [];
const make = (c: GuideColors) => {
  made.push(c);
  return { color: c.textPrimary };
};
const used: unknown[] = [];
const Row = () => {
  const styles = useThemedStyles(make);
  used.push(styles);
  return <Text>row</Text>;
};

describe("useThemedStyles", () => {
  beforeEach(() => {
    made.length = 0;
    used.length = 0;
  });

  it("builds a sheet once per palette however many rows ask, and the same object each time", async () => {
    for (const stored of [null, "light"]) {
      let tree!: ReturnType<typeof create>;
      await act(async () => {
        tree = create(
          withTheme(
            <>
              <Row />
              <Row />
              <Row />
            </>,
            stored,
          ),
        );
      });
      act(() => tree.unmount());
    }
    // Two palettes (Dark, then Light), three rows each: two sheets built, six reads.
    expect(made).toHaveLength(2);
    expect(new Set(used).size).toBe(2);
    expect(used).toHaveLength(6);
  });
});
