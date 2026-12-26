// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The Sources page over the synthetic library.

import React, * as mockReact from "react";
import * as ReactNative from "react-native";
import { ScrollView, StyleSheet, View } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { DraftSource } from "@stationbreak/core";
import { runEngine } from "../runEngine";
import { SetupButton, SetupField, SetupRow } from "../setup/SetupFrame";
import {
  sameSource,
  sourceRows,
  sourcesText,
  toggled,
  unlistedRows,
} from "./channelSources";
import { SourcesScreen } from "./SourcesScreen";

jest.mock("../setup/SetupFrame", () => ({
  SetupButton: () => null,
  SetupRow: () => null,
  SetupField: () => null,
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

const genre = (key: string): DraftSource => ({
  kind: "genre",
  key,
  label: key,
});

describe("the sources as data", () => {
  it("lists a tab from the library, and finds a title only with two letters", () => {
    const genres = sourceRows(RUN.library, "genre", "");
    expect(genres.length).toBeGreaterThan(0);
    expect(genres.every((r) => r.source.kind === "genre")).toBe(true);
    expect(sourceRows(RUN.library, "title", "a")).toEqual([]);
    // The synthetic snapshot holds no titles, so give two of its films one.
    const named = {
      ...RUN.library,
      snapshot: {
        ...RUN.library.snapshot,
        items: RUN.library.snapshot.items
          .filter((i) => i.item.kind === "Movie")
          .slice(0, 2)
          .map((i, n) => ({ ...i, name: `Zorro ${n + 1}` })),
      },
    };
    expect(
      sourceRows(named, "title", "zor").map((r) => r.source),
    ).toMatchObject([
      { kind: "pick", label: "Zorro 1" },
      { kind: "pick", label: "Zorro 2" },
    ]);
  });

  it("ticks and unticks, a genre in any ASCII case", () => {
    expect(sameSource(genre("Western"), genre("western"))).toBe(true);
    expect(toggled([genre("western")], genre("Western"))).toEqual([]);
    expect(toggled([], genre("Western"))).toEqual([genre("Western")]);
  });

  it("names the sources, or counts them when too long for the row", () => {
    expect(sourcesText([genre("A"), genre("B")])).toBe("A, B");
    expect(sourcesText(Array.from({ length: 40 }, () => genre("Long")))).toBe(
      "40 sources",
    );
  });
});

describe("SourcesScreen", () => {
  let tree: ReactTestRenderer | null = null;
  afterEach(() => act(() => tree?.unmount()));
  const row = (label: string) =>
    tree!.root.findAllByType(SetupRow).find((r) => r.props.label === label)!;
  const button = (label: string) =>
    tree!.root.findAllByType(SetupButton).find((b) => b.props.label === label)!;

  it("ticks a row of the open tab and offers a search on the title tab", () => {
    const first = sourceRows(RUN.library, "genre", "")[0];
    const onChange = jest.fn();
    act(() => {
      tree = create(
        <SourcesScreen
          library={RUN.library}
          leaveOut={[]}
          sources={[first.source]}
          onChange={onChange}
          onDone={jest.fn()}
        />,
      );
    });
    // Left of the picture's hole, so the rows never cross it.
    expect(tree!.root.findAllByType(View)[0].props.style).toMatchObject({
      width: "50%",
    });
    act(() => button("Genres").props.onPress());
    expect(row(`${first.text}, Updates itself`).props.checked).toBe(true);
    act(() => row(`${first.text}, Updates itself`).props.onPress());
    expect(onChange).toHaveBeenCalledWith({ sources: [] });
    expect(tree!.root.findAllByType(SetupField)).toHaveLength(0);
    act(() => button("Choose shows and films").props.onPress());
    expect(tree!.root.findAllByType(SetupField)).toHaveLength(1);
  });

  it("lists what is typed, shows as shows, and a ticked library to untick", () => {
    const named = {
      ...RUN.library,
      snapshot: {
        ...RUN.library.snapshot,
        series: new Map(
          [...RUN.library.snapshot.series]
            .slice(0, 1)
            .map(([id, series]) => [id, { ...series, name: "Zorro" }]),
        ),
      },
    };
    const library: DraftSource = { kind: "library", key: "L1", label: "Kids" };
    const onChange = jest.fn();
    act(() => {
      tree = create(
        <SourcesScreen
          leaveOut={[]}
          library={named}
          sources={[library]}
          onChange={onChange}
          onDone={jest.fn()}
        />,
      );
    });
    act(() => row("Kids, Updates itself").props.onPress());
    expect(onChange).toHaveBeenLastCalledWith({ sources: [] });
    act(() => button("Choose shows and films").props.onPress());
    act(() => tree!.root.findByType(SetupField).props.onChangeText("zor"));
    const hit = row("Zorro, Updates itself");
    expect(hit.props.checked).toBe(false);
    act(() => hit.props.onPress());
    expect(onChange).toHaveBeenLastCalledWith({
      sources: [
        library,
        expect.objectContaining({ kind: "show", label: "Zorro" }),
      ],
    });
  });

  it("does not say a single film updates itself", () => {
    const films = {
      ...RUN.library,
      snapshot: {
        ...RUN.library.snapshot,
        items: RUN.library.snapshot.items
          .filter((i) => i.item.kind === "Movie")
          .slice(0, 1)
          .map((i) => ({ ...i, name: "Zorro" })),
      },
    };
    act(() => {
      tree = create(
        <SourcesScreen
          leaveOut={[]}
          library={films}
          sources={[]}
          onChange={jest.fn()}
          onDone={jest.fn()}
        />,
      );
    });
    act(() => button("Choose shows and films").props.onPress());
    act(() => tree!.root.findByType(SetupField).props.onChangeText("zor"));
    expect(row("Zorro")).toBeDefined();
  });

  it("lists what the library no longer does on its tab, so it can be unticked", () => {
    const onChange = jest.fn();
    const gone: DraftSource = {
      kind: "collection",
      key: "f".repeat(32),
      label: "f".repeat(32),
    };
    const film: DraftSource = {
      kind: "pick",
      key: "e".repeat(32),
      label: "e".repeat(32),
    };
    // As an edit's draft has a library: a run holds no library names.
    const whole: DraftSource = {
      kind: "library",
      key: "d".repeat(32),
      label: "d".repeat(32),
    };
    expect(sourcesText([whole])).toBe("A whole library");
    const held = [gone, genre("Gone genre"), film];
    expect(sourcesText(held)).toBe(
      "An unnamed collection, Gone genre, An unnamed film",
    );
    act(() => {
      tree = create(
        <SourcesScreen
          library={RUN.library}
          leaveOut={[]}
          sources={held}
          onChange={onChange}
          onDone={jest.fn()}
        />,
      );
    });
    // A genre the library still lists is there once, though the channel holds it too.
    const listed = sourceRows(RUN.library, "genre", "")[0];
    expect(
      unlistedRows([listed.source], sourceRows(RUN.library, "genre", "")),
    ).toEqual([]);
    // Never the ID.
    expect(row("An unnamed collection, Updates itself").props.checked).toBe(
      true,
    );
    act(() => row("An unnamed collection, Updates itself").props.onPress());
    expect(onChange).toHaveBeenLastCalledWith({ sources: [held[1], film] });
    act(() => button("Genres").props.onPress());
    act(() => row("Gone genre, Updates itself").props.onPress());
    expect(onChange).toHaveBeenLastCalledWith({ sources: [gone, film] });
    act(() => button("Choose shows and films").props.onPress());
    act(() => row("An unnamed film").props.onPress());
    expect(onChange).toHaveBeenLastCalledWith({ sources: [gone, held[1]] });
  });

  it("ticks what is left out once Leave out is on, and keeps the sources apart", () => {
    const [first, second] = sourceRows(RUN.library, "genre", "");
    const onChange = jest.fn();
    act(() => {
      tree = create(
        <SourcesScreen
          library={RUN.library}
          sources={[first.source]}
          leaveOut={[second.source]}
          onChange={onChange}
          onDone={jest.fn()}
        />,
      );
    });
    act(() => button("Genres").props.onPress());
    act(() => button("Leave out: Off").props.onPress());
    expect(button("Leave out: On")).toBeDefined();
    expect(row(`${first.text}, Updates itself`).props.checked).toBe(false);
    expect(row(`${second.text}, Updates itself`).props.checked).toBe(true);
    act(() => row(`${first.text}, Updates itself`).props.onPress());
    expect(onChange).toHaveBeenLastCalledWith({
      leaveOut: [second.source, first.source],
    });
  });

  it("is a step with Only include and Next where the page makes a new channel", () => {
    const onNarrow = jest.fn();
    const onDone = jest.fn();
    act(() => {
      tree = create(
        <SourcesScreen
          library={RUN.library}
          sources={[]}
          leaveOut={[]}
          onChange={jest.fn()}
          onNarrow={onNarrow}
          doneLabel="Next"
          onDone={onDone}
        />,
      );
    });
    // After the tabs and Leave out, at the head of the list (Fire `linesOf`).
    const labels = tree!.root
      .findAllByType(SetupButton)
      .map((b) => b.props.label);
    expect(labels.indexOf("Only include")).toBe(
      labels.indexOf("Leave out: Off") + 1,
    );
    expect(
      tree!.root
        .findByType(ScrollView)
        .findAllByType(SetupButton)
        .map((b) => b.props.label),
    ).not.toContain("Only include");
    act(() => button("Only include").props.onPress());
    act(() => button("Next").props.onPress());
    expect(onNarrow).toHaveBeenCalled();
    expect(onDone).toHaveBeenCalled();
    expect(button("Done")).toBeUndefined();
  });

  it("ends in its button, dimmed with why while it cannot be left (Fire Footer)", () => {
    const why = "Choose at least one source to continue.";
    act(() => {
      tree = create(
        <SourcesScreen
          library={RUN.library}
          sources={[]}
          leaveOut={[]}
          onChange={jest.fn()}
          onDone={jest.fn()}
          doneLabel="Next"
          blocked={why}
        >
          <ReactNative.Text>Preview</ReactNative.Text>
        </SourcesScreen>,
      );
    });
    expect(button("Next").props).toMatchObject({ disabled: true, hint: why });
    // After the tabs and the list, what the page is given, the button and why it waits.
    expect(tree!.root.findAllByType(SetupButton).at(-1)).toBe(button("Next"));
    const said = JSON.stringify(tree!.toJSON());
    expect(said.indexOf("Preview")).toBeGreaterThan(said.indexOf("Sources"));
    expect(said.indexOf(why)).toBeGreaterThan(said.indexOf("Preview"));
  });
});

describe("the Sources page on a TV 960 wide", () => {
  it("leaves the list more room than the tabs, which scroll", () => {
    jest
      .spyOn(ReactNative, "useWindowDimensions")
      .mockReturnValue({ width: 960, height: 540, scale: 2, fontScale: 1 });
    let tree!: ReactTestRenderer;
    act(() => {
      tree = create(
        <SourcesScreen
          library={RUN.library}
          sources={[]}
          leaveOut={[]}
          onChange={jest.fn()}
          onDone={jest.fn()}
        />,
      );
    });
    const tabs = StyleSheet.flatten(
      tree.root.findByType(ScrollView).props.style,
    ) as { width: number };
    // Half the screen, less a safe area of 48 a side and the gap between the columns.
    expect(960 / 2 - 48 - 16 - tabs.width).toBeGreaterThan(tabs.width);
    act(() => tree.unmount());
    jest.restoreAllMocks();
  });
});
