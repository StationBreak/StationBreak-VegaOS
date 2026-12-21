// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import React from "react";
import { StyleSheet } from "react-native";
import { act, create } from "react-test-renderer";
import { MetaRow } from "./MetaRow";

// The meta row (Fire `MetaRow`): NOW in accent teletype when on, then the meta line. Synthetic text.

function mount(now: boolean, meta: string | null) {
  let tree!: ReturnType<typeof create>;
  act(() => {
    tree = create(
      <MetaRow
        now={now}
        nowWord="Now"
        meta={meta}
        s={(px) => px}
        accent="#f60"
        color="#999"
      />,
    );
  });
  const find = (id: string) =>
    tree.root.findAll(
      (n) => typeof n.type === "string" && n.props.testID === id,
    );
  return { find };
}

describe("MetaRow", () => {
  test("a programme on now shows NOW in capitals, the accent and the teletype, then the meta", () => {
    const t = mount(true, "2004 · 50 min");
    const now = t.find("panel-now")[0];
    expect(now.children).toEqual(["NOW"]);
    expect(StyleSheet.flatten(now.props.style)).toMatchObject({
      fontFamily: "SpaceMono-Bold",
      color: "#f60",
      letterSpacing: 23 * 0.13,
    });
    expect(t.find("panel-meta")[0].children).toEqual(["2004 · 50 min"]);
  });

  test("a later programme shows the meta alone, and no meta shows NOW alone", () => {
    const later = mount(false, "2004");
    expect(later.find("panel-now")).toHaveLength(0);
    expect(later.find("panel-meta")).toHaveLength(1);
    const bare = mount(true, null);
    expect(bare.find("panel-now")).toHaveLength(1);
    expect(bare.find("panel-meta")).toHaveLength(0);
  });
});
