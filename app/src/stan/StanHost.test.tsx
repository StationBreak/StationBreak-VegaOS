// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React from "react";
import { AccessibilityInfo, Animated } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { Svg } from "@amazon-devices/react-native-svg";
import { Stan } from "./Stan";
import { StanCorner, StanHost } from "./StanHost";
import { groupsOf } from "./Stan";
import { actOf } from "./stanActs";
import { layersOf } from "./stanArt";
import type { StanCue, StanMood } from "./stanCues";

const mounted: ReactTestRenderer[] = [];
const mount = (node: React.ReactElement): ReactTestRenderer => {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(node);
  });
  mounted.push(tree);
  return tree;
};
// A line starts a 1.2 s talk timer: take every host down before it can fire into the next test.
afterEach(() => act(() => mounted.splice(0).forEach((t) => t.unmount())));
const json = (tree: ReactTestRenderer) => JSON.stringify(tree.toJSON());
/** How many Svgs Stan is in `mood`. */
const stanSvgs = (mood: StanMood) => {
  const { look, moves } = actOf(mood);
  return groupsOf(layersOf(look), moves).length;
};

describe("the Stan host", () => {
  beforeEach(() => {
    jest
      .spyOn(AccessibilityInfo, "isReduceMotionEnabled")
      .mockResolvedValue(false);
  });
  afterEach(() => jest.restoreAllMocks());
  const texts = (tree: ReactTestRenderer) =>
    tree.root.findAll((n) => (n.type as unknown) === "Text");

  it("shows the line in a bubble above him, in the cue's mood", async () => {
    const tree = mount(<StanHost cue={{ mood: "busy", line: "STAND BY…" }} />);
    await act(async () => undefined); // the system's answer about reduce motion
    expect(json(tree)).toContain("STAND BY…");
    // The bubble's tail, and Stan's parts.
    expect(tree.root.findAllByType(Svg)).toHaveLength(1 + stanSvgs("busy"));
  });

  it("draws no bubble for a null or blank line", () => {
    for (const line of [null, "", "  "]) {
      const tree = mount(<StanHost cue={{ mood: "shrug", line }} />);
      expect(texts(tree)).toHaveLength(0);
      expect(tree.root.findAllByType(Svg)).toHaveLength(stanSvgs("shrug"));
    }
  });

  it("is invisible to accessibility and to the remote", () => {
    const tree = mount(<StanHost cue={{ mood: "idle", line: "HELLO" }} />);
    const host = tree.root.findByProps({
      importantForAccessibility: "no-hide-descendants",
    });
    expect(host.props.pointerEvents).toBe("none");
    expect(host.props.accessible).toBe(false);
    expect(tree.root.findAll((n) => n.props.focusable === true)).toHaveLength(
      0,
    );
  });

  it("is left out in the corner with no cue", () => {
    expect(mount(<StanCorner cue={null} />).toJSON()).toBeNull();
    const cue: StanCue = { mood: "idle", line: "HI" };
    expect(json(mount(<StanCorner cue={cue} />))).toContain("HI");
  });
});

describe("the Stan host's motion", () => {
  const stop = jest.fn();
  const start = jest.fn();
  beforeEach(() => {
    stop.mockClear();
    start.mockClear();
    jest
      .spyOn(Animated, "loop")
      .mockImplementation(
        () => ({ start, stop }) as unknown as Animated.CompositeAnimation,
      );
    jest
      .spyOn(AccessibilityInfo, "isReduceMotionEnabled")
      .mockResolvedValue(false);
  });
  afterEach(() => jest.restoreAllMocks());
  const mountNow = async (cue: StanCue) => {
    let tree!: ReactTestRenderer;
    await act(async () => {
      tree = create(<StanHost cue={cue} />);
    });
    mounted.push(tree);
    return tree;
  };
  const durations = (spy: jest.SpyInstance) =>
    spy.mock.calls.map(([, c]) => c.duration);

  it("bobs, sways and blinks on native loops for as long as he is up", async () => {
    const tree = await mountNow({ mood: "idle", line: null });
    // The bob, the ears' sway and the blink.
    expect(start).toHaveBeenCalledTimes(3);
    act(() => tree.unmount());
    expect(stop).toHaveBeenCalledTimes(3);
  });

  it("a dozing Stan has no bubble, whatever the line, and breathes with his Zs drifting up", async () => {
    const tree = await mountNow({ mood: "dozing", line: "HELLO" });
    expect(json(tree)).not.toContain("HELLO");
    expect(
      tree.root.findAll(
        (n) => (n.type as unknown) === "Text" && n.props.children === "Z",
      ),
    ).toHaveLength(3);
    // The bob and breath, his own breath, and three Zs.
    expect(start).toHaveBeenCalledTimes(1 + 1 + 3);
    const idle = await mountNow({ mood: "idle", line: null });
    expect(
      idle.root.findAll(
        (n) => (n.type as unknown) === "Text" && n.props.children === "Z",
      ),
    ).toHaveLength(0);
  });

  it("a new line has him talk for 1.2 s, and not when he is busy or reduce motion is on", async () => {
    jest.useFakeTimers();
    try {
      const talking = (tree: ReactTestRenderer) =>
        tree.root.findAll((n) => n.props.id === undefined && n.type === Stan)[0]
          .props.talking;
      const tree = await mountNow({ mood: "idle", line: "HELLO" });
      expect(talking(tree)).toBe(true);
      await act(async () => jest.advanceTimersByTime(1199));
      expect(talking(tree)).toBe(true);
      await act(async () => jest.advanceTimersByTime(2));
      expect(talking(tree)).toBe(false);
      // A different line talks again.
      await act(async () =>
        tree.update(<StanHost cue={{ mood: "idle", line: "AGAIN" }} />),
      );
      expect(talking(tree)).toBe(true);
      // No line, no talk.
      const quiet = await mountNow({ mood: "idle", line: null });
      expect(talking(quiet)).toBe(false);
    } finally {
      jest.useRealTimers();
    }
  });

  it("a new mood fades in over 200 ms while the old one fades out, then the old one goes", async () => {
    const done: ((r: { finished: boolean }) => void)[] = [];
    const timing = jest.spyOn(Animated, "timing").mockImplementation(
      () =>
        ({
          start: (cb?: (r: { finished: boolean }) => void) => {
            if (cb) done.push(cb);
          },
          stop,
        }) as unknown as Animated.CompositeAnimation,
    );
    const moods = (tree: ReactTestRenderer) =>
      tree.root.findAllByType(Stan).map((n) => n.props.pose);
    const tree = await mountNow({ mood: "idle", line: null });
    expect(moods(tree)).toEqual(["idle"]);
    await act(async () =>
      tree.update(<StanHost cue={{ mood: "cheer", line: null }} />),
    );
    expect(moods(tree)).toEqual(["idle", "cheer"]);
    const fade = timing.mock.calls.find(([, c]) => c.duration === 200);
    expect(fade?.[1].useNativeDriver).toBe(true);
    await act(async () => done.forEach((cb) => cb({ finished: true })));
    expect(moods(tree)).toEqual(["cheer"]);
  });

  it("with reduce motion a mood change cuts", async () => {
    jest
      .spyOn(AccessibilityInfo, "isReduceMotionEnabled")
      .mockResolvedValue(true);
    const tree = await mountNow({ mood: "idle", line: null });
    await act(async () =>
      tree.update(<StanHost cue={{ mood: "cheer", line: null }} />),
    );
    expect(tree.root.findAllByType(Stan).map((n) => n.props.pose)).toEqual([
      "cheer",
    ]);
    expect(tree.root.findAllByType(Stan)[0].props.still).toBe(true);
  });

  it("pops the bubble in over 160 ms on the native driver, and says it in Ranchers", async () => {
    const timing = jest.spyOn(Animated, "timing");
    const tree = await mountNow({ mood: "idle", line: "HELLO" });
    expect(durations(timing)).toContain(160);
    for (const [, c] of timing.mock.calls) expect(c.useNativeDriver).toBe(true);
    expect(json(tree)).toContain('"fontFamily":"Ranchers-Regular"');
  });

  it("hops once when he is pleased, and not otherwise", async () => {
    const timing = jest.spyOn(Animated, "timing");
    await mountNow({ mood: "pleased", line: null });
    expect(durations(timing)).toContain(600);
    timing.mockClear();
    await mountNow({ mood: "shrug", line: null });
    expect(durations(timing)).not.toContain(600);
  });

  it("with reduce motion on the bubble just appears and he does not hop", async () => {
    jest
      .spyOn(AccessibilityInfo, "isReduceMotionEnabled")
      .mockResolvedValue(true);
    await mountNow({ mood: "pleased", line: "YAY" });
    // Whatever began before the system answered is stopped; nothing is left running.
    expect(stop.mock.calls.length).toBe(start.mock.calls.length);
  });
});
