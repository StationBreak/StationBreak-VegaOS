import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { act, create } from "react-test-renderer";
import { Path, Svg } from "@amazon-devices/react-native-svg";
import { GuideThemeProvider } from "../layout/GuideThemeContext";
import type { GuideTheme } from "../layout/guideTheme";
import { backHint, okHint } from "../layout/keyHints";
import { SetKeyCap, SetKeyHintRow } from "./SetKeyHints";
import { SetWordmark } from "./SetWordmark";
import { HORIZONTAL_LETTERS, STACKED_BREAK } from "./wordmarkArt";

function draw(node: React.ReactNode, theme: GuideTheme = "dark") {
  let tree!: ReturnType<typeof create>;
  act(() => {
    tree = create(
      <GuideThemeProvider theme={theme} setTheme={() => undefined}>
        {node}
      </GuideThemeProvider>,
    );
  });
  return tree.root;
}

describe("the set's key hints", () => {
  it("reads the row as one line and draws each key and action", () => {
    const root = draw(
      <SetKeyHintRow pairs={[okHint("Watch"), backHint("Close")]} />,
    );
    expect(root.findAllByType(View)[0].props["aria-label"]).toBe(
      "OK Watch   Back Close",
    );
    expect(root.findAllByType(Text).map((t) => t.props.children)).toEqual([
      "OK",
      "Watch",
      "Back",
      "Close",
    ]);
  });

  it("is the jade ExtraBold cap, cream in the light appearance too", () => {
    const root = draw(<SetKeyCap label="Back" />, "light");
    expect(StyleSheet.flatten(root.findByType(Text).props.style)).toMatchObject(
      {
        fontFamily: "PlusJakartaSans-ExtraBold",
        color: "#F4EFE4",
      },
    );
  });
});

describe("the set's wordmarks", () => {
  // The test window is 750 wide, so 60 design px are 23.
  it("keeps each mark's proportions and swaps cream for ink in the light", () => {
    for (const [theme, text] of [
      ["dark", "#F3EEE3"],
      ["light", "#1C1B19"],
    ] as const) {
      const root = draw(<SetWordmark layout="horizontal" height={60} />, theme);
      const svg = root.findByType(Svg);
      expect(svg.props.height).toBe(23);
      expect(svg.props.width).toBeCloseTo((23 * 900) / 230);
      const letters = root
        .findAllByType(Path)
        .find((p) => p.props.d === HORIZONTAL_LETTERS)!;
      expect(letters.props.fill).toBe(text);
    }
  });

  it("stacks Station over an orange Break with no mascot", () => {
    const root = draw(<SetWordmark layout="stacked" height={160} />);
    const paths = root.findAllByType(Path);
    expect(paths).toHaveLength(2);
    expect(paths[1].props).toMatchObject({
      d: STACKED_BREAK,
      fill: "#E8642C",
    });
  });
});
