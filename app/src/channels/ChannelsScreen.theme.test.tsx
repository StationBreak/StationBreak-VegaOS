import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { LineupResult } from "../data/lineupSource";
import { ChannelsRoute } from "./ChannelsRoute";
import { STORE_CALL_LIMIT_MS, type ChoicesKeeper } from "./choicesWriter";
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
    band: {
      tots: `#${prefix}1${prefix}2${prefix}3`,
      kids: `#${prefix}4${prefix}5${prefix}6`,
      teens: `#${prefix}7${prefix}8${prefix}9`,
    },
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

beforeEach(() => {
  jest.useFakeTimers();
  mockKey = null;
  mockMessage = "";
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
// The tokens of the theme and "transparent": the screen draws nothing else (no derived colour, no literal).
const allowed = (theme: GuideTheme) =>
  new Set<string>([
    ...(Object.values(GUIDE_COLORS[theme]).filter(
      (v) => typeof v === "string",
    ) as string[]),
    ...Object.values(GUIDE_COLORS[theme].band),
    "transparent",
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
      // A row is a card with the primary text; the focused row keeps the card and the text, and gains a ring in the focus colour.
      expect(views.some((s) => s.backgroundColor === c.card)).toBe(true);
      expect(views.some((s) => s.borderColor === c.focusFill)).toBe(true);
      expect(views.some((s) => s.backgroundColor === c.focusFill)).toBe(false);
      expect(texts.some((t) => t.style.color === c.focusText)).toBe(false);
      // The first rows are in the Tots band: their stripe is the band's accent.
      expect(views.some((s) => s.backgroundColor === c.band.tots)).toBe(true);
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

  it("the route's loading line is the primary text, and its could-not-be-saved note (under the title) is the secondary text, on the page", async () => {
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
      const note = tree.root
        .findAll(
          (n) =>
            (n.type as unknown) === "Text" &&
            [n.props.children]
              .flat(Infinity)
              .join("")
              .includes("still getting ready"),
        )
        .map((n) => flatStyle(n.props.style));
      expect(note[0]?.color).toBe(c.textSecondary);
      act(() => tree.unmount());
    }
  });

  it("the screen's message line, the Reset channels row and a row's status each take their role", async () => {
    mockMessage = "A synthetic message";
    for (const [stored, theme] of THEMES) {
      const c = GUIDE_COLORS[theme];
      const tree = await open(KEEPER, stored);
      const texts = tree.root
        .findAll((n) => (n.type as unknown) === "Text")
        .map((n) => ({
          text: [n.props.children].flat(Infinity).join(""),
          style: flatStyle(n.props.style),
          lines: n.props.numberOfLines as number | undefined,
        }));
      expect(
        texts.find((t) => t.text === "A synthetic message")?.style.color,
      ).toBe(c.textSecondary);
      // The Reset channels row at rest: a card with the primary text.
      expect(texts.find((t) => t.text === "Reset channels")?.style.color).toBe(
        c.textPrimary,
      );
      // A row's status (why a channel has nothing to air) is secondary text where it is not focused.
      // (the reason is the one line that may wrap to two)
      const statuses = texts.filter((t) => t.lines === 2);
      expect(statuses.length).toBeGreaterThan(0);
      expect(statuses.every((t) => t.style.color === c.textSecondary)).toBe(
        true,
      );
      act(() => tree.unmount());
    }
  });

  it("the list is flagged as Fire's: a rule and an upper-case group flag with its count, and a band flag where the band changes", async () => {
    const tree = await open(KEEPER, null);
    const words = tree.root
      .findAll((n) => (n.type as unknown) === "Text")
      .map((n) => [n.props.children].flat(Infinity).join(""));
    expect(words.some((w) => /^ON THE AIR \u00b7 \d+$/.test(w))).toBe(true);
    expect(
      words.some((w) =>
        /^(TOTS|KIDS|TEENS|ADULTS) \u00b7 \d+(-\d+|\+)$/.test(w),
      ),
    ).toBe(true);
    act(() => tree.unmount());
  });

  it("the question panel's focused choice keeps the card and the primary text and has the focus ring; the others have no ring", async () => {
    for (const [stored, theme] of THEMES) {
      const c = GUIDE_COLORS[theme];
      const tree = await open(KEEPER, stored);
      act(() => mockKey?.({ eventType: "select", eventKeyAction: 0 }));
      const choices = tree.root
        .findAll(
          (n) =>
            (n.type as unknown) === "Text" &&
            flatStyle(n.props.style).borderWidth !== undefined &&
            flatStyle(n.props.style).paddingVertical !== undefined,
        )
        .map((n) => flatStyle(n.props.style));
      expect(choices.length).toBeGreaterThan(1);
      const focused = choices.filter((st) => st.borderColor === c.focusFill);
      expect(focused).toHaveLength(1);
      expect(focused[0]).toMatchObject({
        backgroundColor: c.card,
        color: c.textPrimary,
      });
      for (const st of choices.filter((x) => x !== focused[0])) {
        expect(st).toMatchObject({
          backgroundColor: c.card,
          color: c.textPrimary,
          borderColor: "transparent",
        });
      }
      act(() => tree.unmount());
    }
  });

  it("the number picker's focused digit keeps the card and the primary text and has the focus ring; the others have no ring", async () => {
    for (const [stored, theme] of THEMES) {
      const c = GUIDE_COLORS[theme];
      const tree = await open(KEEPER, stored);
      // Select opens the row's actions (Switch off, Change number); Down then Select on Change number opens the picker.
      act(() => mockKey?.({ eventType: "select", eventKeyAction: 0 }));
      act(() => mockKey?.({ eventType: "down", eventKeyAction: 0 }));
      act(() => mockKey?.({ eventType: "select", eventKeyAction: 0 }));
      const digits = tree.root
        .findAll(
          (n) =>
            (n.type as unknown) === "Text" &&
            /^\d$/.test([n.props.children].flat(Infinity).join("")) &&
            flatStyle(n.props.style).borderWidth !== undefined,
        )
        .map((n) => flatStyle(n.props.style));
      expect(digits.length).toBeGreaterThan(1);
      const focused = digits.filter((st) => st.borderColor === c.focusFill);
      expect(focused).toHaveLength(1);
      expect(focused[0]).toMatchObject({
        backgroundColor: c.card,
        color: c.textPrimary,
      });
      for (const st of digits.filter((x) => x !== focused[0])) {
        expect(st).toMatchObject({
          backgroundColor: c.card,
          color: c.textPrimary,
          borderColor: "transparent",
        });
      }
      act(() => tree.unmount());
    }
  });
});
