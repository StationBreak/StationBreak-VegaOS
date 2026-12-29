// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The App's launch with a stored session (issue #60, docs/design/secret-store.md §3, §6): "Checking your server…" until the
// restore settles; a held restore starts the server load through the real holder and `watchSessions`; sign-in when
// nothing was restored; nothing set after an unmount or by a superseded restore; Back on the failed screen signs out.
// The screens, the load and the service are stood in for; the holder is the real one. Synthetic data only.

import { dayOf, FULL } from "./live/liveFixtures";
import React from "react";
import { BackHandler, StyleSheet, Text } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import {
  StepsCancelled,
  type MediaServerError,
  type Session,
} from "@stationbreak/core";
import type { RestoreResult } from "./session";
import type { LibraryChoices } from "./libraries/libraryChoices";
import type { StoredSelection } from "./libraries/librarySelection";
import { GUIDE_COLORS } from "./layout/guideTheme";
import { FIT_CASES, flatStyle, marginsAt, TEST_WINDOW } from "./layout/testing";
import { SessionHolder } from "./session/sessionHolder";
import { LOAD_WATCHDOG_MS, REFRESH_DELAY_MS } from "./App";
import * as readyLineModule from "./channels/readyLine";
import * as removedLibraries from "./data/removedLibraries";
import { STAY_CHECK_MS, STAY_CURRENT_MS } from "./data/stayCurrent";
import { deviceRepairs } from "./lineup/deviceLineups";
import { MAX_LOAD_MS } from "./data/serverSource";
import { RESTORE_DEADLINE_MS } from "./session/sessionService";
import { StationCard } from "./live/StationCard";
import { NO_LIBRARIES_SPEC } from "./live/stationCards";

const LOAD_HUNG = "Loading is taking too long. Choose Retry to try again.";

const mockHolder = { current: new SessionHolder() };
// How complete the next sign-out was (the service's answer).
const mockSignOutResult: { value: "complete" | "incomplete" } = {
  value: "complete",
};
const mockRestore = jest.fn<Promise<RestoreResult>, []>();
const mockStoredAddress = jest.fn<Promise<string | null>, []>(async () => null);
// What the server lists for Settings, Libraries: the one the viewer has stored, and one more.
const LIST_A = "a".repeat(32);
const LIST_B = "b".repeat(32);
const mockListLibraries = jest.fn();
const mockService = {
  signIn: jest.fn(async (): Promise<{ ok: boolean }> => ({ ok: true })),
  server: { libraries: (session: unknown) => mockListLibraries(session) },
  restore: () => mockRestore(),
  storedAddress: () => mockStoredAddress(),
  reopen: jest.fn(),
  close: jest.fn(),
  signOut: jest.fn((): Promise<"complete" | "incomplete"> => {
    mockHolder.current.clear();
    return Promise.resolve(mockSignOutResult.value);
  }),
  abandonAttempts: jest.fn(),
};
// Whether the device has a key-value store at all (jest has none): a failed read with one asks again, without one keeps nothing.
const mockStore = { present: false };
jest.mock("./storage/deviceStore", () => ({
  ...jest.requireActual("./storage/deviceStore"),
  hasDeviceStore: () => mockStore.present,
}));

// Family Mode's lock: one fake the test drives (`mockLock.set`), starting known and off. The App reads it through `createKidsLock`.
type MockLockStatus =
  | { readonly kind: "unknown" }
  | {
      readonly kind: "known";
      readonly state: {
        readonly enabled: boolean;
        readonly cap: "kids" | "family" | "teen";
        readonly pinSet: boolean;
        readonly offAir?: boolean;
      };
    };
const OFF: MockLockStatus = {
  kind: "known",
  state: { enabled: false, cap: "kids", pinSet: false },
};
const mockLock = {
  status: OFF as MockLockStatus,
  listeners: new Set<(s: MockLockStatus) => void>(),
  load: jest.fn(),
  enable: jest.fn(async () => true),
  setCap: jest.fn(async (_cap: string, _pin: string | null) => ({
    kind: "ok",
  })),
  set(next: MockLockStatus) {
    mockLock.status = next;
    for (const l of mockLock.listeners) l(next);
  },
};
// The idle fallback listens to the remote and the app state; its own test covers it (kids/useKidsIdleFallback.test.tsx).
// The first-sync screen (its own tests are firstsync/): its props are kept so a test can see what the App hands it. Its cheer ends at once,
// as a key would end it, unless a test holds it.
const mockFirstSync: {
  hold: boolean;
  props: {
    progress?: unknown;
    cheering?: boolean;
    onCheered?: (at: number) => void;
    failure?: FirstSyncFailure;
  };
} = { hold: false, props: {} };
interface FirstSyncFailure {
  message: string;
  onRetry: () => void;
  signIn: boolean;
  onBack?: () => void;
}
jest.mock("./firstsync/FirstSyncScreen", () => {
  const { useEffect } = jest.requireActual("react");
  const { Text: T, Pressable: P } = jest.requireActual("react-native");
  return {
    FirstSyncScreen: (props: {
      progress?: unknown;
      cheering?: boolean;
      onCheered?: (at: number) => void;
      failure?: FirstSyncFailure;
    }) => {
      mockFirstSync.props = props;
      useEffect(() => {
        if (props.cheering === true && !mockFirstSync.hold)
          props.onCheered?.(1500);
      });
      const f = props.failure;
      if (f !== undefined) {
        return (
          <>
            <T>Your library isn’t ready yet</T>
            <T>{f.message}</T>
            <P onPress={f.onRetry}>
              <T>{f.signIn ? "Sign in again" : "Retry"}</T>
            </P>
            {f.onBack !== undefined && (
              <P onPress={f.onBack}>
                <T>Back</T>
              </P>
            )}
          </>
        );
      }
      return (
        <T>
          {props.cheering === true ? "cheer" : "Getting your library ready"}
        </T>
      );
    },
  };
});
jest.mock("./kids/useKidsIdleFallback", () => ({
  useKidsIdleFallback: jest.fn(),
}));
jest.mock("./kids/kidsLockPlatform", () => ({
  createKidsLock: () => ({
    status: () => mockLock.status,
    load: () => mockLock.load(),
    enable: () => mockLock.enable(),
    setCap: (cap: string, pin: string | null) => mockLock.setCap(cap, pin),
    subscribe: (l: (s: MockLockStatus) => void) => {
      mockLock.listeners.add(l);
      return () => mockLock.listeners.delete(l);
    },
  }),
}));

// The libraries the viewer chose: `none` shows the picker, `chosen` loads from the ids.
const CHOSEN_IDS: ReadonlySet<string> = new Set(["a".repeat(32)]);
const CHOSEN: StoredSelection = { kind: "chosen", ids: CHOSEN_IDS };
const mockSelection = {
  load: jest.fn<Promise<StoredSelection>, [string, string]>(async () => CHOSEN),
  save: jest.fn<Promise<boolean>, [string, string, ReadonlySet<string>]>(
    async () => true,
  ),
  clear: jest.fn<Promise<boolean>, []>(async () => true),
};
// The viewer's screen fit the App's host reads at launch.
const mockGuideTheme = {
  load: jest.fn<Promise<"dark" | "light">, []>(async () => "dark"),
  save: jest.fn(async () => true),
};
const mockScreenFit = {
  load: jest.fn<Promise<"safe" | "edge">, []>(async () => "safe"),
  save: jest.fn(async () => true),
};
jest.mock("./composition", () => ({
  createAppServices: () => ({
    holder: mockHolder.current,
    media: {},
    service: mockService,
    selection: mockSelection,
    screenFit: mockScreenFit,
    guideTheme: mockGuideTheme,
    channelChange: { load: async () => "stan", save: async () => true },
  }),
}));

// The server load: each one the App starts is recorded, and settles when the test says so.
const mockLoads: {
  session: unknown;
  chosen: unknown;
  background: boolean | undefined;
  /** Whether the app still wants this load (the real source stores nothing once it does not). */
  wanted: (() => boolean) | undefined;
  /** The load's progress callback, so a test can report as the real source does. */
  progress: ((p: unknown) => void) | undefined;
  settle: (result: unknown) => void;
}[] = [];
// What the stored launch was asked with (its `background` must stay unset: the viewer waits on it).
const mockStoredArgs: { background?: boolean }[] = [];
// The stored-launch seam: off, the mock source has no `loadStored` (the launch loads at once, as the tests above expect); on, it answers with
// what a test sets and counts the calls.
const mockStored = {
  enabled: false,
  answer: null as unknown,
  calls: 0,
  afterShown: jest.fn(async () => undefined),
};
jest.mock("./data", () => {
  const actual = jest.requireActual("./data");
  return {
    ...actual,
    ServerLineupSource: class {
      readonly kind = "server";
      readonly mockSession: unknown;
      readonly mockChosen: unknown;
      constructor(
        _server: unknown,
        mockSession: unknown,
        selection: { kind: string; ids?: unknown },
      ) {
        this.mockSession = mockSession;
        this.mockChosen = selection.kind === "chosen" ? selection.ids : null;
      }
      readonly loadStored = mockStored.enabled
        ? async (args: { background?: boolean }) => {
            mockStoredArgs.push(args);
            mockStored.calls++;
            return mockStored.answer;
          }
        : undefined;
      readonly afterShown = mockStored.afterShown;
      load(args?: {
        background?: boolean;
        onProgress?: (p: unknown) => void;
        isCurrent?: () => boolean;
      }) {
        return new Promise((resolve) => {
          mockLoads.push({
            session: this.mockSession,
            chosen: this.mockChosen,
            background: args?.background,
            wanted: args?.isCurrent,
            progress: args?.onProgress,
            settle: resolve,
          });
        });
      }
    },
  };
});
// Every render of the sign-in screen, so a test can see that none happened.
const mockSignInRenders: {
  count: number;
  props: {
    initialAddress?: string | null;
    notice?: string | null;
    onDemo?: () => void;
    onLeave?: () => void;
    start?: string;
    accepted?: unknown;
    onFirstRun?: (firstRun: boolean) => void;
    onSignIn?: (input: {
      address: string;
      username: string;
      password: string;
    }) => Promise<unknown>;
  };
} = { count: 0, props: {} };
jest.mock("./setup", () => {
  const { Text: T } = jest.requireActual("react-native");
  return {
    ...jest.requireActual("./setup"),
    SetupFlow: (props: {
      initialAddress?: string | null;
      notice?: string | null;
      onDemo?: () => void;
      onLeave?: () => void;
      start?: string;
      onFirstRun?: (firstRun: boolean) => void;
    }) => {
      mockSignInRenders.count++;
      mockSignInRenders.props = props;
      return <T>sign-in screen</T>;
    },
  };
});
// The library picker: its props are kept so a test can drive what the App hands it.
const mockLibraries: {
  count: number;
  props: {
    save?: (ids: ReadonlySet<string>) => Promise<boolean>;
    onFinished?: (ids: ReadonlySet<string>) => void;
    onSessionLost?: (error: MediaServerError) => void;
    onBack?: () => void;
    showStep?: boolean;
  };
} = { count: 0, props: {} };
// "Signed in as": its props are kept so a test can press its buttons.
const mockSigned: {
  props: {
    serverName?: string | null;
    userName?: string | null;
    onContinue?: () => void;
    onSwitchUser?: () => void;
  };
} = { props: {} };
// Settings, Libraries: the panel's props are kept so a test can drive what the App hands it (its own keys and layout have their own tests).
const mockPanel: {
  count: number;
  props: {
    choices: LibraryChoices;
    stored: ReadonlySet<string> | null;
    serverName: string | null;
    onDone: () => void;
  };
} = { count: 0, props: null as never };
jest.mock("./libraries", () => {
  const { Text: T } = jest.requireActual("react-native");
  return {
    LibraryChoices: jest.requireActual("./libraries/libraryChoices")
      .LibraryChoices,
    LibrariesPanel: (props: typeof mockPanel.props) => {
      mockPanel.count++;
      mockPanel.props = props;
      return <T>libraries panel</T>;
    },
    SignedInScreen: (props: typeof mockSigned.props) => {
      mockSigned.props = props;
      return <T>signed-in screen</T>;
    },
    LibrariesScreen: (props: typeof mockLibraries.props) => {
      mockLibraries.count++;
      mockLibraries.props = props;
      return <T>libraries screen</T>;
    },
  };
});
// The live screen's props, so a test can leave through its sign-out (demo data: just back to sign-in).
const mockLive: {
  props: {
    kidsLock?: unknown;
    family?: { known: boolean; enabled: boolean; pinSet: boolean; cap: string };
    onFamily?: (intent: unknown) => void;
    pinPad?: { request: unknown; submit: unknown; onClose: () => void };
    onSignOut?: () => Promise<boolean>;
    onSignedOut?: () => void;
    onLibraries?: () => void;
    tuneRequest?: { number: number };
    onUpdate?: () => void;
    updateLine?: string | null;
    startChannel?: number | null;
    onChannels?: (about?: string) => void;
    channelsSlot?: unknown;
    onCloseSlot?: () => void;
    run?: { nowMs: bigint; channels: unknown[] };
    playback?: unknown;
  } | null;
  mounts: number;
} = { props: null, mounts: 0 };
jest.mock("./live", () => ({
  LiveScreen: (props: NonNullable<typeof mockLive.props>) => {
    mockLive.props = props;
    // Counts the times the screen is made (a remount is a retune).
    jest.requireActual("react").useEffect(() => {
      mockLive.mounts++;
    }, []);
    // The Channels screen is drawn inside the live screen (over the guide), so a test sees it only through this slot.
    return (props.channelsSlot ?? null) as React.ReactElement | null;
  },
  ServerPlaybackSource: class {},
  SyntheticPlaybackSource: class {},
  vegaCapabilities: () => ({}),
}));
const mockChannels: {
  props: {
    run?: unknown;
    onReplanning?: (
      replanning: Promise<unknown>,
      switchedOn?: ReadonlySet<string>,
    ) => void;
    onDone?: (next: unknown, watch: number | null) => void;
    leaveRef?: { current: (() => void) | null };
    about?: string;
  } | null;
} = { props: null };
jest.mock("./channels/ChannelsRoute", () => ({
  ChannelsRoute: (props: NonNullable<typeof mockChannels.props>) => {
    mockChannels.props = {
      ...props,
      // Most tests switch nothing on.
      onReplanning: (replanning, switchedOn = new Set()) =>
        props.onReplanning?.(replanning, switchedOn),
    };
    return null;
  },
}));
jest.mock("./report", () => ({
  conditions: () => ({}),
  postFocus: jest.fn(),
  postReport: jest.fn(),
}));
jest.mock("./live/report/playbackReporter", () => ({
  PlaybackReporter: class {},
}));
jest.mock("@shopify/flash-list", () => ({ FlashList: () => null }));
jest.mock("./debugTrace", () => ({ trace: jest.fn(), traceError: jest.fn() }));
// Stan's opening is drawn over the launch screen in the app. These tests are about the screens under it, so it is stood in for (the app is handed to
// the screens at once) except in its own tests below (`mockOpening.real`).
const mockOpening = { real: false };
const mockAppListeners = new Set<(state: string) => void>();
const mockAppState = {
  getCurrentState: () => "active",
  addAppStateListener: (type: string, listener: (state: string) => void) => {
    if (type === "change") mockAppListeners.add(listener);
    return { remove: () => void mockAppListeners.delete(listener) };
  },
  getComponentInstance: () => ({}),
};
jest.mock("@amazon-devices/react-native-kepler", () => ({
  useTVEventHandler: () => undefined,
  // Vega's app-state manager (the fully drawn marker listens to it).
  useKeplerAppStateManager: () => mockAppState,
}));
jest.mock("./stan/OpeningHost", () => {
  const actual = jest.requireActual("./stan/OpeningHost");
  const react = jest.requireActual("react");
  return {
    ...actual,
    OpeningHost: (props: { children: (f: () => void) => unknown }) =>
      mockOpening.real
        ? react.createElement(actual.OpeningHost, props)
        : props.children(() => undefined),
  };
});

import { App } from "./App";

const SESSION = {
  synthetic: true,
  server: { id: { value: "5".repeat(32) }, name: "Synthetic" },
  userId: { value: "7".repeat(32) },
} as unknown as Session;

function texts(tree: ReactTestRenderer): string[] {
  return tree.root
    .findAllByType(Text)
    .map((node) => [node.props.children].flat().join(""));
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

async function mount(element: React.ReactElement): Promise<ReactTestRenderer> {
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(element);
  });
  return tree;
}

/** Lets the App's 100 ms "let Loading paint" timer run, so the load is started. */
async function startLoads(): Promise<void> {
  await act(async () => {
    jest.advanceTimersByTime(150);
  });
}

describe("App launch", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockHolder.current = new SessionHolder();
    mockRestore.mockReset();
    mockStoredAddress.mockReset();
    mockStoredAddress.mockResolvedValue(null);
    mockSignInRenders.props = {};
    mockFirstSync.hold = false;
    mockFirstSync.props = {};
    mockSelection.load.mockReset();
    mockSelection.load.mockResolvedValue(CHOSEN);
    mockSelection.save.mockReset();
    mockSelection.save.mockResolvedValue(true);
    mockSelection.clear.mockReset();
    mockSelection.clear.mockResolvedValue(true);
    mockLock.status = OFF;
    mockLock.listeners.clear();
    mockLock.load.mockReset();
    mockLock.load.mockImplementation(async () => mockLock.status);
    mockLock.enable.mockClear();
    mockLock.setCap.mockClear();
    mockSigned.props = {};
    mockGuideTheme.load.mockReset();
    mockGuideTheme.load.mockResolvedValue("dark");
    mockScreenFit.load.mockReset();
    mockScreenFit.load.mockResolvedValue("safe");
    mockLibraries.count = 0;
    mockLibraries.props = {};
    mockPanel.count = 0;
    mockListLibraries.mockReset();
    mockListLibraries.mockResolvedValue({
      kind: "ok",
      value: [
        { id: LIST_A, name: "Films", kind: "Movies" },
        { id: LIST_B, name: "Shows", kind: "TvShows" },
      ],
    });
    mockStore.present = false;
    mockService.signOut.mockClear();
    mockSignOutResult.value = "complete";
    mockLive.props = null;
    mockChannels.props = null;
    mockLive.mounts = 0;
    mockService.close.mockClear();
    mockLoads.length = 0;
    mockSignInRenders.count = 0;
    mockStored.enabled = false;
    mockStored.answer = null;
    mockStored.calls = 0;
    mockStoredArgs.length = 0;
    mockStored.afterShown.mockClear();
  });
  afterEach(() => {
    jest.useRealTimers();
    mockOpening.real = false;
  });

  it("Stan's opening covers the launch screen until launch has a screen, then lets the app through (on a screen with a problem, at once)", async () => {
    mockOpening.real = true;
    const opening = (tree: ReactTestRenderer) =>
      tree.root.findAll(
        (n) =>
          typeof n.type === "string" &&
          n.props["aria-label"] === "StationBreak",
      ).length;
    const covered = (tree: ReactTestRenderer) =>
      tree.root.findAll(
        (n) => n.props.importantForAccessibility === "no-hide-descendants",
      ).length > 0;
    jest.useFakeTimers();
    const restore = deferred<RestoreResult>();
    mockRestore.mockReturnValue(restore.promise);
    const tree = await mount(<App />);
    expect(opening(tree)).toBe(1);
    expect(covered(tree)).toBe(true);
    // Still checking: it plays on, however long.
    await act(async () => {
      jest.advanceTimersByTime(30_000);
    });
    expect(covered(tree)).toBe(true);
    await act(async () => {
      restore.resolve({ kind: "signedOut", address: null });
    });
    expect(texts(tree)).toContain("sign-in screen");
    // Ready late (30 s in): handed over at once, and gone after its dissolve.
    await act(async () => {
      jest.advanceTimersByTime(1);
    });
    expect(covered(tree)).toBe(false);
    await act(async () => {
      jest.advanceTimersByTime(400);
    });
    expect(opening(tree)).toBe(0);
    act(() => tree.unmount());
  });

  it("draws the launch screen in the palette of the viewer's appearance (Dark by default, Light when chosen)", async () => {
    for (const theme of ["dark", "light"] as const) {
      mockGuideTheme.load.mockResolvedValue(theme);
      mockRestore.mockReturnValue(deferred<RestoreResult>().promise);
      const tree = await mount(<App />);
      const screen = tree.root.find(
        (n) =>
          (n.type as unknown) === "View" &&
          flatStyle(n.props.style).backgroundColor === GUIDE_COLORS[theme].page,
      );
      expect(screen).toBeDefined();
      expect(JSON.stringify(tree.toJSON())).toContain(
        GUIDE_COLORS[theme].textPrimary,
      );
      act(() => tree.unmount());
    }
  });

  it("keeps the launch screen's content to the safe area of the viewer's screen fit (5% by default, 1.5% on Edge)", async () => {
    for (const [stored, share] of FIT_CASES) {
      mockScreenFit.load.mockResolvedValue(stored === null ? "safe" : "edge");
      mockRestore.mockReturnValue(deferred<RestoreResult>().promise);
      const tree = await mount(<App />);
      expect(texts(tree)).toContain("Checking your server…");
      // The setup frame's padding, on its scroll content: the safe area at the sides and the foot, the top at a tenth of the height (Fire's
      // `TOP_OFFSET`), and nothing reserved for Stan on a line with no cue.
      const content = tree.root.find((n) => n.props.testID === "setup-content");
      const style = flatStyle(content.props.contentContainerStyle);
      const [side, edge] = marginsAt(share);
      expect([style.paddingLeft, style.paddingRight]).toEqual([side, side]);
      expect([style.paddingTop, style.paddingBottom]).toEqual([
        TEST_WINDOW.height * 0.1,
        edge,
      ]);
      act(() => tree.unmount());
    }
  });

  it('shows "Checking your server…" while the restore runs, then sign-in when nothing was restored', async () => {
    const restore = deferred<RestoreResult>();
    mockRestore.mockReturnValue(restore.promise);
    const tree = await mount(<App />);
    expect(texts(tree)).toContain("Checking your server…");
    expect(texts(tree)).not.toContain("sign-in screen");
    await act(async () => {
      restore.resolve({ kind: "signedOut", address: null });
    });
    expect(texts(tree)).toContain("sign-in screen");
    expect(texts(tree)).not.toContain("Checking your server…");
    act(() => tree.unmount());
  });

  it("a held restore starts the server load for that session, through the holder", async () => {
    mockRestore.mockImplementation(async () => {
      // As the real restore does: the store and the server are asked first, so the session arrives after the App's
      // effects have subscribed.
      await Promise.resolve();
      mockHolder.current.set(SESSION);
      return { kind: "held" } as RestoreResult;
    });
    const tree = await mount(<App />);
    await startLoads();
    expect(mockLoads).toHaveLength(1);
    expect(mockLoads[0].session).toBe(SESSION);
    expect(texts(tree)).toContain("Getting your library ready");
    expect(texts(tree)).not.toContain("sign-in screen");
    act(() => tree.unmount());
  });

  it("Back on the failed screen signs out (the stored session is cleared) and returns to sign-in", async () => {
    mockRestore.mockImplementation(async () => {
      // As the real restore does: the store and the server are asked first, so the session arrives after the App's
      // effects have subscribed.
      await Promise.resolve();
      mockHolder.current.set(SESSION);
      return { kind: "held" } as RestoreResult;
    });
    const tree = await mount(<App />);
    await startLoads();
    await act(async () => {
      mockLoads[0].settle({
        kind: "failure",
        error: { kind: "Timeout", causes: [] },
      });
    });
    // The Back action: the outermost node with a press handler that shows "Back".
    const back = tree.root
      .findAll((node) => typeof node.props.onPress === "function")
      .find((node) =>
        node.findAllByType(Text).some((t) => t.props.children === "Back"),
      );
    if (back === undefined) throw new Error("no Back on the failed screen");
    await act(async () => {
      back.props.onPress();
    });
    expect(mockService.signOut).toHaveBeenCalledTimes(1);
    expect(mockHolder.current.current()).toBeNull();
    expect(texts(tree)).toContain("sign-in screen");
    act(() => tree.unmount());
  });

  describe("a load that hangs, and Retry on a failed load (#185)", () => {
    const held = () =>
      mockRestore.mockImplementation(async () => {
        await Promise.resolve();
        mockHolder.current.set(SESSION);
        return { kind: "held" } as RestoreResult;
      });
    const press = async (tree: ReactTestRenderer, label: string) => {
      const node = tree.root
        .findAll((n) => typeof n.props.onPress === "function")
        .find((n) =>
          n.findAllByType(Text).some((t) => t.props.children === label),
        );
      if (node === undefined) throw new Error(`no ${label} action`);
      await act(async () => {
        node.props.onPress();
      });
    };
    const has = (tree: ReactTestRenderer, label: string): boolean =>
      tree.root
        .findAll((n) => typeof n.props.onPress === "function")
        .some((n) =>
          n.findAllByType(Text).some((t) => t.props.children === label),
        );

    it("a load that has not ended after the watchdog's time is given up: the failed screen says so, with Retry and Back", async () => {
      held();
      const tree = await mount(<App />);
      await startLoads();
      expect(mockLoads).toHaveLength(1);
      await act(async () => {
        jest.advanceTimersByTime(LOAD_WATCHDOG_MS - 200);
      });
      expect(texts(tree)).not.toContain(LOAD_HUNG);
      await act(async () => {
        jest.advanceTimersByTime(300);
      });
      expect(texts(tree)).toContain(LOAD_HUNG);
      expect(has(tree, "Retry")).toBe(true);
      expect(has(tree, "Back")).toBe(true);
      // A first load fails on Fire's first-sync failure screen (its own tests: firstsync/), not the plain failed screen.
      expect(texts(tree)).toContain("Your library isn’t ready yet");
      expect(mockFirstSync.props.failure?.signIn).toBe(false);
      act(() => tree.unmount());
    });

    it("what the hung load settles later is ignored", async () => {
      held();
      const tree = await mount(<App />);
      await startLoads();
      await act(async () => {
        jest.advanceTimersByTime(LOAD_WATCHDOG_MS + 100);
      });
      await act(async () => {
        mockLoads[0].settle({
          kind: "failure",
          error: { kind: "Timeout", causes: [] },
        });
      });
      expect(texts(tree)).toContain(LOAD_HUNG);
      act(() => tree.unmount());
    });

    it("a load that ends in time never reaches the watchdog", async () => {
      held();
      const tree = await mount(<App />);
      await startLoads();
      await act(async () => {
        mockLoads[0].settle({
          kind: "failure",
          error: { kind: "Timeout", causes: [] },
        });
      });
      expect(has(tree, "Retry")).toBe(true);
      await act(async () => {
        jest.advanceTimersByTime(LOAD_WATCHDOG_MS * 2);
      });
      expect(texts(tree)).not.toContain(LOAD_HUNG);
      act(() => tree.unmount());
    });

    it("Retry loads again, from the same session, and a load that succeeds then replaces the failed screen", async () => {
      held();
      const tree = await mount(<App />);
      await startLoads();
      await act(async () => {
        jest.advanceTimersByTime(LOAD_WATCHDOG_MS + 100);
      });
      await press(tree, "Retry");
      await startLoads();
      expect(mockLoads).toHaveLength(2);
      expect(mockLoads[1].session).toBe(SESSION);
      expect(texts(tree)).not.toContain(LOAD_HUNG);
      expect(texts(tree)).toContain("Getting your library ready");
      await act(async () => {
        mockLoads[1].settle({
          kind: "ok",
          value: {
            counts: { selectionEmpty: false, listedLibraries: 2 },
            days: [dayOf(1, FULL)],
            channels: [],
            source: "server",
            nowMs: 0n,
          },
        });
      });
      expect(mockLive.props).not.toBeNull();
      expect(texts(tree)).not.toContain(LOAD_HUNG);
      act(() => tree.unmount());
    });

    it("a load that succeeds late, after the watchdog gave it up, does not paint the live screen over the failed screen", async () => {
      held();
      const tree = await mount(<App />);
      await startLoads();
      await act(async () => {
        jest.advanceTimersByTime(LOAD_WATCHDOG_MS + 100);
      });
      await act(async () => {
        mockLoads[0].settle({
          kind: "ok",
          value: {
            counts: { selectionEmpty: false, listedLibraries: 2 },
            days: [dayOf(1, FULL)],
            channels: [],
            source: "server",
            nowMs: 0n,
          },
        });
      });
      expect(mockLive.props).toBeNull();
      expect(texts(tree)).toContain(LOAD_HUNG);
      act(() => tree.unmount());
    });

    it("with the lock unread, a hung load shows the narrowest lock's card: no Retry, no Back, not this text", async () => {
      mockLock.status = { kind: "unknown" };
      mockLock.load.mockImplementation(() => new Promise(() => undefined));
      held();
      const tree = await mount(<App />);
      await startLoads();
      await act(async () => {
        jest.advanceTimersByTime(LOAD_WATCHDOG_MS + 100);
      });
      expect(texts(tree)).toContain("Checking Family Mode…");
      expect(texts(tree)).not.toContain(LOAD_HUNG);
      expect(has(tree, "Retry")).toBe(false);
      expect(has(tree, "Back")).toBe(false);
      act(() => tree.unmount());
    });

    // The watchdog's own timer (the one set for LOAD_WATCHDOG_MS) and whether it was cleared.
    const withWatchdogSpy = async (
      run: (
        watched: () => { id: unknown; cleared: () => boolean },
      ) => Promise<void>,
    ) => {
      const set = jest.spyOn(globalThis, "setTimeout");
      const clear = jest.spyOn(globalThis, "clearTimeout");
      try {
        await run(() => {
          const at = set.mock.calls.findIndex((c) => c[1] === LOAD_WATCHDOG_MS);
          if (at < 0) throw new Error("no watchdog was set");
          const id = set.mock.results[at]?.value as unknown;
          return {
            id,
            cleared: () => clear.mock.calls.some((c) => c[0] === id),
          };
        });
      } finally {
        set.mockRestore();
        clear.mockRestore();
      }
    };

    it("the watchdog's timer is stopped when the viewer signs out", async () => {
      await withWatchdogSpy(async (watched) => {
        held();
        const tree = await mount(<App />);
        await startLoads();
        expect(watched().cleared()).toBe(false);
        await act(async () => {
          mockHolder.current.clear();
        });
        expect(watched().cleared()).toBe(true);
        act(() => tree.unmount());
      });
    });

    it("the watchdog's timer is stopped when the screen unmounts", async () => {
      await withWatchdogSpy(async (watched) => {
        held();
        const tree = await mount(<App />);
        await startLoads();
        expect(watched().cleared()).toBe(false);
        act(() => tree.unmount());
        expect(watched().cleared()).toBe(true);
      });
    });

    it("the watchdog's timer is stopped when the load ends in time", async () => {
      await withWatchdogSpy(async (watched) => {
        held();
        const tree = await mount(<App />);
        await startLoads();
        expect(watched().cleared()).toBe(false);
        await act(async () => {
          mockLoads[0].settle({
            kind: "failure",
            error: { kind: "Timeout", causes: [] },
          });
        });
        expect(watched().cleared()).toBe(true);
        act(() => tree.unmount());
      });
    });

    it("the watchdog's timer is already stopped on the failed screen Back is offered on, and stays so", async () => {
      await withWatchdogSpy(async (watched) => {
        held();
        const tree = await mount(<App />);
        await startLoads();
        await act(async () => {
          mockLoads[0].settle({
            kind: "failure",
            error: { kind: "Timeout", causes: [] },
          });
        });
        await press(tree, "Back");
        expect(watched().cleared()).toBe(true);
        act(() => tree.unmount());
      });
    });

    it("a failed server load has Retry, and Retry asks again; the watchdog of the first load does not fire into the second", async () => {
      held();
      const tree = await mount(<App />);
      await startLoads();
      await act(async () => {
        mockLoads[0].settle({
          kind: "failure",
          error: { kind: "Timeout", causes: [] },
        });
      });
      expect(has(tree, "Retry")).toBe(true);
      await press(tree, "Retry");
      await startLoads();
      expect(mockLoads).toHaveLength(2);
      await act(async () => {
        jest.advanceTimersByTime(LOAD_WATCHDOG_MS - 1_000);
      });
      expect(texts(tree)).not.toContain(LOAD_HUNG);
      act(() => tree.unmount());
    });

    it("the watchdog is longer than the load's own budget", () => {
      expect(LOAD_WATCHDOG_MS).toBeGreaterThan(MAX_LOAD_MS);
    });

    it("the watchdog of a load the viewer left (signed out) does not put a failed screen over the sign-in screen", async () => {
      held();
      const tree = await mount(<App />);
      await startLoads();
      await act(async () => {
        mockHolder.current.clear();
      });
      expect(texts(tree)).toContain("sign-in screen");
      await act(async () => {
        jest.advanceTimersByTime(LOAD_WATCHDOG_MS + 100);
      });
      expect(texts(tree)).toContain("sign-in screen");
      expect(texts(tree)).not.toContain(LOAD_HUNG);
      act(() => tree.unmount());
    });

    const LOCK_ON: MockLockStatus = {
      kind: "known",
      state: { enabled: true, cap: "kids", pinSet: true },
    };

    it("with the lock on, a hung load shows the gated card with its Retry (which only reads the choice again), not this Retry and no Back", async () => {
      mockLock.status = LOCK_ON;
      held();
      const tree = await mount(<App />);
      await startLoads();
      await act(async () => {
        jest.advanceTimersByTime(LOAD_WATCHDOG_MS + 100);
      });
      expect(texts(tree)).not.toContain(LOAD_HUNG);
      expect(has(tree, "Back")).toBe(false);
      expect(has(tree, "Retry")).toBe(true);
      const reads = mockSelection.load.mock.calls.length;
      await press(tree, "Retry");
      expect(mockSelection.load.mock.calls.length).toBe(reads + 1);
      expect(mockService.signOut).not.toHaveBeenCalled();
      act(() => tree.unmount());
    });

    it("a failed load's Retry goes when the lock turns on: the card replaces the screen", async () => {
      held();
      const tree = await mount(<App />);
      await startLoads();
      await act(async () => {
        jest.advanceTimersByTime(LOAD_WATCHDOG_MS + 100);
      });
      expect(texts(tree)).toContain(LOAD_HUNG);
      expect(has(tree, "Back")).toBe(true);
      await act(async () => mockLock.set(LOCK_ON));
      expect(texts(tree)).not.toContain(LOAD_HUNG);
      expect(has(tree, "Back")).toBe(false);
      expect(mockService.signOut).not.toHaveBeenCalled();
      act(() => tree.unmount());
    });

    it("a refused or foreign token offers no Retry (it signs out)", async () => {
      held();
      const tree = await mount(<App />);
      await startLoads();
      await act(async () => {
        mockLoads[0].settle({
          kind: "failure",
          error: { kind: "SessionExpired", causes: [] },
        });
      });
      expect(has(tree, "Retry")).toBe(false);
      act(() => tree.unmount());
    });
  });

  it("a restore superseded by a remount (StrictMode) sets nothing; the current one decides", async () => {
    const first = deferred<RestoreResult>();
    const second = deferred<RestoreResult>();
    mockRestore
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    const tree = await mount(
      <React.StrictMode>
        <App />
      </React.StrictMode>,
    );
    expect(mockRestore).toHaveBeenCalledTimes(2);
    await act(async () => {
      first.resolve({ kind: "signedOut", address: null });
    });
    expect(texts(tree)).toContain("Checking your server…");
    expect(texts(tree)).not.toContain("sign-in screen");
    await act(async () => {
      second.resolve({ kind: "signedOut", address: null });
    });
    expect(texts(tree)).toContain("sign-in screen");
    act(() => tree.unmount());
  });

  it("a restore that settles after the unmount sets nothing: the sign-in screen is never rendered", async () => {
    // React 18 no longer warns about a state update after an unmount, so what is checked is that nothing renders.
    const restore = deferred<RestoreResult>();
    mockRestore.mockReturnValue(restore.promise);
    const tree = await mount(<App />);
    act(() => tree.unmount());
    await act(async () => {
      restore.resolve({ kind: "signedOut", address: null });
    });
    expect(mockService.close).toHaveBeenCalled();
    expect(mockSignInRenders.count).toBe(0);
  });

  const pressed = async (tree: ReactTestRenderer, label: string) => {
    const target = tree.root
      .findAll((node) => typeof node.props.onPress === "function")
      .find((node) =>
        node.findAllByType(Text).some((t) => t.props.children === label),
      );
    if (target === undefined) throw new Error(`no ${label}`);
    await act(async () => {
      target.props.onPress();
    });
  };

  const pressedLabel = async (tree: ReactTestRenderer, label: string) => {
    const target = tree.root
      .findAll((node) => typeof node.props.onPress === "function")
      .find((node) =>
        node.findAllByType(Text).some((t) => t.props.children === label),
      );
    if (target === undefined) throw new Error(`no ${label}`);
    await act(async () => {
      target.props.onPress();
    });
  };

  it("a signed-out launch opens sign-in with the remembered address and no notice", async () => {
    mockRestore.mockResolvedValue({
      kind: "signedOut",
      address: "https://media.example",
    });
    const tree = await mount(<App />);
    expect(texts(tree)).toContain("sign-in screen");
    expect(mockSignInRenders.props.initialAddress).toBe(
      "https://media.example",
    );
    expect(mockSignInRenders.props.notice ?? null).toBeNull();
    act(() => tree.unmount());
  });

  it("leaving sign-in abandons the service's attempts", async () => {
    mockRestore.mockResolvedValue({ kind: "signedOut", address: null });
    const tree = await mount(<App />);
    mockService.abandonAttempts.mockClear();
    act(() => mockSignInRenders.props.onLeave?.());
    expect(mockService.abandonAttempts).toHaveBeenCalledTimes(1);
    act(() => tree.unmount());
  });

  it.each([
    [
      { kind: "SessionExpired", causes: [] } satisfies MediaServerError,
      "The server no longer accepts this sign-in.",
    ],
    [
      { kind: "ServerMismatch", causes: [] } satisfies MediaServerError,
      "The server at this address is not the one you signed in to before.",
    ],
  ])(
    "a refused session (%j) opens sign-in with Fire's one line why",
    async (error, line) => {
      mockRestore.mockResolvedValue({ kind: "refused", error, address: null });
      const tree = await mount(<App />);
      expect(texts(tree)).toContain("sign-in screen");
      expect(mockSignInRenders.props.notice).toBe(line);
      act(() => tree.unmount());
    },
  );

  it("an unavailable server keeps the user on the launch screen with the Fire title, Retry and Change server", async () => {
    mockRestore.mockResolvedValue({
      kind: "unavailable",
      error: { kind: "Timeout", causes: [] },
    });
    const tree = await mount(<App />);
    expect(texts(tree)).toContain("Can’t connect to your server");
    expect(texts(tree)).not.toContain("sign-in screen");
    expect(mockSignInRenders.count).toBe(0);
    act(() => tree.unmount());
  });

  // The stick showed one tall Retry and no Change server: a button's label carried `flex: 1`, so in a column it stretched down the screen
  // and pushed the second button off it. The buttons are side by side, as the Fire's are (LaunchScreen.kt `Unavailable`: a Row, Retry
  // focused first), and no label fills its container.
  describe("the two buttons of the unavailable screen are both on the screen", () => {
    const unavailable = async () => {
      mockRestore.mockResolvedValue({
        kind: "unavailable",
        error: { kind: "Timeout", causes: [] },
      });
      return mount(<App />);
    };
    const button = (tree: ReactTestRenderer, label: string) => {
      const found = tree.root
        .findAll((node) => typeof node.props.onPress === "function")
        .find((node) =>
          node.findAllByType(Text).some((t) => t.props.children === label),
        );
      if (found === undefined) throw new Error(`no ${label}`);
      return found;
    };
    const style = (node: { props: { style?: unknown } }) =>
      StyleSheet.flatten(node.props.style as never) as Record<string, unknown>;

    it("Retry and Change server share one row, Retry first and focused by default", async () => {
      const tree = await unavailable();
      const retry = button(tree, "Retry");
      const change = button(tree, "Change server");
      // The same row container: the nearest parent that is not one of the two.
      const row = retry.parent?.parent ?? null;
      expect(row).not.toBeNull();
      expect(change.parent?.parent).toBe(row);
      expect(style(row as never).flexDirection).toBe("row");
      const order = row?.findAll((n) => n === retry || n === change);
      expect(order?.[0]).toBe(retry);
      // The button component's own `preferred` prop is what sets the platform's preferred focus.
      expect(retry.props.preferred).toBe(true);
      expect(change.props.preferred).toBeFalsy();
      act(() => tree.unmount());
    });

    it("no button's label has flex: it must not stretch to fill its container", async () => {
      const tree = await unavailable();
      for (const label of ["Retry", "Change server"]) {
        const text = button(tree, label)
          .findAllByType(Text)
          .find((t) => t.props.children === label);
        expect(style(text as never).flex).toBeUndefined();
      }
      act(() => tree.unmount());
    });
  });

  it("Retry asks again: the checking line shows, then the new answer decides", async () => {
    const again = deferred<RestoreResult>();
    mockRestore
      .mockResolvedValueOnce({
        kind: "unavailable",
        error: { kind: "Timeout", causes: [] },
      })
      .mockReturnValueOnce(again.promise);
    const tree = await mount(<App />);
    await pressed(tree, "Retry");
    expect(mockRestore).toHaveBeenCalledTimes(2);
    expect(texts(tree)).toContain("Checking your server…");
    await act(async () => {
      again.resolve({ kind: "signedOut", address: null });
    });
    expect(texts(tree)).toContain("sign-in screen");
    act(() => tree.unmount());
  });

  it("Change server opens sign-in with the stored address still in the field (as the Fire app does)", async () => {
    mockStoredAddress.mockResolvedValue("https://media.example");
    mockRestore.mockResolvedValue({
      kind: "unavailable",
      error: { kind: "Timeout", causes: [] },
    });
    const tree = await mount(<App />);
    // An unavailable launch has not read the address yet; Change server must still show it.
    await pressed(tree, "Change server");
    expect(texts(tree)).toContain("sign-in screen");
    expect(mockSignInRenders.props.initialAddress).toBe(
      "https://media.example",
    );
    // Fire's Change server opens the server step, not sign-in.
    expect(mockSignInRenders.props.start).toBe("serverScreen");
    act(() => tree.unmount());
  });

  it("a restore that rejects (it never should) does not leave the launch on the checking line", async () => {
    mockRestore.mockRejectedValue(new Error("synthetic"));
    const tree = await mount(<App />);
    expect(texts(tree)).toContain("sign-in screen");
    expect(texts(tree)).not.toContain("Checking your server…");
    act(() => tree.unmount());
  });

  describe("the library picker", () => {
    const held = async () => {
      mockRestore.mockImplementation(async () => {
        await Promise.resolve();
        mockHolder.current.set(SESSION);
        return { kind: "held" } as RestoreResult;
      });
      return mount(<App />);
    };

    it("a held session with a stored selection loads from it, and shows no picker", async () => {
      const tree = await held();
      await startLoads();
      expect(mockLoads).toHaveLength(1);
      expect(mockLoads[0].chosen).toBe(CHOSEN_IDS);
      expect(mockLibraries.count).toBe(0);
      expect(mockSelection.load).toHaveBeenCalledTimes(1);
      act(() => tree.unmount());
    });

    it("a held session with NO stored selection shows the picker and loads nothing", async () => {
      mockSelection.load.mockResolvedValue({ kind: "none" });
      const tree = await held();
      await startLoads();
      expect(texts(tree)).toContain("libraries screen");
      expect(mockLoads).toHaveLength(0);
      act(() => tree.unmount());
    });

    it("a selection read that rejects is an unreadable one: Retry, never the picker with wide defaults and never everything", async () => {
      mockSelection.load.mockRejectedValue(new Error("synthetic"));
      const tree = await held();
      await startLoads();
      expect(texts(tree)).toContain("Retry");
      expect(texts(tree)).not.toContain("libraries screen");
      expect(mockLoads).toHaveLength(0);
      act(() => tree.unmount());
    });

    describe("at launch, with Family Mode's lock", () => {
      it("the picker is not shown while the lock is unread: it checks first, and the picker comes once the lock is known and off", async () => {
        mockSelection.load.mockResolvedValue({ kind: "none" });
        mockLock.status = { kind: "unknown" };
        mockLock.load.mockImplementation(() => new Promise(() => undefined));
        const tree = await held();
        await startLoads();
        expect(texts(tree)).toContain("Checking Family Mode…");
        expect(texts(tree)).not.toContain("libraries screen");
        await act(async () => mockLock.set(OFF));
        expect(texts(tree)).toContain("libraries screen");
        act(() => tree.unmount());
      });

      const ON: MockLockStatus = {
        kind: "known",
        state: { enabled: true, cap: "teen", pinSet: true },
      };
      const hasButton = (tree: ReactTestRenderer, label: string) =>
        tree.root
          .findAll((node) => typeof node.props.onPress === "function")
          .some((node) =>
            node.findAllByType(Text).some((t) => t.props.children === label),
          );
      const AT_LAUNCH =
        "Family Mode is on, so libraries can't be chosen yet. To start over, clear this app's data in the TV's settings.";
      it("with the lock on, a missing stored choice shows the card (which says how to start over), not the picker", async () => {
        mockLock.status = ON;
        mockSelection.load.mockResolvedValue({ kind: "none" });
        const tree = await held();
        await startLoads();
        expect(texts(tree)).toContain(AT_LAUNCH);
        expect(texts(tree)).not.toContain("libraries screen");
        act(() => tree.unmount());
      });

      it("with the lock on, an unreadable stored choice shows the card with Retry (which only reads again) and no Back to sign out", async () => {
        mockLock.status = ON;
        mockStore.present = true;
        mockSelection.load.mockResolvedValue({ kind: "unreadable" });
        const tree = await held();
        await startLoads();
        expect(texts(tree)).toContain(AT_LAUNCH);
        expect(hasButton(tree, "Retry")).toBe(true);
        expect(hasButton(tree, "Back")).toBe(false);
        const reads = mockSelection.load.mock.calls.length;
        await pressed(tree, "Retry");
        expect(mockSelection.load.mock.calls.length).toBe(reads + 1);
        expect(mockService.signOut).not.toHaveBeenCalled();
        act(() => tree.unmount());
      });

      it("with the lock on, a gone selection shows the card with no Choose libraries and no Back to sign out", async () => {
        mockLock.status = ON;
        const tree = await held();
        await startLoads();
        await act(async () => {
          mockLoads[0].settle({
            kind: "ok",
            value: {
              counts: { selectionEmpty: true, listedLibraries: 2 },
              channels: [],
              source: "server",
              nowMs: 0n,
            },
          });
        });
        expect(hasButton(tree, "Choose libraries")).toBe(false);
        expect(hasButton(tree, "Back")).toBe(false);
        expect(mockService.signOut).not.toHaveBeenCalled();
        act(() => tree.unmount());
      });

      it("with the lock on, a failed load shows the card with Retry only: Back (which signs out and revokes the session) is gone", async () => {
        mockLock.status = ON;
        const tree = await held();
        await startLoads();
        await act(async () => {
          mockLoads[0].settle({
            kind: "failure",
            error: { kind: "Timeout", causes: [] },
          });
        });
        expect(hasButton(tree, "Back")).toBe(false);
        expect(hasButton(tree, "Retry")).toBe(true);
        expect(mockService.signOut).not.toHaveBeenCalled();
        const reads = mockSelection.load.mock.calls.length;
        await pressed(tree, "Retry");
        expect(mockSelection.load.mock.calls.length).toBe(reads + 1);
        expect(mockService.signOut).not.toHaveBeenCalled();
        act(() => tree.unmount());
      });

      it("with the lock off, a failed load still has Back", async () => {
        const tree = await held();
        await startLoads();
        await act(async () => {
          mockLoads[0].settle({
            kind: "failure",
            error: { kind: "Timeout", causes: [] },
          });
        });
        expect(hasButton(tree, "Back")).toBe(true);
        act(() => tree.unmount());
      });

      it("with the lock on, an unavailable server has Retry but no Change server", async () => {
        mockLock.status = ON;
        mockRestore.mockResolvedValue({
          kind: "unavailable",
          error: { kind: "Timeout", causes: [] },
        });
        const tree = await mount(<App />);
        expect(texts(tree)).toContain("Can’t connect to your server");
        expect(hasButton(tree, "Retry")).toBe(true);
        expect(hasButton(tree, "Change server")).toBe(false);
        act(() => tree.unmount());
      });

      it("with the lock off, an unavailable server still has Change server", async () => {
        mockRestore.mockResolvedValue({
          kind: "unavailable",
          error: { kind: "Timeout", causes: [] },
        });
        const tree = await mount(<App />);
        expect(hasButton(tree, "Change server")).toBe(true);
        act(() => tree.unmount());
      });
    });

    it("Continue loads the lineup from exactly the ids that were stored", async () => {
      mockSelection.load.mockResolvedValue({ kind: "none" });
      const tree = await held();
      await startLoads();
      const ids = new Set(["b".repeat(32)]);
      await act(async () => {
        mockLibraries.props.onFinished?.(ids);
      });
      await startLoads();
      expect(mockLoads).toHaveLength(1);
      expect(mockLoads[0].chosen).toBe(ids);
      act(() => tree.unmount());
    });

    it("the picker stores the choice for this server and user", async () => {
      mockSelection.load.mockResolvedValue({ kind: "none" });
      const tree = await held();
      await startLoads();
      const ids = new Set(["b".repeat(32)]);
      await mockLibraries.props.save?.(ids);
      expect(mockSelection.save).toHaveBeenCalledTimes(1);
      // For THIS server and THIS user (the session's own ids), and exactly the ids that were ticked.
      expect(mockSelection.save.mock.calls[0][0]).toBe("5".repeat(32));
      expect(mockSelection.save.mock.calls[0][1]).toBe("7".repeat(32));
      expect(mockSelection.save.mock.calls[0][2]).toBe(ids);
      act(() => tree.unmount());
    });

    it("a listing that says the session is refused signs out and opens sign-in with Fire's line", async () => {
      mockSelection.load.mockResolvedValue({ kind: "none" });
      const tree = await held();
      await startLoads();
      await act(async () => {
        mockLibraries.props.onSessionLost?.({
          kind: "SessionExpired",
          causes: [],
        } satisfies MediaServerError);
      });
      expect(mockService.signOut).toHaveBeenCalledTimes(1);
      expect(texts(tree)).toContain("sign-in screen");
      expect(mockSignInRenders.props.notice).toBe(
        "The server no longer accepts this sign-in.",
      );
      act(() => tree.unmount());
    });

    describe("the picker's step line (Fire: only in the flow started at Welcome)", () => {
      it("a restored session's picker has none", async () => {
        mockSelection.load.mockResolvedValue({ kind: "none" });
        const tree = await held();
        expect(mockLibraries.props.showStep).toBe(false);
        act(() => tree.unmount());
      });

      it("a first-run sign-in's picker has it, through Signed in as, until the choice is made", async () => {
        mockRestore.mockResolvedValue({ kind: "signedOut", address: null });
        mockSelection.load.mockResolvedValue({ kind: "none" });
        const tree = await mount(<App />);
        await act(async () => {
          mockSignInRenders.props.onFirstRun?.(true);
        });
        await act(async () => {
          mockHolder.current.set(SESSION);
        });
        expect(mockLibraries.props.showStep).toBe(true);
        await act(async () => {
          mockLibraries.props.onBack?.();
        });
        await act(async () => {
          mockSigned.props.onContinue?.();
        });
        expect(mockLibraries.props.showStep).toBe(true);
        // The choice is made: a picker opened after this is not the setup's.
        await act(async () => {
          mockLibraries.props.onFinished?.(CHOSEN_IDS);
        });
        await startLoads();
        await act(async () => {
          mockLoads[0].settle({
            kind: "ok",
            value: {
              counts: { selectionEmpty: true, listedLibraries: 2 },
              channels: [],
              source: "server",
              nowMs: 0n,
            },
          });
        });
        await act(async () => {
          tree.root
            .find(
              (n) =>
                n.props["aria-label"] === "Choose libraries" && n.props.onPress,
            )
            .props.onPress();
        });
        expect(mockLibraries.props.showStep).toBe(false);
        act(() => tree.unmount());
      });
    });

    // No picker between the sign-in and the lineup, so no Continue either.
    it("a first-run sign-in with a stored selection leaves no step line for a picker opened later", async () => {
      mockRestore.mockResolvedValue({ kind: "signedOut", address: null });
      const tree = await mount(<App />);
      await act(async () => {
        mockSignInRenders.props.onFirstRun?.(true);
      });
      await act(async () => {
        mockHolder.current.set(SESSION);
      });
      await startLoads();
      expect(mockLibraries.count).toBe(0);
      await act(async () => {
        mockLoads[0].settle({
          kind: "ok",
          value: {
            counts: { selectionEmpty: true, listedLibraries: 2 },
            channels: [],
            source: "server",
            nowMs: 0n,
          },
        });
      });
      await act(async () => {
        tree.root
          .find(
            (n) =>
              n.props["aria-label"] === "Choose libraries" && n.props.onPress,
          )
          .props.onPress();
      });
      expect(mockLibraries.props.showStep).toBe(false);
      act(() => tree.unmount());
    });

    describe("Back from the first-run or sign-in picker (Fire: Signed in as)", () => {
      const picker = async () => {
        mockSelection.load.mockResolvedValue({ kind: "none" });
        const tree = await held();
        await startLoads();
        expect(texts(tree)).toContain("libraries screen");
        return tree;
      };
      const back = async () => {
        await act(async () => {
          mockLibraries.props.onBack?.();
        });
      };

      it("opens Signed in as, naming the server, and signs nothing out", async () => {
        const tree = await picker();
        await back();
        expect(texts(tree)).toContain("signed-in screen");
        expect(texts(tree)).not.toContain("libraries screen");
        expect(texts(tree)).not.toContain("sign-in screen");
        expect(mockSigned.props.serverName).toBe(SESSION.server.name);
        expect(mockService.signOut).not.toHaveBeenCalled();
        expect(mockSelection.clear).not.toHaveBeenCalled();
        act(() => tree.unmount());
      });

      it("names who typed the password, for that sign-in's session only", async () => {
        mockRestore.mockResolvedValue({ kind: "signedOut", address: null });
        mockSelection.load.mockResolvedValue({ kind: "none" });
        mockService.signIn.mockImplementationOnce(async () => {
          mockHolder.current.set(SESSION);
          return { ok: true };
        });
        const tree = await mount(<App />);
        await act(async () => {
          await mockSignInRenders.props.onSignIn?.({
            address: "synthetic",
            username: "synthetic viewer",
            password: "synthetic",
          });
        });
        await startLoads();
        await back();
        expect(mockSigned.props.userName).toBe("synthetic viewer");
        act(() => tree.unmount());
      });

      it("never shows the typed name over another session", async () => {
        mockRestore.mockResolvedValue({ kind: "signedOut", address: null });
        mockSelection.load.mockResolvedValue({ kind: "none" });
        mockService.signIn.mockImplementationOnce(async () => {
          mockHolder.current.set(SESSION);
          return { ok: true };
        });
        const tree = await mount(<App />);
        await act(async () => {
          await mockSignInRenders.props.onSignIn?.({
            address: "synthetic",
            username: "synthetic viewer",
            password: "synthetic",
          });
        });
        await startLoads();
        await act(async () => {
          // Signed out, then in again without typing a name (Quick Connect).
          mockHolder.current.clear();
          mockHolder.current.set({ ...SESSION } as Session);
        });
        await startLoads();
        await back();
        expect(mockSigned.props.userName).toBeNull();
        act(() => tree.unmount());
      });

      it("a restored session has no name to show", async () => {
        const tree = await picker();
        await back();
        expect(mockSigned.props.userName).toBeNull();
        act(() => tree.unmount());
      });

      it("Continue (and so Back) returns to the picker, still signed in", async () => {
        const tree = await picker();
        await back();
        await act(async () => {
          mockSigned.props.onContinue?.();
        });
        expect(texts(tree)).toContain("libraries screen");
        expect(mockService.signOut).not.toHaveBeenCalled();
        act(() => tree.unmount());
      });

      it("Switch user forgets the stored choice, signs out, and opens sign-in", async () => {
        const tree = await picker();
        await back();
        await act(async () => {
          mockSigned.props.onSwitchUser?.();
        });
        expect(mockSelection.clear).toHaveBeenCalledTimes(1);
        expect(mockService.signOut).toHaveBeenCalledTimes(1);
        // The choice is cleared before the sign-out starts, so a late remove cannot wipe the next user's.
        expect(mockSelection.clear.mock.invocationCallOrder[0]).toBeLessThan(
          mockService.signOut.mock.invocationCallOrder[0],
        );
        expect(texts(tree)).toContain("sign-in screen");
        // Fire replaces the stack with sign-in for the stored server (not the server step).
        expect(mockSignInRenders.props.start).toBe("launch");
        act(() => tree.unmount());
      });

      it.each([
        ["hands sign-in the yes the session held", { address: "accepted" }],
        ["hands sign-in no yes when the session held none", null],
      ])("Switch user %s", async (_name, acknowledgement) => {
        const tree = await picker();
        await back();
        Object.assign(mockHolder.current.current()!, { acknowledgement });
        // The yes is read from the session on screen, so draw it again.
        act(() => tree.update(<App />));
        await act(async () => {
          mockSigned.props.onSwitchUser?.();
        });
        expect(mockSignInRenders.props.accepted).toBe(acknowledgement?.address);
        act(() => tree.unmount());
      });

      it("a clear that never answers does not keep the viewer signed in: after the wait, the sign-out runs and sign-in shows", async () => {
        mockSelection.clear.mockReturnValue(new Promise(() => undefined));
        const tree = await picker();
        await back();
        await act(async () => {
          mockSigned.props.onSwitchUser?.();
        });
        expect(mockService.signOut).not.toHaveBeenCalled();
        await act(async () => {
          jest.advanceTimersByTime(2000);
        });
        expect(mockService.signOut).toHaveBeenCalledTimes(1);
        expect(texts(tree)).toContain("sign-in screen");
        act(() => tree.unmount());
      });

      it("a second press of Switch user does not clear or sign out twice", async () => {
        const tree = await picker();
        await back();
        await act(async () => {
          mockSigned.props.onSwitchUser?.();
          mockSigned.props.onSwitchUser?.();
        });
        expect(mockSelection.clear).toHaveBeenCalledTimes(1);
        expect(mockService.signOut).toHaveBeenCalledTimes(1);
        act(() => tree.unmount());
      });

      it("Switch user signs out even when the stored choice cannot be cleared", async () => {
        mockSelection.clear.mockRejectedValue(new Error("synthetic"));
        const tree = await picker();
        await back();
        await act(async () => {
          mockSigned.props.onSwitchUser?.();
        });
        expect(mockService.signOut).toHaveBeenCalledTimes(1);
        expect(texts(tree)).toContain("sign-in screen");
        act(() => tree.unmount());
      });
    });

    describe("changing libraries from live TV (the Settings sheet's Libraries row)", () => {
      /** A server lineup on the live screen, ready for the change. */
      const live = async () => {
        const tree = await held();
        await startLoads();
        await act(async () => {
          mockLoads[0].settle({
            kind: "ok",
            value: {
              counts: { selectionEmpty: false, listedLibraries: 2 },
              library: { snapshot: { items: [] } },
              days: [dayOf(1, FULL)],
              channels: [],
              source: "server",
              nowMs: 0n,
            },
          });
        });
        expect(mockLive.props).not.toBeNull();
        return tree;
      };
      const open = async () => {
        await act(async () => {
          mockLive.props?.onLibraries?.();
        });
      };

      describe("Family Mode's lock (the stored one, read once)", () => {
        const ON_TEEN: MockLockStatus = {
          kind: "known",
          state: { enabled: true, cap: "teen", pinSet: true },
        };
        it("the live screen waits for the lock to be read, then gets the stored state, never null", async () => {
          mockLock.status = { kind: "unknown" };
          mockLock.load.mockImplementation(() => new Promise(() => undefined));
          const tree = await held();
          await startLoads();
          await act(async () => {
            mockLoads[0].settle({
              kind: "ok",
              value: {
                counts: { selectionEmpty: false, listedLibraries: 2 },
                days: [dayOf(1, FULL)],
                channels: [],
                source: "server",
                nowMs: 0n,
              },
            });
          });
          expect(mockLive.props).toBeNull();
          expect(texts(tree)).toContain("Checking Family Mode…");
          await act(async () => mockLock.set(ON_TEEN));
          expect(mockLive.props?.kidsLock).toEqual(ON_TEEN.state);
          await act(async () => mockLock.set(OFF));
          expect(mockLive.props?.kidsLock).toEqual({
            enabled: false,
            cap: "kids",
            pinSet: false,
          });
          act(() => tree.unmount());
        });

        it("the sheet gets a Family Mode view and the pad's host, the view always present: the stored state once read", async () => {
          const tree = await live();
          expect(mockLive.props?.family).toEqual({
            known: true,
            enabled: false,
            pinSet: false,
            cap: "kids",
          });
          expect(mockLive.props?.pinPad?.request).toBeNull();
          await act(async () => mockLock.set(ON_TEEN));
          expect(mockLive.props?.family).toMatchObject({
            known: true,
            enabled: true,
            pinSet: true,
            cap: "teen",
          });
          act(() => tree.unmount());
        });

        it("the sheet's keys reach the lock: turn on enables it, a PIN job opens the pad, a cap with the mode on goes through the pad", async () => {
          mockLock.status = {
            kind: "known",
            state: { enabled: false, cap: "kids", pinSet: true },
          };
          const tree = await live();
          await act(async () => {
            mockLive.props?.onFamily?.({ kind: "turnOn" });
          });
          expect(mockLock.enable).toHaveBeenCalledTimes(1);
          await act(async () => {
            mockLive.props?.onFamily?.({ kind: "cap", cap: "family" });
          });
          expect(mockLock.setCap).toHaveBeenCalledWith("family", null);
          // The mode turns on; the same key's intent, asked again, now goes through the pad.
          await act(async () => mockLock.set(ON_TEEN));
          mockLock.setCap.mockClear();
          await act(async () => {
            mockLive.props?.onFamily?.({ kind: "cap", cap: "kids" });
          });
          expect(mockLock.setCap).not.toHaveBeenCalled();
          expect(mockLive.props?.pinPad?.request).toEqual({
            purpose: "cap",
            cap: "kids",
          });
          act(() => tree.unmount());
        });

        it("a read that fails keeps live TV from opening (fail closed), never opens it on no lock", async () => {
          mockLock.status = { kind: "unknown" };
          mockLock.load.mockImplementation(async () => {
            throw new Error("no file system");
          });
          const tree = await held();
          await startLoads();
          await act(async () => {
            mockLoads[0].settle({
              kind: "ok",
              value: {
                counts: { selectionEmpty: false, listedLibraries: 2 },
                days: [dayOf(1, FULL)],
                channels: [],
                source: "server",
                nowMs: 0n,
              },
            });
          });
          expect(mockLive.props).toBeNull();
          act(() => tree.unmount());
        });

        it("the Libraries and Update library rows do nothing while it is on", async () => {
          mockLock.status = ON_TEEN;
          const tree = await live();
          const reads = mockSelection.load.mock.calls.length;
          await open();
          await act(async () => {
            mockLive.props?.onUpdate?.();
          });
          expect(mockSelection.load.mock.calls.length).toBe(reads);
          expect(texts(tree)).not.toContain("libraries panel");
          act(() => tree.unmount());
        });

        it("the Libraries and Update library rows do nothing when the lock goes unread (a re-read): unknown counts as on", async () => {
          const tree = await live();
          const props = mockLive.props;
          await act(async () => mockLock.set({ kind: "unknown" }));
          const reads = mockSelection.load.mock.calls.length;
          await act(async () => {
            props?.onLibraries?.();
            props?.onUpdate?.();
          });
          expect(mockSelection.load.mock.calls.length).toBe(reads);
          act(() => tree.unmount());
        });

        it("the live screen's sign-out does nothing while the lock is on (defence in depth: the guide and the sheet switch it off too)", async () => {
          const tree = await live();
          await act(async () => mockLock.set(ON_TEEN));
          await act(async () => {
            mockLive.props?.onSignOut?.();
          });
          expect(mockService.signOut).not.toHaveBeenCalled();
          expect(texts(tree)).not.toContain("sign-in screen");
          act(() => tree.unmount());
        });

        it("the signed-in screen is switched off while the lock is on", async () => {
          mockLock.status = {
            kind: "known",
            state: { enabled: false, cap: "kids", pinSet: true },
          };
          mockSelection.load.mockResolvedValue({ kind: "none" });
          const tree = await held();
          await startLoads();
          expect(texts(tree)).toContain("libraries screen");
          await act(async () => {
            mockLibraries.props.onBack?.();
          });
          expect(texts(tree)).toContain("signed-in screen");
          await act(async () => mockLock.set(ON_TEEN));
          expect(texts(tree)).not.toContain("signed-in screen");
          expect(texts(tree)).toContain(
            "Family Mode is on, so libraries can't be chosen yet. To start over, clear this app's data in the TV's settings.",
          );
          expect(mockService.signOut).not.toHaveBeenCalled();
          act(() => tree.unmount());
        });

        it("a lock that turns on while the stored choice is being read does not open the picker", async () => {
          const tree = await live();
          let answer: (c: StoredSelection) => void = () => undefined;
          mockSelection.load.mockImplementationOnce(
            () => new Promise((resolve) => (answer = resolve)),
          );
          await open();
          await act(async () => mockLock.set(ON_TEEN));
          await act(async () => answer(CHOSEN));
          // The lock then lets go: a picker that had been opened behind the card would show now. The re-check after the read is what keeps it away.
          await act(async () => mockLock.set(OFF));
          expect(texts(tree)).not.toContain("libraries panel");
          expect(mockLive.props).not.toBeNull();
          act(() => tree.unmount());
        });

        it("the guide's About opens the Channels screen on that channel, and the menu's Channels on the list", async () => {
          const tree = await live();
          await act(async () => mockLive.props?.onChannels?.("some-channel"));
          expect(mockChannels.props?.about).toBe("some-channel");
          await act(async () =>
            mockChannels.props?.onDone?.(mockLive.props?.run, null),
          );
          await act(async () => mockLive.props?.onChannels?.());
          expect(mockChannels.props?.about).toBeUndefined();
          act(() => tree.unmount());
        });

        it("the Channels screen does not open while it is on, and one that is up when it turns on goes back to live TV", async () => {
          const tree = await live();
          await act(async () => mockLock.set(ON_TEEN));
          await act(async () => {
            mockLive.props?.onChannels?.();
          });
          expect(mockChannels.props).toBeNull();
          // The lock lets go: a Channels screen opened behind the card would show now. The call's own guard is what keeps it away.
          await act(async () => mockLock.set(OFF));
          expect(mockChannels.props).toBeNull();
          await act(async () => {
            mockLive.props?.onChannels?.();
          });
          expect(mockChannels.props).not.toBeNull();
          mockLive.props = null;
          await act(async () => mockLock.set(ON_TEEN));
          expect(mockLive.props).not.toBeNull();
          act(() => tree.unmount());
        });
      });

      it("a stored choice that cannot be read (with a device store) does NOT open the picker on defaults: live TV stays, with a line saying so", async () => {
        const tree = await live();
        mockStore.present = true;
        mockSelection.load.mockResolvedValueOnce({ kind: "unreadable" });
        mockPanel.count = 0;
        await open();
        expect(texts(tree)).not.toContain("libraries panel");
        expect(mockPanel.count).toBe(0);
        expect(mockLive.props).not.toBeNull();
        expect(texts(tree)).toContain(
          "Couldn’t read your saved libraries. Try again.",
        );
        expect(mockSelection.save).not.toHaveBeenCalled();
        act(() => tree.unmount());
      });

      it("a second Select while the stored choice is being read opens one picker and reads once", async () => {
        const tree = await live();
        const reads = mockSelection.load.mock.calls.length;
        let answer: (c: StoredSelection) => void = () => undefined;
        mockSelection.load.mockImplementationOnce(
          () => new Promise((resolve) => (answer = resolve)),
        );
        mockPanel.count = 0;
        await act(async () => {
          mockLive.props?.onLibraries?.();
          mockLive.props?.onLibraries?.();
        });
        await act(async () => answer(CHOSEN));
        expect(mockSelection.load.mock.calls.length).toBe(reads + 1);
        expect(texts(tree)).toContain("libraries panel");
        act(() => tree.unmount());
      });

      it("a read that lands after the viewer went to another screen (Channels) opens nothing over it", async () => {
        const tree = await live();
        let answer: (c: StoredSelection) => void = () => undefined;
        mockSelection.load.mockImplementationOnce(
          () => new Promise((resolve) => (answer = resolve)),
        );
        await act(async () => {
          mockLive.props?.onLibraries?.();
        });
        await act(async () => {
          mockLive.props?.onChannels?.();
        });
        mockPanel.count = 0;
        await act(async () => answer(CHOSEN));
        expect(mockPanel.count).toBe(0);
        act(() => tree.unmount());
      });

      it("a read that lands after the live screen was replaced by another lineup's opens nothing (a stale run is never captured)", async () => {
        const tree = await live();
        let answer: (c: StoredSelection) => void = () => undefined;
        mockSelection.load.mockImplementationOnce(
          () => new Promise((resolve) => (answer = resolve)),
        );
        await act(async () => {
          mockLive.props?.onLibraries?.();
        });
        await act(async () => {
          mockLive.props?.onChannels?.();
        });
        await act(async () => {
          mockChannels.props?.onDone?.(
            {
              counts: { selectionEmpty: false, listedLibraries: 2 },
              days: [dayOf(1, FULL)],
              channels: [],
              source: "server",
              nowMs: 5n,
            },
            null,
          );
        });
        expect(mockLive.props).not.toBeNull();
        mockPanel.count = 0;
        await act(async () => answer(CHOSEN));
        expect(mockPanel.count).toBe(0);
        act(() => tree.unmount());
      });

      it("a reset's replan that lands while Channels is still up stays when the screen then closes on the old run", async () => {
        const tree = await live();
        await act(async () => {
          mockLive.props?.onChannels?.();
        });
        const mounts = mockLive.mounts;
        const { run, onDone } = mockChannels.props!;
        const fresh = { ...mockLive.props?.run, nowMs: 99n, channels: [] };
        await act(async () => {
          mockChannels.props?.onReplanning?.(Promise.resolve(fresh));
        });
        // As the route closes after a reset: with the run and callback it had when the reset was made.
        await act(async () => onDone?.(run, null));
        expect(mockLive.props?.run).toBe(fresh);
        expect(mockLive.props?.channelsSlot).toBeFalsy();
        expect(mockLive.mounts).toBe(mounts);
        act(() => tree.unmount());
      });

      it("going to the background closes Channels by the screen's own way out", async () => {
        const tree = await live();
        await act(async () => {
          mockLive.props?.onChannels?.();
        });
        const leave = jest.fn();
        mockChannels.props!.leaveRef!.current = leave;
        act(() => mockLive.props?.onCloseSlot?.());
        expect(leave).toHaveBeenCalledTimes(1);
        act(() => tree.unmount());
      });

      it("says over live TV that a channel switched on is on the air", async () => {
        const tree = await live();
        await act(async () => {
          mockLive.props?.onChannels?.();
        });
        const said = jest
          .spyOn(readyLineModule, "readyLine")
          .mockReturnValue("352 Neon Rain is on the air");
        await act(async () => {
          mockChannels.props?.onReplanning?.(
            Promise.resolve(mockLive.props?.run),
            new Set(["a"]),
          );
        });
        expect(texts(tree)).toContain("352 Neon Rain is on the air");
        said.mockRestore();
        act(() => tree.unmount());
      });

      it("says nothing of a plan for a lineup that is no longer up", async () => {
        const tree = await live();
        await act(async () => {
          mockLive.props?.onChannels?.();
        });
        const said = jest
          .spyOn(readyLineModule, "readyLine")
          .mockReturnValue("352 Neon Rain is on the air");
        const { onReplanning } = mockChannels.props!;
        const fresh = { ...mockLive.props?.run, nowMs: 99n, channels: [] };
        await act(async () => onReplanning?.(Promise.resolve(fresh)));
        said.mockClear();
        // Made over the lineup the first one took the place of.
        await act(async () =>
          onReplanning?.(Promise.resolve({ ...fresh, nowMs: 100n })),
        );
        expect(said).not.toHaveBeenCalled();
        said.mockRestore();
        act(() => tree.unmount());
      });

      it("a replan that lands after Channels closed swaps the lineup in without a new live screen", async () => {
        const tree = await live();
        await act(async () => {
          mockLive.props?.onChannels?.();
        });
        const before = mockLive.props?.run;
        const mounts = mockLive.mounts;
        let land: (run: unknown) => void = () => undefined;
        const replanning = new Promise<unknown>((resolve) => (land = resolve));
        await act(async () => {
          mockChannels.props?.onReplanning?.(replanning);
          mockChannels.props?.onDone?.(mockChannels.props.run, null);
        });
        // Closed at once, on the old lineup, still the same screen.
        expect(mockLive.props?.run).toBe(before);
        const fresh = { ...before, nowMs: 99n, channels: [] };
        await act(async () => land(fresh));
        expect(mockLive.props?.run).toBe(fresh);
        expect(mockLive.mounts).toBe(mounts);
        act(() => tree.unmount());
      });

      it("a read that lands after the viewer left live TV (signed out) opens nothing", async () => {
        const tree = await live();
        let answer: (c: StoredSelection) => void = () => undefined;
        mockSelection.load.mockImplementationOnce(
          () => new Promise((resolve) => (answer = resolve)),
        );
        await act(async () => {
          mockLive.props?.onLibraries?.();
        });
        await act(async () => {
          mockLive.props?.onSignOut?.();
        });
        mockPanel.count = 0;
        await act(async () => answer(CHOSEN));
        expect(mockPanel.count).toBe(0);
        act(() => tree.unmount());
      });

      describe("the live screen's Sign out waits for the server (#486, Fire's NotRevoked step)", () => {
        /** A sign-out the test answers later; the holder is cleared at once, as the service does. */
        const pendingSignOut = () => {
          let answer!: (r: "complete" | "incomplete") => void;
          mockService.signOut.mockImplementationOnce(() => {
            mockHolder.current.clear();
            return new Promise((resolve) => {
              answer = resolve;
            });
          });
          return (r: "complete" | "incomplete") => answer(r);
        };
        /** Starts the live screen's Sign out; `told` is its answer once it has one. */
        const signOut = () => {
          const out: { told?: boolean } = {};
          void mockLive.props?.onSignOut?.().then((v) => {
            out.told = v;
          });
          return out;
        };
        const settle = () => act(async () => undefined);

        it("a session that ends while watching opens sign-in through the launch check, as on Fire (#834)", async () => {
          const tree = await live();
          await act(async () => {
            mockHolder.current.clear();
          });
          expect(texts(tree)).toContain("sign-in screen");
          expect(mockSignInRenders.props.start).toBe("launch");
          act(() => tree.unmount());
        });

        it("a told server leaves at once: one abandon, one sign-out, in that order, and no notice", async () => {
          const tree = await live();
          const out = signOut();
          await settle();
          expect(out.told).toBe(true);
          expect(mockService.signOut).toHaveBeenCalledTimes(1);
          expect(
            mockService.abandonAttempts.mock.invocationCallOrder[0],
          ).toBeLessThan(mockService.signOut.mock.invocationCallOrder[0]);
          expect(texts(tree)).toContain("sign-in screen");
          expect(mockSignInRenders.props.notice ?? null).toBeNull();
          // The viewer's own sign-out is the server step (Fire `afterSignOut`).
          expect(mockSignInRenders.props.start).toBe("serverScreen");
          act(() => tree.unmount());
        });

        it("keeps the live screen while the server has not answered, though the session is already cleared", async () => {
          const tree = await live();
          pendingSignOut();
          signOut();
          await settle();
          expect(mockHolder.current.current()).toBeNull();
          expect(texts(tree)).not.toContain("sign-in screen");
          act(() => tree.unmount());
        });

        it("a server that could not be told keeps the live screen, answers false, and leaves only on the question's go on, with no notice", async () => {
          const tree = await live();
          const answer = pendingSignOut();
          const out = signOut();
          await act(async () => answer("incomplete"));
          expect(out.told).toBe(false);
          expect(texts(tree)).not.toContain("sign-in screen");
          expect(mockService.signOut).toHaveBeenCalledTimes(1);
          await act(async () => {
            mockLive.props?.onSignedOut?.();
          });
          expect(texts(tree)).toContain("sign-in screen");
          expect(mockSignInRenders.props.notice ?? null).toBeNull();
          expect(mockService.signOut).toHaveBeenCalledTimes(1);
          act(() => tree.unmount());
        });

        it("a revoke that hangs shows the not-told step after the wait, ignores its late answer, and leaves on go on", async () => {
          const tree = await live();
          const answer = pendingSignOut();
          const out = signOut();
          await act(async () => {
            jest.advanceTimersByTime(RESTORE_DEADLINE_MS - 1);
          });
          expect(out.told).toBeUndefined();
          await act(async () => {
            jest.advanceTimersByTime(1);
          });
          expect(out.told).toBe(false);
          expect(texts(tree)).not.toContain("sign-in screen");
          await act(async () => answer("complete"));
          expect(texts(tree)).not.toContain("sign-in screen");
          await act(async () => {
            mockLive.props?.onSignedOut?.();
          });
          expect(texts(tree)).toContain("sign-in screen");
          expect(mockService.signOut).toHaveBeenCalledTimes(1);
          act(() => tree.unmount());
        });
      });

      describe("the Libraries panel (a change at once)", () => {
        const BOTH = new Set([LIST_A, LIST_B]);
        const built = (nowMs: bigint, extra = {}) => ({
          kind: "ok",
          value: {
            counts: { selectionEmpty: false, listedLibraries: 2, ...extra },
            library: { snapshot: { items: [] } },
            days: [dayOf(1, FULL)],
            channels: [],
            source: "server",
            nowMs,
          },
        });
        /** The panel is up over the live screen. */
        const asked = async () => {
          const tree = await live();
          await open();
          return tree;
        };
        /** The viewer's visit, as the panel makes it, then Select on Shows: the change is under way. */
        const ticked = async () => {
          const { choices, stored } = mockPanel.props;
          await act(async () => {
            choices.open(stored);
          });
          await act(async () => {
            choices.move(false);
            choices.select();
          });
        };
        const notice = () => mockPanel.props.choices.getState().notice;
        const saved = () => mockSelection.save.mock.calls.map((c) => c[2]);

        it("opens over the same live screen (nothing re-tunes) with the stored choice and the server's name; Back closes it, still signed in", async () => {
          const tree = await live();
          const mounts = mockLive.mounts;
          await open();
          expect(texts(tree)).toContain("libraries panel");
          expect(texts(tree)).not.toContain("libraries screen");
          expect(mockPanel.props.stored).toBe(CHOSEN_IDS);
          expect(mockPanel.props.serverName).toBe("Synthetic");
          expect(mockLive.mounts).toBe(mounts);
          await act(async () => mockPanel.props.onDone());
          expect(texts(tree)).not.toContain("libraries panel");
          expect(mockLive.mounts).toBe(mounts);
          expect(mockService.signOut).not.toHaveBeenCalled();
          expect(mockLoads).toHaveLength(1);
          act(() => tree.unmount());
        });

        it("with no device store nothing is kept: the panel opens with no choice to show", async () => {
          const tree = await live();
          mockSelection.load.mockResolvedValueOnce({ kind: "noStore" });
          await open();
          expect(texts(tree)).toContain("libraries panel");
          expect(mockPanel.props.stored).toBeNull();
          act(() => tree.unmount());
        });

        it("a change made while an update is out wins: the update's build is stopped, then run again from what the change left", async () => {
          const tree = await live();
          await act(async () => mockLive.props?.onUpdate?.());
          await startLoads();
          await open();
          await ticked();
          // The overtaken build is told to stop: it must not store the old libraries' lineup over the change's.
          expect(mockLoads[1].wanted?.()).toBe(false);
          expect(mockLoads[2].wanted?.()).toBe(true);
          await act(async () => mockLoads[2].settle(built(5n)));
          await act(async () => mockPanel.props.onDone());
          mockSelection.load.mockResolvedValue({ kind: "chosen", ids: BOTH });
          await act(async () => mockLoads[1].settle(built(9n)));
          await startLoads();
          expect(mockLive.props?.run?.nowMs).toBe(5n);
          expect(mockLive.props?.updateLine).toBe("Updating…");
          expect(mockLoads[3].chosen).toEqual(BOTH);
          await act(async () => mockLoads[3].settle(built(11n)));
          expect(mockLive.props?.run?.nowMs).toBe(11n);
          act(() => tree.unmount());
        });

        it("an update over a lineup held behind the Libraries panel repairs that one, not the one still playing", async () => {
          const tree = await live();
          await act(async () => mockLive.props?.onUpdate?.());
          await startLoads();
          await open();
          await ticked();
          await act(async () => mockLoads[2].settle(built(5n)));
          mockSelection.load.mockResolvedValue({ kind: "chosen", ids: BOTH });
          await act(async () => mockLoads[1].settle(built(9n)));
          await startLoads();
          const kept = jest.spyOn(removedLibraries, "keptOverRefresh");
          await act(async () => mockLoads[3].settle(built(11n)));
          expect(kept.mock.calls[0]![0].nowMs).toBe(5n);
          kept.mockRestore();
          act(() => tree.unmount());
        });

        it("Update pressed while a change is building waits for it, and builds from what a failed one puts back", async () => {
          const tree = await asked();
          await ticked();
          await act(async () => mockPanel.props.onDone());
          await act(async () => mockLive.props?.onUpdate?.());
          await startLoads();
          // Only the change's own load so far.
          expect(mockLoads).toHaveLength(2);
          await act(async () =>
            mockLoads[1].settle({
              kind: "failure",
              error: { kind: "Timeout", causes: [] },
            }),
          );
          await startLoads();
          expect(mockLoads).toHaveLength(3);
          expect(mockLoads[2].chosen).toBe(CHOSEN_IDS);
          act(() => tree.unmount());
        });

        it("a change stores the choice and builds from it in the background; live TV keeps playing until Back, then takes the new lineup without a new screen", async () => {
          const tree = await asked();
          const mounts = mockLive.mounts;
          await ticked();
          expect(saved()).toEqual([BOTH]);
          expect(mockLoads).toHaveLength(2);
          // Stored, and the library is being read.
          expect(mockPanel.props.choices.getState().rows[1]).toMatchObject({
            adding: true,
          });
          expect(mockLoads[1].chosen).toEqual(BOTH);
          expect(mockLoads[1].background).toBe(true);
          expect(texts(tree)).not.toContain("Loading...");
          await act(async () => mockLoads[1].settle(built(5n)));
          expect(notice()).toBe("Saved");
          expect(mockLive.props?.run?.nowMs).toBe(0n);
          expect(mockLive.mounts).toBe(mounts);
          await act(async () => mockPanel.props.onDone());
          expect(mockLive.props?.run?.nowMs).toBe(5n);
          expect(mockLive.mounts).toBe(mounts);
          act(() => tree.unmount());
        });

        it("going to the background closes the panel as Back does, and the change still out lands", async () => {
          const tree = await asked();
          await ticked();
          await act(async () => mockLive.props?.onCloseSlot?.());
          expect(texts(tree)).not.toContain("libraries panel");
          expect(mockLive.props?.onCloseSlot).toBeUndefined();
          await act(async () => mockLoads[1].settle(built(9n)));
          expect(mockLive.props?.run?.nowMs).toBe(9n);
          expect(saved()).toEqual([BOTH]);
          act(() => tree.unmount());
        });

        it("a lineup built after the panel closed replaces the one in use at once", async () => {
          const tree = await asked();
          await ticked();
          await act(async () => mockPanel.props.onDone());
          expect(mockLive.props?.run?.nowMs).toBe(0n);
          const mounts = mockLive.mounts;
          await act(async () => mockLoads[1].settle(built(9n)));
          expect(mockLive.props?.run?.nowMs).toBe(9n);
          expect(mockLive.mounts).toBe(mounts);
          act(() => tree.unmount());
        });

        it("the library is kept for the next start once the lineup is in use", async () => {
          const tree = await asked();
          // The first lineup's own write goes first.
          await act(async () => {
            jest.advanceTimersByTime(2100);
          });
          await ticked();
          mockStored.afterShown.mockClear();
          await act(async () => mockLoads[1].settle(built(5n)));
          await act(async () => {
            jest.advanceTimersByTime(2100);
          });
          expect(mockStored.afterShown).toHaveBeenCalledTimes(1);
          act(() => tree.unmount());
        });

        it.each([false, true])(
          "an unticked library is off the air before the build ends; the repair is kept for the build, or failing undoes it (fails: %s)",
          async (fails) => {
            mockSelection.load.mockResolvedValue({
              kind: "chosen",
              ids: new Set([LIST_A, LIST_B]),
            });
            const repaired = ["repaired"] as never;
            const without = jest
              .spyOn(removedLibraries, "withoutLibraries")
              .mockImplementation(async (run) => ({ ...run, days: repaired }));
            await deviceRepairs().write("kept before");
            const kept = jest.spyOn(deviceRepairs(), "write");
            jest.spyOn(removedLibraries, "recordOf").mockReturnValue({
              server: "s",
              user: "u",
              days: [],
              info: new Map(),
            });
            const tree = await asked();
            await ticked();
            expect(without.mock.calls[0][1]).toEqual(new Set([LIST_A]));
            await act(async () => mockPanel.props.onDone());
            const days = () =>
              (mockLive.props?.run as { days?: unknown } | undefined)?.days;
            expect(days()).toBe(repaired);
            await act(async () =>
              mockLoads[1].settle(
                fails
                  ? {
                      kind: "failure",
                      error: { kind: "Unavailable", causes: [] },
                    }
                  : built(5n),
              ),
            );
            expect(mockLive.props?.run?.nowMs).toBe(fails ? 0n : 5n);
            // The record is kept, and a failed change puts back what was kept before (nothing).
            expect(kept.mock.calls.slice(1)).toEqual(
              fails ? [["kept before"]] : [],
            );
            act(() => tree.unmount());
            jest.restoreAllMocks();
          },
        );

        it("adding a library drops the kept repair", async () => {
          await deviceRepairs().write("kept before");
          const tree = await asked();
          await ticked();
          expect(await deviceRepairs().read()).toBeNull();
          act(() => tree.unmount());
        });

        it("a build that fails stores the previous choice again, says so, and live TV is as it was", async () => {
          const tree = await asked();
          await ticked();
          mockSelection.save.mockClear();
          await act(async () =>
            mockLoads[1].settle({
              kind: "failure",
              error: { kind: "Unavailable", causes: [] },
            }),
          );
          expect(saved()).toEqual([CHOSEN_IDS]);
          expect(notice()).toBe("Failed");
          await act(async () => mockPanel.props.onDone());
          expect(mockLive.props?.run?.nowMs).toBe(0n);
          expect(mockService.signOut).not.toHaveBeenCalled();
          act(() => tree.unmount());
        });

        it("a build that finds none of the chosen libraries says the server isn't showing them, and stores the previous choice again", async () => {
          const tree = await asked();
          await ticked();
          mockSelection.save.mockClear();
          await act(async () =>
            mockLoads[1].settle(built(1n, { selectionEmpty: true })),
          );
          expect(saved()).toEqual([CHOSEN_IDS]);
          expect(notice()).toBe("NotListed");
          act(() => tree.unmount());
        });

        it("a build that throws is a failed change", async () => {
          const tree = await asked();
          await ticked();
          mockSelection.save.mockClear();
          await act(async () =>
            mockLoads[1].settle(Promise.reject(new Error("synthetic"))),
          );
          expect(saved()).toEqual([CHOSEN_IDS]);
          expect(notice()).toBe("Failed");
          act(() => tree.unmount());
        });

        it("a choice that could not be stored builds nothing and says so", async () => {
          const tree = await asked();
          mockStore.present = true;
          mockSelection.save.mockResolvedValueOnce(false);
          await ticked();
          expect(mockLoads).toHaveLength(1);
          expect(notice()).toBe("Failed");
          act(() => tree.unmount());
        });

        it("a refused session signs out, as for any load, and does not store the previous choice again", async () => {
          const tree = await asked();
          await ticked();
          mockSelection.save.mockClear();
          await act(async () =>
            mockLoads[1].settle({
              kind: "failure",
              error: { kind: "SessionExpired", causes: [] },
            }),
          );
          expect(mockService.signOut).toHaveBeenCalledTimes(1);
          expect(mockSelection.save).not.toHaveBeenCalled();
          act(() => tree.unmount());
        });

        it("a build that hangs is given up when the watchdog fires: the previous choice is stored again, and a late answer is ignored", async () => {
          const tree = await asked();
          await ticked();
          mockSelection.save.mockClear();
          await act(async () => {
            jest.advanceTimersByTime(LOAD_WATCHDOG_MS + 100);
          });
          expect(saved()).toEqual([CHOSEN_IDS]);
          expect(notice()).toBe("Failed");
          await act(async () => mockLoads[1].settle(built(7n)));
          await act(async () => mockPanel.props.onDone());
          expect(mockLive.props?.run?.nowMs).toBe(0n);
          act(() => tree.unmount());
        });

        it("a build that ends clears its ten-minute timer", async () => {
          const tree = await asked();
          const set = jest.spyOn(globalThis, "setTimeout");
          const clear = jest.spyOn(globalThis, "clearTimeout");
          try {
            await ticked();
            await act(async () => mockLoads[1].settle(built(5n)));
            const at = set.mock.calls.findIndex(
              (c) => c[1] === LOAD_WATCHDOG_MS,
            );
            expect(at).toBeGreaterThanOrEqual(0);
            expect(clear).toHaveBeenCalledWith(set.mock.results[at]?.value);
          } finally {
            set.mockRestore();
            clear.mockRestore();
          }
          act(() => tree.unmount());
        });

        it("signing out while the build runs stores and shows nothing more", async () => {
          const tree = await asked();
          await ticked();
          await act(async () => {
            mockLive.props?.onSignOut?.();
          });
          mockSelection.save.mockClear();
          await act(async () => mockLoads[1].settle(built(5n)));
          expect(mockSelection.save).not.toHaveBeenCalled();
          expect(texts(tree)).toContain("sign-in screen");
          act(() => tree.unmount());
        });

        it("a session the listing refuses signs out and says so on sign-in, as at setup", async () => {
          const tree = await asked();
          mockListLibraries.mockResolvedValue({
            kind: "failure",
            error: { kind: "SessionExpired", causes: [] },
          });
          await act(async () => {
            mockPanel.props.choices.open(mockPanel.props.stored);
          });
          expect(mockService.signOut).toHaveBeenCalledTimes(1);
          expect(texts(tree)).toContain("sign-in screen");
          act(() => tree.unmount());
        });

        it("Family Mode turning on closes the panel, back to live TV on the lineup a change built", async () => {
          const tree = await asked();
          await ticked();
          await act(async () => mockLoads[1].settle(built(5n)));
          await act(async () =>
            mockLock.set({
              kind: "known",
              state: { enabled: true, cap: "teen", pinSet: true },
            }),
          );
          expect(texts(tree)).not.toContain("libraries panel");
          expect(mockLive.props?.run?.nowMs).toBe(5n);
          act(() => tree.unmount());
        });

        it("the panel keeps its choices for the session: a second visit is the same object", async () => {
          const tree = await asked();
          const first = mockPanel.props.choices;
          await act(async () => mockPanel.props.onDone());
          await open();
          expect(mockPanel.props.choices).toBe(first);
          act(() => tree.unmount());
        });
      });

      describe("Update library (the sheet's second Library row)", () => {
        const update = async () => {
          await act(async () => {
            mockLive.props?.onUpdate?.();
          });
          await startLoads();
        };
        const built = (nowMs: bigint) => ({
          kind: "ok",
          value: {
            counts: { selectionEmpty: false, listedLibraries: 2 },
            library: { snapshot: { items: [] } },
            days: [dayOf(1, FULL)],
            channels: [{ number: 7 }],
            source: "server",
            nowMs,
          },
        });

        it("rebuilds the lineup from the stored choice, writes nothing, and says when it finished", async () => {
          const tree = await live();
          expect(mockLive.props?.onUpdate).toBeDefined();
          await update();
          expect(mockLoads).toHaveLength(2);
          expect(mockLoads[1].chosen).toBe(CHOSEN_IDS);
          await act(async () => {
            mockLoads[1].settle(built(BigInt(Date.UTC(2026, 11, 5, 20, 42))));
          });
          // The new lineup replaced the old one (which had no channels), not the old run back.
          expect(mockLive.props?.run?.nowMs).toBe(
            BigInt(Date.UTC(2026, 11, 5, 20, 42)),
          );
          expect(mockLive.props?.run?.channels).toHaveLength(1);
          expect(mockLive.props?.updateLine).toMatch(
            /^Updated at \d{1,2}:\d\d (AM|PM)$/,
          );
          expect(mockSelection.save).not.toHaveBeenCalled();
          act(() => tree.unmount());
        });

        it("an update's lineup goes through the repair of today's days, as a background sync's (Fire LostRepair)", async () => {
          const tree = await live();
          const kept = jest
            .spyOn(removedLibraries, "keptOverRefresh")
            .mockResolvedValue(built(3n).value as never);
          const playing = mockLive.props!.run;
          await update();
          await act(async () => {
            mockLoads[1].settle(built(9n));
          });
          expect(kept.mock.calls[0]![0]).toBe(playing);
          expect(mockLive.props?.run?.nowMs).toBe(3n);
          const keeper = kept.mock.calls[0]![3];
          await keeper.write("while wanted");
          kept.mockRestore();
          act(() => tree.unmount());
          // The screen is gone: a repair finishing late stores nothing.
          await keeper.write("too late");
          expect(await keeper.read()).toBe("while wanted");
        });

        it("an update that lands under the Channels screen is taken, and closing Channels keeps it", async () => {
          const tree = await live();
          await update();
          await act(async () => mockLive.props?.onChannels?.());
          await act(async () => {
            mockLoads[1].settle(built(9n));
          });
          expect(mockChannels.props?.run).toMatchObject({ nowMs: 9n });
          await act(async () =>
            mockChannels.props?.onDone?.(mockChannels.props.run, null),
          );
          expect(mockLive.props?.run?.nowMs).toBe(9n);
          expect(mockLive.props?.updateLine).toMatch(/^Updated at /);
          act(() => tree.unmount());
        });

        it("a channel change made while an update is out wins: the update is stopped and its lineup dropped", async () => {
          const tree = await live();
          await update();
          await act(async () => mockLive.props?.onChannels?.());
          let planned: () => void = () => undefined;
          // As Watch does it: the replan is told of at once, and Channels stays up until it has landed.
          await act(async () =>
            mockChannels.props?.onReplanning?.(
              new Promise((_resolve, reject) => {
                planned = () => reject(new Error("synthetic"));
              }),
            ),
          );
          expect(mockLoads[1].wanted?.()).toBe(false);
          await act(async () => {
            mockLoads[1].settle(built(9n));
          });
          await startLoads();
          expect(mockLive.props?.run?.nowMs).not.toBe(9n);
          expect(mockLive.props?.updateLine).toBe("Updating…");
          // The replan stores a lineup too: the update waits for it before it runs again.
          expect(mockLoads).toHaveLength(2);
          await act(async () => planned());
          await startLoads();
          expect(mockLoads).toHaveLength(3);
          act(() => tree.unmount());
        });

        it("a second press while the choice is read starts one update", async () => {
          const tree = await live();
          await act(async () => {
            mockLive.props?.onUpdate?.();
            mockLive.props?.onUpdate?.();
          });
          await startLoads();
          expect(mockLoads).toHaveLength(2);
          act(() => tree.unmount());
        });

        it("a second press while an update is building starts nothing", async () => {
          const tree = await live();
          await update();
          await update();
          expect(mockLoads).toHaveLength(2);
          act(() => tree.unmount());
        });

        it("a failed update keeps the lineup that was playing, with the reason and that nothing changed, and writes nothing", async () => {
          const tree = await live();
          await update();
          await act(async () => {
            mockLoads[1].settle({
              kind: "failure",
              error: { kind: "Timeout", causes: [] },
            });
          });
          expect(mockLive.props).not.toBeNull();
          expect(mockLive.props?.updateLine).toBe(
            "Couldn’t reach the server. Nothing changed.",
          );
          expect(mockSelection.save).not.toHaveBeenCalled();
          expect(mockService.signOut).not.toHaveBeenCalled();
          act(() => tree.unmount());
        });

        it("an Update library that hangs goes back to the lineup that was playing, with the line, when the watchdog fires; a late result is ignored", async () => {
          const tree = await live();
          await update();
          await act(async () => {
            jest.advanceTimersByTime(LOAD_WATCHDOG_MS + 100);
          });
          expect(mockLive.props).not.toBeNull();
          expect(mockLive.props?.updateLine).toBe(
            "The server had a problem. Nothing changed.",
          );
          expect(texts(tree)).not.toContain(LOAD_HUNG);
          expect(mockService.signOut).not.toHaveBeenCalled();
          await act(async () => {
            mockLoads[1].settle({
              kind: "failure",
              error: { kind: "Timeout", causes: [] },
            });
          });
          expect(texts(tree)).not.toContain(
            "Couldn’t reach the server. Nothing changed.",
          );
          act(() => tree.unmount());
        });

        it("libraries gone from the server say to choose them in Libraries, and keep live TV", async () => {
          const tree = await live();
          await update();
          await act(async () => {
            mockLoads[1].settle({
              kind: "ok",
              value: {
                counts: { selectionEmpty: true, listedLibraries: 2 },
                channels: [],
                source: "server",
                nowMs: 1n,
              },
            });
          });
          expect(mockLive.props).not.toBeNull();
          expect(mockLive.props?.updateLine).toBe(
            "This TV’s libraries are gone from the server. Choose them in Libraries. Nothing changed.",
          );
          act(() => tree.unmount());
        });

        it("an empty listing says the server could not be read, not that the libraries are gone, and keeps live TV", async () => {
          const tree = await live();
          await update();
          await act(async () => {
            mockLoads[1].settle({
              kind: "ok",
              value: {
                counts: { selectionEmpty: true, listedLibraries: 0 },
                channels: [],
                source: "server",
                nowMs: 1n,
              },
            });
          });
          expect(mockLive.props).not.toBeNull();
          expect(mockLive.props?.updateLine).toBe(
            "The server sent something StationBreak couldn’t read. Nothing changed.",
          );
          act(() => tree.unmount());
        });

        it("a refused session still signs out", async () => {
          await live();
          await update();
          await act(async () => {
            mockLoads[1].settle({
              kind: "failure",
              error: { kind: "SessionExpired", causes: [] },
            });
          });
          expect(mockService.signOut).toHaveBeenCalledTimes(1);
        });

        it("a refused session (expired, or another server's) signs out with no failure line", async () => {
          for (const kind of ["SessionExpired", "ServerMismatch"] as const) {
            mockService.signOut.mockClear();
            const tree = await live();
            await update();
            await act(async () => {
              mockLoads[mockLoads.length - 1].settle({
                kind: "failure",
                error: { kind, causes: [] },
              });
            });
            expect(mockService.signOut).toHaveBeenCalledTimes(1);
            expect(texts(tree).join("|")).not.toContain("Nothing changed");
            act(() => tree.unmount());
            mockLoads.length = 0;
            mockHolder.current = new SessionHolder();
          }
        });

        it("a build that throws says the server had a problem and keeps live TV", async () => {
          const tree = await live();
          await update();
          await act(async () => {
            mockLoads[1].settle(Promise.reject(new Error("synthetic")));
          });
          expect(mockLive.props).not.toBeNull();
          expect(mockLive.props?.updateLine).toBe(
            "The server had a problem. Nothing changed.",
          );
          act(() => tree.unmount());
        });

        it("a refused sign-in that is not a session error (unauthorized) says it expired, keeps live TV, and does not sign out", async () => {
          const tree = await live();
          await update();
          await act(async () => {
            mockLoads[1].settle({
              kind: "failure",
              error: { kind: "HttpUnauthorized", causes: [] },
            });
          });
          expect(mockLive.props?.updateLine).toBe(
            "Sign-in expired. Nothing changed.",
          );
          expect(mockService.signOut).not.toHaveBeenCalled();
          act(() => tree.unmount());
        });

        it("nothing stored builds nothing and says no libraries are chosen (not that the read failed)", async () => {
          const tree = await live();
          mockSelection.load.mockResolvedValueOnce({ kind: "none" });
          await update();
          expect(mockLoads).toHaveLength(1);
          expect(mockLive.props?.updateLine).toBe(
            "No libraries chosen. Choose them in Libraries.",
          );
          act(() => tree.unmount());
        });

        it("says Updating while live TV stays up, and the answer stays until the next press", async () => {
          const tree = await live();
          const mounts = mockLive.mounts;
          await update();
          // No loading screen: the same live screen, still up, with the line for the sheet.
          expect(mockLive.props?.updateLine).toBe("Updating…");
          await act(async () => {
            mockLoads[1].settle(built(BigInt(Date.UTC(2026, 11, 5, 20, 42))));
          });
          await act(async () => {
            jest.advanceTimersByTime(60_000);
          });
          expect(mockLive.props?.updateLine).toMatch(/^Updated at /);
          expect(mockLive.mounts).toBe(mounts);
          await update();
          expect(mockLive.props?.updateLine).toBe("Updating…");
          act(() => tree.unmount());
        });

        it("a stored choice that cannot be read builds nothing: live TV stays with the line", async () => {
          const tree = await live();
          mockStore.present = true;
          mockSelection.load.mockResolvedValueOnce({ kind: "unreadable" });
          await update();
          expect(mockLoads).toHaveLength(1);
          expect(mockLive.props).not.toBeNull();
          expect(mockLive.props?.updateLine).toBe(
            "Couldn’t read your saved libraries. Try again.",
          );
          act(() => tree.unmount());
        });
      });
    });

    /** Switch user on Signed in as, reached by Back from the picker: the sign-out the test below is about. */
    const switchUser = async () => {
      await act(async () => {
        mockLibraries.props.onBack?.();
      });
      await act(async () => {
        mockSigned.props.onSwitchUser?.();
      });
    };

    it("Switch user shows nothing about a server that could not be told, as Fire's (#872)", async () => {
      mockSelection.load.mockResolvedValue({ kind: "none" });
      mockSignOutResult.value = "incomplete";
      const tree = await held();
      await startLoads();
      await switchUser();
      expect(texts(tree)).toContain("sign-in screen");
      expect(mockSignInRenders.props.notice ?? null).toBeNull();
      act(() => tree.unmount());
    });

    it("a stored selection with none of its libraries left loads nothing as a guide: the message, with Choose libraries", async () => {
      const tree = await held();
      await startLoads();
      await act(async () => {
        mockLoads[0].settle({
          kind: "ok",
          value: {
            counts: { selectionEmpty: true },
            channels: [],
            source: "server",
            nowMs: 0n,
          },
        });
      });
      const card = tree.root.findByType(StationCard);
      expect(card.props.spec).toBe(NO_LIBRARIES_SPEC);
      await act(async () => {
        tree.root
          .findByProps({ "aria-label": "Choose libraries" })
          .props.onPress();
      });
      expect(texts(tree)).toContain("libraries screen");
      act(() => tree.unmount());
    });

    it("on the no-libraries card, Back opens the library picker as OK does, and is not left to exit the app", async () => {
      const backs: Array<() => boolean | null | undefined> = [];
      jest
        .spyOn(BackHandler, "addEventListener")
        .mockImplementation((_event, handler) => {
          backs.push(handler);
          return { remove: jest.fn() };
        });
      const tree = await held();
      await startLoads();
      await act(async () => {
        mockLoads[0].settle({
          kind: "ok",
          value: {
            counts: { selectionEmpty: true },
            channels: [],
            source: "server",
            nowMs: 0n,
          },
        });
      });
      let handled: boolean | null | undefined = false;
      await act(async () => {
        handled = backs[backs.length - 1]();
      });
      expect(handled).toBe(true);
      expect(texts(tree)).toContain("libraries screen");
      act(() => tree.unmount());
    });

    it("a store that FAILS to read the choice asks again (Retry), and never offers wide defaults over a choice it could not read", async () => {
      mockStore.present = true;
      mockSelection.load.mockResolvedValueOnce({ kind: "unreadable" });
      const tree = await held();
      await startLoads();
      expect(texts(tree)).toContain(
        "Couldn’t read your saved libraries on this TV. Choose Retry to try again.",
      );
      expect(mockPanel.count).toBe(0);
      expect(mockLoads).toHaveLength(0);
      await pressedLabel(tree, "Retry");
      await startLoads();
      expect(mockSelection.load).toHaveBeenCalledTimes(2);
      expect(mockLoads).toHaveLength(1);
      expect(mockLoads[0].chosen).toBe(CHOSEN_IDS);
      act(() => tree.unmount());
    });

    it("a read that REJECTS (the store failing) is treated as unreadable: Retry, never the picker with wide defaults", async () => {
      mockStore.present = true;
      mockSelection.load.mockRejectedValueOnce(new Error("synthetic"));
      const tree = await held();
      await startLoads();
      expect(texts(tree)).toContain(
        "Couldn’t read your saved libraries on this TV. Choose Retry to try again.",
      );
      expect(mockPanel.count).toBe(0);
      act(() => tree.unmount());
    });

    it("on a device with no store at all, an unreadable choice is the picker (nothing is ever kept there)", async () => {
      mockStore.present = false;
      mockSelection.load.mockResolvedValueOnce({ kind: "noStore" });
      const tree = await held();
      await startLoads();
      expect(texts(tree)).toContain("libraries screen");
      // And Continue works: the choice applies to this run, though it cannot be stored.
      mockSelection.save.mockResolvedValue(false);
      expect(await mockLibraries.props.save?.(new Set(["b".repeat(32)]))).toBe(
        true,
      );
      act(() => tree.unmount());
    });

    it("with a store, a choice that could not be stored is a failure the picker shows (Continue again)", async () => {
      mockStore.present = true;
      mockSelection.load.mockResolvedValue({ kind: "none" });
      mockSelection.save.mockResolvedValue(false);
      const tree = await held();
      await startLoads();
      expect(await mockLibraries.props.save?.(new Set(["b".repeat(32)]))).toBe(
        false,
      );
      act(() => tree.unmount());
    });

    it("a load that says the token belongs to another server signs out, like a refused one", async () => {
      const tree = await held();
      await startLoads();
      await act(async () => {
        mockLoads[0].settle({
          kind: "failure",
          error: {
            kind: "ServerMismatch",
            causes: [],
          } satisfies MediaServerError,
        });
      });
      expect(mockService.signOut).toHaveBeenCalledTimes(1);
      act(() => tree.unmount());
    });

    it("a server that lists no library at all gets the no-libraries line whatever was asked (no selection flagged)", async () => {
      const tree = await held();
      await startLoads();
      await act(async () => {
        mockLoads[0].settle({
          kind: "ok",
          value: {
            counts: { selectionEmpty: false, listedLibraries: 0 },
            days: [dayOf(1, FULL)],
            channels: [],
            source: "server",
            nowMs: 0n,
          },
        });
      });
      expect(texts(tree)).toContain(
        "This server has no libraries StationBreak can use. Add a movie or TV library in Synthetic, then choose Retry.",
      );
      act(() => tree.unmount());
    });

    it("a server with no libraries at all says so with Fire's line, apart from 'the ones you chose are gone'", async () => {
      const tree = await held();
      await startLoads();
      await act(async () => {
        mockLoads[0].settle({
          kind: "ok",
          value: {
            counts: { selectionEmpty: true, listedLibraries: 0 },
            channels: [],
            source: "server",
            nowMs: 0n,
          },
        });
      });
      expect(texts(tree)).toContain(
        "This server has no libraries StationBreak can use. Add a movie or TV library in Synthetic, then choose Retry.",
      );
      expect(tree.root.findAllByType(StationCard)).toHaveLength(0);
      act(() => tree.unmount());
    });

    it("a sign-out while the selection is being read starts nothing", async () => {
      let release: (value: StoredSelection) => void = () => undefined;
      mockSelection.load.mockReturnValue(
        new Promise((resolve) => {
          release = resolve;
        }),
      );
      const tree = await held();
      await act(async () => {
        mockHolder.current.clear();
      });
      await act(async () => {
        release(CHOSEN);
      });
      await startLoads();
      expect(mockLoads).toHaveLength(0);
      expect(mockPanel.count).toBe(0);
      act(() => tree.unmount());
    });
  });
  describe("a launch with a stored lineup and library (#463)", () => {
    const STORED_RUN = {
      counts: { selectionEmpty: false, listedLibraries: 1 },
      library: { snapshot: { items: [] } },
      days: [dayOf(1, FULL)],
      channels: [{ number: 1, name: "Stored", nowPlaying: null }],
      source: "server",
      nowMs: 1n,
    };
    const FRESH_RUN = {
      counts: { selectionEmpty: false, listedLibraries: 1 },
      library: { snapshot: { items: [] } },
      days: [dayOf(1, FULL)],
      channels: [{ number: 1, name: "Fresh", nowPlaying: null }],
      source: "server",
      nowMs: 2n,
    };
    const held = () => {
      mockStored.enabled = true;
      mockRestore.mockImplementation(async () => {
        await Promise.resolve();
        mockHolder.current.set(SESSION);
        return { kind: "held" } as RestoreResult;
      });
    };
    // Past the launch's read of the stored data, short of the fetch behind it.
    const settle = async () => {
      await act(async () => {
        jest.advanceTimersByTime(10);
      });
    };
    const behind = async () => {
      await act(async () => {
        jest.advanceTimersByTime(REFRESH_DELAY_MS + 10);
      });
    };

    it("goes straight to live TV, never showing the loading screen, then fetches behind it", async () => {
      held();
      mockStored.answer = STORED_RUN;
      const tree = await mount(<App />);
      await settle();
      expect(mockLive.props?.run).toBe(STORED_RUN);
      expect(texts(tree)).not.toContain("Loading...");
      expect(mockLoads).toHaveLength(0);
      await behind();
      expect(mockLoads).toHaveLength(1);
      expect(mockLoads[0].session).toBe(SESSION);
      expect(mockLive.props?.run).toBe(STORED_RUN);
      act(() => tree.unmount());
    });

    it("the launch from stored data is a load the viewer waits on, and the fetch behind it is a background one (#462)", async () => {
      held();
      mockStored.answer = STORED_RUN;
      const tree = await mount(<App />);
      await settle();
      expect(mockStoredArgs).toHaveLength(1);
      expect(mockStoredArgs[0].background).toBeUndefined();
      await behind();
      expect(mockLoads[0].background).toBe(true);
      act(() => tree.unmount());
    });

    it("what the fetch brings goes through the repair of today's days, for this account (Fire LostRepair)", async () => {
      held();
      mockStored.answer = STORED_RUN;
      const kept = jest
        .spyOn(removedLibraries, "keptOverRefresh")
        .mockResolvedValue({ ...FRESH_RUN, nowMs: 3n } as never);
      const tree = await mount(<App />);
      await settle();
      await behind();
      await act(async () => {
        mockLoads[0].settle({ kind: "ok", value: FRESH_RUN });
      });
      expect(kept.mock.calls[0]!.slice(0, 3)).toEqual([
        STORED_RUN,
        FRESH_RUN,
        {
          server: SESSION.server.id.value,
          user: SESSION.userId.value,
        },
      ]);
      expect(mockLive.props?.run?.nowMs).toBe(3n);
      const keeper = kept.mock.calls[0]![3];
      await keeper.write("while wanted");
      expect(await keeper.read()).toBe("while wanted");
      kept.mockRestore();
      act(() => tree.unmount());
      // The screen is gone: a repair finishing late stores nothing.
      await keeper.write("too late");
      expect(await keeper.read()).toBe("while wanted");
    });

    it("the fetch's result replaces the lineup in use under the same live screen, and the library is kept after", async () => {
      held();
      mockStored.answer = STORED_RUN;
      const tree = await mount(<App />);
      await settle();
      expect(mockLive.mounts).toBe(1);
      const playing = mockLive.props?.playback;
      await behind();
      await act(async () => {
        mockLoads[0].settle({ kind: "ok", value: FRESH_RUN });
      });
      // The stream source is the one that was playing (a new one would end the tune).
      expect(mockLive.props?.playback).toBe(playing);
      expect(mockLive.props?.run).toBe(FRESH_RUN);
      // The same live screen (no remount, so nothing retuned).
      expect(mockLive.mounts).toBe(1);
      expect(mockStored.afterShown).not.toHaveBeenCalled();
      await act(async () => {
        jest.advanceTimersByTime(2100);
      });
      expect(mockStored.afterShown).toHaveBeenCalledTimes(1);
      act(() => tree.unmount());
    });

    it("a channel edit is shown when the fetch behind the launch swaps its lineup in first", async () => {
      held();
      mockStored.answer = STORED_RUN;
      const tree = await mount(<App />);
      await settle();
      await act(async () => mockLive.props?.onChannels?.());
      let land: (run: unknown) => void = () => undefined;
      const replanning = new Promise<unknown>((resolve) => (land = resolve));
      await act(async () => {
        mockChannels.props?.onReplanning?.(replanning);
        mockChannels.props?.onDone?.(mockChannels.props.run, null);
      });
      await behind();
      await act(async () => {
        mockLoads[0].settle({ kind: "ok", value: FRESH_RUN });
      });
      expect(mockLive.props?.run).toBe(FRESH_RUN);
      const edited = { ...FRESH_RUN, nowMs: 3n };
      await act(async () => land(edited));
      expect(mockLive.props?.run).toBe(edited);
      expect(mockLive.mounts).toBe(1);
      act(() => tree.unmount());
    });

    const comeBack = async () => {
      await act(async () => {
        for (const listener of [...mockAppListeners]) listener("active");
      });
    };

    it("fetches again on a return to the app, or while open, once the library is 6 hours old", async () => {
      held();
      mockStored.answer = STORED_RUN;
      const tree = await mount(<App />);
      await settle();
      await behind();
      await act(async () => {
        mockLoads[0].settle({ kind: "ok", value: FRESH_RUN });
      });
      await comeBack();
      expect(mockLoads).toHaveLength(1);
      await act(async () => {
        jest.advanceTimersByTime(STAY_CURRENT_MS - STAY_CHECK_MS);
      });
      expect(mockLoads).toHaveLength(1);
      await act(async () => {
        jest.advanceTimersByTime(2 * STAY_CHECK_MS);
      });
      expect(mockLoads).toHaveLength(2);
      expect(mockLoads[1].background).toBe(true);
      const later = { ...FRESH_RUN, nowMs: 3n };
      await act(async () => {
        mockLoads[1].settle({ kind: "ok", value: later });
      });
      expect(mockLive.props?.run).toBe(later);
      expect(mockLive.mounts).toBe(1);
      await act(async () => {
        jest.setSystemTime(Date.now() + STAY_CURRENT_MS);
      });
      await comeBack();
      expect(mockLoads).toHaveLength(3);
      act(() => tree.unmount());
    });

    it("a refused fetch is asked again by the timer only after 6 hours, and by a return at once; an unreachable server at each check", async () => {
      held();
      mockStored.answer = STORED_RUN;
      const tree = await mount(<App />);
      await settle();
      await behind();
      const fails = async (index: number, kind: string) => {
        await act(async () => {
          mockLoads[index].settle({
            kind: "failure",
            error: { kind, causes: [] },
          });
        });
      };
      const check = async (ms: number) => {
        await act(async () => {
          jest.advanceTimersByTime(ms);
        });
      };
      // Unreachable: the very next check asks again.
      await fails(0, "Timeout");
      await check(STAY_CHECK_MS);
      expect(mockLoads).toHaveLength(2);
      // Refused: the checks wait, a return does not.
      await fails(1, "ServerError");
      await check(2 * STAY_CHECK_MS);
      expect(mockLoads).toHaveLength(2);
      await comeBack();
      expect(mockLoads).toHaveLength(3);
      await fails(2, "ServerError");
      await check(STAY_CURRENT_MS - STAY_CHECK_MS);
      expect(mockLoads).toHaveLength(3);
      await check(2 * STAY_CHECK_MS);
      expect(mockLoads).toHaveLength(4);
      act(() => tree.unmount());
    });

    it("a lineup just read from the server, with nothing stored, is fetched again only once it is old", async () => {
      held();
      mockStored.answer = null;
      const tree = await mount(<App />);
      await settle();
      await startLoads();
      await act(async () => {
        mockLoads[0].settle({ kind: "ok", value: FRESH_RUN });
      });
      await behind();
      await comeBack();
      expect(mockLoads).toHaveLength(1);
      await act(async () => {
        jest.setSystemTime(Date.now() + STAY_CURRENT_MS);
      });
      await comeBack();
      expect(mockLoads).toHaveLength(2);
      expect(mockLoads[1].background).toBe(true);
      act(() => tree.unmount());
    });

    const fetchSettles = async (index: number, value: unknown) => {
      await act(async () => {
        mockLoads[index].settle({ kind: "ok", value });
      });
    };
    // A channel edit whose replan lands when `land` is called.
    const editMade = async () => {
      let land: (run: unknown) => void = () => undefined;
      await act(async () => mockLive.props?.onChannels?.());
      await act(async () => {
        mockChannels.props?.onReplanning?.(
          new Promise<unknown>((resolve) => (land = resolve)),
        );
        mockChannels.props?.onDone?.(mockChannels.props.run, null);
      });
      return (run: unknown) => act(async () => land(run));
    };
    const EDITED = { ...STORED_RUN, nowMs: 3n };
    const BOTH = { ...FRESH_RUN, nowMs: 4n };

    it("an edit that lands during the fetch is followed by another fetch, which has both (#715)", async () => {
      held();
      mockStored.answer = STORED_RUN;
      const tree = await mount(<App />);
      await settle();
      const land = await editMade();
      await behind();
      await land(EDITED);
      expect(mockLoads).toHaveLength(1);
      await fetchSettles(0, FRESH_RUN);
      // The first fetch is not surely planned with the edit.
      expect(mockLive.props?.run).toBe(EDITED);
      expect(mockLoads).toHaveLength(2);
      await fetchSettles(1, BOTH);
      expect(mockLive.props?.run).toBe(BOTH);
      expect(mockLive.mounts).toBe(1);
      act(() => tree.unmount());
    });

    it("an edit that lands after the fetch starts another fetch, which has both (#715)", async () => {
      held();
      mockStored.answer = STORED_RUN;
      const tree = await mount(<App />);
      await settle();
      const land = await editMade();
      await behind();
      await fetchSettles(0, FRESH_RUN);
      await land(EDITED);
      expect(mockLoads).toHaveLength(2);
      await fetchSettles(1, BOTH);
      expect(mockLive.props?.run).toBe(BOTH);
      expect(mockLive.mounts).toBe(1);
      act(() => tree.unmount());
    });

    it("an edit that lands before the fetch starts needs only that one (#715)", async () => {
      held();
      mockStored.answer = STORED_RUN;
      const tree = await mount(<App />);
      await settle();
      const land = await editMade();
      await land(EDITED);
      await behind();
      await fetchSettles(0, BOTH);
      expect(mockLive.props?.run).toBe(BOTH);
      expect(mockLoads).toHaveLength(1);
      act(() => tree.unmount());
    });

    it("the lineup fetched for an edit is swapped in under an open Channels screen (#715)", async () => {
      held();
      mockStored.answer = STORED_RUN;
      const tree = await mount(<App />);
      await settle();
      await act(async () => mockLive.props?.onChannels?.());
      await act(async () =>
        mockChannels.props?.onReplanning?.(Promise.resolve(EDITED)),
      );
      await behind();
      await fetchSettles(0, BOTH);
      expect(mockChannels.props?.run).toBe(BOTH);
      act(() => tree.unmount());
    });

    it("a fetch that settles under the Libraries panel is up when it closes unchanged (#721)", async () => {
      held();
      mockStored.answer = STORED_RUN;
      const tree = await mount(<App />);
      await settle();
      await act(async () => {
        mockLive.props?.onLibraries?.();
      });
      await behind();
      await fetchSettles(0, FRESH_RUN);
      await act(async () => mockPanel.props.onDone());
      expect(mockLive.props?.run).toBe(FRESH_RUN);
      expect(mockLive.mounts).toBe(1);
      act(() => tree.unmount());
    });

    it("an edit still planning under the Libraries panel is not lost to the fetch that settles there (#721)", async () => {
      held();
      mockStored.answer = STORED_RUN;
      const tree = await mount(<App />);
      await settle();
      await act(async () => mockLive.props?.onChannels?.());
      let land!: (run: typeof EDITED) => void;
      await act(async () =>
        mockChannels.props?.onReplanning?.(
          new Promise<typeof EDITED>((resolve) => (land = resolve)),
        ),
      );
      const { run: opened, onDone } = mockChannels.props!;
      await act(async () => onDone?.(opened, null));
      await act(async () => mockLive.props?.onLibraries?.());
      await behind();
      await fetchSettles(0, FRESH_RUN);
      await act(async () => land(EDITED));
      await behind();
      await fetchSettles(1, BOTH);
      await act(async () => mockPanel.props.onDone());
      expect(mockLive.props?.run).toBe(BOTH);
      act(() => tree.unmount());
    });

    it("Watch on the pre-fetch lineup keeps the fetched one swapped in under the screen (#721)", async () => {
      const lineup = { channels: [] };
      const fetched = { ...BOTH, lineup };
      held();
      mockStored.answer = { ...STORED_RUN, lineup };
      const tree = await mount(<App />);
      await settle();
      await act(async () => mockLive.props?.onChannels?.());
      // As a late ChannelsRoute close: the callback and the lineup it held when Watch was pressed.
      const { run: opened, onDone } = mockChannels.props!;
      await act(async () =>
        mockChannels.props?.onReplanning?.(Promise.resolve(EDITED)),
      );
      await behind();
      await fetchSettles(0, fetched);
      await act(async () => onDone?.(opened, 1));
      expect(mockLive.props?.run).toBe(fetched);
      // The picked channel is not in that lineup: nothing is retuned.
      expect(mockLive.props?.startChannel ?? null).toBeNull();
      act(() => tree.unmount());
    });

    it("a replan rejected under the Libraries panel leaves the fetched lineup up (#778)", async () => {
      held();
      mockStored.answer = STORED_RUN;
      const tree = await mount(<App />);
      await settle();
      await act(async () => mockLive.props?.onChannels?.());
      let fail!: (error: Error) => void;
      await act(async () =>
        mockChannels.props?.onReplanning?.(
          new Promise((_, reject) => (fail = reject)),
        ),
      );
      const { run: opened, onDone } = mockChannels.props!;
      await act(async () => onDone?.(opened, null));
      await act(async () => mockLive.props?.onLibraries?.());
      await behind();
      await fetchSettles(0, FRESH_RUN);
      await act(async () => fail(new Error("no")));
      await act(async () => mockPanel.props.onDone());
      expect(mockLive.props?.run).toBe(FRESH_RUN);
      act(() => tree.unmount());
    });

    it("a replan that lands under the Libraries panel is up even if the next fetch fails (#778)", async () => {
      held();
      mockStored.answer = STORED_RUN;
      const tree = await mount(<App />);
      await settle();
      const land = await editMade();
      await act(async () => mockLive.props?.onLibraries?.());
      await behind();
      await land(EDITED);
      await fetchSettles(0, FRESH_RUN);
      await act(async () => {
        mockLoads[1]?.settle({ kind: "failure", error: { kind: "Offline" } });
      });
      await act(async () => mockPanel.props.onDone());
      expect(mockLive.props?.run).toBe(EDITED);
      act(() => tree.unmount());
    });

    it("Watch tunes the picked channel by its number in the newer lineup (#778)", async () => {
      const numbered = (run: typeof STORED_RUN, number: number) => ({
        ...run,
        lineup: {
          channels: [
            {
              id: { value: "picked" },
              numberOverride: null,
              defaultNumber: number,
            },
          ],
        },
      });
      held();
      mockStored.answer = numbered(STORED_RUN, 1);
      const tree = await mount(<App />);
      await settle();
      await act(async () => mockLive.props?.onChannels?.());
      const { run: opened, onDone } = mockChannels.props!;
      await behind();
      await fetchSettles(0, numbered(FRESH_RUN, 2));
      // Under Channels with no edit the fetch is not swapped in, so a replan makes the newer lineup.
      await act(async () =>
        mockChannels.props?.onReplanning?.(
          Promise.resolve(numbered(EDITED, 2)),
        ),
      );
      await act(async () => onDone?.(opened, 1));
      // Tuned in place (#729): the screen under Channels is not made again.
      expect(mockLive.props?.tuneRequest).toEqual({ number: 2 });
      expect(mockLive.mounts).toBe(1);
      act(() => tree.unmount());
    });

    it.each([
      ["while Channels is open", false],
      ["after Channels closed", true],
    ])(
      "a replan rejected %s, the fetch kept off the screen, fetches again (#783)",
      async (_, closedFirst) => {
        held();
        mockStored.answer = STORED_RUN;
        const tree = await mount(<App />);
        await settle();
        await act(async () => mockLive.props?.onChannels?.());
        const { run: opened, onDone } = mockChannels.props!;
        let reject!: (error: Error) => void;
        await act(async () =>
          mockChannels.props?.onReplanning?.(
            new Promise<unknown>((_resolve, fail) => (reject = fail)),
          ),
        );
        await behind();
        await fetchSettles(0, FRESH_RUN);
        if (closedFirst) await act(async () => onDone?.(opened, null));
        await act(async () => reject(new Error("synthetic")));
        await behind();
        await fetchSettles(1, BOTH);
        if (!closedFirst) await act(async () => onDone?.(opened, null));
        expect(mockLive.props?.run).toBe(BOTH);
        expect(mockLive.mounts).toBe(1);
        act(() => tree.unmount());
      },
    );

    it("a replan rejected while the fetch runs is followed by another fetch (#783)", async () => {
      held();
      mockStored.answer = STORED_RUN;
      const tree = await mount(<App />);
      await settle();
      await act(async () => mockLive.props?.onChannels?.());
      let reject!: (error: Error) => void;
      await act(async () =>
        mockChannels.props?.onReplanning?.(
          new Promise<unknown>((_resolve, fail) => (reject = fail)),
        ),
      );
      await behind();
      await act(async () => reject(new Error("synthetic")));
      await fetchSettles(0, FRESH_RUN);
      expect(mockLoads).toHaveLength(2);
      await fetchSettles(1, BOTH);
      expect(mockChannels.props?.run).toBe(BOTH);
      act(() => tree.unmount());
    });

    it("a replan superseded by a later one asks for no fetch of its own (#783)", async () => {
      held();
      mockStored.answer = STORED_RUN;
      const tree = await mount(<App />);
      await settle();
      await act(async () => mockLive.props?.onChannels?.());
      let reject!: (error: Error) => void;
      await act(async () =>
        mockChannels.props?.onReplanning?.(
          new Promise<unknown>((_resolve, fail) => (reject = fail)),
        ),
      );
      await behind();
      await act(async () => reject(new StepsCancelled()));
      await fetchSettles(0, FRESH_RUN);
      expect(mockLoads).toHaveLength(1);
      act(() => tree.unmount());
    });

    // An edit still planning, back on live TV, where the fetch behind the launch then swaps its lineup in.
    const editThenSwap = async () => {
      held();
      mockStored.answer = STORED_RUN;
      const tree = await mount(<App />);
      await settle();
      await act(async () => mockLive.props?.onChannels?.());
      let reject!: (error: Error) => void;
      await act(async () =>
        mockChannels.props?.onReplanning?.(
          new Promise<unknown>((_resolve, fail) => (reject = fail)),
        ),
      );
      const { run: opened, onDone } = mockChannels.props!;
      await act(async () => onDone?.(opened, null));
      await behind();
      await fetchSettles(0, FRESH_RUN);
      const fail = () => act(async () => reject(new Error("synthetic")));
      return { tree, fail };
    };

    it("a replan rejected after the fetch swapped in: the next fetch replaces it (#796)", async () => {
      const { tree, fail } = await editThenSwap();
      expect(mockLive.props?.run).toBe(FRESH_RUN);
      await fail();
      await behind();
      await fetchSettles(1, BOTH);
      expect(mockLive.props?.run).toBe(BOTH);
      expect(mockLive.mounts).toBe(1);
      act(() => tree.unmount());
    });

    it("an edit made from that fetched lineup is not lost to the next fetch (#796)", async () => {
      const { tree, fail } = await editThenSwap();
      await fail();
      await behind();
      const land = await editMade();
      await fetchSettles(1, BOTH);
      await land(EDITED);
      expect(mockLive.props?.run).toBe(EDITED);
      expect(mockLoads).toHaveLength(3);
      act(() => tree.unmount());
    });

    it("an edit of a fetched lineup with none planning at its swap asks for no fetch (#796)", async () => {
      held();
      mockStored.answer = STORED_RUN;
      const tree = await mount(<App />);
      await settle();
      await behind();
      await fetchSettles(0, FRESH_RUN);
      const land = await editMade();
      await land(EDITED);
      await behind();
      expect(mockLoads).toHaveLength(1);
      expect(mockLive.props?.run).toBe(EDITED);
      act(() => tree.unmount());
    });

    it("an edit that ended before the swap no longer counts as planning (#796)", async () => {
      held();
      mockStored.answer = STORED_RUN;
      const tree = await mount(<App />);
      await settle();
      const land = await editMade();
      await land(EDITED);
      await behind();
      await fetchSettles(0, BOTH);
      const landNext = await editMade();
      await landNext({ ...BOTH, nowMs: 5n });
      await behind();
      expect(mockLoads).toHaveLength(1);
      act(() => tree.unmount());
    });

    it("one of two edits ending still leaves the other counted as planning (#796)", async () => {
      held();
      mockStored.answer = STORED_RUN;
      const tree = await mount(<App />);
      await settle();
      await act(async () => mockLive.props?.onChannels?.());
      const fails: ((error: Error) => void)[] = [];
      const edit = () =>
        act(async () =>
          mockChannels.props?.onReplanning?.(
            new Promise<unknown>((_resolve, fail) => fails.push(fail)),
          ),
        );
      await edit();
      await edit();
      const { run: opened, onDone } = mockChannels.props!;
      await act(async () => onDone?.(opened, null));
      // The first is superseded by the second, which is still out at the swap.
      await act(async () => fails[0](new StepsCancelled()));
      await behind();
      await fetchSettles(0, FRESH_RUN);
      await act(async () => fails[1](new Error("synthetic")));
      await behind();
      await fetchSettles(1, BOTH);
      expect(mockLive.props?.run).toBe(BOTH);
      act(() => tree.unmount());
    });

    const changeLibraries = async () => {
      await act(async () => {
        mockLive.props?.onLibraries?.();
      });
      const { choices, stored } = mockPanel.props;
      await act(async () => {
        choices.open(stored);
      });
      await act(async () => {
        choices.move(false);
        choices.select();
      });
      await act(async () => {
        jest.advanceTimersByTime(10);
      });
    };
    const fails = { kind: "failure", error: { kind: "Timeout", causes: [] } };
    const editThenWait = async () => {
      held();
      mockStored.answer = STORED_RUN;
      const tree = await mount(<App />);
      await settle();
      await (
        await editMade()
      )(EDITED);
      return tree;
    };

    it("a library change stops the fetch for an edit, and a failed change makes it again (#715)", async () => {
      const tree = await editThenWait();
      await behind();
      expect(mockLoads[0].wanted?.()).toBe(true);
      await changeLibraries();
      // It reads the old libraries, so it must not store them over the new choice.
      expect(mockLoads[0].wanted?.()).toBe(false);
      await act(async () => mockLoads[0].settle(fails));
      await act(async () => mockLoads[1].settle(fails));
      expect(mockLoads).toHaveLength(3);
      expect(mockLoads[2].wanted?.()).toBe(true);
      act(() => tree.unmount());
    });

    it("a library change stops the fetch behind the launch with no edit made (#715)", async () => {
      held();
      mockStored.answer = STORED_RUN;
      const tree = await mount(<App />);
      await settle();
      await behind();
      expect(mockLoads[0].wanted?.()).toBe(true);
      await changeLibraries();
      expect(mockLoads[0].wanted?.()).toBe(false);
      act(() => tree.unmount());
    });

    it("a sign-out stops the fetch behind the launch while its screen is still up (#715)", async () => {
      const tree = await editThenWait();
      await behind();
      expect(mockLoads[0].wanted?.()).toBe(true);
      // Not told: the live screen and its question stay up, so nothing else has ended this launch.
      mockSignOutResult.value = "incomplete";
      await act(async () => {
        await mockLive.props?.onSignOut?.();
      });
      expect(mockLoads[0].wanted?.()).toBe(false);
      await act(async () => mockLoads[0].settle(fails));
      expect(mockLoads).toHaveLength(1);
      act(() => tree.unmount());
    });

    it("a failed change whose previous choice cannot be stored again leaves the old fetch stopped (#721)", async () => {
      const tree = await editThenWait();
      await behind();
      // The new choice is stored; putting the old one back is refused.
      mockSelection.save.mockResolvedValueOnce(true);
      mockSelection.save.mockResolvedValueOnce(false);
      await changeLibraries();
      await act(async () => mockLoads[1].settle(fails));
      expect(mockLoads[0].wanted?.()).toBe(false);
      await act(async () => mockLoads[0].settle(fails));
      expect(mockLoads).toHaveLength(2);
      act(() => tree.unmount());
    });

    it("a library change before the fetched library is kept stops it being written (#721)", async () => {
      held();
      mockStored.answer = STORED_RUN;
      const tree = await mount(<App />);
      await settle();
      await behind();
      await fetchSettles(0, FRESH_RUN);
      await changeLibraries();
      await act(async () => {
        jest.advanceTimersByTime(2100);
      });
      expect(mockStored.afterShown).not.toHaveBeenCalled();
      act(() => tree.unmount());
    });

    it("an edit that lands after a failed library change is still shown (#785)", async () => {
      held();
      mockStored.answer = STORED_RUN;
      const tree = await mount(<App />);
      await settle();
      await act(async () => mockLive.props?.onChannels?.());
      let land!: (run: unknown) => void;
      await act(async () =>
        mockChannels.props?.onReplanning?.(
          new Promise<unknown>((resolve) => (land = resolve)),
        ),
      );
      const { run: opened, onDone } = mockChannels.props!;
      await act(async () => onDone?.(opened, null));
      await act(async () => mockLive.props?.onLibraries?.());
      await behind();
      // Swapped in under the panel, with the edit still planning.
      await fetchSettles(0, FRESH_RUN);
      await changeLibraries();
      await act(async () => mockLoads[1].settle(fails));
      await act(async () => land(EDITED));
      await act(async () => mockPanel.props.onDone());
      expect(mockLive.props?.run).toBe(EDITED);
      act(() => tree.unmount());
    });

    it("an edit that lands after a saved library change does not replace its lineup (#785)", async () => {
      held();
      mockStored.answer = STORED_RUN;
      const tree = await mount(<App />);
      await settle();
      await act(async () => mockLive.props?.onChannels?.());
      let land!: (run: unknown) => void;
      await act(async () =>
        mockChannels.props?.onReplanning?.(
          new Promise<unknown>((resolve) => (land = resolve)),
        ),
      );
      const { run: opened, onDone } = mockChannels.props!;
      await act(async () => onDone?.(opened, null));
      await act(async () => mockLive.props?.onLibraries?.());
      await behind();
      // Swapped in under the panel, with the edit still planning.
      await fetchSettles(0, FRESH_RUN);
      await changeLibraries();
      await act(async () => mockLoads[1].settle({ kind: "ok", value: BOTH }));
      await act(async () => land(EDITED));
      expect(mockLive.props?.run).toBe(FRESH_RUN);
      await act(async () => mockPanel.props.onDone());
      expect(mockLive.props?.run).toBe(BOTH);
      act(() => tree.unmount());
    });

    it.each([
      ["a failed library change is followed by it", fails, 2],
      [
        "a library change that is saved drops it",
        { kind: "ok", value: FRESH_RUN },
        1,
      ],
    ])(
      "a fetch due during a library change waits, and %s (#715)",
      async (_, answer, loads) => {
        const tree = await editThenWait();
        await changeLibraries();
        await behind();
        expect(mockLoads).toHaveLength(1);
        await act(async () => mockLoads[0].settle(answer));
        expect(mockLoads).toHaveLength(loads);
        act(() => tree.unmount());
      },
    );

    it("an older edit's lineup is not shown over the fetched one once a newer edit is made", async () => {
      held();
      mockStored.answer = STORED_RUN;
      const tree = await mount(<App />);
      await settle();
      await act(async () => mockLive.props?.onChannels?.());
      let land: (run: unknown) => void = () => undefined;
      await act(async () => {
        mockChannels.props?.onReplanning?.(
          new Promise<unknown>((resolve) => (land = resolve)),
        );
        mockChannels.props?.onDone?.(mockChannels.props.run, null);
      });
      await behind();
      await act(async () => {
        mockLoads[0].settle({ kind: "ok", value: FRESH_RUN });
      });
      await act(async () => mockLive.props?.onChannels?.());
      await act(async () =>
        mockChannels.props?.onReplanning?.(new Promise(() => undefined)),
      );
      await act(async () => land({ ...STORED_RUN, nowMs: 3n }));
      expect(mockChannels.props?.run).toBe(FRESH_RUN);
      act(() => tree.unmount());
    });

    it("a fetch that fails (offline) keeps playing from the stored data and shows no error", async () => {
      held();
      mockStored.answer = STORED_RUN;
      const tree = await mount(<App />);
      await settle();
      await behind();
      await act(async () => {
        mockLoads[0].settle({
          kind: "failure",
          error: { kind: "Timeout", causes: [] },
        });
      });
      expect(mockLive.props?.run).toBe(STORED_RUN);
      expect(texts(tree)).not.toContain("Couldn’t load your library");
      expect(texts(tree).join(" ")).not.toMatch(/Retry|failed/i);
      expect(mockService.signOut).not.toHaveBeenCalled();
      act(() => tree.unmount());
    });

    it("a refused token behind the stored launch signs out, as any load does", async () => {
      held();
      mockStored.answer = STORED_RUN;
      const tree = await mount(<App />);
      await settle();
      await behind();
      await act(async () => {
        mockLoads[0].settle({
          kind: "failure",
          error: { kind: "SessionExpired", causes: [] },
        });
      });
      expect(mockService.signOut).toHaveBeenCalled();
      act(() => tree.unmount());
    });

    it("a fetch that built nothing (the chosen libraries are gone) stops live TV for the card that says so", async () => {
      held();
      mockStored.answer = STORED_RUN;
      const tree = await mount(<App />);
      await settle();
      await behind();
      await act(async () => {
        mockLoads[0].settle({
          kind: "ok",
          value: {
            ...FRESH_RUN,
            counts: { selectionEmpty: true, listedLibraries: 1 },
          },
        });
      });
      expect(texts(tree)).toContain("PRESS OK TO CHOOSE LIBRARIES");
      // The libraries are back at the next look: live TV again, with no picker.
      await act(async () => {
        for (const listener of [...mockAppListeners]) listener("active");
      });
      await act(async () => {
        mockLoads[1].settle({ kind: "ok", value: FRESH_RUN });
      });
      expect(mockLive.props?.run).toBe(FRESH_RUN);
      act(() => tree.unmount());
    });

    it("a fetch that built nothing (the server lists no library) leaves the stored lineup playing", async () => {
      held();
      mockStored.answer = STORED_RUN;
      const tree = await mount(<App />);
      await settle();
      await behind();
      await act(async () => {
        mockLoads[0].settle({
          kind: "ok",
          value: {
            ...FRESH_RUN,
            counts: { selectionEmpty: true, listedLibraries: 0 },
          },
        });
      });
      expect(mockLive.props?.run).toBe(STORED_RUN);
      act(() => tree.unmount());
    });

    it("a fetch that ends after the viewer left live TV does not pull them back", async () => {
      held();
      mockStored.answer = STORED_RUN;
      const tree = await mount(<App />);
      await settle();
      await behind();
      await act(async () => {
        mockLive.props?.onChannels?.();
      });
      expect(mockChannels.props).not.toBeNull();
      await act(async () => {
        mockLoads[0].settle({ kind: "ok", value: FRESH_RUN });
      });
      expect(texts(tree)).not.toContain("Loading...");
      expect(mockLive.props?.run).toBe(STORED_RUN);
      act(() => tree.unmount());
    });

    it("with nothing stored (a first run, or another account or choice) the loading path runs as before", async () => {
      held();
      mockStored.answer = null;
      const tree = await mount(<App />);
      await settle();
      await startLoads();
      expect(mockStored.calls).toBe(1);
      expect(texts(tree)).toContain("Getting your library ready");
      expect(mockLoads).toHaveLength(1);
      // The viewer waits on this one: foreground pauses.
      expect(mockLoads[0].background).toBeUndefined();
      await act(async () => {
        mockLoads[0].settle({ kind: "ok", value: FRESH_RUN });
      });
      expect(mockLive.props?.run).toBe(FRESH_RUN);
      // A first load has no stored screen behind it: the library is kept after it, once.
      await act(async () => {
        jest.advanceTimersByTime(2100);
      });
      expect(mockStored.afterShown).toHaveBeenCalledTimes(1);
      act(() => tree.unmount());
    });

    describe("the first sync (#471)", () => {
      it("shows the first-sync screen with the load's progress, then the cheer, then live TV", async () => {
        held();
        mockStored.answer = null;
        mockFirstSync.hold = true;
        const tree = await mount(<App />);
        await settle();
        await startLoads();
        expect(texts(tree)).toContain("Getting your library ready");
        expect(mockFirstSync.props.cheering).toBeFalsy();
        const progress = {
          phase: "items",
          libraries: 1,
          items: 400,
          itemsTotal: 1000,
          series: 0,
          collections: 0,
        };
        await act(async () => {
          mockLoads[0].progress?.(progress);
        });
        expect(mockFirstSync.props.progress).toEqual(progress);
        await act(async () => {
          mockLoads[0].settle({ kind: "ok", value: FRESH_RUN });
        });
        // The lineup is built: the cheer, not yet live TV.
        expect(texts(tree)).toContain("cheer");
        expect(mockLive.props?.run).not.toBe(FRESH_RUN);
        await act(async () => {
          mockFirstSync.props.onCheered?.(1500);
        });
        expect(mockLive.props?.run).toBe(FRESH_RUN);
        act(() => tree.unmount());
      });

      it("with no channel on the air, goes to live TV with no cheer (Fire's FirstSyncViewModel)", async () => {
        held();
        mockStored.answer = null;
        mockFirstSync.hold = true;
        const tree = await mount(<App />);
        await settle();
        await startLoads();
        const empty = { ...FRESH_RUN, days: [] };
        await act(async () => {
          mockLoads[0].settle({ kind: "ok", value: empty });
        });
        expect(texts(tree)).not.toContain("cheer");
        expect(mockLive.props?.run).toBe(empty);
        act(() => tree.unmount());
      });

      it("a sign-out during the cheer is not undone when the cheer ends", async () => {
        held();
        mockStored.answer = null;
        mockFirstSync.hold = true;
        const tree = await mount(<App />);
        await settle();
        await startLoads();
        await act(async () => {
          mockLoads[0].settle({ kind: "ok", value: FRESH_RUN });
        });
        expect(texts(tree)).toContain("cheer");
        const ends = mockFirstSync.props.onCheered;
        await act(async () => {
          mockHolder.current.clear();
        });
        expect(texts(tree)).toContain("sign-in screen");
        await act(async () => {
          ends?.(1500);
        });
        expect(texts(tree)).toContain("sign-in screen");
        act(() => tree.unmount());
      });
    });

    it("a sign-out while the stored data is being read starts nothing", async () => {
      held();
      mockStored.answer = STORED_RUN;
      const tree = await mount(<App />);
      await act(async () => {
        mockHolder.current.clear();
      });
      await settle();
      await behind();
      expect(mockLoads).toHaveLength(0);
      expect(texts(tree)).toContain("sign-in screen");
      act(() => tree.unmount());
    });
  });
});
