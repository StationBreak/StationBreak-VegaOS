// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The builder's Family channel and Cap rows.

import React, { useState } from "react";
import { StyleSheet } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { ChannelDraft, FamilyTier } from "@stationbreak/core";
import { Text } from "../layout/Text";
import { SetupButton } from "../setup/SetupFrame";
import { BuilderQuestion, type Question } from "./BuilderQuestion";
import { TurnRow } from "./TurnRow";
import { FamilyRows } from "./FamilyRows";

jest.mock("@amazon-devices/react-native-kepler", () => ({
  TVFocusGuideView: "TVFocusGuideView",
  useTVEventHandler: () => undefined,
}));
jest.mock("../setup/SetupFrame", () => ({ SetupButton: () => null }));

const DRAFT: ChannelDraft = {
  name: "Mine",
  sources: [],
  leaveOut: [],
  filters: {
    genres: [],
    yearFrom: null,
    yearTo: null,
    minMinutes: null,
    maxMinutes: null,
    only: null,
    maxRating: null,
  },
  order: "shuffle",
  seriesCap: 3,
  filmCap: 1,
  kept: [],
  tier: null,
  number: 600,
  numberChosen: true,
  seed: 1n,
  adult: false,
};
const FREE: Record<FamilyTier | "none", readonly number[]> = {
  none: [100],
  tots: [2],
  kids: [34],
  teens: [],
};

describe("the family rows", () => {
  let tree: ReactTestRenderer;
  let held: ChannelDraft;
  function Harness(props: { readonly free: typeof FREE }) {
    const [draft, setDraft] = useState(DRAFT);
    const [question, ask] = useState<Question | null>(null);
    held = draft;
    return (
      <>
        <FamilyRows
          draft={draft}
          numbers={(tier) => props.free[tier ?? "none"]}
          onChange={(next) => setDraft((was) => ({ ...was, ...next }))}
          onAsk={ask}
        />
        {question === null ? null : (
          <BuilderQuestion question={question} onKeep={() => ask(null)} />
        )}
      </>
    );
  }
  const open = (free = FREE) =>
    act(() => {
      tree = create(<Harness free={free} />);
    });
  afterEach(() => act(() => tree.unmount()));
  const labels = () =>
    tree.root.findAllByType(SetupButton).map((b) => b.props.label);
  const press = (label: string) =>
    act(() =>
      tree.root
        .findAllByType(SetupButton)
        .find((b) => b.props.label === label)!
        .props.onPress(),
    );

  it("starts a family channel at Tots, with a rating limit and its band's number", () => {
    open();
    expect(labels()).toEqual(["Family channel: Off"]);
    // The cap is there to see, dimmed and not a button.
    const off = tree.root
      .findAllByType(Text)
      .find((n) => String(n.props.children).includes("Tots · Kids · Teens"));
    expect(StyleSheet.flatten(off!.props.style).opacity).toBe(0.5);
    press("Family channel: Off");
    expect(labels()).toEqual(["Family channel: On", "Cap: Tots"]);
    expect(held).toMatchObject({
      tier: "tots",
      number: 2,
      numberChosen: false,
    });
    expect(held.filters.maxRating).not.toBeNull();
    press("Cap: Tots");
    expect(held).toMatchObject({ tier: "kids", number: 34 });
  });

  it("stays on the cap and says so when the next band is full", () => {
    open();
    press("Family channel: Off");
    press("Cap: Tots");
    press("Cap: Kids");
    expect(held.tier).toBe("kids");
    expect(JSON.stringify(tree.toJSON())).toContain(
      "No free Teens number; free one up in Channels",
    );
  });

  it("asks before turning off, and takes a grown-up number", () => {
    open();
    press("Family channel: Off");
    press("Family channel: On");
    press("Keep it on");
    expect(held.tier).toBe("tots");
    press("Family channel: On");
    press("Turn off");
    expect(held).toMatchObject({ tier: null, number: 100 });
    expect(labels()).toEqual(["Family channel: Off"]);
  });

  it("steps the cap with Left and Right, stopping at Tots and Teens", () => {
    open({ ...FREE, teens: [50] });
    press("Family channel: Off");
    const turn = (by: -1 | 1) =>
      act(() => tree.root.findByType(TurnRow).props.onTurn(by));
    turn(-1);
    expect(held.tier).toBe("tots");
    turn(1);
    turn(1);
    turn(1);
    expect(held).toMatchObject({ tier: "teens", number: 50 });
    turn(-1);
    expect(held.tier).toBe("kids");
  });
});
