// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The builder's question panel: where it stands, and its two choices.

import React from "react";
import { StyleSheet, useWindowDimensions } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { pictureRect, type PictureRect } from "../layout/pictureRect";
import { useSafeInsets } from "../layout/ScreenFitContext";
import { SetupButton } from "../setup/SetupFrame";
import { BuilderQuestion } from "./BuilderQuestion";

jest.mock("@amazon-devices/react-native-kepler", () => ({
  TVFocusGuideView: "TVFocusGuideView",
}));
jest.mock("../setup/SetupFrame", () => ({ SetupButton: () => null }));

describe("the builder's question", () => {
  it("stands under the picture, the action first and the keeping choice focused (Fire ConfirmPanel)", () => {
    const order: string[] = [];
    let hole!: PictureRect;
    function Hole() {
      hole = pictureRect(useWindowDimensions().width, useSafeInsets());
      return null;
    }
    let tree!: ReactTestRenderer;
    act(() => {
      create(<Hole />);
      tree = create(
        <BuilderQuestion
          question={{
            text: "Delete Oaters?",
            action: "Delete",
            keep: "Cancel",
            onAction: () => order.push("action"),
          }}
          onKeep={() => order.push("keep")}
        />,
      );
    });
    const panel = tree.root.findByType("TVFocusGuideView" as never).props;
    // The focus cannot leave the two choices for the page behind.
    expect(panel).toMatchObject({
      trapFocusUp: true,
      trapFocusDown: true,
      trapFocusLeft: true,
      trapFocusRight: true,
    });
    const style = StyleSheet.flatten(panel.style) as {
      left: number;
      top: number;
      width: number;
    };
    // Left, top and width are the picture's (`pictureRect`).
    expect(style).toEqual(
      expect.objectContaining({
        left: hole.left,
        top: hole.top + hole.height,
        width: hole.width,
      }),
    );
    const [action, keep] = tree.root.findAllByType(SetupButton);
    expect([action.props.label, keep.props.label]).toEqual([
      "Delete",
      "Cancel",
    ]);
    expect([action.props.preferred, keep.props.preferred]).toEqual([
      undefined,
      true,
    ]);
    act(() => keep.props.onPress());
    expect(order).toEqual(["keep"]);
    act(() => action.props.onPress());
    expect(order).toEqual(["keep", "keep", "action"]);
    act(() => tree.unmount());
  });
});
