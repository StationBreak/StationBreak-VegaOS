import React from "react";
import * as ReactNative from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { T0, MIN, dayOf } from "./testFixtures";
import { GUIDE_COLORS } from "../layout/guideTheme";
import { scaleFor } from "../layout/designScale";
import { flatStyle, withTheme } from "../layout/testing";
import { Guide } from "./Guide";

// The channel column as Fire's `ChannelCell` (feature/guide/.../ui/GuideGrid.kt, GuideBands.kt).

let mockHandler: (event: {
  eventType: string;
  eventKeyAction: number;
}) => void = () => undefined;
jest.mock("@amazon-devices/react-native-kepler", () => ({
  useTVEventHandler: (h: typeof mockHandler) => {
    mockHandler = h;
  },
}));
jest.mock("../debugTrace", () => ({
  trace: jest.fn(),
  errorClass: () => "error",
}));

const C = GUIDE_COLORS.dark;
const s = scaleFor(ReactNative.Dimensions.get("window").width);
// Numbers either side of the band edges: Tots, Tots, Kids, Adults.
const DAYS = [1, 2, 40, 200].map((n) =>
  dayOf(n, [[0, 60, `p${n}`, 0]], null, {
    kind: "custom",
    rules: { maxRating: null },
  }),
);

const guide = (currentChannel: number | null, days = DAYS) => (
  <Guide
    days={days}
    nowMs={T0 + 10 * MIN}
    describe={() => null}
    currentChannel={currentChannel}
    onTune={jest.fn()}
    onClose={jest.fn()}
    dayEndMs={T0 + 1440 * MIN}
  />
);

function mount(
  currentChannel: number | null = 2,
  days = DAYS,
): ReactTestRenderer {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(guide(currentChannel, days));
  });
  return tree;
}

const press = (eventType: string) => {
  act(() => mockHandler({ eventType, eventKeyAction: 0 }));
  act(() => mockHandler({ eventType, eventKeyAction: 1 }));
};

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
    expect(style.width).toBe(s(180));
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
    expect(dividers[0]).toMatchObject({ height: s(4), width: s(180) });
    // Centred on the rows' boundary: the tile sits s(1) under it, half the divider is s(2).
    expect(dividers[0].top).toBe(-s(3));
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

  it("drops the tile's focus line, number and outline while the menu is open", () => {
    const tree = mount(null);
    const marks = () => [
      part(tree, 1, "guide-tile-line")?.borderColor,
      numberStyle(tree, 1).color,
      part(tree, 1, "guide-tile-focus") === null,
    ];
    press("menu");
    expect(marks()).toEqual([C.line, C.textSecondary, true]);
    press("menu");
    press("left");
    expect(marks()).toEqual([C.line, C.textSecondary, false]);
    press("menu");
    expect(marks()).toEqual([C.line, C.textSecondary, true]);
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
    expect(hosts(tree, "guide-tile-focus")).toHaveLength(1);
  });

  it("keeps the plain line and resting number with focus on the column, unless playing", () => {
    // Fire's `focusOf` is null on the column: only the outline says where focus is.
    // Focus opens on the playing channel's row.
    const tree = mount(2);
    press("left");
    expect(part(tree, 2, "guide-tile-focus")).not.toBeNull();
    expect(part(tree, 2, "guide-tile-line")?.borderColor).toBe(C.line);
    expect(numberStyle(tree, 2).color).toBe(C.textPrimary);
    press("up");
    expect(part(tree, 1, "guide-tile-focus")).not.toBeNull();
    expect(part(tree, 1, "guide-tile-line")?.borderColor).toBe(C.line);
    expect(numberStyle(tree, 1).color).toBe(C.textSecondary);
  });

  it("gives the first visible row no divider when the row scrolled off above it is in another band", () => {
    const days = [1, 40, 41, 42, 43, 44, 200].map((n) =>
      dayOf(n, [[0, 60, `p${n}`, 0]], null, {
        kind: "custom",
        rules: { maxRating: null },
      }),
    );
    const tree = mount(null, days);
    for (let i = 0; i < 5; i++) press("down");
    // Channel 1 (Tots) is now above the window, and 40 (Kids) is its first row.
    expect(
      tree.root.findAll((n) => n.props.accessibilityLabel === "1 Channel 1"),
    ).toHaveLength(0);
    expect(part(tree, 40, "guide-band-divider")).toBeNull();
    expect(hosts(tree, "guide-band-divider")).toHaveLength(0);
  });

  it("moves the playing marker when the channel changes", () => {
    const tree = mount(2);
    act(() => tree.update(guide(40)));
    expect(part(tree, 2, "guide-tile-playing")).toBeNull();
    expect(part(tree, 40, "guide-tile-playing")).not.toBeNull();
    expect(hosts(tree, "guide-tile-playing")).toHaveLength(1);
  });

  it("keeps a four digit number clear of the playing bar", () => {
    const tree = mount(1000, [
      dayOf(1000, [[0, 60, "a", 0]], null, {
        kind: "custom",
        rules: { maxRating: null },
      }),
    ]);
    const bar = part(tree, 1000, "guide-tile-playing")!;
    const box = numberStyle(tree, 1000);
    const start =
      (flatStyle(tile(tree, 1000).props.style).paddingHorizontal as number) +
      (box.marginLeft as number);
    expect(start).toBeGreaterThan((bar.left as number) + (bar.width as number));
    // Four of Manrope Medium's tabular digits are 55 design px at this size: they fit, so none spills back over the bar.
    expect(box.width).toBeGreaterThanOrEqual(s(55));
  });

  it("takes the Light theme's colours", async () => {
    const L = GUIDE_COLORS.light;
    let tree!: ReactTestRenderer;
    await act(async () => {
      tree = create(withTheme(guide(2), "light"));
    });
    expect(flatStyle(tile(tree, 2).props.style).backgroundColor).toBe(L.card);
    expect(part(tree, 2, "guide-tile-playing")?.backgroundColor).toBe(
      L.textPrimary,
    );
    expect(part(tree, 2, "guide-tile-stripe")?.backgroundColor).toBe(
      L.band.tots,
    );
  });
});
