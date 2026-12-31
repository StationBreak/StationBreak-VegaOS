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
  SOURCE_TABS,
  sourceRows,
  sourcesText,
  toggled,
  unlistedRows,
} from "./channelSources";
import { NarrowRows } from "./NarrowRows";
import { SourcesScreen } from "./SourcesScreen";

const NARROW = {
  filters: {
    genres: [],
    yearFrom: null,
    yearTo: null,
    minMinutes: null,
    maxMinutes: null,
    only: null,
    maxRating: null,
  },
  tier: null,
  narrowOpen: false,
  onNarrowOpen: () => undefined,
};

jest.mock("../setup/SetupFrame", () => ({
  SetupButton: () => null,
  SetupRow: () => null,
  SetupField: () => null,
}));
jest.mock("@shopify/flash-list", () => ({
  FlashList: (props: {
    data: readonly unknown[];
    renderItem: (entry: { item: unknown }) => React.JSX.Element;
    ListHeaderComponent: React.ReactElement;
    ListEmptyComponent: React.ReactElement | null;
  }) => [
    <mockReact.Fragment key="head">
      {props.ListHeaderComponent}
    </mockReact.Fragment>,
    props.data.length === 0 ? (
      <mockReact.Fragment key="empty">
        {props.ListEmptyComponent}
      </mockReact.Fragment>
    ) : null,
    ...props.data.map((item, i) => (
      <mockReact.Fragment key={i}>
        {props.renderItem({ item })}
      </mockReact.Fragment>
    )),
  ],
}));
jest.mock("./NarrowRows", () => ({ NarrowRows: () => null }));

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
          {...NARROW}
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
    // A screen reader is told which tab is open (Fire `selected`).
    expect(button("Genres").props.selected).toBe(true);
    expect(button("Tags").props.selected).toBe(false);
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
          {...NARROW}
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

  it("opens on the libraries, named by the server, and ticks one whole", () => {
    const [id] = [...RUN.library.snapshot.libraries];
    const onChange = jest.fn();
    const page = (libraryNames: ReadonlyMap<string, string> | null) => (
      <SourcesScreen
        {...NARROW}
        leaveOut={[]}
        library={{ ...RUN.library, libraryNames }}
        sources={[]}
        onChange={onChange}
        onDone={jest.fn()}
      />
    );
    act(() => {
      tree = create(page(new Map([[id, "Shows"]])));
    });
    act(() => row("Shows, Updates itself").props.onPress());
    expect(onChange).toHaveBeenCalledWith({
      sources: [{ kind: "library", key: id, label: "Shows" }],
    });
    act(() => tree!.update(page(null)));
    expect(JSON.stringify(tree!.toJSON())).toContain(
      "Library names can't be read right now",
    );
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
          {...NARROW}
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
          {...NARROW}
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
    act(() => button("Collections").props.onPress());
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
          {...NARROW}
          library={RUN.library}
          sources={[first.source]}
          leaveOut={[second.source]}
          onChange={onChange}
          onDone={jest.fn()}
        />,
      );
    });
    act(() => button("Genres").props.onPress());
    // Leave out is one of Only include's rows.
    act(() =>
      tree!.update(
        <SourcesScreen
          {...NARROW}
          narrowOpen
          library={RUN.library}
          sources={[first.source]}
          leaveOut={[second.source]}
          onChange={onChange}
          onDone={jest.fn()}
        />,
      ),
    );
    act(() => tree!.root.findByType(NarrowRows).props.onLeaving());
    expect(tree!.root.findByType(NarrowRows).props.leaving).toBe(true);
    // With the rows closed again, the page's heading still says what the ticks mean.
    act(() =>
      tree!.update(
        <SourcesScreen
          {...NARROW}
          library={RUN.library}
          sources={[first.source]}
          leaveOut={[second.source]}
          onChange={onChange}
          onDone={jest.fn()}
        />,
      ),
    );
    expect(
      tree!.root.findAll(
        (n) =>
          (n.type as unknown) === "Text" && n.props.children === "Leave out",
      ),
    ).toHaveLength(1);
    expect(row(`${first.text}, Updates itself`).props.checked).toBe(false);
    expect(row(`${second.text}, Updates itself`).props.checked).toBe(true);
    act(() => row(`${first.text}, Updates itself`).props.onPress());
    expect(onChange).toHaveBeenLastCalledWith({
      leaveOut: [second.source, first.source],
    });
  });

  it("opens Only include's rows at the head of the list, and is left by Next", () => {
    const onNarrowOpen = jest.fn();
    const onChange = jest.fn();
    const onDone = jest.fn();
    const page = (narrowOpen: boolean) => (
      <SourcesScreen
        {...NARROW}
        library={RUN.library}
        sources={[]}
        leaveOut={[]}
        narrowOpen={narrowOpen}
        onNarrowOpen={onNarrowOpen}
        onChange={onChange}
        doneLabel="Next"
        onDone={onDone}
      />
    );
    act(() => {
      tree = create(page(false));
    });
    expect(tree!.root.findAllByType(NarrowRows)).toHaveLength(0);
    expect(button("Libraries").props.preferred).toBe(true);
    // Not among the tabs.
    expect(
      tree!.root
        .findByType(ScrollView)
        .findAllByType(SetupButton)
        .map((b) => b.props.label),
    ).not.toContain("Only include");
    act(() => button("Only include").props.onPress());
    expect(onNarrowOpen).toHaveBeenLastCalledWith(true);
    act(() => tree!.update(page(true)));
    act(() => tree!.root.findByType(NarrowRows).props.onChange(NARROW.filters));
    expect(onChange).toHaveBeenLastCalledWith({ filters: NARROW.filters });
    act(() => button("Only include").props.onPress());
    expect(onNarrowOpen).toHaveBeenLastCalledWith(false);
    // Closed again, the focus comes back to the row that opened them.
    act(() => tree!.update(page(false)));
    expect(button("Only include").props.preferred).toBe(true);
    act(() => button("Next").props.onPress());
    expect(onDone).toHaveBeenCalled();
    expect(button("Done")).toBeUndefined();
  });

  it("ends in its button, dimmed with why while it cannot be left (Fire Footer)", () => {
    const why = "Choose at least one source to continue.";
    act(() => {
      tree = create(
        <SourcesScreen
          {...NARROW}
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
          {...NARROW}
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
    // Every tab is short, the open one too, so the last is not cut off under a step's heading (PR 1053's stick check).
    for (const [, label] of SOURCE_TABS) {
      const tab = tree.root
        .findAllByType(SetupButton)
        .find((b) => b.props.label === label)!;
      expect(tab.props.compact).toBe(true);
    }
    act(() => tree.unmount());
    jest.restoreAllMocks();
  });
});

describe("the Collections tab with no rows", () => {
  it.each([
    [true, "Nothing here yet"],
    [false, "This list can't be read right now"],
  ])("when collections were read: %s, says %s", (collectionsSynced, line) => {
    let tree!: ReactTestRenderer;
    act(() => {
      tree = create(
        <SourcesScreen
          {...NARROW}
          library={{
            ...RUN.library,
            snapshot: {
              ...RUN.library.snapshot,
              collections: new Map(),
              collectionsSynced,
            },
          }}
          sources={[]}
          leaveOut={[]}
          onChange={jest.fn()}
          onDone={jest.fn()}
        />,
      );
    });
    act(() =>
      tree.root
        .findAllByType(SetupButton)
        .find((b) => b.props.label === "Collections")!
        .props.onPress(),
    );
    expect(
      tree.root
        .findAll((n) => (n.type as unknown) === "Text")
        .map((n) => [n.props.children].flat(Infinity).join("")),
    ).toContain(line);
    act(() => tree.unmount());
  });
});
