// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import React from "react";
import { Text } from "react-native";
import { act, create } from "react-test-renderer";
import { PanelBody } from "./PanelBody";
import type { PanelSlotKey } from "./panelFit";

// The panel's lines keep what fits, whole (Fire `PanelColumn`): a line left out is out of the flow, unseen and unread, and comes back with room.

const KEYS: PanelSlotKey[] = [
  "title",
  "episode",
  "channel",
  "time",
  "meta",
  "tags",
];
const layout = (height: number) => ({
  nativeEvent: { layout: { height, width: 100, x: 0, y: 0 } },
});

function mount(room: number | null, overview = true) {
  let tree!: ReturnType<typeof create>;
  const seen: Array<number | null> = [];
  const element = (r: number | null) => (
    <PanelBody
      room={r}
      slots={KEYS.map((key) => ({ key, node: <Text>{key}</Text> }))}
      overview={
        overview ? (left) => (seen.push(left), (<Text>overview</Text>)) : null
      }
    />
  );
  act(() => {
    tree = create(element(room));
  });
  const slot = (key: PanelSlotKey) =>
    tree.root.find(
      (n) =>
        typeof n.type === "string" && n.props.testID === `panel-slot-${key}`,
    );
  const measureAll = (height: number) =>
    act(() => KEYS.forEach((k) => slot(k).props.onLayout(layout(height))));
  const dropped = () =>
    KEYS.filter((k) => slot(k).props.accessibilityElementsHidden === true);
  return {
    slot,
    measureAll,
    dropped,
    seen,
    update: (r: number | null) => act(() => tree.update(element(r))),
  };
}

describe("PanelBody", () => {
  test("draws every line before the room and the sizes are known, and gives the overview no room", () => {
    const t = mount(null);
    t.measureAll(10);
    expect(t.dropped()).toEqual([]);
    expect(t.seen.at(-1)).toBeNull();
  });

  test("leaves out the last lines of the order whole, taking them out of the flow and the reading", () => {
    const t = mount(35);
    t.measureAll(10);
    expect(t.dropped()).toEqual(["episode", "meta", "tags"]);
    const gone = t.slot("tags").props;
    expect(gone.style).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ position: "absolute", opacity: 0 }),
      ]),
    );
    expect(gone.importantForAccessibility).toBe("no-hide-descendants");
    expect(gone.pointerEvents).toBe("none");
    // 30 of 35 used by the three kept; the overview has the 5 left.
    expect(t.seen.at(-1)).toBe(5);
  });

  test("a dropped line comes back when the room grows", () => {
    const t = mount(35);
    t.measureAll(10);
    t.update(60);
    expect(t.dropped()).toEqual([]);
    expect(t.seen.at(-1)).toBe(0);
  });

  test("no overview is asked for when there is none", () => {
    expect(mount(35, false).seen).toEqual([]);
  });
});
