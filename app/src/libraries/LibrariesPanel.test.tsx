// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// Settings, Libraries (Fire `LibrariesSettingsScreen`, `LibrariesDestination`, `LibrariesSpeech`): the flows through the real choices,
// with the server and the change faked. Synthetic data only.

import React from "react";
import { BackHandler } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { Library, ServerResult } from "@stationbreak/core";
import { SET_COLORS } from "../layout/setTheme";
import { safeInsets } from "../layout/screenFit";
import { pictureRect } from "../layout/pictureRect";
import { scaleFor } from "../layout/designScale";
import { FIT_CASES, flatStyle, TEST_WINDOW, withFit } from "../layout/testing";
import { LibrariesPanel } from "./LibrariesPanel";
import { LibraryChoices, type ChangeResult } from "./libraryChoices";

let mockKey: (event: {
  eventType: string;
  eventKeyAction: number;
}) => void = () => undefined;
jest.mock("@amazon-devices/react-native-kepler", () => ({
  useTVEventHandler: (h: typeof mockKey) => {
    mockKey = h;
  },
}));

// The list is the library's: here it draws every item through the panel's own `renderItem`, so the rows themselves are looked at.
// The list's measurements: rows 100 px apart (the 4 px gap inside each cell but the last), scrolled to `mockOffset`.
let mockOffset = 0;
let mockRowHeights = [100, 100, 100];
const mockScrollToOffset = jest.fn((to: { offset: number }) => {
  mockOffset = to.offset;
});
let mockListProps: {
  onContentSizeChange?: () => void;
  onLayout?: (e: unknown) => void;
} = {};
jest.mock("@shopify/flash-list", () => {
  const { Fragment, createElement, useImperativeHandle } =
    jest.requireActual("react");
  return {
    FlashList: (props: {
      ref?: unknown;
      onContentSizeChange?: () => void;
      onLayout?: (e: unknown) => void;
      data: readonly unknown[];
      ItemSeparatorComponent?: () => unknown;
      renderItem: (info: { item: unknown; index: number }) => unknown;
    }) => {
      mockListProps = props;
      useImperativeHandle(props.ref, () => ({
        scrollToOffset: mockScrollToOffset,
        getAbsoluteLastScrollOffset: () => mockOffset,
        getFirstItemOffset: () => 0,
        getLayout: (i: number) => ({
          y: mockRowHeights.slice(0, i).reduce((a, b) => a + b, 0),
          height: mockRowHeights[i],
        }),
      }));
      return createElement(
        Fragment,
        null,
        props.data.map((item, index) =>
          createElement(
            Fragment,
            { key: index },
            index > 0 && props.ItemSeparatorComponent
              ? createElement(props.ItemSeparatorComponent)
              : null,
            props.renderItem({ item, index }) as never,
          ),
        ),
      );
    },
  };
});

const A = "a".repeat(32);
const B = "b".repeat(32);
const C = "c".repeat(32);
const lib = (id: string, name: string): Library =>
  ({ id, name, kind: "Movies" }) as unknown as Library;
const LISTED = [lib(A, "Films"), lib(B, "Shows"), lib(C, "Music")];

interface Setup {
  list?: () => Promise<ServerResult<readonly Library[]>>;
  stored?: ReadonlySet<string> | null;
  serverName?: string | null;
  choices?: LibraryChoices;
}
function setup(over: Setup = {}) {
  const changes: {
    ticked: ReadonlySet<string>;
    settle: (r: ChangeResult) => void;
  }[] = [];
  const choices =
    over.choices ??
    new LibraryChoices({
      list: over.list ?? (async () => ({ kind: "ok", value: LISTED })),
      change: (ticked) =>
        new Promise((settle) => changes.push({ ticked, settle })),
      onSessionLost: jest.fn(),
    });
  const onDone = jest.fn();
  const element = (
    <LibrariesPanel
      choices={choices}
      stored={over.stored === undefined ? new Set([A]) : over.stored}
      serverName={over.serverName === undefined ? "Synthetic" : over.serverName}
      onDone={onDone}
    />
  );
  return { choices, changes, onDone, element };
}
async function mount(element: React.ReactElement, fit: string | null = null) {
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(withFit(element, fit));
  });
  return tree;
}
const key = (eventType: string, eventKeyAction = 0) =>
  act(() => mockKey({ eventType, eventKeyAction }));
const texts = (tree: ReactTestRenderer) =>
  tree.root
    .findAll((n) => (n.type as unknown) === "Text")
    .map((n) => [n.props.children].flat().join(""));
const rows = (tree: ReactTestRenderer) =>
  tree.root.findAll(
    (n) => (n.type as unknown) === "View" && n.props.role === "checkbox",
  );
const voice = (tree: ReactTestRenderer) =>
  tree.root.find(
    (n) =>
      (n.type as unknown) === "View" &&
      n.props["aria-live"] === "polite" &&
      n.props.accessible === true,
  );
const focusedRow = (tree: ReactTestRenderer) =>
  rows(tree).findIndex(
    (n) =>
      n.findAll(
        (v) =>
          (v.type as unknown) === "View" && v.props.testID === "set-row-focus",
      ).length > 0,
  );

describe("Settings, Libraries", () => {
  it("sets The set's type: a Jost 22 sp title, 14 sp names and notes, a 13 sp line under a name", async () => {
    const { element, changes } = setup();
    const tree = await mount(element);
    key("down");
    key("select");
    const s = scaleFor(TEST_WINDOW.width);
    const type = (words: string) => {
      const style = flatStyle(
        tree.root.find(
          (n) =>
            (n.type as unknown) === "Text" &&
            [n.props.children].flat().join("") === words,
        ).props.style,
      );
      return [style.fontFamily, style.fontSize];
    };
    expect(type("Libraries")).toEqual(["Jost-Bold", s(44)]);
    expect(type("Signed in to Synthetic")).toEqual([
      "PlusJakartaSans-Medium",
      s(28),
    ]);
    // The focused row's name is ExtraBold, one at rest SemiBold.
    expect(type("Shows")).toEqual(["PlusJakartaSans-ExtraBold", s(28)]);
    expect(type("Films")).toEqual(["PlusJakartaSans-SemiBold", s(28)]);
    expect(type("Saving…")).toEqual(["PlusJakartaSans-Medium", s(26)]);
    await act(async () => changes[0].settle("Saved"));
    expect(type("Saved.")).toEqual(["PlusJakartaSans-Medium", s(28)]);
    act(() => tree.unmount());
  });

  it("is titled Libraries, names the server, and asks while the server answers", async () => {
    const list = jest.fn(() => new Promise<never>(() => undefined));
    const { element } = setup({ list });
    const tree = await mount(element);
    expect(texts(tree)).toEqual([
      "LIBRARY",
      "Libraries",
      "Signed in to Synthetic",
      "Asking the server for its libraries…",
      // The key hints.
      "OK",
      "Change",
      "Back",
      "Library",
    ]);
    act(() => tree.unmount());
  });

  it("sizes a row as Fire's: 36 dp at least, 10 by 6 dp inside, 4 dp apart", async () => {
    const { element } = setup();
    const tree = await mount(element);
    const s = scaleFor(TEST_WINDOW.width);
    const row = flatStyle(rows(tree)[0].props.style);
    expect(row).toMatchObject({
      minHeight: s(72),
      paddingHorizontal: s(20),
      paddingVertical: s(12),
    });
    expect(row.height).toBeUndefined();
    const gaps = tree.root.findAll(
      (n) =>
        (n.type as unknown) === "View" &&
        flatStyle(n.props.style).height === s(8),
    );
    expect(gaps).toHaveLength(2);
    act(() => tree.unmount());
  });

  describe("scrolling, as Fire's keepVisible", () => {
    const gap = scaleFor(TEST_WINDOW.width)(8);
    const resize = (height: number) =>
      act(() =>
        mockListProps.onLayout?.({
          nativeEvent: { layout: { width: 1, height } },
        }),
      );
    async function shown(height: number) {
      mockOffset = 0;
      mockRowHeights = [100, 100, 100];
      const { element } = setup();
      const tree = await mount(element);
      resize(height);
      mockScrollToOffset.mockClear();
      return tree;
    }
    const scrolls = () =>
      mockScrollToOffset.mock.calls.map(([to]) => to.offset);

    it("does not scroll for a move within the view", async () => {
      const tree = await shown(250);
      key("down");
      key("up");
      expect(scrolls()).toEqual([]);
      act(() => tree.unmount());
    });

    it("scrolls by the least that shows a row past either edge", async () => {
      const tree = await shown(150);
      key("down");
      expect(scrolls()).toEqual([200 - gap - 150]);
      key("up");
      expect(scrolls()).toEqual([200 - gap - 150, 0]);
      act(() => tree.unmount());
    });

    it("scrolls again when the focused row grows or the list shrinks", async () => {
      const tree = await shown(200);
      key("down");
      key("down");
      expect(scrolls()).toEqual([300 - 200]);
      mockRowHeights = [100, 100, 140];
      act(() => mockListProps.onContentSizeChange?.());
      expect(scrolls()).toEqual([100, 140]);
      resize(180);
      expect(scrolls()).toEqual([100, 140, 160]);
      act(() => tree.unmount());
    });
  });

  it("lets a long name wrap", async () => {
    const { element } = setup();
    const tree = await mount(element);
    const name = tree.root.find(
      (n) => (n.type as unknown) === "Text" && n.props.children === "Films",
    );
    expect(name.props.numberOfLines).toBeUndefined();
    act(() => tree.unmount());
  });

  it("draws the focus as a set row: one amber rim, nothing grown", async () => {
    const { element } = setup();
    const tree = await mount(element);
    const rims = tree.root.findAll(
      (n) =>
        (n.type as unknown) === "View" &&
        flatStyle(n.props.style).borderColor === SET_COLORS.dark.focusAmber,
    );
    expect(rims).toHaveLength(1);
    for (const row of rows(tree)) {
      expect(flatStyle(row.props.style).transform).toBeUndefined();
    }
    act(() => tree.unmount());
  });

  it("draws Fire's 20 dp tick box, filled with the text colour and marked in the ground's", async () => {
    const { element } = setup();
    const tree = await mount(element);
    const s = scaleFor(TEST_WINDOW.width);
    const [ticked, clear] = rows(tree).map((row) =>
      flatStyle(
        row.find(
          (n) =>
            (n.type as unknown) === "View" &&
            n.props.importantForAccessibility === "no-hide-descendants",
        ).props.style,
      ),
    );
    expect(ticked).toMatchObject({
      width: s(40),
      height: s(40),
      borderWidth: s(3),
      borderRadius: s(6),
      borderColor: SET_COLORS.dark.textPrimary,
      backgroundColor: SET_COLORS.dark.textPrimary,
    });
    expect(clear.backgroundColor).toBe("transparent");
    const mark = rows(tree)[0].find((n) => n.props.d !== undefined);
    expect(mark.props.stroke).toBe(SET_COLORS.dark.chassis);
    act(() => tree.unmount());
  });

  it("names no server when there is none", async () => {
    const { element } = setup({ serverName: null });
    const tree = await mount(element);
    expect(texts(tree).some((t) => t.startsWith("Signed in"))).toBe(false);
    act(() => tree.unmount());
  });

  it("lists the libraries as checkboxes, ticked as stored, each read as its name and its state", async () => {
    const { element } = setup();
    const tree = await mount(element);
    expect(texts(tree)).not.toContain("Asking the server for its libraries…");
    expect(
      rows(tree).map((n) => [
        n.props["aria-label"],
        n.props["aria-checked"],
        n.props.accessibilityValue.text,
      ]),
    ).toEqual([
      ["Films", true, "Selected"],
      ["Shows", false, "Not ticked"],
      ["Music", false, "Not ticked"],
    ]);
    act(() => tree.unmount());
  });

  it("starts on the first row and announces the focus, with its state, as a polite live region", async () => {
    const { element } = setup();
    const tree = await mount(element);
    expect(focusedRow(tree)).toBe(0);
    expect(voice(tree).props["aria-label"]).toBe("Films");
    expect(voice(tree).props.accessibilityValue).toEqual({ text: "Selected" });
    key("down");
    expect(focusedRow(tree)).toBe(1);
    expect(voice(tree).props["aria-label"]).toBe("Shows");
    expect(voice(tree).props.accessibilityValue).toEqual({
      text: "Not ticked",
    });
    act(() => tree.unmount());
  });

  it("Select ticks at once as Saving…, and when stored the row settles and it says Saved.", async () => {
    const { element, changes } = setup();
    const tree = await mount(element);
    key("down");
    key("select");
    expect(rows(tree)[1].props["aria-checked"]).toBe(true);
    expect(rows(tree)[1].props["aria-label"]).toBe("Shows, Saving…");
    expect(texts(tree)).toContain("Saving…");
    expect(changes).toHaveLength(1);
    await act(async () => changes[0].settle("Saved"));
    expect(rows(tree)[1].props["aria-label"]).toBe("Shows");
    expect(texts(tree)).not.toContain("Saving…");
    expect(texts(tree)).toContain("Saved.");
    act(() => tree.unmount());
  });

  it("Select on a ticked row says Removing… until it is stored; presses meanwhile make one more change", async () => {
    const { element, changes } = setup({ stored: new Set([A, B]) });
    const tree = await mount(element);
    key("select", 1); // the press that opened the panel comes up
    key("select");
    expect(rows(tree)[0].props["aria-label"]).toBe("Films, Removing…");
    key("down");
    key("down");
    key("select");
    expect(changes).toHaveLength(1);
    await act(async () => changes[0].settle("Saved"));
    expect(changes).toHaveLength(2);
    expect(changes[1].ticked).toEqual(new Set([B, C]));
    act(() => tree.unmount());
  });

  it("refuses to untick the last library, says so, and changes nothing", async () => {
    const { element, changes } = setup();
    const tree = await mount(element);
    key("select", 1);
    key("select");
    expect(texts(tree)).toContain("Keep at least one library.");
    expect(rows(tree)[0].props["aria-checked"]).toBe(true);
    expect(changes).toHaveLength(0);
    act(() => tree.unmount());
  });

  it("a change that did not go through puts the row back and says so", async () => {
    const { element, changes } = setup();
    const tree = await mount(element);
    key("down");
    key("select");
    await act(async () => changes[0].settle("Failed"));
    expect(texts(tree)).toContain("Couldn’t change your libraries. Try again.");
    expect(rows(tree)[1].props["aria-checked"]).toBe(false);
    expect(rows(tree)[1].props["aria-label"]).toBe("Shows");
    act(() => tree.unmount());
  });

  it("a library the server isn't showing says so", async () => {
    const { element, changes } = setup();
    const tree = await mount(element);
    key("down");
    key("select");
    await act(async () => changes[0].settle("NotListed"));
    expect(texts(tree)).toContain(
      "The server isn’t showing that library right now.",
    );
    act(() => tree.unmount());
  });

  it("an unreachable server shows the stored choice read-only with the reason, and Select changes nothing", async () => {
    const { element, changes } = setup({
      list: async () => ({
        kind: "failure",
        error: { kind: "Timeout", causes: [] },
      }),
      stored: new Set([A, B]),
    });
    const tree = await mount(element);
    expect(texts(tree)).toContain(
      "Can’t reach the server. These are the libraries this TV uses. You can change them when it’s back.",
    );
    expect(rows(tree).map((n) => n.props["aria-label"])).toEqual([
      "A library this TV uses",
      "A library this TV uses",
    ]);
    key("select");
    expect(changes).toHaveLength(0);
    expect(rows(tree).map((n) => n.props["aria-checked"])).toEqual([
      true,
      true,
    ]);
    act(() => tree.unmount());
  });

  it("a held OK ticks once, and the press that opened the panel ticks nothing", async () => {
    const { element, changes } = setup();
    const tree = await mount(element);
    key("select");
    expect(changes).toHaveLength(0);
    key("select", 1);
    key("down");
    key("select");
    key("select");
    expect(changes).toHaveLength(1);
    act(() => tree.unmount());
  });

  it("Left and Right do nothing, and a key's release is not a press", async () => {
    const { element, changes } = setup();
    const tree = await mount(element);
    key("down");
    key("left");
    key("right");
    key("select", 1);
    key("down", 1);
    expect(focusedRow(tree)).toBe(1);
    expect(changes).toHaveLength(0);
    act(() => tree.unmount());
  });

  it("Back closes once, however often it is pressed, and the app does not exit under it", async () => {
    let back: () => boolean = () => false;
    const spy = jest
      .spyOn(BackHandler, "addEventListener")
      .mockImplementation(((_n: string, h: () => boolean) => {
        back = h;
        return { remove: () => undefined };
      }) as never);
    try {
      const { element, onDone } = setup();
      const tree = await mount(element);
      expect(back()).toBe(true);
      expect(back()).toBe(true);
      expect(onDone).toHaveBeenCalledTimes(1);
      act(() => tree.unmount());
    } finally {
      spy.mockRestore();
    }
  });

  it("opens on the row the last visit closed on", async () => {
    const { element, choices } = setup();
    const first = await mount(element);
    key("down");
    key("down");
    act(() => first.unmount());
    const again = await mount(element);
    expect(focusedRow(again)).toBe(2);
    expect(choices.getState().rows).toHaveLength(3);
    act(() => again.unmount());
  });

  it("a change still out when it closes shows as saving on the next visit", async () => {
    const { element, changes } = setup();
    const first = await mount(element);
    key("down");
    key("select");
    act(() => first.unmount());
    const again = await mount(element);
    expect(rows(again)[1].props["aria-label"]).toBe("Shows, Saving…");
    await act(async () => changes[0].settle("Saved"));
    expect(rows(again)[1].props["aria-label"]).toBe("Shows");
    act(() => again.unmount());
  });
});

describe("Settings, Libraries: where it sits", () => {
  const panelOf = (tree: ReactTestRenderer) =>
    flatStyle(
      tree.root.find(
        (n) => (n.type as unknown) === "View" && n.props.testID === "set-panel",
      ).props.style,
    );

  it("is the set's panel, inside the safe area of the fit, with the picture clear", async () => {
    for (const [stored] of FIT_CASES) {
      const { element } = setup();
      const tree = await mount(element, stored);
      const insets = safeInsets(
        TEST_WINDOW.width,
        TEST_WINDOW.height,
        stored === null ? "safe" : "edge",
      );
      const hole = pictureRect(TEST_WINDOW.width, insets);
      const panel = panelOf(tree);
      expect(panel.paddingLeft).toBe(insets.left);
      expect(panel.paddingTop).toBe(insets.top);
      expect(panel.paddingBottom).toBe(insets.bottom);
      expect(panel.width as number).toBeLessThanOrEqual(hole.left);
      act(() => tree.unmount());
    }
  });

  it("has no opaque background of its own: the live screen paints the page round the picture", async () => {
    const { element } = setup();
    const tree = await mount(element);
    const root = tree.root.findAll(
      (n) =>
        (n.type as unknown) === "View" &&
        flatStyle(n.props.style).position === "absolute" &&
        flatStyle(n.props.style).left === 0 &&
        flatStyle(n.props.style).right === 0,
    );
    expect(root.length).toBeGreaterThan(0);
    for (const n of root) {
      expect(flatStyle(n.props.style).backgroundColor).toBeUndefined();
    }
    act(() => tree.unmount());
  });
});
