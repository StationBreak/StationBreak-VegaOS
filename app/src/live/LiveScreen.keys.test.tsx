// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React from "react";
import { BackHandler } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { LineupResult } from "../data";
import { DAY_START, FULL, MIN, dayOf } from "./liveFixtures";
import { LiveScreen, type LiveScreenProps } from "./LiveScreen";
import type { PlaybackSource } from "./playbackSource";

// The remote's keys through the REAL Settings sheet and the REAL sign-out question, with a `useTVEventHandler` that keeps every listener (as
// the platform's does) and delivers one event to each in turn, a render in between (the worst case: React has re-rendered before the next
// listener runs). The press that opens Settings must not reach the sheet, OK on Stay must not reopen the question through the sheet, and
// Back with the question up must close only the question, whichever listener the platform calls first.

type KeyEvent = { eventType: string; eventKeyAction: number };
type Listener = { current: (e: KeyEvent) => void };
const listeners: Listener[] = [];
let mockOrder: "first-registered" | "last-registered" = "first-registered";
jest.mock(
  "@amazon-devices/react-native-kepler",
  () => ({
    useKeplerAppStateManager: () => ({ getComponentInstance: () => ({}) }),
    useTVEventHandler: (handler: (e: KeyEvent) => void) => {
      const react = jest.requireActual<typeof import("react")>("react");
      const ref = react.useRef(handler);
      ref.current = handler;
      react.useEffect(() => {
        listeners.push(ref);
        return () => {
          listeners.splice(listeners.indexOf(ref), 1);
        };
      }, []);
    },
  }),
  { virtual: true },
);
jest.mock("../debugTrace", () => ({
  trace: jest.fn(),
  traceFields: jest.fn(),
  errorClass: () => "error",
}));
jest.mock(
  "@amazon-devices/react-native-w3cmedia",
  () => ({
    KeplerMediaControlHandler: class {},
    KeplerVideoSurfaceView: () => null,
    KeplerCaptionsView: () => null,
  }),
  { virtual: true },
);
jest.mock("./player/w3cPlatform", () => ({
  w3cPlatform: {},
  setMediaControlTarget: jest.fn(),
  clearMediaControlTarget: jest.fn(),
}));
jest.mock("./player/playerController", () => ({
  PlayerController: class {
    start = jest.fn();
    stop = jest.fn(() => Promise.resolve());
    dropEngine = jest.fn();
    pause = jest.fn();
    resume = jest.fn();
    positionMs = jest.fn(() => null);
    dropPosition = jest.fn();
    attachSurface = jest.fn();
    detachSurface = jest.fn();
    attachCaptions = jest.fn();
    detachCaptions = jest.fn();
    debugSnapshot = jest.fn(() => null);
  },
}));
// The guide listens to the remote as the real one does (its Select on the menu's Settings), and is otherwise a stand-in.
let mockGuideProps: {
  onMenu: (item: "channels" | "settings" | "signOut") => void;
  disabled?: boolean;
} | null = null;
jest.mock("../guide/Guide", () => ({
  Guide: (props: typeof mockGuideProps) => {
    mockGuideProps = props;
    const keys = (
      jest.requireMock("@amazon-devices/react-native-kepler") as {
        useTVEventHandler: (h: (e: KeyEvent) => void) => void;
      }
    ).useTVEventHandler;
    keys((e) => {
      if (e.eventKeyAction !== 1 && e.eventType === "select") {
        if (mockGuideProps?.disabled !== true)
          mockGuideProps?.onMenu("settings");
      }
    });
    return null;
  },
}));

const DAYS = [dayOf(1, FULL), dayOf(2, [[0, 24 * 60, "c", 0]])];
const RUN = {
  days: DAYS,
  daysAt: () => DAYS,
  describe: () => null,
} as unknown as LineupResult;

let mounted: ReactTestRenderer | null = null;
let backHandlers: Array<() => boolean> = [];
const onSignOut = jest.fn();

beforeEach(() => {
  jest.useFakeTimers({ now: DAY_START + 10 * MIN });
  listeners.length = 0;
  backHandlers = [];
  mockGuideProps = null;
  onSignOut.mockClear();
  jest.spyOn(BackHandler, "addEventListener").mockImplementation((_e, h) => {
    backHandlers.push(h as () => boolean);
    return {
      remove: () => {
        backHandlers.splice(backHandlers.indexOf(h as () => boolean), 1);
      },
    } as unknown as ReturnType<typeof BackHandler.addEventListener>;
  });
});
afterEach(() => {
  act(() => mounted?.unmount());
  mounted = null;
  jest.restoreAllMocks();
  jest.useRealTimers();
});

/** One remote event: every listener in turn (in the order the platform happens to use), the app re-rendered between them. */
function remote(eventType: string, action = 0): void {
  const all = [...listeners];
  const turn = mockOrder === "first-registered" ? all : all.reverse();
  for (const l of turn)
    act(() => l.current({ eventType, eventKeyAction: action }));
}
/** The platform's Back: the last handler registered is asked first, and the first that says it took the key ends it (RN's BackHandler). */
function platformBack(): void {
  act(() => {
    for (let i = backHandlers.length - 1; i >= 0; i--) {
      if (backHandlers[i]()) return;
    }
  });
}
const settle = () =>
  act(() => {
    jest.advanceTimersByTime(5);
  });
const shown = () => JSON.stringify(mounted?.toJSON());

async function openGuide(): Promise<void> {
  const answers: Array<(t: unknown) => void> = [];
  const source = {
    describe: jest.fn(
      () =>
        new Promise((answer) => answers.push(answer as (t: unknown) => void)),
    ),
    release: jest.fn(),
    rememberFailedCopy: jest.fn(),
    prepare: jest.fn(),
  } as unknown as PlaybackSource;
  const props: LiveScreenProps = {
    run: RUN,
    playback: source,
    onExit: jest.fn(),
    onSignOut,
  };
  act(() => {
    mounted = create(<LiveScreen {...props} />);
  });
  await act(async () => answers[0]({ kind: "hlsMse", tag: "first" }));
  // The platform's Back on the picture opens the guide.
  platformBack();
  expect(mockGuideProps).not.toBeNull();
}

describe.each(["first-registered", "last-registered"] as const)(
  "the remote through the real sheet and question, listeners called %s first",
  (which) => {
    beforeEach(() => {
      mockOrder = which;
    });

    it("the press that opens Settings does not reach the sheet (no question opens from it)", async () => {
      await openGuide();
      remote("select");
      settle();
      expect(shown()).toContain("Settings");
      expect(shown()).toContain("ACCOUNT");
      expect(shown()).not.toContain("Sign out?");
    });

    it("OK on Sign out asks; OK on Stay signed in closes the question and leaves the sheet up, with no question again", async () => {
      await openGuide();
      remote("select");
      settle();
      // The sheet opens on Appearance; Sign out is three rows below it (Screen fit and the channel-change style between).
      remote("down");
      settle();
      remote("down");
      settle();
      remote("down");
      settle();
      remote("select");
      settle();
      expect(shown()).toContain("Sign out?");
      remote("select");
      settle();
      expect(shown()).not.toContain("Sign out?");
      expect(shown()).toContain("ACCOUNT");
      expect(onSignOut).not.toHaveBeenCalled();
    });

    it("Back with the question up closes only the question; Back again closes the sheet; the guide is back", async () => {
      await openGuide();
      remote("select");
      settle();
      // The sheet opens on Appearance; Sign out is three rows below it (Screen fit and the channel-change style between).
      remote("down");
      settle();
      remote("down");
      settle();
      remote("down");
      settle();
      remote("select");
      settle();
      expect(shown()).toContain("Sign out?");
      platformBack();
      settle();
      expect(shown()).not.toContain("Sign out?");
      expect(shown()).toContain("ACCOUNT");
      platformBack();
      settle();
      expect(shown()).not.toContain("ACCOUNT");
      expect(mockGuideProps?.disabled).toBe(false);
    });

    it("a release of a key reaches neither", async () => {
      await openGuide();
      remote("select");
      settle();
      remote("select", 1);
      settle();
      expect(shown()).not.toContain("Sign out?");
    });
  },
);
