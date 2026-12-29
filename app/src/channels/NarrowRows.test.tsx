// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// Only include's rows over the synthetic library.

import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { DraftFilters } from "@stationbreak/core";
import { runEngine } from "../runEngine";
import { SetupButton } from "../setup/SetupFrame";
import { sourceRows } from "./channelSources";
import {
  onlyTurned,
  ratingTurned,
  runtimeTurned,
  yearsTurned,
} from "./narrowChoices";
import { NarrowRows } from "./NarrowRows";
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

describe("NarrowRows", () => {
  let tree: ReactTestRenderer | null = null;
  afterEach(() => act(() => tree?.unmount()));
  const button = (label: string) =>
    tree!.root.findAllByType(SetupButton).find((b) => b.props.label === label)!;

  it("ticks a genre, unticks one the library lost, and keeps a family rating", () => {
    const onChange = jest.fn();
    act(() => {
      tree = create(
        <NarrowRows
          library={RUN.library}
          filters={FILTERS}
          tier="kids"
          onChange={onChange}
          leaving={false}
          onLeaving={jest.fn()}
        />,
      );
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

  it("says whether it is leaving out, and turns that", () => {
    const onLeaving = jest.fn();
    const page = (leaving: boolean) => (
      <NarrowRows
        library={RUN.library}
        filters={FILTERS}
        tier={null}
        onChange={jest.fn()}
        leaving={leaving}
        onLeaving={onLeaving}
      />
    );
    act(() => {
      tree = create(page(false));
    });
    act(() => button("Leave out: Off").props.onPress());
    expect(onLeaving).toHaveBeenCalled();
    act(() => tree!.update(page(true)));
    expect(button("Leave out: On")).toBeDefined();
  });

  it("stays on a genre when the library comes back with fewer", () => {
    const page = (library: typeof RUN.library) => (
      <NarrowRows
        library={library}
        filters={FILTERS}
        tier={null}
        onChange={jest.fn()}
        leaving={false}
        onLeaving={jest.fn()}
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

  it("turns each value row with OK, and with Left and Right", () => {
    const onChange = jest.fn();
    const filters = { ...FILTERS, maxRating: null };
    act(() => {
      tree = create(
        <NarrowRows
          library={RUN.library}
          filters={filters}
          tier={null}
          onChange={onChange}
          leaving={false}
          onLeaving={jest.fn()}
        />,
      );
    });
    const [, ...rows] = tree!.root.findAllByType(TurnRow);
    const turned = [
      yearsTurned,
      runtimeTurned,
      onlyTurned,
      (f: DraftFilters, by?: -1 | 1) => ratingTurned(f, null, by),
    ];
    expect(rows).toHaveLength(turned.length);
    rows.forEach((row, i) => {
      for (const by of [undefined, -1, 1] as const) {
        act(() => (by ? row.props.onTurn(by) : row.props.onPress()));
        expect(onChange).toHaveBeenLastCalledWith(turned[i](filters, by));
      }
    });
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
