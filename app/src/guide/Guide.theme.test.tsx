import React from "react";
import { StyleSheet } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { Guide } from "./Guide";
import { paletteFor } from "./guidePalette";
import { SET_LOOK } from "./setLook";
import { GUIDE_COLORS, withAlpha, type GuideTheme } from "../layout/guideTheme";
import { SET_COLORS } from "../layout/setTheme";
import { flatStyle, withTheme } from "../layout/testing";
import { runEngine } from "../runEngine";

// The guide takes each colour from its ROLE in the palette (S2b). The palette is replaced by one whose every value is unique and different in
// the two themes, so a colour on the wrong role, or one still written into a style, cannot pass. Synthetic days.

jest.mock("@amazon-devices/react-native-kepler", () => ({
  useTVEventHandler: () => undefined,
}));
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
    "nowLine",
  ];
  const palette = (prefix: string, tint: string | null) => ({
    ...Object.fromEntries(
      roles.map((role, i) => {
        const d = (i + 1).toString(16);
        return [role, `#${prefix}${d}${prefix}${d}${prefix}${d}`];
      }),
    ),
    nowRailAlpha: 0.5,
    markTint: tint,
    band: {
      tots: `#${prefix}00001`,
      kids: `#${prefix}00002`,
      teens: `#${prefix}00003`,
      adults: `#${prefix}00004`,
    },
  });
  return {
    ...actual,
    GUIDE_COLORS: { dark: palette("A", null), light: palette("B", "#B0B0B0") },
  };
});

const NOW = Date.UTC(2026, 10, 12, 20, 0, 0);
const RUN = runEngine({
  librarySize: 400,
  nowMs: BigInt(NOW),
  offsetMinutes: 0,
  clock: () => 0,
});
const THEMES: [string | null, GuideTheme][] = [
  [null, "dark"],
  ["light", "light"],
];

async function draw(stored: string | null): Promise<ReactTestRenderer> {
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(
      withTheme(
        <Guide
          days={RUN.days}
          nowMs={NOW}
          describe={() => null}
          onTune={jest.fn()}
          onClose={jest.fn()}
        />,
        stored,
      ),
    );
  });
  return tree;
}

const views = (tree: ReactTestRenderer) =>
  tree.root
    .findAll((n) => (n.type as unknown) === "View")
    .map((n) => flatStyle(n.props.style));
const textsOf = (tree: ReactTestRenderer) =>
  tree.root
    .findAll((n) => (n.type as unknown) === "Text")
    .map((n) => ({
      text: [n.props.children].flat(Infinity).join(""),
      style: flatStyle(n.props.style),
    }));

describe("the guide takes each colour from its role in the palette", () => {
  it("every colour it draws is one of the theme's tokens or one derived from them (a colour left in a style fails)", async () => {
    for (const [stored, theme] of THEMES) {
      const c = GUIDE_COLORS[theme];
      const tree = await draw(stored);
      const allowed = new Set<string>([
        ...(Object.values(c).filter((v) => v !== null) as string[]),
        ...(Object.values(paletteFor(c)) as string[]),
        // The set's look, which the channel tiles and the box draw in.
        ...(Object.values(SET_LOOK[theme]).filter(
          (v) => typeof v === "string",
        ) as string[]),
        ...Object.values(c.band),
        "transparent",
      ]);
      const drawn = [
        ...JSON.stringify(tree.toJSON()).matchAll(
          /"(?:color|backgroundColor|borderColor|borderTopColor|tintColor|shadowColor)":"([^"]+)"/g,
        ),
      ].map((m) => m[1]);
      expect(drawn.length).toBeGreaterThan(20);
      expect(drawn.filter((d) => !allowed.has(d))).toEqual([]);
      act(() => tree.unmount());
    }
  });

  it("the grid's ground, the details panel, the clock and the focused cell each take their role", async () => {
    for (const [stored, theme] of THEMES) {
      const c = GUIDE_COLORS[theme];
      const tree = await draw(stored);
      const v = views(tree);
      // The grid is the set's chassis over the picture (82%), the details panel its panel (90%).
      expect(
        v.some(
          (s) =>
            s.backgroundColor === withAlpha(SET_COLORS[theme].chassis, 0.82),
        ),
      ).toBe(true);
      expect(
        v.some(
          (s) => s.backgroundColor === withAlpha(SET_COLORS[theme].panel, 0.9),
        ),
      ).toBe(true);
      // The clock in the header is secondary text.
      expect(
        textsOf(tree).some(
          (t) => t.style.color === SET_COLORS[theme].textSecondary,
        ),
      ).toBe(true);
      // The focused cell: the set's faint amber fill, the text unchanged.
      const focused = v.filter(
        (s) => s.backgroundColor === paletteFor(c).focus,
      );
      expect(focused.length).toBeGreaterThan(0);
      expect(
        textsOf(tree).some((t) => t.style.color === paletteFor(c).focusText),
      ).toBe(true);
      // A cell that is not focused is the card fill.
      const resting = tree.root.findAll(
        (n) => typeof n.type === "string" && n.props["aria-selected"] === false,
      );
      expect(resting.length).toBeGreaterThan(0);
      expect(
        resting.some(
          (n) =>
            StyleSheet.flatten(n.props.style).backgroundColor ===
            paletteFor(c).cell,
        ),
      ).toBe(true);
      act(() => tree.unmount());
    }
  });

  it("the channel marks are tinted with the theme's ink on Light and not at all on Dark", async () => {
    for (const [stored, theme] of THEMES) {
      const tree = await draw(stored);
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
});
