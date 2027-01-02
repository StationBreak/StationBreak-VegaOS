import { COLLECTIONS_DEFAULT } from "../libraries/collectionsSetup";
import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { Stop } from "@amazon-devices/react-native-svg";
import type { Library } from "@stationbreak/core";
import { LibrariesScreen } from "../libraries/LibrariesScreen";
import { SettingsSheet } from "../live/SettingsSheet";
import { SignOutQuestion } from "../live/SignOutQuestion";
import { SignInScreen } from "../signin/SignInScreen";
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
  const palette = (prefix: string) => ({
    ...Object.fromEntries(
      roles.map((role, i) => [role, `#${prefix}0${i + 1}0${i + 1}0${i + 1}`]),
    ),
    screenLift: { lift: `#${prefix}00001`, edge: `#${prefix}00002` },
  });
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
const LIBS = [
  { id: "a".repeat(32), name: "Films", kind: "Movies" },
] as unknown as Library[];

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
// The drawn element (a host component), not the composite that holds the same props.
const host = (
  tree: ReactTestRenderer,
  match: (props: Record<string, unknown>) => boolean,
) =>
  tree.root.findAll(
    (n) =>
      typeof n.type === "string" && match(n.props as Record<string, unknown>),
  )[0];
const withRole = (tree: ReactTestRenderer, role: string, label: string) =>
  flatStyle(
    host(
      tree,
      (p) =>
        p.role === role &&
        (p["aria-label"] === label || p.accessibilityLabel === label),
    ).props.style,
  );

// The ground's own gradient: Stan's bezel has one too.
const groundStops = (tree: ReactTestRenderer) =>
  tree.root
    .findByProps({ id: "screenLift" })
    .findAllByType(Stop)
    .map((s) => s.props.stopColor);

const librariesElement = (list: () => Promise<never>) => (
  <LibrariesScreen
    list={list}
    save={() => Promise.resolve(true)}
    readCollections={() => Promise.resolve(COLLECTIONS_DEFAULT)}
    onFinished={() => undefined}
    onSessionLost={() => undefined}
    onBack={() => undefined}
    showStep={false}
  />
);
const OK = () =>
  Promise.resolve({ kind: "ok", value: LIBS }) as unknown as Promise<never>;

describe("each screen takes each colour from its role in the palette", () => {
  it("the libraries screen: page, title, secondary text, row and button on the card, the focus ring and the error line", async () => {
    for (const [stored, theme] of THEMES) {
      const c = GUIDE_COLORS[theme];
      const tree = await draw(librariesElement(OK), stored);
      expect(groundStops(tree)).toEqual([c.screenLift.lift, c.screenLift.edge]);
      expect(textStyle(tree, "Choose your libraries").color).toBe(
        c.textPrimary,
      );
      expect(textStyle(tree, /^StationBreak will only/).color).toBe(
        c.textSecondary,
      );
      const row = host(tree, (p) => p.role === "checkbox");
      expect(flatStyle(row.props.style)).toMatchObject({
        backgroundColor: c.card,
        borderColor: c.line,
      });
      act(() => row.props.onFocus());
      // Fire's focused row keeps its fill and takes the accent ring.
      expect(flatStyle(row.props.style)).toMatchObject({
        borderColor: c.focusFill,
        backgroundColor: c.card,
      });
      expect(withRole(tree, "button", "Continue").backgroundColor).toBe(c.card);
      act(() => tree.unmount());
      const failed = await draw(
        librariesElement(() => Promise.reject(new Error("x"))),
        stored,
      );
      // The error is a line with the problem icon (in the error colour) and its words in the text colour.
      expect(textStyle(failed, /^Something unexpected/).color).toBe(
        c.textPrimary,
      );
      act(() => failed.unmount());
    }
  });

  it("the sign-in screen: page, title, labels and placeholders, fields and buttons on the card, and the focus ring", async () => {
    for (const [stored, theme] of THEMES) {
      const c = GUIDE_COLORS[theme];
      const tree = await draw(
        <SignInScreen
          server={{ address: "media.example", name: "Synthetic" }}
          showStep={false}
          onEditAddress={() => undefined}
          onLeave={() => undefined}
          onSignIn={() => Promise.resolve({ ok: true })}
          onDemo={() => undefined}
          availability={() => ({
            password: true,
            quickConnect: true,
            unavailableReason: null,
          })}
          onQuickConnect={() => ({
            cancel: () => undefined,
            finished: Promise.resolve(),
          })}
        />,
        stored,
      );
      expect(groundStops(tree)).toEqual([c.screenLift.lift, c.screenLift.edge]);
      expect(textStyle(tree, "Sign in to Synthetic").color).toBe(c.textPrimary);
      const input = host(
        tree,
        (p) => p["aria-label"] === "Username" && p.placeholder !== undefined,
      );
      expect(input.props.placeholderTextColor).toBe(c.textSecondary);
      expect(flatStyle(input.props.style)).toMatchObject({
        color: c.textPrimary,
        backgroundColor: c.card,
      });
      const button = host(
        tree,
        (p) => p.role === "button" && p.accessibilityLabel === "Use demo data",
      );
      expect(flatStyle(button.props.style).backgroundColor).toBe(c.card);
      act(() => button.props.onFocus());
      // Fire's focused button: the accent fill (the field's ring is the accent too).
      expect(flatStyle(button.props.style)).toMatchObject({
        borderColor: c.focusFill,
        backgroundColor: c.focusFill,
      });
      act(() => tree.unmount());
    }
  });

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
