// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import React from "react";
import * as ReactNative from "react-native";
import { Image, StyleSheet } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { StarterCatalog } from "@stationbreak/core";
import { tagLineOf } from "./channelBox";
import { DAY_START, MIN, dayOf } from "../live/liveFixtures";
import * as quietGate from "../input/quietGate";
import { GUIDE_COLORS } from "../layout/guideTheme";
import { KeyHintRow } from "../layout/KeyHintRow";
import { hintRank } from "../layout/keyHints";
import { hintLine } from "../layout/testing";
import { BandFlag } from "../layout/BandFlag";
import { Guide } from "./Guide";
import { TagRow } from "./TagRow";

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
function onChannel(
  source: unknown = { kind: "starter", recipeKey: "little-farm" },
  props: Partial<React.ComponentProps<typeof Guide>> = {},
): ReactTestRenderer {
  const base = dayOf(40, [
    [0, 60, "a", 0],
    [60, 120, "b", 0],
  ]);
  const days = [
    { ...base, channel: { ...base.channel, source } },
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
        {...props}
      />,
    );
  });
  press("left");
  return tree;
}

const down = (eventType: string) =>
  act(() => mockKeys?.({ eventType, eventKeyAction: 0 }));

/** A whole press: down, then release. */
const press = (eventType: string) => {
  down(eventType);
  act(() => mockKeys?.({ eventType, eventKeyAction: 1 }));
};

const texts = (tree: ReactTestRenderer) =>
  tree.root
    .findAll((n) => (n.type as unknown) === "Text")
    .map((n) => n.children.join(""));

/** Family Mode as LiveScreen tells the guide (`guideLocked`). */
const FAMILY_MODE = { lockedMenu: ["about", "channels", "signOut"] as const };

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
    const nodes = box.findAll(() => true);
    expect(nodes.indexOf(mark)).toBeLessThan(
      nodes.findIndex((n) => n.children.join("") === "CHANNEL 40"),
    );
  });

  it("falls back to the channel's initials in the large box when it has no mark", () => {
    const box = onChannel({ kind: "custom" }).root.find(
      (n) =>
        n.props.testID === "channel-identity" && n.type === ReactNative.View,
    );
    expect(box.findAllByType(Image)).toHaveLength(0);
    const mark = box.find((n) => n.props.box !== undefined);
    expect(mark.props.box).toEqual({ width: 200, height: 112 });
    expect(mark.props.initials).toBe("C4");
    expect(
      mark
        .findAll((n) => (n.type as unknown) === "Text")
        .map((n) => n.children.join("")),
    ).toEqual(["C4"]);
  });

  it("draws the channel's tags through TagRow", () => {
    const row = onChannel().root.findByType(TagRow);
    expect(row.props.tags).toEqual([
      { kind: "plain", text: expect.stringMatching(/^KIDS/) },
      { kind: "plain", text: "BUILT-IN" },
    ]);
    // Fire's `keyCapStroke`, not the secondary text colour.
    expect(row.props.stroke).toBe(GUIDE_COLORS.dark.keyCapStroke);
  });

  it("sizes the tag line at Fire's 13 sp on 15, and On now / Next at 11 sp", () => {
    const tree = onChannel();
    const little = StarterCatalog.recipes.find((r) => r.key === "little-farm");
    const tagLine = tagLineOf({
      kind: "starter",
      kid: true,
      ceiling: null,
      personality: little?.personality ?? null,
    });
    const style = textStyle(tree, tagLine?.text ?? "");
    expect(style.fontSize).toBe(26);
    expect(style.lineHeight).toBe(30);
    const onNow = tree.root
      .findAll((n) => (n.type as unknown) === "Text")
      .filter((n) => /^On now: | min left/.test(n.children.join("")));
    expect(onNow).toHaveLength(2);
    for (const part of onNow) {
      expect(StyleSheet.flatten(part.props.style).fontSize).toBe(22);
    }
  });

  it("sizes the words as Fire's 11, 20 and 10 sp", () => {
    const tree = onChannel();
    expect(textStyle(tree, "CHANNEL 40").fontSize).toBe(22);
    expect(textStyle(tree, "Channel 40").fontSize).toBe(40);
    expect(textStyle(tree, "KIDS · 34-66").fontSize).toBe(20);
  });
});

describe("Guide channel column hint", () => {
  it("is Fire's key-cap row, not a text line in the box", () => {
    const tree = onChannel();
    // Fire `HintRow` on the channel column: the cap is the arrow, and it is read out as drawn.
    expect(hintLine(tree)).toBe(
      "OK About this channel   \u25B8 Back to programmes   Menu Open the menu",
    );
    expect(textStyle(tree, "\u25B8").borderColor).toBe(
      GUIDE_COLORS.dark.keyCapStroke,
    );
    expect(textStyle(tree, "OK Watch \u00B7 Right Programmes")).toBeUndefined();
    const pairs = tree.root.findByType(KeyHintRow).props.pairs;
    // The way out is the last pair a narrow row drops.
    expect(pairs.map(hintRank)).toEqual([1, 0, 3]);
  });
});

describe("Guide channel column OK", () => {
  const source = { kind: "starter", recipeKey: "little-farm" };
  const BACK = "BACK  Return to the guide";

  it("opens the About sheet, not the channel; Back returns to the column", () => {
    const onTune = jest.fn();
    let backPress: () => boolean = () => false;
    jest
      .spyOn(ReactNative.BackHandler, "addEventListener")
      .mockImplementation((_event, handler) => {
        backPress = handler as () => boolean;
        return { remove: jest.fn() } as unknown as ReturnType<
          typeof ReactNative.BackHandler.addEventListener
        >;
      });
    const tree = onChannel(source, { onTune });
    press("select");
    expect(onTune).not.toHaveBeenCalled();
    expect(texts(tree)).toEqual(expect.arrayContaining(["Watch", BACK]));
    act(() => {
      backPress();
    });
    expect(texts(tree)).not.toContain(BACK);
    expect(hintLine(tree)).toContain("About this channel");
  });

  it("watches the channel from the sheet (Fire's Watch action)", () => {
    const onTune = jest.fn();
    const tree = onChannel(source, { onTune });
    press("select");
    expect(textStyle(tree, "Watch").borderColor).toBe(
      GUIDE_COLORS.dark.focusFill,
    );
    press("select");
    expect(onTune).toHaveBeenCalledWith(40);
    expect(texts(tree)).not.toContain(BACK);
  });

  it.each([
    ["on the column", []],
    ["on the menu's About", ["menu"]],
  ])("a held OK %s opens the sheet and does not Watch", (_where, before) => {
    const onTune = jest.fn();
    const tree = onChannel(source, { onTune });
    before.forEach(press);
    down("select");
    down("select");
    down("select");
    expect(onTune).not.toHaveBeenCalled();
    expect(texts(tree)).toContain(BACK);
    // Released and pressed again, it watches.
    act(() => mockKeys?.({ eventType: "select", eventKeyAction: 1 }));
    press("select");
    expect(onTune).toHaveBeenCalledTimes(1);
  });

  it("keeps a held OK a repeat for as long as its repeats keep coming", () => {
    let at = 0;
    jest.spyOn(quietGate, "monotonicMs").mockImplementation(() => at);
    const onTune = jest.fn();
    onChannel(source, { onTune });
    for (; at <= 2000; at += 500) down("select");
    expect(onTune).not.toHaveBeenCalled();
  });

  it("takes OK again after the window when its release never came", () => {
    let at = 0;
    jest.spyOn(quietGate, "monotonicMs").mockImplementation(() => at);
    const onTune = jest.fn();
    onChannel(source, { onTune });
    down("select");
    at = 701;
    down("select");
    expect(onTune).toHaveBeenCalledWith(40);
  });

  it("takes OK again after another key when its release never came", () => {
    jest.spyOn(quietGate, "monotonicMs").mockReturnValue(0);
    const onTune = jest.fn();
    onChannel(source, { onTune });
    down("select");
    down("up");
    down("select");
    expect(onTune).toHaveBeenCalledWith(40);
  });

  it("does nothing with Family Mode on, and offers no OK", () => {
    const onTune = jest.fn();
    const tree = onChannel(source, { ...FAMILY_MODE, onTune });
    expect(hintLine(tree)).toBe(
      "\u25B8 Back to programmes   Menu Open the menu",
    );
    press("select");
    expect(onTune).not.toHaveBeenCalled();
    expect(texts(tree)).not.toContain(BACK);
  });
});

describe("Guide first cell's Left hint", () => {
  const PAIR = "\u25C2 About this channel";

  it("says Left reaches About from a row's first cell only", () => {
    const tree = onChannel();
    press("right");
    expect(hintLine(tree)).toContain(`OK Watch   ${PAIR}   Back`);
    expect(tree.root.findByType(KeyHintRow).props.pairs.map(hintRank)).toEqual([
      1, 2, 0,
    ]);
    press("right");
    expect(hintLine(tree)).not.toContain(PAIR);
  });

  it("says nothing of it with Family Mode on", () => {
    // Right from the column is back on the row's first cell, where only Family Mode keeps the pair away.
    const tree = onChannel(undefined, FAMILY_MODE);
    press("right");
    expect(hintLine(tree)).toBe("OK Watch   Back Open the menu");
  });
});
