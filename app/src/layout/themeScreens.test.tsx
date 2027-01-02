import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { SettingsSheet } from "../live/SettingsSheet";
import { SignOutQuestion } from "../live/SignOutQuestion";
import { GUIDE_COLORS, type GuideTheme } from "./guideTheme";
import { flatStyle, withTheme } from "./testing";

// Each screen takes each of its colours from the ROLE the palette gives it (S2a). The palette is replaced here by one whose every value is
// unique and different in the two themes, so a colour that lands on the wrong role, or is still written into a style, cannot pass. Synthetic data.

jest.mock("./guideTheme", () => {
  const actual = jest.requireActual("./guideTheme");
  const roles = [
    "page",
    "card",
    "textPrimary",
    "textSecondary",
    "sectionFlag",
    "focusFill",
    "sheet",
    "highlight",
    "error",
  ];
  const palette = (prefix: string) =>
    Object.fromEntries(
      roles.map((role, i) => [role, `#${prefix}0${i + 1}0${i + 1}0${i + 1}`]),
    );
  return {
    ...actual,
    GUIDE_COLORS: { dark: palette("A"), light: palette("B") },
  };
});

const THEMES: [string | null, GuideTheme][] = [
  [null, "dark"],
  ["light", "light"],
];
const textOf = (n: { props: { children?: unknown } }) =>
  [n.props.children].flat(Infinity).join("");
async function draw(
  element: React.ReactElement,
  stored: string | null,
): Promise<ReactTestRenderer> {
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(withTheme(element, stored));
  });
  return tree;
}
const textStyle = (tree: ReactTestRenderer, content: string | RegExp) =>
  flatStyle(
    tree.root.find(
      (n) =>
        (n.type as unknown) === "Text" &&
        (typeof content === "string"
          ? textOf(n) === content
          : content.test(textOf(n))),
    ).props.style,
  );
describe("each screen takes each colour from its role in the palette", () => {
  it("the sign-out question: the sheet, the title, the note and hints, the answers and the focus ring", async () => {
    for (const [stored, theme] of THEMES) {
      const c = GUIDE_COLORS[theme];
      const tree = await draw(
        <SignOutQuestion
          onStay={jest.fn()}
          onSignOut={() => "started"}
          keys={{ current: null }}
          now={() => 0}
        />,
        stored,
      );
      const panel = tree.root.find(
        (n) =>
          (n.type as unknown) === "View" &&
          flatStyle(n.props.style).position === "absolute",
      );
      expect(flatStyle(panel.props.style).backgroundColor).toBe(c.sheet);
      expect(textStyle(tree, "Sign out?").color).toBe(c.textPrimary);
      expect(textStyle(tree, /^You'll need/).color).toBe(c.textSecondary);
      // The hint row: the key cap and its outline in the palette, then what it does in the quieter text.
      expect(textStyle(tree, "OK")).toMatchObject({
        color: c.textPrimary,
        borderColor: c.keyCapStroke,
      });
      expect(textStyle(tree, "Choose").color).toBe(c.textSecondary);
      // The focus starts on "Stay signed in": a ring in the accent and no fill (Fire `panelFocus`); the other answer has none.
      const answers = tree.root.findAll(
        (n) => (n.type as unknown) === "Text" && n.props.role === "button",
      );
      expect(flatStyle(answers[0].props.style)).toMatchObject({
        color: c.textPrimary,
        borderColor: c.focusFill,
      });
      expect(flatStyle(answers[0].props.style).backgroundColor).toBeUndefined();
      expect(flatStyle(answers[1].props.style).borderColor).toBe("transparent");
      act(() => tree.unmount());
    }
  });

  it("the settings sheet: the sheet, the title, the flags, the labels, the values and the focus ring", async () => {
    for (const [stored, theme] of THEMES) {
      const c = GUIDE_COLORS[theme];
      const tree = await draw(
        <SettingsSheet
          onClose={jest.fn()}
          onRow={jest.fn()}
          keys={{ current: null }}
          libraries
        />,
        stored,
      );
      const panel = tree.root.find(
        (n) =>
          (n.type as unknown) === "View" &&
          flatStyle(n.props.style).position === "absolute",
      );
      expect(flatStyle(panel.props.style).backgroundColor).toBe(c.sheet);
      expect(textStyle(tree, "Settings").color).toBe(c.textPrimary);
      expect(textStyle(tree, "PICTURE").color).toBe(c.sectionFlag);
      expect(textStyle(tree, "Appearance").color).toBe(c.textPrimary);
      expect(textStyle(tree, theme === "dark" ? "Dark" : "Light").color).toBe(
        c.textSecondary,
      );
      expect(textStyle(tree, "Next").color).toBe(c.textSecondary);
      // The first row is focused: the ring, and no fill (Fire `panelFocus`).
      const rows = tree.root.findAll(
        (n) =>
          (n.type as unknown) === "View" &&
          flatStyle(n.props.style).borderColor === c.focusFill,
      );
      expect(rows).toHaveLength(1);
      expect(flatStyle(rows[0].props.style).backgroundColor).toBeUndefined();
      act(() => tree.unmount());
    }
  });
});
