// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The Only include page over the synthetic library.

import React from "react";
import { View } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { DraftFilters } from "@stationbreak/core";
import { runEngine } from "../runEngine";
import { SetupButton } from "../setup/SetupFrame";
import { sourceRows } from "./channelSources";
import { ratingTurned, yearsTurned } from "./narrowChoices";
import { NarrowScreen } from "./NarrowScreen";
import { TurnRow } from "./TurnRow";

jest.mock("@amazon-devices/react-native-kepler", () => ({
  TVFocusGuideView: "TVFocusGuideView",
  useTVEventHandler: () => undefined,
}));
jest.mock("../setup/SetupFrame", () => ({
  SetupButton: () => null,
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
    // One row, on the genre the library lost first, so it can be unticked (Fire `genresText`).
    const genre = sourceRows(RUN.library, "genre", "")[0];
    const genres = () => tree!.root.findAllByType(TurnRow)[0];
    expect(genres().props.label).toBe("Genres: Gone (On)");
    expect(genres().props.logAs).toBe("genres");
    act(() => genres().props.onPress());
    expect(onChange).toHaveBeenLastCalledWith({ ...FILTERS, genres: [] });
    act(() => genres().props.onTurn(-1));
    act(() => genres().props.onTurn(1));
    expect(genres().props.label).toBe(`Genres: ${genre.text} (Off)`);
    act(() => genres().props.onPress());
    expect(onChange).toHaveBeenLastCalledWith({
      ...FILTERS,
      genres: ["Gone", genre.source.key],
    });
    act(() => button("Rating limit: G").props.onPress());
    // The next of the kids ladder, not of the grown-up one.
    expect(onChange.mock.lastCall![0].maxRating).toBe("TV-Y7");
  });

  it("stays on a genre when the library comes back with fewer", () => {
    const page = (library: typeof RUN.library) => (
      <NarrowScreen
        library={library}
        filters={FILTERS}
        tier={null}
        onChange={jest.fn()}
        onDone={jest.fn()}
      />
    );
    act(() => {
      tree = create(page(RUN.library));
    });
    const genres = () => tree!.root.findAllByType(TurnRow)[0];
    act(() => genres().props.onTurn(1));
    act(() =>
      tree!.update(
        page({
          ...RUN.library,
          snapshot: { ...RUN.library.snapshot, items: [], series: new Map() },
        }),
      ),
    );
    expect(genres().props.label).toBe("Genres: Gone (On)");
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
