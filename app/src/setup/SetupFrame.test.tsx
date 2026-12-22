// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React from "react";
import { Dimensions, StyleSheet } from "react-native";
import { RadialGradient, Stop } from "@amazon-devices/react-native-svg";
import { act } from "react-test-renderer";
import { GuideThemeProvider } from "../layout/GuideThemeContext";
import { GUIDE_COLORS } from "../layout/guideTheme";
import { SetupButton, SetupScaffold } from "./SetupFrame";
import { mount } from "./testing";

// Fire's `FocusStyle`: a focused button fills with the accent and takes ink text; at rest it has an edge.
describe("a setup button's focus (Fire's FocusStyle)", () => {
  const style = (node: { props: { style?: unknown } }) =>
    StyleSheet.flatten(node.props.style as never) as Record<string, unknown>;

  it("rests on a line, fills with the accent when focused, and keeps its edge when it loses focus", () => {
    const tree = mount(<SetupButton label="Test" onPress={() => undefined} />);
    const button = () =>
      tree.root.find(
        (n) =>
          n.props.role === "button" && typeof n.props.onFocus === "function",
      );
    const colors = GUIDE_COLORS.dark;
    expect(style(button()).borderColor).toBe(colors.line);
    expect(style(button()).backgroundColor).toBe(colors.card);
    act(() => (button().props.onFocus as () => void)());
    expect(style(button()).backgroundColor).toBe(colors.focusFill);
    const label = tree.root.findAll(
      (n) =>
        (
          StyleSheet.flatten(n.props.style as never) as
            { color?: string } | undefined
        )?.color === colors.focusText,
    );
    expect(label.length).toBeGreaterThan(0);
    act(() => (button().props.onBlur as () => void)());
    expect(style(button()).backgroundColor).toBe(colors.card);
    act(() => tree.unmount());
  });

  it("the screen's main button has the heavier cream edge at rest", () => {
    const tree = mount(
      <SetupButton label="Get started" onPress={() => undefined} emphasis />,
    );
    const button = tree.root.find(
      (n) => n.props.role === "button" && typeof n.props.onFocus === "function",
    );
    expect(style(button).borderColor).toBe(GUIDE_COLORS.dark.textPrimary);
    expect(style(button).borderWidth).toBe(2);
    act(() => tree.unmount());
  });

  it("is a pill, as tv-material's ButtonDefaults.ContainerShape, and never grows on focus", () => {
    const tree = mount(<SetupButton label="Test" onPress={() => undefined} />);
    const button = () =>
      tree.root.find(
        (n) =>
          n.props.role === "button" && typeof n.props.onFocus === "function",
      );
    act(() => (button().props.onFocus as () => void)());
    expect(style(button()).borderRadius).toBe(999);
    expect(style(button()).transform).toBeUndefined();
    act(() => tree.unmount());
  });
});

// Fire's `screenLift`: a circle from the middle of the screen, 0.8 of its longer side, behind the setup column.
describe("a setup screen's ground (Fire's screenLift)", () => {
  it.each([
    ["dark", "#2E2A25", "#151412"],
    ["light", "#F5F1E7", "#E6DFD0"],
  ] as const)("%s: lifts from the middle to the edge", (theme, lift, edge) => {
    const tree = mount(
      <GuideThemeProvider theme={theme} setTheme={() => undefined}>
        <SetupScaffold cue={null}>{null}</SetupScaffold>
      </GuideThemeProvider>,
    );
    const { width, height } = Dimensions.get("window");
    expect(tree.root.findByType(RadialGradient).props).toMatchObject({
      gradientUnits: "userSpaceOnUse",
      cx: width / 2,
      cy: height / 2,
      r: Math.max(width, height) * 0.8,
    });
    expect(tree.root.findAllByType(Stop).map((s) => s.props.stopColor)).toEqual(
      [lift, edge],
    );
    // The column's own scroller paints nothing over the ground.
    const content = tree.root.findAll(
      (n) => n.props.testID === "setup-content",
    )[0];
    expect(
      (StyleSheet.flatten(content.props.style) as { backgroundColor?: string })
        .backgroundColor,
    ).toBeUndefined();
    act(() => tree.unmount());
  });
});
