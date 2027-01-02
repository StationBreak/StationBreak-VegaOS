// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { safeInsets } from "../layout/screenFit";
import { pictureRect } from "../layout/pictureRect";
import { SET_COLORS, SET_SCRIM } from "../layout/setTheme";
import { scaleFor } from "../layout/designScale";
import { flatStyle, TEST_WINDOW } from "../layout/testing";
import { SetPanel, SetSheetHeader, setPanelStyle } from "./SetPanel";

const draw = (element: React.JSX.Element) => {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(element);
  });
  return tree;
};

describe("the set's settings panel", () => {
  it("is Fire's 446 dp from the safe area's edge at either fit, keeps its content to the safe area, and stops short of the picture", () => {
    for (const fit of ["safe", "edge"] as const) {
      const insets = safeInsets(1920, 1080, fit);
      const style = setPanelStyle(1920, insets, SET_COLORS.dark);
      expect(style.width - insets.left).toBe(892);
      expect(style.paddingLeft).toBe(insets.left);
      expect(style.paddingTop).toBe(insets.top);
      expect(style.paddingBottom).toBe(insets.bottom);
      expect(style.paddingRight).toBe(32);
      expect(style.width).toBeLessThanOrEqual(pictureRect(1920, insets).left);
    }
  });

  it("draws the seam in the appearance's colour", () => {
    const insets = safeInsets(1920, 1080, "safe");
    for (const theme of ["dark", "light"] as const) {
      const style = setPanelStyle(1920, insets, SET_COLORS[theme]);
      expect(style.borderRightWidth).toBe(2);
      expect(style.borderRightColor).toBe(SET_COLORS[theme].seam);
    }
  });

  it("dims the screen behind only when asked", () => {
    const scrims = (element: React.JSX.Element) =>
      draw(element).root.findAll(
        (n) => (n.type as unknown) === "View" && n.props.testID === "set-scrim",
      );
    expect(scrims(<SetPanel />)).toHaveLength(0);
    const [scrim] = scrims(<SetPanel scrim />);
    expect(flatStyle(scrim.props.style).backgroundColor).toBe(SET_SCRIM);
  });

  it("heads a page with its title: a heading in Jost Bold 22 sp, on one line cut with an ellipsis as Fire's", () => {
    const title = draw(<SetSheetHeader title="Set a PIN" />).root.find(
      (n) => (n.type as unknown) === "Text" && n.props.role === "heading",
    );
    expect(title.props).toMatchObject({
      children: "Set a PIN",
      numberOfLines: 1,
      ellipsizeMode: "tail",
    });
    expect(flatStyle(title.props.style)).toMatchObject({
      fontFamily: "Jost-Bold",
      fontSize: scaleFor(TEST_WINDOW.width)(44),
    });
  });
});
