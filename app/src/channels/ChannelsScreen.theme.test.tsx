import React from "react";
import { ScrollView } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { LineupResult } from "../data/lineupSource";
import { openChannels } from "./channelsModel";
import { ChannelsRoute } from "./ChannelsRoute";
import { STORE_CALL_LIMIT_MS, type ChoicesKeeper } from "./choicesWriter";
import { GUIDE_COLORS, withAlpha, type GuideTheme } from "../layout/guideTheme";
import { SET_COLORS } from "../layout/setTheme";
import { flatStyle, TEST_WINDOW, withTheme } from "../layout/testing";
import { runEngine } from "../runEngine";

// The Channels screen and its route take each colour from its ROLE in the palette (S2b). The palette is replaced by one whose every value is
// unique and different in the two themes, so a colour on the wrong role, or one still written into a style, cannot pass. Synthetic data.

let mockKey:
  ((event: { eventType: string; eventKeyAction: number }) => void) | null =
  null;
// These cases are about what a change does, so Pro is on; the free viewer's note has its own cases.
const mockPro = { on: true };
jest.mock("../kids/proGate", () =>
  Object.defineProperty(
    { ...jest.requireActual<object>("../kids/proGate") },
    "PRO_ENTITLED",
    { get: () => mockPro.on, enumerable: true },
  ),
);

jest.mock("@amazon-devices/react-native-kepler", () => ({
  useTVEventHandler: (
    handler: (event: { eventType: string; eventKeyAction: number }) => void,
  ) => {
    mockKey = handler;
  },
}));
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
  onDone = jest.fn(),
): Promise<ReactTestRenderer> {
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(
      withTheme(
        <ChannelsRoute
          run={RUN}
          store={keeper}
          mustStore={false}
          onDone={onDone}
        />,
        stored,
      ),
    );
  });
  return tree;
}
// What the screen draws with in a theme: The set's colours, named here by the viewer-palette roles they took over.
const roles = (theme: GuideTheme) => ({
  ...GUIDE_COLORS[theme],
  page: SET_COLORS[theme].chassis,
  textPrimary: SET_COLORS[theme].textPrimary,
  textSecondary: SET_COLORS[theme].textSecondary,
  focusFill: SET_COLORS[theme].focusAmber,
});
// The set's tokens, the band accents and "transparent": the screen draws nothing else (no derived colour, no literal).
const allowed = (theme: GuideTheme) =>
  new Set<string>([
    ...Object.values(SET_COLORS[theme]),
    ...Object.values(GUIDE_COLORS[theme].band),
    GUIDE_COLORS[theme].markTint ?? "transparent",
    // A row's resting fill.
    withAlpha(SET_COLORS[theme].textPrimary, 0.025),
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
      const c = roles(theme);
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
      // Fire `setRowFocus`: a row rests in a faint box with a seam border; the focused one keeps its text and has the
      // amber outline and fill, and the one lamp bar.
      expect(views.some((s) => s.backgroundColor === c.card)).toBe(false);
      expect(views.filter((s) => s.borderColor === c.focusFill)).toMatchObject([
        { backgroundColor: SET_COLORS[theme].focusFill },
      ]);
      expect(views.some((s) => s.borderColor === SET_COLORS[theme].seam)).toBe(
        true,
      );
      expect(
        tree.root.findAll(
          (n) => (n.type as unknown) === "View" && n.props.testID === "lamp",
        ),
      ).toHaveLength(1);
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

  it("the question panel is on the page's ground, with no sheet or edge (Fire)", async () => {
    for (const [stored, theme] of THEMES) {
      const c = roles(theme);
      const tree = await open(KEEPER, stored);
      // Select on the focused row opens its actions over the list.
      act(() => mockKey?.({ eventType: "select", eventKeyAction: 0 }));
      const views = tree.root
        .findAll((n) => (n.type as unknown) === "View")
        .map((n) => flatStyle(n.props.style));
      expect(views.some((s) => s.backgroundColor === c.sheet)).toBe(false);
      const drawn = drawnColours(tree);
      expect(drawn.filter((d) => !allowed(theme).has(d))).toEqual([]);
      act(() => tree.unmount());
    }
  });

  it("the route's loading line is the primary text, and its could-not-be-saved note (under the title) is the secondary text, on the page", async () => {
    for (const [stored, theme] of THEMES) {
      // The route draws the loading line itself, still with the viewer palette.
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
      expect(note[0]?.color).toBe(roles(theme).textSecondary);
      act(() => tree.unmount());
    }
  });

  it("the screen's message line, the Reset channels row and a row's status each take their role", async () => {
    mockMessage = "A synthetic message";
    for (const [stored, theme] of THEMES) {
      const c = roles(theme);
      const tree = await open(KEEPER, stored);
      const texts = tree.root
        .findAll((n) => (n.type as unknown) === "Text")
        .map((n) => ({
          text: [n.props.children].flat(Infinity).join(""),
          style: flatStyle(n.props.style),
        }));
      expect(
        texts.find((t) => t.text === "A synthetic message")?.style.color,
      ).toBe(c.textSecondary);
      // The Reset channels row at rest: the primary text.
      expect(texts.find((t) => t.text === "Reset channels")?.style.color).toBe(
        c.textPrimary,
      );
      // A row's status (why a channel has nothing to air) is secondary text where it is not focused.
      // (Fire's `channelsSecondaryLine` is 16 sp; the household hint under it is 14.)
      const statuses = texts
        .filter(
          (t) =>
            t.style.fontSize === Math.round((32 * TEST_WINDOW.width) / 1920),
        )
        .filter(
          (t) =>
            t.text.startsWith("Nothing") ||
            t.text.startsWith("Not ") ||
            t.text.startsWith("Stays") ||
            t.text.startsWith("Fits"),
        );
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
    // A screen reader hears the group flag in Fire's words.
    expect(
      tree.root.findAll((n) =>
        /^On the air, \d+ channels$/.test(n.props.accessibilityLabel ?? ""),
      ),
    ).not.toHaveLength(0);
    expect(
      words.some((w) =>
        /^(TOTS|KIDS|TEENS|ADULTS) \u00b7 \d+(-\d+|\+)$/.test(w),
      ),
    ).toBe(true);
    act(() => tree.unmount());
  });

  it("the question panel's focused choice keeps the primary text and has the focus ring; the others have no ring", async () => {
    for (const [stored, theme] of THEMES) {
      const c = roles(theme);
      const tree = await open(KEEPER, stored);
      act(() => mockKey?.({ eventType: "select", eventKeyAction: 0 }));
      // The panel is the View with the row gap; its choices are the boxes inside it (the lamp is an empty one).
      const panel = tree.root.find(
        (n) =>
          (n.type as unknown) === "View" &&
          flatStyle(n.props.style).rowGap !== undefined &&
          flatStyle(n.props.style).padding !== undefined,
      );
      const choices: Record<string, unknown>[] = panel
        .findAll(
          (n) =>
            (n.type as unknown) === "View" &&
            flatStyle(n.props.style).borderWidth !== undefined,
        )
        .map((n) => ({
          ...flatStyle(n.props.style),
          color: flatStyle(
            n.find((t) => (t.type as unknown) === "Text").props.style,
          ).color,
        }));
      expect(choices.length).toBeGreaterThan(1);
      const focused = choices.filter((st) => st.borderColor === c.focusFill);
      expect(focused).toHaveLength(1);
      expect(focused[0]).toMatchObject({ color: c.textPrimary });
      for (const st of choices.filter((x) => x !== focused[0])) {
        expect(st).toMatchObject({
          color: c.textPrimary,
          borderColor: SET_COLORS[theme].seam,
        });
      }
      act(() => tree.unmount());
    }
  });

  it("the number picker's focused digit keeps the primary text and has the focus ring; the others have no ring", async () => {
    for (const [stored, theme] of THEMES) {
      const c = roles(theme);
      const tree = await open(KEEPER, stored);
      // Select opens the row's actions (Switch off, Change number); Down then Select on Change number opens the picker.
      act(() => mockKey?.({ eventType: "select", eventKeyAction: 0 }));
      act(() => mockKey?.({ eventType: "down", eventKeyAction: 0 }));
      act(() => mockKey?.({ eventType: "select", eventKeyAction: 0 }));
      // Each digit is Fire's 48 by 64 dp box, which carries the ring.
      const boxes = tree.root
        .findAll((n) => (n.type as unknown) === "View")
        .filter((n) => flatStyle(n.props.style).height !== undefined)
        .filter((n) => flatStyle(n.props.style).borderColor !== undefined);
      const digits: Record<string, unknown>[] = boxes.map((box) => ({
        ...flatStyle(box.props.style),
        color: flatStyle(
          box.find((n) => (n.type as unknown) === "Text").props.style,
        ).color,
      }));
      const px = (v: number) => Math.round((v * TEST_WINDOW.width) / 1920);
      expect(digits[0]).toMatchObject({ width: px(96), height: px(128) });
      expect(digits.length).toBeGreaterThan(1);
      const focused = digits.filter((st) => st.borderColor === c.focusFill);
      expect(focused).toHaveLength(1);
      expect(focused[0]).toMatchObject({ color: c.textPrimary });
      for (const st of digits.filter((x) => x !== focused[0])) {
        expect(st).toMatchObject({
          color: c.textPrimary,
          borderColor: SET_COLORS[theme].seam,
        });
      }
      act(() => tree.unmount());
    }
  });

  it("the text is in The set's faces, at Fire's weights", async () => {
    mockMessage = "A synthetic status line";
    const tree = await open(KEEPER, null);
    const family = (words: (text: string) => boolean) =>
      flatStyle(
        tree.root.findAll(
          (n) =>
            (n.type as unknown) === "Text" &&
            words([n.props.children].flat(Infinity).join("")),
        )[0]?.props.style,
      ).fontFamily;
    const press = () =>
      act(() => mockKey?.({ eventType: "select", eventKeyAction: 0 }));
    expect(family((t) => t === "Reset channels")).toBe(
      "PlusJakartaSans-Regular",
    );
    expect(family((t) => t === "On" || t === "Off")).toBe(
      "PlusJakartaSans-Bold",
    );
    expect(family((t) => t === mockMessage)).toBe("PlusJakartaSans-Regular");
    // The first row's panel: its channel's name is titleMedium.
    press();
    const panel = tree.root.find(
      (n) =>
        (n.type as unknown) === "View" &&
        flatStyle(n.props.style).rowGap !== undefined &&
        flatStyle(n.props.style).padding !== undefined,
    );
    expect(
      panel
        .findAll((n) => (n.type as unknown) === "Text")
        .map((n) => flatStyle(n.props.style).fontFamily),
    ).toContain("PlusJakartaSans-Medium");
    act(() => tree.unmount());
  });

  it("the rows, flags and panel are Fire's sizes, in dp at density 2", async () => {
    const s = (px: number) => Math.round((px * TEST_WINDOW.width) / 1920);
    const tree = await open(KEEPER, null);
    const textStyle = (match: (words: string) => boolean) =>
      flatStyle(
        tree.root.findAll(
          (n) =>
            (n.type as unknown) === "Text" &&
            match([n.props.children].flat(Infinity).join("")),
        )[0]?.props.style,
      );
    // The View round a line: the first one above it that lays out a border.
    const ringOf = (words: string) => {
      let node = tree.root.findAll(
        (n) => (n.type as unknown) === "Text" && n.props.children === words,
      )[0]!.parent;
      while (node && flatStyle(node.props.style).borderWidth === undefined) {
        node = node.parent;
      }
      return flatStyle(node?.props.style);
    };
    const bodyLarge = { fontSize: s(32), lineHeight: s(48) };
    expect(textStyle((w) => w === "Reset channels")).toMatchObject(bodyLarge);
    expect(textStyle((w) => w === "Use my collections")).toMatchObject(
      bodyLarge,
    );
    expect(textStyle((w) => w.startsWith("Built-in channels"))).toMatchObject({
      fontSize: s(28),
      lineHeight: s(40),
    });
    // 12 dp across and 8 dp down, less the border: 2 dp under the focus, 0.75 dp at rest.
    for (const words of ["Reset channels", "Use my collections"]) {
      const box = ringOf(words);
      const border = box.borderWidth as number;
      expect([s(4), s(1.5)]).toContain(border);
      expect(box.paddingHorizontal).toBe(s(24) - border);
      expect(box.paddingVertical).toBe(s(16) - border);
      expect(box.minHeight).toBeUndefined();
    }
    // Group and band flags: 10 sp on 16.
    for (const flag of [/^ON THE AIR/, /^TOTS /]) {
      expect(textStyle((w) => flag.test(w))).toMatchObject({
        fontSize: s(20),
        lineHeight: s(32),
      });
    }
    act(() => mockKey?.({ eventType: "select", eventKeyAction: 0 }));
    const panel = tree.root
      .findAll((n) => (n.type as unknown) === "View")
      .map((n) => flatStyle(n.props.style))
      .find((st) => st.rowGap !== undefined);
    expect(panel).toMatchObject({ padding: s(32), rowGap: s(16) });
    expect(panel?.borderWidth).toBeUndefined();
    expect(textStyle((w) => w === "Switch off")).toMatchObject(bodyLarge);
    expect(ringOf("Switch off")).toMatchObject({
      paddingHorizontal: s(24) - s(4),
      paddingVertical: s(16) - s(4),
    });
    act(() => tree.unmount());
  });

  it("the actions and number panels are headed by the channel's mark and name, with no range line (Fire)", async () => {
    const px = (v: number) => Math.round((v * TEST_WINDOW.width) / 1920);
    const name = openChannels(
      {
        lineup: RUN.lineup,
        hidden: new Map(),
        nowMs: RUN.nowMs,
        boundaryMs: RUN.boundaryMs,
      },
      [],
    ).rows[0]!.name;
    const tree = await open(KEEPER, null);
    const press = (eventType: string) =>
      act(() => mockKey?.({ eventType, eventKeyAction: 0 }));
    // The panel is the View with the 8 dp row gap.
    const head = () => {
      const panel = tree.root.find(
        (n) =>
          (n.type as unknown) === "View" &&
          flatStyle(n.props.style).rowGap !== undefined &&
          flatStyle(n.props.style).padding !== undefined,
      );
      const words = panel
        .findAll((n) => (n.type as unknown) === "Text")
        .map((n) => [n.props.children].flat(Infinity).join(""));
      const marks = panel.findAll(
        (n) =>
          (n.type as unknown) === "View" &&
          flatStyle(n.props.style).width === px(100) &&
          flatStyle(n.props.style).height === px(56),
      );
      return { words, marks: marks.length };
    };
    press("select");
    expect(head().words).toContain(name);
    expect(head().marks).toBe(1);
    press("down");
    press("select");
    expect(head().words).toContain(name);
    expect(head().words.join()).not.toContain("Choose a number");
    expect(head().marks).toBe(1);
    act(() => tree.unmount());
  });

  it("a focused choice below a short panel's edge is scrolled into view", async () => {
    const tree = await open(KEEPER, null);
    const press = (eventType: string) =>
      act(() => mockKey?.({ eventType, eventKeyAction: 0 }));
    press("select");
    const list = tree.root.findByType(ScrollView);
    const scrollTo = jest.fn();
    list.instance.scrollTo = scrollTo;
    const layout = (y: number, height: number) => ({
      nativeEvent: { layout: { x: 0, y, width: 100, height } },
    });
    act(() => {
      list.props.onLayout(layout(0, 100));
      list
        .findAll(
          (n) =>
            (n.type as unknown) === "View" && n.props.onLayout !== undefined,
        )
        .forEach((n, at) => n.props.onLayout(layout(at * 96, 80)));
    });
    expect(scrollTo).not.toHaveBeenCalled();
    press("down");
    expect(scrollTo).toHaveBeenLastCalledWith({ y: 76, animated: false });
    press("up");
    expect(scrollTo).toHaveBeenLastCalledWith({ y: 0, animated: false });
    act(() => tree.unmount());
  });
});

describe("Reset channels on the real screen", () => {
  it("stays up saying it is choosing until the plan lands, then shows the list", async () => {
    const onDone = jest.fn();
    const tree = await open(KEEPER, null, onDone);
    const press = (eventType: string) =>
      act(() => mockKey?.({ eventType, eventKeyAction: 0 }));
    const choosing = () =>
      tree.root.findAll(
        (n) =>
          (n.type as unknown) === "Text" &&
          n.props.children === "Choosing channels…",
      ).length;
    // Down to the last item (Reset channels), then its question, where Cancel has the focus.
    for (let i = 0; i < 300; i++) press("down");
    press("select");
    press("up");
    press("select");
    expect(choosing()).toBe(1);
    expect(onDone).not.toHaveBeenCalled();
    // OK is not taken meanwhile: Select on the Reset row does not ask again. The list still moves.
    press("select");
    expect(
      tree.root.findAll(
        (n) => (n.type as unknown) === "Text" && n.props.children === "Cancel",
      ),
    ).toHaveLength(0);
    press("up");
    await act(async () => {
      await jest.advanceTimersByTimeAsync(60_000);
    });
    expect(choosing()).toBe(0);
    expect(onDone).not.toHaveBeenCalled();
    // The focus is where it was moved, a row up from Reset: OK there does not ask to reset.
    const asking = () =>
      tree.root.findAll(
        (n) => (n.type as unknown) === "Text" && n.props.children === "Cancel",
      ).length;
    press("select");
    expect(asking()).toBe(0);
    // OK is taken again: it opened that row's actions.
    expect(
      tree.root.findAll(
        (n) =>
          (n.type as unknown) === "Text" &&
          n.props.children === "About this channel",
      ),
    ).not.toHaveLength(0);
    act(() => tree.unmount());
  });
});
