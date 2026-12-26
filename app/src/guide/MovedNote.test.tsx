// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The moved-channels note's list: a fade at an edge with more rows beyond it.

import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { EdgeFade } from "../layout/EdgeFade";
import { MovedNote } from "./MovedNote";

jest.mock("../stan/openingGate", () => ({
  addBackListener: () => ({ remove: () => undefined }),
}));

const moved = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    name: `Channel ${i}`,
    from: i + 1,
    to: i + 100,
  }));

describe("the moved note's list", () => {
  let tree: ReactTestRenderer;
  const keys: React.MutableRefObject<((eventType: string) => void) | null> = {
    current: null,
  };
  const open = (count: number) =>
    act(() => {
      tree = create(
        <MovedNote moved={moved(count)} onDone={jest.fn()} keys={keys} />,
      );
    });
  const press = (key: string) => act(() => keys.current!(key));
  const faded = () =>
    tree.root.findAllByType(EdgeFade).map((f) => f.props.edge);
  afterEach(() => act(() => tree.unmount()));

  it("has no fade with every row in view", () => {
    open(4);
    expect(faded()).toEqual([]);
  });

  it("fades where there is more, following Up and Down", () => {
    open(6);
    expect(faded()).toEqual(["bottom"]);
    press("down");
    expect(faded()).toEqual(["top", "bottom"]);
    press("down");
    expect(faded()).toEqual(["top"]);
    // Past the end changes nothing.
    press("down");
    expect(faded()).toEqual(["top"]);
    press("up");
    expect(faded()).toEqual(["top", "bottom"]);
  });
});
