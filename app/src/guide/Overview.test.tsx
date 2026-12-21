// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import React from "react";
import { act, create } from "react-test-renderer";
import { Overview, wholeLines } from "./Overview";

// The overview takes whole lines of the room the panel leaves (Fire `Overview`). Synthetic text.

describe("wholeLines", () => {
  it("counts the whole lines a room holds, none for a part of one", () => {
    expect(wholeLines(100, 30)).toBe(3);
    expect(wholeLines(29, 30)).toBe(0);
    expect(wholeLines(-5, 30)).toBe(0);
    expect(wholeLines(100, 0)).toBe(0);
  });
});

describe("Overview", () => {
  const mount = () => {
    let tree!: ReturnType<typeof create>;
    act(() => {
      tree = create(
        <Overview
          text="A synthetic story."
          fontSize={20}
          lineHeight={30}
          color="#fff"
        />,
      );
    });
    return tree;
  };
  const host = (tree: ReturnType<typeof create>) =>
    tree.root.find(
      (n) => typeof n.type === "string" && n.props.testID === "guide-overview",
    );
  const text = (tree: ReturnType<typeof create>) =>
    tree.root.find((n) => (n.type as unknown) === "Text");

  it("draws at its natural height first, then holds to the whole lines the room had", () => {
    const tree = mount();
    expect(text(tree).props.numberOfLines).toBeUndefined();
    act(() =>
      host(tree).props.onLayout({ nativeEvent: { layout: { height: 100 } } }),
    );
    expect(text(tree).props.numberOfLines).toBe(3);
  });

  it("is not drawn when the room holds no whole line", () => {
    const tree = mount();
    act(() =>
      host(tree).props.onLayout({ nativeEvent: { layout: { height: 20 } } }),
    );
    expect(tree.toJSON()).toBeNull();
  });
});
