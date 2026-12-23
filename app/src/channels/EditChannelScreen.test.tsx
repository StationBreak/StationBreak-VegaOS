// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The sheet of a channel of the viewer's own: the value rows turn, and Delete and leaving unsaved ask first.

import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { ChannelDraft } from "@stationbreak/core";
import { SetupButton } from "../setup/SetupFrame";
import { EditChannelScreen } from "./EditChannelScreen";

let mockBack: (() => boolean) | null = null;
jest.mock("../stan/openingGate", () => ({
  addBackListener: (listener: () => boolean) => {
    mockBack = listener;
    return { remove: () => undefined };
  },
}));
jest.mock("../setup/SetupFrame", () => ({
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
  const open = (draft = DRAFT) => {
    const calls = {
      onSave: jest.fn(),
      onReshuffle: jest.fn(),
      onDelete: jest.fn(),
      onBack: jest.fn(),
    };
    act(() => {
      tree = create(
        <EditChannelScreen draft={draft} message={null} {...calls} />,
      );
    });
    return calls;
  };

  it("turns the order and the caps, and saves what they say", () => {
    const calls = open();
    expect(labels()).toEqual([
      "Play order: Shuffle",
      "Episodes in a row: 3",
      "Films of a collection in a row: 1",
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
      "Save",
      "Delete channel",
    ]);
  });

  it("names a kept order, and goes round from ten", () => {
    open({
      ...DRAFT,
      order: null,
      kept: [{ kind: "order", mode: "chronological" }],
    });
    expect(labels()[0]).toBe("Play order: By air date");
    press(/^Play order/);
    expect(labels()[0]).toBe("Play order: Shuffle");
    act(() => tree!.unmount());
    open({ ...DRAFT, seriesCap: 10 });
    press(/^Episodes/);
    expect(labels()[1]).toBe("Episodes in a row: 1");
  });

  it("asks before Delete; Cancel and Back keep the channel", () => {
    const calls = open();
    press("Delete channel");
    expect(labels()).toEqual(["Cancel", "Delete"]);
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
    expect(labels()).toEqual(["Keep editing", "Leave"]);
    press("Leave");
    expect(calls.onBack).toHaveBeenCalledTimes(2);
    expect(calls.onSave).not.toHaveBeenCalled();
  });
});
