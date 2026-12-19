import React from "react";
import { AccessibilityInfo, BackHandler, Text } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { OpeningHost, type LaunchState } from "./OpeningHost";
import { OPENING_ANNOUNCEMENT } from "./StanOpening";
import { addBackListener, unlessOpening } from "./openingGate";
import { useTVEventHandler } from "@amazon-devices/react-native-kepler";

// Stan's opening over the app's first screen: it plays until the app has somewhere to go and the name is in, then hands over and dissolves; a key skips
// it once there is somewhere to go; Back does nothing until then; a screen with a problem lets it go at once.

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

let launch!: (state: LaunchState) => void;
// What the screen under the opening hears: its keys and its Backs.
const heard: string[] = [];
const backs: string[] = [];
const listeners: (() => boolean | null | undefined)[] = [];
// The platform asks the last added first.
const pressBack = () => listeners[listeners.length - 1]();
const Screen = () => {
  useTVEventHandler(
    unlessOpening((e: KeyEvent) => {
      heard.push(`${e.eventType}:${e.eventKeyAction}`);
    }),
  );
  React.useEffect(() => {
    const sub = addBackListener(() => {
      backs.push("back");
      return true;
    });
    return () => sub.remove();
  }, []);
  return <Text>the app</Text>;
};

beforeEach(() => {
  jest.useFakeTimers();
  heard.length = 0;
  mockKeys.clear();
  backs.length = 0;
  listeners.length = 0;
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

const trees: ReactTestRenderer[] = [];
const mount = async (): Promise<ReactTestRenderer> => {
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(
      <OpeningHost>
        {(onLaunch) => {
          launch = onLaunch;
          return <Screen />;
        }}
      </OpeningHost>,
    );
  });
  trees.push(tree);
  return tree;
};
const opening = (tree: ReactTestRenderer) =>
  tree.root.findAll(
    (n) =>
      n.props["aria-label"] === OPENING_ANNOUNCEMENT &&
      typeof n.type === "string",
  );
const covered = (tree: ReactTestRenderer) =>
  tree.root.findAll(
    (n) =>
      n.props["aria-hidden"] === true &&
      n.props.importantForAccessibility === "no-hide-descendants",
  ).length > 0;
const wait = (ms: number) =>
  act(async () => {
    jest.advanceTimersByTime(ms);
  });
const press = (eventType = "select", eventKeyAction = 0) =>
  act(async () => {
    for (const k of mockKeys) k.current({ eventType, eventKeyAction });
  });

describe("OpeningHost", () => {
  it("draws the opening over the app, which a screen reader does not read, and says the name once", async () => {
    const tree = await mount();
    expect(opening(tree)).toHaveLength(1);
    expect(opening(tree)[0].props["aria-live"]).toBe("polite");
    expect(covered(tree)).toBe(true);
    expect(JSON.stringify(tree.toJSON())).toContain("the app");
  });

  it("keeps playing while the app is not ready, however long", async () => {
    const tree = await mount();
    await wait(60_000);
    expect(opening(tree)).toHaveLength(1);
    act(() => launch("waiting"));
    await wait(60_000);
    expect(opening(tree)).toHaveLength(1);
  });

  it("an app ready early is handed over when the name is in (2.6 s), dissolves for 300 ms and is gone", async () => {
    const tree = await mount();
    await wait(500);
    act(() => launch("ready"));
    await wait(2000);
    expect(covered(tree)).toBe(true);
    await wait(150);
    // Handed over: the app is read and has the keys, the opening is dissolving.
    expect(covered(tree)).toBe(false);
    expect(opening(tree)).toHaveLength(1);
    await wait(400);
    expect(opening(tree)).toHaveLength(0);
  });

  it("an app ready late is handed over at once", async () => {
    const tree = await mount();
    await wait(10_000);
    act(() => launch("ready"));
    await wait(1);
    expect(covered(tree)).toBe(false);
  });

  it("a key skips it once the app is ready, and before that waits for it", async () => {
    const tree = await mount();
    await press();
    await wait(5000);
    expect(covered(tree)).toBe(true);
    act(() => launch("ready"));
    await wait(1);
    expect(covered(tree)).toBe(false);

    const second = await mount();
    act(() => launch("ready"));
    await press("down");
    await wait(1);
    expect(covered(second)).toBe(false);
  });

  it("a key's release does nothing, and Back is the back handler's alone", async () => {
    const tree = await mount();
    act(() => launch("ready"));
    await press("select", 1);
    await press("back", 0);
    await wait(100);
    expect(covered(tree)).toBe(true);
  });

  it("Back does nothing before there is a screen to go to, and skips after, and never reaches the screen under it", async () => {
    const tree = await mount();
    expect(pressBack()).toBe(true);
    await wait(100);
    expect(opening(tree)).toHaveLength(1);
    act(() => launch("ready"));
    await wait(100);
    expect(covered(tree)).toBe(true);
    await act(async () => {
      expect(pressBack()).toBe(true);
    });
    await wait(1);
    expect(covered(tree)).toBe(false);
    expect(backs).toEqual([]);
  });

  it("gives Back back to the screen once the opening has handed over", async () => {
    await mount();
    act(() => launch("needsScreen"));
    await wait(1);
    await press("back", 1);
    await wait(1);
    pressBack();
    expect(backs).toEqual(["back"]);
  });

  it("a key that skips the opening does not reach the screen under it: not its press, its repeats or its release; the next key does", async () => {
    const tree = await mount();
    act(() => launch("ready"));
    await press("select");
    await wait(1);
    expect(covered(tree)).toBe(false);
    await press("select");
    await press("select", 1);
    await wait(1);
    expect(heard).toEqual([]);
    await press("up");
    expect(heard).toEqual(["up:0"]);
  });

  it("keys before the app is ready are the opening's too", async () => {
    await mount();
    await press("down");
    await press("down", 1);
    await wait(1);
    expect(heard).toEqual([]);
  });

  it("a screen with something to say lets the opening go at once", async () => {
    const tree = await mount();
    act(() => launch("needsScreen"));
    await wait(1);
    expect(covered(tree)).toBe(false);
    await wait(400);
    expect(opening(tree)).toHaveLength(0);
  });

  it("with reduced motion, one second on the still frame, then straight away, with no dissolve", async () => {
    jest
      .spyOn(AccessibilityInfo, "isReduceMotionEnabled")
      .mockResolvedValue(true);
    const tree = await mount();
    act(() => launch("ready"));
    await wait(900);
    expect(opening(tree)).toHaveLength(1);
    await wait(200);
    expect(opening(tree)).toHaveLength(0);
  });
});
