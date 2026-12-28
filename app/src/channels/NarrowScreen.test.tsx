// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The Only include page over the synthetic library.

import React, * as mockReact from "react";
import { View } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { DraftFilters } from "@stationbreak/core";
import { runEngine } from "../runEngine";
import { SetupButton, SetupRow } from "../setup/SetupFrame";
import { sourceRows } from "./channelSources";
import { ratingTurned, yearsTurned } from "./narrowChoices";
import { NarrowScreen } from "./NarrowScreen";

jest.mock("@amazon-devices/react-native-kepler", () => ({
  TVFocusGuideView: "TVFocusGuideView",
  useTVEventHandler: () => undefined,
}));
jest.mock("../setup/SetupFrame", () => ({
  SetupButton: () => null,
  SetupRow: () => null,
}));
jest.mock("@shopify/flash-list", () => ({
  FlashList: (props: {
    data: readonly unknown[];
    renderItem: (entry: { item: unknown }) => React.JSX.Element;
  }) =>
    props.data.map((item, i) => (
      <mockReact.Fragment key={i}>
        {props.renderItem({ item })}
      </mockReact.Fragment>
    )),
}));

const RUN = runEngine({
  librarySize: 400,
  nowMs: BigInt(Date.UTC(2026, 10, 12, 20, 0, 0)),
  offsetMinutes: 0,
  clock: () => 0,
});

const FILTERS: DraftFilters = {
  genres: ["Gone"],
  yearFrom: null,
  yearTo: null,
  minMinutes: null,
  maxMinutes: null,
  only: null,
  maxRating: "G",
};

describe("NarrowScreen", () => {
  let tree: ReactTestRenderer | null = null;
  afterEach(() => act(() => tree?.unmount()));
  const row = (label: string) =>
    tree!.root.findAllByType(SetupRow).find((r) => r.props.label === label)!;
  const button = (label: string) =>
    tree!.root.findAllByType(SetupButton).find((b) => b.props.label === label)!;

  it("ticks a genre, unticks one the library lost, and keeps a family rating", () => {
    const onChange = jest.fn();
    act(() => {
      tree = create(
        <NarrowScreen
          library={RUN.library}
          filters={FILTERS}
          tier="kids"
          onChange={onChange}
          onDone={jest.fn()}
        />,
      );
    });
    // Left of the picture's hole, so the rows never cross it.
    expect(tree!.root.findAllByType(View)[0].props.style).toMatchObject({
      width: "50%",
    });
    const genre = sourceRows(RUN.library, "genre", "")[0];
    expect(row(genre.text).props.checked).toBe(false);
    act(() => row(genre.text).props.onPress());
    expect(onChange).toHaveBeenLastCalledWith({
      ...FILTERS,
      genres: ["Gone", genre.source.key],
    });
    act(() => row("Gone").props.onPress());
    expect(onChange).toHaveBeenLastCalledWith({ ...FILTERS, genres: [] });
    act(() => button("Rating limit: G").props.onPress());
    // The next of the kids ladder, not of the grown-up one.
    expect(onChange.mock.lastCall![0].maxRating).toBe("TV-Y7");
  });

  it("steps a value with Left and Right without going round", () => {
    const last = { ...FILTERS, yearFrom: 2020, yearTo: 2029 };
    expect(yearsTurned(last, 1)).toEqual(last);
    expect(yearsTurned(FILTERS, -1)).toEqual(FILTERS);
    expect(yearsTurned(FILTERS, 1).yearFrom).toBe(1920);
    // Left never reaches "no ceiling", and Right stops at it.
    const any = { ...FILTERS, maxRating: null };
    expect(ratingTurned(any, null, 1).maxRating).toBeNull();
    expect(ratingTurned(any, null, -1).maxRating).not.toBeNull();
    expect(ratingTurned(FILTERS, null, -1).maxRating).not.toBeNull();
  });
});
