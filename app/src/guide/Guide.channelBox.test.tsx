// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import React from "react";
import * as ReactNative from "react-native";
import { Image, StyleSheet } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { DAY_START, MIN, dayOf } from "../live/liveFixtures";
import { GUIDE_COLORS } from "../layout/guideTheme";
import { BandFlag } from "../layout/BandFlag";
import { Guide } from "./Guide";

// The channel box's identity block (Fire `IdentityBlock`, GuideChannelPanel.kt). Synthetic channel.

type KeyEvent = { eventType: string; eventKeyAction: number };
let mockKeys: ((e: KeyEvent) => void) | null = null;
jest.mock(
  "@amazon-devices/react-native-kepler",
  () => ({
    useTVEventHandler: (h: (e: KeyEvent) => void) => {
      mockKeys = h;
    },
  }),
  { virtual: true },
);
jest.mock("../debugTrace", () => ({
  trace: jest.fn(),
  errorClass: () => "error",
}));

/** The guide with the focus on the channel column. */
function onChannel(): ReactTestRenderer {
  const base = dayOf(40, [[0, 60, "a", 0]]);
  const days = [
    {
      ...base,
      channel: {
        ...base.channel,
        source: { kind: "starter", recipeKey: "little-farm" },
      },
    },
  ] as unknown as React.ComponentProps<typeof Guide>["days"];
  let tree!: ReactTestRenderer;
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
  act(() => mockKeys?.({ eventType: "left", eventKeyAction: 0 }));
  return tree;
}

beforeEach(() => {
  jest
    .spyOn(ReactNative, "useWindowDimensions")
    .mockReturnValue({ width: 1920, height: 1080, scale: 1, fontScale: 1 });
  jest
    .spyOn(ReactNative.Dimensions, "get")
    .mockReturnValue({ width: 1920, height: 1080, scale: 1, fontScale: 1 });
});
afterEach(() => jest.restoreAllMocks());

const textStyle = (tree: ReactTestRenderer, words: string) =>
  StyleSheet.flatten(
    tree.root
      .findAll((n) => (n.type as unknown) === "Text")
      .find((n) => n.children.join("") === words)?.props.style,
  );

describe("Guide channel box identity", () => {
  it("draws Fire's large mark, then the number with its band flag, then the name", () => {
    const tree = onChannel();
    const box = tree.root.find(
      (n) =>
        n.props.testID === "channel-identity" && n.type === ReactNative.View,
    );
    const mark = box.find((n) => n.props.box !== undefined);
    expect(mark.props.box).toEqual({ width: 200, height: 112 });
    expect(box.findAllByType(Image)).toHaveLength(1);
    const flag = box.findByType(BandFlag);
    expect(flag.props.text).toBe("KIDS · 34-66");
    expect(flag.props.accent).toBe(GUIDE_COLORS.dark.band.kids);
    expect(flag.props.color).toBe(GUIDE_COLORS.dark.textSecondary);
    const words = box
      .findAll((n) => (n.type as unknown) === "Text")
      .map((n) => n.children.join(""));
    expect(words.slice(0, 3)).toEqual([
      "CHANNEL 40",
      "KIDS · 34-66",
      "Channel 40",
    ]);
  });

  it("sizes the words as Fire's 11, 20 and 10 sp", () => {
    const tree = onChannel();
    expect(textStyle(tree, "CHANNEL 40").fontSize).toBe(22);
    expect(textStyle(tree, "Channel 40").fontSize).toBe(40);
    expect(textStyle(tree, "KIDS · 34-66").fontSize).toBe(20);
  });
});
