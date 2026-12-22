import React from "react";
import * as ReactNative from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { LineupResult } from "../data/lineupSource";
import { ChannelsRoute } from "./ChannelsRoute";
import { STORE_CALL_LIMIT_MS, type ChoicesKeeper } from "./choicesWriter";
import { dpUnit } from "../layout/designScale";
import { safeInsets } from "../layout/screenFit";
import { pictureRect } from "../layout/pictureRect";
import { FIT_CASES, flatStyle, TEST_WINDOW, withFit } from "../layout/testing";
import { runEngine } from "../runEngine";

// The Channels screen (the manage view) keeps its title, its list and its note lines to the safe area of the viewer's screen fit (S3b).
// Synthetic data.

jest.mock(
  "@amazon-devices/react-native-kepler",
  () => ({ useTVEventHandler: () => undefined }),
  { virtual: true },
);
// The screen's own note line (a refused edit's words) needs a key press to appear; the opening state is given one instead.
let mockMessage = "";
jest.mock("./channelsModel", () => {
  const actual = jest.requireActual("./channelsModel");
  return {
    ...actual,
    openChannels: (...args: unknown[]) => ({
      ...actual.openChannels(...args),
      message: mockMessage,
    }),
  };
});
// The list is the library's; its props are all the test reads.
jest.mock("@shopify/flash-list", () => ({ FlashList: () => null }));

const RUN = runEngine({
  librarySize: 400,
  nowMs: BigInt(Date.UTC(2026, 10, 12, 20, 0, 0)),
  offsetMinutes: 0,
  clock: () => 0,
}) as unknown as LineupResult;
const KEEPER: ChoicesKeeper = {
  read: () => Promise.resolve([]),
  write: () => Promise.resolve(true),
  forget: () => Promise.resolve(true),
};
// A read that never answers: the screen opens on no choices and says so (a note line under the title).
const SLOW: ChoicesKeeper = {
  ...KEEPER,
  read: () => new Promise(() => undefined),
};
// The screen's own scale (it has its own `scaleFor`, a round of width over 1920).
const scaleOf = (width: number) => (px: number) =>
  Math.round((px * width) / 1920);

beforeEach(() => {
  jest.useFakeTimers();
  mockMessage = "";
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

async function open(
  keeper: ChoicesKeeper,
  stored: string | null,
): Promise<ReactTestRenderer> {
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(
      withFit(
        <ChannelsRoute
          run={RUN}
          store={keeper}
          mustStore={false}
          onDone={jest.fn()}
        />,
        stored,
      ),
    );
  });
  return tree;
}

const listStyle = (tree: ReactTestRenderer) =>
  flatStyle(
    tree.root.find((n) => n.props.contentContainerStyle !== undefined).props
      .contentContainerStyle,
  );
const titleStyle = (tree: ReactTestRenderer, top: number) =>
  flatStyle(
    tree.root.find(
      (n) =>
        (n.type as unknown) === "View" &&
        flatStyle(n.props.style).paddingTop === top,
    ).props.style,
  );

describe("the Channels screen's margins follow the screen fit", () => {
  it("the title keeps to the sides and the top; the list to the sides and, at the bottom, to the larger of its own 24 and the fit's", async () => {
    for (const [stored, share] of FIT_CASES) {
      const tree = await open(KEEPER, stored);
      const insets = safeInsets(
        TEST_WINDOW.width,
        TEST_WINDOW.height,
        stored === null ? "safe" : "edge",
      );
      expect(share).toBeGreaterThan(0);
      const s = scaleOf(TEST_WINDOW.width);
      const content = listStyle(tree);
      // The list is the column left of the picture: the safe margin on its left, a small gap on its right.
      expect([content.paddingLeft, content.paddingRight]).toEqual([
        insets.left,
        s(12),
      ]);
      expect(content.paddingBottom).toBe(Math.max(s(24), insets.bottom));
      const title = titleStyle(tree, insets.top);
      expect([title.paddingLeft, title.paddingRight]).toEqual([
        insets.left,
        s(12),
      ]);
      act(() => tree.unmount());
    }
  });

  it("the title is Fire's titleLarge: 22 sp on a 28 sp line", async () => {
    const tree = await open(KEEPER, null);
    const s = scaleOf(TEST_WINDOW.width);
    const title = flatStyle(
      tree.root.find(
        (n) =>
          (n.type as unknown) === "Text" && n.props.children === "Channels",
      ).props.style,
    );
    expect([title.fontSize, title.lineHeight]).toEqual([s(44), s(56)]);
    expect(title.fontFamily).toBe("Manrope-Regular");
    act(() => tree.unmount());
  });

  it("the note under the title and the status line are Fire's bodyMedium", async () => {
    const s = scaleOf(TEST_WINDOW.width);
    const bodyMedium = [s(28), s(40), 0.2 * dpUnit(TEST_WINDOW.width)];
    const typeOf = (tree: ReactTestRenderer, words: string) => {
      const style = flatStyle(
        tree.root.find(
          (n) =>
            (n.type as unknown) === "Text" &&
            [n.props.children].flat().join("").includes(words),
        ).props.style,
      );
      return [style.fontSize, style.lineHeight, style.letterSpacing];
    };
    mockMessage = "A synthetic status line";
    const tree = await open(SLOW, null);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(STORE_CALL_LIMIT_MS + 1);
    });
    expect(typeOf(tree, "still getting ready")).toEqual(bodyMedium);
    expect(typeOf(tree, mockMessage)).toEqual(bodyMedium);
    act(() => tree.unmount());
  });

  it("the list stays left of the live picture's hole and the page colour leaves the hole itself clear", async () => {
    const tree = await open(KEEPER, null);
    const insets = safeInsets(TEST_WINDOW.width, TEST_WINDOW.height, "safe");
    const hole = pictureRect(TEST_WINDOW.width, insets);
    const grounds = tree.root
      .findAll(
        (n) =>
          (n.type as unknown) === "View" &&
          flatStyle(n.props.style).position === "absolute" &&
          flatStyle(n.props.style).backgroundColor !== undefined,
      )
      .map((n) => flatStyle(n.props.style));
    const list = grounds.find((g) => g.left === 0 && g.width !== undefined);
    expect(list?.width as number).toBeLessThan(hole.left);
    // Nothing of the page colour covers the hole: each rectangle ends before it or starts after it.
    for (const g of grounds) {
      const x0 = g.left as number;
      const x1 = g.right === 0 ? TEST_WINDOW.width : x0 + (g.width as number);
      const y0 = g.top as number;
      const y1 =
        g.bottom === 0 ? TEST_WINDOW.height : y0 + (g.height as number);
      const clear =
        x1 <= hole.left ||
        x0 >= hole.left + hole.width ||
        y1 <= hole.top ||
        y0 >= hole.top + hole.height;
      expect(clear).toBe(true);
    }
    act(() => tree.unmount());
  });

  it("where the window is so short that the fit's bottom margin is under the list's own 24, the 24 stays (Edge never shrinks the list)", async () => {
    const window = { width: 1920, height: 200, scale: 1, fontScale: 1 };
    ReactNative.Dimensions.set({ window, screen: window });
    const tree = await open(KEEPER, null);
    const insets = safeInsets(1920, 200, "safe");
    expect(insets.bottom).toBeLessThan(24);
    expect(listStyle(tree).paddingBottom).toBe(24);
    act(() => tree.unmount());
    const back = { ...TEST_WINDOW, scale: 1, fontScale: 1 };
    ReactNative.Dimensions.set({ window: back, screen: back });
  });

  it("a refused edit's words are a note line under the title, in Fire's bodyMedium, inside the header", async () => {
    mockMessage = "A synthetic status line";
    const tree = await open(KEEPER, null);
    const insets = safeInsets(TEST_WINDOW.width, TEST_WINDOW.height, "safe");
    const header = tree.root.find(
      (n) =>
        (n.type as unknown) === "View" &&
        flatStyle(n.props.style).paddingTop === insets.top,
    );
    const line = header.find(
      (n) =>
        (n.type as unknown) === "Text" &&
        n.props.children === "A synthetic status line",
    );
    const style = flatStyle(line.props.style);
    const sp = scaleOf(TEST_WINDOW.width);
    expect([style.fontSize, style.lineHeight]).toEqual([sp(28), sp(40)]);
    expect(line.props.accessibilityLiveRegion).toBe("polite");
    expect(line.props.numberOfLines).toBeUndefined();
    act(() => tree.unmount());
  });

  it("with both, the refused edit's line comes after the still-getting-ready line", async () => {
    mockMessage = "A synthetic status line";
    const tree = await open(SLOW, null);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(STORE_CALL_LIMIT_MS + 1);
    });
    const texts = tree.root
      .findAll((n) => (n.type as unknown) === "Text")
      .map((n) => [n.props.children].flat(Infinity).join(""));
    const warning = texts.findIndex((t) => t.includes("still getting ready"));
    expect(warning).toBeGreaterThanOrEqual(0);
    expect(texts.indexOf(mockMessage)).toBeGreaterThan(warning);
    act(() => tree.unmount());
  });

  it("the route's loading line and its still-getting-ready note (under the title) keep to the fit too", async () => {
    for (const [stored] of FIT_CASES) {
      const insets = safeInsets(
        TEST_WINDOW.width,
        TEST_WINDOW.height,
        stored === null ? "safe" : "edge",
      );
      const tree = await open(SLOW, stored);
      const loading = flatStyle(
        tree.root.find(
          (n) =>
            (n.type as unknown) === "Text" &&
            JSON.stringify(n.props.children).includes("Loading channels"),
        ).props.style,
      );
      expect([loading.marginLeft, loading.marginTop]).toEqual([
        insets.left,
        insets.top,
      ]);
      await act(async () => {
        await jest.advanceTimersByTimeAsync(STORE_CALL_LIMIT_MS + 1);
      });
      // The note is under the title, inside the header that keeps to the fit's top and sides (not over the list).
      const header = tree.root.find(
        (n) =>
          (n.type as unknown) === "View" &&
          flatStyle(n.props.style).paddingTop === insets.top,
      );
      const note = header.findAll(
        (n) =>
          (n.type as unknown) === "Text" &&
          [n.props.children]
            .flat(Infinity)
            .join("")
            .includes("still getting ready"),
      );
      expect(note.length).toBeGreaterThan(0);
      expect([
        flatStyle(header.props.style).paddingLeft,
        flatStyle(header.props.style).paddingRight,
      ]).toEqual([insets.left, scaleOf(TEST_WINDOW.width)(12)]);
      act(() => tree.unmount());
    }
  });
});
