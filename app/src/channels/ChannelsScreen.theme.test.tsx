import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { LineupResult } from "../data/lineupSource";
import { ChannelsRoute } from "./ChannelsRoute";
import { STORE_CALL_LIMIT_MS, type ChoicesKeeper } from "./choicesWriter";
import { channelsPaletteOf } from "./channelsPalette";
import { GUIDE_COLORS, type GuideTheme } from "../layout/guideTheme";
import { flatStyle, withTheme } from "../layout/testing";
import { runEngine } from "../runEngine";

// The Channels screen and its route take each colour from its ROLE in the palette (S2b). The palette is replaced by one whose every value is
// unique and different in the two themes, so a colour on the wrong role, or one still written into a style, cannot pass. Synthetic data.

let mockKey:
  ((event: { eventType: string; eventKeyAction: number }) => void) | null =
  null;
jest.mock(
  "@amazon-devices/react-native-kepler",
  () => ({
    useTVEventHandler: (
      handler: (event: { eventType: string; eventKeyAction: number }) => void,
    ) => {
      mockKey = handler;
    },
  }),
  { virtual: true },
);
// The list is the library's: here it draws every item through the screen's own `renderItem`, so the rows themselves are looked at.
jest.mock("@shopify/flash-list", () => {
  const { Fragment, createElement } = jest.requireActual("react");
  return {
    FlashList: (props: {
      data: readonly unknown[];
      renderItem: (info: { item: unknown; index: number }) => unknown;
    }) =>
      createElement(
        Fragment,
        null,
        props.data.map((item, index) =>
          createElement(
            Fragment,
            { key: index },
            props.renderItem({ item, index }) as never,
          ),
        ),
      ),
  };
});
jest.mock("../layout/guideTheme", () => {
  const actual = jest.requireActual("../layout/guideTheme");
  const roles = [
    "page",
    "card",
    "textPrimary",
    "textSecondary",
    "sectionFlag",
    "focusFill",
    "sheet",
    "focusText",
    "line",
    "highlight",
    "error",
  ];
  const palette = (prefix: string, tint: string | null) => ({
    ...Object.fromEntries(
      roles.map((role, i) => {
        const d = (i + 1).toString(16);
        return [role, `#${prefix}${d}${prefix}${d}${prefix}${d}`];
      }),
    ),
    markTint: tint,
  });
  return {
    ...actual,
    GUIDE_COLORS: { dark: palette("A", null), light: palette("B", "#B0B0B0") },
  };
});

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
const SLOW: ChoicesKeeper = {
  ...KEEPER,
  read: () => new Promise(() => undefined),
};
const THEMES: [string | null, GuideTheme][] = [
  [null, "dark"],
  ["light", "light"],
];

beforeEach(() => {
  jest.useFakeTimers();
  mockKey = null;
});
afterEach(() => jest.useRealTimers());

async function open(
  keeper: ChoicesKeeper,
  stored: string | null,
): Promise<ReactTestRenderer> {
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(
      withTheme(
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
const allowed = (theme: GuideTheme) =>
  new Set<string>([
    ...(Object.values(GUIDE_COLORS[theme]).filter(
      (v) => v !== null,
    ) as string[]),
    ...Object.values(channelsPaletteOf(GUIDE_COLORS[theme])),
  ]);
const drawnColours = (tree: ReactTestRenderer) =>
  [
    ...JSON.stringify(tree.toJSON()).matchAll(
      /"(?:color|backgroundColor|borderColor|borderTopColor|tintColor|shadowColor)":"([^"]+)"/g,
    ),
  ].map((m) => m[1]);

describe("the Channels screen takes each colour from its role in the palette", () => {
  it("every colour the screen draws is one of the theme's tokens (a colour left in a style fails)", async () => {
    for (const [stored, theme] of THEMES) {
      const tree = await open(KEEPER, stored);
      const drawn = drawnColours(tree);
      expect(drawn.length).toBeGreaterThan(10);
      expect(drawn.filter((d) => !allowed(theme).has(d))).toEqual([]);
      act(() => tree.unmount());
    }
  });

  it("the ground, the title, the headings, a row at rest and the focused row each take their role", async () => {
    for (const [stored, theme] of THEMES) {
      const c = GUIDE_COLORS[theme];
      const tree = await open(KEEPER, stored);
      const views = tree.root
        .findAll((n) => (n.type as unknown) === "View")
        .map((n) => flatStyle(n.props.style));
      const texts = tree.root
        .findAll((n) => (n.type as unknown) === "Text")
        .map((n) => ({
          text: [n.props.children].flat(Infinity).join(""),
          style: flatStyle(n.props.style),
        }));
      expect(views.some((s) => s.backgroundColor === c.page)).toBe(true);
      expect(texts.find((t) => t.text === "Channels")?.style.color).toBe(
        c.textPrimary,
      );
      // A group heading is secondary text.
      expect(texts.some((t) => t.style.color === c.textSecondary)).toBe(true);
      // A row at rest is a card with the primary text; the focused row is the focus fill with the focus text and the ring.
      expect(views.some((s) => s.backgroundColor === c.card)).toBe(true);
      const focused = views.filter((s) => s.backgroundColor === c.focusFill);
      expect(focused.length).toBeGreaterThan(0);
      expect(focused.some((s) => s.borderColor === c.textPrimary)).toBe(true);
      expect(texts.some((t) => t.style.color === c.focusText)).toBe(true);
      act(() => tree.unmount());
    }
  });

  it("the channel marks are tinted with the theme's ink on Light and not at all on Dark", async () => {
    for (const [stored, theme] of THEMES) {
      const tree = await open(KEEPER, stored);
      const marks = tree.root.findAll(
        (n) => typeof n.type !== "string" && n.props.tint !== undefined,
      );
      expect(marks.length).toBeGreaterThan(0);
      for (const mark of marks) {
        expect(mark.props.tint).toBe(GUIDE_COLORS[theme].markTint);
      }
      act(() => tree.unmount());
    }
  });

  it("the question panel is the sheet colour with the focus on its choice", async () => {
    for (const [stored, theme] of THEMES) {
      const c = GUIDE_COLORS[theme];
      const tree = await open(KEEPER, stored);
      // Select on the focused row opens its actions over the list.
      act(() => mockKey?.({ eventType: "select", eventKeyAction: 0 }));
      const views = tree.root
        .findAll((n) => (n.type as unknown) === "View")
        .map((n) => flatStyle(n.props.style));
      expect(views.some((s) => s.backgroundColor === c.sheet)).toBe(true);
      const drawn = drawnColours(tree);
      expect(drawn.filter((d) => !allowed(theme).has(d))).toEqual([]);
      act(() => tree.unmount());
    }
  });

  it("the route's loading line and its could-not-be-saved warning take the primary text and the error colour", async () => {
    for (const [stored, theme] of THEMES) {
      const c = GUIDE_COLORS[theme];
      const tree = await open(SLOW, stored);
      const loading = tree.root
        .findAll(
          (n) =>
            (n.type as unknown) === "Text" &&
            [n.props.children].flat(Infinity).join("").includes("Loading"),
        )
        .map((n) => flatStyle(n.props.style));
      expect(loading[0]?.color).toBe(c.textPrimary);
      await act(async () => {
        await jest.advanceTimersByTimeAsync(STORE_CALL_LIMIT_MS + 1);
      });
      const warning = tree.root
        .findAll(
          (n) =>
            (n.type as unknown) === "Text" &&
            [n.props.children]
              .flat(Infinity)
              .join("")
              .includes("could not be saved"),
        )
        .map((n) => flatStyle(n.props.style));
      expect(warning[0]?.color).toBe(c.error);
      act(() => tree.unmount());
    }
  });
});
