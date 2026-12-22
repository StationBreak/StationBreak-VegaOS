// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
/* eslint-env jest */

import React from "react";
import { StyleSheet, View } from "react-native";
import { dpFor } from "../layout/designScale";
import { GUIDE_COLORS } from "../layout/guideTheme";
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

  it("draws Fire's card: 16 dp corners, a 2 dp panel border on the ink surface, 32 dp padding, 20 dp gaps", () => {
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
    const [, card, buttons] = tree.root
      .findAllByType(View)
      .map((n) => StyleSheet.flatten(n.props.style));
    expect(card).toMatchObject({
      maxWidth: dp(720),
      padding: dp(32),
      gap: dp(20),
      backgroundColor: GUIDE_COLORS.dark.page,
      borderRadius: dp(16),
      borderWidth: dp(2),
      borderColor: GUIDE_COLORS.dark.card,
    });
    expect(buttons).toMatchObject({ gap: dp(20) });
  });
});
