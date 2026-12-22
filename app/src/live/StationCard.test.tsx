import React from "react";
import { AccessibilityInfo, Animated, StyleSheet } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { StationCard, headlineFit } from "./StationCard";
import { offAirSpec, TROUBLE_SPEC, tuningSpec } from "./stationCards";
import { STAN_COLORS, STAN_DETAIL_GREY, STAN_GROUND } from "../stan/stanStyle";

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
  it("is an opaque full-screen ground, lifted at the left and dotted, with the Fire's faces and colours", () => {
    const out = json(
      <StationCard spec={tuningSpec(7, "The Show")} bannerShown={true} />,
    );
    expect(out).toContain(`"backgroundColor":"${STAN_GROUND.edge}"`);
    expect(out).toContain(`"stopColor":"${STAN_GROUND.lift}"`);
    expect(out).toContain('"resizeMode":"repeat"');
    expect(out).toContain('"fontFamily":"Ranchers-Regular"');
    expect(out).toContain('"fontFamily":"SpaceMono-Bold"');
    expect(out).toContain(STAN_COLORS.dark.accent);
    expect(out).toContain(STAN_DETAIL_GREY);
    for (const word of ["PLEASE", "STAND BY", "TUNING CHANNEL 7", "The Show"]) {
      expect(out).toContain(word);
    }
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

    it("signs off with the station's name and the time of day, kept up to date", () => {
      let now = new Date(2026, 0, 5, 20, 5).getTime();
      const tree = mount(
        <StationCard
          spec={TROUBLE_SPEC}
          bannerShown={false}
          nowMs={() => now}
        />,
      );
      expect(JSON.stringify(tree.toJSON())).toContain('"StationBreak"');
      expect(JSON.stringify(tree.toJSON())).toContain('"8:05 PM"');
      now = new Date(2026, 0, 5, 20, 6).getTime();
      act(() => {
        jest.advanceTimersByTime(10_000);
      });
      expect(JSON.stringify(tree.toJSON())).toContain('"8:06 PM"');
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

    it("stops the counter's beat and the clock's tick when the card goes", () => {
      const set = jest.spyOn(global, "setInterval");
      const clear = jest.spyOn(global, "clearInterval");
      const tree = mount(
        <StationCard spec={tuningSpec(7, null)} bannerShown={true} />,
      );
      expect(set).toHaveBeenCalledTimes(2);
      expect(clear).not.toHaveBeenCalled();
      act(() => tree.unmount());
      expect(clear).toHaveBeenCalledTimes(2);
    });
  });

  it("caps every line's font scale at Fire's 1.2", () => {
    let tree!: ReactTestRenderer;
    act(() => {
      tree = create(<StationCard spec={TROUBLE_SPEC} bannerShown={false} />);
    });
    const texts = tree.root.findAll((n) => (n.type as unknown) === "Text");
    // Both headline lines, the status, the detail, the sign-off and the clock.
    expect(texts).toHaveLength(6);
    for (const text of texts) {
      expect(text.props.maxFontSizeMultiplier).toBe(1.2);
    }
    act(() => tree.unmount());
  });

  describe("the headline's shrink", () => {
    it("is 1 when the widest line fits the column, else the share that fits", () => {
      expect(headlineFit(3, 1000)).toBe(1);
      expect(headlineFit(10, 780)).toBeCloseTo(0.5);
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
