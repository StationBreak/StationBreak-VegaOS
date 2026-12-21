// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import React from "react";
import { act, create } from "react-test-renderer";
import { ProgressLine, progressOf } from "./ProgressLine";

// How far through its slot a programme on now is (Fire `Progress`). Synthetic times.

describe("progressOf", () => {
  test("is the share done, held to 0..1", () => {
    expect(progressOf(0, 100, 25)).toBe(0.25);
    expect(progressOf(0, 100, -5)).toBe(0);
    expect(progressOf(0, 100, 500)).toBe(1);
  });
  test("is 0 for a slot with no length", () => {
    expect(progressOf(10, 10, 10)).toBe(0);
    expect(progressOf(10, 5, 10)).toBe(0);
  });
});

describe("ProgressLine", () => {
  test("fills the share done in the accent over the rule colour, unread", () => {
    let tree!: ReturnType<typeof create>;
    act(() => {
      tree = create(
        <ProgressLine
          startMs={0}
          endMs={200}
          nowMs={50}
          height={4}
          track="#111"
          fill="#f60"
        />,
      );
    });
    const host = (id: string) =>
      tree.root.find(
        (n) => typeof n.type === "string" && n.props.testID === id,
      );
    expect(host("panel-progress").props.style.backgroundColor).toBe("#111");
    expect(host("panel-progress").props.accessible).toBe(false);
    expect(host("panel-progress-done").props.style).toMatchObject({
      width: "25%",
      backgroundColor: "#f60",
    });
  });
});
