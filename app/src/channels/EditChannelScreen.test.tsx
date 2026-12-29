// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The sheet of a channel of the viewer's own: the value rows turn, and Delete and leaving unsaved ask first.

import React from "react";
import { ScrollView } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { draftProblem, type ChannelDraft } from "@stationbreak/core";
import { SetupButton, SetupField } from "../setup/SetupFrame";
import { EditChannelScreen } from "./EditChannelScreen";
import { TurnRow } from "./TurnRow";
import { SourcesScreen } from "./SourcesScreen";

let mockBack: (() => boolean) | null = null;
jest.mock("../stan/openingGate", () => ({
  unlessOpening: (handler: unknown) => handler,
  addBackListener: (listener: () => boolean) => {
    mockBack = listener;
    return { remove: () => undefined };
  },
}));
jest.mock("./SourcesScreen", () => ({ SourcesScreen: () => null }));
jest.mock("@amazon-devices/react-native-kepler", () => ({
  TVFocusGuideView: "TVFocusGuideView",
  useTVEventHandler: () => undefined,
}));
jest.mock("../setup/SetupFrame", () => ({
  CoveredContext: { Provider: "Covered" },
  SetupButton: () => null,
  SetupField: () => null,
}));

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
  numberChosen: false,
  seed: 1n,
  adult: false,
};

describe("the edit sheet", () => {
  let tree: ReactTestRenderer | null = null;
  afterEach(() => act(() => tree?.unmount()));
  const labels = () =>
    tree!.root.findAllByType(SetupButton).map((b) => b.props.label);
  const press = (label: string | RegExp) =>
    act(() =>
      tree!.root
        .findAllByType(SetupButton)
        .find((b) =>
          typeof label === "string"
            ? b.props.label === label
            : label.test(b.props.label),
        )!
        .props.onPress(),
    );
  const asked = () =>
    tree!.root
      // The question holds the focus on all sides; a value row only left and right.
      .find((n) => String(n.type) === "TVFocusGuideView" && n.props.trapFocusUp)
      .findAllByType(SetupButton)
      .map((b) => b.props.label);
  const open = (
    draft = DRAFT,
    message: string | null = null,
    numbers: readonly number[] = [600, 601],
  ) => {
    const calls = {
      onSave: jest.fn(),
      onReshuffle: jest.fn(),
      onDelete: jest.fn(),
      onBack: jest.fn(),
    };
    act(() => {
      tree = create(
        <EditChannelScreen
          draft={draft}
          numbers={() => numbers}
          message={message}
          {...calls}
        />,
      );
    });
    return calls;
  };

  it("says what is wrong before Save, once (Fire problemShown)", () => {
    const texts = () =>
      tree!.root
        .findAll((n) => (n.type as unknown) === "Text")
        .map((n) => [n.props.children].flat(Infinity).join(""));
    const wrong = "Choose at least one source.";
    open();
    expect(texts()).toContain(wrong);
    // Under the heading, not down the sheet that scrolls (Fire `Notices`).
    expect(
      tree!.root
        .findByType(ScrollView)
        .findAll((n) => n.props.children === wrong),
    ).toHaveLength(0);
    expect(texts().indexOf(wrong)).toBe(2);
    act(() => tree!.unmount());
    open(DRAFT, wrong);
    expect(texts().filter((t) => t === wrong)).toHaveLength(1);
  });

  it("is headed by the channel's name over Edit, and the stored one once cleared", () => {
    const head = () =>
      tree!.root
        .findAll((n) => (n.type as unknown) === "Text")
        .slice(0, 2)
        .map((n) => n.props.children);
    open();
    expect(head()).toEqual([DRAFT.name, "Edit"]);
    act(() => tree!.root.findByType(SetupField).props.onChangeText("  "));
    expect(head()).toEqual([DRAFT.name, "Edit"]);
    act(() => tree!.root.findByType(SetupField).props.onChangeText("Oaters"));
    expect(head()).toEqual(["Oaters", "Edit"]);
  });

  it("turns the order and the caps, and saves what they say", () => {
    const calls = open();
    expect(labels()).toEqual([
      "Play order: Shuffle",
      "Episodes in a row: 3",
      "Films of a collection in a row: 1",
      "Family channel: Off",
      "Number: 600",
      "Save",
      "Reshuffle",
      "Delete channel",
    ]);
    press(/^Episodes/);
    press(/^Films/);
    press(/^Play order/);
    // A change not saved hides Reshuffle.
    expect(labels()).not.toContain("Reshuffle");
    press("Save");
    expect(calls.onSave).toHaveBeenCalledWith({
      ...DRAFT,
      order: "rotation",
      seriesCap: 4,
      filmCap: 2,
    });
    press(/^Play order/);
    expect(labels()).toEqual([
      "Play order: In order",
      "Family channel: Off",
      "Number: 600",
      "Save",
      "Delete channel",
    ]);
  });

  it("steps the order, caps and number with Left and Right, stopping at the ends", () => {
    open();
    const turn = (label: RegExp, by: -1 | 1) =>
      act(() =>
        tree!.root
          .findAllByType(TurnRow)
          .find((r) => label.test(r.props.label))!
          .props.onTurn(by),
      );
    turn(/^Play order/, -1);
    turn(/^Episodes/, -1);
    turn(/^Episodes/, -1);
    turn(/^Episodes/, -1);
    turn(/^Films/, -1);
    turn(/^Number/, -1);
    expect(labels()).toEqual(
      expect.arrayContaining([
        "Play order: Shuffle",
        "Episodes in a row: 1",
        "Films of a collection in a row: 1",
        "Number: 600",
      ]),
    );
    turn(/^Number/, 1);
    turn(/^Number/, 1);
    expect(labels()).toContain("Number: 601");
  });

  it("gives caps with no limit their defaults on Right, not on Left", () => {
    // A copied channel's uncapped Shuffle, which shows as No limit.
    open({
      ...DRAFT,
      seriesCap: null,
      filmCap: null,
      kept: [{ kind: "noCaps" }],
    });
    const turn = (by: -1 | 1) =>
      act(() =>
        tree!.root
          .findAllByType(TurnRow)
          .find((r) => r.props.label.startsWith("Episodes"))!
          .props.onTurn(by),
      );
    turn(-1);
    expect(labels()).toContain("Episodes in a row: No limit");
    turn(1);
    expect(labels()).toContain("Episodes in a row: 3");
    expect(labels()).toContain("Films of a collection in a row: 1");
  });

  it("counts a new number as a change to save", () => {
    const calls = open();
    press("Number: 600");
    expect(labels()).not.toContain("Reshuffle");
    press("Save");
    expect(calls.onSave).toHaveBeenCalledWith({
      ...DRAFT,
      number: 601,
      numberChosen: true,
    });
  });

  it("leaves the number alone with no other to take", () => {
    open(DRAFT, null, [600]);
    press("Number: 600");
    expect(labels()).toContain("Reshuffle");
    act(() => tree!.unmount());
    open({ ...DRAFT, number: null }, null, []);
    press("Number: None free");
    expect(labels()).toContain("Number: None free");
  });

  it("asks over the sheet, which stays drawn and covered", () => {
    open();
    const sheet = tree!.root.findByType(ScrollView).instance;
    const covered = () => tree!.root.findByType("Covered" as never).props.value;
    expect(covered()).toBe(false);
    press("Delete channel");
    expect(tree!.root.findByType(ScrollView).instance).toBe(sheet);
    expect(covered()).toBe(true);
    press("Cancel");
    expect(covered()).toBe(false);
    press("Family channel: Off");
    press("Family channel: On");
    expect(asked()).toEqual(["Turn off", "Keep it on"]);
    expect(covered()).toBe(true);
  });

  it("lists what a copy kept, and replaces it with the screen's settings", () => {
    const calls = open({
      ...DRAFT,
      order: null,
      kept: [{ kind: "order", mode: "curated" }, { kind: "filler" }],
    });
    const said = () => JSON.stringify(tree!.toJSON());
    expect(said()).toContain("Kept from the channel this was copied from");
    expect(said()).toContain("Order: programmed");
    press("Use the settings on this screen instead");
    expect(said()).not.toContain("Order: programmed");
    // What has no control stays, with no row to replace it.
    expect(said()).toContain("Filler");
    expect(labels()).not.toContain("Use the settings on this screen instead");
    press("Save");
    expect(calls.onSave).toHaveBeenCalledWith(
      expect.objectContaining({ order: "shuffle", seriesCap: 3, filmCap: 1 }),
    );
  });

  it("names a kept order, and goes round from ten", () => {
    open({
      ...DRAFT,
      order: null,
      kept: [{ kind: "order", mode: "chronological" }],
    });
    expect(labels()[0]).toBe("Play order: By air date");
    press(/^Play order/);
    expect(labels()[0]).toBe("Play order: Rotation");
    act(() => tree!.unmount());
    open({ ...DRAFT, seriesCap: 10 });
    press(/^Episodes/);
    expect(labels()[1]).toBe("Episodes in a row: 1");
  });

  const UNCAPPED: ChannelDraft = {
    ...DRAFT,
    seriesCap: null,
    filmCap: null,
    kept: [{ kind: "noCaps" }],
    sources: [{ kind: "genre", key: "Western", label: "Western" }],
  };

  it.each([/^Episodes/, /^Films/])(
    "gives both caps on the first turn from No limit (%s), so it saves",
    (row) => {
      const calls = open(UNCAPPED);
      expect(labels()[1]).toBe("Episodes in a row: No limit");
      press(row);
      press("Save");
      const sent: ChannelDraft = calls.onSave.mock.calls[0][0];
      expect(sent).toMatchObject({ seriesCap: 3, filmCap: 1 });
      expect(draftProblem(UNCAPPED)).toBeNull();
      expect(draftProblem(sent)).toBeNull();
    },
  );

  it("fills the other cap after Rotation shows the defaults", () => {
    const calls = open(UNCAPPED);
    press(/^Play order/);
    press(/^Films/);
    press("Save");
    const sent: ChannelDraft = calls.onSave.mock.calls[0][0];
    expect(sent).toMatchObject({ seriesCap: 3, filmCap: 2 });
    expect(draftProblem(sent)).toBeNull();
  });

  it("is not dirty once turned back, and ignores Back while it saves", () => {
    const calls = open();
    press(/^Play order/);
    press(/^Play order/);
    press(/^Play order/);
    expect(labels()).toContain("Reshuffle");
    act(() => tree!.unmount());
    const saving = open({ ...DRAFT }, "Saving…");
    act(() => void mockBack!());
    expect(saving.onBack).not.toHaveBeenCalled();
    expect(calls.onBack).not.toHaveBeenCalled();
  });

  it("opens the Sources page, keeps what is ticked, and saves it", () => {
    const calls = {
      onSave: jest.fn(),
      onReshuffle: jest.fn(),
      onDelete: jest.fn(),
      onBack: jest.fn(),
    };
    act(() => {
      tree = create(
        <EditChannelScreen
          numbers={() => []}
          draft={DRAFT}
          library={{} as never}
          message={null}
          {...calls}
        />,
      );
    });
    // The row's label names library content, so the log gets a fixed word.
    expect(
      tree!.root
        .findAllByType(SetupButton)
        .find((b) => b.props.label === "Sources: Nothing")!.props.logAs,
    ).toBe("sources");
    press("Sources: Nothing");
    const page = tree!.root.findByType(SourcesScreen);
    act(() => page.props.onChange({ sources: [UNCAPPED.sources[0]] }));
    // Back leaves the page, not the channel.
    act(() => void mockBack!());
    expect(calls.onBack).not.toHaveBeenCalled();
    expect(labels()).toContain("Sources: Western");
    expect(labels()).not.toContain("Reshuffle");
    press("Save");
    expect(calls.onSave.mock.calls[0][0].sources).toEqual([
      UNCAPPED.sources[0],
    ]);
  });

  it("keeps what Only include and Leave out set, and saves both", () => {
    const calls = { onSave: jest.fn(), onBack: jest.fn() };
    act(() => {
      tree = create(
        <EditChannelScreen
          numbers={() => []}
          draft={DRAFT}
          library={{} as never}
          message={null}
          onReshuffle={jest.fn()}
          onDelete={jest.fn()}
          {...calls}
        />,
      );
    });
    press("Only include");
    // The Sources page, with Only include open.
    const narrow = tree!.root.findByType(SourcesScreen);
    expect(narrow.props.narrowOpen).toBe(true);
    const filters = { ...DRAFT.filters, yearFrom: 1980, yearTo: 1989 };
    act(() => narrow.props.onChange({ filters }));
    act(() => void mockBack!());
    expect(labels()).toContain("Only include");
    expect(labels().join()).not.toContain("Leave out");
    // Unsaved, so Back asks first.
    act(() => void mockBack!());
    expect(labels()).toContain("Keep editing");
    press("Keep editing");
    press(/^Sources/);
    const page = tree!.root.findByType(SourcesScreen);
    expect(page.props.narrowOpen).toBe(false);
    act(() => page.props.onChange({ leaveOut: [UNCAPPED.sources[0]] }));
    act(() => page.props.onDone());
    press("Save");
    expect(calls.onSave.mock.calls[0][0]).toMatchObject({
      filters,
      leaveOut: [UNCAPPED.sources[0]],
      sources: DRAFT.sources,
    });
  });

  it("starts on the play order", () => {
    act(() => {
      tree = create(
        <EditChannelScreen
          numbers={() => []}
          draft={DRAFT}
          library={{} as never}
          message={null}
          onSave={jest.fn()}
          onReshuffle={jest.fn()}
          onDelete={jest.fn()}
          onBack={jest.fn()}
        />,
      );
    });
    expect(
      tree!.root
        .findAllByType(SetupButton)
        .filter((b) => b.props.preferred === true)
        .map((b) => b.props.label),
    ).toEqual(["Play order: Shuffle"]);
  });

  it("asks before leaving an unsaved leave-out", () => {
    act(() => {
      tree = create(
        <EditChannelScreen
          numbers={() => []}
          draft={DRAFT}
          library={{} as never}
          message={null}
          onSave={jest.fn()}
          onReshuffle={jest.fn()}
          onDelete={jest.fn()}
          onBack={jest.fn()}
        />,
      );
    });
    press(/^Sources/);
    const page = tree!.root.findByType(SourcesScreen);
    act(() => page.props.onChange({ leaveOut: [UNCAPPED.sources[0]] }));
    act(() => page.props.onDone());
    act(() => void mockBack!());
    expect(labels()).toContain("Keep editing");
  });

  it("closes the family question on Back, and counts a new tier as a change", () => {
    const calls = open();
    press("Family channel: Off");
    expect(labels()).not.toContain("Reshuffle");
    press("Family channel: On");
    act(() => void mockBack!());
    expect(labels()).toContain("Family channel: On");
    act(() => void mockBack!());
    expect(labels()).toContain("Keep editing");
    expect(calls.onBack).not.toHaveBeenCalled();
  });

  it("asks before Delete; Cancel and Back keep the channel", () => {
    const calls = open();
    press("Delete channel");
    expect(asked()).toEqual(["Delete", "Cancel"]);
    press("Cancel");
    press("Delete channel");
    act(() => void mockBack!());
    expect(labels()).toContain("Delete channel");
    expect(calls.onBack).not.toHaveBeenCalled();
    expect(calls.onDelete).not.toHaveBeenCalled();
    press("Delete channel");
    press("Delete");
    expect(calls.onDelete).toHaveBeenCalledTimes(1);
  });

  it("leaves at once with nothing changed, else asks", () => {
    const calls = open();
    act(() => void mockBack!());
    expect(calls.onBack).toHaveBeenCalledTimes(1);
    press(/^Play order/);
    act(() => void mockBack!());
    expect(asked()).toEqual(["Leave", "Keep editing"]);
    press("Leave");
    expect(calls.onBack).toHaveBeenCalledTimes(2);
    expect(calls.onSave).not.toHaveBeenCalled();
  });

  it("saves nothing when nothing was turned, and leaves (#768)", () => {
    const calls = open();
    press("Save");
    expect(calls.onBack).toHaveBeenCalledTimes(1);
    expect(calls.onSave).not.toHaveBeenCalled();
  });

  it("comes back to Delete channel from its question, by Cancel", () => {
    open();
    const preferred = () =>
      tree!.root
        .findAllByType(SetupButton)
        .filter((b) => b.props.preferred)
        .map((b) => b.props.label);
    press("Delete channel");
    press("Cancel");
    expect(preferred()).toEqual(["Delete channel"]);
  });

  it("says under the order row what the order does, and nothing for a kept one", () => {
    open();
    const said = () => JSON.stringify(tree!.toJSON());
    expect(said()).toContain("No show plays more episodes in a row");
    press("Play order: Shuffle");
    expect(said()).toContain("take turns, each keeping its place");
    act(() => tree!.unmount());
    open({
      ...DRAFT,
      order: null,
      kept: [{ kind: "order", mode: "curated" }],
    });
    expect(said()).not.toContain("No show plays");
  });
});
