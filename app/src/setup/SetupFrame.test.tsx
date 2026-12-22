// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React from "react";
import { StyleSheet } from "react-native";
import { act } from "react-test-renderer";
import { GUIDE_COLORS } from "../layout/guideTheme";
import { SetupButton } from "./SetupFrame";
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
