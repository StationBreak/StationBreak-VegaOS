import React from "react";
import * as ReactNative from "react-native";
import { Image } from "react-native";
import { act, create } from "react-test-renderer";
import { DAY_START, MIN, dayOf } from "../live/liveFixtures";
import { Guide } from "./Guide";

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

const withSource = (source: unknown) => {
  const base = dayOf(1, [[0, 60, "a", 0]]);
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
    const tree = mount(withSource({ kind: "custom" }));
    expect(tree.root.findAllByType(Image)).toHaveLength(0);
  });
});
