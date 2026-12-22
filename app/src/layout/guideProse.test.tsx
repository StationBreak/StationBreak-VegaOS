// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import React from "react";
import { Dimensions, StyleSheet, type TextStyle } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { KidsPinPad } from "../kids/KidsPinPad";
import { KidsPinReset } from "../kids/KidsPinReset";
import { SettingsSheet } from "../live/SettingsSheet";
import { SignOutQuestion } from "../live/SignOutQuestion";
import { TrackPickerSheet } from "../live/TrackPickerSheet";
import { FAMILY_CAP_CHANNELS } from "@stationbreak/core";
import { PIN_PROMPTS, PIN_TITLES } from "../kids/pinPad";
import { RESET_STEPS, RESET_TITLE, statusText } from "../kids/pinReset";
import { LOCKED_NOTE, type FamilyView } from "../live/settingsSheet";
import { scaleFor } from "./designScale";
import { guideProse } from "./typography";

// The lines Fire draws with `guideProse` (1.2x line height) do so here too.

const keys = { current: null };

function render(element: React.JSX.Element): ReactTestRenderer {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(element);
  });
  return tree;
}

function expectProse(tree: ReactTestRenderer, ...words: string[]) {
  for (const w of words) {
    const node = tree.root.findAll(
      (n) => (n.type as unknown) === "Text" && n.children.join("") === w,
    )[0];
    const style = StyleSheet.flatten(node.props.style) as TextStyle;
    expect([w, style.lineHeight]).toEqual([w, style.fontSize! * 1.2]);
  }
}

// Fire's `SheetMeasures` (title 24 sp SemiBold, body 16, caption 14), two design pixels to the sp.
function expectType(
  tree: ReactTestRenderer,
  lines: readonly (readonly [string, number, "400" | "500" | "600"])[],
) {
  const s = scaleFor(Dimensions.get("window").width);
  const face = { "400": "Regular", "500": "Medium", "600": "SemiBold" };
  for (const [w, size, weight] of lines) {
    const node = tree.root.findAll(
      (n) => (n.type as unknown) === "Text" && n.children.join("") === w,
    )[0];
    const style = StyleSheet.flatten(node.props.style) as TextStyle;
    expect([w, style.fontSize, style.fontFamily]).toEqual([
      w,
      s(size),
      `Manrope-${face[weight]}`,
    ]);
  }
}

describe("Fire's sheet sizes on the sign-out question and the Family PIN panels", () => {
  it("draws the sign-out question", () => {
    const tree = render(
      <SignOutQuestion
        onStay={jest.fn()}
        onSignOut={jest.fn()}
        keys={keys}
        serverName="Home"
      />,
    );
    expectType(tree, [
      ["Sign out?", 48, "600"],
      ["Signed in to Home", 28, "400"],
      ["You'll need to sign in again on this TV.", 32, "400"],
      ["Stay signed in", 32, "500"],
      ["Sign out", 32, "500"],
    ]);
  });

  it("draws the PIN pad", async () => {
    const pressed: { current: ((eventType: string) => void) | null } = {
      current: null,
    };
    const tree = render(
      <KidsPinPad
        purpose="cap"
        cap="kids"
        submit={async () => ({ kind: "wrong", triesLeft: 2 })}
        onClose={jest.fn()}
        keys={pressed}
      />,
    );
    for (let i = 0; i < 4; i++) act(() => pressed.current?.("select"));
    await act(async () => {});
    expectType(tree, [
      [PIN_TITLES.cap, 48, "600"],
      [FAMILY_CAP_CHANNELS.kids, 28, "400"],
      [PIN_PROMPTS.current, 32, "500"],
      ["Wrong PIN. 2 tries left.", 28, "400"],
      ["1", 32, "500"],
    ]);
  });

  it("draws the reset sheet", () => {
    const tree = render(<KidsPinReset state={null} />);
    expectType(tree, [
      [RESET_TITLE, 48, "600"],
      [RESET_STEPS, 32, "400"],
      [statusText(null), 32, "500"],
    ]);
  });
});

// Fire: `maxLines = 1` with Compose's default overflow, Clip.
it("keeps the PIN pad's and the reset sheet's titles on one clipped line", () => {
  for (const [tree, title] of [
    [
      render(
        <KidsPinPad
          purpose="cap"
          cap="kids"
          submit={async () => ({ kind: "wrong", triesLeft: 2 })}
          onClose={jest.fn()}
          keys={{ current: null }}
        />,
      ),
      PIN_TITLES.cap,
    ],
    [render(<KidsPinReset state={null} />), RESET_TITLE],
  ] as const) {
    const node = tree.root.findAll(
      (n) => (n.type as unknown) === "Text" && n.children.join("") === title,
    )[0];
    expect(node.props).toMatchObject({
      numberOfLines: 1,
      ellipsizeMode: "clip",
    });
  }
});

describe("Fire's guideProse", () => {
  it("is guideText at a size with a 1.2x line", () => {
    expect(guideProse(30, "500")).toEqual({
      fontFamily: "Manrope-Medium",
      fontSize: 30,
      lineHeight: 36,
    });
  });

  it("draws the sign-out question's lines", () => {
    const tree = render(
      <SignOutQuestion
        onStay={jest.fn()}
        onSignOut={jest.fn()}
        keys={keys}
        serverName="Home"
      />,
    );
    expectProse(
      tree,
      "Signed in to Home",
      "You'll need to sign in again on this TV.",
    );
  });

  it("draws the PIN pad's cap line, prompt and notice", async () => {
    const pressed: { current: ((eventType: string) => void) | null } = {
      current: null,
    };
    const tree = render(
      <KidsPinPad
        purpose="cap"
        cap="kids"
        submit={async () => ({ kind: "wrong", triesLeft: 2 })}
        onClose={jest.fn()}
        keys={pressed}
      />,
    );
    for (let i = 0; i < 4; i++) act(() => pressed.current?.("select"));
    await act(async () => {});
    expectProse(
      tree,
      FAMILY_CAP_CHANNELS.kids,
      PIN_PROMPTS.current,
      "Wrong PIN. 2 tries left.",
    );
  });

  it("draws the reset sheet's steps and status", () => {
    const tree = render(<KidsPinReset state={null} />);
    expectProse(tree, RESET_STEPS, statusText(null));
  });

  it("draws the track picker's row", () => {
    const tree = render(
      <TrackPickerSheet
        picker={{
          kind: "audio",
          rows: [{ label: "English", current: true, pause: false }],
          focus: 0,
          heading: false,
        }}
        s={(px) => px}
        left={0}
        bottom={0}
      />,
    );
    expectProse(tree, "English");
  });

  it("draws the settings sheet's row label, locked note and help", () => {
    const tree = render(
      <SettingsSheet
        onClose={jest.fn()}
        onRow={jest.fn()}
        keys={keys}
        libraries
        family={{ known: false } as FamilyView}
      />,
    );
    const help = tree.root
      .findAll((n) => (n.type as unknown) === "Text" && !!n.props["aria-live"])
      .map((n) => n.children.join(""))[0];
    expectProse(tree, "Appearance", LOCKED_NOTE, help);
  });
});
