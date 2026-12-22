import React from "react";
import * as ReactNative from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { T0, MIN, dayOf } from "./testFixtures";
import { GUIDE_COLORS } from "../layout/guideTheme";
import { scaleFor } from "../layout/designScale";
import { flatStyle } from "../layout/testing";
import { Guide } from "./Guide";

// The channel column as Fire's `ChannelCell` (feature/guide/.../ui/GuideGrid.kt, GuideBands.kt).

let mockHandler: (event: {
  eventType: string;
  eventKeyAction: number;
}) => void = () => undefined;
jest.mock(
  "@amazon-devices/react-native-kepler",
  () => ({
    useTVEventHandler: (h: typeof mockHandler) => {
      mockHandler = h;
    },
  }),
  { virtual: true },
);
jest.mock("../debugTrace", () => ({
  trace: jest.fn(),
  errorClass: () => "error",
}));

const C = GUIDE_COLORS.dark;
const s = scaleFor(ReactNative.Dimensions.get("window").width);
// Numbers either side of the band edges: Tots, Tots, Kids, Adults.
const DAYS = [1, 2, 40, 200].map((n) =>
  dayOf(n, [[0, 60, `p${n}`, 0]], null, { kind: "custom" }),
);

function mount(currentChannel: number | null = 2): ReactTestRenderer {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(
      <Guide
        days={DAYS}
        nowMs={T0 + 10 * MIN}
        describe={() => null}
        currentChannel={currentChannel}
        onTune={jest.fn()}
        onClose={jest.fn()}
        dayEndMs={T0 + 1440 * MIN}
      />,
    );
  });
  return tree;
}

const press = (eventType: string) =>
  act(() => mockHandler({ eventType, eventKeyAction: 0 }));

const hosts = (tree: ReactTestRenderer, testID: string) =>
  tree.root.findAll(
    (n) => (n.type as unknown) === "View" && n.props.testID === testID,
  );
const tile = (tree: ReactTestRenderer, number: number) =>
  tree.root.find(
    (n) =>
      (n.type as unknown) === "View" &&
      // The picture label says a number and name too.
      n.props.pointerEvents !== "none" &&
      String(n.props.accessibilityLabel).startsWith(`${number} Channel`),
  );
const part = (tree: ReactTestRenderer, number: number, testID: string) => {
  const found = tile(tree, number).findAll(
    (n) => (n.type as unknown) === "View" && n.props.testID === testID,
  );
  return found.length === 0 ? null : flatStyle(found[0].props.style);
};
const numberStyle = (tree: ReactTestRenderer, number: number) =>
  flatStyle(
    tile(tree, number)
      .findAllByType(ReactNative.Text)
      .find((t) => t.props.children === number)?.props.style,
  );

describe("the guide's channel column", () => {
  it("is a card tile with Fire's gap to the first cell and a 1 dp line", () => {
    const tree = mount();
    const style = flatStyle(tile(tree, 1).props.style);
    expect(style.backgroundColor).toBe(C.card);
    expect(style.borderRadius).toBe(s(4));
    expect(style.marginRight).toBe(s(8));
    expect(style.paddingHorizontal).toBe(s(4));
    expect(style.width).toBe(s(172));
    expect(part(tree, 40, "guide-tile-line")).toMatchObject({
      borderWidth: s(2),
      borderColor: C.line,
    });
  });

  it("stripes the tile in its band's colour, and Adults not at all", () => {
    const tree = mount();
    expect(part(tree, 1, "guide-tile-stripe")).toMatchObject({
      backgroundColor: C.band.tots,
      width: s(6),
    });
    expect(part(tree, 40, "guide-tile-stripe")?.backgroundColor).toBe(
      C.band.kids,
    );
    expect(part(tree, 200, "guide-tile-stripe")).toBeNull();
  });

  it("draws a divider only where a band starts between two visible rows", () => {
    const tree = mount();
    const dividers = hosts(tree, "guide-band-divider").map((d) =>
      flatStyle(d.props.style),
    );
    expect(dividers.map((d) => d.backgroundColor)).toEqual([
      C.band.kids,
      C.band.adults,
    ]);
    expect(dividers[0]).toMatchObject({ height: s(4), width: s(172) });
    // Centred on the rows' boundary: the tile sits s(4) under it, half the divider is s(2).
    expect(dividers[0].top).toBe(-s(6));
  });

  it("marks only the channel that is playing, by a bar, the number and the label", () => {
    const tree = mount(2);
    expect(part(tree, 2, "guide-tile-playing")).toMatchObject({
      backgroundColor: C.textPrimary,
      width: s(4),
      left: s(6),
      top: s(6),
      bottom: s(6),
    });
    expect(hosts(tree, "guide-tile-playing")).toHaveLength(1);
    expect(tile(tree, 2).props.accessibilityLabel).toBe("2 Channel 2, Playing");
    expect(tile(tree, 1).props.accessibilityLabel).toBe("1 Channel 1");
    press("down");
    expect(numberStyle(tree, 2).color).toBe(C.textPrimary);
    expect(numberStyle(tree, 1).color).toBe(C.textSecondary);
    expect(hosts(tree, "guide-tile-playing")).toHaveLength(1);
  });

  it("outlines the programme-focused row's tile in the key caps' stroke", () => {
    const tree = mount(null);
    expect(part(tree, 1, "guide-tile-line")?.borderColor).toBe(C.keyCapStroke);
    expect(numberStyle(tree, 1).color).toBe(C.textPrimary);
    expect(part(tree, 1, "guide-tile-focus")).toBeNull();
  });

  it("gives the tile a 2 dp accent outline, and no fill, with focus on the column", () => {
    const tree = mount(null);
    press("left");
    expect(part(tree, 1, "guide-tile-focus")).toMatchObject({
      borderWidth: s(4),
      borderRadius: s(6),
      borderColor: C.focusFill,
    });
    expect(flatStyle(tile(tree, 1).props.style).backgroundColor).toBe(C.card);
    expect(numberStyle(tree, 1).color).toBe(C.textPrimary);
    expect(hosts(tree, "guide-tile-focus")).toHaveLength(1);
  });
});
