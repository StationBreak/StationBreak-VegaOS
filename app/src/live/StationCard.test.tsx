import React from "react";
import { AccessibilityInfo, Animated, StyleSheet } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { SlateScaffold } from "../set/SlateScaffold";
import { StationCard, headlineFit, slateFlow } from "./StationCard";
import { offAirSpec, TROUBLE_SPEC, tuningSpec } from "./stationCards";
import { SET_COLORS } from "../layout/setTheme";
import { STAN_DETAIL_GREY, STAN_GROUND } from "../stan/stanStyle";
import { GuideThemeProvider } from "../layout/GuideThemeContext";

const json = (element: React.ReactElement) => {
  let tree!: ReturnType<typeof create>;
  act(() => {
    tree = create(element);
  });
  const out = JSON.stringify(tree.toJSON());
  act(() => tree.unmount());
  return out;
};

describe("StationCard", () => {
  it("is on the slate's night tube and backdrop, whatever the appearance, with the set's faces and colours", () => {
    const out = json(
      <GuideThemeProvider theme="light" setTheme={() => undefined}>
        <StationCard spec={tuningSpec(7, "The Show")} bannerShown={true} />
      </GuideThemeProvider>,
    );
    expect(out).toContain(`"backgroundColor":"${SET_COLORS.dark.chassis}"`);
    expect(out).toContain("jade_glow_night");
    expect(out).toContain('"fontFamily":"Ranchers-Regular"');
    expect(out).toContain('"fontFamily":"Jost-Bold"');
    expect(out).toContain('"fontFamily":"PlusJakartaSans-SemiBold"');
    expect(out).toContain(SET_COLORS.dark.statusAmber);
    for (const word of ["PLEASE", "STAND BY", "TUNING CHANNEL 7", "THE SHOW"]) {
      expect(out).toContain(word);
    }
  });

  it("in the guide's corner keeps the ground, with the headline and status alone", () => {
    const out = json(
      <StationCard
        spec={tuningSpec(7, "The Show")}
        bannerShown={false}
        frame={{ left: 10, top: 10, width: 320, height: 180 }}
      />,
    );
    expect(out).toContain(`"stopColor":"${STAN_GROUND.lift}"`);
    expect(out).toContain('"resizeMode":"repeat"');
    expect(out).toContain("TUNING CHANNEL 7");
    expect(out).not.toContain("THE SHOW");
    expect(out).not.toContain("jade_glow");
  });

  it("speaks in full with no banner over it, and plainly with one", () => {
    expect(
      json(<StationCard spec={TROUBLE_SPEC} bannerShown={false} />),
    ).toContain(
      '"aria-label":"Technical difficulties. Playing something else shortly."',
    );
    const under = json(<StationCard spec={TROUBLE_SPEC} bannerShown={true} />);
    expect(under).toContain('"aria-label":"Technical difficulties."');
    expect(under).not.toContain('Playing something else shortly."');
  });

  it("says nothing aloud for the stand-by card: the banner says the channel", () => {
    expect(
      json(<StationCard spec={tuningSpec(7, null)} bannerShown={true} />),
    ).not.toContain('"aria-label"');
  });

  describe("the Fire's bottom corners and counter", () => {
    beforeEach(() => {
      jest.useFakeTimers();
      jest.spyOn(Animated, "loop").mockImplementation(
        () =>
          ({
            start: jest.fn(),
            stop: jest.fn(),
          }) as unknown as Animated.CompositeAnimation,
      );
      jest
        .spyOn(AccessibilityInfo, "isReduceMotionEnabled")
        .mockResolvedValue(false);
    });
    afterEach(() => {
      jest.useRealTimers();
      jest.restoreAllMocks();
    });
    const mount = (el: React.ReactElement) => {
      let tree!: ReactTestRenderer;
      act(() => {
        tree = create(el);
      });
      return tree;
    };
    const lit = (tree: ReactTestRenderer) =>
      tree.root
        .findAll(
          (n) =>
            (n.type as unknown) === "View" &&
            n.props.style?.borderColor === STAN_DETAIL_GREY,
        )
        .map((n) => n.props.style.backgroundColor !== undefined);

    it("signs off with the slate's row under the tube", () => {
      const tree = mount(
        <StationCard spec={TROUBLE_SPEC} bannerShown={false} />,
      );
      expect(tree.root.findAllByType(SlateScaffold)).toHaveLength(1);
      act(() => tree.unmount());
    });

    it("the stand-by card counts blocks up to seven, holds, then starts over; other cards have none", () => {
      const tree = mount(
        <StationCard spec={tuningSpec(7, null)} bannerShown={true} />,
      );
      expect(lit(tree)).toEqual([
        false,
        false,
        false,
        false,
        false,
        false,
        false,
      ]);
      act(() => {
        jest.advanceTimersByTime(450 * 3);
      });
      expect(lit(tree)).toEqual([true, true, true, false, false, false, false]);
      act(() => {
        jest.advanceTimersByTime(450 * 4);
      });
      expect(lit(tree).every(Boolean)).toBe(true);
      act(() => {
        jest.advanceTimersByTime(450 * 3);
      });
      expect(lit(tree).some(Boolean)).toBe(false);
      act(() => tree.unmount());
      expect(
        lit(mount(<StationCard spec={offAirSpec(null)} bannerShown={false} />)),
      ).toEqual([]);
    });

    it("stops the counter's beat when the card goes", () => {
      const set = jest.spyOn(global, "setInterval");
      const clear = jest.spyOn(global, "clearInterval");
      const tree = mount(
        <StationCard spec={tuningSpec(7, null)} bannerShown={true} />,
      );
      expect(set).toHaveBeenCalledTimes(1);
      expect(clear).not.toHaveBeenCalled();
      act(() => tree.unmount());
      expect(clear).toHaveBeenCalledTimes(1);
    });
  });

  it("caps every line's font scale at Fire's 1.2", () => {
    let tree!: ReactTestRenderer;
    act(() => {
      tree = create(<StationCard spec={TROUBLE_SPEC} bannerShown={false} />);
    });
    const texts = tree.root.findAll((n) => (n.type as unknown) === "Text");
    // Both headline lines, the status and the detail (the sign-off's clock is the scaffold's).
    const own = texts.filter(
      (t) => t.props.maxFontSizeMultiplier !== undefined,
    );
    expect(own).toHaveLength(4);
    for (const text of own) {
      expect(text.props.maxFontSizeMultiplier).toBe(1.2);
    }
    act(() => tree.unmount());
  });

  it("stacks Fire's column centred in the tube, with or without a detail line (Fire SlateFlowTest)", () => {
    for (const [lines, detail] of [
      [1, false],
      [2, true],
    ] as const) {
      const flow = slateFlow(lines, detail);
      // The column runs from the headline's cap (92 over its baseline) to the counter's foot (30 under its top).
      expect((flow.headline - 92 + flow.blocks + 30) / 2).toBeCloseTo(496.5);
      expect(flow.blocks - flow.status).toBe(detail ? 65 : 28);
      expect(flow.rule - flow.headline).toBe((lines - 1) * 125 + 34);
      expect(flow.status - flow.rule).toBe(70);
    }
  });

  describe("the headline's shrink", () => {
    it("is 1 when the widest line fits the column, else the share that fits", () => {
      expect(headlineFit(3, 1000)).toBe(1);
      expect(headlineFit(10, 640)).toBeCloseTo(0.5);
    });

    it("uses the width the text engine measured over the estimate", () => {
      let tree!: ReactTestRenderer;
      act(() => {
        tree = create(<StationCard spec={TROUBLE_SPEC} bannerShown={false} />);
      });
      const line = (text: string) =>
        tree.root.findAll(
          (n) => (n.type as unknown) === "Text" && n.props.children === text,
        )[0];
      const size = (text: string) =>
        StyleSheet.flatten(line(text).props.style).fontSize as number;
      const estimated = size("NOT RIGHT");
      // The engine says the first line is 40 ems wide, far past the column: both lines shrink to the same size, by that width.
      act(() => {
        line("WELL, THAT'S").props.onTextLayout({
          nativeEvent: { lines: [{ width: 40 * size("WELL, THAT'S") }] },
        });
      });
      expect(size("NOT RIGHT")).toBeLessThan(estimated);
      expect(size("NOT RIGHT")).toBe(size("WELL, THAT'S"));
      act(() => tree.unmount());
    });
  });
});
