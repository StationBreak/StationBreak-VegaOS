import React, { useState } from "react";
import { AccessibilityInfo, Animated, BackHandler, Text } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { useTVEventHandler } from "@amazon-devices/react-native-kepler";
import {
  addBackListener,
  openingSawKey,
  unlessOpening,
} from "../stan/openingGate";
import { CheerCover, CHEER_COVER_WAIT_MS } from "./CheerCover";

// The cheer held over live TV (the Fire app's `CheerCover`): up until live TV's picture, a key, Back or the wait; the screens beneath hear nothing.

type KeyEvent = { eventKeyAction?: number; eventType: string };
const mockKeys = new Set<{ current: (e: KeyEvent) => void }>();
jest.mock("@amazon-devices/react-native-kepler", () => {
  const react = jest.requireActual("react");
  return {
    useTVEventHandler: (handler: (e: KeyEvent) => void) => {
      const ref = react.useRef(handler);
      ref.current = handler;
      react.useEffect(() => {
        mockKeys.add(ref);
        return () => mockKeys.delete(ref);
      }, []);
    },
  };
});

const heard: string[] = [];
const backs: string[] = [];
const listeners: (() => boolean | null | undefined)[] = [];
let picture!: () => void;

// Live TV under the cover, and the app's flag for it; the opening's host tells the gate about every key.
const App = () => {
  const [up, setUp] = useState(true);
  picture = () => setUp(false);
  useTVEventHandler((e: KeyEvent) => openingSawKey(e));
  useTVEventHandler(unlessOpening((e: KeyEvent) => heard.push(e.eventType)));
  React.useEffect(() => {
    const sub = addBackListener(() => {
      backs.push("back");
      return true;
    });
    return () => sub.remove();
  }, []);
  return (
    <>
      <Text>live tv</Text>
      {up && <CheerCover at={1500} onLift={() => setUp(false)} />}
    </>
  );
};

const trees: ReactTestRenderer[] = [];
const mount = async () => {
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(<App />);
  });
  trees.push(tree);
  return tree;
};
const cheer = (tree: ReactTestRenderer) =>
  JSON.stringify(tree.toJSON()).includes("Your library is ready");
const press = (eventType = "select", eventKeyAction = 0) =>
  act(async () => {
    for (const k of mockKeys) k.current({ eventType, eventKeyAction });
  });

beforeEach(() => {
  jest.useFakeTimers();
  heard.length = 0;
  backs.length = 0;
  listeners.length = 0;
  mockKeys.clear();
  jest.spyOn(BackHandler, "addEventListener").mockImplementation((_, h) => {
    listeners.push(h);
    return { remove: () => listeners.splice(listeners.indexOf(h), 1) } as never;
  });
  jest
    .spyOn(AccessibilityInfo, "isReduceMotionEnabled")
    .mockResolvedValue(false);
});
afterEach(() => {
  act(() => trees.splice(0).forEach((t) => t.unmount()));
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe("CheerCover", () => {
  it("shows the cheer over live TV, hidden from a screen reader", async () => {
    const tree = await mount();
    expect(cheer(tree)).toBe(true);
    expect(
      tree.root.findAll((n) => n.props["aria-hidden"] === true).length,
    ).toBeGreaterThan(0);
  });

  it("holds Stan's loops where the cheer had got to, not on the reduced-motion frame", async () => {
    const set = jest.spyOn(Animated.Value.prototype, "setValue");
    const loop = jest.spyOn(Animated, "loop");
    await mount();
    // The cheer's ears and arms (785 ms loop), 1500 ms in.
    expect(set).toHaveBeenCalledWith((1500 % 785) / 785);
    expect(loop).not.toHaveBeenCalled();
  });

  it("lifts when live TV has its picture", async () => {
    const tree = await mount();
    await act(async () => picture());
    expect(cheer(tree)).toBe(false);
  });

  it("lifts after the wait, and not before", async () => {
    const tree = await mount();
    await act(async () => jest.advanceTimersByTime(CHEER_COVER_WAIT_MS - 1));
    expect(cheer(tree)).toBe(true);
    await act(async () => jest.advanceTimersByTime(1));
    expect(cheer(tree)).toBe(false);
  });

  it("a key lifts it and goes no further, its release included", async () => {
    const tree = await mount();
    await press("down");
    expect(cheer(tree)).toBe(false);
    await press("down", 1);
    await act(async () => jest.advanceTimersByTime(1));
    expect(heard).toEqual([]);
    await press("down");
    expect(heard).toEqual(["down"]);
  });

  it("Back lifts it and the screen beneath does not hear it", async () => {
    const tree = await mount();
    act(() => void listeners[listeners.length - 1]());
    expect(cheer(tree)).toBe(false);
    expect(backs).toEqual([]);
  });
});
