import React from "react";
import * as ReactNative from "react-native";
import { Image } from "react-native";
import { act, create } from "react-test-renderer";
import { DAY_START, MIN, dayOf } from "../live/liveFixtures";
import { scaleFor } from "../layout/designScale";
import { Guide } from "./Guide";

const shownWidth = ReactNative.Dimensions.get("window").width;

// The guide's channel tile draws the mark of a starter channel and the initials of a custom one (Fire's GuideGrid).

jest.mock(
  "@amazon-devices/react-native-kepler",
  () => ({ useTVEventHandler: () => undefined }),
  { virtual: true },
);
jest.mock("../debugTrace", () => ({
  trace: jest.fn(),
  errorClass: () => "error",
}));

const withSource = (source: unknown, number = 1) => {
  const base = dayOf(number, [[0, 60, "a", 0]]);
  return [
    { ...base, channel: { ...base.channel, source } },
  ] as unknown as React.ComponentProps<typeof Guide>["days"];
};

function mount(days: React.ComponentProps<typeof Guide>["days"]) {
  let tree!: ReturnType<typeof create>;
  act(() => {
    tree = create(
      <Guide
        days={days}
        nowMs={DAY_START + 10 * MIN}
        describe={() => null}
        onTune={jest.fn()}
        onClose={jest.fn()}
        dayEndMs={DAY_START + 1440 * MIN}
      />,
    );
  });
  return tree;
}

beforeEach(() => {
  jest
    .spyOn(ReactNative, "useWindowDimensions")
    .mockReturnValue({ width: 1920, height: 1080, scale: 1, fontScale: 1 });
});

describe("Guide channel marks", () => {
  it("draws the mark image for a starter channel", () => {
    const tree = mount(
      withSource({ kind: "starter", recipeKey: "little-farm" }),
    );
    expect(tree.root.findAllByType(Image)).toHaveLength(1);
  });

  it("draws initials, not an image, for a custom channel", () => {
    const tree = mount(
      withSource({ kind: "custom", rules: { maxRating: null } }),
    );
    expect(tree.root.findAllByType(Image)).toHaveLength(0);
  });

  it("gives a three or four digit number room in its box, at the reference's 22 px", () => {
    for (const number of [504, 900, 1000]) {
      const tree = mount(
        withSource({ kind: "custom", rules: { maxRating: null } }, number),
      );
      const text = tree.root
        .findAllByType(ReactNative.Text)
        .find((t) => t.props.children === number);
      const style = ReactNative.StyleSheet.flatten(text?.props.style);
      expect(style.fontSize).toBe(scaleFor(shownWidth)(22));
      // Digits are about 0.6 em wide; the box has to hold all of them.
      expect(style.width).toBeGreaterThanOrEqual(
        String(number).length * style.fontSize * 0.6,
      );
      expect(text?.props.numberOfLines).toBe(1);
    }
  });

  it("labels the tile with the channel number and name, as the mark is hidden", () => {
    const tree = mount(
      withSource({ kind: "starter", recipeKey: "little-farm" }, 504),
    );
    const labelled = tree.root.findAll(
      (n) => n.props.accessibilityLabel === "504 Channel 504",
    );
    expect(labelled.length).toBeGreaterThan(0);
  });
});
