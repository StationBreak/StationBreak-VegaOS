// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import React from "react";
import { StyleSheet } from "react-native";
import { act, create } from "react-test-renderer";
import type { PanelTag } from "./panelTags";
import { TagRow } from "./TagRow";

// The tag row draws as many tags as fit, whole (Fire `TagRow`). Synthetic tags.

const TAGS: PanelTag[] = [
  { kind: "plain", text: "PG" },
  { kind: "plain", text: "HD" },
  { kind: "score", label: "Critics", value: "68%" },
];
const layout = (width: number) => ({
  nativeEvent: { layout: { width, height: 20, x: 0, y: 0 } },
});

function mount() {
  let tree!: ReturnType<typeof create>;
  act(() => {
    tree = create(
      <TagRow
        tags={TAGS}
        s={(px) => px}
        color="#fff"
        quiet="#999"
        stroke="#777"
      />,
    );
  });
  const host = (id: string) =>
    tree.root.findAll(
      (n) => typeof n.type === "string" && n.props.testID === id,
    );
  const drawn = () => host("panel-tag").map((n) => n.props["aria-label"]);
  const measure = (widths: number[], room: number) =>
    act(() => {
      const slots = tree.root.findAll(
        (n) =>
          typeof n.type === "string" &&
          typeof n.props.onLayout === "function" &&
          n.props.testID !== "panel-tags",
      );
      slots.forEach((n, i) => n.props.onLayout(layout(widths[i])));
      host("panel-tags")[0].props.onLayout(layout(room));
    });
  return { tree, drawn, measure };
}

describe("TagRow", () => {
  it("draws every tag until it is measured", () => {
    expect(mount().drawn()).toEqual(["PG", "HD", "Critics 68%"]);
  });

  it("then draws the tags that fit, whole, and the rest not at all, and brings them back with room", () => {
    const { drawn, measure } = mount();
    measure([40, 40, 120], 100);
    expect(drawn()).toEqual(["PG", "HD"]);
    measure([40, 40, 120], 300);
    expect(drawn()).toEqual(["PG", "HD", "Critics 68%"]);
  });

  it("sizes a tag as Fire's: 10 sp SemiBold tabular figures, at least 14 dp tall, 4 dp to its outer edge", () => {
    const { tree } = mount();
    const chip = tree.root.findAll(
      (n) => typeof n.type === "string" && n.props.testID === "panel-tag",
    )[0];
    const style = (type: string) =>
      StyleSheet.flatten(
        chip.findAll((n) => (n.type as unknown) === type).at(-1)!.props.style,
      );
    // `s` is the identity here, so these are design px: 2 to the dp. The border adds to the padding in React Native.
    expect(style("View")).toMatchObject({
      minHeight: 28,
      justifyContent: "center",
      borderWidth: 2,
      borderRadius: 4,
      paddingHorizontal: 6,
      paddingVertical: 2,
    });
    expect(style("Text")).toMatchObject({
      fontSize: 20,
      fontFamily: "PlusJakartaSans-SemiBold",
      fontVariant: ["tabular-nums"],
    });
  });

  it("draws nothing for no tags", () => {
    let tree!: ReturnType<typeof create>;
    act(() => {
      tree = create(
        <TagRow
          tags={[]}
          s={(px) => px}
          color="#fff"
          quiet="#999"
          stroke="#777"
        />,
      );
    });
    expect(tree.toJSON()).toBeNull();
  });
});
