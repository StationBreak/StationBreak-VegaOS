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
  const mount = (room: number | null) => {
    let tree!: ReturnType<typeof create>;
    act(() => {
      tree = create(
        <Overview
          text="A synthetic story."
          room={room}
          fontSize={20}
          lineHeight={30}
          color="#fff"
        />,
      );
    });
    return tree;
  };
  const text = (tree: ReturnType<typeof create>) =>
    tree.root.find((n) => (n.type as unknown) === "Text");

  it("draws at its natural height while the room is not known", () => {
    expect(text(mount(null)).props.numberOfLines).toBeUndefined();
  });

  it("holds to the whole lines the room has", () => {
    expect(text(mount(100)).props.numberOfLines).toBe(3);
  });

  it("is not drawn when the room holds no whole line", () => {
    expect(mount(20).toJSON()).toBeNull();
    expect(mount(0).toJSON()).toBeNull();
  });
});
