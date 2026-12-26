// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import React from "react";
import { StyleSheet } from "react-native";
import { act, create } from "react-test-renderer";
import { GUIDE_COLORS } from "../layout/guideTheme";
import { ChannelLine } from "./ChannelLine";

// The panel's channel line (Fire `ChannelLineRow`): the station bug, the line, then the number's band flag. Synthetic channel.

function mount(number: number | null) {
  let tree!: ReturnType<typeof create>;
  act(() => {
    tree = create(
      <ChannelLine
        line={`${number} · Test Channel`}
        number={number}
        colors={GUIDE_COLORS.dark}
        s={(px) => px}
      />,
    );
  });
  const texts = () =>
    tree.root
      .findAll((n) => (n.type as unknown) === "Text")
      .map((n) => n.children.join(""));
  return { tree, texts };
}

describe("ChannelLine", () => {
  test("draws the bug, the line, then the band's flag", () => {
    expect(mount(40).texts()).toEqual([
      "StationBreak",
      "40 · Test Channel",
      "KIDS · 34-66",
    ]);
  });

  test("flags each band, and none for a row with no number", () => {
    expect(mount(1).texts()[2]).toBe("TOTS · 1-33");
    expect(mount(70).texts()[2]).toBe("TEENS · 67-99");
    expect(mount(100).texts()[2]).toBe("ADULTS · 100+");
    expect(mount(null).texts()).toHaveLength(2);
  });

  test("is at Fire's sizes: a 13 sp bug beside an 11 sp line", () => {
    const { tree } = mount(40);
    const size = (words: string) =>
      StyleSheet.flatten(
        tree.root.find(
          (n) =>
            (n.type as unknown) === "Text" && n.children.join("") === words,
        ).props.style,
      ).fontSize;
    expect(size("StationBreak")).toBe(26);
    expect(size("40 · Test Channel")).toBe(22);
  });

  test("the bug is decoration a screen reader skips", () => {
    const bug = mount(40).tree.root.find(
      (n) => typeof n.type === "string" && n.props.testID === "station-bug",
    );
    expect(bug.props.accessible).toBe(false);
    expect(bug.props.importantForAccessibility).toBe("no-hide-descendants");
  });
});
