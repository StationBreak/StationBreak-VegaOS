import React from "react";
import { AccessibilityInfo, BackHandler, Text } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { OpeningHost, type LaunchState } from "./OpeningHost";
import { OPENING_ANNOUNCEMENT } from "./StanOpening";

// Stan's opening over the app's first screen: it plays until the app has somewhere to go and the name is in, then hands over and dissolves; a key skips
// it once there is somewhere to go; Back does nothing until then; a screen with a problem lets it go at once.

const mockKey: {
  current: ((e: { eventKeyAction: number; eventType: string }) => void) | null;
} = { current: null };
jest.mock("@amazon-devices/react-native-kepler", () => ({
  useTVEventHandler: (handler: typeof mockKey.current) => {
    mockKey.current = handler;
  },
}));

let launch!: (state: LaunchState) => void;
const back: { current: (() => boolean) | null } = { current: null };

beforeEach(() => {
  jest.useFakeTimers();
  mockKey.current = null;
  back.current = null;
  jest
    .spyOn(AccessibilityInfo, "isReduceMotionEnabled")
    .mockResolvedValue(false);
  jest
    .spyOn(BackHandler, "addEventListener")
    .mockImplementation((_, handler) => {
      back.current = handler as () => boolean;
      return {
        remove: () => {
          back.current = null;
        },
      };
    });
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const mount = async (): Promise<ReactTestRenderer> => {
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(
      <OpeningHost>
        {(onLaunch) => {
          launch = onLaunch;
          return <Text>the app</Text>;
        }}
      </OpeningHost>,
    );
  });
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
  act(async () => mockKey.current?.({ eventType, eventKeyAction }));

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

  it("Back does nothing before there is a screen to go to, and skips after", async () => {
    const tree = await mount();
    expect(back.current!()).toBe(true);
    await wait(100);
    expect(opening(tree)).toHaveLength(1);
    act(() => launch("ready"));
    await wait(100);
    expect(covered(tree)).toBe(true);
    await act(async () => {
      expect(back.current!()).toBe(true);
    });
    await wait(1);
    expect(covered(tree)).toBe(false);
  });

  it("a screen with something to say lets the opening go at once", async () => {
    const tree = await mount();
    act(() => launch("needsScreen"));
    await wait(1);
    expect(covered(tree)).toBe(false);
    await wait(400);
    expect(opening(tree)).toHaveLength(0);
  });

  it("gives Back back to the app once it has handed over", async () => {
    await mount();
    act(() => launch("needsScreen"));
    await wait(1);
    expect(back.current).toBeNull();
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
