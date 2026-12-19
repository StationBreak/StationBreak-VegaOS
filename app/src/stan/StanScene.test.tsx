import React from "react";
import { AccessibilityInfo, Animated } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { GuideThemeProvider } from "../layout/GuideThemeContext";
import { StanScene } from "./StanScene";
import type { CardScene as Scene } from "./stanMotion";

const stop = jest.fn();
const start = jest.fn();
let loops: jest.SpyInstance;

beforeEach(() => {
  stop.mockClear();
  start.mockClear();
  loops = jest.spyOn(Animated, "loop").mockImplementation(
    () =>
      ({
        start,
        stop,
        reset: jest.fn(),
      }) as unknown as Animated.CompositeAnimation,
  );
  jest
    .spyOn(AccessibilityInfo, "isReduceMotionEnabled")
    .mockResolvedValue(false);
});
afterEach(() => jest.restoreAllMocks());

const mount = async (scene: Scene): Promise<ReactTestRenderer> => {
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(<StanScene scene={scene} k={0.5} />);
  });
  return tree;
};
const json = (tree: ReactTestRenderer) => JSON.stringify(tree.toJSON());

// One loop per movement and per period of his parts: the figure's sway; the loops his parts share (standby: the ears' two jiggles and the 5.2 s picture;
// no signal: droop, arms, eyes and the "?"; off the air: his breath); for the sleeper, three Zs and five stars; for trouble, a second turn and four sparks.
describe("StanScene", () => {
  it.each([
    ["standby", 1 + 3 + 2],
    ["noSignal", 1 + 4 + 3],
    ["offAir", 1 + 1 + 3 + 5],
    ["trouble", 2 + 4 + 4 + 3],
  ] as const)(
    "%s starts %i native loops on mount and stops every one on unmount",
    async (scene, count) => {
      const tree = await mount(scene);
      expect(start).toHaveBeenCalledTimes(count);
      expect(stop).not.toHaveBeenCalled();
      act(() => tree.unmount());
      expect(stop).toHaveBeenCalledTimes(count);
    },
  );

  it("every loop runs on the native driver", async () => {
    const timings = jest.spyOn(Animated, "timing");
    await mount("trouble");
    for (const [, config] of timings.mock.calls) {
      expect(config.useNativeDriver).toBe(true);
    }
    expect(timings).toHaveBeenCalled();
  });

  it("the sleeper draws the asleep pose, three Zs, a moon and stars; the others do not", async () => {
    const asleep = await mount("offAir");
    const zs = asleep.root.findAll(
      (n) => (n.type as unknown) === "Text" && n.props.children === "Z",
    );
    expect(zs).toHaveLength(3);
    for (const scene of ["standby", "noSignal", "trouble"] as const) {
      const tree = await mount(scene);
      expect(
        tree.root.findAll(
          (n) => (n.type as unknown) === "Text" && n.props.children === "Z",
        ),
      ).toHaveLength(0);
    }
    // The teddy's grey is in the asleep pose only.
    expect(json(asleep)).toContain("#CFCBC2");
    expect(json(await mount("standby"))).not.toContain("#CFCBC2");
  });

  it("with reduce motion on nothing runs: Stan holds the still frame", async () => {
    jest
      .spyOn(AccessibilityInfo, "isReduceMotionEnabled")
      .mockResolvedValue(true);
    const tree = await mount("trouble");
    // The first render began its thirteen loops before the system answered; the answer stops every one, and none starts again.
    expect(start).toHaveBeenCalledTimes(13);
    expect(stop).toHaveBeenCalledTimes(13);
    act(() => tree.unmount());
    expect(start).toHaveBeenCalledTimes(13);
  });

  it("the standby scene starts moving again if reduce motion is switched off", async () => {
    const listeners: ((on: boolean) => void)[] = [];
    jest.spyOn(AccessibilityInfo, "addEventListener").mockImplementation(((
      _: string,
      fn: (on: boolean) => void,
    ) => {
      listeners.push(fn);
      return { remove: jest.fn() };
    }) as never);
    jest
      .spyOn(AccessibilityInfo, "isReduceMotionEnabled")
      .mockResolvedValue(true);
    await mount("standby");
    expect(loops).toHaveBeenCalledTimes(6); // the first, before the answer
    start.mockClear();
    await act(async () => listeners.forEach((fn) => fn(false)));
    expect(start).toHaveBeenCalledTimes(6);
  });

  it("is drawn on the Dark ground whatever the viewer's appearance, as Fire draws its cards", async () => {
    const dark = JSON.stringify((await mount("trouble")).toJSON());
    let light!: ReactTestRenderer;
    await act(async () => {
      light = create(
        <GuideThemeProvider theme="light" setTheme={() => undefined}>
          <StanScene scene="trouble" k={0.5} />
        </GuideThemeProvider>,
      );
    });
    expect(JSON.stringify(light.toJSON())).toBe(dark);
  });
});
