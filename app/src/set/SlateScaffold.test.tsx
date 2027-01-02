import React from "react";
import { Image, StyleSheet, Text } from "react-native";
import { act, create, type ReactTestInstance } from "react-test-renderer";
import { GuideThemeProvider } from "../layout/GuideThemeContext";
import type { GuideTheme } from "../layout/guideTheme";
import type { ScreenFit } from "../layout/screenFit";
import { ScreenFitProvider } from "../layout/ScreenFitContext";
import { SetWordmark } from "./SetWordmark";
import { SlateScaffold } from "./SlateScaffold";
import { TUBE_IMAGES } from "./TubeFrame";

// The test window is 750 wide.
const k = 750 / 1920;

function draw({
  fit = "safe",
  theme = "dark" as GuideTheme,
  signOff = true,
} = {}) {
  let tree!: ReturnType<typeof create>;
  act(() => {
    tree = create(
      <GuideThemeProvider theme={theme} setTheme={() => undefined}>
        <ScreenFitProvider fit={fit as ScreenFit} setFit={() => undefined}>
          <SlateScaffold signOff={signOff}>
            <Text>slate</Text>
          </SlateScaffold>
        </ScreenFitProvider>
      </GuideThemeProvider>,
    );
  });
  return tree;
}

const row = (root: ReactTestInstance) =>
  StyleSheet.flatten(
    root.findByType(SetWordmark).parent!.props.style,
  ) as Record<string, number>;

describe("SlateScaffold (Fire SlateLayoutTest)", () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: new Date(2027, 0, 2, 20, 12, 30) });
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it("puts the backdrop under the content inside the tube, by appearance", () => {
    for (const [theme, tone] of [
      ["dark", "night"],
      ["light", "day"],
    ] as const) {
      const [backdrop, frame] = draw({ theme }).root.findAllByType(Image);
      expect(backdrop.props.source.testUri).toContain(`jade_glow_${tone}`);
      expect(frame.props.source).toBe(TUBE_IMAGES.slate[theme].frame);
    }
  });

  it("keeps the sign-off row flush with the tube on Edge and inside the inset on Safe", () => {
    expect(row(draw({ fit: "edge" }).root)).toMatchObject({
      left: 80 * k,
      right: 80 * k,
      top: 970 * k,
      height: 62 * k,
    });
    // Safe is 5% of the width, past the tube's side.
    expect(row(draw({ fit: "safe" }).root).left).toBe(Math.round(750 * 0.05));
  });

  it("turns the clock on the minute", () => {
    const tree = draw();
    const clock = () =>
      tree.root.findAllByType(Text).map((t) => t.props.children);
    expect(clock()).toContain("8:12 PM");
    act(() => {
      jest.advanceTimersByTime(30_000);
    });
    expect(clock()).toContain("8:13 PM");
  });

  it("leaves the row out when asked (splash and launch check)", () => {
    expect(
      draw({ signOff: false }).root.findAllByType(SetWordmark),
    ).toHaveLength(0);
  });
});
