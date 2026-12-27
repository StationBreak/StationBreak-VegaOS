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
let mockStopThrows = false;
let mockOrder: "first-registered" | "last-registered" = "first-registered";
jest.mock("@amazon-devices/react-native-kepler", () => ({
  useKeplerAppStateManager: () => ({
    getComponentInstance: () => ({}),
    getCurrentState: () => "active",
    addAppStateListener: () => ({ remove: () => undefined }),
  }),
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
}));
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
    releaseNow = jest.fn();
    stop = jest.fn(() => {
      // A real failure of the sign-out's first step (the player cannot be stopped): the question must say so and ask again.
      if (mockStopThrows) throw new Error("synthetic");
      return Promise.resolve();
    });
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
  lineup: { catalogVersion: 12, channels: [], movedNotices: [] },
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
  mockStopThrows = false;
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
  // A failure left on would make the screen's own teardown throw too.
  mockStopThrows = false;
  act(() => mounted?.unmount());
  mounted = null;
  jest.restoreAllMocks();
  jest.useRealTimers();
});

/** One remote event: every listener in turn (in the order the platform happens to use), the app re-rendered between them. */
function event(eventType: string, action: number): void {
  const all = [...listeners];
  const turn = mockOrder === "first-registered" ? all : all.reverse();
  for (const l of turn)
    act(() => l.current({ eventType, eventKeyAction: action }));
}
/** A key pressed and let go (an OK with no release is a held OK); with `action` 1, the release alone. */
function remote(eventType: string, action = 0): void {
  event(eventType, action);
  if (action === 0) event(eventType, 1);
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

async function openGuide(over: Partial<LiveScreenProps> = {}): Promise<void> {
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
    kidsLock: null,
    playback: source,
    onExit: jest.fn(),
    onSignOut,
    ...over,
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

const edit = jest.fn(() =>
  Promise.resolve({ kind: "saved" as const, lineup: RUN.lineup }),
);
/** `RUN` with one channel moved from 47 to 100, under a user of its own (what was told of is remembered per user). */
function movedRun(userId: string): LineupResult {
  const id = { idKind: "ChannelId", value: "starter:moved" };
  return {
    ...RUN,
    edit,
    lineup: {
      catalogVersion: 12,
      serverId: "server",
      userId,
      channels: [{ id, nameOverride: "Synthetic Hour", source: {} }],
      movedNotices: [
        {
          id,
          from: 47,
          to: 100,
          day: BigInt(Math.floor(DAY_START / 86_400_000)),
        },
      ],
    },
  } as unknown as LineupResult;
}

describe.each(["first-registered", "last-registered"] as const)(
  "the moved-channels note over the guide, listeners called %s first",
  (which) => {
    beforeEach(() => {
      mockOrder = which;
      edit.mockClear();
    });

    it("shows when the guide opens; OK closes it, saves that it was told, and does not press on the guide", async () => {
      await openGuide({ run: movedRun(`ok ${which}`) });
      settle();
      expect(shown()).toContain("A channel moved");
      expect(shown()).toContain("Synthetic Hour");
      expect(shown()).toContain("47 → 100");
      expect(mockGuideProps?.disabled).toBe(true);
      remote("select");
      settle();
      expect(shown()).not.toContain("A channel moved");
      expect(edit).toHaveBeenCalledWith(
        { kind: "acknowledgeMoved" },
        expect.any(BigInt),
      );
      expect(mockGuideProps?.disabled).toBe(false);
      expect(shown()).not.toContain("ACCOUNT");
    });

    it("Back closes only the note", async () => {
      await openGuide({ run: movedRun(`back ${which}`) });
      settle();
      platformBack();
      settle();
      expect(shown()).not.toContain("A channel moved");
      expect(mockGuideProps?.disabled).toBe(false);
      expect(edit).toHaveBeenCalledTimes(1);
    });
  },
);

// The error screen, reached by a REAL failure (S9): the sign-out's first step throws, through the real Settings sheet, the real question and the
// real LiveScreen (nothing in between is a stand-in). Fire's wording: "Something went wrong. Try again." (`SignOutViewModel` failed = true); the
// question stays up and asks again, nothing was signed out, and the next press, once the failure is gone, signs out.
describe("the sign-out question's error step, from a real failure", () => {
  async function toSignOutAnswer(): Promise<void> {
    await openGuide();
    remote("select");
    settle();
    // The sheet opens on Appearance; Sign out is three rows below (Screen fit and the channel-change style between).
    for (let i = 0; i < 3; i++) {
      remote("down");
      settle();
    }
    remote("select");
    settle();
    expect(shown()).toContain("Sign out?");
    // The focus starts on Stay signed in; Down moves it to Sign out. The question ignores a press right after it opens (a held key must not
    // answer it), so the clock moves on first.
    act(() => {
      jest.advanceTimersByTime(1500);
    });
    remote("down");
    settle();
    // And a Select too soon after the last key is not an answer either.
    act(() => {
      jest.advanceTimersByTime(1500);
    });
  }

  it("a throw in the first step shows 'Something went wrong. Try again.', keeps the question up, and signs nothing out", async () => {
    await toSignOutAnswer();
    expect(shown()).not.toContain("Something went wrong");
    // The failure begins at the sign-out's first step (stopping the player), not before.
    mockStopThrows = true;
    remote("select");
    settle();
    // The error path was reached: the words are on the screen, the question is still up, and no sign-out ran.
    expect(shown().includes("Something went wrong. Try again.")).toBe(true);
    expect(shown().includes("Sign out?")).toBe(true);
    expect(onSignOut).not.toHaveBeenCalled();
  });

  it("the error words go with the next key, and a press once the failure is gone signs out", async () => {
    await toSignOutAnswer();
    mockStopThrows = true;
    remote("select");
    settle();
    expect(shown()).toContain("Something went wrong. Try again.");
    // The next key clears the words; the question asks again.
    remote("up");
    settle();
    expect(shown()).not.toContain("Something went wrong");
    expect(shown()).toContain("Sign out?");
    // The failure is gone: Down to Sign out and Select now signs out (the question reopened as a fresh asking).
    mockStopThrows = false;
    remote("down");
    settle();
    act(() => {
      jest.advanceTimersByTime(1500);
    });
    remote("select");
    await act(async () => {
      jest.advanceTimersByTime(100);
    });
    expect(onSignOut).toHaveBeenCalledTimes(1);
  });

  it("without a failure there are no error words (the proof is not vacuous)", async () => {
    await toSignOutAnswer();
    remote("select");
    // The sign-out runs after its reporting step (a promise): let it settle.
    await act(async () => {
      jest.advanceTimersByTime(100);
    });
    expect(shown()).not.toContain("Something went wrong");
    expect(onSignOut).toHaveBeenCalledTimes(1);
  });
});
