import React from "react";
import { StyleSheet, Text } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { DAY_START, MIN, dayOf } from "../live/liveFixtures";
import { GUIDE_COLORS, withAlpha } from "../layout/guideTheme";
import { Guide } from "./Guide";
import { paletteFor } from "./guidePalette";
import { floorToSlot } from "./guideModel";

// The clock strip and the now line, as Fire's `ClockStrip` and `NowLine` (ui/GuideGrid.kt), at 1920 wide (2 px a dp). Synthetic days.

let mockKeys: (e: { eventType: string; eventKeyAction: number }) => void;
jest.mock("@amazon-devices/react-native-kepler", () => ({
  useTVEventHandler: (h: typeof mockKeys) => {
    mockKeys = h;
  },
}));

// The module itself: a spy on the `react-native` namespace does not reach the guide's import.
jest.mock("react-native/Libraries/Utilities/useWindowDimensions", () => ({
  __esModule: true,
  default: () => ({ width: 1920, height: 1080, scale: 1, fontScale: 1 }),
}));

// The window starts on an epoch half hour, which is :15 or :45 local at a :45 offset, so the labels are worked out from it.
// Monday 6 July 2026, from 11:00 PM (11:15 PM at a :45 offset), so the window crosses midnight in any time zone.
const ORIGIN = floorToSlot(new Date(2026, 6, 6, 23, 15).getTime());
const NOW = ORIGIN + 10 * MIN;
const FROM = (ORIGIN - DAY_START) / MIN;
const clock = (ms: number) => {
  const d = new Date(ms);
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${d.getHours() % 12 || 12}:${mm} ${d.getHours() < 12 ? "AM" : "PM"}`;
};
const [FIRST, SECOND, THIRD] = [0, 30, 60].map((m) => clock(ORIGIN + m * MIN));
const base = dayOf(1, [
  [FROM, FROM + 180, "a", 0],
  [FROM + 180, FROM + 360, "b", 0],
]);
const DAYS = [
  {
    ...base,
    channel: {
      ...base.channel,
      source: { kind: "custom", rules: { maxRating: null } },
    },
  },
] as unknown as React.ComponentProps<typeof Guide>["days"];

const guide = (nowMs: number) => (
  <Guide
    days={DAYS}
    nowMs={nowMs}
    describe={() => null}
    onTune={jest.fn()}
    onClose={jest.fn()}
    dayEndMs={DAY_START + (FROM + 1440) * MIN}
  />
);

function mount(nowMs = NOW): ReactTestRenderer {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(guide(nowMs));
  });
  return tree;
}
const host = (tree: ReactTestRenderer, id: string) =>
  tree.root.findAll((n) => typeof n.type === "string" && n.props.testID === id);
const styleOf = (node: { props: { style?: unknown } }) =>
  StyleSheet.flatten(node.props.style as never) as Record<string, unknown>;
const textNamed = (tree: ReactTestRenderer, s: string) =>
  tree.root
    .findAllByType(Text)
    .find((t) => [t.props.children].flat().join("") === s)!;
const gridWidth = (tree: ReactTestRenderer) =>
  styleOf(host(tree, "guide-ticks")[0]!).width as number;
const nowLeft = (tree: ReactTestRenderer) =>
  styleOf(host(tree, "guide-now")[0]!).left as number;

const C = GUIDE_COLORS.dark;
const P = paletteFor(C);

describe("the clock strip", () => {
  it("is 20 dp tall with the upper-cased day and time in 11 sp secondary", () => {
    const tree = mount();
    expect(styleOf(host(tree, "guide-clock")[0]!).height).toBe(40);
    expect(styleOf(textNamed(tree, `MON ${clock(NOW)}`))).toMatchObject({
      fontSize: 22,
      color: P.dim,
    });
  });

  it("labels each half hour 6 dp right of its tick, with the weekday only where the day changes", () => {
    const tree = mount();
    const quarter = gridWidth(tree) / 4;
    [FIRST!, SECOND!, `Tue ${THIRD}`].forEach((label, i) => {
      expect(styleOf(textNamed(tree, label))).toMatchObject({
        left: expect.closeTo(i * quarter + 12),
        fontSize: 22,
        color: P.dim,
      });
    });
    expect(host(tree, "guide-tick").map(styleOf)).toEqual(
      [0, 1, 2, 3].map((i) =>
        expect.objectContaining({
          left: expect.closeTo(i * quarter),
          width: 2,
          height: 12,
          bottom: 2,
          backgroundColor: P.line,
        }),
      ),
    );
  });

  it("has a 1 dp rule along its foot, on to both screen edges", () => {
    const rule = styleOf(host(mount(), "guide-rule")[0]!);
    expect(rule).toMatchObject({
      bottom: 0,
      height: 2,
      backgroundColor: P.line,
    });
    expect(rule.left as number).toBeLessThanOrEqual(0);
    expect(rule.right as number).toBeLessThanOrEqual(0);
  });
});

describe("the now line", () => {
  it("is a 6 dp triangle on the strip's foot over a 1 dp rail at the rail alpha", () => {
    const tree = mount();
    expect(styleOf(host(tree, "guide-now")[0]!)).toMatchObject({
      top: -12,
      width: 12,
    });
    const path = host(tree, "guide-now")[0]!.find(
      (n) => (n.type as unknown) === "Path",
    );
    expect(path.props).toMatchObject({
      d: "M0 0H12L6 12Z",
      fill: C.nowLine,
    });
    expect(styleOf(host(tree, "guide-now-rail")[0]!)).toMatchObject({
      top: 12,
      bottom: 0,
      left: 5,
      width: 2,
      backgroundColor: withAlpha(C.nowLine, C.nowRailAlpha),
    });
  });

  it("stands 10 of the 120 minutes into the grid, past the channel column, centred on the time", () => {
    const tree = mount();
    expect(nowLeft(tree)).toBeCloseTo(188 + (gridWidth(tree) * 10) / 120 - 6);
  });

  it("stands at the time of now and moves with it", () => {
    const tree = mount();
    const before = nowLeft(tree);
    act(() => tree.update(guide(NOW + 15 * MIN)));
    expect(nowLeft(tree) - before).toBeCloseTo(gridWidth(tree) / 8);
  });

  it("starts the window at the next half hour once now reaches it (Fire `tick`)", () => {
    const tree = mount();
    const before = nowLeft(tree);
    act(() => tree.update(guide(NOW + 30 * MIN)));
    expect(nowLeft(tree)).toBeCloseTo(before);
  });

  it("goes with the page: not drawn once now is left of the window", () => {
    const tree = mount();
    act(() => mockKeys({ eventType: "right", eventKeyAction: 0 }));
    expect(textNamed(tree, FIRST!)).toBeUndefined();
    expect(host(tree, "guide-now")).toHaveLength(0);
  });
});
