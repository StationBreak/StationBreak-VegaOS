// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
/* eslint-env jest */

import React from "react";
import { StyleSheet, View } from "react-native";
import { dpFor } from "../layout/designScale";
import { SET_COLORS } from "../layout/setTheme";
import { CleartextDialog } from "./CleartextDialog";
import { mount } from "./testing";

// The package is interface-only under Jest.
jest.mock("@amazon-devices/react-native-kepler", () => ({
  TVFocusGuideView: "TVFocusGuideView",
  useTVEventHandler: () => undefined,
}));

describe("CleartextDialog", () => {
  it("traps the focus on all four sides of the card", () => {
    const tree = mount(
      <CleartextDialog
        byFallback={false}
        onConfirm={() => {}}
        onCancel={() => {}}
      />,
    );
    expect(
      tree.root.findByType("TVFocusGuideView" as never).props,
    ).toMatchObject({
      trapFocusUp: true,
      trapFocusDown: true,
      trapFocusLeft: true,
      trapFocusRight: true,
    });
  });

  it("draws Fire's card in the set's night look: panel in a seam edge, the title on a jade bar, 32 dp padding, 20 dp gaps", () => {
    const tree = mount(
      <CleartextDialog
        byFallback={false}
        onConfirm={() => {}}
        onCancel={() => {}}
      />,
    );
    const dp = dpFor(
      require("react-native").Dimensions.get("window").width as number,
    );
    const set = SET_COLORS.dark;
    const [, card, title, buttons] = tree.root
      .findAllByType(View)
      .map((n) => StyleSheet.flatten(n.props.style));
    expect(card).toMatchObject({
      maxWidth: dp(720),
      padding: dp(32),
      gap: dp(20),
      backgroundColor: set.panel,
      borderRadius: dp(11),
      borderWidth: dp(1.5),
      borderColor: set.seam,
    });
    expect(title).toMatchObject({ backgroundColor: set.jade });
    expect(buttons).toMatchObject({ gap: dp(20) });
    const [cancel] = tree.root.findAll(
      (n) => n.props.role === "button" && typeof n.props.onFocus === "function",
    );
    expect(StyleSheet.flatten(cancel.props.style)).toMatchObject({
      backgroundColor: set.fieldFill,
      borderColor: set.fieldBorder,
    });
  });
});
