// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { STAN_GROUND } from "../stan/stanStyle";
import React from "react";
import {
  BackHandler,
  Dimensions,
  Image,
  StyleSheet,
  Text,
  View,
} from "react-native";
import {
  act,
  create,
  type ReactTestInstance,
  type ReactTestRenderer,
} from "react-test-renderer";
import { earliestEnd, type LineupResult } from "../data";
import * as plan from "../data/plan";
import { formatClock, formatRange, slotOf } from "../guide/guideDetails";
import { DAY_START, FULL, MIN, dayOf, type Spec } from "./liveFixtures";
import { LastChannelStore, lastChannelKeeper } from "./lastChannel";
import {
  DIGIT_COMMIT_MS,
  DIGIT_REPEAT_WINDOW_MS,
  NO_SUCH_CHANNEL_MS,
} from "./digitEntry";
import { GUIDE_COLORS, withAlpha } from "../layout/guideTheme";
import { SET_COLORS } from "../layout/setTheme";
import {
  FIT_CASES,
  flatStyle,
  marginsAt,
  withChannelChange,
  withFit,
  withTheme,
} from "../layout/testing";
import { pictureRect } from "../layout/pictureRect";
import { safeInsets } from "../layout/screenFit";
import { TuneBanner } from "./TuneBanner";
import { InfoPanel } from "./InfoPanel";
import { LiveScreen, type LiveScreenProps } from "./LiveScreen";
import { CRASH_BACKOFF_MS, LiveRecovery } from "./liveRecovery";
import { StaticNoise } from "./StaticNoise";
import { StationCard } from "./StationCard";
import { KeplerVideoSurfaceView } from "@amazon-devices/react-native-w3cmedia";
import type { ChannelSource } from "@stationbreak/core/src/engine/lineup/lineup";
import { channelId } from "@stationbreak/core/src/model/channelId";
import {
  createLineupChannel,
  customSource,
  leftoversSource,
} from "@stationbreak/core/src/engine/lineup/lineup";
import { canonicalId } from "@stationbreak/core/src/model/types";
import { testItem } from "@stationbreak/core/src/testing/schedulerSupport";
import { Src, rules } from "@stationbreak/core/src/testing/snapshots";
import type { KidsLockState } from "@stationbreak/core/src/kids/kidsLockState";
import type { PinPadHost } from "../kids/useFamilyMode";
import type { PadAnswer } from "../kids/pinPad";
import { kidsLockStateOf } from "@stationbreak/core/src/kids/lock/pinKidsLock";
import { LiveTransport } from "./transport/liveTransport";
import { LiveReporting } from "./report/liveReporting";
import { Visiting } from "./report/visiting";
import { Rig } from "./report/reporterRig";
import type { ChooseOutcome, TrackChooser } from "./liveTrackChoice";
import type { ChooseVerdict } from "./playbackSource";
import {
  playing as playingTracks,
  playingPlain as playingPlainTracks,
} from "./trackPickerFixtures";
import {
  mediaSourceId,
  type PlayingTracks,
  type TrackPickerChoice,
} from "@stationbreak/core";
import {
  DESCRIBE_TIMEOUT_MS,
  ACTIONS_MS,
  BANNER_MS,
  LAST_CHANNEL_READ_MS,
  PREPARE_DAYS_DELAY_MS,
  WARM_LAYOUTS_DELAY_MS,
  MIN_SNOW_MS,
  SETTLE_MS,
  SLATE_HOLD_MS,
} from "./liveTimings";
import type {
  DescribeOptions,
  PlaybackSource,
  PlaybackTarget,
} from "./playbackSource";

// A mounted live screen with its platform edges stood in for (the Kepler hooks, the w3cmedia views, the player, the
// guide) and a fake playback source, so the screen's own wiring is what runs: the tune, the background gate, the
// unmount. All data is synthetic.

// Vega's app-state manager as the screen was given it: `fakeAppState` below sets its state and sends its "change" events.
const mockFreshManager = { on: false };
const mockAppStateManager = {
  state: "active" as string,
  // Every live subscription, in order: a subscription that is removed leaves it, so a test can see the OLD one is gone after a resubscribe.
  subs: [] as { event: string; callback: (state: string) => void }[],
  getComponentInstance: () => ({}),
  getCurrentState: () => mockAppStateManager.state,
  addAppStateListener: (event: string, callback: (state: string) => void) => {
    const sub = { event, callback };
    mockAppStateManager.subs.push(sub);
    return {
      remove: () => {
        const at = mockAppStateManager.subs.indexOf(sub);
        if (at >= 0) mockAppStateManager.subs.splice(at, 1);
      },
    };
  },
};
// The screen's remote-key handler, as the (mocked) `useTVEventHandler` was given it last.
let mockKeyHandler:
  ((event: { eventType: string; eventKeyAction: number }) => void) | null =
  null;
jest.mock("@amazon-devices/react-native-kepler", () => ({
  // `mockFreshManager`: a new manager object for every render, as a hook that did not keep its identity would give.
  useKeplerAppStateManager: () =>
    mockFreshManager.on ? { ...mockAppStateManager } : mockAppStateManager,
  useTVEventHandler: (
    handler: (event: { eventType: string; eventKeyAction: number }) => void,
  ) => {
    mockKeyHandler = handler;
  },
}));
// The debug trace prints in a test run; the screen's own behaviour is what these tests look at.
import { trace, traceFields } from "../debugTrace";
jest.mock("../debugTrace", () => ({
  trace: jest.fn(),
  traceFields: jest.fn(),
  errorClass: () => "error",
}));
// The props the video surface was last drawn with (the picture's place is asserted on its style).
let mockVideoProps: { style: unknown } | undefined;
let mockCaptionProps: { show?: boolean } | undefined;
jest.mock(
  "@amazon-devices/react-native-w3cmedia",
  () => ({
    KeplerMediaControlHandler: class {},
    KeplerVideoSurfaceView: (props: unknown) => {
      mockVideoProps = props as { style: unknown };
      return null;
    },
    KeplerCaptionsView: (props: unknown) => {
      mockCaptionProps = props as { show?: boolean };
      return null;
    },
  }),
  { virtual: true },
);
jest.mock("./player/w3cPlatform", () => ({
  w3cPlatform: {},
  setMediaControlTarget: jest.fn(),
  clearMediaControlTarget: jest.fn(),
}));
// The guide is stood in for, but its props are kept: a test opens it (Back) and takes its menu, as the viewer would.
let mockGuideProps: {
  currentChannel: number | null;
  onTune: (number: number) => void;
  onMenu: (item: "channels" | "settings" | "signOut") => void;
  onAbout?: (channelId: string) => void;
  onClose: () => void;
  disabled?: boolean;
  nowMs?: number;
  days?: readonly unknown[];
  nextDays?: readonly unknown[];
  lockedMenu?: readonly string[];
  dayEndMs?: number;
  onNeedNextDay?: () => void;
  firstVisitNote?: boolean;
  held?: unknown;
  library?: unknown;
  libraries?: unknown;
} | null = null;
// Whether the stood-in guide is mounted now (it renders nothing; its props are kept above).
let mockGuideMounted = false;
jest.mock("../guide/Guide", () => ({
  Guide: (props: typeof mockGuideProps) => {
    const { useEffect } = require("react") as typeof import("react");
    mockGuideProps = props;
    useEffect(() => {
      mockGuideMounted = true;
      return () => {
        mockGuideMounted = false;
      };
    }, []);
    return null;
  },
}));

// The sign-out question is stood in for, with its props kept: the viewer's answer is a call to them.
let mockQuestionProps: {
  onStay: () => void;
  onSignOut: () => "started" | "none" | "threw";
  serverName?: string | null;
  notTold?: boolean;
  onGoOn?: () => void;
  keys: { current: ((eventType: string) => void) | null };
} | null = null;
jest.mock("./SignOutQuestion", () => ({
  SignOutQuestion: (props: typeof mockQuestionProps) => {
    mockQuestionProps = props;
    jest.requireActual<typeof import("react")>("react").useEffect(
      () => () => {
        mockQuestionProps = null;
      },
      [],
    );
    return null;
  },
}));
// The Settings sheet is stood in for the same way: its props are kept, a key of the viewer is a call to them.
let mockSheetProps: {
  onClose: () => void;
  onRow: (row: "signOut" | "libraries" | "update") => void;
  libraries?: boolean;
  keys: { current: ((eventType: string) => void) | null };
  covered?: boolean;
} | null = null;
// What reached the sheet's key door.
const mockSheetKeys: string[] = [];
jest.mock("./SettingsSheet", () => ({
  SettingsSheet: (props: typeof mockSheetProps) => {
    mockSheetProps = props;
    if (props !== null) {
      props.keys.current = (type) => mockSheetKeys.push(type);
    }
    // Gone with its mount, so a test can tell a sheet that closed from one that is up.
    jest.requireActual<typeof import("react")>("react").useEffect(
      () => () => {
        if (mockSheetProps !== null) mockSheetProps.keys.current = null;
        mockSheetProps = null;
      },
      [],
    );
    return null;
  },
}));
/** The viewer picks Sign out on the guide's menu and answers the question with Sign out. */
function chooseSignOut(): void {
  act(() => {
    mockGuideProps?.onMenu("signOut");
  });
  act(() => {
    mockQuestionProps?.onSignOut();
  });
}

// The player controller is the screen's collaborator under test, not the unit: every one the screen makes is recorded.
const mockControllers: {
  start: jest.Mock;
  stop: jest.Mock;
  releaseNow: jest.Mock;
  pause: jest.Mock;
  resume: jest.Mock;
  dropPosition: jest.Mock;
  dropEngine: jest.Mock;
  positionMs: jest.Mock;
  seek: jest.Mock;
  // What the screen gave the controller; a test raises the player's failure through `deps.onError`.
  deps: {
    onError: (kind: string, httpStatus?: number) => void;
    onAudioFocus: (event: string) => void;
    onPlaying: () => void;
    onSeeked: () => void;
    onLandingMiss: () => void;
    onFirstPosition?: (positionMs: number) => void;
    aliveMs?: number;
  };
}[] = [];
jest.mock("./player/playerController", () => ({
  PlayerController: class {
    start = jest.fn();
    stop = jest.fn(() => Promise.resolve());
    releaseNow = jest.fn();
    dropEngine = jest.fn();
    pause = jest.fn();
    resume = jest.fn();
    positionMs = jest.fn(() => null);
    // False unless a test says otherwise: a seek is then a new describe.
    seek = jest.fn(() => false);
    dropPosition = jest.fn();
    attachSurface = jest.fn();
    detachSurface = jest.fn();
    attachCaptions = jest.fn();
    detachCaptions = jest.fn();
    deps: {
      onError: (kind: string, httpStatus?: number) => void;
      onAudioFocus: (event: string) => void;
      onPlaying: () => void;
      onSeeked: () => void;
      onLandingMiss: () => void;
      onFirstPosition?: (positionMs: number) => void;
      aliveMs?: number;
    };
    constructor(deps: {
      onError: (kind: string, httpStatus?: number) => void;
      onAudioFocus: (event: string) => void;
      onPlaying: () => void;
      onSeeked: () => void;
      onLandingMiss: () => void;
      onFirstPosition?: (positionMs: number) => void;
      aliveMs?: number;
    }) {
      this.deps = deps;
      mockControllers.push(this);
    }
  },
}));

// Channel 1: item a to minute 60, a slate to 90, item b after. Channel 2: item c all day. The clock sits at minute 10.
const DAYS = [dayOf(1, FULL), dayOf(2, [[0, 24 * 60, "c", 0]])];
const RUN = {
  days: DAYS,
  daysAt: () => DAYS,
  describe: () => null,
  lineup: { catalogVersion: 12, channels: [], movedNotices: [] },
} as unknown as LineupResult;

// The controller is mocked, so only that a stream was described (not "none") matters; the tag tells two apart.
const TARGET = { kind: "hlsMse", tag: "first" } as unknown as PlaybackTarget;
const NEXT_TARGET = {
  kind: "hlsMse",
  tag: "next",
} as unknown as PlaybackTarget;

/** A playback source whose answers wait until the test gives them. */
function fakePlayback() {
  const pending: {
    id: string;
    offsetMs: number | undefined;
    options: DescribeOptions | undefined;
    answer: (t: PlaybackTarget) => void;
    reject: () => void;
  }[] = [];
  const source = {
    describe: jest.fn(
      (id: string, offsetMs?: number, options?: DescribeOptions) =>
        new Promise<PlaybackTarget>((answer, reject) =>
          pending.push({
            id,
            offsetMs,
            options,
            answer,
            reject: () => reject(new Error("synthetic")),
          }),
        ),
    ),
    release: jest.fn(),
    dropNextUp: jest.fn(),
    rememberFailedCopy: jest.fn(),
    prepare: jest.fn(),
  };
  return { source: source as PlaybackSource & typeof source, pending };
}

/** The app's lifecycle: starts as `current`, and the test sends the changes (the manager's "change" event words). */
type AppStateStatus = "active" | "background" | "inactive" | "unknown";
function fakeAppState(current: AppStateStatus = "active") {
  mockAppStateManager.state = current;
  mockAppStateManager.subs = [];
  return {
    send: (state: AppStateStatus) =>
      act(() => {
        // The manager's own state moves with the event it sends.
        mockAppStateManager.state = state;
        for (const sub of [...mockAppStateManager.subs]) {
          if (sub.event === "change") sub.callback(state);
        }
      }),
  };
}

let mounted: ReactTestRenderer | null = null;
// The faked lifecycle of the test in hand: active at the start; a test that needs the app elsewhere calls fakeAppState.
let app: ReturnType<typeof fakeAppState>;

function mount(source: PlaybackSource, over: Partial<LiveScreenProps> = {}) {
  act(() => {
    mounted = create(
      <LiveScreen
        kidsLock={null}
        run={RUN}
        playback={source}
        onExit={jest.fn()}
        {...over}
      />,
    );
  });
}

/** The controller the mounted screen made (it makes one). */
function controller() {
  return mockControllers[mockControllers.length - 1];
}

beforeEach(() => {
  jest.useFakeTimers({ now: DAY_START + 10 * MIN });
  mockControllers.length = 0;
  mockKeyHandler = null;
  mockGuideProps = null;
  mockGuideMounted = false;
  mockQuestionProps = null;
  mockSheetProps = null;
  mockSheetKeys.length = 0;
  app = fakeAppState();
  mockFreshManager.on = false;
});

afterEach(() => {
  act(() => mounted?.unmount());
  mounted = null;
  jest.useRealTimers();
  jest.restoreAllMocks();
});

/** The banner's strip: the live region itself, or the strip that holds it. */
const strip = (tree: ReactTestRenderer) => {
  let node = tree.root.find(
    (n) =>
      (n.type as unknown) === "View" &&
      n.props.accessibilityLiveRegion === "polite",
  );
  while (flatStyle(node.props.style).position !== "absolute") {
    node = node.parent!;
  }
  return node;
};

describe("LiveScreen", () => {
  it("opens on the first channel: asks the source for its item, then starts the player on the answer", async () => {
    const { source, pending } = fakePlayback();
    mount(source);
    expect(mockControllers).toHaveLength(1);
    expect(pending.map((p) => p.id)).toEqual(["a"]);
    await act(async () => pending[0].answer(TARGET));
    expect(controller().start).toHaveBeenCalledTimes(1);
    expect(controller().start).toHaveBeenCalledWith(TARGET);
  });

  it("a programme the server's library no longer has shows Fire's card until its block ends, and nothing is described", () => {
    const { source, pending } = fakePlayback();
    mount(source, {
      run: {
        ...RUN,
        source: "server",
        describe: (id: string) =>
          id === "a" ? null : { title: "Synthetic", subtitle: null },
      } as unknown as LineupResult,
    });
    expect(JSON.stringify(mounted?.toJSON())).toContain(
      "BACK WITH THE NEXT PROGRAMME",
    );
    expect(pending).toHaveLength(0);
    // Past the slate that follows (minute 60 to 90): the next programme plays.
    act(() => {
      jest.advanceTimersByTime(80 * MIN);
    });
    expect(pending.map((p) => p.id)).toEqual(["b"]);
  });

  it("a channel that leaves the lineup plays its show out, then says NOW ON and tunes the neighbour, as Fire", async () => {
    const { source, pending } = fakePlayback();
    mount(source);
    await act(async () => pending[0].answer(TARGET));
    const rest = DAYS.slice(1);
    act(() => {
      mounted?.update(
        <LiveScreen
          kidsLock={null}
          run={{ ...RUN, days: rest, daysAt: () => rest }}
          playback={source}
          onExit={jest.fn()}
        />,
      );
    });
    // Still its show: nothing else is described.
    expect(pending.map((p) => p.id)).toEqual(["a"]);
    act(() => {
      jest.advanceTimersByTime(50 * MIN);
    });
    expect(JSON.stringify(mounted?.toJSON())).toContain("NOW ON 2");
    expect(pending).toHaveLength(1);
    act(() => {
      jest.advanceTimersByTime(10_000);
    });
    expect(pending.map((p) => p.id)).toEqual(["a", "c"]);
  });

  describe("a channel that left, at the edges", () => {
    const without = (days: typeof DAYS) => {
      act(() => {
        mounted?.update(
          <LiveScreen
            kidsLock={null}
            run={{ ...RUN, days, daysAt: () => days }}
            playback={leftSource}
            onExit={jest.fn()}
          />,
        );
      });
    };
    let leftSource: PlaybackSource;
    const watching = async () => {
      const { source, pending } = fakePlayback();
      leftSource = source;
      mount(source);
      await act(async () => pending[0].answer(TARGET));
      return pending;
    };
    const shown = () => JSON.stringify(mounted?.toJSON());

    it("after its block has ended, the neighbour is tuned at once", async () => {
      const pending = await watching();
      jest.setSystemTime(DAY_START + 61 * MIN);
      without(DAYS.slice(1));
      expect(pending.map((p) => p.id)).toEqual(["a", "c"]);
    });

    it("in the background nothing is tuned, and the return opens the neighbour", async () => {
      const pending = await watching();
      app.send("background");
      without(DAYS.slice(1));
      expect(pending).toHaveLength(1);
      app.send("active");
      expect(pending.map((p) => p.id)).toEqual(["a", "c"]);
    });

    it("that left while its show played out, the return from the background opens the neighbour", async () => {
      const pending = await watching();
      without(DAYS.slice(1));
      app.send("background");
      app.send("active");
      expect(pending.map((p) => p.id)).toEqual(["a", "c"]);
    });

    it("with no neighbour left says No channels when the show ends", async () => {
      await watching();
      without([]);
      expect(shown()).not.toContain("No channels on the air yet");
      act(() => {
        jest.advanceTimersByTime(50 * MIN);
      });
      expect(shown()).toContain("No channels on the air yet");
      expect(shown()).not.toContain("NOW ON");
    });

    it("a paused viewer stays behind past the block's end, and moves on when the show catches up", async () => {
      const pending = await watching();
      without(DAYS.slice(1));
      act(() =>
        mockKeyHandler?.({ eventType: "playpause", eventKeyAction: 0 }),
      );
      act(() =>
        mockKeyHandler?.({ eventType: "playpause", eventKeyAction: 1 }),
      );
      act(() => {
        jest.advanceTimersByTime(55 * MIN);
      });
      expect(shown()).not.toContain("NOW ON");
      expect(pending).toHaveLength(1);
      // Playing on from where it stopped, the show's end catches up: no schedule for the channel, so it moves on.
      act(() =>
        mockKeyHandler?.({ eventType: "playpause", eventKeyAction: 0 }),
      );
      act(() =>
        mockKeyHandler?.({ eventType: "playpause", eventKeyAction: 1 }),
      );
      act(() => {
        jest.advanceTimersByTime(52 * MIN);
      });
      expect(pending.map((p) => p.id)).toEqual(["a", "c"]);
    });
  });

  it("a throw while starting the answered stream recovers through LiveRecovery: the stand-by card, then a fresh screen after 5 s", async () => {
    const { source, pending } = fakePlayback();
    act(() => {
      mounted = create(
        <LiveRecovery>
          <LiveScreen
            kidsLock={null}
            run={RUN}
            playback={source}
            onExit={jest.fn()}
          />
        </LiveRecovery>,
      );
    });
    controller().start.mockImplementation(() => {
      throw new Error("boom");
    });
    await act(async () => pending[0].answer(TARGET));
    expect(JSON.stringify(mounted?.toJSON())).toContain("WARMING UP");
    act(() => {
      jest.advanceTimersByTime(CRASH_BACKOFF_MS);
    });
    expect(mockControllers).toHaveLength(2);
    expect(pending).toHaveLength(2);
  });

  it("the server still hears what plays after LiveRecovery's fresh screen", async () => {
    const ITEM = "aaaaaaaabbbbbbbbccccccccdddddddd";
    const days = [dayOf(1, [[0, 24 * 60, ITEM, 0]])];
    const rig = new Rig();
    const { source, pending } = fakePlayback();
    const reported = {
      ...TARGET,
      report: {
        sourceId: mediaSourceId("src"),
        playSessionId: null,
        playMethod: "Transcode",
        runtime: null,
      },
    } as unknown as PlaybackTarget;
    act(() => {
      mounted = create(
        <LiveRecovery>
          <LiveScreen
            kidsLock={null}
            run={{ ...RUN, days, daysAt: () => days } as LineupResult}
            playback={source}
            reporter={rig.reporter}
            onExit={jest.fn()}
          />
        </LiveRecovery>,
      );
    });
    controller().start.mockImplementation(() => {
      throw new Error("boom");
    });
    await act(async () => pending[0].answer(reported));
    await act(async () => jest.advanceTimersByTimeAsync(CRASH_BACKOFF_MS));
    await act(async () => pending[1].answer(reported));
    act(() => controller().deps.onPlaying());
    await act(async () => jest.advanceTimersByTimeAsync(31_000));
    expect(rig.kinds()).toEqual(["userdata", "start"]);
  });

  describe("a describe that never settles (DESCRIBE_TIMEOUT_MS)", () => {
    it("ends as a failed describe does: the card shows after the deadline, the player is stopped and the source released", async () => {
      const { source } = fakePlayback();
      mount(source);
      act(() => {
        jest.advanceTimersByTime(DESCRIBE_TIMEOUT_MS - 1);
      });
      expect(JSON.stringify(mounted?.toJSON())).toContain("TUNING CHANNEL");
      expect(source.release).not.toHaveBeenCalled();
      act(() => {
        jest.advanceTimersByTime(2);
      });
      expect(JSON.stringify(mounted?.toJSON())).toContain(
        "TECHNICAL DIFFICULTIES",
      );
      expect(controller().stop).toHaveBeenCalledTimes(1);
      expect(source.release).toHaveBeenCalledTimes(1);
    });

    it("with the guide open, a dead tune's card stands in the picture's corner, headline and status only (#804, Fire `PictureLayers`)", async () => {
      let pressBack: () => boolean = () => false;
      const back = jest
        .spyOn(BackHandler, "addEventListener")
        .mockImplementation(((
          _: string,
          handler: Parameters<typeof BackHandler.addEventListener>[1],
        ) => {
          pressBack = handler as () => boolean;
          return { remove: jest.fn() };
        }) as typeof BackHandler.addEventListener);
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(TARGET));
      // Back opens the guide.
      act(() => void pressBack());
      expect(mockGuideProps).not.toBeNull();
      act(() => controller().deps.onError("timeout"));
      back.mockRestore();
      const card = mounted!.root.find(
        (n) =>
          (n.type as unknown) === "View" && n.props.testID === "station-card",
      );
      const style = flatStyle(card.props.style);
      expect(style.width).toBeGreaterThan(0);
      expect(style.height).toBe(((style.width as number) * 9) / 16);
      expect(style.left).toBeGreaterThan(0);
      expect(style.top).toBeGreaterThanOrEqual(0);
      expect(style.right).toBeUndefined();
      const inCard = JSON.stringify(
        card
          .findAll((n) => typeof n.props.children === "string")
          .map((n) => n.props.children),
      );
      expect(inCard).toContain("TECHNICAL DIFFICULTIES");
      // No sign-off (nor, behind the same gate, the clock and the grey detail).
      expect(inCard).not.toContain("StationBreak");
    });

    it("an answer that comes after the deadline is dropped", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      act(() => {
        jest.advanceTimersByTime(DESCRIBE_TIMEOUT_MS + 1);
      });
      await act(async () => pending[0].answer(TARGET));
      expect(controller().start).not.toHaveBeenCalled();
      expect(JSON.stringify(mounted?.toJSON())).toContain(
        "TECHNICAL DIFFICULTIES",
      );
    });

    it("an answer in time clears the deadline: nothing fails later", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(TARGET));
      act(() => {
        jest.advanceTimersByTime(2 * DESCRIBE_TIMEOUT_MS);
      });
      expect(controller().stop).not.toHaveBeenCalled();
      expect(source.release).not.toHaveBeenCalled();
      expect(JSON.stringify(mounted?.toJSON())).not.toContain(
        "TECHNICAL DIFFICULTIES",
      );
    });

    it("a rejected describe clears the deadline: no second failure, no second release, later", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].reject());
      expect(source.release).toHaveBeenCalledTimes(1);
      act(() => {
        jest.advanceTimersByTime(2 * DESCRIBE_TIMEOUT_MS);
      });
      expect(source.release).toHaveBeenCalledTimes(1);
    });

    it("a stale tune's deadline does nothing once another tune has been asked", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 0 }));
      act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 1 }));
      act(() => {
        jest.advanceTimersByTime(SETTLE_MS + 1);
      });
      expect(pending).toHaveLength(2);
      // The second answers in time; the first never does, and its deadline passes.
      await act(async () => pending[1].answer(NEXT_TARGET));
      act(() => {
        jest.advanceTimersByTime(2 * DESCRIBE_TIMEOUT_MS);
      });
      expect(source.release).not.toHaveBeenCalled();
      expect(controller().start).toHaveBeenCalledTimes(1);
    });
  });

  it("a new lineup that locks every channel on the air stops the picture (#748)", async () => {
    const custom = (id: string, number: number, on: boolean) => ({
      ...dayOf(
        number,
        [[0, 24 * 60, `i${number}`, 0]],
        on ? null : "EmptyToday",
      ),
      channel: createLineupChannel({
        id: channelId(`custom:${id}`),
        defaultNumber: null,
        numberOverride: number,
        nameOverride: null,
        state: on ? "on" : "shelf",
        source: customSource(rules([Src.genre("drama")], {})),
        onSinceMs: 5n,
      }),
    });
    const runOf = (days: ReturnType<typeof dayOf>[]) =>
      ({
        days,
        daysAt: () => days,
        describe: () => null,
        lineup: {
          catalogVersion: 12,
          channels: days.map((d) => d.channel),
          movedNotices: [],
        },
      }) as unknown as LineupResult;
    // "f" plays while it is the only custom channel; five that sort before it then lock it.
    const before = [custom("f", 6, true)];
    const after = [
      ...["a", "b", "c", "d", "e"].map((id, i) => custom(id, i + 1, false)),
      ...before,
    ];
    const { source, pending } = fakePlayback();
    const props = {
      playback: source,
      onExit: jest.fn(),
      kidsLock: { enabled: false, cap: "teen" as const, pinSet: true },
    };
    mount(source, { ...props, run: runOf(before) });
    await act(async () => pending[0].answer(TARGET));
    await act(async () =>
      mounted?.update(<LiveScreen {...props} run={runOf(after)} />),
    );
    expect(source.release).toHaveBeenCalled();
    expect(JSON.stringify(mounted?.toJSON())).not.toContain("Family Mode");
  });

  it("a custom channel locked without Pro is not opened or flipped to (Fire ProLock, #748)", async () => {
    // Six custom channels: the five with the lowest IDs stay, so "f", on channel 2, is locked.
    const days = ["a", "f", "b", "c", "d", "e"].map((id, i) => ({
      ...dayOf(i + 1, [[0, 24 * 60, `i${i + 1}`, 0]]),
      channel: createLineupChannel({
        id: channelId(`custom:${id}`),
        defaultNumber: null,
        numberOverride: i + 1,
        nameOverride: null,
        state: "on",
        source: customSource(rules([Src.genre("drama")], {})),
        onSinceMs: 5n,
      }),
    }));
    const run = {
      days,
      daysAt: () => days,
      describe: () => null,
      lineup: {
        catalogVersion: 12,
        channels: days.map((d) => d.channel),
        movedNotices: [],
      },
    } as unknown as LineupResult;
    let pressBackKey: () => void = () => undefined;
    const back = jest
      .spyOn(BackHandler, "addEventListener")
      .mockImplementation(((
        _: unknown,
        handler: Parameters<typeof BackHandler.addEventListener>[1],
      ) => {
        pressBackKey = () => act(() => void handler());
        return { remove: () => undefined };
      }) as typeof BackHandler.addEventListener);
    const { source, pending } = fakePlayback();
    // The app passes a lock state even while Family Mode is off.
    mount(source, {
      run,
      startChannel: 2,
      kidsLock: { enabled: false, cap: "teen", pinSet: true },
    });
    await act(async () => pending[0].answer(TARGET));
    // Asked to open on the locked channel, it opens on the first; a flip up passes over channel 2.
    expect(pending[0].id).toBe("i1");
    act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 0 }));
    act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 1 }));
    act(() => {
      jest.advanceTimersByTime(SETTLE_MS + 1);
    });
    expect(pending[1].id).toBe("i3");
    // Nor does the guide list it.
    pressBackKey();
    expect(
      (mockGuideProps?.days ?? []).map(
        (d) => (d as { channel: { id: { value: string } } }).channel.id.value,
      ),
    ).toEqual(["a", "b", "c", "d", "e"].map((id) => `custom:${id}`));
    back.mockRestore();
  });

  it("with only a Pro-locked channel on, it says there are none, not that Family Mode refuses (#748)", () => {
    const days = ["a", "b", "c", "d", "e", "f"].map((id, i) => ({
      // The five kept ones are shelved, so their days are hidden.
      ...dayOf(
        i + 1,
        [[0, 24 * 60, `i${i + 1}`, 0]],
        id === "f" ? null : "EmptyToday",
      ),
      channel: createLineupChannel({
        id: channelId(`custom:${id}`),
        defaultNumber: null,
        numberOverride: i + 1,
        nameOverride: null,
        state: id === "f" ? "on" : "shelf",
        source: customSource(rules([Src.genre("drama")], {})),
        onSinceMs: 5n,
      }),
    }));
    const run = {
      days,
      daysAt: () => days,
      describe: () => null,
      lineup: {
        catalogVersion: 12,
        channels: days.map((d) => d.channel),
        movedNotices: [],
      },
    } as unknown as LineupResult;
    const { source, pending } = fakePlayback();
    mount(source, {
      run,
      kidsLock: { enabled: false, cap: "teen", pinSet: true },
    });
    expect(pending).toHaveLength(0);
    expect(JSON.stringify(mounted?.toJSON())).not.toContain("Family Mode");
  });

  it("a flip that settles after a new lineup unlocks a channel tunes it (#748)", async () => {
    const custom = (id: string, number: number, on: boolean) => ({
      ...dayOf(
        number,
        [[0, 24 * 60, `i${number}`, 0]],
        on ? null : "EmptyToday",
      ),
      channel: createLineupChannel({
        id: channelId(`custom:${id}`),
        defaultNumber: null,
        numberOverride: number,
        nameOverride: null,
        state: on ? "on" : "shelf",
        source: customSource(rules([Src.genre("drama")], {})),
        onSinceMs: 5n,
      }),
    });
    const runOf = (days: ReturnType<typeof dayOf>[]) =>
      ({
        days,
        daysAt: () => days,
        describe: () => null,
        lineup: {
          catalogVersion: 12,
          channels: days.map((d) => d.channel),
          movedNotices: [],
        },
      }) as unknown as LineupResult;
    const shelved = ["b", "c", "d", "e"].map((id, i) =>
      custom(id, i + 3, false),
    );
    const two = [custom("a", 1, true), custom("f", 2, true)];
    const { source, pending } = fakePlayback();
    const props = {
      playback: source,
      onExit: jest.fn(),
      kidsLock: { enabled: false, cap: "teen" as const, pinSet: true },
    };
    // With four shelved channels "f" is the sixth, and locked; with three it is not.
    mount(source, { ...props, run: runOf([...two, ...shelved]) });
    await act(async () => pending[0].answer(TARGET));
    await act(async () =>
      mounted?.update(
        <LiveScreen {...props} run={runOf([...two, ...shelved.slice(1)])} />,
      ),
    );
    act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 0 }));
    act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 1 }));
    act(() => {
      jest.advanceTimersByTime(SETTLE_MS + 1);
    });
    expect(pending[pending.length - 1].id).toBe("i2");
    expect(JSON.stringify(mounted?.toJSON())).not.toContain("Family Mode");
  });

  it("a new lineup that gives the Pro-locked channel's number to another opens that one, not the Family Mode card (#748)", async () => {
    const custom = (id: string, number: number, on: boolean, item: string) => ({
      ...dayOf(number, [[0, 24 * 60, item, 0]], on ? null : "EmptyToday"),
      channel: createLineupChannel({
        id: channelId(`custom:${id}`),
        defaultNumber: null,
        numberOverride: number,
        nameOverride: null,
        state: on ? "on" : "shelf",
        source: customSource(rules([Src.genre("drama")], {})),
        onSinceMs: 5n,
      }),
    });
    const runOf = (days: ReturnType<typeof dayOf>[]) =>
      ({
        days,
        daysAt: () => days,
        describe: () => null,
        lineup: {
          catalogVersion: 12,
          channels: days.map((d) => d.channel),
          movedNotices: [],
        },
      }) as unknown as LineupResult;
    const { source, pending } = fakePlayback();
    const props = {
      playback: source,
      onExit: jest.fn(),
      // Family Mode on, with every channel here inside its cap; the last channel is read back before each open.
      kidsLock: { enabled: true, cap: "teen" as const, pinSet: true },
      lastChannel: {
        read: () => Promise.resolve(null),
        write: () => Promise.resolve(true),
      },
    };
    await act(async () =>
      mount(source, { ...props, run: runOf([custom("f", 6, true, "old")]) }),
    );
    await act(async () => pending[0].answer(TARGET));
    const after = [
      custom("a", 6, true, "new"),
      ...["b", "c", "d", "e"].map((id, i) => custom(id, i + 1, false, id)),
      custom("f", 7, true, "old"),
    ];
    await act(async () =>
      mounted?.update(<LiveScreen {...props} run={runOf(after)} />),
    );
    expect(pending[pending.length - 1].id).toBe("new");
    expect(JSON.stringify(mounted?.toJSON())).not.toContain("Family Mode");
  });

  describe("Pro lock after a lineup change (#753)", () => {
    const custom = (
      id: string,
      number: number,
      on: boolean,
      specs: Parameters<typeof dayOf>[1] = [[0, 24 * 60, `i${number}`, 0]],
    ) => ({
      ...dayOf(number, specs, on ? null : "EmptyToday"),
      channel: createLineupChannel({
        id: channelId(`custom:${id}`),
        defaultNumber: null,
        numberOverride: number,
        nameOverride: null,
        state: on ? "on" : "shelf",
        source: customSource(rules([Src.genre("drama")], {})),
        onSinceMs: 5n,
      }),
    });
    const runOf = (days: ReturnType<typeof dayOf>[]) =>
      ({
        days,
        daysAt: () => days,
        describe: () => null,
        lineup: {
          catalogVersion: 12,
          channels: days.map((d) => d.channel),
          movedNotices: [],
        },
      }) as unknown as LineupResult;
    const shelved = () =>
      ["a", "b", "c", "d", "e"].map((id, i) => custom(id, i + 1, false));
    const off = { enabled: false, cap: "teen" as const, pinSet: true };

    it("with no lock state at all, a locked number is not tuned by typing it, and the next day omits it", async () => {
      const days = ["a", "f", "b", "c", "d", "e"].map((id, i) =>
        custom(id, i + 1, true),
      );
      let pressBack: () => boolean = () => false;
      const back = jest
        .spyOn(BackHandler, "addEventListener")
        .mockImplementation(((
          _: unknown,
          handler: Parameters<typeof BackHandler.addEventListener>[1],
        ) => {
          pressBack = handler as () => boolean;
          return { remove: () => undefined };
        }) as typeof BackHandler.addEventListener);
      const { source, pending } = fakePlayback();
      mount(source, { run: runOf(days), kidsLock: null });
      await act(async () => pending[0].answer(TARGET));
      act(() => mockKeyHandler?.({ eventType: "2", eventKeyAction: 0 }));
      act(() => mockKeyHandler?.({ eventType: "2", eventKeyAction: 1 }));
      await act(async () => {
        jest.advanceTimersByTime(5000);
      });
      expect(pending.map((p) => p.id)).toEqual(["i1"]);
      expect(JSON.stringify(mounted?.toJSON())).not.toContain("Family Mode");
      act(() => void pressBack());
      act(() => {
        mockGuideProps?.onNeedNextDay?.();
      });
      await act(async () => {
        jest.advanceTimersByTime(1);
      });
      const ids = (mockGuideProps?.nextDays ?? []).map(
        (d) => (d as { channel: { id: { value: string } } }).channel.id.value,
      );
      expect(ids).toHaveLength(5);
      expect(ids).not.toContain("custom:f");
      back.mockRestore();
    });

    it("a locked channel that was off air gives its number up to the one now holding it", async () => {
      const offAir = custom("f", 6, true, [[0, 24 * 60, null]]);
      const { source, pending } = fakePlayback();
      const props = { playback: source, onExit: jest.fn(), kidsLock: off };
      mount(source, { ...props, run: runOf([offAir]) });
      expect(pending).toHaveLength(0);
      const after = [
        custom("a", 6, true, [[0, 24 * 60, "new", 0]]),
        ...shelved().slice(1),
        custom("f", 7, true, [[0, 24 * 60, null]]),
      ];
      await act(async () =>
        mounted?.update(<LiveScreen {...props} run={runOf(after)} />),
      );
      expect(pending.map((p) => p.id)).toEqual(["new"]);
    });

    it("a block that ends after a new lineup asks the new days", async () => {
      const first = custom("f", 6, true, [
        [0, 60, "one", 0],
        [60, 24 * 60, "old", 0],
      ]);
      const second = custom("f", 6, true, [
        [0, 60, "one", 0],
        [60, 24 * 60, "next", 0],
      ]);
      const { source, pending } = fakePlayback();
      const props = { playback: source, onExit: jest.fn(), kidsLock: off };
      mount(source, { ...props, run: runOf([first]) });
      await act(async () => pending[0].answer(TARGET));
      await act(async () =>
        mounted?.update(<LiveScreen {...props} run={runOf([second])} />),
      );
      await act(async () => {
        jest.advanceTimersByTime(60 * MIN);
      });
      expect(pending[pending.length - 1].id).toBe("next");
    });
  });

  describe("Kids Mode: the channel actually picked is asked, with its own floor (#403)", () => {
    // Synthetic channels. 40 is an Adult channel stored in the Family band (floor 100), 41 a PG one (floor 34), 50 a PG-13 one stored under
    // its own floor of 67 (inside a Teen cap), 70 a PG-13 one in the Teen band.
    const dayFor = (
      number: number,
      source: ChannelSource,
      id = `k${number}`,
    ): ReturnType<typeof dayOf> => ({
      ...dayOf(number, [[0, 24 * 60, `i${number}`, 0]]),
      channel: createLineupChannel({
        id: channelId(`custom:${id}`),
        defaultNumber: null,
        numberOverride: number,
        nameOverride: null,
        state: "on",
        source,
        onSinceMs: 5n,
      }),
    });
    const own = (number: number, ceiling: string | null) =>
      dayFor(
        number,
        customSource(rules([Src.genre("drama")], { maxRating: ceiling })),
      );
    const runOf = (kdays: ReturnType<typeof dayOf>[], catalogVersion = 12) =>
      ({
        days: kdays,
        daysAt: () => kdays,
        describe: () => null,
        lineup: { catalogVersion, channels: [], movedNotices: [] },
      }) as unknown as LineupResult;
    const KDAYS = [
      own(40, null),
      own(41, "PG"),
      own(50, "PG-13"),
      own(70, "PG-13"),
    ];
    const KRUN = runOf(KDAYS);
    const teen: KidsLockState = { enabled: true, cap: "teen", pinSet: true };
    const press = (name: string) => {
      act(() => mockKeyHandler?.({ eventType: name, eventKeyAction: 0 }));
      act(() => mockKeyHandler?.({ eventType: name, eventKeyAction: 1 }));
    };
    const shown = () => JSON.stringify(mounted?.toJSON());
    const open = async (
      kidsLock: KidsLockState | null,
      run: LineupResult = KRUN,
      startChannel = 41,
    ) => {
      const { source, pending } = fakePlayback();
      mount(source, { run, startChannel, kidsLock });
      if (pending.length > 0) await act(async () => pending[0].answer(TARGET));
      return { source, pending };
    };
    const rerender = (
      kidsLock: KidsLockState | null,
      run = KRUN,
      extra: Partial<LiveScreenProps> = {},
    ) =>
      act(() => {
        mounted?.update(
          <LiveScreen
            run={run}
            playback={mockPlayback!}
            onExit={jest.fn()}
            kidsLock={kidsLock}
            {...extra}
          />,
        );
      });
    // The picture plays: the look-ahead runs then.
    const controllerPlays = () => controller().deps.onPlaying();
    let mockPlayback: PlaybackSource | null = null;
    const openWatched = async (
      kidsLock: KidsLockState | null,
      run: LineupResult = KRUN,
      startChannel = 41,
    ) => {
      const r = await open(kidsLock, run, startChannel);
      mockPlayback = r.source;
      return r;
    };

    it("with the saved channel hidden by the lock, opens the first allowed channel, not its neighbour (Fire #789)", async () => {
      const { source, pending } = fakePlayback();
      const lastChannel = {
        read: () =>
          Promise.resolve({ id: KDAYS[2].channel.id.value, number: 50 }),
        write: () => Promise.resolve(true),
      } as never;
      mount(source, { run: KRUN, kidsLock: teen, lastChannel });
      await act(async () => {
        await Promise.resolve();
      });
      expect(pending.map((p) => p.id)).toEqual(["i41"]);
    });

    it("an Adult channel stored at 40 under a Teen cap is not tuned or described", async () => {
      const { pending } = await open(teen);
      press("4");
      press("0");
      expect(pending.map((p) => p.id)).toEqual(["i41"]);
      expect(shown()).not.toContain("Channel 40");
    });

    it("a Teen channel stored at 50, inside the cap but under its own floor, is not tuned", async () => {
      const { pending } = await open(teen);
      press("5");
      press("0");
      expect(pending.map((p) => p.id)).toEqual(["i41"]);
    });

    it("with no lock the same numbers tune (the control); a Teen channel at 70 tunes under a Teen cap", async () => {
      const free = await open(null);
      press("4");
      press("0");
      expect(free.pending.map((p) => p.id)).toEqual(["i41", "i40"]);
      act(() => mounted?.unmount());
      mockControllers.length = 0;
      const locked = await open(teen);
      press("7");
      press("0");
      expect(locked.pending.map((p) => p.id)).toEqual(["i41", "i70"]);
    });

    it("a starter's floor comes through the app's catalog path: a Teen leftovers channel stored at 40 is refused, at 70 it plays", async () => {
      const teenOdds = (number: number) =>
        dayFor(
          number,
          leftoversSource({
            recipeKey: "teen-odds-and-ends",
            maxRating: "PG-13",
          }),
          "teen-odds",
        );
      const kidsOdds = dayFor(
        5,
        leftoversSource({ recipeKey: "kids-odds-and-ends", maxRating: "PG" }),
        "kids-odds",
      );
      const low = await open(teen, runOf([kidsOdds, teenOdds(40)]), 5);
      press("4");
      press("0");
      expect(low.pending.map((p) => p.id)).toEqual(["i5"]);
      act(() => mounted?.unmount());
      mockControllers.length = 0;
      const high = await open(teen, runOf([kidsOdds, teenOdds(70)]), 5);
      press("7");
      press("0");
      expect(high.pending.map((p) => p.id)).toEqual(["i5", "i70"]);
    });

    it("a flip skips the channels the lock refuses", async () => {
      const { pending } = await open(teen);
      // Down from 41 would be 40 (refused), then wraps to the top: 70.
      press("down");
      act(() => {
        jest.advanceTimersByTime(1000);
      });
      expect(pending.map((p) => p.id)).toEqual(["i41", "i70"]);
      expect(shown()).not.toContain("Channel 40");
    });

    it("the look-ahead describes only a neighbour the lock lets through", async () => {
      const free = await openWatched(null);
      act(() => controllerPlays());
      const freeAsked = free.source.prepare.mock.calls.map((c) => c[0]);
      expect(freeAsked).toEqual(expect.arrayContaining(["i40", "i50"]));
      act(() => mounted?.unmount());
      mockControllers.length = 0;
      const locked = await openWatched(teen);
      act(() => controllerPlays());
      const asked = locked.source.prepare.mock.calls.map((c) => c[0]);
      expect(asked).toContain("i70");
      expect(asked).not.toContain("i40");
      expect(asked).not.toContain("i50");
    });

    it("the banner key shows the channel on; the guide's pick of a refused channel shows and tunes nothing", async () => {
      const { pending } = await open(teen);
      press("info");
      expect(shown()).toContain("Channel 41");
      mockGuideProps?.onTune?.(40);
      expect(shown()).not.toContain("Channel 40");
      expect(pending.map((p) => p.id)).toEqual(["i41"]);
    });

    it("a lock that turns on while a channel plays refuses it: the player stops, the source is released, a card says so, no banner", async () => {
      const { source } = await openWatched(null, KRUN, 40);
      const stops = controller().stop.mock.calls.length;
      const releases = source.release.mock.calls.length;
      rerender(teen);
      expect(controller().stop.mock.calls.length).toBeGreaterThan(stops);
      expect(source.release.mock.calls.length).toBeGreaterThan(releases);
      expect(shown()).toContain("Not available in Family Mode.");
      expect(shown()).not.toContain("Channel 40");
      // In Fire's dp, scaled to the screen: 16 sp words and 20 dp sides are 32 and 40 of 1920 wide.
      const { width } = Dimensions.get("window");
      const px = (design: number) => Math.round((design * width) / 1920);
      const [words] = mounted!.root.findAll(
        (n) =>
          (n.type as unknown) === "Text" &&
          n.props.children === "Not available in Family Mode.",
      );
      expect(StyleSheet.flatten(words.props.style).fontSize).toBe(px(32));
      const [panel] = mounted!.root.findAll(
        (n) => (n.type as unknown) === "View" && n.props.role === "alert",
      );
      const card = StyleSheet.flatten(panel.props.style);
      expect(card.paddingHorizontal).toBe(px(40));
      expect(card.maxWidth).toBe(px(900));
      // Fire's live chrome, always Dark (`chromeSurface`).
      expect(card.backgroundColor).toBe(withAlpha(SET_COLORS.dark.panel, 0.92));
      expect(panel.findAllByProps({ testID: "chrome-rim" })).not.toHaveLength(
        0,
      );
    });

    it("a lock that moves its cap under the channel on refuses it, and one that lets it back tunes it again", async () => {
      const kids: KidsLockState = { enabled: true, cap: "kids", pinSet: true };
      const { source, pending } = await openWatched(teen, KRUN, 41);
      rerender(kids);
      expect(shown()).toContain("Not available in Family Mode.");
      const asked = source.describe.mock.calls.length;
      rerender(teen);
      expect(source.describe.mock.calls.length).toBe(asked + 1);
      expect(pending[pending.length - 1].id).toBe("i41");
      expect(shown()).not.toContain("Not available in Family Mode.");
    });

    it("offAir turning on while a channel plays stops it, the lock being on or off", async () => {
      const { source } = await openWatched(null, KRUN, 41);
      const releases = source.release.mock.calls.length;
      rerender({ enabled: false, cap: "teen", pinSet: true, offAir: true });
      expect(source.release.mock.calls.length).toBeGreaterThan(releases);
      expect(shown()).toContain("Not available in Family Mode.");
    });

    it("offAir at the start describes nothing and says so, and the lock opening again opens a channel", async () => {
      const { source } = await openWatched({ ...teen, offAir: true });
      expect(source.describe).not.toHaveBeenCalled();
      expect(shown()).toContain("Not available in Family Mode.");
      rerender(teen);
      expect(source.describe).toHaveBeenCalledTimes(1);
    });

    // The guards below are the second layer: the days the screen reads and the lock effect get there first, so each is driven with the lock
    // changed IN PLACE (the same object, so nothing re-renders or re-runs the effect and the filtered days are stale) and shown by a trace
    // line of its own, or by what it alone prevents.
    const mutable = (cap: KidsLockState["cap"] = "teen") => {
      const lock = { enabled: true, cap, pinSet: true } as {
        -readonly [K in keyof KidsLockState]: KidsLockState[K];
      };
      return {
        lock: lock as KidsLockState,
        refuse: (to: KidsLockState["cap"] = "kids") => {
          lock.cap = to;
        },
      };
    };
    const traced = () => (trace as jest.Mock).mock.calls;

    it("playAir's own check refuses a tune the stale days let through (traced, nothing described)", async () => {
      const m = mutable();
      const { pending } = await open(m.lock);
      m.refuse();
      traced().length = 0;
      press("7");
      press("0");
      expect(traced()).toContainEqual(["tune:skipped", "kidslock"]);
      expect(pending.map((p) => p.id)).toEqual(["i41"]);
      expect(shown()).toContain("Not available in Family Mode.");
    });

    it("startAt's check refuses a seek, a restart and the like for a channel the lock now refuses", async () => {
      const m = mutable();
      const { source } = await open(m.lock);
      m.refuse();
      traced().length = 0;
      const asked = source.describe.mock.calls.length;
      press("rewind");
      act(() => {
        jest.advanceTimersByTime(5000);
      });
      expect(traced()).toContainEqual(["start:skipped", "kidslock"]);
      expect(source.describe.mock.calls.length).toBe(asked);
      expect(shown()).toContain("Not available in Family Mode.");
    });

    it("a describe that answers after the lock refuses its channel starts nothing", async () => {
      const m = mutable();
      const { source, pending } = fakePlayback();
      mount(source, { run: KRUN, startChannel: 41, kidsLock: m.lock });
      expect(pending).toHaveLength(1);
      m.refuse();
      traced().length = 0;
      await act(async () => pending[0].answer(TARGET));
      expect(traced()).toContainEqual(["start:skipped", "kidslock-late"]);
      expect(controller().start).not.toHaveBeenCalled();
      expect(source.release).toHaveBeenCalled();
      expect(shown()).toContain("Not available in Family Mode.");
    });

    it("a picture that comes up for a refused channel is stopped", async () => {
      const m = mutable();
      await open(m.lock);
      m.refuse();
      traced().length = 0;
      act(() => controllerPlays());
      expect(traced()).toContainEqual(["play:stopped", "kidslock"]);
      expect(shown()).toContain("Not available in Family Mode.");
    });

    it("the look-ahead asks again about each neighbour: one the lock now refuses is not described", async () => {
      const m = mutable();
      const { source } = await open(m.lock);
      source.prepare.mockClear();
      // The Family cap reaches 66: 41 plays on, the stale days' neighbour 70 is refused.
      m.refuse("family");
      act(() => controllerPlays());
      expect(source.prepare).not.toHaveBeenCalled();
    });

    it("the look-ahead asks about nothing for a tuned channel the lock now refuses, though a neighbour is allowed", async () => {
      const m = mutable();
      const { source } = await open(m.lock, KRUN, 70);
      source.prepare.mockClear();
      // Tuned 70 is refused by the Family cap; its neighbour 41 is not.
      m.refuse("family");
      act(() => controllerPlays());
      expect(source.prepare).not.toHaveBeenCalled();
    });

    it("the banner's own check shows nothing for a channel the lock refuses", async () => {
      const m = mutable();
      await open(m.lock);
      press("info");
      expect(shown()).toContain("Channel 41");
      act(() => {
        jest.advanceTimersByTime(BANNER_MS + 1);
      });
      expect(shown()).not.toContain("Channel 41");
      m.refuse();
      press("info");
      expect(shown()).not.toContain("Channel 41");
    });

    it("a block that ends into a refused channel does not leave the old player running", async () => {
      const m = mutable();
      // The next day is built fresh (a new array), so the days the block's end reads are filtered by the lock as it is now.
      const run = {
        ...KRUN,
        lineup: { catalogVersion: 12, channels: [], movedNotices: [] },
        daysAt: () => [...KDAYS],
      } as unknown as LineupResult;
      const { source } = await open(m.lock, run);
      m.refuse();
      traced().length = 0;
      const releases = source.release.mock.calls.length;
      act(() => {
        jest.advanceTimersByTime(24 * 60 * 60 * 1000);
      });
      expect(source.release.mock.calls.length).toBeGreaterThan(releases);
      expect(shown()).toContain("Not available in Family Mode.");
      // It was the block's own guard that held, not playAir's (which traces `tune:skipped kidslock` when it is the one).
      expect(traced()).not.toContainEqual(["tune:skipped", "kidslock"]);
    });

    it("a run that changes from catalog 7 to catalog 8 reads the new catalog's floors: an Adult custom channel at 40 is refused under a Teen cap", async () => {
      const adult = [own(40, null)];
      const { source } = await openWatched(teen, runOf(adult, 7), 40);
      // Catalog 7 holds a custom channel numbered 34 to 99 to PG: a Family channel, floor 34, so it plays.
      expect(source.describe).toHaveBeenCalledTimes(1);
      expect(shown()).not.toContain("Not available in Family Mode.");
      rerender(teen, runOf(adult, 8));
      expect(shown()).toContain("Not available in Family Mode.");
    });

    // A library change swaps a new lineup in under the screen (Fire: the guide reloads in place, the sitting plays on).
    it("a new lineup that still has the playing channel keeps playing; one without it moves on when the show ends", async () => {
      const { source } = await openWatched(null, KRUN, 41);
      const asked = source.describe.mock.calls.length;
      rerender(null, runOf([own(41, "PG"), own(50, "PG-13")]));
      expect(source.describe.mock.calls.length).toBe(asked);
      rerender(null, runOf([own(50, "PG-13"), own(70, "PG-13")]));
      // Its show plays out first (Fire `departure`), then the card names the neighbour.
      expect(source.describe.mock.calls.length).toBe(asked);
      act(() => {
        jest.advanceTimersByTime(24 * 60 * MIN - 10 * MIN);
      });
      expect(shown()).toContain("NOW ON 50");
    });

    it("under Family Mode's lock a channel that leaves is left at once", async () => {
      const { source } = await openWatched(teen, KRUN, 41);
      const asked = source.describe.mock.calls.length;
      rerender(teen, runOf([own(50, "PG-13"), own(70, "PG-13")]));
      expect(source.describe.mock.calls.length).toBeGreaterThan(asked);
    });

    it("a channel whose number another has taken is not played out to a NOW ON card", async () => {
      await openWatched(null, KRUN, 41);
      rerender(
        null,
        runOf([
          dayFor(41, customSource(rules([Src.genre("drama")], {})), "other"),
          own(50, "PG-13"),
        ]),
      );
      act(() => {
        jest.advanceTimersByTime(24 * 60 * MIN - 10 * MIN);
      });
      expect(shown()).not.toContain("NOW ON");
    });

    it("a lineup with every channel refused and none to open says Not available; an empty one says No channels", async () => {
      const refused = fakePlayback();
      mount(refused.source, {
        run: runOf([own(40, null)]),
        kidsLock: teen,
      });
      expect(shown()).toContain("Not available in Family Mode.");
      act(() => mounted?.unmount());
      const empty = fakePlayback();
      mount(empty.source, { run: runOf([]), kidsLock: teen });
      expect(shown()).toContain("No channels on the air yet");
    });

    it("a lock that lifts while the app is in the background tunes nothing then, the return tunes the channel once, and a later lock change tunes nothing again", async () => {
      const { source } = await openWatched(teen, KRUN, 41);
      rerender({ ...teen, cap: "kids" });
      expect(shown()).toContain("Not available in Family Mode.");
      app.send("background");
      const asked = source.describe.mock.calls.length;
      rerender(teen);
      expect(source.describe.mock.calls.length).toBe(asked);
      app.send("active");
      expect(source.describe.mock.calls.length).toBe(asked + 1);
      // The hold was cleared when the lock lifted in the background: a later change that still allows the channel tunes nothing more.
      traced().length = 0;
      rerender({ ...teen });
      expect(source.describe.mock.calls.length).toBe(asked + 1);
      // Not even a tune of the block already playing is asked for (a stale hold would retune, and `playAir` would trace `tune:same`).
      expect(traced().some((c) => c[0] === "tune:same")).toBe(false);
    });

    // The lock-change effect asks the programme on air by its channel's id. The raw days are changed in place, as a refresh that
    // renumbers would change them.
    const swapRun = () => {
      const teenA = own(70, "PG-13");
      const familyB = own(41, "PG");
      const days = [familyB, teenA];
      const run = runOf(days);
      return { run, days, teenA, familyB };
    };

    it("a refused channel renumbered into an allowed channel's old number is still refused when the lock changes", async () => {
      const { run, teenA, familyB } = swapRun();
      await openWatched(teen, run, 70);
      expect(shown()).not.toContain("Not available in Family Mode.");
      // The playing channel moves under its floor (70 to 50); the other takes 70 (allowed under the cap).
      (teenA.channel as { numberOverride: number | null }).numberOverride = 50;
      (familyB.channel as { numberOverride: number | null }).numberOverride =
        70;
      rerender({ ...teen }, run);
      expect(shown()).toContain("Not available in Family Mode.");
    });

    it("a programme on air whose channel is no longer in the days is refused when the lock changes", async () => {
      const { run, days } = swapRun();
      await openWatched(teen, run, 70);
      days.splice(1, 1);
      rerender({ ...teen }, run);
      expect(shown()).toContain("Not available in Family Mode.");
    });

    // The lock is asked where a seek would be made in place: a refresh can change what it refuses before the screen hears of it.
    it.each([
      ["still allowed", false],
      ["now refused", true],
    ])(
      "a step on a channel %s moves the player in place only when allowed (#733)",
      async (_name, refused) => {
        const { run, teenA } = swapRun();
        await openWatched(teen, run, 70);
        act(() => controller().deps.onPlaying());
        controller().seek.mockReturnValue(true);
        if (refused)
          (teenA.channel as { numberOverride: number | null }).numberOverride =
            50;
        press("rewind");
        act(() => {
          jest.advanceTimersByTime(1000);
        });
        expect(controller().seek).toHaveBeenCalledTimes(refused ? 0 : 1);
      },
    );

    describe("the guide and the screens beside it (Fire: Family Mode hides what it refuses, and switches off what could sidestep it)", () => {
      let pressBack: () => boolean = () => false;
      beforeEach(() => {
        jest
          .spyOn(BackHandler, "addEventListener")
          .mockImplementation((_event, handler) => {
            pressBack = handler as () => boolean;
            return { remove: jest.fn() } as unknown as ReturnType<
              typeof BackHandler.addEventListener
            >;
          });
      });
      const openGuideNow = () =>
        act(() => {
          pressBack();
        });
      const idsOf = (days: readonly unknown[] | undefined) =>
        (days ?? []).map(
          (d) => (d as { channel: { id: { value: string } } }).channel.id.value,
        );

      it("the guide is handed the read of the server's library names", async () => {
        const readLibraries = jest.fn();
        const { source } = fakePlayback();
        mount(source, { run: KRUN, readLibraries });
        openGuideNow();
        expect(mockGuideProps?.libraries).toBe(readLibraries);
      });

      it("the guide is handed the programme on screen once its picture is up", async () => {
        await open(null, KRUN);
        openGuideNow();
        // The channel box names a channel's collections from it.
        expect(mockGuideProps?.library).toBe(KRUN.library);
        expect(mockGuideProps?.held ?? null).toBeNull();
        act(() => controllerPlays());
        expect(mockGuideProps?.held).toMatchObject({
          channelId: "custom:k41",
          itemId: expect.any(String),
          blockStartMs: expect.any(Number),
          blockEndMs: expect.any(Number),
        });
      });

      it("the guide's channels are the ones the lock lets through, today and the day after", async () => {
        // The day after is built fresh from the whole lineup, so the lock must filter it too.
        const run = {
          ...KRUN,
          lineup: { catalogVersion: 12, channels: [], movedNotices: [] },
          daysAt: () => [...KDAYS],
        } as unknown as LineupResult;
        await open(teen, run);
        openGuideNow();
        expect(idsOf(mockGuideProps?.days)).toEqual([
          "custom:k41",
          "custom:k70",
        ]);
        act(() => {
          mockGuideProps?.onNeedNextDay?.();
        });
        await act(async () => {
          jest.advanceTimersByTime(1);
        });
        expect(idsOf(mockGuideProps?.nextDays)).toEqual([
          "custom:k41",
          "custom:k70",
        ]);
      });

      it("the picture moves to the guide's top-right hole while the guide is up", async () => {
        await open(teen, {
          ...KRUN,
          lineup: { catalogVersion: 12, channels: [], movedNotices: [] },
          daysAt: () => [...KDAYS],
        } as unknown as LineupResult);
        const flat = () =>
          StyleSheet.flatten(mockVideoProps?.style as object) as Record<
            string,
            unknown
          >;
        expect(flat()).toMatchObject({ left: 0, top: 0, right: 0, bottom: 0 });
        expect(mockCaptionProps?.show).toBe(true);
        openGuideNow();
        // Fire hides the captions in the corner (`captionsHidden = guideOpen`): they would sit along the screen's bottom, over the guide.
        expect(mockCaptionProps?.show).toBe(false);
        const hole = pictureRect(
          Dimensions.get("window").width,
          safeInsets(
            Dimensions.get("window").width,
            Dimensions.get("window").height,
            "safe",
          ),
        );
        expect(flat()).toMatchObject(hole);
        expect(flat().right).toBeUndefined();
      });

      it("Watch from the slot tunes in place and closes the guide; a request already held at mount does nothing (#729)", async () => {
        const { source, pending } = fakePlayback();
        const held = { number: 40 };
        const over = {
          run: KRUN,
          startChannel: 41,
          kidsLock: null,
          tuneRequest: held,
        };
        mount(source, over);
        await act(async () => pending[0].answer(TARGET));
        openGuideNow();
        const asked = source.describe.mock.calls.length;
        const update = (tuneRequest: { number: number }) =>
          act(async () => {
            mounted!.update(
              <LiveScreen
                playback={source}
                onExit={jest.fn()}
                {...over}
                tuneRequest={tuneRequest}
              />,
            );
          });
        await update(held);
        expect(mockGuideMounted).toBe(true);
        expect(source.describe.mock.calls.length).toBe(asked);
        await update({ number: 40 });
        expect(mockGuideMounted).toBe(false);
        expect(source.describe.mock.calls.length).toBeGreaterThan(asked);
      });

      it("the Channels screen is drawn over the guide, the picture stays in the hole and the guide takes no keys", async () => {
        const { source, pending } = fakePlayback();
        mount(source, {
          run: KRUN,
          startChannel: 41,
          kidsLock: null,
          channelsSlot: <View testID="channels-slot" />,
        });
        await act(async () => pending[0].answer(TARGET));
        openGuideNow();
        const slot = mounted!.root.findAll(
          (n) => n.props.testID === "channels-slot",
        );
        expect(slot.length).toBeGreaterThan(0);
        expect(mockGuideProps?.disabled).toBe(true);
        const flat = StyleSheet.flatten(mockVideoProps?.style as object);
        expect(flat).toMatchObject({
          left: expect.any(Number),
          top: expect.any(Number),
          width: expect.any(Number),
        });
        expect((flat as Record<string, unknown>).right).toBeUndefined();
      });

      it("About opens the slot on that channel over a guide still in view; the menu's Channels covers it again", async () => {
        const onChannels = jest.fn();
        const { source, pending } = fakePlayback();
        mount(source, { run: KRUN, startChannel: 41, kidsLock: null });
        await act(async () => pending[0].answer(TARGET));
        openGuideNow();
        const show = () =>
          act(() => {
            mounted!.update(
              <LiveScreen
                run={KRUN}
                playback={source}
                onExit={jest.fn()}
                kidsLock={null}
                startChannel={41}
                onChannels={onChannels}
                channelsSlot={<View testID="channels-slot" />}
              />,
            );
          });
        const covered = () =>
          mounted!.root.findAll(
            (n) =>
              (n.type as unknown) === "View" &&
              n.props.pointerEvents === "none" &&
              StyleSheet.flatten(n.props.style)?.opacity === 0,
          ).length > 0;
        show();
        expect(covered()).toBe(true);
        act(() => mockGuideProps?.onAbout?.("some-channel"));
        expect(onChannels).toHaveBeenLastCalledWith("some-channel");
        expect(covered()).toBe(false);
        act(() => mockGuideProps?.onMenu("channels"));
        expect(covered()).toBe(true);
      });

      it("a screen opened over the guide from the Settings sheet (Libraries) leaves the sheet open under it, taking no keys or Back, and gives them back when it closes", async () => {
        const { source, pending } = fakePlayback();
        mount(source, { run: KRUN, startChannel: 41, kidsLock: null });
        await act(async () => pending[0].answer(TARGET));
        openGuideNow();
        act(() => {
          mockGuideProps?.onMenu("settings");
        });
        const withSlot = (slot?: React.ReactNode) =>
          act(() => {
            mounted!.update(
              <LiveScreen
                run={KRUN}
                playback={source}
                onExit={jest.fn()}
                kidsLock={null}
                startChannel={41}
                channelsSlot={slot}
              />,
            );
          });
        expect(mockSheetProps?.covered).toBe(false);
        withSlot(<View testID="libraries-slot" />);
        expect(mockSheetProps).not.toBeNull();
        expect(mockSheetProps?.covered).toBe(true);
        withSlot(undefined);
        expect(mockSheetProps?.covered).toBe(false);
      });

      it("with no lock the guide lists every channel, and the Channels and Sign out menu items work", async () => {
        const onChannels = jest.fn();
        const { source, pending } = fakePlayback();
        mount(source, {
          run: KRUN,
          startChannel: 41,
          kidsLock: null,
          onChannels,
          onSignOut: jest.fn(),
        });
        await act(async () => pending[0].answer(TARGET));
        openGuideNow();
        expect(idsOf(mockGuideProps?.days)).toHaveLength(4);
        expect(mockGuideProps?.lockedMenu).toBeUndefined();
        act(() => {
          mockGuideProps?.onMenu("channels");
        });
        expect(onChannels).toHaveBeenCalledTimes(1);
        // The list opens on the channel that is on.
        expect(onChannels).toHaveBeenCalledWith(undefined, 41);
        act(() => {
          mockGuideProps?.onMenu("signOut");
        });
        expect(mockQuestionProps).not.toBeNull();
      });

      it("while the lock is on the menu's Channels and Sign out do nothing and are marked locked; Settings still opens", async () => {
        const onChannels = jest.fn();
        const { source, pending } = fakePlayback();
        mount(source, {
          run: KRUN,
          startChannel: 41,
          kidsLock: teen,
          onChannels,
          onSignOut: jest.fn(),
        });
        await act(async () => pending[0].answer(TARGET));
        openGuideNow();
        expect(mockGuideProps?.lockedMenu).toEqual([
          "about",
          "channels",
          "signOut",
        ]);
        act(() => {
          mockGuideProps?.onMenu("channels");
        });
        act(() => {
          mockGuideProps?.onMenu("signOut");
        });
        expect(onChannels).not.toHaveBeenCalled();
        expect(mockQuestionProps).toBeNull();
        act(() => {
          mockGuideProps?.onMenu("settings");
        });
        expect(mockSheetProps).not.toBeNull();
      });

      it("while the lock is on the sheet's Libraries, Update library and Sign out rows do nothing, whatever the sheet shows", async () => {
        const onLibraries = jest.fn();
        const onUpdate = jest.fn();
        const { source, pending } = fakePlayback();
        mount(source, {
          run: KRUN,
          startChannel: 41,
          kidsLock: teen,
          onLibraries,
          onUpdate,
          onSignOut: jest.fn(),
        });
        await act(async () => pending[0].answer(TARGET));
        openGuideNow();
        act(() => {
          mockGuideProps?.onMenu("settings");
        });
        act(() => {
          mockSheetProps?.onRow("libraries");
          mockSheetProps?.onRow("update");
          mockSheetProps?.onRow("signOut");
        });
        expect(onLibraries).not.toHaveBeenCalled();
        expect(onUpdate).not.toHaveBeenCalled();
        expect(mockQuestionProps).toBeNull();
      });

      it("a lock that is off but has put the TV off the air does nothing on those rows and locks the menu", async () => {
        const onLibraries = jest.fn();
        const onChannels = jest.fn();
        const { source, pending } = fakePlayback();
        mount(source, {
          run: KRUN,
          startChannel: 41,
          kidsLock: { enabled: false, cap: "teen", pinSet: true, offAir: true },
          onLibraries,
          onChannels,
        });
        expect(pending).toHaveLength(0);
        openGuideNow();
        expect(mockGuideProps?.lockedMenu).toEqual([
          "about",
          "channels",
          "signOut",
        ]);
        act(() => {
          mockGuideProps?.onMenu("channels");
        });
        act(() => {
          mockGuideProps?.onMenu("settings");
        });
        act(() => {
          mockSheetProps?.onRow("libraries");
        });
        expect(onChannels).not.toHaveBeenCalled();
        expect(onLibraries).not.toHaveBeenCalled();
      });

      it("a sign-out question that is up when the lock turns on is closed, and its Sign out signs nothing out", async () => {
        const onSignOut = jest.fn();
        const { source, pending } = fakePlayback();
        mount(source, {
          run: KRUN,
          startChannel: 41,
          kidsLock: null,
          onSignOut,
        });
        mockPlayback = source;
        await act(async () => pending[0].answer(TARGET));
        openGuideNow();
        act(() => {
          mockGuideProps?.onMenu("signOut");
        });
        expect(mockQuestionProps).not.toBeNull();
        rerender(
          { enabled: false, cap: "teen", pinSet: true, offAir: true },
          KRUN,
          { onSignOut },
        );
        expect(mockQuestionProps).toBeNull();
        expect(onSignOut).not.toHaveBeenCalled();
      });

      it("startSignOut's own check: Select on Sign out with the lock turned on in place signs nothing out", async () => {
        const onSignOut = jest.fn();
        const lock = { enabled: false, cap: "teen", pinSet: true } as {
          -readonly [K in keyof KidsLockState]: KidsLockState[K];
        };
        const { source, pending } = fakePlayback();
        mount(source, {
          run: KRUN,
          startChannel: 41,
          kidsLock: lock as KidsLockState,
          onSignOut,
        });
        await act(async () => pending[0].answer(TARGET));
        openGuideNow();
        act(() => {
          mockGuideProps?.onMenu("signOut");
        });
        expect(mockQuestionProps).not.toBeNull();
        // The same object, changed in place: nothing re-renders, so only the call's own check can stop it.
        lock.enabled = true;
        let started = "";
        act(() => {
          started = mockQuestionProps?.onSignOut() as unknown as string;
        });
        expect(started).toBe("none");
        expect(onSignOut).not.toHaveBeenCalled();
      });

      it("a lock that tightens with the guide open shrinks the next day's list in the same render, with no rebuild", async () => {
        const daysAt = jest.fn(() => [...KDAYS]);
        const run = { ...KRUN, daysAt } as unknown as LineupResult;
        await openWatched(teen, run);
        openGuideNow();
        act(() => {
          mockGuideProps?.onNeedNextDay?.();
        });
        await act(async () => {
          jest.advanceTimersByTime(1);
        });
        expect(idsOf(mockGuideProps?.nextDays)).toEqual([
          "custom:k41",
          "custom:k70",
        ]);
        const built = daysAt.mock.calls.length;
        rerender({ ...teen, cap: "family" }, run);
        expect(idsOf(mockGuideProps?.nextDays)).toEqual(["custom:k41"]);
        expect(daysAt.mock.calls.length).toBe(built);
      });

      describe("the Family Mode PIN pad over the sheet", () => {
        const host = (over: Partial<PinPadHost> = {}): PinPadHost => ({
          request: { purpose: "turnOff", cap: null },
          submit: jest.fn(() => new Promise<PadAnswer>(() => undefined)),
          onClose: jest.fn(),
          ...over,
        });
        const withPad = async (pinPad: PinPadHost) => {
          const { source, pending } = fakePlayback();
          mount(source, {
            run: KRUN,
            startChannel: 41,
            kidsLock: { enabled: false, cap: "teen", pinSet: true },
            pinPad,
          });
          await act(async () => pending[0].answer(TARGET));
          openGuideNow();
          act(() => {
            mockGuideProps?.onMenu("settings");
          });
          // The doors open a turn after the thing they belong to.
          act(() => {
            jest.advanceTimersByTime(1);
          });
          mockSheetKeys.length = 0;
        };
        const raw = (eventType: string) => {
          act(() => mockKeyHandler?.({ eventType, eventKeyAction: 0 }));
          act(() => mockKeyHandler?.({ eventType, eventKeyAction: 1 }));
        };

        it("a held OK reaches the sheet once, and again after its release (Fire `remoteKeyToAct`)", async () => {
          await withPad(undefined as unknown as PinPadHost);
          const key = (eventType: string, eventKeyAction: number) =>
            act(() => mockKeyHandler?.({ eventType, eventKeyAction }));
          key("select", 0);
          key("select", 0);
          key("select", 0);
          expect(mockSheetKeys).toEqual(["select"]);
          key("select", 1);
          key("select", 0);
          expect(mockSheetKeys).toEqual(["select", "select"]);
          // Up and Down do repeat.
          key("down", 0);
          key("down", 0);
          expect(mockSheetKeys.slice(2)).toEqual(["down", "down"]);
        });

        it("takes the remote's keys instead of the sheet: the digits reach the pad, and the pad asks the lock after four", async () => {
          const pinPad = host();
          await withPad(pinPad);
          for (const d of "1234") raw(d);
          expect(pinPad.submit).toHaveBeenCalledTimes(1);
          expect((pinPad.submit as jest.Mock).mock.calls[0][0].kind).toBe(
            "turnOff",
          );
          expect(mockSheetKeys).toEqual([]);
        });

        it("a held digit is typed once, and again after its release (Fire `KidsPin`)", async () => {
          const pinPad = host();
          await withPad(pinPad);
          const down = () =>
            act(() => mockKeyHandler?.({ eventType: "1", eventKeyAction: 0 }));
          for (let i = 0; i < 6; i++) down();
          expect(pinPad.submit).not.toHaveBeenCalled();
          act(() => mockKeyHandler?.({ eventType: "1", eventKeyAction: 1 }));
          for (const d of "111") raw(d);
          expect(pinPad.submit).toHaveBeenCalledTimes(1);
        });

        it("covers the sheet (its keys and Back are the pad's), and Back cancels the pad", async () => {
          const pinPad = host();
          await withPad(pinPad);
          expect(mockSheetProps?.covered).toBe(true);
          act(() => {
            pressBack();
          });
          expect(pinPad.onClose).toHaveBeenCalled();
        });

        it("a PIN's digits (and every spelling of a number key) leave no trace at all while the pad is up", async () => {
          await withPad(host());
          (trace as jest.Mock).mock.calls.length = 0;
          for (const d of "1357") raw(d);
          for (const name of [
            "num_5",
            "numpad7",
            "digit_9",
            "info",
            "page_down",
          ]) {
            raw(name);
          }
          expect((trace as jest.Mock).mock.calls).toEqual([]);
        });

        it("a PIN typed with the D-pad (up, down, OK on a pad that starts on 5) leaves no key trace at all while the pad is up", async () => {
          await withPad(host());
          (trace as jest.Mock).mock.calls.length = 0;
          for (const k of [
            "left",
            "select",
            "down",
            "select",
            "right",
            "up",
            "select",
          ]) {
            raw(k);
          }
          // NO trace at all, whatever its name: a key-derived line (the flip key the open guide took, a count of presses) narrows a PIN too.
          expect((trace as jest.Mock).mock.calls).toEqual([]);
        });

        // A pad that a test closes itself (as an ok answer does), with the sheet still open under it.
        const closable = async () => {
          let request: PinPadHost["request"] = {
            purpose: "turnOff",
            cap: null,
          };
          const pinPad = host({
            get request() {
              return request;
            },
          } as never);
          const { source, pending } = fakePlayback();
          const lock = { enabled: false, cap: "teen", pinSet: true } as const;
          mount(source, {
            run: KRUN,
            startChannel: 41,
            kidsLock: lock,
            pinPad,
          });
          await act(async () => pending[0].answer(TARGET));
          openGuideNow();
          act(() => {
            mockGuideProps?.onMenu("settings");
          });
          act(() => {
            jest.advanceTimersByTime(1);
          });
          return {
            close: () => {
              request = null;
              act(() => {
                mounted?.update(
                  <LiveScreen
                    run={KRUN}
                    playback={source}
                    onExit={jest.fn()}
                    kidsLock={lock}
                    pinPad={{ ...pinPad, request: null }}
                  />,
                );
              });
            },
          };
        };
        const down = (eventType: string) =>
          act(() => mockKeyHandler?.({ eventType, eventKeyAction: 0 }));
        const up = (eventType: string) =>
          act(() => mockKeyHandler?.({ eventType, eventKeyAction: 1 }));
        const traced = () => (trace as jest.Mock).mock.calls;

        it("the key-up after the pad closes is not traced either, and tracing comes back after it", async () => {
          const pad = await closable();
          // The last key goes down with the pad up; the pad then closes (an ok answer); its key-up arrives with the pad gone.
          for (const d of "123") raw(d);
          down("4");
          pad.close();
          traced().length = 0;
          up("4");
          expect(traced()).toEqual([]);
          // The next key is traced again.
          down("info");
          expect(traced().some((c) => c[0] === "tv:raw")).toBe(true);
        });

        it("an overlapping key-up (a rollover: 3 down, 4 down and the pad closes, then 3 up, then 4 up) is quiet for both, and a key pressed in between is traced", async () => {
          const pad = await closable();
          down("3");
          down("4");
          pad.close();
          traced().length = 0;
          // 3's release is the PIN's even though it is not the last key.
          up("3");
          expect(traced()).toEqual([]);
          // A key pressed after the pad closed, in the middle of it, is not a PIN's.
          down("info");
          expect(traced().some((c) => c[0] === "tv:raw")).toBe(true);
          up("info");
          traced().length = 0;
          // 4's release still is.
          up("4");
          expect(traced()).toEqual([]);
          // And that ends it.
          down("info");
          expect(traced().some((c) => c[0] === "tv:raw")).toBe(true);
        });

        it("a key whose release was dropped (down with the pad up, never up) does not stop its next press from working once the guide is closed, and that press is traced as any other", async () => {
          const pad = await closable();
          down("4");
          // The pad closes, then the guide (a pick of the channel on): the release of 4 never came.
          pad.close();
          act(() => {
            mockGuideProps?.onTune(41);
          });
          traced().length = 0;
          down("4");
          // The digit is typed (a real effect of the press) ...
          expect(shown()).toContain('"4"');
          // ... and traced: nothing from the pad's time is held any more.
          expect(traced().some((c) => c[0] === "tv:raw")).toBe(true);
        });

        it("a digit that repeats or lands in the window as the pad closes types nothing and says nothing", async () => {
          const pad = await closable();
          down("4");
          pad.close();
          traced().length = 0;
          // The key held down repeats after the pad has gone.
          down("4");
          down("4");
          expect(traced()).toEqual([]);
          expect(shown()).not.toContain("No such channel");
          up("4");
          expect(traced()).toEqual([]);
        });

        it("backgrounding with the pad open closes it, so the return shows the picture", async () => {
          const pinPad = host();
          await withPad(pinPad);
          app.send("background");
          app.send("active");
          expect(mockGuideMounted).toBe(false);
          expect(mockSheetProps).toBeNull();
          expect(pinPad.onClose).toHaveBeenCalled();
          for (const d of "1234") raw(d);
          expect(pinPad.submit).not.toHaveBeenCalled();
        });

        it("backgrounding with the pad open keeps the held keys: the release after the pad closes is quiet", async () => {
          const pad = await closable();
          down("4");
          act(() => {
            app.send("background");
          });
          act(() => {
            app.send("active");
          });
          pad.close();
          traced().length = 0;
          up("4");
          expect(traced()).toEqual([]);
        });

        it("the hold ends when the app goes to the background with a key down", async () => {
          const pad = await closable();
          down("4");
          pad.close();
          act(() => {
            app.send("background");
          });
          act(() => {
            app.send("active");
          });
          traced().length = 0;
          down("4");
          expect(traced().some((c) => c[0] === "tv:raw")).toBe(true);
        });

        it("the pad goes with the sheet", async () => {
          const pinPad = host();
          await withPad(pinPad);
          act(() => {
            mockSheetProps?.onClose();
          });
          expect(pinPad.onClose).toHaveBeenCalled();
        });

        it("with no request there is no pad: the sheet has the keys", async () => {
          await withPad(host({ request: null }));
          expect(mockSheetProps?.covered).toBe(false);
          raw("down");
          expect(mockSheetKeys).toContain("down");
        });

        it("digits typed on the pad never tune a channel", async () => {
          const { pending } = (async () => ({ pending: [] }))() as never;
          void pending;
          const pinPad = host();
          await withPad(pinPad);
          for (const d of "4140") raw(d);
          expect(shown()).not.toContain("No such channel");
        });
      });

      it("a lock that is off lets those rows work", async () => {
        const onLibraries = jest.fn();
        const offLock: KidsLockState = {
          enabled: false,
          cap: "teen",
          pinSet: true,
        };
        const { source, pending } = fakePlayback();
        mount(source, {
          run: KRUN,
          startChannel: 41,
          kidsLock: offLock,
          onLibraries,
        });
        await act(async () => pending[0].answer(TARGET));
        openGuideNow();
        act(() => {
          mockGuideProps?.onMenu("settings");
        });
        act(() => {
          mockSheetProps?.onRow("libraries");
        });
        expect(onLibraries).toHaveBeenCalledTimes(1);
      });
    });

    describe("the entry points, one by one (MUST 6)", () => {
      const savedChannel = (id: string, number: number) => ({
        read: jest.fn(() => Promise.resolve({ id, number } as never)),
        write: jest.fn(() => Promise.resolve(true)),
      });
      const mediaControls = () => {
        const { setMediaControlTarget } = jest.requireMock(
          "./player/w3cPlatform",
        ) as { setMediaControlTarget: jest.Mock };
        const calls = setMediaControlTarget.mock.calls;
        return calls[calls.length - 1][0].handler as {
          handlePlay: () => Promise<void>;
          handleTogglePlayPause: () => Promise<void>;
        };
      };

      it("an unknown lock status denies a channel above the Kids cap at the choke point, and lets a kids channel through", async () => {
        const kidsOdds = dayFor(
          5,
          leftoversSource({ recipeKey: "kids-odds-and-ends", maxRating: "PG" }),
          "kids-odds",
        );
        const unknown = kidsLockStateOf({ kind: "unknown" });
        const { pending } = await open(
          unknown,
          runOf([kidsOdds, own(41, "PG")]),
          5,
        );
        press("4");
        press("1");
        expect(pending.map((p) => p.id)).toEqual(["i5"]);
        expect(shown()).toContain("No such channel");
      });

      it("digit entry under the lock: a refused number says No such channel and tunes nothing", async () => {
        const { pending } = await open(teen);
        press("4");
        press("0");
        expect(pending.map((p) => p.id)).toEqual(["i41"]);
        expect(shown()).toContain("No such channel");
      });

      it("the last-channel key (Menu) does not go back to a channel the lock now refuses", async () => {
        const free = await openWatched(null, KRUN, 40);
        press("4");
        press("1");
        expect(free.pending.map((p) => p.id)).toEqual(["i40", "i41"]);
        rerender(teen);
        press("menu");
        // Not even a describe of 40 (the lock refuses it); 41, still allowed, plays on.
        expect(free.pending.map((p) => p.id)).toEqual(["i40", "i41"]);
        expect(shown()).not.toContain("Channel 40");
      });

      it("with no lock the last-channel key goes back (the control)", async () => {
        const free = await openWatched(null, KRUN, 40);
        press("4");
        press("1");
        press("menu");
        expect(free.pending.map((p) => p.id)).toEqual(["i40", "i41", "i40"]);
      });

      it("launch with a stored last channel the lock refuses opens on the first channel the days let through", async () => {
        const { source, pending } = fakePlayback();
        mount(source, {
          run: KRUN,
          kidsLock: teen,
          lastChannel: savedChannel("custom:k40", 40),
        });
        await act(async () => {
          await Promise.resolve();
        });
        expect(pending.map((p) => p.id)).toEqual(["i41"]);
      });

      it("play, pause and the toggle (keys, and the platform's media controls) start nothing while the lock holds the channel", async () => {
        const { source } = await openWatched(null, KRUN, 41);
        rerender(teen);
        rerender({ ...teen, cap: "kids" });
        expect(shown()).toContain("Not available in Family Mode.");
        const describes = source.describe.mock.calls.length;
        const starts = controller().start.mock.calls.length;
        const resumes = controller().resume.mock.calls.length;
        press("play");
        press("pause");
        press("playPause");
        await act(async () => {
          await mediaControls().handlePlay();
          await mediaControls().handleTogglePlayPause();
        });
        act(() => {
          jest.advanceTimersByTime(60_000);
        });
        expect(source.describe.mock.calls.length).toBe(describes);
        expect(controller().start.mock.calls.length).toBe(starts);
        expect(controller().resume.mock.calls.length).toBe(resumes);
        expect(shown()).toContain("Not available in Family Mode.");
      });
    });

    it("a channel whose floor cannot be worked out is denied (a throw refuses it)", async () => {
      const { source, pending } = fakePlayback();
      // The plain fixture channel has no source, so its floor throws.
      mount(source, { startChannel: 1, kidsLock: teen });
      expect(source.describe).not.toHaveBeenCalled();
      expect(pending).toHaveLength(0);
    });

    it("an undefined lock (a caller that passes none) fails closed", async () => {
      const { source } = fakePlayback();
      mount(source, {
        run: KRUN,
        startChannel: 41,
        kidsLock: undefined as unknown as null,
      });
      expect(source.describe).not.toHaveBeenCalled();
    });
  });

  describe("typing a channel number on the picture (a Vega addition: the Fire has no digit entry)", () => {
    // Twelve channels, each all day: the numbers 1 to 12, so two digits are the longest and 1 can still be 10, 11 or 12.
    const TWELVE = Array.from({ length: 12 }, (_, i) =>
      dayOf(i + 1, [[0, 24 * 60, `i${i + 1}`, 0]]),
    );
    const RUN12 = {
      days: TWELVE,
      lineup: { catalogVersion: 12, channels: [], movedNotices: [] },
      daysAt: () => TWELVE,
      describe: () => null,
    } as unknown as LineupResult;
    const press = (name: string) => {
      act(() => mockKeyHandler?.({ eventType: name, eventKeyAction: 0 }));
      act(() => mockKeyHandler?.({ eventType: name, eventKeyAction: 1 }));
    };
    const shown = () => JSON.stringify(mounted?.toJSON());
    const open = async (channel = 5) => {
      const { source, pending } = fakePlayback();
      mount(source, { run: RUN12, startChannel: channel });
      await act(async () => pending[0].answer(TARGET));
      return { source, pending };
    };
    const BackPress = {} as { handler: () => boolean };
    beforeEach(() => {
      jest
        .spyOn(BackHandler, "addEventListener")
        .mockImplementation((_event, handler) => {
          BackPress.handler = handler as () => boolean;
          return { remove: jest.fn() } as unknown as ReturnType<
            typeof BackHandler.addEventListener
          >;
        });
    });

    it("a number that can only be one channel tunes at once (7 of 1 to 12)", async () => {
      const { pending } = await open();
      press("7");
      expect(pending.map((p) => p.id)).toEqual(["i5", "i7"]);
    });

    it("digits that can still be longer wait: 1 is shown, and tunes channel 1 when the delay ends", async () => {
      const { pending } = await open();
      press("1");
      expect(shown()).toContain('"1"');
      expect(pending).toHaveLength(1);
      act(() => {
        jest.advanceTimersByTime(DIGIT_COMMIT_MS - 1);
      });
      expect(pending).toHaveLength(1);
      act(() => {
        jest.advanceTimersByTime(2);
      });
      expect(pending.map((p) => p.id)).toEqual(["i5", "i1"]);
    });

    it("two digits that make a channel tune at once (1, 2 is 12), and the typed number goes from the screen", async () => {
      const { pending } = await open();
      press("1");
      press("2");
      expect(pending.map((p) => p.id)).toEqual(["i5", "i12"]);
      expect(shown()).not.toContain("No such channel");
    });

    it("each digit restarts the delay", async () => {
      const { pending } = await open();
      press("1");
      act(() => {
        jest.advanceTimersByTime(DIGIT_COMMIT_MS - 100);
      });
      press("0");
      // 10 is a channel and the longest length: at once.
      expect(pending.map((p) => p.id)).toEqual(["i5", "i10"]);
    });

    it("a number that is not a channel shows No such channel, tunes nothing, and goes after its time", async () => {
      const { pending } = await open();
      press("1");
      press("3");
      expect(shown()).toContain("No such channel");
      expect(pending).toHaveLength(1);
      act(() => {
        jest.advanceTimersByTime(NO_SUCH_CHANNEL_MS + 1);
      });
      expect(shown()).not.toContain("No such channel");
      expect(pending).toHaveLength(1);
      // The picture is still the one that was playing: nothing was stopped.
      expect(controller().stop).not.toHaveBeenCalled();
    });

    it("the typed number is drawn in Fire's dp, scaled to the screen", async () => {
      await open();
      press("1");
      const [typed] = mounted!.root.findAll(
        (n) => (n.type as unknown) === "Text" && n.props.children === "1",
      );
      // Fire's flip number is 24 sp: 48 of 1920 wide.
      const { width } = Dimensions.get("window");
      expect(StyleSheet.flatten(typed.props.style).fontSize).toBe(
        Math.round((48 * width) / 1920),
      );
    });

    it("zero is no channel: it waits, then shows No such channel when the delay ends; 0 then 7 is channel 7", async () => {
      const { pending } = await open();
      press("0");
      act(() => {
        jest.advanceTimersByTime(DIGIT_COMMIT_MS + 1);
      });
      expect(shown()).toContain("No such channel");
      act(() => {
        jest.advanceTimersByTime(NO_SUCH_CHANNEL_MS + 1);
      });
      press("0");
      press("7");
      expect(pending.map((p) => p.id)).toEqual(["i5", "i7"]);
    });

    it("the platform's other names for a digit work (numpad7, digit_7)", async () => {
      const { pending } = await open();
      press("numpad7");
      expect(pending.map((p) => p.id)).toEqual(["i5", "i7"]);
      act(() => {
        jest.advanceTimersByTime(SETTLE_MS + 1);
      });
      press("digit_9");
      expect(pending.map((p) => p.id)).toEqual(["i5", "i7", "i9"]);
    });

    it("a digit key held down (a repeat with no release) is one digit", async () => {
      const { pending } = await open();
      act(() => mockKeyHandler?.({ eventType: "1", eventKeyAction: 0 }));
      act(() => mockKeyHandler?.({ eventType: "1", eventKeyAction: 0 }));
      act(() => mockKeyHandler?.({ eventType: "1", eventKeyAction: 0 }));
      act(() => mockKeyHandler?.({ eventType: "1", eventKeyAction: 1 }));
      act(() => {
        jest.advanceTimersByTime(DIGIT_COMMIT_MS + 1);
      });
      expect(pending.map((p) => p.id)).toEqual(["i5", "i1"]);
    });

    it("a flip key cancels it: nothing is tuned for the digits, only for the flip", async () => {
      const { pending } = await open();
      press("1");
      press("up");
      act(() => {
        jest.advanceTimersByTime(SETTLE_MS + 1);
      });
      act(() => {
        jest.advanceTimersByTime(DIGIT_COMMIT_MS + 1);
      });
      expect(pending.map((p) => p.id)).toEqual(["i5", "i6"]);
      expect(shown()).not.toContain("No such channel");
    });

    // Stick, run of 1.2 to 1.3 s: the guide-open effect that clears the entry runs only once the guide has mounted (about 0.35 s after
    // Back), so the 1500 ms commit timer could expire in that window and tune, or say "No such channel", under the opening guide. The
    // entry is cleared where the guide is asked for. These tests do not let React render between the key and the timers (one `act`).
    it("Back 1.2 s after a digit: the commit timer cannot fire while the guide is still opening", async () => {
      const { pending } = await open();
      press("1");
      act(() => {
        jest.advanceTimersByTime(1200);
      });
      (trace as jest.Mock).mock.calls.length = 0;
      act(() => {
        BackPress.handler();
        jest.advanceTimersByTime(DIGIT_COMMIT_MS);
      });
      expect(pending).toHaveLength(1);
      expect(
        (trace as jest.Mock).mock.calls.filter(
          (c: unknown[]) => c[0] === "digit:entry",
        ),
      ).toEqual([]);
      expect(shown()).not.toContain("No such channel");
    });

    it("a digit pressed right after Back, before the guide has rendered, tunes nothing (a number that completes at once)", async () => {
      const { pending } = await open();
      act(() => {
        BackPress.handler();
        // 7 is one channel of 1 to 12 and nothing longer starts with it: it would tune at once.
        mockKeyHandler?.({ eventType: "7", eventKeyAction: 0 });
      });
      expect(pending).toHaveLength(1);
    });

    it("the first-visit guide ends a number typed before the first channel: its commit tunes nothing under the guide", async () => {
      let answer: (saved: null) => void = () => undefined;
      const { source, pending } = fakePlayback();
      mount(source, {
        run: RUN12,
        lastChannel: {
          read: () =>
            new Promise((resolve) => {
              answer = resolve as (saved: null) => void;
            }),
          write: jest.fn(() => Promise.resolve(true)),
        } as never,
      });
      // "1" waits for more digits (10, 11 and 12 start with it); then the read answers: nothing saved, a first visit.
      press("1");
      await act(async () => {
        answer(null);
        await Promise.resolve();
      });
      expect(mockGuideProps).not.toBeNull();
      expect(pending.map((p) => p.id)).toEqual(["i1"]);
      act(() => {
        jest.advanceTimersByTime(DIGIT_COMMIT_MS + 1);
      });
      expect(pending.map((p) => p.id)).toEqual(["i1"]);
    });

    it("the Guide key 1.2 s after a digit: the same", async () => {
      const { pending } = await open();
      press("1");
      act(() => {
        jest.advanceTimersByTime(1200);
      });
      (trace as jest.Mock).mock.calls.length = 0;
      act(() => {
        mockKeyHandler?.({ eventType: "guide", eventKeyAction: 0 });
        jest.advanceTimersByTime(DIGIT_COMMIT_MS);
      });
      expect(pending).toHaveLength(1);
      expect(
        (trace as jest.Mock).mock.calls.filter(
          (c: unknown[]) => c[0] === "digit:entry",
        ),
      ).toEqual([]);
    });

    it("Menu cancels it too (the channel before this one is tuned, not the digits)", async () => {
      const { pending } = await open();
      press("1");
      press("menu");
      act(() => {
        jest.advanceTimersByTime(DIGIT_COMMIT_MS + 1);
      });
      // There was no channel before this one: nothing is tuned for the digits.
      expect(pending.map((p) => p.id)).toEqual(["i5"]);
    });

    it("Back cancels it (the guide opens, and the digits are not tuned when it closes)", async () => {
      const { pending } = await open();
      press("1");
      act(() => {
        BackPress.handler();
      });
      act(() => {
        jest.advanceTimersByTime(DIGIT_COMMIT_MS + 1);
      });
      expect(pending).toHaveLength(1);
    });

    it("is ignored while the guide is open", async () => {
      const { pending } = await open();
      act(() => {
        BackPress.handler();
      });
      press("7");
      expect(pending).toHaveLength(1);
      expect(shown()).not.toContain('"7"');
    });

    it("is ignored while a card is up", async () => {
      const { source, pending } = fakePlayback();
      mount(source, { run: RUN12, startChannel: 5 });
      await act(async () =>
        pending[0].answer({ kind: "none", reason: "noSession" } as never),
      );
      expect(shown()).toContain("isn't available");
      press("7");
      expect(pending).toHaveLength(1);
    });

    it("is ignored while a flip is pending (the viewer is choosing)", async () => {
      const { pending } = await open();
      act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 0 }));
      act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 1 }));
      press("9");
      act(() => {
        jest.advanceTimersByTime(SETTLE_MS + 1);
      });
      expect(pending.map((p) => p.id)).toEqual(["i5", "i6"]);
    });

    it("a tune by any other means ends it: a guide Select while digits wait leaves nothing to commit", async () => {
      const { pending } = await open();
      press("1");
      act(() => {
        BackPress.handler();
      });
      act(() => {
        mockGuideProps?.onTune(8);
      });
      act(() => {
        jest.advanceTimersByTime(DIGIT_COMMIT_MS + 1);
      });
      expect(pending.map((p) => p.id)).toEqual(["i5", "i8"]);
    });

    it("a tune the screen makes by itself (a block ending into its slate) ends it too: the digits are not tuned afterwards", async () => {
      const days = TWELVE.map((d, i) => (i === 4 ? dayOf(5, FULL) : d));
      const run = {
        days,
        lineup: { catalogVersion: 12, channels: [], movedNotices: [] },
        daysAt: () => days,
        describe: () => null,
      } as unknown as LineupResult;
      jest.setSystemTime(DAY_START + 59 * MIN + 59_500);
      const { source, pending } = fakePlayback();
      mount(source, { run, startChannel: 5 });
      await act(async () => pending[0].answer(TARGET));
      press("1");
      // Half a second later channel 5's block ends into its slate; the digits would have been tuned 1.5 s after the press.
      act(() => {
        jest.advanceTimersByTime(600);
      });
      act(() => {
        jest.advanceTimersByTime(DIGIT_COMMIT_MS);
      });
      expect(pending.map((p) => p.id)).toEqual(["a"]);
      expect(source.release).toHaveBeenCalled();
    });

    it("a screen that goes while digits wait tunes nothing", async () => {
      const { pending } = await open();
      press("1");
      act(() => mounted?.unmount());
      act(() => {
        jest.advanceTimersByTime(2 * DIGIT_COMMIT_MS);
      });
      expect(pending).toHaveLength(1);
    });

    it("a digit typed before the first answer comes tunes the channel typed, and the late first answer loses (the tune token)", async () => {
      const { source, pending } = fakePlayback();
      mount(source, { run: RUN12, startChannel: 5 });
      expect(pending.map((p) => p.id)).toEqual(["i5"]);
      press("7");
      expect(pending.map((p) => p.id)).toEqual(["i5", "i7"]);
      await act(async () => pending[0].answer(TARGET));
      expect(controller().start).not.toHaveBeenCalled();
      await act(async () => pending[1].answer(NEXT_TARGET));
      expect(controller().start).toHaveBeenCalledTimes(1);
      expect(controller().start).toHaveBeenCalledWith(NEXT_TARGET);
    });

    it("the commit uses the render it happens in, not the one the last digit was typed in: the new lineup's days are asked", async () => {
      // Channel 12's day ends a second after the digit is typed, so the days are stale at the commit and are asked for again.
      const short = TWELVE.map((d, i) =>
        i === 11 ? dayOf(12, [[0, 10 + 1 / 60, "i12", 0]]) : d,
      );
      const oldDaysAt = jest.fn(() => TWELVE);
      const newDaysAt = jest.fn(() => TWELVE);
      const runOf = (daysAt: () => typeof TWELVE) =>
        ({
          days: short,
          lineup: { catalogVersion: 12, channels: [], movedNotices: [] },
          daysAt,
          describe: () => null,
        }) as unknown as LineupResult;
      const { source, pending } = fakePlayback();
      mount(source, { run: runOf(oldDaysAt), startChannel: 5 });
      await act(async () => pending[0].answer(TARGET));
      press("1");
      act(() => {
        mounted?.update(
          <LiveScreen
            kidsLock={null}
            run={runOf(newDaysAt)}
            playback={source}
            onExit={jest.fn()}
            startChannel={5}
          />,
        );
      });
      oldDaysAt.mockClear();
      newDaysAt.mockClear();
      act(() => {
        jest.advanceTimersByTime(DIGIT_COMMIT_MS + 1);
      });
      expect(newDaysAt).toHaveBeenCalled();
      expect(oldDaysAt).not.toHaveBeenCalled();
      expect(pending[pending.length - 1].id).toBe("i1");
    });

    it("a digit has its own key state: tapping one while a flip key is held does not restart the held flip", async () => {
      const { pending } = await open();
      act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 0 }));
      // Pending flip: the digit is ignored, and the held key's repeat is still a repeat (it does not tune twice).
      press("7");
      act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 0 }));
      act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 1 }));
      act(() => {
        jest.advanceTimersByTime(SETTLE_MS + 1);
      });
      expect(pending.map((p) => p.id)).toEqual(["i5", "i6"]);
    });

    it("two digit keys overlapping: a repeat of the first, while the second is down, types no extra digit", async () => {
      const { pending } = await open(1);
      // 1 down (types 1), 2 down (types 2: channel 12), then the repeat of 1 must not type again.
      act(() => mockKeyHandler?.({ eventType: "1", eventKeyAction: 0 }));
      expect(pending).toHaveLength(1);
      act(() => mockKeyHandler?.({ eventType: "2", eventKeyAction: 0 }));
      expect(pending.map((p) => p.id)).toEqual(["i1", "i12"]);
      act(() => mockKeyHandler?.({ eventType: "1", eventKeyAction: 0 }));
      act(() => mockKeyHandler?.({ eventType: "1", eventKeyAction: 1 }));
      act(() => mockKeyHandler?.({ eventType: "2", eventKeyAction: 1 }));
      act(() => {
        jest.advanceTimersByTime(DIGIT_COMMIT_MS + 1);
      });
      expect(pending.map((p) => p.id)).toEqual(["i1", "i12"]);
    });

    it("a lost release does not drop the digit typed again later: a press long after the last one is a fresh press", async () => {
      const { pending } = await open();
      act(() => mockKeyHandler?.({ eventType: "1", eventKeyAction: 0 }));
      // No release comes. A second press a second or more later is the viewer typing 1 again, not a repeat.
      act(() => {
        jest.advanceTimersByTime(DIGIT_REPEAT_WINDOW_MS + 100);
      });
      act(() => mockKeyHandler?.({ eventType: "1", eventKeyAction: 0 }));
      act(() => mockKeyHandler?.({ eventType: "1", eventKeyAction: 1 }));
      // 1 then 1 is "11", a channel, at the longest length: tuned at once.
      expect(pending.map((p) => p.id)).toEqual(["i5", "i11"]);
    });

    it("a held digit key's repeats keep it a repeat, however long it is held", async () => {
      const { pending } = await open();
      act(() => mockKeyHandler?.({ eventType: "1", eventKeyAction: 0 }));
      for (let i = 0; i < 20; i++) {
        act(() => {
          jest.advanceTimersByTime(100);
        });
        act(() => mockKeyHandler?.({ eventType: "1", eventKeyAction: 0 }));
      }
      act(() => mockKeyHandler?.({ eventType: "1", eventKeyAction: 1 }));
      act(() => {
        jest.advanceTimersByTime(DIGIT_COMMIT_MS + 1);
      });
      expect(pending.map((p) => p.id)).toEqual(["i5", "i1"]);
    });

    it("a card that appears while digits wait ends the entry: the timer does not tune over it", async () => {
      const { source, pending } = fakePlayback();
      mount(source, { run: RUN12, startChannel: 5 });
      press("1");
      await act(async () =>
        pending[0].answer({ kind: "none", reason: "noSession" } as never),
      );
      expect(shown()).toContain("isn't available");
      act(() => {
        jest.advanceTimersByTime(DIGIT_COMMIT_MS + 1);
      });
      expect(pending).toHaveLength(1);
      expect(shown()).toContain("isn't available");
    });

    it("digits that tune onto a channel in its slate show the slate card and leave no entry display behind", async () => {
      const days = TWELVE.map((d, i) => (i === 6 ? dayOf(7, FULL) : d));
      const run = {
        days,
        lineup: { catalogVersion: 12, channels: [], movedNotices: [] },
        daysAt: () => days,
        describe: () => null,
      } as unknown as LineupResult;
      // Minute 70: channel 7's item a ended at 60 and its slate runs to 90.
      jest.setSystemTime(DAY_START + 70 * MIN);
      const { source, pending } = fakePlayback();
      mount(source, { run, startChannel: 5 });
      await act(async () => pending[0].answer(TARGET));
      press("7");
      expect(shown()).toContain("GONE TO BED");
      expect(shown()).not.toContain("Enter a channel number");
      expect(shown()).not.toContain("No such channel");
      act(() => {
        jest.advanceTimersByTime(2 * DIGIT_COMMIT_MS);
      });
      expect(shown()).toContain("GONE TO BED");
      expect(shown()).not.toContain("Enter a channel number");
    });

    it("a digit tune during a fallback's describe wins: the stale fallback answer loses and one stream starts", async () => {
      const STREAM = {
        kind: "hlsMse",
        tag: "copy",
        route: "stream",
        pin: "src00002",
      } as unknown as PlaybackTarget;
      const { pending } = await (async () => {
        const f = fakePlayback();
        mount(f.source, { run: RUN12, startChannel: 5 });
        await act(async () => f.pending[0].answer(STREAM));
        return f;
      })();
      act(() => controller().deps.onError("stream"));
      expect(pending).toHaveLength(2);
      press("7");
      expect(pending.map((p) => p.id)).toEqual(["i5", "i5", "i7"]);
      await act(async () => pending[1].answer(NEXT_TARGET));
      expect(controller().start).toHaveBeenCalledTimes(1);
      await act(async () => pending[2].answer(TARGET));
      expect(controller().start).toHaveBeenCalledTimes(2);
      expect(controller().start).toHaveBeenLastCalledWith(TARGET);
    });

    it("the number typed shows the channel's name when it is one", async () => {
      await open();
      press("1");
      expect(shown()).toContain("Channel 1");
    });
  });

  describe("the neighbours are described ahead once the picture plays (look-ahead)", () => {
    const flip = () => {
      act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 0 }));
      act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 1 }));
    };

    it("nothing is asked ahead before the picture plays", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      expect(source.prepare).not.toHaveBeenCalled();
      await act(async () => pending[0].answer(TARGET));
      expect(source.prepare).not.toHaveBeenCalled();
    });

    it("when the picture plays, the next channel up and down are described ahead (one item for two channels), with the time left in their block", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(TARGET));
      act(() => controller().deps.onPlaying());
      expect(source.prepare).toHaveBeenCalledTimes(1);
      const [id, lifetime] = source.prepare.mock.calls[0];
      expect(id).toBe("c");
      expect(lifetime).toBeGreaterThan(0);
      expect(lifetime).toBeLessThanOrEqual(24 * 60 * MIN);
    });

    it("not while a flip is pending (the viewer is choosing), nor for the old player's picture after it", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(TARGET));
      flip();
      act(() => controller().deps.onPlaying());
      expect(source.prepare).not.toHaveBeenCalled();
      act(() => {
        jest.advanceTimersByTime(SETTLE_MS + 1);
      });
      // The new tune is asked but not yet answered: a playing from the old player is not its picture.
      act(() => controller().deps.onPlaying());
      expect(source.prepare).not.toHaveBeenCalled();
    });

    it("the new channel's picture describes the new neighbours", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(TARGET));
      flip();
      act(() => {
        jest.advanceTimersByTime(SETTLE_MS + 1);
      });
      await act(async () => pending[1].answer(NEXT_TARGET));
      act(() => controller().deps.onPlaying());
      act(() => {
        jest.advanceTimersByTime(MIN_SNOW_MS);
      });
      // Channel 2 is tuned: its neighbour is channel 1 (item a), up and down alike.
      expect(source.prepare).toHaveBeenCalledTimes(1);
      expect(source.prepare.mock.calls[0][0]).toBe("a");
    });

    it("looks again when a neighbour's block ends, for what is on there then (#814)", async () => {
      const days = [
        dayOf(1, [[0, 24 * 60, "a", 0]]),
        dayOf(2, [
          [0, 12, "c", 0],
          [12, 24 * 60, "d", 0],
        ]),
      ];
      const run = {
        days,
        daysAt: () => days,
        lineup: { catalogVersion: 12, channels: [], movedNotices: [] },
        describe: () => null,
      } as unknown as LineupResult;
      const { source, pending } = fakePlayback();
      mount(source, { run });
      await act(async () => pending[0].answer(TARGET));
      act(() => controller().deps.onPlaying());
      expect(source.prepare.mock.calls.map((c) => c[0])).toEqual(["c"]);
      await act(async () => {
        jest.advanceTimersByTime(3 * MIN);
      });
      expect(source.prepare.mock.calls.map((c) => c[0])).toEqual(["c", "d"]);
    });

    describe("the programme after the block on is asked for 45 s before the cut (#815, Fire NextUp)", () => {
      const nextUps = (source: { prepare: jest.Mock }) =>
        source.prepare.mock.calls
          .filter((c) => c[3] === true)
          .map((c) => [c[0], c[1]]);
      /** One channel, tuned at minute `minute` with its picture up. */
      const watch = async (
        specs: readonly Spec[],
        minute: number,
        over: Partial<LiveScreenProps> = {},
        /** The next day, for one whose `specs` end today. */
        tomorrow?: readonly Spec[],
      ) => {
        jest.setSystemTime(DAY_START + minute * MIN);
        const days = [dayOf(1, specs), dayOf(2, [[0, 24 * 60, "c", 0]])];
        const later = tomorrow === undefined ? days : [dayOf(1, tomorrow)];
        const run = {
          days,
          daysAt: (at: bigint) => (at >= days[0].day.endMs ? later : days),
          lineup: { catalogVersion: 12, channels: [], movedNotices: [] },
          describe: () => null,
        } as unknown as LineupResult;
        const played = fakePlayback();
        const props = { run, ...over };
        mount(played.source, props);
        // A tune into a break describes nothing.
        if (played.pending.length > 0) {
          await act(async () => played.pending[0].answer(TARGET));
          act(() => controller().deps.onPlaying());
        }
        return { ...played, props };
      };
      const wait = (ms: number) =>
        act(async () => {
          jest.advanceTimersByTime(ms);
        });
      const AB: readonly Spec[] = [
        [0, 60, "a", 0],
        [60, 24 * 60, "b", 0],
      ];

      it("asks at the lead, not before, and the block's end then tunes that item", async () => {
        const { source, pending } = await watch(AB, 50);
        await wait(9 * MIN);
        expect(nextUps(source)).toEqual([]);
        await wait(MIN - 45_000 + 1_000);
        expect(nextUps(source)).toEqual([["b", expect.any(Number)]]);
        expect(nextUps(source)[0][1]).toBeGreaterThan(45_000);
        await wait(45_000);
        expect(pending.map((p) => p.id)).toEqual(["a", "b"]);
      });

      it("asks at once when tuned inside the lead", async () => {
        const { source } = await watch(AB, 59.5);
        expect(nextUps(source).map((c) => c[0])).toEqual(["b"]);
      });

      it("looks past station breaks shorter than the lead in all, asking a lead before the programme", async () => {
        const { source } = await watch(
          [
            [0, 60, "a", 0],
            [60, 60.25, null],
            [60.25, 60.5, null],
            [60.5, 24 * 60, "b", 0],
          ],
          59.5,
        );
        // 60 s before b: not yet.
        expect(nextUps(source)).toEqual([]);
        await wait(16_000);
        expect(nextUps(source).map((c) => c[0])).toEqual(["b"]);
        // Kept no longer than the source holds it, and past b's start.
        expect(nextUps(source)[0][1]).toBeLessThanOrEqual(55_000);
        expect(nextUps(source)[0][1]).toBeGreaterThan(44_000);
        await wait(15_000);
        expect(source.release).toHaveBeenLastCalledWith(true);
      });

      it("a flip before the lead asks nothing for the channel left", async () => {
        const { source } = await watch(AB, 50);
        act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 0 }));
        act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 1 }));
        await wait(10 * MIN);
        expect(nextUps(source)).toEqual([]);
      });

      const LONG: readonly Spec[] = [
        [0, 60, "a", 0],
        [60, 90, null],
        [90, 24 * 60, "b", 0],
      ];

      it("across a long break asks a lead before the programme, not before", async () => {
        const { source } = await watch(LONG, 59.5);
        // 30 s of the programme, then the break until 45 s before b.
        await wait(29 * MIN);
        expect(nextUps(source)).toEqual([]);
        await wait(MIN);
        expect(nextUps(source).map((c) => c[0])).toEqual(["b"]);
      });

      it("tuned into a break, asks a lead before the programme after it", async () => {
        const { source } = await watch(LONG, 75);
        expect(nextUps(source)).toEqual([]);
        await wait(15 * MIN - 40_000);
        expect(nextUps(source).map((c) => c[0])).toEqual(["b"]);
      });

      it("asks for the first programme of a new day, a lead before the day ends", async () => {
        const { source } = await watch([[0, 60, "a", 0]], 50, {}, [
          [60, 24 * 60, "n", 0],
        ]);
        await wait(9 * MIN);
        expect(nextUps(source)).toEqual([]);
        await wait(MIN - 40_000);
        expect(nextUps(source).map((c) => c[0])).toEqual(["n"]);
      });

      it("asks nothing when the app went to the background before the lead", async () => {
        const { source } = await watch(AB, 50);
        app.send("background");
        await wait(10 * MIN);
        expect(nextUps(source)).toEqual([]);
      });

      it("asks nothing when the lock took the channel off before the lead", async () => {
        const { source, props } = await watch(AB, 50);
        act(() =>
          mounted?.update(
            <LiveScreen
              {...props}
              playback={source}
              onExit={jest.fn()}
              kidsLock={{
                enabled: false,
                cap: "teen",
                pinSet: true,
                offAir: true,
              }}
            />,
          ),
        );
        await wait(10 * MIN);
        expect(nextUps(source)).toEqual([]);
      });

      it("asks nothing once a sign-out has begun", async () => {
        let pressBack: () => boolean = () => false;
        jest
          .spyOn(BackHandler, "addEventListener")
          .mockImplementation((_event, handler) => {
            pressBack = handler as () => boolean;
            return { remove: jest.fn() } as never;
          });
        const { source } = await watch(AB, 50, { onSignOut: jest.fn() });
        act(() => void pressBack());
        chooseSignOut();
        await wait(10 * MIN);
        expect(nextUps(source)).toEqual([]);
      });

      it("still asks after the file ends early, keeping the answer", async () => {
        const { source } = await watch(AB, 50);
        act(() =>
          (controller().deps as unknown as { onEnded: () => void }).onEnded(),
        );
        expect(source.release).toHaveBeenLastCalledWith(true);
        await wait(10 * MIN - 40_000);
        expect(nextUps(source).map((c) => c[0])).toEqual(["b"]);
      });

      it("a viewer who goes behind drops the answer and asks again only when live", async () => {
        const { source } = await watch(AB, 59.5);
        const press = () =>
          act(() => {
            mockKeyHandler?.({ eventType: "playpause", eventKeyAction: 0 });
            mockKeyHandler?.({ eventType: "playpause", eventKeyAction: 1 });
          });
        press();
        expect(source.dropNextUp).toHaveBeenCalledTimes(1);
        press();
        await wait(5_000);
        // Still behind (playing from the paused place): nothing is asked again.
        expect(nextUps(source)).toHaveLength(1);
        // A step ahead reaches live: asked again.
        act(() => {
          mockKeyHandler?.({ eventType: "skip_forward", eventKeyAction: 0 });
          mockKeyHandler?.({ eventType: "skip_forward", eventKeyAction: 1 });
        });
        await wait(3_000);
        expect(nextUps(source)).toHaveLength(2);
        expect(nextUps(source)[1][0]).toBe("b");
      });

      it("asks nothing for a paused viewer", async () => {
        const { source } = await watch(AB, 50);
        act(() =>
          mockKeyHandler?.({ eventType: "playpause", eventKeyAction: 0 }),
        );
        act(() =>
          mockKeyHandler?.({ eventType: "playpause", eventKeyAction: 1 }),
        );
        await wait(10 * MIN);
        expect(nextUps(source)).toEqual([]);
      });
    });

    describe("which neighbour has its bytes kept (the one in the direction of the last flip)", () => {
      const TWELVE = Array.from({ length: 12 }, (_, i) =>
        dayOf(i + 1, [[0, 24 * 60, `i${i + 1}`, 0]]),
      );
      const RUN12 = {
        days: TWELVE,
        lineup: { catalogVersion: 12, channels: [], movedNotices: [] },
        daysAt: () => TWELVE,
        describe: () => null,
      } as unknown as LineupResult;
      const callsOf = (source: { prepare: jest.Mock }) =>
        source.prepare.mock.calls.map((c) => [c[0], c[2]]);

      it("before any flip it is the one down (as in the Fire), and the one up is only described", async () => {
        const { source, pending } = fakePlayback();
        mount(source, { run: RUN12, startChannel: 5 });
        await act(async () => pending[0].answer(TARGET));
        act(() => controller().deps.onPlaying());
        expect(callsOf(source)).toEqual([
          ["i6", false],
          ["i4", true],
        ]);
      });

      it("after a flip up it is the one up", async () => {
        const { source, pending } = fakePlayback();
        mount(source, { run: RUN12, startChannel: 5 });
        await act(async () => pending[0].answer(TARGET));
        flip();
        act(() => {
          jest.advanceTimersByTime(SETTLE_MS + 1);
        });
        await act(async () => pending[1].answer(NEXT_TARGET));
        act(() => controller().deps.onPlaying());
        act(() => {
          jest.advanceTimersByTime(MIN_SNOW_MS);
        });
        expect(callsOf(source)).toEqual([
          ["i7", true],
          ["i5", false],
        ]);
      });

      it("a channel typed with digits does not change the direction: it stays that of the last flip", async () => {
        const { source, pending } = fakePlayback();
        mount(source, { run: RUN12, startChannel: 5 });
        await act(async () => pending[0].answer(TARGET));
        flip();
        act(() => {
          jest.advanceTimersByTime(SETTLE_MS + 1);
        });
        await act(async () => pending[1].answer(NEXT_TARGET));
        // Channel 6 is tuned by a flip up; now channel 2 is typed (unique among 1 to 12 only with two digits, so 0 then 2).
        act(() => mockKeyHandler?.({ eventType: "0", eventKeyAction: 0 }));
        act(() => mockKeyHandler?.({ eventType: "0", eventKeyAction: 1 }));
        act(() => mockKeyHandler?.({ eventType: "2", eventKeyAction: 0 }));
        act(() => mockKeyHandler?.({ eventType: "2", eventKeyAction: 1 }));
        await act(async () => pending[2].answer(TARGET));
        source.prepare.mockClear();
        act(() => controller().deps.onPlaying());
        act(() => {
          jest.advanceTimersByTime(MIN_SNOW_MS);
        });
        expect(callsOf(source)).toEqual([
          ["i3", true],
          ["i1", false],
        ]);
      });

      it("with one neighbour for both directions it is that one", async () => {
        const { source, pending } = fakePlayback();
        mount(source);
        await act(async () => pending[0].answer(TARGET));
        act(() => controller().deps.onPlaying());
        expect(callsOf(source)).toEqual([["c", true]]);
      });
    });

    it("a neighbour that is in a slate or off air is not described", async () => {
      const { source, pending } = fakePlayback();
      mount(source, { startChannel: 2 });
      await act(async () => pending[0].answer(TARGET));
      // Channel 1 is in its slate between minute 60 and 90.
      act(() => {
        jest.advanceTimersByTime(51 * MIN);
      });
      act(() => controller().deps.onPlaying());
      expect(source.prepare).not.toHaveBeenCalled();
    });

    it("a source with no look-ahead is no problem", async () => {
      const { source, pending } = fakePlayback();
      delete (source as { prepare?: unknown }).prepare;
      mount(source);
      await act(async () => pending[0].answer(TARGET));
      expect(() => act(() => controller().deps.onPlaying())).not.toThrow();
    });
  });

  describe("the old player is let go when a channel change is asked (RELEASE_AT_TUNE_ASK)", () => {
    const flip = () => {
      act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 0 }));
      act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 1 }));
      act(() => {
        jest.advanceTimersByTime(SETTLE_MS + 1);
      });
    };
    const orderOf = (fn: jest.Mock, n = 0): number =>
      fn.mock.invocationCallOrder[n];

    it("the first tune has no player to let go: nothing is stopped, and the player starts on the answer", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      expect(controller().stop).not.toHaveBeenCalled();
      await act(async () => pending[0].answer(TARGET));
      expect(controller().stop).not.toHaveBeenCalled();
      expect(controller().start).toHaveBeenCalledTimes(1);
    });

    it("a flip to another channel lets the player go before the describe is asked, and starts the new one on the answer", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(TARGET));
      flip();
      expect(pending.map((p) => p.id)).toEqual(["a", "c"]);
      expect(controller().stop).toHaveBeenCalledTimes(1);
      // The release comes first, so its teardown overlaps the describe.
      expect(orderOf(controller().stop)).toBeLessThan(
        orderOf(source.describe, 1),
      );
      expect(controller().start).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(mounted?.toJSON())).toContain("TUNING CHANNEL");
      await act(async () => pending[1].answer(NEXT_TARGET));
      expect(controller().start).toHaveBeenCalledTimes(2);
      expect(controller().start).toHaveBeenLastCalledWith(NEXT_TARGET);
      // Not released again at the answer.
      expect(controller().stop).toHaveBeenCalledTimes(1);
    });

    describe("one player across tunes (REUSE_PLAYER_ACROSS_TUNES): off by default", () => {
      it("OFF: a flip stops the player and starts the next with the target alone, as before", async () => {
        const { source, pending } = fakePlayback();
        mount(source);
        await act(async () => pending[0].answer(TARGET));
        flip();
        await act(async () => pending[1].answer(NEXT_TARGET));
        expect(controller().stop).toHaveBeenCalledTimes(1);
        expect(controller().dropEngine).not.toHaveBeenCalled();
        expect(controller().start).toHaveBeenLastCalledWith(NEXT_TARGET);
        expect(controller().start.mock.calls.every((c) => c.length === 1)).toBe(
          true,
        );
        expect(
          (controller().deps as { reuseAcrossTunes?: boolean })
            .reuseAcrossTunes,
        ).toBeUndefined();
      });

      it("ON: a flip drops only the engine and the next tune asks to keep the player", async () => {
        const { source, pending } = fakePlayback();
        mount(source, { reusePlayerAcrossTunes: true });
        await act(async () => pending[0].answer(TARGET));
        flip();
        expect(controller().stop).not.toHaveBeenCalled();
        expect(controller().dropEngine).toHaveBeenCalledTimes(1);
        expect(orderOf(controller().dropEngine)).toBeLessThan(
          orderOf(source.describe, 1),
        );
        await act(async () => pending[1].answer(NEXT_TARGET));
        expect(controller().start).toHaveBeenLastCalledWith(NEXT_TARGET, {
          keepPlayer: true,
        });
        expect(
          (controller().deps as { reuseAcrossTunes?: boolean })
            .reuseAcrossTunes,
        ).toBe(true);
      });

      it("ON: a block-end retune of the same channel keeps the player too", async () => {
        const { source, pending } = fakePlayback();
        mount(source, { reusePlayerAcrossTunes: true });
        await act(async () => pending[0].answer(TARGET));
        act(() => controller().deps.onPlaying());
        act(() => {
          // Just after minute 90, when item b's block starts (its describe has a 20 s deadline).
          jest.advanceTimersByTime(80 * MIN + 5_000);
        });
        await act(async () => pending[pending.length - 1].answer(NEXT_TARGET));
        expect(controller().start).toHaveBeenLastCalledWith(NEXT_TARGET, {
          keepPlayer: true,
        });
      });
    });

    it("a second change while the first describe is in flight starts once: the first answer is dropped", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(TARGET));
      flip();
      flip();
      expect(pending).toHaveLength(3);
      await act(async () => pending[1].answer(NEXT_TARGET));
      expect(controller().start).toHaveBeenCalledTimes(1);
      await act(async () => pending[2].answer(TARGET));
      expect(controller().start).toHaveBeenCalledTimes(2);
      expect(controller().start).toHaveBeenLastCalledWith(TARGET);
    });

    it("a describe that fails after the early release shows the card, and nothing plays", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(TARGET));
      flip();
      await act(async () => pending[1].reject());
      expect(JSON.stringify(mounted?.toJSON())).toContain(
        "TECHNICAL DIFFICULTIES",
      );
      expect(controller().start).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(mounted?.toJSON())).not.toContain("TUNING CHANNEL");
    });

    it("a block that ends into the next one, in the foreground, is not an early release (the slate between them stops the player once, as before)", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(TARGET));
      act(() => {
        jest.advanceTimersByTime(80 * MIN + 1_000);
      });
      expect(pending.map((p) => p.id)).toEqual(["a", "b"]);
      expect(controller().stop).toHaveBeenCalledTimes(1);
    });

    it("the block's one retry stops the player once, not twice", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(TARGET));
      act(() => controller().deps.onError("player"));
      expect(controller().stop).toHaveBeenCalledTimes(1);
    });

    it("a first tune's describe still in flight when the viewer flips: nothing started for it, one start for the flip", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      flip();
      expect(pending.map((p) => p.id)).toEqual(["a", "c"]);
      expect(controller().stop).toHaveBeenCalledTimes(1);
      expect(controller().start).not.toHaveBeenCalled();
      await act(async () => pending[0].answer(TARGET));
      expect(controller().start).not.toHaveBeenCalled();
      await act(async () => pending[1].answer(NEXT_TARGET));
      expect(controller().start).toHaveBeenCalledTimes(1);
      expect(controller().start).toHaveBeenCalledWith(NEXT_TARGET);
    });

    it("a stream error starts the fallback, a flip follows: the fallback's answer is dropped and exactly one new start is made", async () => {
      const STREAM = {
        kind: "hlsMse",
        tag: "copy",
        route: "stream",
        pin: "src00002",
      } as unknown as PlaybackTarget;
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(STREAM));
      act(() => controller().deps.onError("stream"));
      expect(pending).toHaveLength(2);
      flip();
      expect(pending).toHaveLength(3);
      await act(async () => pending[1].answer(NEXT_TARGET));
      expect(controller().start).toHaveBeenCalledTimes(1);
      await act(async () => pending[2].answer(TARGET));
      expect(controller().start).toHaveBeenCalledTimes(2);
      expect(controller().start).toHaveBeenLastCalledWith(TARGET);
    });

    it("A to B to A while the first release runs: exactly one start, with A's answer", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(TARGET));
      flip();
      act(() => mockKeyHandler?.({ eventType: "down", eventKeyAction: 0 }));
      act(() => mockKeyHandler?.({ eventType: "down", eventKeyAction: 1 }));
      act(() => {
        jest.advanceTimersByTime(SETTLE_MS + 1);
      });
      expect(pending.map((p) => p.id)).toEqual(["a", "c", "a"]);
      await act(async () => pending[1].answer(NEXT_TARGET));
      await act(async () => pending[2].answer(TARGET));
      expect(controller().start).toHaveBeenCalledTimes(2);
      expect(controller().start).toHaveBeenLastCalledWith(TARGET);
    });

    it('a picture ready sooner than MIN_SNOW_MS after a flip is asked leaves "TUNING CHANNEL" up until then (Fire\'s minSnow)', async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(TARGET));
      act(() => controller().deps.onPlaying());
      flip();
      act(() => {
        jest.advanceTimersByTime(SETTLE_MS + 1);
      });
      await act(async () => pending[1].answer(NEXT_TARGET));
      act(() => controller().deps.onPlaying());
      const tuning = () =>
        JSON.stringify(mounted?.toJSON()).includes("TUNING CHANNEL");
      expect(tuning()).toBe(true);
      act(() => {
        jest.advanceTimersByTime(50);
      });
      expect(tuning()).toBe(true);
      act(() => {
        jest.advanceTimersByTime(MIN_SNOW_MS);
      });
      expect(tuning()).toBe(false);
    });

    it('a playing event from the old player, after the flip, does not clear "TUNING CHANNEL"', async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(TARGET));
      act(() => controller().deps.onPlaying());
      expect(JSON.stringify(mounted?.toJSON())).not.toContain("TUNING CHANNEL");
      flip();
      expect(JSON.stringify(mounted?.toJSON())).toContain("TUNING CHANNEL");
      act(() => controller().deps.onPlaying());
      expect(JSON.stringify(mounted?.toJSON())).toContain("TUNING CHANNEL");
      await act(async () => pending[1].answer(NEXT_TARGET));
      act(() => controller().deps.onPlaying());
      act(() => {
        jest.advanceTimersByTime(MIN_SNOW_MS);
      });
      expect(JSON.stringify(mounted?.toJSON())).not.toContain("TUNING CHANNEL");
    });

    it("a screen that goes during the release leaves nothing running: the player is stopped once more and no new one starts", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(TARGET));
      flip();
      act(() => mounted?.unmount());
      await act(async () => pending[1].answer(NEXT_TARGET));
      expect(controller().start).toHaveBeenCalledTimes(1);
      // The early release at the flip, and the screen's own teardown.
      expect(controller().stop).toHaveBeenCalledTimes(2);
    });

    it("a fallback after an early release has no player to keep: the controller is asked to drop the engine as ever and falls back to the full path", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(TARGET));
      flip();
      await act(async () =>
        pending[1].answer({
          kind: "hlsMse",
          tag: "copy",
          route: "stream",
          pin: "src00002",
        } as unknown as PlaybackTarget),
      );
      act(() => controller().deps.onError("stream"));
      // The screen's call is the same; the controller refuses the reuse itself ("not-initialised" or "already-reused").
      expect(controller().dropEngine).toHaveBeenCalledTimes(1);
      expect(pending).toHaveLength(3);
    });
  });

  describe("a paused place kept while away (Fire ADR-0021 5)", () => {
    const shown = () => JSON.stringify(mounted?.toJSON());
    const press = (eventType: string) => {
      act(() => mockKeyHandler?.({ eventType, eventKeyAction: 0 }));
      act(() => mockKeyHandler?.({ eventType, eventKeyAction: 1 }));
    };
    const wait = (ms: number) =>
      act(async () => {
        jest.advanceTimersByTime(ms);
      });
    const picture = async (
      pending: ReturnType<typeof fakePlayback>["pending"],
      i: number,
    ) => {
      await act(async () => pending[i].answer(TARGET));
      act(() => controller().deps.onPlaying());
      await wait(1000);
    };
    const away = async (ms: number) => {
      app.send("background");
      await wait(ms);
      app.send("active");
    };
    const pausedThenAway = async (ms: number) => {
      const { source, pending } = fakePlayback();
      mount(source);
      await picture(pending, 0);
      press("playpause");
      await away(ms);
      return { pending };
    };

    it("comes back paused at the place, and Play carries on from it", async () => {
      const { pending } = await pausedThenAway(10 * 60_000);
      expect(pending).toHaveLength(2);
      expect(pending[1].id).toBe(pending[0].id);
      // The place, a second on from the tune, not the ten minutes since.
      expect(
        (pending[1].offsetMs as number) - (pending[0].offsetMs as number),
      ).toBeLessThan(5000);
      expect(shown()).toContain("Paused, 10 minutes");
      const pauses = controller().pause.mock.calls.length;
      await picture(pending, 1);
      expect(controller().pause.mock.calls.length).toBe(pauses + 1);
      const resumes = controller().resume.mock.calls.length;
      press("playpause");
      expect(controller().resume.mock.calls.length).toBe(resumes + 1);
      expect(pending).toHaveLength(2);
    });

    it("keeps it past the block's end, and drops it an hour after the first stop while never played", async () => {
      // 50 minutes: the block (45 left) is over, the hour is not.
      const { pending } = await pausedThenAway(50 * 60_000);
      expect(pending).toHaveLength(2);
      await picture(pending, 1);
      await away(15 * 60_000);
      expect(shown()).not.toContain("Paused");
      expect(pending).toHaveLength(2);
    });

    it("a kept place whose stream fails stays paused, with no slate and no live tune", async () => {
      const { pending } = await pausedThenAway(10 * 60_000);
      await act(async () => pending[1].answer(TARGET));
      act(() => controller().deps.onError("stream"));
      expect(shown()).toContain("Paused");
      expect(shown()).not.toContain("TECHNICAL DIFFICULTIES");
      expect(pending).toHaveLength(2);
    });
  });

  describe("the guide on the way to the background (Fire CloseGuideOnPause)", () => {
    const openGuide = async (over: Partial<LiveScreenProps> = {}) => {
      let pressBack: () => unknown = () => false;
      const back = jest
        .spyOn(BackHandler, "addEventListener")
        .mockImplementation(((
          _: string,
          handler: Parameters<typeof BackHandler.addEventListener>[1],
        ) => {
          pressBack = handler as () => boolean;
          return { remove: jest.fn() };
        }) as typeof BackHandler.addEventListener);
      const { source, pending } = fakePlayback();
      mount(source, { startChannel: 2, ...over });
      await act(async () => pending[0].answer(TARGET));
      act(() => void pressBack());
      back.mockRestore();
      expect(mockGuideMounted).toBe(true);
    };

    it("closes the guide and Settings, so the return shows the picture", async () => {
      await openGuide();
      act(() => {
        mockGuideProps?.onMenu("settings");
      });
      app.send("inactive");
      expect(mockGuideMounted).toBe(true);
      app.send("background");
      app.send("active");
      expect(mockGuideMounted).toBe(false);
      expect(mockSheetProps).toBeNull();
    });

    it("drops a sign-out question nobody answered", async () => {
      await openGuide({ onSignOut: jest.fn() });
      act(() => {
        mockGuideProps?.onMenu("signOut");
      });
      app.send("background");
      app.send("active");
      expect(mockGuideMounted).toBe(false);
      expect(mockQuestionProps).toBeNull();
    });

    it("keeps a sign-out that runs, and its not-told step", async () => {
      await openGuide({ onSignOut: async () => false });
      chooseSignOut();
      app.send("background");
      await act(async () => {
        await jest.runOnlyPendingTimersAsync();
      });
      app.send("active");
      expect(mockGuideMounted).toBe(true);
      expect(mockQuestionProps?.notTold).toBe(true);
    });

    it("closes a screen of the app's that can be closed, and the guide under it, once", async () => {
      const onCloseSlot = jest.fn();
      await openGuide({
        channelsSlot: <View testID="channels-slot" />,
        onCloseSlot,
      });
      app.send("background");
      app.send("background");
      app.send("active");
      expect(onCloseSlot).toHaveBeenCalledTimes(1);
      expect(mockGuideMounted).toBe(false);
    });

    it("leaves the guide under a screen of the app's that cannot be closed from outside", async () => {
      await openGuide({ channelsSlot: <View testID="channels-slot" /> });
      app.send("background");
      app.send("active");
      expect(mockGuideMounted).toBe(true);
    });
  });

  it("stops the player and releases the source on the way to the background, and on return plays the new answer, not the old one", async () => {
    const { source, pending } = fakePlayback();
    mount(source, { startChannel: 2 });
    expect(pending.map((p) => p.id)).toEqual(["c"]);

    // The first request is still waiting when the app leaves.
    app.send("background");
    expect(controller().stop).toHaveBeenCalledTimes(1);
    // The player is freed before the change handler returns (#921).
    expect(controller().releaseNow).toHaveBeenCalledTimes(1);
    expect(source.release).toHaveBeenCalledTimes(1);

    app.send("active");
    expect(pending.map((p) => p.id)).toEqual(["c", "c"]);
    // The answer to the request made before the app left arrives after the return: it is not played. The new one is.
    await act(async () => pending[0].answer(TARGET));
    expect(controller().start).not.toHaveBeenCalled();
    await act(async () => pending[1].answer(NEXT_TARGET));
    expect(controller().start).toHaveBeenCalledTimes(1);
    expect(controller().start).toHaveBeenCalledWith(NEXT_TARGET);
  });

  it("a manager object that changes with every render makes no second release and no second retune: the gate is entered once and left once", async () => {
    mockFreshManager.on = true;
    const { source, pending } = fakePlayback();
    mount(source, { startChannel: 2 });
    expect(pending.map((p) => p.id)).toEqual(["c"]);
    const again = () =>
      act(() => {
        mounted?.update(
          <LiveScreen
            kidsLock={null}
            run={RUN}
            playback={source}
            onExit={jest.fn()}
            startChannel={2}
          />,
        );
      });
    const live = () => mockAppStateManager.subs.map((sub) => sub.event).sort();
    expect(live()).toEqual(["change", "focus"]);
    app.send("background");
    // Re-renders while away: the screen subscribes again to each new manager object (which still says background); the old
    // subscriptions are removed, so there is one of each at any time and a "change" reaches the gate once.
    again();
    again();
    expect(live()).toEqual(["change", "focus"]);
    expect(controller().stop).toHaveBeenCalledTimes(1);
    expect(source.release).toHaveBeenCalledTimes(1);
    app.send("active");
    again();
    expect(pending.map((p) => p.id)).toEqual(["c", "c"]);
    // A second trip away and back works the same way.
    app.send("background");
    expect(source.release).toHaveBeenCalledTimes(2);
    app.send("active");
    expect(pending.map((p) => p.id)).toEqual(["c", "c", "c"]);
  });

  it("tunes the channel the viewer flipped to on return, not the one it opened on", async () => {
    const { source, pending } = fakePlayback();
    mount(source);
    await act(async () => pending[0].answer(TARGET));
    act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 0 }));
    act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 1 }));
    act(() => {
      jest.advanceTimersByTime(SETTLE_MS + 1);
    });
    expect(pending.map((p) => p.id)).toEqual(["a", "c"]);

    app.send("background");
    app.send("active");
    expect(pending.map((p) => p.id)).toEqual(["a", "c", "c"]);
  });

  // #123: a lineup with no channel on the air says so, in the Fire's words, rather than "Off air." (which is one channel's gap).
  it("opens on a card that says there are no channels yet when none is on the air, and tunes nothing", () => {
    const { source, pending } = fakePlayback();
    const empty = {
      days: [],
      lineup: { catalogVersion: 12, channels: [], movedNotices: [] },
      daysAt: () => [],
      describe: () => null,
    } as unknown as LineupResult;
    mount(source, { run: empty });
    const shown = JSON.stringify(mounted?.toJSON());
    expect(shown).toContain(
      "No channels on the air yet. Press Back for the guide, then Menu, then Channels.",
    );
    expect(shown).not.toContain("Off air.");
    expect(pending).toEqual([]);
  });

  it("tunes nothing when it opens while the app is already in the background, then opens its channel on return", () => {
    app = fakeAppState("background");
    const { source, pending } = fakePlayback();
    mount(source);
    expect(pending).toEqual([]);
    expect(source.release).toHaveBeenCalledTimes(1);

    app.send("active");
    expect(pending.map((p) => p.id)).toEqual(["a"]);
  });

  it("starts no player for an answer that arrives while the app is away", async () => {
    const { source, pending } = fakePlayback();
    mount(source);
    app.send("background");
    await act(async () => pending[0].answer(TARGET));
    expect(controller().start).not.toHaveBeenCalled();
  });

  it("tunes the next programme when a block ends in the foreground", async () => {
    const { source, pending } = fakePlayback();
    mount(source);
    await act(async () => pending[0].answer(TARGET));
    // Minute 10 to minute 91: item a ends at 60, the slate at 90, then item b is on the air. This is the positive
    // control for the next test: it fails if the fixture stops putting a programme on the air by minute 91.
    act(() => {
      jest.advanceTimersByTime(81 * MIN);
    });
    expect(pending.map((p) => p.id)).toEqual(["a", "b"]);
  });

  it("cuts from one programme to the next with no stand-by card while it loads (Fire `Sitting`)", async () => {
    const { source, pending } = fakePlayback();
    // Item a ends at minute 60 and b follows it. The clock sits at minute 10.
    const days = [
      dayOf(1, [
        [0, 60, "a", 0],
        [60, 120, "b", 0],
      ]),
    ];
    mount(source, {
      run: { ...RUN, days, daysAt: () => days } as LineupResult,
    });
    await act(async () => pending[0].answer(TARGET));
    act(() => controller().deps.onPlaying());
    act(() => {
      jest.advanceTimersByTime(50 * MIN + 1_000);
    });
    expect(pending.map((p) => p.id)).toEqual(["a", "b"]);
    expect(mounted?.root.findAllByType(StaticNoise)).toHaveLength(0);
    expect(mounted?.root.findAllByType(StationCard)).toHaveLength(0);
    // A cut that fails still says so.
    await act(async () => pending[1].reject());
    expect(mounted?.root.findAllByType(StationCard)).toHaveLength(1);
  });

  describe("a cut at a block's end keeps the old player until the new one plays", () => {
    // Item a ends at minute 60 and b follows it on channel 1; channel 2 has one item all day.
    const cutNow = async () => {
      const { source, pending } = fakePlayback();
      const days = [
        dayOf(1, [
          [0, 60, "a", 0],
          [60, 120, "b", 0],
        ]),
        dayOf(2, [[0, 24 * 60, "c", 0]]),
      ];
      mount(source, {
        run: { ...RUN, days, daysAt: () => days } as LineupResult,
      });
      await act(async () => pending[0].answer(TARGET));
      const old = controller();
      act(() => old.deps.onPlaying());
      act(() => {
        jest.advanceTimersByTime(50 * MIN + 1_000);
      });
      // While the next item is described there is still one player.
      expect(mockControllers).toHaveLength(1);
      await act(async () => pending[1].answer(NEXT_TARGET));
      expect(mockControllers).toHaveLength(2);
      expect(controller().start).toHaveBeenCalledWith(NEXT_TARGET);
      expect(old.stop).not.toHaveBeenCalled();
      expect(surfaces()).toHaveLength(2);
      return { old, next: controller(), pending };
    };
    const surfaces = () =>
      mounted?.root.findAllByType(KeplerVideoSurfaceView) ?? [];
    const cards = () => mounted?.root.findAllByType(StationCard) ?? [];

    it("releases the old one at the new one's first picture, and hears nothing more from it", async () => {
      const { old, next, pending } = await cutNow();
      act(() => {
        old.deps.onError("stream");
        old.deps.onPlaying();
      });
      expect(old.stop).not.toHaveBeenCalled();
      expect(pending).toHaveLength(2);
      act(() => next.deps.onPlaying());
      expect(old.stop).toHaveBeenCalledTimes(1);
      expect(next.stop).not.toHaveBeenCalled();
      expect(surfaces()).toHaveLength(1);
      expect(cards()).toHaveLength(0);
    });

    it("releases both when the new one fails", async () => {
      const { old, next } = await cutNow();
      act(() => next.deps.onError("timeout"));
      expect(old.stop).toHaveBeenCalled();
      expect(next.stop).toHaveBeenCalled();
      expect(surfaces()).toHaveLength(1);
      expect(cards()).toHaveLength(1);
    });

    it("releases the old one at once when the channel is flipped", async () => {
      const { old, next } = await cutNow();
      act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 0 }));
      act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 1 }));
      act(() => {
        jest.advanceTimersByTime(1000);
      });
      expect(old.stop).toHaveBeenCalledTimes(1);
      expect(next.stop).toHaveBeenCalled();
      expect(surfaces()).toHaveLength(1);
      expect(mockControllers).toHaveLength(2);
    });

    it("releases both before returning when the app goes to the background", async () => {
      const { old, next } = await cutNow();
      app.send("background");
      expect(old.releaseNow).toHaveBeenCalledTimes(1);
      expect(next.releaseNow).toHaveBeenCalledTimes(1);
      expect(surfaces()).toHaveLength(1);
    });
  });

  describe("the tune says the block it plays, in seconds (blocks are not minute-aligned; the guide shows minutes)", () => {
    it("traces the block's start and end seconds within the minute, its length, and the wait until the timer", async () => {
      (trace as jest.Mock).mockClear();
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(TARGET));
      const block = (trace as jest.Mock).mock.calls.filter(
        (c) => c[0] === "tune:block",
      );
      // Item a's block is minute 0 to minute 60 of the day; the clock is at minute 10.
      expect(block).toEqual([
        ["tune:block", "start", 0],
        ["tune:block", "end", 0],
        ["tune:block", "length", 3600],
        ["tune:block", "wait", 3000],
      ]);
    });
  });

  describe("first-frame and tick lines (debug builds only)", () => {
    const fields = () =>
      (traceFields as jest.Mock).mock.calls.filter(
        (c) => c[0] === "flip:first-frame",
      );
    const press = (eventType: string) => {
      act(() => mockKeyHandler?.({ eventType, eventKeyAction: 0 }));
      act(() => mockKeyHandler?.({ eventType, eventKeyAction: 1 }));
    };
    beforeEach(() => (traceFields as jest.Mock).mockClear());

    it("the corner marker is drawn in a debug build and not at all in a release build", async () => {
      const drawn = () => JSON.stringify(mounted?.toJSON());
      const release = fakePlayback();
      mount(release.source);
      await act(async () => release.pending[0].answer(TARGET));
      expect(drawn()).not.toContain("fr=");
      act(() => mounted?.unmount());
      mounted = null;
      const debug = fakePlayback();
      mount(debug.source, { onDebugResults: jest.fn() });
      await act(async () => debug.pending[0].answer(TARGET));
      expect(drawn()).toContain("fr=");
    });

    it("the marker's k is the ms since the last flip key, and -1 before any", async () => {
      const drawn = () => JSON.stringify(mounted?.toJSON());
      const { source, pending } = fakePlayback();
      mount(source, { startChannel: 2, onDebugResults: jest.fn() });
      await act(async () => pending[0].answer(TARGET));
      expect(drawn()).toContain("k=-1");
      press("up");
      act(() => {
        jest.advanceTimersByTime(300);
      });
      const m = /k=(\d+)/.exec(drawn());
      expect(m).not.toBeNull();
      expect(Number(m?.[1])).toBeGreaterThanOrEqual(200);
      expect(Number(m?.[1])).toBeLessThanOrEqual(400);
    });

    it("a release build hands the controller none of it", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(TARGET));
      const deps = controller().deps as unknown as Record<string, unknown>;
      expect(deps.onFrameSignals).toBeUndefined();
      expect(deps.tickExtras).toBeUndefined();
    });

    it("a flip tune says key to frame: the press, the tune ask, the signals and the best of them, once the player says them", async () => {
      const { source, pending } = fakePlayback();
      mount(source, { startChannel: 2, onDebugResults: jest.fn() });
      await act(async () => pending[0].answer(TARGET));
      press("up");
      act(() => {
        jest.advanceTimersByTime(SETTLE_MS + 1);
      });
      await act(async () => pending[1].answer(NEXT_TARGET));
      const ask = Date.now();
      const deps = controller().deps as unknown as {
        onFrameSignals: (s: {
          playCalledAt: number;
          playing: number | null;
          update: number | null;
          frames: number | null;
          counter: boolean;
        }) => void;
      };
      deps.onFrameSignals({
        playCalledAt: ask + 100,
        playing: ask + 900,
        update: ask + 1000,
        frames: ask + 800,
        counter: true,
      });
      expect(fields()).toHaveLength(1);
      const f = fields()[0][1] as Record<string, number>;
      // kk: the press to the tune ask (the settle), pl/pg/tu/fr: from the ask; ms: the press to the best signal (frames).
      expect(f.kk).toBeGreaterThanOrEqual(0);
      expect(f.kk).toBeLessThanOrEqual(SETTLE_MS + 1);
      // The ask was a millisecond before this test's own stamp (the settle's last tick).
      expect(f.pl).toBeGreaterThanOrEqual(100);
      expect(f.pl).toBeLessThanOrEqual(102);
      expect(f.fr).toBeGreaterThan(0);
      expect(f.fq).toBe(1);
      // The later of the playing event (900) and the decoded frame (800): the label goes with the former.
      expect(f.ms).toBe(f.kk + f.pg);
    });

    it("with no frame count the best signal is the playing event, and a tune not begun by a key has kk -1", async () => {
      const { source, pending } = fakePlayback();
      mount(source, { onDebugResults: jest.fn() });
      await act(async () => pending[0].answer(TARGET));
      const deps = controller().deps as unknown as {
        onFrameSignals: (s: Record<string, number | boolean | null>) => void;
      };
      const now = Date.now();
      deps.onFrameSignals({
        playCalledAt: now,
        playing: now + 500,
        update: now + 700,
        frames: null,
        counter: false,
      });
      const f = fields()[0][1] as Record<string, number>;
      expect(f.kk).toBe(-1);
      expect(f.fr).toBe(-1);
      expect(f.fq).toBe(0);
      expect(f.ms).toBe(f.pg);
    });

    it("a frame decoded after the playing event is the later sign, and with neither the first timeupdate is used", async () => {
      const { source, pending } = fakePlayback();
      mount(source, { onDebugResults: jest.fn() });
      await act(async () => pending[0].answer(TARGET));
      const deps = controller().deps as unknown as {
        onFrameSignals: (s: Record<string, number | boolean | null>) => void;
      };
      const now = Date.now();
      deps.onFrameSignals({
        playCalledAt: now,
        playing: now + 500,
        update: now + 700,
        frames: now + 900,
        counter: true,
      });
      deps.onFrameSignals({
        playCalledAt: now,
        playing: null,
        update: now + 700,
        frames: null,
        counter: false,
      });
      const [a, b] = fields().map((c) => c[1] as Record<string, number>);
      expect(a.ms).toBe(a.fr);
      expect(b.ms).toBe(b.tu);
    });

    it("a number typed within 5 s after a flip is not a flip tune: kk -1, not the press-to-ask of the flip", async () => {
      const { source, pending } = fakePlayback();
      mount(source, { startChannel: 2, onDebugResults: jest.fn() });
      await act(async () => pending[0].answer(TARGET));
      press("up");
      act(() => {
        jest.advanceTimersByTime(SETTLE_MS + 1);
      });
      await act(async () => pending[pending.length - 1].answer(TARGET));
      act(() => {
        jest.advanceTimersByTime(1000);
      });
      press("2");
      act(() => {
        jest.advanceTimersByTime(DIGIT_COMMIT_MS + 1);
      });
      await act(async () => pending[pending.length - 1].answer(NEXT_TARGET));
      const deps = controller().deps as unknown as {
        onFrameSignals: (s: Record<string, number | boolean | null>) => void;
      };
      const now = Date.now();
      deps.onFrameSignals({
        playCalledAt: now,
        playing: now + 100,
        update: now + 200,
        frames: null,
        counter: false,
      });
      expect((fields().at(-1)?.[1] as Record<string, number>).kk).toBe(-1);
    });

    it("a block-end retune within 5 s after a flip is not a flip tune either", async () => {
      jest.setSystemTime(DAY_START + 59 * MIN + 58_000);
      const { source, pending } = fakePlayback();
      mount(source, { startChannel: 2, onDebugResults: jest.fn() });
      await act(async () => pending[0].answer(TARGET));
      press("down");
      act(() => {
        jest.advanceTimersByTime(SETTLE_MS + 1);
      });
      await act(async () => pending[pending.length - 1].answer(TARGET));
      // Channel 1's block ends at minute 60: the retune is made by its timer, not by the flip.
      act(() => {
        jest.advanceTimersByTime(3000);
      });
      const deps = controller().deps as unknown as {
        onFrameSignals: (s: Record<string, number | boolean | null>) => void;
      };
      const now = Date.now();
      act(() =>
        deps.onFrameSignals({
          playCalledAt: now,
          playing: now + 100,
          update: now + 200,
          frames: null,
          counter: false,
        }),
      );
      const last = fields().at(-1)?.[1] as Record<string, number> | undefined;
      expect(last === undefined || last.kk === -1).toBe(true);
    });

    it("a stale tune's signals say nothing", async () => {
      const { source, pending } = fakePlayback();
      mount(source, { startChannel: 2, onDebugResults: jest.fn() });
      await act(async () => pending[0].answer(TARGET));
      press("up");
      act(() => {
        jest.advanceTimersByTime(SETTLE_MS + 1);
      });
      // The second describe is still in flight: the player token is the first tune's.
      const deps = controller().deps as unknown as {
        onFrameSignals: (s: Record<string, number | boolean | null>) => void;
      };
      deps.onFrameSignals({
        playCalledAt: 1,
        playing: 2,
        update: 3,
        frames: null,
        counter: false,
      });
      expect(fields()).toEqual([]);
    });

    it("the tick's screen fields: status (0 tuning, 1 playing, 2 card), tune number, guide open", async () => {
      const { source, pending } = fakePlayback();
      mount(source, { onDebugResults: jest.fn() });
      const deps = controller().deps as unknown as {
        tickExtras: () => Record<string, number>;
      };
      expect(deps.tickExtras()).toMatchObject({ st: 0, gd: 0 });
      await act(async () => pending[0].answer(TARGET));
      act(() => controller().deps.onPlaying());
      expect(deps.tickExtras()).toMatchObject({ st: 1, gd: 0 });
      expect(typeof deps.tickExtras().tn).toBe("number");
    });
  });

  describe("the first picture of a tune says how far it is from the schedule (play:drift)", () => {
    const drifts = () =>
      (trace as jest.Mock).mock.calls.filter((c) => c[0] === "play:drift");
    const press = (eventType: string) => {
      act(() => mockKeyHandler?.({ eventType, eventKeyAction: 0 }));
      act(() => mockKeyHandler?.({ eventType, eventKeyAction: 1 }));
    };
    // The controller hands the screen its first trusted position (`onFirstPosition`); that, not the first `playing`, is when the drift is said.
    const playedAt = async (positionMs: number, afterMs: number) => {
      (trace as jest.Mock).mockClear();
      const { source, pending } = fakePlayback();
      mount(source, { onDebugResults: jest.fn() });
      await act(async () => pending[0].answer(TARGET));
      act(() => {
        jest.advanceTimersByTime(afterMs);
      });
      act(() => controller().deps.onFirstPosition?.(positionMs));
    };

    it("a picture that lands where the tune asked, 8 s after the tune, is 8 s behind", async () => {
      // The clock is at minute 10 of the block, where the fixture's item is 15 minutes in (its in-point is 5 minutes).
      await playedAt(15 * MIN, 8_000);
      expect(drifts()).toEqual([["play:drift", "behind", 8]]);
    });

    it("a picture ahead of the schedule says ahead", async () => {
      await playedAt(15 * MIN + 5_000, 0);
      expect(drifts()).toEqual([["play:drift", "ahead", 5]]);
    });

    it("a drift that rounds to 0 s is on time, not ahead", async () => {
      await playedAt(15 * MIN, 400);
      expect(drifts()).toEqual([["play:drift", "ontime", 0]]);
    });

    it("a release build hands the controller no drift handler and no alive period", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(TARGET));
      expect(controller().deps.onFirstPosition).toBeUndefined();
      expect(
        (controller().deps as { aliveMs?: number }).aliveMs,
      ).toBeUndefined();
    });

    it("a stale player's picture (another tune has begun) says nothing", async () => {
      (trace as jest.Mock).mockClear();
      const { source, pending } = fakePlayback();
      mount(source, { startChannel: 2, onDebugResults: jest.fn() });
      await act(async () => pending[0].answer(TARGET));
      press("up");
      act(() => {
        jest.advanceTimersByTime(SETTLE_MS + 1);
      });
      act(() => controller().deps.onFirstPosition?.(15 * MIN));
      expect(drifts()).toEqual([]);
    });

    it("with no transport (a slate is on) nothing is said and nothing throws", async () => {
      const { source, pending } = fakePlayback();
      mount(source, { onDebugResults: jest.fn() });
      await act(async () => pending[0].answer(TARGET));
      // Minute 61: item a's block is over and the slate's tune has ended the transport.
      act(() => {
        jest.advanceTimersByTime(51 * MIN);
      });
      (trace as jest.Mock).mockClear();
      expect(() =>
        act(() => controller().deps.onFirstPosition?.(15 * MIN)),
      ).not.toThrow();
      expect(drifts()).toEqual([]);
    });

    it("only the tune's first landing is traced", async () => {
      await playedAt(15 * MIN, 3_000);
      act(() => controller().deps.onFirstPosition?.(15 * MIN));
      expect(drifts()).toHaveLength(1);
    });

    it("a first `playing` that has no readable position says nothing; the drift comes with the landing", async () => {
      (trace as jest.Mock).mockClear();
      const { source, pending } = fakePlayback();
      mount(source, { onDebugResults: jest.fn() });
      await act(async () => pending[0].answer(TARGET));
      controller().positionMs.mockReturnValue(null);
      act(() => controller().deps.onPlaying());
      expect(drifts()).toEqual([]);
      act(() => controller().deps.onFirstPosition?.(15 * MIN));
      expect(drifts()).toHaveLength(1);
    });

    it("a flip tune right after a seek still says its drift (the seek's mark is its own token's)", async () => {
      const { source, pending } = fakePlayback();
      mount(source, { startChannel: 2, onDebugResults: jest.fn() });
      await act(async () => pending[0].answer(TARGET));
      act(() => controller().deps.onFirstPosition?.(0));
      press("rewind");
      act(() => {
        jest.advanceTimersByTime(5000);
      });
      press("up");
      act(() => {
        jest.advanceTimersByTime(SETTLE_MS + 1);
      });
      (trace as jest.Mock).mockClear();
      await act(async () => pending[pending.length - 1].answer(TARGET));
      act(() => controller().deps.onFirstPosition?.(MIN));
      expect(drifts()).toHaveLength(1);
    });
  });

  describe("tune:block seconds are the second OF THE MINUTE (a block that does not start or end on a minute)", () => {
    const blockLines = async (specs: readonly Spec[]) => {
      (trace as jest.Mock).mockClear();
      const days = [dayOf(1, specs)];
      const run = {
        days,
        lineup: { catalogVersion: 12, channels: [], movedNotices: [] },
        daysAt: () => days,
        describe: () => null,
      } as unknown as LineupResult;
      const { source, pending } = fakePlayback();
      mount(source, { run, startChannel: 1 });
      await act(async () => pending[0].answer(TARGET));
      return (trace as jest.Mock).mock.calls
        .filter((c) => c[0] === "tune:block")
        .map((c) => [c[1], c[2]]);
    };

    it("a block from 15 s to 60 min 15 s: 15 and 15, length 3600", async () => {
      const lines = await blockLines([[0.25, 60.25, "a", 5]]);
      expect(lines.slice(0, 3)).toEqual([
        ["start", 15],
        ["end", 15],
        ["length", 3600],
      ]);
    });

    it("a block from 30 s to 60 min 45 s: 30 and 45 (they differ), length 3615", async () => {
      const lines = await blockLines([[0.5, 60.75, "a", 5]]);
      expect(lines.slice(0, 3)).toEqual([
        ["start", 30],
        ["end", 45],
        ["length", 3615],
      ]);
    });
  });

  describe("a file that ends before its block holds the ident card until the block ends (Fire's Held.Ended -> holdIdent)", () => {
    const ENDING = {
      days: [
        dayOf(1, [
          [0, 60, "a", 5],
          [60, 120, "b", 0],
        ]),
        dayOf(2, [[0, 24 * 60, "c", 0]]),
      ],
      lineup: { catalogVersion: 12, channels: [], movedNotices: [] },
      daysAt: undefined as unknown,
      describe: () => null,
    };
    const run = () =>
      ({ ...ENDING, daysAt: () => ENDING.days }) as unknown as LineupResult;
    const shown = () => JSON.stringify(mounted?.toJSON());
    const ended = () =>
      (controller().deps as unknown as { onEnded: () => void }).onEnded();
    const playing = async () => {
      const { source, pending } = fakePlayback();
      mount(source, { run: run(), startChannel: 1 });
      await act(async () => pending[0].answer(TARGET));
      act(() => controller().deps.onPlaying());
      return { source, pending };
    };
    const press = (eventType: string) => {
      act(() => mockKeyHandler?.({ eventType, eventKeyAction: 0 }));
      act(() => mockKeyHandler?.({ eventType, eventKeyAction: 1 }));
    };

    it("ended before the block's end stops the player, frees the source ONCE, leaves the reporting visit and shows the card, as a slate does", async () => {
      const leave = jest.spyOn(LiveReporting.prototype, "leave");
      const { source } = await playing();
      expect(shown()).not.toContain("GONE TO BED");
      const leaves = leave.mock.calls.length;
      act(() => ended());
      expect(controller().stop).toHaveBeenCalled();
      expect(source.release).toHaveBeenCalledTimes(1);
      expect(leave.mock.calls.length).toBe(leaves + 1);
      expect(shown()).toContain("GONE TO BED");
      // The card's banner outlasts the banner's time (Fire CardBanner).
      act(() => {
        jest.advanceTimersByTime(3 * BANNER_MS);
      });
      expect(shown()).toContain("Channel 1");
      // A second ended (the on-air state is cleared) does nothing more.
      act(() => ended());
      expect(source.release).toHaveBeenCalledTimes(1);
    });

    it("a Select banner up when the file ends gives way to the card's banner, and Select does nothing on the card", async () => {
      await playing();
      press("select");
      act(() => ended());
      expect(shown()).not.toMatch(/\bNOW\b/);
      press("select");
      expect(shown()).not.toMatch(/\bNOW\b/);
      expect(shown()).toContain("GONE TO BED");
    });

    it("the card stays until the block timer, which then tunes the next block; the source was freed once, up to that tune", async () => {
      const { pending, source } = await playing();
      act(() => ended());
      act(() => {
        jest.advanceTimersByTime(49 * MIN);
      });
      expect(shown()).toContain("GONE TO BED");
      expect(pending.map((p) => p.id)).toEqual(["a"]);
      act(() => {
        jest.advanceTimersByTime(MIN + 1_000);
      });
      expect(pending.map((p) => p.id)).toEqual(["a", "b"]);
      expect(shown()).not.toContain("GONE TO BED");
      // `release` is safe to repeat (it clears the programme, bumps the epoch, stops what is held), and here it is called once: a
      // same-channel programme tune does not release, a slate tune or a retry would.
      expect(source.release).toHaveBeenCalledTimes(1);
    });

    it("ended at or after the block's end changes nothing (the block timer is the end)", async () => {
      const { source } = await playing();
      jest.setSystemTime(DAY_START + 60 * MIN);
      const stops = controller().stop.mock.calls.length;
      act(() => ended());
      expect(controller().stop.mock.calls.length).toBe(stops);
      expect(source.release).not.toHaveBeenCalled();
      expect(shown()).not.toContain("GONE TO BED");
    });

    it("an old tune's ended, after a newer tune began, changes nothing", async () => {
      const { pending } = await playing();
      press("up");
      act(() => {
        jest.advanceTimersByTime(SETTLE_MS + 1);
      });
      expect(pending.map((p) => p.id)).toEqual(["a", "c"]);
      act(() => ended());
      expect(shown()).not.toContain("GONE TO BED");
    });

    it("a later tune clears the card", async () => {
      const { pending } = await playing();
      act(() => ended());
      expect(shown()).toContain("GONE TO BED");
      press("up");
      act(() => {
        jest.advanceTimersByTime(SETTLE_MS + 1);
      });
      expect(pending.map((p) => p.id)).toEqual(["a", "c"]);
      expect(shown()).not.toContain("GONE TO BED");
      expect(shown()).toContain("TUNING CHANNEL");
    });

    it("a viewer who is behind (paused, then the file ends) loses the Paused label, gets the card, keys do nothing on it, and the timer moves on", async () => {
      // On a real player `ended` cannot fire while the picture is paused; this case is synthetic, to pin the teardown of a behind viewer.
      const leave = jest.spyOn(LiveReporting.prototype, "leave");
      const { pending, source } = await playing();
      press("playpause");
      expect(shown()).toContain("Paused");
      const leaves = leave.mock.calls.length;
      act(() => ended());
      expect(shown()).toContain("GONE TO BED");
      expect(shown()).not.toContain("Paused");
      expect(leave.mock.calls.length).toBe(leaves + 1);
      expect(source.release).toHaveBeenCalledTimes(1);
      // The transport is gone: play/pause and the step keys are inert on the card.
      const pauses = controller().pause.mock.calls.length;
      const resumes = controller().resume.mock.calls.length;
      press("playpause");
      press("rewind");
      act(() => {
        jest.advanceTimersByTime(5000);
      });
      expect(controller().pause.mock.calls.length).toBe(pauses);
      expect(controller().resume.mock.calls.length).toBe(resumes);
      expect(pending.map((p) => p.id)).toEqual(["a"]);
      expect(shown()).toContain("GONE TO BED");
      act(() => {
        jest.advanceTimersByTime(51 * MIN);
      });
      expect(pending.map((p) => p.id)).toEqual(["a", "b"]);
    });
  });

  describe("a paused picture's own keys (Fire v1.0.0 overlayCommand and transportCommand, `scrubbing`)", () => {
    const press = (eventType: string) => {
      act(() => mockKeyHandler?.({ eventType, eventKeyAction: 0 }));
      act(() => mockKeyHandler?.({ eventType, eventKeyAction: 1 }));
    };
    const shown = () => JSON.stringify(mounted?.toJSON());
    const settle = () =>
      act(() => {
        jest.advanceTimersByTime(5000);
      });
    const playing = async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(TARGET));
      act(() => controller().deps.onPlaying());
      return { source, pending };
    };

    it("transport keys do nothing while a flip's number is still moving (Fire `routeTransport`)", async () => {
      const { pending } = await playing();
      const { setMediaControlTarget } = jest.requireMock(
        "./player/w3cPlatform",
      ) as { setMediaControlTarget: jest.Mock };
      const media = setMediaControlTarget.mock.calls.at(-1)?.[0].handler as {
        handlePause: () => Promise<void>;
      };
      press("down");
      // The platform's own media controls first, so no key's echo gate is up.
      await act(async () => {
        await media.handlePause();
      });
      expect(controller().pause).not.toHaveBeenCalled();
      for (const key of ["playpause", "pause", "rewind", "fastforward"]) {
        press(key);
      }
      expect(controller().pause).not.toHaveBeenCalled();
      expect(shown()).not.toContain("Paused");
      expect(shown()).not.toContain("behind");
      await act(async () => {
        jest.advanceTimersByTime(5000);
      });
      // Only the flip's tune was asked for, no seek.
      expect(pending).toHaveLength(2);
    });

    it("a seek turns the strip's arc, which goes with the words when their time is up (Fire `visible`)", async () => {
      const { pending } = await playing();
      expect(shown()).not.toContain("Seeking");
      press("rewind");
      act(() => {
        jest.advanceTimersByTime(1500);
      });
      expect(shown()).toContain("Seeking");
      settle();
      expect(shown()).not.toContain("Seeking");
      await act(async () => pending[1].answer(TARGET));
      act(() => controller().deps.onPlaying());
      expect(shown()).not.toContain("Seeking");
    });

    it("a seek's arc goes when its picture is up, inside the strip's time", async () => {
      const { pending } = await playing();
      press("rewind");
      act(() => {
        jest.advanceTimersByTime(1500);
      });
      expect(shown()).toContain("Seeking");
      await act(async () => pending[1].answer(TARGET));
      act(() => controller().deps.onPlaying());
      expect(shown()).not.toContain("Seeking");
    });

    describe("a paused picture that fails (Fire heldBroken, #755)", () => {
      const broken = async (kind: "stream" | "timeout" = "stream") => {
        const { pending } = await playing();
        press("playpause");
        act(() => controller().deps.onError(kind));
        return { pending };
      };
      const wait = (ms: number) =>
        act(async () => {
          jest.advanceTimersByTime(ms);
        });

      it("keeps Paused with no card and tunes nothing; Play tunes the place", async () => {
        const { pending } = await broken();
        expect(shown()).not.toContain("TECHNICAL DIFFICULTIES");
        expect(shown()).toContain("Paused");
        await wait(60_000);
        expect(pending).toHaveLength(1);
        const resumes = controller().resume.mock.calls.length;
        press("playpause");
        expect(pending).toHaveLength(2);
        expect(controller().resume.mock.calls.length).toBe(resumes);
        // The place it was paused at, not where the clock has got to.
        expect(pending[1].offsetMs).toBe(pending[0].offsetMs);
        await act(async () => pending[1].answer(TARGET));
        act(() => controller().deps.onPlaying());
        // It is playing again: choosing its channel restarts nothing.
        press("1");
        await wait(5000);
        expect(pending).toHaveLength(2);
      });

      it("a retune of it that fails before its picture gets the card", async () => {
        const { pending } = await broken();
        press("playpause");
        press("playpause");
        await act(async () => pending[1].answer(TARGET));
        act(() => controller().deps.onError("timeout"));
        expect(shown()).toContain("TECHNICAL DIFFICULTIES");
      });

      it("a paused tune with no picture whose copy fails falls back and comes up paused", async () => {
        const { source, pending } = fakePlayback();
        mount(source);
        await act(async () =>
          pending[0].answer({
            kind: "hlsMse",
            tag: "copy",
            route: "stream",
            pin: "src00002",
          } as unknown as PlaybackTarget),
        );
        press("playpause");
        act(() => controller().deps.onError("stream"));
        await act(async () => pending[1].answer(TARGET));
        const pauses = controller().pause.mock.calls.length;
        act(() => controller().deps.onPlaying());
        expect(controller().pause.mock.calls.length).toBe(pauses + 1);
      });

      it("choosing its channel again while it is held tunes it", async () => {
        const { pending } = await broken();
        press("1");
        await wait(5000);
        expect(pending).toHaveLength(2);
      });

      it("with the retry taken and the block over, Play tunes what is on now", async () => {
        const { pending } = await playing();
        act(() => controller().deps.onError("stream"));
        await act(async () => pending[1].answer(TARGET));
        act(() => controller().deps.onPlaying());
        press("playpause");
        act(() => controller().deps.onError("stream"));
        await wait(2 * 60 * MIN);
        press("playpause");
        expect(pending).toHaveLength(3);
        expect(shown()).not.toContain("TECHNICAL DIFFICULTIES");
      });

      it("a failing copy stream takes its fallback first, and holds if that fails too", async () => {
        const { source, pending } = fakePlayback();
        mount(source);
        await act(async () =>
          pending[0].answer({
            kind: "hlsMse",
            tag: "copy",
            route: "stream",
            pin: "src00002",
          } as unknown as PlaybackTarget),
        );
        act(() => controller().deps.onPlaying());
        press("playpause");
        act(() => controller().deps.onError("stream"));
        expect(pending).toHaveLength(2);
        await act(async () => pending[1].answer(TARGET));
        act(() => controller().deps.onPlaying());
        act(() => controller().deps.onError("stream"));
        expect(pending).toHaveLength(2);
        expect(shown()).toContain("Paused");
        expect(shown()).not.toContain("TECHNICAL DIFFICULTIES");
      });

      it("a paused seek in the same player that times out is held, not tuned again, and keeps its frozen frame (#821)", async () => {
        const { source, pending } = await playing();
        controller().seek.mockReturnValue(true);
        press("playpause");
        press("rewind");
        await wait(5000);
        const stops = controller().stop.mock.calls.length;
        act(() => controller().deps.onError("timeout"));
        expect(shown()).toContain("Paused");
        expect(shown()).not.toContain("TECHNICAL DIFFICULTIES");
        expect(pending).toHaveLength(1);
        expect(controller().stop.mock.calls.length).toBe(stops);
        expect(source.release).not.toHaveBeenCalled();
        // The stalled player starts nothing by itself, whatever it says afterwards: a focus event pauses it again.
        const pauses = controller().pause.mock.calls.length;
        act(() => {
          controller().deps.onSeeked?.();
          controller().deps.onAudioFocus("paused");
          controller().deps.onAudioFocus("granted");
        });
        expect(controller().pause.mock.calls.length).toBe(pauses + 2);
        expect(pending).toHaveLength(1);
        expect(shown()).toContain("Paused");
        expect(controller().stop.mock.calls.length).toBe(stops);
        // Play drops it and tunes the place anew; it is not sought again.
        const seeks = controller().seek.mock.calls.length;
        press("playpause");
        expect(controller().stop.mock.calls.length).toBe(stops + 1);
        expect(pending).toHaveLength(2);
        expect(controller().seek.mock.calls.length).toBe(seeks);
      });

      it("a seek that times out while the audio focus is away tunes nothing until the focus is back (#821)", async () => {
        const { pending } = await playing();
        controller().seek.mockReturnValue(true);
        press("rewind");
        await wait(5000);
        act(() => controller().deps.onAudioFocus("paused"));
        act(() => controller().deps.onError("timeout"));
        expect(pending).toHaveLength(1);
        act(() => controller().deps.onAudioFocus("granted"));
        expect(pending).toHaveLength(2);
      });

      it("a held player that loses the audio focus is dropped, and stays held (#821)", async () => {
        const { source, pending } = await playing();
        controller().seek.mockReturnValue(true);
        press("playpause");
        press("rewind");
        await wait(5000);
        act(() => controller().deps.onError("timeout"));
        const stops = controller().stop.mock.calls.length;
        act(() => controller().deps.onAudioFocus("lost"));
        expect(controller().stop.mock.calls.length).toBe(stops + 1);
        expect(source.release).toHaveBeenCalledTimes(1);
        expect(shown()).toContain("Paused");
        expect(pending).toHaveLength(1);
      });

      it("a picture playing behind that fails is tuned again at its place, once", async () => {
        const { pending } = await playing();
        press("playpause");
        await wait(30_000);
        press("playpause");
        await wait(10_000);
        act(() => controller().deps.onError("stream"));
        expect(pending).toHaveLength(2);
        // 30 s behind: where it had played to, not where the clock has got to.
        expect(pending[1].offsetMs).toBe(
          (pending[0].offsetMs as number) + 10_000,
        );
        expect(shown()).not.toContain("TECHNICAL DIFFICULTIES");
        await act(async () => pending[1].answer(TARGET));
        act(() => controller().deps.onPlaying());
        act(() => controller().deps.onError("stream"));
        expect(pending).toHaveLength(2);
        expect(shown()).toContain("TECHNICAL DIFFICULTIES");
      });

      it("a step still pending when the player fails is folded into the place", async () => {
        const { pending } = await playing();
        press("playpause");
        press("rewind");
        act(() => controller().deps.onError("stream"));
        press("playpause");
        expect(pending[1].offsetMs).toBeLessThan(pending[0].offsetMs as number);
      });

      it("Play on it takes the strip down until the picture, with no Seeking arc", async () => {
        const { pending } = await broken();
        press("rewind");
        await wait(5000);
        press("playpause");
        expect(shown()).not.toContain("Seeking");
        expect(shown()).not.toContain("behind");
        await act(async () => pending[1].answer(TARGET));
        act(() => controller().deps.onPlaying());
        await wait(1000);
        expect(shown()).toContain("behind");
      });

      it("a paused tune with no picture whose stream fails is retried at live, and plays", async () => {
        const { source, pending } = fakePlayback();
        mount(source);
        await act(async () => pending[0].answer(TARGET));
        press("playpause");
        act(() => controller().deps.onError("stream"));
        expect(pending).toHaveLength(2);
        await act(async () => pending[1].answer(TARGET));
        const pauses = controller().pause.mock.calls.length;
        act(() => controller().deps.onPlaying());
        expect(controller().pause.mock.calls.length).toBe(pauses);
      });

      it.each(["rejects", "finds nothing"])(
        "holds too when the fallback's describe %s",
        async (how) => {
          const { source, pending } = fakePlayback();
          mount(source);
          await act(async () =>
            pending[0].answer({
              kind: "hlsMse",
              tag: "copy",
              route: "stream",
              pin: "src00002",
            } as unknown as PlaybackTarget),
          );
          act(() => controller().deps.onPlaying());
          press("playpause");
          act(() => controller().deps.onError("stream"));
          await act(async () => {
            if (how === "rejects") pending[1].reject();
            else
              pending[1].answer({
                kind: "none",
                reason: "NotAvailable",
              } as never);
          });
          expect(shown()).toContain("Paused");
          expect(shown()).not.toContain("TECHNICAL DIFFICULTIES");
          press("playpause");
          expect(pending).toHaveLength(3);
        },
      );

      it("a step moves the place and tunes nothing; a step still pending at Play is folded in, with one tune", async () => {
        const { pending } = await broken("timeout");
        press("rewind");
        await wait(5000);
        expect(pending).toHaveLength(1);
        expect(shown()).toContain("Paused,");
        press("rewind");
        press("playpause");
        await wait(5000);
        expect(pending).toHaveLength(2);
        expect(pending[1].offsetMs).toBeLessThan(pending[0].offsetMs as number);
      });

      it("steps ahead that reach live stay paused and tune nothing", async () => {
        const { pending } = await broken();
        press("rewind");
        await wait(5000);
        for (let i = 0; i < 5; i++) press("fastforward");
        await wait(5000);
        expect(pending).toHaveLength(1);
        expect(shown()).toContain("Paused");
      });

      it("with the block's retry taken, Play gives the programme up", async () => {
        const { pending } = await playing();
        act(() => controller().deps.onError("stream"));
        await act(async () => pending[1].answer(TARGET));
        act(() => controller().deps.onPlaying());
        press("playpause");
        act(() => controller().deps.onError("stream"));
        press("playpause");
        expect(pending).toHaveLength(2);
        expect(shown()).toContain("TECHNICAL DIFFICULTIES");
      });

      it("a tune that never showed a picture still gets the card", async () => {
        const { source, pending } = fakePlayback();
        mount(source);
        await act(async () => pending[0].answer(TARGET));
        press("playpause");
        act(() => controller().deps.onError("timeout"));
        expect(shown()).toContain("TECHNICAL DIFFICULTIES");
        expect(shown()).not.toContain("Paused");
      });
    });

    it("a player that fails for good takes the strip with it: no Paused over the card", async () => {
      await playing();
      act(() => controller().deps.onError("timeout"));
      expect(shown()).toContain("TECHNICAL DIFFICULTIES");
      expect(shown()).not.toContain("Paused");
    });

    it("OK plays a paused picture, and shows no banner of its own", async () => {
      await playing();
      press("playpause");
      expect(shown()).toContain("Paused");
      const resumes = controller().resume.mock.calls.length;
      press("select");
      expect(controller().resume.mock.calls.length).toBe(resumes + 1);
    });

    it("the Paused line sits at the top left, inside the safe area (Fire's transport strip), never along the bottom with the overlay and captions", async () => {
      await playing();
      press("playpause");
      const strip = mounted?.root.find(
        (n) =>
          (n.type as unknown) === "View" &&
          n.props.testID === "transport-strip",
      );
      expect(shown()).toContain("Paused");
      const style = flatStyle(strip?.props.style);
      expect(style.position).toBe("absolute");
      expect(style.top).toBeGreaterThanOrEqual(0);
      expect(style.left).toBeGreaterThanOrEqual(0);
      expect(style.bottom).toBeUndefined();
      expect(style.right).toBeUndefined();
    });

    it("OK on a picture that is not paused is the banner, as before", async () => {
      await playing();
      const resumes = controller().resume.mock.calls.length;
      press("select");
      expect(controller().resume.mock.calls.length).toBe(resumes);
    });

    it("Left and Right step a paused picture back and ahead, as the rewind and fast-forward keys do", async () => {
      for (const [dpad, media] of [
        ["left", "rewind"],
        ["right", "fastforward"],
      ] as const) {
        const viaMedia = await playing();
        press("playpause");
        press(media);
        settle();
        const expected = viaMedia.pending.length;
        act(() => mounted?.unmount());
        mockGuideProps = null;
        const viaDpad = await playing();
        press("playpause");
        press(dpad);
        settle();
        expect(viaDpad.pending.length).toBe(expected);
        expect(expected).toBeGreaterThan(1);
        act(() => mounted?.unmount());
      }
    });

    it("Left and Right do nothing on a picture that is not paused", async () => {
      const { pending } = await playing();
      press("left");
      press("right");
      settle();
      expect(pending).toHaveLength(1);
    });
  });

  describe("the block's end is traced, so a late switch can be told apart (stick run: 15-20 s after the boundary)", () => {
    const blockEnds = () =>
      (trace as jest.Mock).mock.calls.filter((c) => c[0] === "block:end");
    const press = (eventType: string) => {
      act(() => mockKeyHandler?.({ eventType, eventKeyAction: 0 }));
      act(() => mockKeyHandler?.({ eventType, eventKeyAction: 1 }));
    };
    beforeEach(() => (trace as jest.Mock).mockClear());

    it("the timer's firing is traced with how many whole seconds after the block's end it ran (0 on time)", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(TARGET));
      act(() => {
        jest.advanceTimersByTime(50 * MIN);
      });
      expect(blockEnds()).toEqual([["block:end", "go", 0]]);
    });

    it("a viewer who is behind is traced as staying put, the catch-up being the transport's", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(TARGET));
      act(() => controller().deps.onPlaying());
      press("pause");
      act(() => {
        jest.advanceTimersByTime(50 * MIN);
      });
      expect(blockEnds()).toEqual([["block:end", "behind", 0]]);
      expect(pending.map((p) => p.id)).toEqual(["a"]);
    });
  });

  describe("what shows while the channel changes follows the viewer's choice (S4)", () => {
    const hasNoise = (tree: ReactTestRenderer) =>
      tree.root.findAllByType(StaticNoise).length > 0;
    const tuning = (tree: ReactTestRenderer) =>
      JSON.stringify(tree.toJSON()).includes("TUNING CHANNEL");
    let back: () => boolean = () => false;
    beforeEach(() => {
      jest
        .spyOn(BackHandler, "addEventListener")
        .mockImplementation((_event, handler) => {
          back = handler as () => boolean;
          return { remove: jest.fn() } as unknown as ReturnType<
            typeof BackHandler.addEventListener
          >;
        });
    });
    // A static chosen, the screen mounted and still asking for its first tune (the loading state).
    async function chosen(stored: string | null) {
      const pending = fakePlayback();
      let tree!: ReactTestRenderer;
      await act(async () => {
        tree = create(
          withChannelChange(
            <LiveScreen
              kidsLock={null}
              run={RUN}
              playback={pending.source}
              onExit={jest.fn()}
            />,
            stored,
          ),
        );
      });
      return { tree, ...pending };
    }

    it("the stand-by card (the default) shows the Tuning card, and the static shows noise instead and not the card", async () => {
      for (const [stored, noise] of [
        [null, false],
        ["snow", true],
      ] as const) {
        const { tree } = await chosen(stored);
        expect(hasNoise(tree)).toBe(noise);
        expect(tuning(tree)).toBe(!noise);
        act(() => tree.unmount());
      }
    });

    it("says once, and only when, it stops standing by (the cheer held over it lifts)", async () => {
      const pending = fakePlayback();
      const onPicture = jest.fn();
      let tree!: ReactTestRenderer;
      await act(async () => {
        tree = create(
          withChannelChange(
            <LiveScreen
              kidsLock={null}
              run={RUN}
              playback={pending.source}
              onExit={jest.fn()}
              onPicture={onPicture}
            />,
            null,
          ),
        );
      });
      expect(onPicture).not.toHaveBeenCalled();
      await act(async () => pending.pending[0].answer(TARGET));
      act(() => controller().deps.onPlaying());
      expect(onPicture).toHaveBeenCalledTimes(1);
      act(() => tree.unmount());
    });

    it("the static is gone once the picture plays", async () => {
      const { tree, pending } = await chosen("snow");
      expect(hasNoise(tree)).toBe(true);
      await act(async () => pending[0].answer(TARGET));
      act(() => controller().deps.onPlaying());
      expect(hasNoise(tree)).toBe(false);
      expect(tuning(tree)).toBe(false);
      act(() => tree.unmount());
    });

    it("the static is absent in the card state (nothing to play), where the card says so", async () => {
      const { tree, pending } = await chosen("snow");
      await act(async () =>
        pending[0].answer({ kind: "none", reason: "noSession" } as never),
      );
      expect(hasNoise(tree)).toBe(false);
      expect(JSON.stringify(tree.toJSON())).toContain("isn't available");
      act(() => tree.unmount());
    });

    it("the static keeps to the picture's corner while the guide is up (#804, Fire `StationGround`)", async () => {
      const { tree } = await chosen("snow");
      expect(hasNoise(tree)).toBe(true);
      act(() => {
        back();
      });
      expect(mockGuideProps).not.toBeNull();
      expect(hasNoise(tree)).toBe(true);
      const noise = tree.root.findByType(StaticNoise);
      expect(noise.props.size).toEqual(hole());
      expect(flatStyle(hostAbove(noise).props.style)).toMatchObject(hole());
      act(() => tree.unmount());
    });

    // The guide's picture rectangle, and the nearest drawn View around a node.
    const hole = () => {
      const { width, height } = Dimensions.get("window");
      return pictureRect(width, safeInsets(width, height, "safe"));
    };
    const hostAbove = (node: ReactTestInstance) => {
      let up = node.parent!;
      while ((up.type as unknown) !== "View") up = up.parent!;
      return up;
    };

    it.each([
      [
        "nothing to play",
        "isn't available",
        async ({ pending }: Awaited<ReturnType<typeof chosen>>) => {
          act(() => void back());
          await act(async () =>
            pending[0].answer({ kind: "none", reason: "noSession" } as never),
          );
        },
      ],
      [
        "audio lost",
        "Another app took the sound.",
        async ({ pending }: Awaited<ReturnType<typeof chosen>>) => {
          await act(async () => pending[0].answer(TARGET));
          act(() => controller().deps.onPlaying());
          act(() => void back());
          act(() => controller().deps.onAudioFocus("lost"));
        },
      ],
      [
        "locked",
        "Not available in Family Mode.",
        async ({ tree, source }: Awaited<ReturnType<typeof chosen>>) => {
          act(() => void back());
          await act(async () =>
            tree.update(
              withChannelChange(
                <LiveScreen
                  kidsLock={{ enabled: true, cap: "kids", pinSet: true }}
                  run={RUN}
                  playback={source}
                  onExit={jest.fn()}
                />,
                null,
              ),
            ),
          );
        },
      ],
    ])(
      "with the guide up, the text-only card for %s stands in the picture's corner",
      async (_name, words, reach) => {
        const screen = await chosen(null);
        await reach(screen);
        const [panel] = screen.tree.root.findAll(
          (n) => (n.type as unknown) === "View" && n.props.role === "alert",
        );
        expect(JSON.stringify(screen.tree.toJSON())).toContain(words);
        const style = flatStyle(hostAbove(panel).props.style);
        expect(style).toMatchObject(hole());
        expect(style.right).toBeUndefined();
        expect(style.bottom).toBeUndefined();
        act(() => screen.tree.unmount());
      },
    );

    it("the stand-by card of a tune keeps to the corner too", async () => {
      const { tree } = await chosen("card");
      act(() => {
        back();
      });
      const card = tree.root.find(
        (n) =>
          (n.type as unknown) === "View" && n.props.testID === "station-card",
      );
      const style = flatStyle(card.props.style);
      expect(style.width).toBeGreaterThan(0);
      expect(style.left).toBeGreaterThan(0);
      act(() => tree.unmount());
    });

    it("a tile that cannot be decoded falls back to the stand-by card, and the static does not come back for the run", async () => {
      const { tree } = await chosen("snow");
      const first = tree.root.findByType(StaticNoise).findAllByType(Image)[0];
      act(() => first.props.onError());
      expect(hasNoise(tree)).toBe(false);
      expect(tuning(tree)).toBe(true);
      act(() => tree.unmount());
    });
  });

  describe("what the live screen draws over the picture is always Dark (S2b: Fire's live banner always uses Dark)", () => {
    const dark = GUIDE_COLORS.dark;
    const allowed = new Set<string>([
      ...(Object.values(dark).filter((v) => typeof v === "string") as string[]),
      // The live chrome's ground and what is drawn on it (Fire's `chromeSurface` and The set's night tokens).
      withAlpha(SET_COLORS.dark.panel, 0.92),
      SET_COLORS.dark.panel,
      SET_COLORS.dark.seam,
      SET_COLORS.dark.textSecondary,
      SET_COLORS.dark.jadeProgress,
      SET_COLORS.dark.coralPilot,
      SET_COLORS.dark.focusFill,
      SET_COLORS.dark.focusAmber,
      "#000000",
      "transparent",
      // The station card's ground in the guide's corner (Fire's, not the guide's): its edge colour, behind the lift.
      STAN_GROUND.edge,
      // The full card's slate: the chassis, the tube's glass, the sign-off's clock and the status line.
      SET_COLORS.dark.chassis,
      SET_COLORS.dark.tubeGlass,
      SET_COLORS.dark.textPrimary,
      SET_COLORS.dark.statusAmber,
    ]);
    const drawn = (tree: ReactTestRenderer) =>
      [
        ...JSON.stringify(tree.toJSON()).matchAll(
          /"(?:color|backgroundColor|borderColor|borderTopColor|tintColor|shadowColor)":"([^"]+)"/g,
        ),
      ].map((m) => m[1]);
    const textColour = (tree: ReactTestRenderer, text: string) =>
      flatStyle(
        tree.root.find(
          (n) =>
            (n.type as unknown) === "Text" &&
            [n.props.children].flat(Infinity).join("") === text,
        ).props.style,
      ).color;
    async function open(stored: string | null, answer?: unknown) {
      const { source, pending } = fakePlayback();
      let tree!: ReactTestRenderer;
      await act(async () => {
        tree = create(
          withTheme(
            <LiveScreen
              kidsLock={null}
              run={RUN}
              playback={source}
              onExit={jest.fn()}
            />,
            stored,
          ),
        );
      });
      if (answer !== undefined) {
        await act(async () => pending[0].answer(answer as never));
      }
      return tree;
    }

    it("the Tuning card and the channel banner are Fire's Dark tokens, in the Dark and in the Light appearance alike", async () => {
      for (const stored of [null, "light"]) {
        const tree = await open(stored);
        expect(textColour(tree, "TUNING CHANNEL 1")).toBe(
          SET_COLORS.dark.statusAmber,
        );
        const banner = strip(tree);
        expect(flatStyle(banner.props.style).backgroundColor).toBe(
          withAlpha(SET_COLORS.dark.panel, 0.92),
        );
        expect(
          banner.findAllByProps({ testID: "chrome-rim" }),
        ).not.toHaveLength(0);
        const colours = drawn(tree);
        expect(colours).toContain(SET_COLORS.dark.coralPilot);
        expect(colours.filter((c) => !allowed.has(c))).toEqual([]);
        act(() => tree.unmount());
      }
    });

    it("the card of a tune that cannot play is the Dark card with the primary text, in both appearances", async () => {
      for (const stored of [null, "light"]) {
        const tree = await open(stored, { kind: "none", reason: "noSession" });
        const colours = drawn(tree);
        expect(colours).toContain(withAlpha(SET_COLORS.dark.panel, 0.92));
        expect(colours.filter((c) => !allowed.has(c))).toEqual([]);
        act(() => tree.unmount());
      }
    });

    it("the banner's number is the secondary text, its label the coral and its title the primary text (Fire's CableBanner)", async () => {
      const tree = await open("light");
      const style = (needle: RegExp) =>
        flatStyle(
          tree.root.find(
            (n) =>
              (n.type as unknown) === "Text" &&
              needle.test([n.props.children].flat(Infinity).join("")),
          ).props.style,
        );
      expect(style(/^\d+$/).color).toBe(SET_COLORS.dark.textSecondary);
      expect(style(/^TUNING IN$/).color).toBe(SET_COLORS.dark.coralPilot);
      act(() => tree.unmount());
    });
  });

  describe("the channel banner keeps to the safe area of the viewer's screen fit (S3b)", () => {
    it("sits the banner at the side and bottom margins of the fit (5% by default, 1.5% on Edge)", async () => {
      for (const [stored, share] of FIT_CASES) {
        const { source } = fakePlayback();
        let tree!: ReactTestRenderer;
        await act(async () => {
          tree = create(
            withFit(
              <LiveScreen
                kidsLock={null}
                run={RUN}
                playback={source}
                onExit={jest.fn()}
              />,
              stored,
            ),
          );
        });
        const banner = strip(tree);
        const style = flatStyle(banner.props.style);
        const [side, edge] = marginsAt(share);
        expect([style.left, style.right]).toEqual([side, side]);
        expect(style.bottom).toBe(edge);
        act(() => tree.unmount());
      }
    });
  });

  describe("the banner's title is the series name for an episode of a known series (Fire's titleOf)", () => {
    const info = (over: Record<string, unknown>) => ({
      title: "Pilot",
      seriesName: null,
      kind: "Episode",
      seasonNumber: 1,
      episodeNumber: 1,
      productionYear: null,
      runtimeMs: null,
      ...over,
    });
    const titled = (a: unknown, c: unknown) =>
      ({
        days: DAYS,
        lineup: { catalogVersion: 12, channels: [], movedNotices: [] },
        daysAt: () => DAYS,
        describe: (id: string) => (id === "a" ? a : id === "c" ? c : null),
      }) as unknown as LineupResult;
    const shown = () => JSON.stringify(mounted?.toJSON());

    it("the banner's lines are in order: name, series title, episode line, slot and minutes (a swap or a merge would fail)", () => {
      const { source } = fakePlayback();
      mount(source, {
        run: titled(
          info({ seriesName: "The Show", seasonNumber: 2, episodeNumber: 5 }),
          null,
        ),
      });
      const lines = mounted!.root
        .findAllByType(Text)
        .map((t) => [t.props.children].flat().join(""));
      const at = (needle: string) =>
        lines.findIndex((l) => l === needle || l.includes(needle));
      const order = [
        at("Channel 1"),
        lines.lastIndexOf("The Show"),
        lines.findIndex((l) => l === "S2 E5 · Pilot"),
        at("min left"),
      ];
      expect(order.every((i) => i >= 0)).toBe(true);
      expect([...order].sort((a, b) => a - b)).toEqual(order);
      // The series name is the title node itself, not only a part of the episode line.
      expect(lines).toContain("The Show");
      expect(lines).not.toContain("Pilot");
    });

    it("an episode of a known series shows the series name as its title and its own title and numbers on a line of its own", () => {
      const { source } = fakePlayback();
      mount(source, {
        run: titled(
          info({ seriesName: "The Show", seasonNumber: 2, episodeNumber: 5 }),
          info({ kind: "Movie" }),
        ),
      });
      expect(shown()).toContain("The Show");
      expect(shown()).toContain("S2 E5 · Pilot");
    });

    it("an episode with no known series, and a movie, show their own title", () => {
      const { source } = fakePlayback();
      mount(source, {
        run: titled(
          info({ title: "Lone Episode" }),
          info({ title: "A Movie", kind: "Movie", seriesName: "Not Shown" }),
        ),
      });
      expect(shown()).toContain("Lone Episode");
      act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 0 }));
      act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 1 }));
      // The flip in hand shows the channel alone; its programme comes with the tune.
      expect(shown()).not.toContain("A Movie");
      act(() => jest.advanceTimersByTime(SETTLE_MS + 1));
      expect(shown()).toContain("A Movie");
      expect(shown()).not.toContain("Not Shown");
    });

    it("a film shows its production year where an episode line would be", () => {
      const { source } = fakePlayback();
      mount(source, {
        run: titled(
          info({ title: "A Film", kind: "Movie", productionYear: 1987 }),
          null,
        ),
      });
      const lines = mounted!.root
        .findAllByType(Text)
        .map((t) => [t.props.children].flat().join(""));
      expect(lines).toContain("1987");
    });

    it("tells the Info panel a film's year line from an episode's line", async () => {
      for (const [kind, filmYear] of [
        ["Movie", true],
        ["Episode", undefined],
      ] as const) {
        const { source, pending } = fakePlayback();
        mount(source, {
          run: titled(info({ kind, productionYear: 1987 }), null),
        });
        await act(async () => pending[0].answer(TARGET));
        act(() => controller().deps.onPlaying());
        act(() => mockKeyHandler?.({ eventType: "info", eventKeyAction: 0 }));
        expect(mounted!.root.findByType(InfoPanel).props.banner.filmYear).toBe(
          filmYear,
        );
        act(() => mounted?.unmount());
      }
    });

    it("a flip that settles back where it started shows the programme's banner again", () => {
      const { source } = fakePlayback();
      mount(source, {
        run: titled(info({ title: "Lone Episode" }), info({ kind: "Movie" })),
      });
      const banner = () =>
        mounted!.root
          .findByType(TuneBanner)
          .findAllByType(Text)
          .map((t) => [t.props.children].flat().join(""));
      for (const eventType of ["up", "down"]) {
        act(() => mockKeyHandler?.({ eventType, eventKeyAction: 0 }));
        act(() => mockKeyHandler?.({ eventType, eventKeyAction: 1 }));
      }
      expect(banner()).not.toContain("Lone Episode");
      act(() => jest.advanceTimersByTime(SETTLE_MS + 1));
      expect(banner()).toContain("Lone Episode");
    });

    it("the switch off (bannerSeriesTitle: false) shows the item's own title, as before", () => {
      const { source } = fakePlayback();
      mount(source, {
        bannerSeriesTitle: false,
        run: titled(info({ seriesName: "The Show" }), null),
      });
      expect(shown()).toContain("Pilot");
      expect(shown()).not.toContain("The Show");
      // The earlier banner: the title is the episode's own and there is no episode line.
      expect(shown()).not.toContain("S1 E1");
    });
  });

  describe("the banner's second line: the slot and the minutes left (Fire's CableBanner meta line)", () => {
    const shown = () => JSON.stringify(mounted?.toJSON());

    it("shows the programme's slot and the minutes left, as the Fire's banner writes a slot (no weekday)", () => {
      const { source } = fakePlayback();
      mount(source);
      // The clock is at minute 10 of item a's block (minute 0 to 60).
      expect(shown()).toContain(
        `${slotOf(DAY_START, DAY_START + 60 * MIN)} · 10 min in · 50 min left`,
      );
      expect(shown()).toContain(" – ");
    });

    it("the slot switch off (bannerSlotLikeFire: false) shows the earlier slot", () => {
      const { source } = fakePlayback();
      mount(source, { bannerSlotLikeFire: false });
      expect(shown()).toContain(
        `${formatRange(DAY_START, DAY_START + 60 * MIN)} · 10 min in · 50 min left`,
      );
    });

    it("shows no such line on a slate", () => {
      jest.setSystemTime(DAY_START + 70 * MIN);
      const { source } = fakePlayback();
      mount(source);
      expect(shown()).toContain("Channel 1");
      expect(shown()).not.toContain("min left");
    });

    it("the switch off (bannerTimeLine: false) shows none, as before", () => {
      const { source } = fakePlayback();
      mount(source, { bannerTimeLine: false });
      expect(shown()).toContain("Channel 1");
      expect(shown()).not.toContain("min left");
    });
  });

  describe("a programme that starts on its own shows the banner when its picture plays (Fire's Now banner)", () => {
    // Channel 1: item a to minute 60, a slate to 90, item b after. The clock starts at minute 10.
    const toBlockStart = async (
      target: PlaybackTarget = TARGET,
      over: Partial<LiveScreenProps> = {},
      answer = true,
    ) => {
      const { source, pending } = fakePlayback();
      mount(source, over);
      await act(async () => pending[0].answer(TARGET));
      act(() => controller().deps.onPlaying());
      // Just after minute 90, when item b's block starts (its describe has a 20 s deadline).
      act(() => {
        jest.advanceTimersByTime(80 * MIN + 5_000);
      });
      expect(pending.map((p) => p.id)).toEqual(["a", "b"]);
      if (answer) await act(async () => pending[1].answer(target));
      return { source, pending };
    };
    const shown = () => JSON.stringify(mounted?.toJSON());
    const STREAM = {
      kind: "hlsMse",
      tag: "copy",
      route: "stream",
      pin: "src00002",
      sessionKey: 7,
    } as unknown as PlaybackTarget;
    const press = (eventType: string) => {
      act(() => mockKeyHandler?.({ eventType, eventKeyAction: 0 }));
      act(() => mockKeyHandler?.({ eventType, eventKeyAction: 1 }));
    };

    it("the tune says TUNING IN until the picture plays, then NOW; a cut at the block's start says NOW (Fire showWatching)", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      expect(shown()).toContain("TUNING IN");
      await act(async () => pending[0].answer(TARGET));
      act(() => controller().deps.onPlaying());
      expect(shown()).toContain("NOW");
      expect(shown()).not.toContain("TUNING IN");
      act(() => {
        jest.advanceTimersByTime(80 * MIN + 5_000);
      });
      await act(async () => pending[1].answer(TARGET));
      act(() => controller().deps.onPlaying());
      expect(shown()).toContain("NOW");
      expect(shown()).not.toContain("TUNING IN");
    });

    it("shows it once the picture plays, for the banner's time, not before", async () => {
      await toBlockStart();
      // The first tune's banner is long gone, and the new block's is not up while it loads.
      expect(shown()).not.toContain("Channel 1");
      act(() => controller().deps.onPlaying());
      expect(shown()).toContain("Channel 1");
      act(() => {
        jest.advanceTimersByTime(BANNER_MS + 1);
      });
      expect(shown()).not.toContain("Channel 1");
    });

    it("is not shown over a flip the viewer is choosing", async () => {
      await toBlockStart();
      act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 0 }));
      act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 1 }));
      act(() => controller().deps.onPlaying());
      // The banner is the flip's (channel 2), not the old channel's programme.
      expect(shown()).toContain("Channel 2");
      expect(shown()).not.toContain("Channel 1");
    });

    it("is not shown again when the same picture plays again", async () => {
      await toBlockStart();
      act(() => controller().deps.onPlaying());
      act(() => {
        jest.advanceTimersByTime(BANNER_MS + 1);
      });
      act(() => controller().deps.onPlaying());
      expect(shown()).not.toContain("Channel 1");
    });

    it("is not shown for a tune the viewer made (the flip's banner was at its press), nor for a stale picture before the new answer", async () => {
      const { pending } = await toBlockStart();
      act(() => controller().deps.onPlaying());
      act(() => {
        jest.advanceTimersByTime(BANNER_MS + 1);
      });
      press("up");
      act(() => {
        jest.advanceTimersByTime(SETTLE_MS + 1);
      });
      await act(async () => pending[2].answer(TARGET));
      // The flip's banner stays over the snow until the picture, whatever the wait (the Fire's), and lingers from it.
      act(() => {
        jest.advanceTimersByTime(BANNER_MS + 1);
      });
      expect(shown()).toContain("Channel 2");
      act(() => controller().deps.onPlaying());
      act(() => {
        jest.advanceTimersByTime(BANNER_MS - 1);
      });
      expect(shown()).toContain("Channel 2");
      act(() => {
        jest.advanceTimersByTime(2);
      });
      expect(shown()).not.toContain("Channel 2");
    });

    it("an old picture playing before the new block's answer shows nothing, and the new picture then shows it once", async () => {
      await toBlockStart(TARGET, {}, false);
      act(() => controller().deps.onPlaying());
      expect(shown()).not.toContain("Channel 1");
    });

    it("the failed block's retry is a plain tune: no banner at its picture", async () => {
      const { pending } = await toBlockStart();
      act(() => controller().deps.onError("stream"));
      expect(pending.map((p) => p.id)).toEqual(["a", "b", "b"]);
      await act(async () => pending[2].answer(NEXT_TARGET));
      act(() => controller().deps.onPlaying());
      expect(shown()).not.toContain("Channel 1");
    });

    it("a copy that fails before its first picture runs the fallback, and the fallback's picture is the block's first: the banner shows then", async () => {
      const { pending } = await toBlockStart(STREAM);
      act(() => controller().deps.onError("stream"));
      expect(pending).toHaveLength(3);
      await act(async () => pending[2].answer(NEXT_TARGET));
      expect(shown()).not.toContain("Channel 1");
      act(() => controller().deps.onPlaying());
      expect(shown()).toContain("Channel 1");
    });

    it("a seek made while the block's picture is loading shows no banner at the seek's picture", async () => {
      const { pending } = await toBlockStart();
      press("rewind");
      act(() => {
        jest.advanceTimersByTime(5000);
      });
      expect(pending.map((p) => p.id)).toEqual(["a", "b", "b"]);
      await act(async () => pending[2].answer(TARGET));
      act(() => controller().deps.onPlaying());
      expect(shown()).not.toContain("Channel 1");
    });

    it("a failure that ends in the card leaves no banner for a later picture", async () => {
      await toBlockStart();
      act(() => controller().deps.onError("timeout"));
      expect(shown()).toContain("TECHNICAL DIFFICULTIES");
      act(() => controller().deps.onPlaying());
      // The card's own banner (the channel, `deadItem`) stays; a later picture adds no NOW banner for the dead programme.
      // A word, not a substring: Stan's static is base64 pictures.
      expect(shown()).not.toMatch(/\bNOW\b/);
      expect(shown()).not.toContain("Show a");
    });

    it("the slate's card says when the channel returns: its name and the start of the next named programme (Fire offAirSpec)", async () => {
      const named = {
        days: DAYS,
        lineup: { catalogVersion: 12, channels: [], movedNotices: [] },
        daysAt: () => DAYS,
        describe: () => ({
          title: "Show b",
          seriesName: null,
          kind: "Movie",
          seasonNumber: null,
          episodeNumber: null,
          productionYear: null,
          runtimeMs: null,
        }),
      } as unknown as LineupResult;
      const { source, pending } = fakePlayback();
      mount(source, { run: named });
      await act(async () => pending[0].answer(TARGET));
      act(() => controller().deps.onPlaying());
      act(() => {
        jest.advanceTimersByTime(51 * MIN);
      });
      expect(shown()).toContain(
        `RETURNS AT ${formatClock(DAY_START + 90 * MIN)}`,
      );
      expect(shown()).toContain("CHANNEL 1 RETURNS AT ");
    });

    it("a block that ends into a slate shows its card with the card's banner, not a NOW banner", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(TARGET));
      act(() => controller().deps.onPlaying());
      // Minute 61: item a is over and the slate runs to 90.
      act(() => {
        jest.advanceTimersByTime(51 * MIN);
      });
      expect(shown()).toContain("GONE TO BED");
      act(() => controller().deps.onPlaying());
      act(() => {
        jest.advanceTimersByTime(3 * BANNER_MS);
      });
      // Nothing named follows here, so the banner is the channel's (Fire `CardBanner`).
      expect(shown()).toContain("Channel 1");
      expect(shown()).not.toMatch(/\bNOW\b/);
    });

    it("the switch off (nowBannerAtBlockStart: false) shows nothing, as before", async () => {
      await toBlockStart(TARGET, { nowBannerAtBlockStart: false });
      act(() => controller().deps.onPlaying());
      expect(shown()).not.toContain("Channel 1");
    });
  });

  describe("the remote's Guide key toggles the guide over the picture (Fire's LiveKeys: Key.Guide -> Guide(open = !up.guide))", () => {
    const guide = (action: 0 | 1 = 0) =>
      act(() =>
        mockKeyHandler?.({ eventType: "guide", eventKeyAction: action }),
      );
    const tapGuide = () => {
      guide(0);
      guide(1);
    };
    const playing = async (over: Partial<LiveScreenProps> = {}) => {
      const { source, pending } = fakePlayback();
      mount(source, over);
      await act(async () => pending[0].answer(TARGET));
      act(() => controller().deps.onPlaying());
      return { source, pending };
    };

    it("opens the guide from the picture", async () => {
      await playing();
      expect(mockGuideMounted).toBe(false);
      tapGuide();
      expect(mockGuideMounted).toBe(true);
    });

    it("closes it again from the guide, back to the picture, without leaving live TV or tuning", async () => {
      const { pending } = await playing();
      tapGuide();
      expect(mockGuideMounted).toBe(true);
      tapGuide();
      expect(mockGuideMounted).toBe(false);
      act(() => {
        jest.advanceTimersByTime(SETTLE_MS * 3);
      });
      expect(pending).toHaveLength(1);
    });

    it("a held key (repeats with no release) toggles once, not on every repeat", async () => {
      await playing();
      guide(0);
      guide(0);
      expect(mockGuideMounted).toBe(true);
      guide(1);
      // A fresh press after the release closes it.
      guide(0);
      expect(mockGuideMounted).toBe(false);
    });

    it("a release that never comes: the next press after the repeat window is a fresh press (the key works again)", async () => {
      await playing();
      guide(0);
      expect(mockGuideMounted).toBe(true);
      act(() => {
        jest.advanceTimersByTime(DIGIT_REPEAT_WINDOW_MS + 100);
      });
      guide(0);
      expect(mockGuideMounted).toBe(false);
    });

    it("a held key whose repeats come inside the window toggles once, the window sliding with each repeat", async () => {
      await playing();
      guide(0);
      for (let i = 0; i < 4; i++) {
        act(() => {
          jest.advanceTimersByTime(DIGIT_REPEAT_WINDOW_MS - 100);
        });
        guide(0);
      }
      expect(mockGuideMounted).toBe(true);
    });

    it("two quick presses before the screen has rendered open and close it (the open state is read live)", async () => {
      await playing();
      act(() => {
        mockKeyHandler?.({ eventType: "guide", eventKeyAction: 0 });
        mockKeyHandler?.({ eventType: "guide", eventKeyAction: 1 });
        mockKeyHandler?.({ eventType: "guide", eventKeyAction: 0 });
        mockKeyHandler?.({ eventType: "guide", eventKeyAction: 1 });
      });
      expect(mockGuideMounted).toBe(false);
    });

    it("is ignored while the sign-out question is up (the Fire's Sign out? is a screen of its own), and while a sign-out runs", async () => {
      await playing({ onSignOut: jest.fn() });
      tapGuide();
      act(() => mockGuideProps?.onMenu("signOut"));
      expect(mockQuestionProps).not.toBeNull();
      tapGuide();
      expect(mockGuideMounted).toBe(true);
      act(() => {
        mockQuestionProps?.onSignOut();
      });
      act(() => {
        jest.advanceTimersByTime(DIGIT_REPEAT_WINDOW_MS + 100);
      });
      tapGuide();
      expect(mockGuideMounted).toBe(true);
    });

    it("ends a number being typed, like Back does", async () => {
      const { pending } = await playing();
      act(() => mockKeyHandler?.({ eventType: "1", eventKeyAction: 0 }));
      tapGuide();
      act(() => {
        jest.advanceTimersByTime(DIGIT_COMMIT_MS + 1);
      });
      expect(pending).toHaveLength(1);
    });

    it("the switch off (guideKey: false) does nothing, as before", async () => {
      await playing({ guideKey: false });
      tapGuide();
      expect(mockGuideMounted).toBe(false);
    });
  });

  it("tunes nothing when a block ends while the app is away", async () => {
    const { source, pending } = fakePlayback();
    mount(source);
    await act(async () => pending[0].answer(TARGET));
    app.send("background");
    // The same 81 minutes as above: a timer left running would have tuned item b (the block timer is cancelled on the
    // way out, and playAir refuses while away; each covers for the other).
    act(() => {
      jest.advanceTimersByTime(81 * MIN);
    });
    expect(pending.map((p) => p.id)).toEqual(["a"]);
  });

  it("releases the source when a block ends into a slate, and tunes the programme after it", async () => {
    const { source, pending } = fakePlayback();
    mount(source);
    await act(async () => pending[0].answer(TARGET));
    expect(source.release).not.toHaveBeenCalled();

    // Minute 10 to minute 61: item a ended at 60 and the slate runs to 90. Nothing plays; the transcode of a is freed.
    act(() => {
      jest.advanceTimersByTime(51 * MIN);
    });
    expect(controller().stop).toHaveBeenCalledTimes(1);
    expect(source.release).toHaveBeenCalledTimes(1);

    // Minute 91: item b is on the air again, and tuning it asks for it as before (it releases nothing).
    act(() => {
      // Up to just after minute 90, when b is asked (its describe has a 20 s deadline: DESCRIBE_TIMEOUT_MS).
      jest.advanceTimersByTime(29 * MIN + 5_000);
    });
    expect(pending.map((p) => p.id)).toEqual(["a", "b"]);
    expect(source.release).toHaveBeenCalledTimes(1);
  });

  it("releases the source when a block ends into a slate while its stream is still being described", async () => {
    const { source, pending } = fakePlayback();
    // Tuned ten seconds before item a's block ends (minute 60): the end lands inside the describe's 20 s window.
    jest.setSystemTime(Date.now() + 49 * MIN + 50_000);
    mount(source);
    expect(pending.map((p) => p.id)).toEqual(["a"]);
    act(() => {
      jest.advanceTimersByTime(15_000);
    });
    // The describe in flight is overtaken at the source by this release; the screen drops its answer by token.
    expect(source.release).toHaveBeenCalledTimes(1);
    await act(async () => pending[0].answer(TARGET));
    expect(controller().start).not.toHaveBeenCalled();
  });

  it("a describe that sticks until its block's end fails at its deadline first, and the answer after both is dropped", async () => {
    const { source, pending } = fakePlayback();
    mount(source);
    act(() => {
      jest.advanceTimersByTime(51 * MIN);
    });
    expect(source.release).toHaveBeenCalled();
    await act(async () => pending[0].answer(TARGET));
    expect(controller().start).not.toHaveBeenCalled();
  });

  describe("the slate for a dead tune (Fire's deadItem: TechnicalDifficulties)", () => {
    const shown = () => JSON.stringify(mounted?.toJSON());

    it("shows Fire's whole station screen copy, headline, status and detail, for a failure with no retry left", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(TARGET));
      act(() => controller().deps.onError("timeout"));
      expect(shown()).toContain("TECHNICAL DIFFICULTIES");
      // The headline and the detail, as Fire's `difficultiesSpec` words them: the move-on they promise is built (`afterDeadItem`).
      expect(shown()).toContain("WELL, THAT'S");
      expect(shown()).toContain("NOT RIGHT");
      expect(shown()).toContain("PLAYING SOMETHING ELSE SHORTLY");
      // The card's old invented words are gone.
      expect(shown()).not.toContain("can't be played");
      expect(shown()).not.toContain("Try another channel");
    });

    it("is spoken as Fire's spoken status line", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(TARGET));
      act(() => controller().deps.onError("timeout"));
      // A banner is over the card: the plain status (Fire `difficultiesSpec` with `bannerShown`).
      expect(shown()).toContain('"aria-label":"Technical difficulties."');
      expect(shown()).not.toContain("Playing something else shortly.");
    });

    it("also covers a stream that could not be described at all", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      pending[0].reject();
      await act(async () => undefined);
      expect(shown()).toContain("TECHNICAL DIFFICULTIES");
    });

    it("is not shown when there is no signed-in session to ask with", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () =>
        pending[0].answer({ kind: "none", reason: "noSession" } as never),
      );
      expect(shown()).not.toContain("TECHNICAL DIFFICULTIES");
      expect(shown()).toContain("isn't available");
    });

    const NO_STREAM = { kind: "none", reason: "noStream" } as never;

    it("no stream is retried once, then shows the slate, and a later tune plays by itself (#408)", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(NO_STREAM));
      expect(pending).toHaveLength(2);
      expect(shown()).not.toContain("TECHNICAL DIFFICULTIES");
      await act(async () => pending[1].answer(NO_STREAM));
      expect(shown()).toContain("TECHNICAL DIFFICULTIES");
      await act(async () => {
        jest.advanceTimersByTime(SLATE_HOLD_MS);
      });
      expect(shown()).toContain("GONE TO BED");
      // Past the block's end: the next block tunes by itself.
      act(() => {
        jest.advanceTimersByTime(80 * MIN);
      });
      expect(shown()).not.toContain("TECHNICAL DIFFICULTIES");
      expect(pending.map((p) => p.id)).toEqual(["a", "a", "b"]);
    });

    it.each(["noSession", "refused"])(
      "%s keeps the card, with no retry and the source not released",
      async (reason) => {
        const { source, pending } = fakePlayback();
        const release = jest.fn();
        mount({ ...source, release });
        await act(async () =>
          pending[0].answer({ kind: "none", reason } as never),
        );
        expect(shown()).toContain("isn't available");
        expect(pending).toHaveLength(1);
        expect(release).not.toHaveBeenCalled();
      },
    );

    it("holds the slate 3 s, then (50 min left, no stand-in to name) holds the ident to the block's end, and the next block plays", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(TARGET));
      act(() => controller().deps.onError("timeout"));
      await act(async () => {
        jest.advanceTimersByTime(SLATE_HOLD_MS - 1);
      });
      expect(shown()).toContain("TECHNICAL DIFFICULTIES");
      await act(async () => {
        jest.advanceTimersByTime(1);
      });
      expect(shown()).toContain("GONE TO BED");
      // Past the block's end (item a ends at 60 min; the slate block and then item b from 90 min, asked just after it).
      act(() => {
        jest.advanceTimersByTime(80 * MIN);
      });
      expect(shown()).not.toContain("TECHNICAL DIFFICULTIES");
      expect(pending.map((p) => p.id)).toEqual(["a", "b"]);
    });
  });

  describe("a dead programme moves on or is stood in for (Fire's deadItem and fillIn, v1.0.0)", () => {
    const shown = () => JSON.stringify(mounted?.toJSON());
    const press = (name: string) => {
      act(() => mockKeyHandler?.({ eventType: name, eventKeyAction: 0 }));
      act(() => mockKeyHandler?.({ eventType: name, eventKeyAction: 1 }));
    };
    const poolIds = [1, 2, 3, 4].map((n) =>
      canonicalId(n.toString(16).padStart(32, "0")),
    );
    const pool = poolIds.map((id) =>
      testItem(id, { runtimeMs: BigInt(60 * MIN) }),
    );
    const named = (id: string) =>
      poolIds.some((p) => p === id) || id === "a" || id === "b"
        ? ({
            title: id.length === 1 ? `Show ${id}` : `Stand-in ${id.slice(-1)}`,
            seriesName: null,
            kind: "Movie",
            seasonNumber: null,
            episodeNumber: null,
            productionYear: null,
            runtimeMs: 60 * MIN,
          } as const)
        : null;
    const AB: readonly Spec[] = [
      [0, 60, "a", 0],
      [60, 24 * 60, "b", 0],
    ];
    // Channel 1: item a to minute 60, then b. Channel 2: c all day. The clock is set before the screen opens.
    const open = (
      minute: number,
      specs: readonly Spec[] = AB,
      items = pool,
      over: Partial<LiveScreenProps> = {},
    ) => {
      jest.setSystemTime(DAY_START + minute * MIN);
      const days = [
        dayOf(1, specs, null, undefined, items),
        dayOf(2, [[0, 24 * 60, "c", 0]]),
      ];
      const run = {
        days,
        daysAt: () => days,
        describe: named,
        lineup: { catalogVersion: 12, channels: [], movedNotices: [] },
      } as unknown as LineupResult;
      const { source, pending } = fakePlayback();
      mount(source, { run, ...over });
      return { source, pending };
    };
    const pool30 = [1, 2, 3, 4].map((n) =>
      testItem(canonicalId(n.toString(16).padStart(32, "0")), {
        runtimeMs: BigInt(30 * MIN),
      }),
    );
    const kill = async (
      pending: ReturnType<typeof fakePlayback>["pending"],
    ) => {
      await act(async () => pending[0].answer(TARGET));
      act(() => controller().deps.onError("timeout"));
    };
    const wait = (ms: number) =>
      act(async () => {
        jest.advanceTimersByTime(ms);
      });

    it("with no stand-in, the dead programme's ident card keeps its UP NEXT banner while it is up (Fire CardBanner)", async () => {
      const { pending } = open(10, AB, []);
      await kill(pending);
      await wait(3 * BANNER_MS);
      expect(shown()).toContain("UP NEXT");
      expect(shown()).toContain("Show b");
    });

    it("the dead programme's visit is left as the slate goes up, not when it ends (Fire deadItem)", async () => {
      const leave = jest.spyOn(LiveReporting.prototype, "leave");
      const { pending } = open(40);
      await act(async () => pending[0].answer(TARGET));
      act(() => controller().deps.onPlaying());
      leave.mockClear();
      act(() => controller().deps.onError("timeout"));
      expect(shown()).toContain("TECHNICAL DIFFICULTIES");
      expect(leave).toHaveBeenCalledTimes(1);
      leave.mockRestore();
    });

    it("with 30 min or less left: the slate holds 3 s, then the next show plays from its start", async () => {
      const { pending } = open(40);
      await kill(pending);
      await wait(SLATE_HOLD_MS - 1);
      expect(shown()).toContain("TECHNICAL DIFFICULTIES");
      expect(pending.map((p) => p.id)).toEqual(["a"]);
      await wait(1);
      expect(pending.map((p) => p.id)).toEqual(["a", "b"]);
      expect(pending[1].offsetMs).toBe(0);
    });

    it("with 30 min or less left and no stream from the server: the retry, the slate, then the next show (#408)", async () => {
      const { pending } = open(40);
      const none = { kind: "none", reason: "noStream" } as never;
      await act(async () => pending[0].answer(none));
      await act(async () => pending[1].answer(none));
      await wait(SLATE_HOLD_MS);
      expect(pending.map((p) => p.id)).toEqual(["a", "a", "b"]);
      expect(pending[2].offsetMs).toBe(0);
    });

    it("the drift then carries on: the show after is asked when the sitting's block ends, not the clock's", async () => {
      const { pending } = open(40, [
        [0, 60, "a", 0],
        [60, 80, "b", 0],
        [80, 24 * 60, "e", 0],
      ]);
      await kill(pending);
      await wait(SLATE_HOLD_MS);
      await act(async () => pending[1].answer(TARGET));
      // b is 20 min long and began at the sitting's 60 min mark, 20 min ahead of the clock less the hold: e follows 20 min later.
      await wait(20 * MIN - 1);
      expect(pending.map((p) => p.id)).toEqual(["a", "b"]);
      await wait(1);
      expect(pending.map((p) => p.id)).toEqual(["a", "b", "e"]);
      expect(pending[2].offsetMs).toBe(0);
    });

    it("on a sitting that runs ahead of the clock, the strip counts from the sitting's time", async () => {
      const { pending } = open(40);
      await kill(pending);
      await wait(SLATE_HOLD_MS);
      await act(async () => pending[1].answer(TARGET));
      act(() => controller().deps.onPlaying());
      press("playpause");
      await wait(60_000);
      press("playpause");
      expect(shown()).toContain("1 minute behind");
    });

    it("on a sitting that runs ahead of the clock, a step still waits its settle time", async () => {
      const { pending } = open(40);
      await kill(pending);
      await wait(SLATE_HOLD_MS);
      await act(async () => pending[1].answer(TARGET));
      act(() => controller().deps.onPlaying());
      // Half way between two turns of the transport's 500 ms tick, so one falls inside the step's settle time.
      await wait(250);
      press("rewind");
      await wait(300);
      expect(pending).toHaveLength(2);
      await wait(5000);
      expect(pending).toHaveLength(3);
    });

    it("with more than 30 min left: a stand-in joins at the clock's place in the dead block", async () => {
      const { pending } = open(10);
      await kill(pending);
      await wait(SLATE_HOLD_MS);
      expect(pending).toHaveLength(2);
      expect(poolIds).toContain(pending[1].id);
      expect(pending[1].offsetMs).toBe(10 * MIN + SLATE_HOLD_MS);
    });

    it("a paused stand-in that fails holds, and Play tunes that piece and keeps the stand-ins (#755)", async () => {
      const { pending } = open(10);
      await kill(pending);
      await wait(SLATE_HOLD_MS);
      await act(async () => pending[1].answer(TARGET));
      act(() => controller().deps.onPlaying());
      press("playpause");
      act(() => controller().deps.onError("stream"));
      expect(shown()).not.toContain("TECHNICAL DIFFICULTIES");
      press("playpause");
      expect(pending).toHaveLength(3);
      expect(pending[2].id).toBe(pending[1].id);
      // The piece has one retry: broken paused again, Play gives it up.
      await act(async () => pending[2].answer(TARGET));
      act(() => controller().deps.onPlaying());
      press("playpause");
      act(() => controller().deps.onError("stream"));
      press("playpause");
      await wait(SLATE_HOLD_MS);
      expect(pending[pending.length - 1].id).not.toBe(pending[1].id);
      expect(pending.slice(3).map((p) => p.id)).not.toContain("a");
    });

    it("Go to live on a stand-in seeks its picture, with nothing described (#771)", async () => {
      const { pending } = open(10);
      await kill(pending);
      await wait(SLATE_HOLD_MS);
      await act(async () => pending[1].answer(TARGET));
      act(() => controller().deps.onPlaying());
      controller().seek.mockReturnValue(true);
      press("playpause");
      await wait(MIN);
      press("playpause");
      press("select");
      press("left");
      controller().seek.mockClear();
      press("select");
      expect(controller().seek).toHaveBeenCalledTimes(1);
      expect(pending).toHaveLength(2);
      // The piece's live place: where it was joined, and the minute gone by since.
      expect(controller().seek.mock.calls[0][0]).toBeGreaterThanOrEqual(
        (pending[1].offsetMs ?? 0) + MIN,
      );
    });

    it("Play on a held place at the block's cut tunes what is on now (#776)", async () => {
      const { pending } = open(59.9);
      await act(async () => pending[0].answer(TARGET));
      act(() => controller().deps.onPlaying());
      press("playpause");
      act(() => controller().deps.onError("stream"));
      await wait(MIN);
      press("fastforward");
      await wait(5000);
      press("playpause");
      expect(pending.map((p) => p.id)).toEqual(["a", "b"]);
    });

    it("Go to live on a stand-in that cannot be sought tunes the piece anew (#771)", async () => {
      const { pending } = open(10, AB, pool30);
      await kill(pending);
      await wait(SLATE_HOLD_MS);
      await act(async () => pending[1].answer(TARGET));
      act(() => controller().deps.onPlaying());
      press("playpause");
      await wait(MIN);
      press("playpause");
      press("select");
      press("left");
      press("select");
      expect(pending).toHaveLength(3);
      expect(pending[2].id).toBe(pending[1].id);
    });

    it("Go to live on a stand-in whose piece is over tunes the next pick (#771)", async () => {
      const { pending } = open(10, AB, pool30);
      await kill(pending);
      await wait(SLATE_HOLD_MS);
      await act(async () => pending[1].answer(TARGET));
      act(() => controller().deps.onPlaying());
      controller().seek.mockReturnValue(true);
      press("playpause");
      await wait(MIN);
      press("playpause");
      controller().seek.mockClear();
      press("select");
      press("left");
      press("playpause");
      // The clock alone moves past the piece, so the row stays up.
      jest.setSystemTime(Date.now() + 25 * MIN);
      press("select");
      expect(controller().seek).not.toHaveBeenCalled();
      expect(pending).toHaveLength(3);
      expect(pending[2].id).not.toBe(pending[1].id);
      expect(pending[2].id).not.toBe("a");
    });

    it("on a sitting ahead of the clock, a block that ends after a new lineup asks the new one (#781)", async () => {
      jest.setSystemTime(DAY_START + 40 * MIN);
      const full: readonly Spec[] = [[0, 24 * 60, "c", 0]];
      const runOf = (
        days: ReturnType<typeof dayOf>[],
        fresh: ReturnType<typeof dayOf>[],
      ) =>
        ({
          days,
          daysAt: () => fresh,
          describe: named,
          lineup: { catalogVersion: 12, channels: [], movedNotices: [] },
        }) as unknown as LineupResult;
      const short = (second: string): readonly Spec[] => [
        [0, 60, "a", 0],
        [60, 80, second, 0],
      ];
      const old = [dayOf(1, short("b")), dayOf(2, full)];
      const { source, pending } = fakePlayback();
      const props = { playback: source, onExit: jest.fn(), kidsLock: null };
      mount(source, { ...props, run: runOf(old, old) });
      await kill(pending);
      await wait(SLATE_HOLD_MS);
      await act(async () => pending[1].answer(TARGET));
      // The second channel's day ends between the minute's clock tick (which rebuilds stale days) and the block timer, 3 s
      // past the minute, so the block timer is the one to build the days again.
      const next = [dayOf(1, short("b")), dayOf(2, [[0, 60.025, "c", 0]])];
      const rebuilt = [
        dayOf(1, [
          [0, 50, "a", 0],
          [50, 80, "fresh", 0],
        ]),
        dayOf(2, full),
      ];
      await act(async () =>
        mounted?.update(<LiveScreen {...props} run={runOf(next, rebuilt)} />),
      );
      await wait(20 * MIN);
      expect(pending.map((p) => p.id)).toEqual(["a", "b", "fresh"]);
    });

    it("a stand-in playing behind that fails is tuned again, the same piece (Fire `BehindPlay.retry`)", async () => {
      const { pending } = open(10);
      await kill(pending);
      await wait(SLATE_HOLD_MS);
      await act(async () => pending[1].answer(TARGET));
      act(() => controller().deps.onPlaying());
      press("playpause");
      await wait(30_000);
      press("playpause");
      act(() => controller().deps.onError("stream"));
      expect(pending).toHaveLength(3);
      expect(pending[2].id).toBe(pending[1].id);
      expect(pending[2].offsetMs).toBe(pending[1].offsetMs);
    });

    it("a paused stand-in is kept while away: the same piece comes back paused (Fire `resumeStandIn`)", async () => {
      const tuned = jest.spyOn(LiveReporting.prototype, "tuned");
      const { pending } = open(10);
      await kill(pending);
      await wait(SLATE_HOLD_MS);
      await act(async () => pending[1].answer(TARGET));
      act(() => controller().deps.onPlaying());
      await wait(1000);
      press("playpause");
      const reported = tuned.mock.calls.length;
      app.send("background");
      await wait(5 * 60_000);
      app.send("active");
      expect(pending).toHaveLength(3);
      expect(pending[2].id).toBe(pending[1].id);
      expect(shown()).toContain("Paused");
      expect(tuned.mock.calls.length).toBe(reported);
      tuned.mockRestore();
    });

    it("a stand-in the server has no stream for is a failure: the next pick is tried", async () => {
      const { pending } = open(10);
      await kill(pending);
      await wait(SLATE_HOLD_MS);
      await act(async () =>
        pending[1].answer({ kind: "none", reason: "noStream" }),
      );
      expect(pending).toHaveLength(3);
      expect(pending[2].id).not.toBe(pending[1].id);
    });

    it("a failed stand-in goes into the exclude set; two failures hold the ident until the block ends", async () => {
      const { pending } = open(10);
      await kill(pending);
      await wait(SLATE_HOLD_MS);
      await act(async () => pending[1].answer(TARGET));
      act(() => controller().deps.onError("timeout"));
      expect(pending).toHaveLength(3);
      expect(pending[2].id).not.toBe(pending[1].id);
      await act(async () => pending[2].answer(TARGET));
      act(() => controller().deps.onError("timeout"));
      expect(pending).toHaveLength(3);
      expect(shown()).toContain("GONE TO BED");
      // The card's banner, not the failed stand-in's (Fire `holdIdent`).
      expect(shown()).toContain("UP NEXT");
      expect(shown()).not.toContain("PROGRAMME CHANGE");
      await wait(50 * MIN);
      expect(pending[3].id).toBe("b");
    });

    it("a stand-in that ends early is a failure; one that reaches its end is not", async () => {
      const { pending } = open(10);
      await kill(pending);
      await wait(SLATE_HOLD_MS);
      await act(async () => pending[1].answer(TARGET));
      act(() => mockControllers[0].deps.onPlaying());
      // The fill covers the whole 50 min with one 60 min piece: it ends with the block, and the next block plays.
      await wait(50 * MIN);
      expect(pending[2].id).toBe("b");
    });

    it("a channel change during the hold cancels it: nothing moves on or is stood in for", async () => {
      const { pending } = open(10);
      await kill(pending);
      await wait(SLATE_HOLD_MS - 1000);
      press("down");
      await wait(SETTLE_MS + 1);
      expect(pending.map((p) => p.id)).toEqual(["a", "c"]);
      await wait(10 * SLATE_HOLD_MS);
      expect(pending.map((p) => p.id)).toEqual(["a", "c"]);
    });

    it("leaves no timer behind when the screen goes during the hold", async () => {
      const { pending } = open(10);
      await kill(pending);
      act(() => mounted?.unmount());
      mounted = null;
      await wait(10 * SLATE_HOLD_MS);
      expect(pending).toHaveLength(1);
    });

    it("leaves no timer behind when the screen goes during a stand-in", async () => {
      const { pending } = open(10, AB, pool30);
      await kill(pending);
      await wait(SLATE_HOLD_MS);
      await act(async () => pending[1].answer(TARGET));
      act(() => mounted?.unmount());
      mounted = null;
      await wait(2 * 60 * MIN);
      expect(pending).toHaveLength(2);
    });

    it("a stand-in is not reported as the dead programme: the reporter's visit is never opened for it", async () => {
      const playing = jest.spyOn(Visiting.prototype, "playing");
      const { pending } = open(10);
      await kill(pending);
      await wait(SLATE_HOLD_MS);
      const facts = {
        sourceId: "s",
        playSessionId: null,
        playMethod: "DirectPlay",
        runtime: 60 * MIN,
      };
      await act(async () =>
        pending[1].answer({ ...TARGET, report: facts } as never),
      );
      act(() => controller().deps.onPlaying());
      expect(playing).not.toHaveBeenCalled();
    });

    // Fire: a stand-in can be paused and stepped like a program; once it ends behind (or catches up) the piece on at the sitting's time follows.
    const rewindOnPiece = async (
      pending: { id: string; answer: (t: PlaybackTarget) => void }[],
    ) => {
      await act(async () => pending[1].answer(TARGET));
      act(() => controller().deps.onPlaying());
      press("rewind");
      await wait(5000);
      await act(async () => pending[2].answer(TARGET));
    };

    it("a seek on a stand-in keeps the fill-in: at the piece's end the next piece plays, not the dead programme", async () => {
      const { pending } = open(10, AB, pool30);
      await kill(pending);
      await wait(SLATE_HOLD_MS);
      await rewindOnPiece(pending);
      expect(pending.map((p) => p.id).filter((id) => id === "a")).toHaveLength(
        1,
      );
      await wait(21 * MIN);
      const ids = pending.map((p) => p.id);
      expect(ids.filter((id) => id === "a")).toHaveLength(1);
      expect(ids.length).toBeGreaterThan(3);
      expect(poolIds).toContain(ids[ids.length - 1]);
    });

    it("Go live on a stand-in plays the piece on at the sitting's time, and never replays the dead programme", async () => {
      const { pending } = open(10, AB, pool30);
      await kill(pending);
      await wait(SLATE_HOLD_MS);
      await rewindOnPiece(pending);
      const before = pending.length;
      press("fastforward");
      await wait(5000);
      expect(pending.length).toBeGreaterThan(before);
      expect(pending.map((p) => p.id).filter((id) => id === "a")).toHaveLength(
        1,
      );
      expect(poolIds).toContain(pending[pending.length - 1].id);
    });

    // The banner's label and "Next" line (Fire v1.0.0 `BannerLabel`, `fillIn`: "Programme change", and the "Next" is what follows the dead block).
    it("the first stand-in's banner says PROGRAMME CHANGE and its Next is the show after the dead block, not the next piece", async () => {
      const { pending } = open(10, AB, pool30);
      await kill(pending);
      await wait(SLATE_HOLD_MS);
      await act(async () => pending[1].answer(TARGET));
      expect(shown()).toContain("PROGRAMME CHANGE");
      expect(shown()).toContain("Up next: ");
      expect(shown()).toContain("Show b");
      expect(shown()).toContain(` at ${formatClock(DAY_START + 60 * MIN)}`);
      // It stays over the picture (Fire: "Programme change stays"), then goes with the banner's time.
      act(() => controller().deps.onPlaying());
      expect(shown()).toContain("PROGRAMME CHANGE");
      // A word, not a substring: Stan's static is base64 pictures.
      expect(shown()).not.toMatch(/\bNOW\b/);
      await wait(2 * BANNER_MS);
      expect(shown()).not.toContain("PROGRAMME CHANGE");
    });

    it("tells the guide a stand-in's words and name, on its way and then playing (#849)", async () => {
      const { pending } = open(10, AB, pool30);
      await kill(pending);
      await wait(SLATE_HOLD_MS);
      const title = `Stand-in ${pending[1].id.slice(-1)}`;
      act(() => mockKeyHandler?.({ eventType: "guide", eventKeyAction: 0 }));
      expect(mockGuideProps).toMatchObject({
        pictureLead: { label: "fillingIn", title },
      });
      await act(async () => pending[1].answer(TARGET));
      act(() => controller().deps.onPlaying());
      await wait(MIN_SNOW_MS + 1);
      expect(mockGuideProps).toMatchObject({
        pictureLead: { label: "now", title },
      });
    });

    it("a slate with a show coming up is the UP NEXT banner for it: its slot, no progress and no minutes left, and no Next line", () => {
      open(70, [
        [0, 60, "a", 0],
        [60, 90, null],
        [90, 24 * 60, "b", 0],
      ]);
      expect(shown()).toContain("UP NEXT");
      expect(shown()).toContain("Show b");
      expect(shown()).toContain(
        slotOf(DAY_START + 90 * MIN, DAY_START + 24 * 60 * MIN),
      );
      expect(shown()).not.toContain("min left");
      expect(shown()).not.toContain("Just started");
      expect(shown()).not.toContain("Up next: ");
    });

    it("the slate's hold shows UP NEXT for the show after the dead block (Fire deadItem: upNext), no minutes left, not the dead title", async () => {
      const { pending } = open(10);
      await kill(pending);
      expect(shown()).toContain("TECHNICAL DIFFICULTIES");
      expect(shown()).toContain("UP NEXT");
      expect(shown()).toContain("Show b");
      expect(shown()).not.toContain("Show a");
      expect(shown()).not.toContain("min left");
    });

    it("the slate's UP NEXT banner stays as long as its card, then goes with the card (Fire CardBanner)", async () => {
      open(70, [
        [0, 60, "a", 0],
        [60, 90, null],
        [90, 24 * 60, "b", 0],
      ]);
      await wait(3 * BANNER_MS);
      expect(shown()).toContain("UP NEXT");
      // The slate ends at minute 90 and b starts on its own: its tune is not announced as "up next".
      await wait(20 * MIN - 3 * BANNER_MS + 1);
      expect(shown()).not.toContain("UP NEXT");
    });

    it("a slate's banner is back after the guide closes over its card (Fire CardBanner)", async () => {
      open(70, [
        [0, 60, "a", 0],
        [60, 90, null],
        [90, 24 * 60, "b", 0],
      ]);
      const guideKey = () =>
        act(() => mockKeyHandler?.({ eventType: "guide", eventKeyAction: 0 }));
      guideKey();
      expect(shown()).not.toContain("UP NEXT");
      await wait(2 * BANNER_MS);
      guideKey();
      expect(shown()).toContain("UP NEXT");
    });

    it("a Select banner up when the block ends into a slate gives way to the slate's", async () => {
      const { pending } = open(59, [
        [0, 60, "a", 0],
        [60, 90, null],
        [90, 24 * 60, "b", 0],
      ]);
      await act(async () => pending[0].answer(TARGET));
      act(() => controller().deps.onPlaying());
      await wait(MIN - 1000);
      act(() => mockKeyHandler?.({ eventType: "select", eventKeyAction: 0 }));
      await wait(2000);
      expect(shown()).toContain("UP NEXT");
      expect(shown()).not.toMatch(/\bNOW\b/);
    });

    it("a flip in hand keeps its banner when the block ends into a slate", async () => {
      const { pending } = open(59, [
        [0, 60, "a", 0],
        [60, 90, null],
        [90, 24 * 60, "b", 0],
      ]);
      await act(async () => pending[0].answer(TARGET));
      act(() => controller().deps.onPlaying());
      await wait(MIN - 100);
      act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 0 }));
      await wait(200);
      expect(shown()).toContain("Channel 2");
    });

    it("with nothing coming up the slate's banner names the channel only", async () => {
      const { pending } = open(10, [[0, 24 * 60, "a", 0]]);
      await kill(pending);
      expect(shown()).toContain("Channel 1");
      expect(shown()).not.toContain("UP NEXT");
      expect(shown()).not.toContain("Show a");
    });

    it("a stand-in's banner says how far in it joined, as well as the minutes left (Fire DeadItems:67)", async () => {
      const { pending } = open(10, AB, pool30);
      await kill(pending);
      await wait(SLATE_HOLD_MS);
      await act(async () => pending[1].answer(TARGET));
      expect(shown()).toMatch(/\d+ min in · \d+ min left/);
      // With the Select banner's buttons up there is no "min in" (Fire `CableBanner`).
      act(() => controller().deps.onPlaying());
      await wait(BANNER_MS);
      press("select");
      expect(shown()).toContain("Channel actions");
      expect(shown()).not.toContain("min in");
      expect(shown()).toContain("min left");
    });

    it("the banner key on a stand-in brings the piece's label back", async () => {
      const { pending } = open(10, AB, pool30);
      await kill(pending);
      await wait(SLATE_HOLD_MS);
      await act(async () => pending[1].answer(TARGET));
      act(() => controller().deps.onPlaying());
      await wait(2 * BANNER_MS);
      expect(shown()).not.toContain("PROGRAMME CHANGE");
      press("select");
      expect(shown()).toContain("PROGRAMME CHANGE");
      expect(shown()).toContain("Show b");
    });

    it("a guide Select of the channel on the first stand-in shows the piece's banner, not the dead programme's", async () => {
      let pressBack: () => boolean = () => false;
      jest
        .spyOn(BackHandler, "addEventListener")
        .mockImplementation((_e, h) => {
          pressBack = h as () => boolean;
          return { remove: jest.fn() } as never;
        });
      const { pending } = open(10, AB, pool30);
      await kill(pending);
      await wait(SLATE_HOLD_MS);
      await act(async () => pending[1].answer(TARGET));
      act(() => controller().deps.onPlaying());
      await wait(2 * BANNER_MS);
      expect(shown()).not.toContain("Stand-in");
      act(() => void pressBack());
      act(() => mockGuideProps?.onTune?.(1));
      act(() => mockGuideProps?.onClose());
      expect(shown()).toContain("Stand-in");
    });
  });

  describe("a flip pressed before the first channel is chosen is kept and applied once it is (Fire's EarlyPresses)", () => {
    // The screen opens on the last channel read from the store, which may take up to LAST_CHANNEL_READ_MS: a flip pressed meanwhile.
    const slowOpen = (over: Partial<LiveScreenProps> = {}) => {
      const { source, pending } = fakePlayback();
      mount(source, {
        lastChannel: {
          read: () => new Promise(() => undefined),
          write: jest.fn(() => Promise.resolve(true)),
        } as never,
        ...over,
      });
      return { pending };
    };
    const press = (name: string) => {
      act(() => mockKeyHandler?.({ eventType: name, eventKeyAction: 0 }));
      act(() => mockKeyHandler?.({ eventType: name, eventKeyAction: 1 }));
    };
    const three = [
      dayOf(1, FULL),
      dayOf(2, [[0, 24 * 60, "c", 0]]),
      dayOf(3, [[0, 24 * 60, "d", 0]]),
    ];
    const threeRun = {
      days: three,
      lineup: { catalogVersion: 12, channels: [], movedNotices: [] },
      daysAt: () => three,
      describe: () => null,
    } as unknown as LineupResult;

    it("applies the press as a flip from the channel the screen opened on, after the settle", async () => {
      const { pending } = slowOpen();
      press("up");
      expect(pending).toHaveLength(0);
      act(() => {
        jest.advanceTimersByTime(LAST_CHANNEL_READ_MS);
      });
      // The screen opened on the first channel; the held press then moves to the next one, once it has settled.
      expect(pending.map((p) => p.id)).toEqual(["a"]);
      act(() => {
        jest.advanceTimersByTime(SETTLE_MS + 1);
      });
      expect(pending.map((p) => p.id)).toEqual(["a", "c"]);
    });

    it("applies every held press, in order, as one flip (two presses on three channels land on the third)", async () => {
      const { pending } = slowOpen({ run: threeRun });
      press("up");
      press("up");
      act(() => {
        jest.advanceTimersByTime(LAST_CHANNEL_READ_MS);
      });
      act(() => {
        jest.advanceTimersByTime(SETTLE_MS + 1);
      });
      expect(pending.map((p) => p.id)).toEqual(["a", "d"]);
    });

    it("a key held down is one press, not one per repeat", async () => {
      const { pending } = slowOpen({ run: threeRun });
      act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 0 }));
      act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 0 }));
      act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 0 }));
      act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 1 }));
      act(() => {
        jest.advanceTimersByTime(LAST_CHANNEL_READ_MS);
      });
      act(() => {
        jest.advanceTimersByTime(SETTLE_MS * 3);
      });
      // One step from channel 1 is channel 2, not channel 3 or 1 again.
      expect(pending.map((p) => p.id)).toEqual(["a", "c"]);
    });

    it("keeps at most MAX_HELD_FLIPS presses (20 steps on three channels land on the third; 25 would land on the second)", async () => {
      const { pending } = slowOpen({ run: threeRun });
      for (let i = 0; i < 25; i++) press("up");
      act(() => {
        jest.advanceTimersByTime(LAST_CHANNEL_READ_MS);
      });
      act(() => {
        jest.advanceTimersByTime(SETTLE_MS * 3);
      });
      expect(pending.map((p) => p.id)).toEqual(["a", "d"]);
    });

    it("a down press steps the other way", async () => {
      const { pending } = slowOpen({ run: threeRun });
      press("down");
      act(() => {
        jest.advanceTimersByTime(LAST_CHANNEL_READ_MS);
      });
      act(() => {
        jest.advanceTimersByTime(SETTLE_MS + 1);
      });
      // Down from channel 1 wraps to the last channel.
      expect(pending.map((p) => p.id)).toEqual(["a", "d"]);
    });

    it("a screen that opens with no channel to tune applies nothing, and the next screen starts clean", async () => {
      const { source, pending } = fakePlayback();
      mount(source, {
        run: {
          days: [],
          lineup: { catalogVersion: 12, channels: [], movedNotices: [] },
          daysAt: () => [],
          describe: () => null,
        } as unknown as LineupResult,
      });
      press("up");
      act(() => {
        jest.advanceTimersByTime(SETTLE_MS + LAST_CHANNEL_READ_MS);
      });
      expect(pending).toHaveLength(0);
      // A new screen (the caller remounts it): nothing of the old one's presses is applied.
      act(() => mounted?.unmount());
      const next = slowOpen();
      act(() => {
        jest.advanceTimersByTime(LAST_CHANNEL_READ_MS + SETTLE_MS * 3);
      });
      expect(next.pending.map((p) => p.id)).toEqual(["a"]);
    });

    it("mixed directions net out (up, down, up is one step up)", async () => {
      const { pending } = slowOpen({ run: threeRun });
      press("up");
      press("down");
      press("up");
      act(() => {
        jest.advanceTimersByTime(LAST_CHANNEL_READ_MS);
      });
      act(() => {
        jest.advanceTimersByTime(SETTLE_MS + 1);
      });
      expect(pending.map((p) => p.id)).toEqual(["a", "c"]);
    });

    it("presses that net to nothing leave the channel as it is: no second tune", async () => {
      const { pending } = slowOpen({ run: threeRun });
      press("up");
      press("down");
      act(() => {
        jest.advanceTimersByTime(LAST_CHANNEL_READ_MS);
      });
      act(() => {
        jest.advanceTimersByTime(SETTLE_MS * 3);
      });
      expect(pending.map((p) => p.id)).toEqual(["a"]);
    });

    it("the switch off (holdEarlyFlips: false) drops the press, as before", async () => {
      const { pending } = slowOpen({ holdEarlyFlips: false });
      press("up");
      act(() => {
        jest.advanceTimersByTime(LAST_CHANNEL_READ_MS);
      });
      act(() => {
        jest.advanceTimersByTime(SETTLE_MS * 3);
      });
      expect(pending.map((p) => p.id)).toEqual(["a"]);
    });

    it("a press queued before the app goes to the background is gone when it comes back", async () => {
      const { pending } = slowOpen();
      press("up");
      app.send("background");
      app.send("active");
      act(() => {
        jest.advanceTimersByTime(LAST_CHANNEL_READ_MS);
      });
      act(() => {
        jest.advanceTimersByTime(SETTLE_MS * 3);
      });
      expect(pending.map((p) => p.id)).toEqual(["a"]);
    });

    it("the direction of the last queued press is the look-ahead's (as a flip's is)", async () => {
      const TWELVE = Array.from({ length: 12 }, (_, i) =>
        dayOf(i + 1, [[0, 24 * 60, `i${i + 1}`, 0]]),
      );
      const { source, pending } = fakePlayback();
      mount(source, {
        run: {
          days: TWELVE,
          lineup: { catalogVersion: 12, channels: [], movedNotices: [] },
          daysAt: () => TWELVE,
          describe: () => null,
        } as unknown as LineupResult,
        lastChannel: {
          read: () => Promise.resolve({ id: "ch-5", number: 5 }),
          write: jest.fn(() => Promise.resolve(true)),
        } as never,
      });
      press("up");
      await act(async () => {
        await Promise.resolve();
      });
      act(() => {
        jest.advanceTimersByTime(SETTLE_MS + 1);
      });
      await act(async () => pending[pending.length - 1].answer(NEXT_TARGET));
      source.prepare.mockClear();
      act(() => controller().deps.onPlaying());
      act(() => {
        jest.advanceTimersByTime(MIN_SNOW_MS);
      });
      const calls = source.prepare.mock.calls.map((c) => [c[0], c[2]]);
      // Channel 5 was opened, the queued press moved to 6; after a flip up the neighbour kept ahead is the one up.
      expect(calls).toEqual([
        ["i7", true],
        ["i5", false],
      ]);
    });

    describe("the queue is dropped by anything that is not the first tune", () => {
      let pressBack: () => boolean = () => false;
      beforeEach(() => {
        jest
          .spyOn(BackHandler, "addEventListener")
          .mockImplementation((_event, handler) => {
            pressBack = handler as () => boolean;
            return { remove: jest.fn() } as unknown as ReturnType<
              typeof BackHandler.addEventListener
            >;
          });
      });

      it("the guide opened before the first tune: the first tune lands under it with no flip and no banner", async () => {
        const { pending } = slowOpen();
        press("up");
        act(() => {
          pressBack();
        });
        act(() => {
          jest.advanceTimersByTime(LAST_CHANNEL_READ_MS);
        });
        act(() => {
          jest.advanceTimersByTime(SETTLE_MS * 3);
        });
        expect(pending.map((p) => p.id)).toEqual(["a"]);
        expect(JSON.stringify(mounted?.toJSON())).not.toContain("Channel");
      });

      it("a pick on the guide stays: the queued press is not applied relative to it, and the opening tune does not replace it", async () => {
        const { pending } = slowOpen({ run: threeRun });
        press("up");
        act(() => {
          pressBack();
        });
        act(() => mockGuideProps?.onTune(3));
        act(() => {
          jest.advanceTimersByTime(SETTLE_MS * 3);
        });
        // The pick (channel 3) is tuned; the stale press (up from 3 would wrap to channel 1) is not applied relative to it; and the
        // opening tune, when the saved-channel read ends, finds something already tuned and does not replace the pick.
        expect(pending.map((p) => p.id)).toEqual(["d"]);
      });

      it("a number typed and committed before the first tune stays: it is not the base of a flush and the opening tune does not replace it", async () => {
        const { pending } = slowOpen({ run: threeRun });
        press("up");
        act(() => mockKeyHandler?.({ eventType: "2", eventKeyAction: 0 }));
        act(() => mockKeyHandler?.({ eventType: "2", eventKeyAction: 1 }));
        act(() => {
          jest.advanceTimersByTime(LAST_CHANNEL_READ_MS);
        });
        act(() => {
          jest.advanceTimersByTime(SETTLE_MS * 3);
        });
        // The typed channel (2) is tuned and stays: the queued press is applied to nothing and the opening tune does not replace it.
        expect(pending.map((p) => p.id)).toEqual(["c"]);
      });
    });

    it("a screen that opens in the background tunes nothing, so the press queued meanwhile is not applied; the tune on return is a plain one", async () => {
      app = fakeAppState("background");
      const { pending } = slowOpen();
      press("up");
      act(() => {
        jest.advanceTimersByTime(LAST_CHANNEL_READ_MS);
      });
      expect(pending).toHaveLength(0);
      app.send("active");
      act(() => {
        jest.advanceTimersByTime(LAST_CHANNEL_READ_MS);
      });
      act(() => {
        jest.advanceTimersByTime(SETTLE_MS * 3);
      });
      expect(pending.map((p) => p.id)).toEqual(["a"]);
    });

    it("a press made after the first tune started but before the screen has committed it is a normal press, not queued", async () => {
      const { pending } = slowOpen();
      // One batch: the read's timer starts the first tune, and the key arrives before React has rendered the new channel.
      act(() => {
        jest.advanceTimersByTime(LAST_CHANNEL_READ_MS);
        mockKeyHandler?.({ eventType: "up", eventKeyAction: 0 });
        mockKeyHandler?.({ eventType: "up", eventKeyAction: 1 });
      });
      act(() => {
        jest.advanceTimersByTime(SETTLE_MS + 1);
      });
      expect(pending.map((p) => p.id)).toEqual(["a", "c"]);
    });

    it("a key still held when the first tune lands is a held key: it tunes on its release, not by the settle alone", async () => {
      const { pending } = slowOpen({ run: threeRun });
      act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 0 }));
      act(() => {
        jest.advanceTimersByTime(LAST_CHANNEL_READ_MS);
      });
      expect(pending.map((p) => p.id)).toEqual(["a"]);
      // Down: the settle alone does not tune it (as for a held flip); its release does.
      act(() => {
        jest.advanceTimersByTime(SETTLE_MS + 1);
      });
      expect(pending.map((p) => p.id)).toEqual(["a"]);
      act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 1 }));
      act(() => {
        jest.advanceTimersByTime(1);
      });
      expect(pending.map((p) => p.id)).toEqual(["a", "c"]);
    });
  });

  describe("the last channel is remembered, and the screen opens on it (Fire's LastChannelStore, S1.4.2)", () => {
    const keeper = (saved: unknown, write = true) => {
      const read = jest.fn(() =>
        saved instanceof Error
          ? Promise.reject(saved)
          : Promise.resolve(saved as never),
      );
      const writes: unknown[] = [];
      return {
        keeper: {
          read,
          write: jest.fn((channel: unknown) => {
            writes.push(channel);
            return Promise.resolve(write);
          }),
        },
        read,
        writes,
      };
    };
    const open = async (
      lastChannel: ReturnType<typeof keeper>["keeper"],
      over: Partial<LiveScreenProps> = {},
    ) => {
      const { source, pending } = fakePlayback();
      mount(source, { lastChannel, ...over });
      await act(async () => {
        await Promise.resolve();
      });
      return { source, pending };
    };

    it("opens on the saved channel instead of the first", async () => {
      const { keeper: k } = keeper({ id: "ch-2", number: 2 });
      const { pending } = await open(k);
      expect(pending.map((p) => p.id)).toEqual(["c"]);
    });

    it("opens on the first channel when nothing is saved, or the read fails", async () => {
      for (const saved of [null, new Error("synthetic")]) {
        const { keeper: k } = keeper(saved);
        const { pending } = await open(k);
        expect(pending.map((p) => p.id)).toEqual(["a"]);
        act(() => mounted?.unmount());
      }
    });

    it("a saved channel that has left lands on its neighbour by number", async () => {
      // Channels 1 and 2 exist; the saved channel (id ch-9, number 1) is gone: the next higher number than 1 is channel 2.
      const { keeper: k } = keeper({ id: "ch-9", number: 1 });
      const { pending } = await open(k);
      expect(pending.map((p) => p.id)).toEqual(["c"]);
    });

    it("a read that never answers does not hold the screen: it opens on the first channel after a short wait, and a late answer is ignored", async () => {
      let late: (saved: unknown) => void = () => undefined;
      const { source, pending } = fakePlayback();
      const write = jest.fn(() => Promise.resolve(true));
      mount(source, {
        lastChannel: {
          read: () =>
            new Promise((resolve) => {
              late = resolve as (saved: unknown) => void;
            }),
          write,
        } as never,
      });
      await act(async () => {
        await Promise.resolve();
      });
      expect(pending).toHaveLength(0);
      act(() => {
        jest.advanceTimersByTime(LAST_CHANNEL_READ_MS);
      });
      expect(pending.map((p) => p.id)).toEqual(["a"]);
      // The record turns up after the screen has opened: nothing is tuned for it.
      await act(async () => {
        late({ id: "ch-2", number: 2 });
        await Promise.resolve();
      });
      expect(pending.map((p) => p.id)).toEqual(["a"]);
      // Nor is the stand-in channel written over the record that was not read.
      expect(write).not.toHaveBeenCalled();
    });

    it("an answer in time opens on the saved channel once, and the timeout does nothing after it", async () => {
      const { keeper: k } = keeper({ id: "ch-2", number: 2 });
      const { pending } = await open(k);
      act(() => {
        jest.advanceTimersByTime(LAST_CHANNEL_READ_MS * 2);
      });
      expect(pending.map((p) => p.id)).toEqual(["c"]);
    });

    describe("a first visit opens the guide once, over the first channel (Fire's onFirstVisit, #94)", () => {
      const guideOpen = () => mockGuideProps !== null;

      it("when the store has nothing saved, the guide opens after the first channel is tuned", async () => {
        const { keeper: k } = keeper(null);
        const { pending } = await open(k);
        expect(pending.map((p) => p.id)).toEqual(["a"]);
        expect(guideOpen()).toBe(true);
      });

      it("not when a channel is saved", async () => {
        const { keeper: k } = keeper({ id: "ch-2", number: 2 });
        await open(k);
        expect(guideOpen()).toBe(false);
      });

      it("not when a keeper's read rejects (the real store never does) or hangs past the read limit: nothing is known then", async () => {
        const { keeper: failing } = keeper(new Error("synthetic"));
        await open(failing);
        expect(guideOpen()).toBe(false);
        act(() => mounted?.unmount());
        mockGuideProps = null;
        const { source } = fakePlayback();
        mount(source, {
          lastChannel: {
            read: () => new Promise(() => undefined),
            write: jest.fn(() => Promise.resolve(true)),
          } as never,
        });
        act(() => {
          jest.advanceTimersByTime(LAST_CHANNEL_READ_MS);
        });
        expect(guideOpen()).toBe(false);
      });

      // The real store, as the Fire's FileLastChannelStore: an unreadable or damaged record reads as nothing saved (`load` is null "when none
      // is saved or the saved value can't be read", and `firstVisit = saved == null`), so it is a first visit there too.
      describe("through the real LastChannelStore (Fire: unreadable and damaged read as nothing saved)", () => {
        const SERVER = "0123456789abcdef0123456789abcdef";
        const USER = "fedcba9876543210fedcba9876543210";
        const realKeeper = (getItem: () => Promise<string | null>): never =>
          lastChannelKeeper(
            new LastChannelStore({
              getItem,
              setItem: () => Promise.resolve(),
              removeItem: () => Promise.resolve(),
            }),
            SERVER,
            USER,
          ) as never;

        it("a store that throws on the read opens the guide, as an unreadable file does in the Fire", async () => {
          await open(realKeeper(() => Promise.reject(new Error("synthetic"))));
          expect(guideOpen()).toBe(true);
        });

        it("a damaged record (a blank id) opens it", async () => {
          await open(realKeeper(() => Promise.resolve("   \n5")));
          expect(guideOpen()).toBe(true);
        });

        it("a record that is there does not", async () => {
          await open(realKeeper(() => Promise.resolve("ch-2\n2")));
          expect(guideOpen()).toBe(false);
        });
      });

      it("a viewer's action inside the read (a number typed and committed) means no first-visit guide", async () => {
        let answer: (saved: null) => void = () => undefined;
        const { source, pending } = fakePlayback();
        mount(source, {
          lastChannel: {
            read: () =>
              new Promise((resolve) => {
                answer = resolve as (saved: null) => void;
              }),
            write: jest.fn(() => Promise.resolve(true)),
          } as never,
        });
        act(() => mockKeyHandler?.({ eventType: "2", eventKeyAction: 0 }));
        act(() => mockKeyHandler?.({ eventType: "2", eventKeyAction: 1 }));
        await act(async () => {
          answer(null);
          await Promise.resolve();
        });
        expect(pending.map((p) => p.id)).toEqual(["c"]);
        expect(guideOpen()).toBe(false);
      });

      it("a first channel that is in a slate still opens it, as the Fire's onFirstVisit follows the landing, not the picture", async () => {
        jest.setSystemTime(DAY_START + 70 * MIN);
        const { keeper: k } = keeper(null);
        await open(k);
        expect(guideOpen()).toBe(true);
      });

      it("a screen that opens in the background opens it once on return: the opening code runs a second time then", async () => {
        app = fakeAppState("background");
        const { keeper: k } = keeper(null);
        const { source } = fakePlayback();
        mount(source, { lastChannel: k });
        await act(async () => {
          await Promise.resolve();
        });
        expect(guideOpen()).toBe(false);
        app.send("active");
        await act(async () => {
          await Promise.resolve();
        });
        expect(guideOpen()).toBe(true);
      });

      it("not when the viewer chose the channel (the Channels screen)", async () => {
        const { keeper: k } = keeper(null);
        await open(k, { startChannel: 1 });
        expect(guideOpen()).toBe(false);
      });

      it("the guide it opens carries the first visit's note; one the viewer opens later does not", async () => {
        let pressBack: () => boolean = () => false;
        jest
          .spyOn(BackHandler, "addEventListener")
          .mockImplementation((_event, handler) => {
            pressBack = handler as () => boolean;
            return { remove: jest.fn() } as unknown as ReturnType<
              typeof BackHandler.addEventListener
            >;
          });
        const { keeper: k } = keeper(null);
        await open(k);
        const note = () => mockGuideProps?.firstVisitNote;
        expect(note()).toBe(true);
        act(() => mockGuideProps?.onClose());
        mockGuideProps = null;
        act(() => {
          pressBack();
        });
        expect(guideOpen()).toBe(true);
        expect(note()).toBeFalsy();
      });

      it("after the guide has opened, the app leaving and returning (a retune of the channel that was on) does not open it again", async () => {
        const { keeper: k } = keeper(null);
        const { pending } = await open(k);
        expect(guideOpen()).toBe(true);
        // The viewer picks a channel on the guide (which closes it); the app leaves and returns, and the store still says nothing saved.
        act(() => mockGuideProps?.onTune(1));
        mockGuideProps = null;
        app.send("background");
        app.send("active");
        await act(async () => {
          await Promise.resolve();
        });
        expect(pending.length).toBeGreaterThanOrEqual(2);
        expect(guideOpen()).toBe(false);
      });

      it("the switch off (firstVisitGuide: false) opens nothing, as before", async () => {
        const { keeper: k } = keeper(null);
        await open(k, { firstVisitGuide: false });
        expect(guideOpen()).toBe(false);
      });

      it("a flip pressed before the first channel is not applied under the guide", async () => {
        const { keeper: k } = keeper(null);
        const { source, pending } = fakePlayback();
        mount(source, { lastChannel: k });
        act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 0 }));
        act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 1 }));
        await act(async () => {
          await Promise.resolve();
        });
        act(() => {
          jest.advanceTimersByTime(SETTLE_MS * 3);
        });
        expect(guideOpen()).toBe(true);
        expect(pending.map((p) => p.id)).toEqual(["a"]);
      });
    });

    it("the channel the viewer picked on the Channels screen wins, and nothing is read", async () => {
      const { keeper: k, read } = keeper({ id: "ch-2", number: 2 });
      const { pending } = await open(k, { startChannel: 1 });
      expect(pending.map((p) => p.id)).toEqual(["a"]);
      expect(read).not.toHaveBeenCalled();
    });

    it("saves the channel's id and number when a channel is tuned, once for a channel, not at each block", async () => {
      const { keeper: k, writes } = keeper(null);
      // Nothing saved is a first visit, which opens the guide over the picture: not what this test is about.
      const { pending } = await open(k, { firstVisitGuide: false });
      await act(async () => pending[0].answer(TARGET));
      expect(writes).toEqual([{ id: "ch-1", number: 1 }]);
      // The block ends and the next one on the same channel is tuned: not a new channel, no new save.
      act(() => {
        jest.advanceTimersByTime(81 * MIN);
      });
      expect(writes).toEqual([{ id: "ch-1", number: 1 }]);
      act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 0 }));
      act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 1 }));
      act(() => {
        jest.advanceTimersByTime(SETTLE_MS + 1);
      });
      expect(writes).toEqual([
        { id: "ch-1", number: 1 },
        { id: "ch-2", number: 2 },
      ]);
    });

    const flipUp = () => {
      act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 0 }));
      act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 1 }));
      act(() => {
        jest.advanceTimersByTime(SETTLE_MS + 1);
      });
    };
    const withKeeper = (
      source: PlaybackSource,
      lastChannel: ReturnType<typeof keeper>["keeper"] | null,
    ) => {
      act(() => {
        mounted?.update(
          <LiveScreen
            kidsLock={null}
            run={RUN}
            playback={source}
            onExit={jest.fn()}
            firstVisitGuide={false}
            lastChannel={lastChannel}
          />,
        );
      });
    };

    it("a keeper swapped mid-session gets the next channel, and the old one gets nothing more", async () => {
      const first = keeper(null);
      const second = keeper(null);
      const { source, pending } = await open(first.keeper, {
        firstVisitGuide: false,
      });
      await act(async () => pending[0].answer(TARGET));
      expect(first.writes).toEqual([{ id: "ch-1", number: 1 }]);
      withKeeper(source, second.keeper);
      flipUp();
      expect(first.writes).toEqual([{ id: "ch-1", number: 1 }]);
      expect(second.writes).toEqual([{ id: "ch-2", number: 2 }]);
    });

    it("a keeper that appears after the number was recorded: that channel is not written for it, the next one is", async () => {
      const { source, pending } = fakePlayback();
      mount(source, { firstVisitGuide: false });
      await act(async () => pending[0].answer(TARGET));
      const late = keeper(null);
      withKeeper(source, late.keeper);
      expect(late.writes).toEqual([]);
      flipUp();
      expect(late.writes).toEqual([{ id: "ch-2", number: 2 }]);
    });

    it("does not write again the channel it opened on", async () => {
      const { keeper: k, writes } = keeper({ id: "ch-2", number: 2 });
      await open(k);
      expect(writes).toEqual([]);
    });

    it("a write that fails is not shown and does not stop the tune", async () => {
      const { keeper: k } = keeper(null, false);
      const { pending } = await open(k);
      await act(async () => pending[0].answer(TARGET));
      expect(controller().start).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(mounted?.toJSON())).not.toContain("TECHNICAL");
    });

    it("without a keeper nothing is read or written", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(TARGET));
      expect(pending.map((p) => p.id)).toEqual(["a"]);
    });
  });

  describe("restored days are laid out behind the picture (#903)", () => {
    it("waits for the first picture and WARM_LAYOUTS_DELAY_MS more", async () => {
      const warm = jest.spyOn(plan, "warmLayouts").mockResolvedValue();
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(TARGET));
      act(() => {
        jest.advanceTimersByTime(10 * WARM_LAYOUTS_DELAY_MS);
      });
      expect(warm).not.toHaveBeenCalled();
      act(() => controller().deps.onPlaying());
      act(() => {
        jest.advanceTimersByTime(WARM_LAYOUTS_DELAY_MS - 1);
      });
      expect(warm).not.toHaveBeenCalled();
      act(() => {
        jest.advanceTimersByTime(1);
      });
      expect(warm).toHaveBeenCalledTimes(1);
      expect(warm.mock.calls[0][0]).toBe(RUN.days);
      expect(warm.mock.calls[0][1]?.isLive?.()).toBe(true);
      warm.mockRestore();
    });

    it("stops for a later tune and goes on once its picture is up", async () => {
      const warm = jest.spyOn(plan, "warmLayouts").mockResolvedValue();
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(TARGET));
      act(() => controller().deps.onPlaying());
      act(() => {
        jest.advanceTimersByTime(WARM_LAYOUTS_DELAY_MS);
      });
      act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 0 }));
      act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 1 }));
      // The flip settles, then its tune is asked for.
      await act(async () => {
        jest.advanceTimersByTime(1_000);
      });
      expect(warm.mock.calls[0][1]?.isLive?.()).toBe(false);
      act(() => {
        jest.advanceTimersByTime(10 * WARM_LAYOUTS_DELAY_MS);
      });
      expect(warm).toHaveBeenCalledTimes(1);
      await act(async () => pending[pending.length - 1].answer(TARGET));
      act(() => controller().deps.onPlaying());
      act(() => {
        jest.advanceTimersByTime(WARM_LAYOUTS_DELAY_MS);
      });
      expect(warm).toHaveBeenCalledTimes(2);
      warm.mockRestore();
    });
  });

  describe("the next day is built ahead, in the background (prepareDays)", () => {
    const boundaryOfDays = earliestEnd(DAYS);
    const withPrepare = (prepareDays: jest.Mock): LineupResult =>
      ({ ...RUN, prepareDays }) as unknown as LineupResult;

    it("asks for the day after the one held, once, PREPARE_DAYS_DELAY_MS after the first picture, not before", async () => {
      const prepareDays = jest.fn((_at: bigint) => Promise.resolve());
      const { source, pending } = fakePlayback();
      mount(source, { run: withPrepare(prepareDays) });
      await act(async () => pending[0].answer(TARGET));
      act(() => controller().deps.onPlaying());
      act(() => {
        jest.advanceTimersByTime(PREPARE_DAYS_DELAY_MS - 1);
      });
      expect(prepareDays).not.toHaveBeenCalled();
      act(() => {
        jest.advanceTimersByTime(1);
      });
      expect(prepareDays).toHaveBeenCalledTimes(1);
      expect(prepareDays.mock.calls[0][0]).toBe(boundaryOfDays);
      act(() => {
        jest.advanceTimersByTime(10 * PREPARE_DAYS_DELAY_MS);
      });
      expect(prepareDays).toHaveBeenCalledTimes(1);
    });

    it("after a sleep past the held day, builds that day before anything tunes (#872)", async () => {
      let finish: () => void = () => undefined;
      const prepareDays = jest.fn(
        (_at: bigint) =>
          new Promise<void>((resolve) => {
            finish = resolve;
          }),
      );
      const daysAt = jest.fn(() => DAYS);
      app = fakeAppState();
      const { source, pending } = fakePlayback();
      mount(source, {
        run: { ...withPrepare(prepareDays), daysAt } as LineupResult,
      });
      await act(async () => pending[0].answer(TARGET));
      app.send("background");
      const asked = pending.length;
      jest.setSystemTime(Number(boundaryOfDays) + MIN);
      app.send("active");
      act(() => {
        jest.advanceTimersByTime(2 * MIN);
      });
      expect(prepareDays).toHaveBeenCalledTimes(1);
      expect(daysAt).not.toHaveBeenCalled();
      expect(pending.length).toBe(asked);
      await act(async () => finish());
      expect(daysAt).toHaveBeenCalled();
    });

    it("builds and tunes nothing when the screen goes while that day is being built (#872)", async () => {
      let finish: () => void = () => undefined;
      const prepareDays = jest.fn(
        () =>
          new Promise<void>((resolve) => {
            finish = resolve;
          }),
      );
      const daysAt = jest.fn(() => DAYS);
      app = fakeAppState();
      const { source, pending } = fakePlayback();
      mount(source, {
        run: { ...withPrepare(prepareDays), daysAt } as LineupResult,
      });
      await act(async () => pending[0].answer(TARGET));
      app.send("background");
      jest.setSystemTime(Number(boundaryOfDays) + MIN);
      app.send("active");
      const asked = pending.length;
      act(() => mounted?.unmount());
      await act(async () => finish());
      expect(pending.length).toBe(asked);
      expect(daysAt).not.toHaveBeenCalled();
    });

    it("waits for a first picture: nothing is asked however long the screen has been open without one", async () => {
      const prepareDays = jest.fn(() => Promise.resolve());
      const { source, pending } = fakePlayback();
      mount(source, { run: withPrepare(prepareDays) });
      await act(async () => pending[0].answer(TARGET));
      act(() => {
        jest.advanceTimersByTime(10 * PREPARE_DAYS_DELAY_MS);
      });
      expect(prepareDays).not.toHaveBeenCalled();
      act(() => controller().deps.onPlaying());
      act(() => {
        jest.advanceTimersByTime(PREPARE_DAYS_DELAY_MS);
      });
      expect(prepareDays).toHaveBeenCalledTimes(1);
    });

    it("is live while the screen is, and not once it has gone: the run that is still building is told to stop", async () => {
      const prepareDays = jest.fn(
        (_at: bigint, _pacing: { isLive: () => boolean }) =>
          new Promise<void>(() => undefined),
      );
      const { source, pending } = fakePlayback();
      mount(source, { run: withPrepare(prepareDays) });
      await act(async () => pending[0].answer(TARGET));
      act(() => controller().deps.onPlaying());
      act(() => {
        jest.advanceTimersByTime(PREPARE_DAYS_DELAY_MS);
      });
      const isLive = prepareDays.mock.calls[0][1].isLive;
      expect(isLive()).toBe(true);
      act(() => mounted?.unmount());
      expect(isLive()).toBe(false);
    });

    it("a screen that goes before the delay asks for nothing", async () => {
      const prepareDays = jest.fn(() => Promise.resolve());
      const { source, pending } = fakePlayback();
      mount(source, { run: withPrepare(prepareDays) });
      await act(async () => pending[0].answer(TARGET));
      act(() => controller().deps.onPlaying());
      act(() => mounted?.unmount());
      act(() => {
        jest.advanceTimersByTime(10 * PREPARE_DAYS_DELAY_MS);
      });
      expect(prepareDays).not.toHaveBeenCalled();
    });

    it("an answer that comes after the screen has gone changes nothing and logs no error (no write to a dead run)", async () => {
      const errors = jest
        .spyOn(console, "error")
        .mockImplementation(() => undefined);
      let finish: () => void = () => undefined;
      const prepareDays = jest.fn(
        () =>
          new Promise<void>((resolve) => {
            finish = resolve;
          }),
      );
      const { source, pending } = fakePlayback();
      mount(source, { run: withPrepare(prepareDays) });
      await act(async () => pending[0].answer(TARGET));
      act(() => controller().deps.onPlaying());
      act(() => {
        jest.advanceTimersByTime(PREPARE_DAYS_DELAY_MS);
      });
      act(() => mounted?.unmount());
      await act(async () => {
        finish();
        await Promise.resolve();
      });
      expect(errors).not.toHaveBeenCalled();
    });

    it("waits while the app is in the background and asks when it is back", async () => {
      const prepareDays = jest.fn(() => Promise.resolve());
      const { source, pending } = fakePlayback();
      mount(source, { run: withPrepare(prepareDays) });
      await act(async () => pending[0].answer(TARGET));
      act(() => controller().deps.onPlaying());
      app.send("background");
      act(() => {
        jest.advanceTimersByTime(PREPARE_DAYS_DELAY_MS);
      });
      expect(prepareDays).not.toHaveBeenCalled();
      app.send("active");
      act(() => {
        jest.advanceTimersByTime(PREPARE_DAYS_DELAY_MS);
      });
      expect(prepareDays).toHaveBeenCalledTimes(1);
    });

    it("a result that cannot build ahead (no prepareDays) is left alone", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(TARGET));
      act(() => controller().deps.onPlaying());
      expect(() =>
        act(() => {
          jest.advanceTimersByTime(10 * PREPARE_DAYS_DELAY_MS);
        }),
      ).not.toThrow();
    });
  });

  describe("Menu tunes the channel before this one, at once (Fire's previous-channel toggle)", () => {
    const press = (eventType: string) => {
      act(() => mockKeyHandler?.({ eventType, eventKeyAction: 0 }));
      act(() => mockKeyHandler?.({ eventType, eventKeyAction: 1 }));
    };
    const flipTo = async (
      pending: { answer: (t: PlaybackTarget) => void }[],
    ) => {
      press("up");
      act(() => {
        jest.advanceTimersByTime(SETTLE_MS + 1);
      });
      await act(async () => pending[pending.length - 1].answer(TARGET));
    };

    it("goes back to the channel before, with no settle, and again forth (a toggle)", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(TARGET));
      await flipTo(pending);
      expect(pending.map((p) => p.id)).toEqual(["a", "c"]);
      press("menu");
      // No wait for a settle: the describe is asked for now.
      expect(pending.map((p) => p.id)).toEqual(["a", "c", "a"]);
      await act(async () => pending[2].answer(TARGET));
      press("menu");
      expect(pending.map((p) => p.id)).toEqual(["a", "c", "a", "c"]);
    });

    it("does nothing when there is no channel before this one, and does not take a flip that is settling", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(TARGET));
      press("menu");
      expect(pending).toHaveLength(1);
      press("up");
      press("menu");
      act(() => {
        jest.advanceTimersByTime(SETTLE_MS + 1);
      });
      expect(pending.map((p) => p.id)).toEqual(["a", "c"]);
    });

    it("is the newest intent: a flip still settling is dropped, not tuned after Menu", async () => {
      // Three channels, so the flip's channel (3) is not Menu's (1).
      const three = [
        dayOf(1, FULL),
        dayOf(2, [[0, 24 * 60, "c", 0]]),
        dayOf(3, [[0, 24 * 60, "d", 0]]),
      ];
      const { source, pending } = fakePlayback();
      mount(source, {
        run: {
          days: three,
          lineup: { catalogVersion: 12, channels: [], movedNotices: [] },
          daysAt: () => three,
          describe: () => null,
        } as unknown as LineupResult,
      });
      await act(async () => pending[0].answer(TARGET));
      await flipTo(pending);
      press("up");
      press("menu");
      act(() => {
        jest.advanceTimersByTime(SETTLE_MS + 1);
      });
      expect(pending.map((p) => p.id)).toEqual(["a", "c", "a"]);
    });

    it("no longer opens the banner (Select does)", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(TARGET));
      act(() => controller().deps.onPlaying());
      act(() => {
        jest.advanceTimersByTime(5000);
      });
      const quiet = JSON.stringify(mounted?.toJSON());
      press("menu");
      expect(JSON.stringify(mounted?.toJSON())).toBe(quiet);
      press("select");
      expect(JSON.stringify(mounted?.toJSON())).not.toBe(quiet);
    });
  });

  describe("OK and Info wait for the picture (Fire `Overlays.shownWatching`), and a held Menu acts once", () => {
    const key = (eventType: string, eventKeyAction: 0 | 1) =>
      act(() => mockKeyHandler?.({ eventType, eventKeyAction }));
    const tap = (eventType: string) => {
      key(eventType, 0);
      key(eventType, 1);
    };
    const shown = () => JSON.stringify(mounted?.toJSON());

    it.each(["select", "info"])(
      "%s does nothing before the picture plays",
      async (eventType) => {
        const { source, pending } = fakePlayback();
        mount(source);
        await act(async () => pending[0].answer(TARGET));
        const standingBy = shown();
        tap(eventType);
        expect(shown()).toBe(standingBy);
      },
    );

    it("OK does nothing while a flip is still choosing", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(TARGET));
      act(() => controller().deps.onPlaying());
      tap("up");
      const choosing = shown();
      tap("select");
      expect(shown()).toBe(choosing);
    });

    it("a repeat of a held Menu does not go back again", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(TARGET));
      tap("up");
      act(() => {
        jest.advanceTimersByTime(SETTLE_MS + 1);
      });
      await act(async () => pending[1].answer(TARGET));
      key("menu", 0);
      await act(async () => pending[2].answer(TARGET));
      key("menu", 0);
      expect(pending).toHaveLength(3);
    });
  });

  describe("a held Up or Down (Fire's HeldFlip and release, #430; the rhythm was seen with an injector)", () => {
    const key = (eventType: string, eventKeyAction: 0 | 1) =>
      act(() => mockKeyHandler?.({ eventType, eventKeyAction }));
    const wait = (ms: number) =>
      act(() => {
        jest.advanceTimersByTime(ms);
      });
    // Ten channels, so a stepping that is not the grid's cannot wrap back to a channel the grid also reaches.
    const three = [
      dayOf(1, FULL),
      ...["c", "d", "e", "f", "g", "h", "i", "j", "k"].map((item, n) =>
        dayOf(n + 2, [[0, 24 * 60, item, 0]]),
      ),
    ];
    const mountFour = async () => {
      const { source, pending } = fakePlayback();
      mount(source, {
        run: {
          days: three,
          lineup: { catalogVersion: 12, channels: [], movedNotices: [] },
          daysAt: () => three,
          describe: () => null,
        } as unknown as LineupResult,
      });
      await act(async () => pending[0].answer(TARGET));
      return pending;
    };

    it("tunes nothing while the key is down, and once, the channel it reached, when it comes up", async () => {
      const pending = await mountFour();
      key("up", 0);
      // The injector's rhythm: a first repeat after 0.55 s, then every 0.20 s. Steps: the press (2), 0.55 s (3), 0.75 s (4).
      await wait(550);
      key("up", 0);
      await wait(200);
      key("up", 0);
      await wait(100);
      expect(pending).toHaveLength(1);
      key("up", 1);
      await wait(SETTLE_MS + 1);
      expect(pending.map((p) => p.id)).toEqual(["a", "e"]);
    });

    it("steps by the grid, not by every repeat of a fast remote", async () => {
      const pending = await mountFour();
      key("up", 0);
      // A remote repeating every 50 ms for 700 ms: grid points at 400 and 650 only, so three steps in all (the press).
      for (let t = 0; t < 700; t += 50) {
        await wait(50);
        key("up", 0);
      }
      key("up", 1);
      await wait(SETTLE_MS + 1);
      // Press (2), 400 ms (3), 650 ms (4): channel 4's item.
      expect(pending.map((p) => p.id)).toEqual(["a", "e"]);
    });

    it("a release of ANOTHER key between the repeats does not make the next repeat a fresh press", async () => {
      const pending = await mountFour();
      key("up", 0);
      // The same fast remote, with a stray release of a different key event after every repeat.
      for (let t = 0; t < 700; t += 50) {
        await wait(50);
        key("up", 0);
        key("dpad_up", 1);
      }
      key("up", 1);
      await wait(SETTLE_MS + 1);
      // The grid still holds: press (2), 400 ms (3), 650 ms (4), channel 4's item, not channel 15 wrapped.
      expect(pending.map((p) => p.id)).toEqual(["a", "e"]);
    });

    it("a tap tunes 400 ms after its press, as before", async () => {
      const pending = await mountFour();
      key("up", 0);
      key("up", 1);
      await wait(SETTLE_MS - 1);
      expect(pending).toHaveLength(1);
      await wait(1);
      expect(pending.map((p) => p.id)).toEqual(["a", "c"]);
    });

    it("tunes by the fallback when the release never arrives", async () => {
      const pending = await mountFour();
      key("up", 0);
      await wait(999);
      expect(pending).toHaveLength(1);
      await wait(1);
      expect(pending.map((p) => p.id)).toEqual(["a", "c"]);
    });
  });

  describe("the one fallback of a tune that ran as a stream (Fire's TuneController: a failed first attempt on a route that is not a transcode)", () => {
    const STREAM_TARGET = {
      kind: "hlsMse",
      tag: "copy",
      route: "stream",
      pin: "src00002",
      sessionKey: 7,
    } as unknown as PlaybackTarget;
    const TRANSCODE_TARGET = {
      kind: "hlsMse",
      tag: "enc",
      route: "transcode",
    } as unknown as PlaybackTarget;

    it("describes again once, forced, with the same version, at the same offset, under the same tune", async () => {
      const failed = jest.spyOn(LiveReporting.prototype, "failed");
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(STREAM_TARGET));
      act(() => controller().deps.onError("stream"));
      // The failure's fallback does not close the report (the miss's does): the error path never reached a second close.
      expect(failed).not.toHaveBeenCalled();
      expect(pending).toHaveLength(2);
      expect(pending[1].id).toBe(pending[0].id);
      expect(pending[1].offsetMs).toBe(pending[0].offsetMs);
      expect(pending[1].options).toEqual({
        forceTranscode: true,
        sourceId: "src00002",
      });
      // No card, no retry-of-the-block yet: the fallback came first.
      expect(JSON.stringify(mounted?.toJSON())).not.toContain(
        "TECHNICAL DIFFICULTIES",
      );
      // The player is kept: only its engine is dropped, and that starts before the second answer comes.
      expect(controller().dropEngine).toHaveBeenCalledTimes(1);
      expect(controller().stop).not.toHaveBeenCalled();
      await act(async () => pending[1].answer(TRANSCODE_TARGET));
      expect(controller().start).toHaveBeenLastCalledWith(TRANSCODE_TARGET, {
        keepPlayer: true,
      });
    });

    it("never twice for one tune: the fallback's own failure goes to the block's retry and then the slate", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(STREAM_TARGET));
      act(() => controller().deps.onError("stream"));
      await act(async () => pending[1].answer(TRANSCODE_TARGET));
      // The forced attempt fails: it ran as a transcode, so no second fallback; the block's retry takes it (a new tune).
      act(() => controller().deps.onError("stream"));
      expect(pending).toHaveLength(3);
      expect(pending[2].options).toBeUndefined();
      await act(async () => pending[2].answer(TRANSCODE_TARGET));
      act(() => controller().deps.onError("stream"));
      expect(pending).toHaveLength(3);
      expect(JSON.stringify(mounted?.toJSON())).toContain(
        "TECHNICAL DIFFICULTIES",
      );
    });

    it("one flag per tune: even a forced describe that comes back as a stream cannot fall back a second time", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(STREAM_TARGET));
      act(() => controller().deps.onError("stream"));
      expect(pending[1].options?.forceTranscode).toBe(true);
      // A server that ignored the force: the answer is a copy again.
      await act(async () => pending[1].answer(STREAM_TARGET));
      act(() => controller().deps.onError("stream"));
      // The block's retry (a new tune, not forced), never a second forced describe for this tune.
      expect(pending).toHaveLength(3);
      expect(pending[2].options).toBeUndefined();
    });

    it("not for an attempt that already transcoded", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(TRANSCODE_TARGET));
      act(() => controller().deps.onError("player"));
      // The block's quiet retry, not a forced describe.
      expect(pending).toHaveLength(2);
      expect(pending[1].options).toBeUndefined();
    });

    it("not for a timeout", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(STREAM_TARGET));
      act(() => controller().deps.onError("timeout"));
      expect(pending).toHaveLength(1);
      expect(JSON.stringify(mounted?.toJSON())).toContain(
        "TECHNICAL DIFFICULTIES",
      );
    });

    it.each([401, 403])(
      "not for an HTTP %i: that is the session's business, never a transcode",
      async (status) => {
        const { source, pending } = fakePlayback();
        mount(source);
        await act(async () => pending[0].answer(STREAM_TARGET));
        act(() => controller().deps.onError("stream", status));
        expect(pending.every((p) => p.options === undefined)).toBe(true);
        // The rest of the failure path is untouched: the block's one retry (a plain describe) still runs.
        expect(pending).toHaveLength(2);
      },
    );

    it("another HTTP status still falls back", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(STREAM_TARGET));
      act(() => controller().deps.onError("stream", 404));
      expect(pending[1]?.options?.forceTranscode).toBe(true);
    });

    it("a new tune starts without the fallback taken", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(STREAM_TARGET));
      act(() => controller().deps.onError("stream"));
      await act(async () => pending[1].answer(TRANSCODE_TARGET));
      // The viewer flips: a new tune whose first attempt is a stream again may fall back.
      act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 0 }));
      act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 1 }));
      act(() => {
        jest.advanceTimersByTime(SETTLE_MS + 1);
      });
      const flipped = pending.length - 1;
      await act(async () => pending[flipped].answer(STREAM_TARGET));
      act(() => controller().deps.onError("stream"));
      expect(pending[pending.length - 1].options?.forceTranscode).toBe(true);
    });
  });

  describe("a landing miss takes the same single fallback (the picture plays, but later than it was asked to start)", () => {
    const STREAM_TARGET = {
      kind: "hlsMse",
      tag: "copy",
      route: "stream",
      pin: "src00002",
      sessionKey: 7,
    } as unknown as PlaybackTarget;
    const TRANSCODE_TARGET = {
      kind: "hlsMse",
      tag: "enc",
      route: "transcode",
    } as unknown as PlaybackTarget;

    it("the screen asks for the player reuse (the controller's kill switch is on)", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(STREAM_TARGET));
      expect((controller().deps as { reusePlayer?: boolean }).reusePlayer).toBe(
        true,
      );
    });

    describe("a copy that failed on the player is remembered for its item", () => {
      const ranFor = async (
        trigger: (c: ReturnType<typeof controller>) => void,
      ) => {
        const { source, pending } = fakePlayback();
        mount(source);
        await act(async () => pending[0].answer(STREAM_TARGET));
        act(() => trigger(controller()));
        return { source, pending };
      };

      it("a player or decode error that ran the fallback: remembered once, by the item id and nothing else", async () => {
        const { source, pending } = await ranFor((c) =>
          c.deps.onError("player"),
        );
        expect(pending).toHaveLength(2);
        expect(source.rememberFailedCopy).toHaveBeenCalledTimes(1);
        // By the item id and the sign-in key the stream was described under (not whoever is signed in when the error comes).
        expect(source.rememberFailedCopy).toHaveBeenCalledWith(
          pending[0].id,
          7,
        );
      });

      it("a stream failure with no status, a landing miss, and a 404, 408, 429 or any 5xx but 500 say nothing certain: not remembered, though the fallback runs", async () => {
        for (const trigger of [
          (c: ReturnType<typeof controller>) => c.deps.onError("stream"),
          (c: ReturnType<typeof controller>) => c.deps.onLandingMiss(),
          (c: ReturnType<typeof controller>) => c.deps.onError("stream", 404),
          (c: ReturnType<typeof controller>) => c.deps.onError("stream", 408),
          (c: ReturnType<typeof controller>) => c.deps.onError("stream", 429),
          // The other 5xx are usually short-lived (a gateway timeout, a server restarting, overload): only a plain 500 counts.
          (c: ReturnType<typeof controller>) => c.deps.onError("stream", 501),
          (c: ReturnType<typeof controller>) => c.deps.onError("stream", 502),
          (c: ReturnType<typeof controller>) => c.deps.onError("stream", 503),
          (c: ReturnType<typeof controller>) => c.deps.onError("stream", 504),
          (c: ReturnType<typeof controller>) => c.deps.onError("stream", 599),
        ]) {
          const { source, pending } = await ranFor(trigger);
          expect(pending).toHaveLength(2);
          expect(source.rememberFailedCopy).not.toHaveBeenCalled();
          act(() => mounted?.unmount());
        }
      });

      // A server error (a 5xx) on the copy, followed by the fallback: the item is broken on the server (a missing file answers 500 on a
      // segment), so a repeat tune skips the copy. Only this signal: the same status ranges the fail-fast reports.
      it("a 500 on the stream that ran the fallback is remembered, once, by the item id and the sign-in key", async () => {
        for (const status of [500]) {
          const { source, pending } = await ranFor((c) =>
            c.deps.onError("stream", status),
          );
          expect(pending).toHaveLength(2);
          expect(source.rememberFailedCopy).toHaveBeenCalledTimes(1);
          expect(source.rememberFailedCopy).toHaveBeenCalledWith(
            pending[0].id,
            7,
          );
          act(() => mounted?.unmount());
        }
      });

      it("the fallback's own 5xx does not remember again (the one fallback is taken, and a transcode has none)", async () => {
        const { source, pending } = await ranFor((c) =>
          c.deps.onError("stream", 500),
        );
        await act(async () => pending[1].answer(TRANSCODE_TARGET));
        act(() => controller().deps.onError("stream", 500));
        expect(source.rememberFailedCopy).toHaveBeenCalledTimes(1);
      });

      it("a timeout, a 401 and a 403 get no fallback and are not remembered", async () => {
        for (const trigger of [
          (c: ReturnType<typeof controller>) => c.deps.onError("timeout"),
          (c: ReturnType<typeof controller>) => c.deps.onError("stream", 401),
          (c: ReturnType<typeof controller>) => c.deps.onError("stream", 403),
        ]) {
          const { source } = await ranFor(trigger);
          expect(source.rememberFailedCopy).not.toHaveBeenCalled();
          act(() => mounted?.unmount());
        }
      });

      it("a player error on a tune that was a transcode has no fallback and is not remembered", async () => {
        const { source, pending } = fakePlayback();
        mount(source);
        await act(async () => pending[0].answer(TRANSCODE_TARGET));
        act(() => controller().deps.onError("player"));
        expect(source.rememberFailedCopy).not.toHaveBeenCalled();
      });

      it("the fallback's own failure does not remember again (the one fallback is taken)", async () => {
        const { source, pending } = await ranFor((c) =>
          c.deps.onError("player"),
        );
        await act(async () => pending[1].answer(TRANSCODE_TARGET));
        act(() => controller().deps.onError("player"));
        expect(source.rememberFailedCopy).toHaveBeenCalledTimes(1);
      });
    });

    it("the fallback drops the engine and does not release the player at its ask", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(STREAM_TARGET));
      const first = controller();
      expect(first.stop).not.toHaveBeenCalled();
      act(() => first.deps.onError("stream"));
      expect(first.dropEngine).toHaveBeenCalledTimes(1);
      expect(first.stop).not.toHaveBeenCalled();
    });

    it("a fallback describe that fails after the engine was dropped stops the player, so none sits paused on the screen", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(STREAM_TARGET));
      const first = controller();
      act(() => first.deps.onError("stream"));
      expect(first.dropEngine).toHaveBeenCalledTimes(1);
      expect(first.stop).not.toHaveBeenCalled();
      await act(async () => pending[1].reject());
      expect(first.stop).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(mounted?.toJSON())).toContain(
        "TECHNICAL DIFFICULTIES",
      );
    });

    it("a fallback describe that finds nothing to play stops the player and shows the card", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(STREAM_TARGET));
      const first = controller();
      act(() => first.deps.onError("stream"));
      await act(async () =>
        pending[1].answer({
          kind: "none",
          reason: "UNAVAILABLE",
        } as unknown as PlaybackTarget),
      );
      expect(first.stop).toHaveBeenCalledTimes(1);
      expect(first.start).toHaveBeenCalledTimes(1);
    });

    it("a copy that missed is described again once: forced, the same version, the same place, the abandoned encode dropped, the player kept", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(STREAM_TARGET));
      const first = controller();
      act(() => first.deps.onLandingMiss());
      expect(first.dropEngine).toHaveBeenCalled();
      expect(pending).toHaveLength(2);
      expect(pending[1].id).toBe(pending[0].id);
      expect(pending[1].offsetMs).toBe(pending[0].offsetMs);
      expect(pending[1].options).toEqual({
        forceTranscode: true,
        sourceId: "src00002",
      });
      await act(async () => pending[1].answer(TRANSCODE_TARGET));
      expect(controller().start).toHaveBeenLastCalledWith(TRANSCODE_TARGET, {
        keepPlayer: true,
      });
    });

    it("the retry's own miss, or a second miss, takes no further fallback and no block retry", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(STREAM_TARGET));
      act(() => controller().deps.onLandingMiss());
      await act(async () => pending[1].answer(TRANSCODE_TARGET));
      act(() => controller().deps.onLandingMiss());
      act(() => controller().deps.onLandingMiss());
      expect(pending).toHaveLength(2);
      expect(JSON.stringify(mounted?.toJSON())).not.toContain(
        "TECHNICAL DIFFICULTIES",
      );
    });

    it("one flag per tune, shared with a failure: a failure after the fallback goes to the block's retry, not a second fallback", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(STREAM_TARGET));
      act(() => controller().deps.onLandingMiss());
      // A server that ignored the force: a copy again, which fails.
      await act(async () => pending[1].answer(STREAM_TARGET));
      act(() => controller().deps.onError("stream"));
      expect(pending).toHaveLength(3);
      expect(pending[2].options).toBeUndefined();
    });

    it("and the other way round: a copy that failed and fell back is not given a second one for a miss", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(STREAM_TARGET));
      act(() => controller().deps.onError("stream"));
      await act(async () => pending[1].answer(STREAM_TARGET));
      act(() => controller().deps.onLandingMiss());
      expect(pending).toHaveLength(2);
    });

    it("is inert for a transcode, which has nowhere to fall to", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(TRANSCODE_TARGET));
      act(() => controller().deps.onLandingMiss());
      expect(pending).toHaveLength(1);
      expect(controller().stop).not.toHaveBeenCalled();
    });

    it("not for a player that is no longer the tune's (a describe is in flight)", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(STREAM_TARGET));
      const old = controller();
      act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 0 }));
      act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 1 }));
      act(() => {
        jest.advanceTimersByTime(SETTLE_MS + 1);
      });
      const before = pending.length;
      act(() => old.deps.onLandingMiss());
      expect(pending).toHaveLength(before);
    });

    it("a new tune has its own fallback", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(STREAM_TARGET));
      act(() => controller().deps.onLandingMiss());
      await act(async () => pending[1].answer(TRANSCODE_TARGET));
      act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 0 }));
      act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 1 }));
      act(() => {
        jest.advanceTimersByTime(SETTLE_MS + 1);
      });
      await act(async () => pending[pending.length - 1].answer(STREAM_TARGET));
      act(() => controller().deps.onLandingMiss());
      expect(pending[pending.length - 1].options?.forceTranscode).toBe(true);
    });

    it("tells the report the play stopped while the replacement loads", async () => {
      const failed = jest.spyOn(LiveReporting.prototype, "failed");
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(STREAM_TARGET));
      act(() => controller().deps.onLandingMiss());
      expect(failed).toHaveBeenCalledTimes(1);
    });
  });

  describe("a failed play: one retry per block, none after a timeout (Fire's Sitting: BlockRetries, Dead(timedOut))", () => {
    it("retunes the same block once, from the clock, with no card, and frees the failed stream", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(TARGET));
      act(() => controller().deps.onError("stream"));
      expect(JSON.stringify(mounted?.toJSON())).not.toContain(
        "TECHNICAL DIFFICULTIES",
      );
      expect(source.release).toHaveBeenCalledTimes(1);
      // A new describe of the same item is asked for, at the clock's place.
      expect(pending.map((p) => p.id)).toEqual(["a", "a"]);
      await act(async () => pending[1].answer(NEXT_TARGET));
      expect(controller().start).toHaveBeenLastCalledWith(NEXT_TARGET);
    });

    it("shows the card when the retry fails too, and tunes nothing more for that block", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(TARGET));
      act(() => controller().deps.onError("stream"));
      await act(async () => pending[1].answer(NEXT_TARGET));
      act(() => controller().deps.onError("player"));
      expect(JSON.stringify(mounted?.toJSON())).toContain(
        "TECHNICAL DIFFICULTIES",
      );
      expect(pending).toHaveLength(2);
    });

    it("does not retry a timeout: the card at once", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(TARGET));
      act(() => controller().deps.onError("timeout"));
      expect(JSON.stringify(mounted?.toJSON())).toContain(
        "TECHNICAL DIFFICULTIES",
      );
      expect(pending).toHaveLength(1);
      expect(source.release).toHaveBeenCalledTimes(1);
    });

    it("a timeout after the retry was taken is the card too, and a timeout does not use the retry up", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(TARGET));
      act(() => controller().deps.onError("timeout"));
      // The viewer tunes the block again: its one retry is still there.
      act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 0 }));
      act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 1 }));
      act(() => {
        jest.advanceTimersByTime(SETTLE_MS + 1);
      });
      expect(pending.length).toBeGreaterThan(1);
    });

    it("the next block has its own retry", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(TARGET));
      act(() => controller().deps.onError("stream"));
      await act(async () => pending[1].answer(NEXT_TARGET));
      act(() => controller().deps.onError("stream"));
      expect(JSON.stringify(mounted?.toJSON())).toContain(
        "TECHNICAL DIFFICULTIES",
      );
      // The slate (60 to 90 minutes) and then item b (from 90): a new block, asked just after minute 90.
      act(() => {
        jest.advanceTimersByTime(80 * MIN + 1_000);
      });
      const before = pending.length;
      expect(before).toBeGreaterThanOrEqual(2);
      await act(async () => pending[before - 1]?.answer(TARGET));
      act(() => controller().deps.onError("stream"));
      expect(pending.length).toBe(before + 1);
    });
  });

  it("releases the source when the player fails, and shows the failure card", async () => {
    const { source, pending } = fakePlayback();
    mount(source);
    await act(async () => pending[0].answer(TARGET));
    expect(source.release).not.toHaveBeenCalled();

    // A timeout takes no retry, so this is the card path.
    act(() => controller().deps.onError("timeout"));
    expect(JSON.stringify(mounted?.toJSON())).toContain(
      "TECHNICAL DIFFICULTIES",
    );
    expect(source.release).toHaveBeenCalledTimes(1);
  });

  it("releases nothing for a failure that arrives after the app left, or after the screen went", async () => {
    const { source, pending } = fakePlayback();
    mount(source);
    await act(async () => pending[0].answer(TARGET));
    app.send("background");
    expect(source.release).toHaveBeenCalledTimes(1);

    // A late failure of the tune the app left: the background already released the source.
    act(() => controller().deps.onError("stream"));
    expect(source.release).toHaveBeenCalledTimes(1);

    app.send("active");
    act(() => mounted?.unmount());
    mounted = null;
    expect(source.release).toHaveBeenCalledTimes(2);
    act(() => controller().deps.onError("stream"));
    expect(source.release).toHaveBeenCalledTimes(2);
  });

  it("does not release for the old player's failure while the next describe is in flight, so that tune can recover", async () => {
    // The stale failure must not reach the reporting visit either (#183): a guard moved below `reporting.failed()` or
    // `airing.current = null` would still release nothing and show no card.
    const failed = jest.spyOn(LiveReporting.prototype, "failed");
    const { source, pending } = fakePlayback();
    mount(source);
    await act(async () => pending[0].answer(TARGET));
    // A flip to channel 2 starts a describe; asking for it stops the transcode the old player is reading, so that player
    // fails. Releasing then would overtake the describe that is about to recover.
    act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 0 }));
    act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 1 }));
    act(() => {
      jest.advanceTimersByTime(SETTLE_MS + 1);
    });
    expect(pending.map((p) => p.id)).toEqual(["a", "c"]);

    act(() => controller().deps.onError("stream"));
    expect(source.release).not.toHaveBeenCalled();
    expect(failed).not.toHaveBeenCalled();
    expect(JSON.stringify(mounted?.toJSON())).not.toContain(
      "TECHNICAL DIFFICULTIES",
    );
    // Nor did it end the air: the same channel asked for again after it is still not a retry that describes anew.
    expect(pending.map((p) => p.id)).toEqual(["a", "c"]);

    await act(async () => pending[1].answer(NEXT_TARGET));
    expect(controller().start).toHaveBeenLastCalledWith(NEXT_TARGET);
  });

  it("releases the source when the player of a seek fails, since the seek's own player is the current one", async () => {
    const { source, pending } = fakePlayback();
    mount(source);
    await act(async () => pending[0].answer(TARGET));
    // Back 10 s: the transport seeks, which describes the item again from the new place.
    act(() => mockKeyHandler?.({ eventType: "rewind", eventKeyAction: 0 }));
    act(() => mockKeyHandler?.({ eventType: "rewind", eventKeyAction: 1 }));
    act(() => {
      jest.advanceTimersByTime(5000);
    });
    expect(pending.map((p) => p.id)).toEqual(["a", "a"]);

    await act(async () => pending[1].answer(NEXT_TARGET));
    expect(source.release).not.toHaveBeenCalled();
    act(() => controller().deps.onError("stream"));
    expect(source.release).toHaveBeenCalledTimes(1);
  });

  it("does not release again for a second failure of a tune once a retry has started", async () => {
    const { source, pending } = fakePlayback();
    mount(source);
    await act(async () => pending[0].answer(TARGET));
    act(() => controller().deps.onError("timeout"));
    expect(source.release).toHaveBeenCalledTimes(1);

    // The viewer tunes again; then a duplicate failure of the dead player arrives. It must not touch the retry's describe.
    act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 0 }));
    act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 1 }));
    act(() => {
      jest.advanceTimersByTime(SETTLE_MS + 1);
    });
    expect(pending.map((p) => p.id)).toEqual(["a", "c"]);
    act(() => controller().deps.onError("stream"));
    expect(source.release).toHaveBeenCalledTimes(1);
    // The duplicate left the retry as it was: still tuning, not the failure card (#183).
    const shown = JSON.stringify(mounted?.toJSON());
    expect(shown).toContain("TUNING CHANNEL");
    expect(shown).not.toContain("TECHNICAL DIFFICULTIES");
  });

  it("stops the player and releases the source when the screen goes", async () => {
    const { source, pending } = fakePlayback();
    mount(source);
    await act(async () => pending[0].answer(TARGET));
    act(() => mounted?.unmount());
    mounted = null;
    expect(controller().stop).toHaveBeenCalledTimes(1);
    expect(source.release).toHaveBeenCalledTimes(1);
  });

  describe("audio focus (#199)", () => {
    it("on audiofocuslost stops the player, releases the source and says why; no tune follows by itself", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(TARGET));
      expect(controller().stop).not.toHaveBeenCalled();

      act(() => controller().deps.onAudioFocus("lost"));
      expect(controller().stop).toHaveBeenCalledTimes(1);
      expect(source.release).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(mounted?.toJSON())).toContain("took the sound");
      act(() => controller().deps.onAudioFocus("granted"));
      expect(pending.map((p) => p.id)).toEqual(["a"]);
    });

    it("after a lost, flipping a channel tunes it", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(TARGET));
      act(() => controller().deps.onAudioFocus("lost"));
      act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 0 }));
      act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 1 }));
      act(() => {
        jest.advanceTimersByTime(SETTLE_MS + 1);
      });
      expect(pending.map((p) => p.id)).toEqual(["a", "c"]);
    });

    it("a pause then a grant tunes the same channel again, live", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(TARGET));
      act(() => controller().deps.onAudioFocus("paused"));
      expect(controller().stop).not.toHaveBeenCalled();
      expect(pending.map((p) => p.id)).toEqual(["a"]);

      act(() => controller().deps.onAudioFocus("granted"));
      expect(pending.map((p) => p.id)).toEqual(["a", "a"]);
      // The paused tune's transcode is freed first, as for a return from the background, even if the new tune finds no air.
      expect(source.release).toHaveBeenCalledTimes(1);
      await act(async () => pending[1].answer(NEXT_TARGET));
      expect(controller().start).toHaveBeenLastCalledWith(NEXT_TARGET);
    });

    it("a grant with no pause before it (the player's own first grant) changes nothing", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(TARGET));
      act(() => controller().deps.onAudioFocus("granted"));
      expect(pending.map((p) => p.id)).toEqual(["a"]);
      expect(controller().stop).not.toHaveBeenCalled();
    });

    it("a pause, then the app going away and back, is not tuned twice by the late grant", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(TARGET));
      act(() => controller().deps.onAudioFocus("paused"));
      app.send("background");
      app.send("active");
      expect(pending.map((p) => p.id)).toEqual(["a", "a"]);
      act(() => controller().deps.onAudioFocus("granted"));
      expect(pending.map((p) => p.id)).toEqual(["a", "a"]);
    });
  });

  describe("a describe that fails or finds nothing (#181)", () => {
    it("a rejected describe stops the player, releases the source, reports the failed play and shows the card", async () => {
      const failed = jest.spyOn(LiveReporting.prototype, "failed");
      const { source, pending } = fakePlayback();
      mount(source);
      expect(controller().stop).not.toHaveBeenCalled();
      await act(async () => pending[0].reject());
      expect(controller().stop).toHaveBeenCalledTimes(1);
      expect(source.release).toHaveBeenCalledTimes(1);
      expect(failed).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(mounted?.toJSON())).toContain(
        "TECHNICAL DIFFICULTIES",
      );
    });

    it("a rejected describe of a seek stops the player that was playing and releases the source", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(TARGET));
      act(() => mockKeyHandler?.({ eventType: "rewind", eventKeyAction: 0 }));
      act(() => mockKeyHandler?.({ eventType: "rewind", eventKeyAction: 1 }));
      act(() => {
        jest.advanceTimersByTime(5000);
      });
      expect(pending.map((p) => p.id)).toEqual(["a", "a"]);
      const stopsBefore = controller().stop.mock.calls.length;
      await act(async () => pending[1].reject());
      expect(controller().stop.mock.calls.length).toBe(stopsBefore + 1);
      expect(source.release).toHaveBeenCalledTimes(1);
    });

    it("a rejection that arrives after another tune took over does nothing", async () => {
      const failed = jest.spyOn(LiveReporting.prototype, "failed");
      const { source, pending } = fakePlayback();
      mount(source);
      act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 0 }));
      act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 1 }));
      act(() => {
        jest.advanceTimersByTime(SETTLE_MS + 1);
      });
      expect(pending.map((p) => p.id)).toEqual(["a", "c"]);
      const stopsBefore = controller().stop.mock.calls.length;
      await act(async () => pending[0].reject());
      expect(controller().stop.mock.calls.length).toBe(stopsBefore);
      expect(source.release).not.toHaveBeenCalled();
      expect(failed).not.toHaveBeenCalled();
    });

    it("a describe that finds nothing to play says why, as a fixed word, in the debug trace (a stick log cannot otherwise tell it from a timeout's card)", async () => {
      (trace as jest.Mock).mockClear();
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () =>
        pending[0].answer({
          kind: "none",
          reason: "noSession",
        } as unknown as PlaybackTarget),
      );
      expect(
        (trace as jest.Mock).mock.calls.filter((c) => c[0] === "play:none"),
      ).toEqual([["play:none", "nosession"]]);
    });

    it("a describe that finds nothing to play reports the failed play, and stops the player", async () => {
      const failed = jest.spyOn(LiveReporting.prototype, "failed");
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () =>
        pending[0].answer({
          kind: "none",
          reason: "noStream",
        } as unknown as PlaybackTarget),
      );
      // The one retry, which finds nothing either.
      await act(async () =>
        pending[1].answer({
          kind: "none",
          reason: "noStream",
        } as unknown as PlaybackTarget),
      );
      expect(controller().stop).toHaveBeenCalled();
      expect(failed).toHaveBeenCalledTimes(2);
      expect(JSON.stringify(mounted?.toJSON())).toContain(
        "TECHNICAL DIFFICULTIES",
      );
    });
  });

  describe("a replaced playback source (#173)", () => {
    /** Gives the mounted screen another source, as a parent that builds a new one would. */
    function replaceWith(next: PlaybackSource) {
      act(() => {
        mounted?.update(
          <LiveScreen
            kidsLock={null}
            run={RUN}
            playback={next}
            onExit={jest.fn()}
          />,
        );
      });
    }

    it("ends the tune and retunes on the new source: a describe still in flight on the old one plays nothing", async () => {
      const old = fakePlayback();
      mount(old.source);
      expect(old.pending.map((p) => p.id)).toEqual(["a"]);

      const next = fakePlayback();
      replaceWith(next.source);
      expect(old.source.release).toHaveBeenCalledTimes(1);
      expect(next.pending.map((p) => p.id)).toEqual(["a"]);

      // The old source's answer arrives late, and says there is nothing to play: it is not this tune's any more.
      await act(async () =>
        old.pending[0].answer({
          kind: "none",
          reason: "noStream",
        } as unknown as PlaybackTarget),
      );
      expect(JSON.stringify(mounted?.toJSON())).not.toContain(
        "isn't available",
      );
      expect(controller().start).not.toHaveBeenCalled();

      await act(async () => next.pending[0].answer(NEXT_TARGET));
      expect(controller().start).toHaveBeenCalledTimes(1);
      expect(controller().start).toHaveBeenCalledWith(NEXT_TARGET);
    });

    it("a stream already playing on the old source is stopped, the old source released, and the channel tuned again on the new one", async () => {
      const old = fakePlayback();
      mount(old.source);
      await act(async () => old.pending[0].answer(TARGET));
      expect(controller().start).toHaveBeenCalledWith(TARGET);
      expect(controller().stop).not.toHaveBeenCalled();

      const next = fakePlayback();
      replaceWith(next.source);
      expect(controller().stop).toHaveBeenCalledTimes(1);
      expect(old.source.release).toHaveBeenCalledTimes(1);
      expect(next.pending.map((p) => p.id)).toEqual(["a"]);
      await act(async () => next.pending[0].answer(NEXT_TARGET));
      expect(controller().start).toHaveBeenLastCalledWith(NEXT_TARGET);
    });

    it("keeps the channel the viewer was on, not the opening one", async () => {
      const old = fakePlayback();
      mount(old.source);
      await act(async () => old.pending[0].answer(TARGET));
      act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 0 }));
      act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 1 }));
      act(() => {
        jest.advanceTimersByTime(SETTLE_MS + 1);
      });
      expect(old.pending.map((p) => p.id)).toEqual(["a", "c"]);

      const next = fakePlayback();
      replaceWith(next.source);
      expect(next.pending.map((p) => p.id)).toEqual(["c"]);
    });

    it("while the app is in the background nothing is tuned on the new source until it returns", async () => {
      const old = fakePlayback();
      mount(old.source);
      await act(async () => old.pending[0].answer(TARGET));
      app.send("background");

      const next = fakePlayback();
      replaceWith(next.source);
      expect(next.pending).toEqual([]);
      app.send("active");
      expect(next.pending.map((p) => p.id)).toEqual(["a"]);
    });

    it("a re-render with the same source changes nothing", async () => {
      const old = fakePlayback();
      mount(old.source);
      await act(async () => old.pending[0].answer(TARGET));
      replaceWith(old.source);
      expect(controller().stop).not.toHaveBeenCalled();
      expect(old.source.release).not.toHaveBeenCalled();
      expect(old.pending.map((p) => p.id)).toEqual(["a"]);
    });
  });

  describe("a failure of the current tune's player (#182)", () => {
    // Shaka retries a failed stream only for a live manifest (its default failureCallback); this app plays on-demand HLS,
    // so after an error event the picture is stopped for good. The player would sit there holding the decoder, so the
    // screen stops it with the card, as every other path that ends a tune does.
    it("stops the failed player, releases the source, reports the failed play and shows the card", async () => {
      const failed = jest.spyOn(LiveReporting.prototype, "failed");
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(TARGET));
      expect(controller().stop).not.toHaveBeenCalled();

      // The first failure is retried once (stopped and freed too); the retry's failure is the card.
      act(() => controller().deps.onError("player"));
      await act(async () => pending[1].answer(NEXT_TARGET));
      act(() => controller().deps.onError("player"));
      expect(controller().stop).toHaveBeenCalledTimes(2);
      expect(source.release).toHaveBeenCalledTimes(2);
      expect(failed).toHaveBeenCalledTimes(2);
      expect(JSON.stringify(mounted?.toJSON())).toContain(
        "TECHNICAL DIFFICULTIES",
      );
    });

    it("an old player's failure while the next describe is in flight stops nothing: that tune is about to recover", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(TARGET));
      act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 0 }));
      act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 1 }));
      act(() => {
        jest.advanceTimersByTime(SETTLE_MS + 1);
      });
      expect(pending.map((p) => p.id)).toEqual(["a", "c"]);
      const stopsBefore = controller().stop.mock.calls.length;
      act(() => controller().deps.onError("stream"));
      expect(controller().stop.mock.calls.length).toBe(stopsBefore);
      expect(source.release).not.toHaveBeenCalled();
    });
  });

  it("a channel flipped to after the first 30 s waits its own 30 s before the server hears of it, as Fire's new sitting", async () => {
    const ITEM = "aaaaaaaabbbbbbbbccccccccdddddddd";
    const OTHER = "11111111222222223333333344444444";
    const days = [
      dayOf(1, [[0, 24 * 60, ITEM, 0]]),
      dayOf(2, [[0, 24 * 60, OTHER, 0]]),
    ];
    const rig = new Rig();
    const { source, pending } = fakePlayback();
    const reported = {
      ...TARGET,
      report: {
        sourceId: mediaSourceId("src"),
        playSessionId: null,
        playMethod: "Transcode",
        runtime: null,
      },
    } as unknown as PlaybackTarget;
    mount(source, {
      reporter: rig.reporter,
      run: { ...RUN, days, daysAt: () => days } as unknown as LineupResult,
    });
    await act(async () => pending[0].answer(reported));
    act(() => controller().deps.onPlaying());
    await act(async () => jest.advanceTimersByTimeAsync(31_000));
    for (const eventKeyAction of [0, 1]) {
      act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction }));
    }
    act(() => jest.advanceTimersByTime(SETTLE_MS));
    await act(async () => pending[1].answer(reported));
    act(() => controller().deps.onPlaying());
    const started = () =>
      rig.calls.filter((c) => c.kind === "start").map((c) => c.item);
    await act(async () => jest.advanceTimersByTimeAsync(20_000));
    expect(started()).toEqual([ITEM]);
    await act(async () => jest.advanceTimersByTimeAsync(11_000));
    expect(started()).toEqual([ITEM, OTHER]);
  });

  describe("pause and seek reach the reporter (#87)", () => {
    const press = (eventType: string) => {
      act(() => mockKeyHandler?.({ eventType, eventKeyAction: 0 }));
      act(() => mockKeyHandler?.({ eventType, eventKeyAction: 1 }));
    };
    const spies = () => ({
      paused: jest.spyOn(LiveReporting.prototype, "paused"),
      unpaused: jest.spyOn(LiveReporting.prototype, "unpaused"),
      seeking: jest.spyOn(LiveReporting.prototype, "seeking"),
      seeked: jest.spyOn(LiveReporting.prototype, "seeked"),
    });
    // One-way Play/Pause is off by default (the stick sends every play/pause key as "play"), so the one-way tests turn it on by the seam.
    async function playing(over: Partial<LiveScreenProps> = {}) {
      const { source, pending } = fakePlayback();
      mount(source, over);
      await act(async () => pending[0].answer(TARGET));
      act(() => controller().deps.onPlaying());
      return { source, pending };
    }
    async function rewind(pending: { id: string }[]) {
      press("rewind");
      act(() => {
        jest.advanceTimersByTime(5000);
      });
      expect(pending.map((p) => p.id)).toEqual(["a", "a"]);
    }

    it("Play/Pause reports the pause, with the player's position for the ledger, and then the resume", async () => {
      const s = spies();
      await playing();
      press("playpause");
      expect(controller().pause).toHaveBeenCalledTimes(1);
      expect(s.paused).toHaveBeenCalledTimes(1);
      expect(s.paused).toHaveBeenCalledWith(null);
      expect(s.unpaused).not.toHaveBeenCalled();
      press("playpause");
      expect(controller().resume).toHaveBeenCalledTimes(1);
      expect(s.unpaused).toHaveBeenCalledTimes(1);
    });

    it("Play and Pause are one-way (the Fire's Media Play and Media Pause): Play on a playing picture does nothing, Pause pauses once, Play resumes", async () => {
      const s = spies();
      await playing({ oneWayPlayPause: true });
      press("play");
      expect(controller().pause).not.toHaveBeenCalled();
      expect(controller().resume).not.toHaveBeenCalled();
      press("pause");
      expect(controller().pause).toHaveBeenCalledTimes(1);
      press("pause");
      expect(controller().pause).toHaveBeenCalledTimes(1);
      expect(s.paused).toHaveBeenCalledTimes(1);
      press("play");
      expect(controller().resume).toHaveBeenCalledTimes(1);
      press("play");
      expect(controller().resume).toHaveBeenCalledTimes(1);
    });

    // The platform's media controls report the key back as a command (handlePlay, handlePause, handleTogglePlayPause): the gate drops that
    // echo for any of the three keys, as it did when they were all the one "playPause" key.
    const mediaControls = () => {
      const { setMediaControlTarget } = jest.requireMock(
        "./player/w3cPlatform",
      ) as { setMediaControlTarget: jest.Mock };
      const calls = setMediaControlTarget.mock.calls;
      return calls[calls.length - 1][0].handler as {
        handlePlay: () => Promise<void>;
        handlePause: () => Promise<void>;
        handleTogglePlayPause: () => Promise<void>;
      };
    };

    it("a Pause key's echo as a toggle command does nothing (the key paused; the echo must not resume)", async () => {
      await playing();
      press("pause");
      expect(controller().pause).toHaveBeenCalledTimes(1);
      await act(async () => {
        await mediaControls().handleTogglePlayPause();
      });
      expect(controller().resume).not.toHaveBeenCalled();
    });

    it("Play then Pause inside a second is not undone by a late Play echo", async () => {
      await playing({ oneWayPlayPause: true });
      press("play");
      press("pause");
      expect(controller().pause).toHaveBeenCalledTimes(1);
      await act(async () => {
        await mediaControls().handlePlay();
      });
      expect(controller().resume).not.toHaveBeenCalled();
    });

    it("by default (the stick sends every play/pause key as play) Play, Pause and PlayPause toggle", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(TARGET));
      act(() => controller().deps.onPlaying());
      press("play");
      expect(controller().pause).toHaveBeenCalledTimes(1);
      press("pause");
      expect(controller().resume).toHaveBeenCalledTimes(1);
    });

    it("a platform audio focus pause is a pause for the ledger, so the paused minutes are not watched time", async () => {
      const s = spies();
      await playing();
      act(() => controller().deps.onAudioFocus("paused"));
      expect(s.paused).toHaveBeenCalledTimes(1);
      act(() => controller().deps.onAudioFocus("lost"));
      expect(s.paused).toHaveBeenCalledTimes(1);
    });

    it("the first picture hands the reporter the player's real position, for the ledger (#208)", async () => {
      const playingSpy = jest.spyOn(LiveReporting.prototype, "playing");
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(TARGET));
      controller().positionMs.mockReturnValue(61_234);
      act(() => controller().deps.onPlaying());
      expect(playingSpy).toHaveBeenCalledWith(61_234);
      // Where the player cannot say, the reporter gets none and falls back to the schedule.
      playingSpy.mockClear();
      controller().positionMs.mockReturnValue(null);
      act(() => controller().deps.onPlaying());
      expect(playingSpy).toHaveBeenCalledWith(null);
      playingSpy.mockRestore();
    });

    it("a seek's describe has the same deadline", async () => {
      const { pending } = await playing();
      await rewind(pending);
      const stopsBefore = controller().stop.mock.calls.length;
      act(() => {
        jest.advanceTimersByTime(DESCRIBE_TIMEOUT_MS + 1);
      });
      expect(controller().stop.mock.calls.length).toBe(stopsBefore + 1);
      expect(JSON.stringify(mounted?.toJSON())).toContain(
        "TECHNICAL DIFFICULTIES",
      );
    });

    it("a seek keeps its player until the new stream is ready: nothing is stopped at the ask", async () => {
      const { pending } = await playing();
      const before = controller().stop.mock.calls.length;
      await rewind(pending);
      expect(controller().stop.mock.calls.length).toBe(before);
    });

    it("a seek drops the old player's position at once, so a step pressed while it loads steps from the seek's target (#125)", async () => {
      const { pending } = await playing();
      const before = controller().dropPosition.mock.calls.length;
      await rewind(pending);
      expect(controller().dropPosition).toHaveBeenCalledTimes(before + 1);
    });

    it("a seek reports its start at once and its landing when the new picture plays, at the seek's target", async () => {
      const s = spies();
      const { pending } = await playing();
      await rewind(pending);
      expect(s.seeking).toHaveBeenCalledTimes(1);
      expect(s.seeked).not.toHaveBeenCalled();
      await act(async () => pending[1].answer(NEXT_TARGET));
      expect(s.seeked).not.toHaveBeenCalled();
      act(() => controller().deps.onPlaying());
      expect(s.seeked).toHaveBeenCalledTimes(1);
      expect(typeof s.seeked.mock.calls[0][0]).toBe("number");
      // Only once: a later play (a retry) is not another landing.
      act(() => controller().deps.onPlaying());
      expect(s.seeked).toHaveBeenCalledTimes(1);
    });

    it("the first picture after a seek says no play:drift (the seek is the viewer's, not tune latency)", async () => {
      const { pending } = await playing({ onDebugResults: jest.fn() });
      await rewind(pending);
      await act(async () => pending[1].answer(NEXT_TARGET));
      (trace as jest.Mock).mockClear();
      act(() => controller().deps.onFirstPosition?.(5 * MIN));
      expect(
        (trace as jest.Mock).mock.calls.filter((c) => c[0] === "play:drift"),
      ).toEqual([]);
    });

    it("a seek made while paused stays paused when it takes a new player: it is paused as its picture plays", async () => {
      const s = spies();
      const { pending } = await playing();
      press("playpause");
      await rewind(pending);
      await act(async () => pending[1].answer(NEXT_TARGET));
      const pauses = controller().pause.mock.calls.length;
      act(() => controller().deps.onPlaying());
      expect(controller().pause).toHaveBeenCalledTimes(pauses + 1);
      expect(s.unpaused).not.toHaveBeenCalled();
      expect(s.seeked).toHaveBeenCalledTimes(1);
      // Told again: the visit may have opened only with this picture, and it opens unpaused.
      expect(s.paused).toHaveBeenLastCalledWith(s.seeked.mock.calls[0][0]);
    });

    it("a pause pressed while the seek is still loading holds its picture too", async () => {
      const s = spies();
      const { pending } = await playing();
      await rewind(pending);
      press("playpause");
      await act(async () => pending[1].answer(NEXT_TARGET));
      const pauses = controller().pause.mock.calls.length;
      act(() => controller().deps.onPlaying());
      expect(controller().pause).toHaveBeenCalledTimes(pauses + 1);
      expect(s.unpaused).not.toHaveBeenCalled();
    });

    it("a seek the player can make in place describes nothing, shows no stand-by card and lands on seeked (#486)", async () => {
      const s = spies();
      const { pending } = await playing();
      controller().seek.mockReturnValue(true);
      press("rewind");
      // To the settle and no further: the arc may not wait for the strip's words to change.
      while (controller().seek.mock.calls.length === 0) {
        act(() => {
          jest.advanceTimersByTime(50);
        });
      }
      expect(controller().seek).toHaveBeenCalledTimes(1);
      expect(pending).toHaveLength(1);
      expect(controller().dropPosition).toHaveBeenCalledTimes(1);
      const shown = () => JSON.stringify(mounted?.toJSON());
      expect(shown()).not.toContain("Tuning");
      expect(shown()).toContain("Seeking");
      expect(s.seeking).toHaveBeenCalledTimes(1);
      expect(s.seeked).not.toHaveBeenCalled();
      act(() => controller().deps.onSeeked());
      expect(shown()).not.toContain("Seeking");
      expect(s.seeked).toHaveBeenCalledWith(controller().seek.mock.calls[0][0]);
      // Once: a later seeked is not another landing.
      act(() => controller().deps.onSeeked());
      expect(s.seeked).toHaveBeenCalledTimes(1);
    });

    it("a seek in place that shows nothing is made again with a new player, not ended on the trouble card (#486)", async () => {
      const { pending } = await playing();
      controller().seek.mockReturnValue(true);
      press("rewind");
      act(() => {
        jest.advanceTimersByTime(5000);
      });
      await act(async () => controller().deps.onError("timeout"));
      expect(pending).toHaveLength(2);
      expect(pending[1].offsetMs).toBe(controller().seek.mock.calls[0][0]);
      // The trouble card would have stopped the player.
      expect(controller().stop).not.toHaveBeenCalled();
    });

    it("a step while a new tune is being described is not made on the old player (#486)", async () => {
      const { pending } = await playing();
      controller().seek.mockReturnValue(false);
      await rewind(pending);
      controller().seek.mockClear();
      controller().seek.mockReturnValue(true);
      press("rewind");
      act(() => {
        jest.advanceTimersByTime(5000);
      });
      expect(controller().seek).not.toHaveBeenCalled();
      expect(pending).toHaveLength(3);
    });

    it("a seek in place draws the arc even when the strip's words do not change (#486)", async () => {
      const words = jest
        .spyOn(LiveTransport.prototype, "line")
        .mockReturnValue("10 seconds behind");
      await playing();
      controller().seek.mockReturnValue(true);
      press("rewind");
      act(() => {
        jest.advanceTimersByTime(1000);
      });
      expect(controller().seek).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(mounted?.toJSON())).toContain("Seeking");
      words.mockRestore();
    });

    const settle = () =>
      act(() => {
        jest.advanceTimersByTime(5000);
      });

    it("stepping ahead to live seeks the same player, with no new stream and no card (#735)", async () => {
      const { pending } = await playing();
      controller().seek.mockReturnValue(true);
      press("rewind");
      settle();
      act(() => controller().deps.onSeeked());
      press("fastforward");
      settle();
      expect(pending).toHaveLength(1);
      expect(controller().seek).toHaveBeenCalledTimes(2);
      expect(controller().resume).not.toHaveBeenCalled();
      expect(JSON.stringify(mounted?.toJSON())).not.toContain("Tuning");
    });

    it("a paused picture stepped to live stays paused (#735)", async () => {
      const s = spies();
      await playing();
      controller().seek.mockReturnValue(true);
      press("playpause");
      settle();
      // Ten seconds behind by now: one step ahead reaches live.
      press("fastforward");
      settle();
      expect(controller().seek).toHaveBeenCalledTimes(1);
      expect(controller().resume).not.toHaveBeenCalled();
      expect(s.unpaused).not.toHaveBeenCalled();
      expect(JSON.stringify(mounted?.toJSON())).toContain("Paused");
    });

    it("the copy fallback's new player is held paused for a paused viewer, with no seek pending (#731)", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      const copy = {
        kind: "hlsMse",
        route: "stream",
        pin: "src00002",
      } as unknown as PlaybackTarget;
      await act(async () => pending[0].answer(copy));
      act(() => controller().deps.onPlaying());
      // Paused well after the tune: the replacement starts there, not at the tune's offset.
      controller().positionMs.mockReturnValue(1_234_000);
      press("playpause");
      const paused = jest.spyOn(LiveReporting.prototype, "paused");
      await act(async () => controller().deps.onError("player"));
      expect(pending[1].offsetMs).toBe(1_234_000);
      await act(async () => pending[1].answer(TARGET));
      const pauses = controller().pause.mock.calls.length;
      act(() => controller().deps.onPlaying());
      expect(controller().pause).toHaveBeenCalledTimes(pauses + 1);
      expect(paused).toHaveBeenLastCalledWith(1_234_000);
    });

    it("a paused viewer's fallback after a missed landing keeps the asked position (#731)", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () =>
        pending[0].answer({
          kind: "hlsMse",
          route: "stream",
          pin: "src00002",
        } as unknown as PlaybackTarget),
      );
      act(() => controller().deps.onPlaying());
      press("playpause");
      controller().positionMs.mockReturnValue(1_234_000);
      await act(async () => controller().deps.onLandingMiss?.());
      expect(pending[1].offsetMs).toBe(pending[0].offsetMs);
    });

    it("a paused viewer's fallback with a seek still out starts at the seek's target (#731)", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () =>
        pending[0].answer({
          kind: "hlsMse",
          route: "stream",
          pin: "src00002",
        } as unknown as PlaybackTarget),
      );
      act(() => controller().deps.onPlaying());
      controller().seek.mockReturnValue(true);
      press("playpause");
      press("rewind");
      act(() => {
        jest.advanceTimersByTime(1000);
      });
      // The element still says where it was.
      controller().positionMs.mockReturnValue(1_234_000);
      await act(async () => controller().deps.onError("player"));
      expect(pending[1].offsetMs).toBe(controller().seek.mock.calls[0][0]);
    });

    it("a fallback after a seek in place starts where the viewer now is (#486)", async () => {
      // Only a copy has a fallback.
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () =>
        pending[0].answer({
          kind: "hlsMse",
          route: "stream",
          pin: "src00002",
        } as unknown as PlaybackTarget),
      );
      act(() => controller().deps.onPlaying());
      controller().seek.mockReturnValue(true);
      press("rewind");
      act(() => {
        jest.advanceTimersByTime(5000);
      });
      act(() => controller().deps.onSeeked());
      await act(async () => controller().deps.onError("player"));
      expect(pending).toHaveLength(2);
      expect(pending[1].offsetMs).toBe(controller().seek.mock.calls[0][0]);
    });

    it("a paused picture stepped back in place stays paused (#486)", async () => {
      const s = spies();
      const { pending } = await playing();
      controller().seek.mockReturnValue(true);
      press("playpause");
      const resumes = controller().resume.mock.calls.length;
      press("rewind");
      act(() => {
        jest.advanceTimersByTime(5000);
      });
      act(() => controller().deps.onSeeked());
      expect(pending).toHaveLength(1);
      expect(controller().resume.mock.calls.length).toBe(resumes);
      expect(s.unpaused).not.toHaveBeenCalled();
    });

    it("the old player playing again while the seek's describe is in flight is not the landing", async () => {
      const s = spies();
      const playingSpy = jest.spyOn(LiveReporting.prototype, "playing");
      const { pending } = await playing();
      await rewind(pending);
      const playsBefore = playingSpy.mock.calls.length;
      act(() => controller().deps.onPlaying());
      // The old player's play is not the new tune's first picture: it opens nothing and lands nothing.
      expect(playingSpy.mock.calls.length).toBe(playsBefore);
      expect(s.seeked).not.toHaveBeenCalled();
      await act(async () => pending[1].answer(NEXT_TARGET));
      act(() => controller().deps.onPlaying());
      expect(s.seeked).toHaveBeenCalledTimes(1);
    });

    it("a seek whose describe fails never reports a landing, nor does a later tune's first play", async () => {
      const s = spies();
      const { pending } = await playing();
      await rewind(pending);
      await act(async () => pending[1].reject());
      act(() => controller().deps.onPlaying());
      expect(s.seeked).not.toHaveBeenCalled();
    });

    it("a flip after a seek started drops the pending landing: the next channel's play is not a seek landing", async () => {
      const s = spies();
      const { pending } = await playing();
      await rewind(pending);
      press("up");
      act(() => {
        jest.advanceTimersByTime(SETTLE_MS + 1);
      });
      await act(async () => pending[pending.length - 1].answer(NEXT_TARGET));
      act(() => controller().deps.onPlaying());
      expect(s.seeked).not.toHaveBeenCalled();
    });

    it("keys that do nothing (Ahead while live) report nothing", async () => {
      const s = spies();
      await playing();
      press("fastforward");
      expect(s.seeking).not.toHaveBeenCalled();
      expect(s.paused).not.toHaveBeenCalled();
    });
  });

  it("tunes nothing when a flip settles while the app is away", async () => {
    const { source, pending } = fakePlayback();
    mount(source);
    await act(async () => pending[0].answer(TARGET));
    act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 0 }));
    act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 1 }));
    // The viewer leaves before the flip settles: nothing may tune when the settle time passes.
    app.send("background");
    const asked = pending.length;
    act(() => {
      jest.advanceTimersByTime(SETTLE_MS + 1);
    });
    expect(pending.length).toBe(asked);
    expect(controller().start).toHaveBeenCalledTimes(1);
  });

  // #176: a flip pressed but not yet settled when the app leaves. The return tunes the channel that was tuned, and the
  // cancelled settle never fires, so the pressed channel is never tuned.
  it("a pending flip when the app goes to the background is cancelled: the return tunes the previous channel, and the settle never fires", async () => {
    const { source, pending } = fakePlayback();
    mount(source);
    await act(async () => pending[0].answer(TARGET));
    act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 0 }));
    act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 1 }));
    act(() => {
      jest.advanceTimersByTime(SETTLE_MS - 100);
    });
    app.send("background");
    app.send("active");
    // The return asks for channel 1's item again, not channel 2's.
    expect(pending.map((p) => p.id)).toEqual(["a", "a"]);
    // The settle time passes: the cancelled flip tunes nothing.
    act(() => {
      jest.advanceTimersByTime(10 * SETTLE_MS);
    });
    expect(pending.map((p) => p.id)).toEqual(["a", "a"]);
    await act(async () => pending[1].answer(NEXT_TARGET));
    expect(controller().start).toHaveBeenLastCalledWith(NEXT_TARGET);
    expect(controller().start).toHaveBeenCalledTimes(2);
  });

  describe("sign-out from the guide (#167)", () => {
    /** The hardware Back handler the screen registers when it mounts: install this BEFORE mounting. */
    let pressBack: () => boolean = () => false;
    beforeEach(() => {
      jest
        .spyOn(BackHandler, "addEventListener")
        .mockImplementation((_event, handler) => {
          pressBack = handler as () => boolean;
          return { remove: jest.fn() } as unknown as ReturnType<
            typeof BackHandler.addEventListener
          >;
        });
    });
    /** Opens the guide with the hardware Back key, as the viewer does. */
    function openGuide() {
      act(() => {
        pressBack();
      });
      expect(mockGuideProps).not.toBeNull();
    }
    let mountedProps: LiveScreenProps;
    const signOutProps = (
      source: PlaybackSource,
      onSignOut: () => unknown,
    ): LiveScreenProps => ({
      run: RUN,
      kidsLock: null,
      playback: source,
      onExit: jest.fn(),
      onSignOut: onSignOut as () => Promise<boolean>,
    });

    async function mountAndOpenGuide(onSignOut: () => unknown) {
      const { source, pending } = fakePlayback();
      mountedProps = signOutProps(source, onSignOut);
      act(() => {
        mounted = create(<LiveScreen {...mountedProps} />);
      });
      await act(async () => pending[0].answer(TARGET));
      openGuide();
    }

    describe("the guide's clock moves at the minute boundary, not 60 s after the screen opened", () => {
      const clockAfter = async (startOffsetMs: number, runMs: number) => {
        jest.setSystemTime(DAY_START + 10 * MIN + startOffsetMs);
        await mountAndOpenGuide(jest.fn());
        await act(async () => {
          jest.advanceTimersByTime(runMs);
        });
        return mockGuideProps?.nowMs as number;
      };

      it("opened at :30, it still shows the old minute just before :00 and the new minute at :00", async () => {
        // Still the minute it was opened at (:30 into minute 10), not moved by a tick 60 s after opening.
        expect(await clockAfter(30_000, 29_999)).toBe(
          DAY_START + 10 * MIN + 30_000,
        );
        await act(async () => {
          jest.advanceTimersByTime(1);
        });
        expect(mockGuideProps?.nowMs).toBe(DAY_START + 11 * MIN);
      });

      it("opened at :59.9, the minute is there 100 ms later", async () => {
        expect(await clockAfter(59_900, 100)).toBe(DAY_START + 11 * MIN);
      });

      it("opened at :00, the next minute comes 60 s later, then every 60 s", async () => {
        await clockAfter(0, 59_999);
        await act(async () => {
          jest.advanceTimersByTime(1);
        });
        expect(mockGuideProps?.nowMs).toBe(DAY_START + 11 * MIN);
        await act(async () => {
          jest.advanceTimersByTime(MIN);
        });
        expect(mockGuideProps?.nowMs).toBe(DAY_START + 12 * MIN);
      });

      it("returning from the background shows the wall clock at once", async () => {
        jest.setSystemTime(DAY_START + 10 * MIN + 5_000);
        const { source, pending } = fakePlayback();
        mountedProps = signOutProps(source, jest.fn());
        act(() => {
          mounted = create(<LiveScreen {...mountedProps} />);
        });
        await act(async () => pending[0].answer(TARGET));
        openGuide();
        await act(async () => {
          app.send("background");
        });
        await act(async () => {
          jest.advanceTimersByTime(3 * MIN + 20_000);
        });
        await act(async () => {
          app.send("active");
        });
        // The guide closed on the way away; opened again, it shows the wall clock, not the minute from before the trip.
        await act(async () => pending[pending.length - 1].answer(TARGET));
        mockGuideProps = null;
        openGuide();
        expect((mockGuideProps as { nowMs?: number } | null)?.nowMs).toBe(
          Date.now(),
        );
      });
    });

    describe("Settings on the guide's menu opens the sheet, whose Sign out row asks the same question", () => {
      it("Settings opens the sheet and the guide takes no key under it; Sign out on the sheet asks, and the sheet stays", async () => {
        const onSignOut = jest.fn();
        await mountAndOpenGuide(onSignOut);
        act(() => {
          mockGuideProps?.onMenu("settings");
        });
        expect(mockSheetProps).not.toBeNull();
        expect(mockGuideProps?.disabled).toBe(true);
        expect(mockQuestionProps).toBeNull();
        act(() => {
          mockSheetProps?.onRow("signOut");
        });
        expect(mockQuestionProps).not.toBeNull();
        expect(mockSheetProps).not.toBeNull();
        expect(mockSheetProps?.covered).toBe(true);
        expect(onSignOut).not.toHaveBeenCalled();
      });

      it("Stay signed in on the question goes back to the sheet; Back on the sheet goes back to the guide", async () => {
        await mountAndOpenGuide(jest.fn());
        act(() => {
          mockGuideProps?.onMenu("settings");
        });
        act(() => {
          mockSheetProps?.onRow("signOut");
        });
        act(() => {
          mockQuestionProps?.onStay();
        });
        expect(mockQuestionProps).toBeNull();
        expect(mockSheetProps).not.toBeNull();
        expect(mockSheetProps?.covered).toBe(false);
        expect(mockGuideProps?.disabled).toBe(true);
        act(() => {
          mockSheetProps?.onClose();
        });
        expect(mockSheetProps).toBeNull();
        expect(mockGuideProps?.disabled).toBe(false);
      });

      it("answering Sign out from the sheet signs out as the menu's Sign out did", async () => {
        const onSignOut = jest.fn();
        await mountAndOpenGuide(onSignOut);
        act(() => {
          mockGuideProps?.onMenu("settings");
        });
        act(() => {
          mockSheetProps?.onRow("signOut");
        });
        act(() => {
          mockQuestionProps?.onSignOut();
        });
        await act(async () => undefined);
        expect(onSignOut).toHaveBeenCalledTimes(1);
      });

      describe("a server that could not be told (Fire's NotRevoked step)", () => {
        const signOutAnswering = async (told: boolean) => {
          const onSignOut = jest.fn(() => Promise.resolve(told));
          const onSignedOut = jest.fn();
          const { source, pending } = fakePlayback();
          mountedProps = { ...signOutProps(source, onSignOut), onSignedOut };
          act(() => {
            mounted = create(<LiveScreen {...mountedProps} />);
          });
          await act(async () => pending[0].answer(TARGET));
          openGuide();
          act(() => {
            mockGuideProps?.onMenu("signOut");
          });
          act(() => {
            mockQuestionProps?.onSignOut();
          });
          await act(async () => undefined);
          return { onSignOut, onSignedOut, source };
        };

        it("an answer of false keeps the question up with the step, the player released, the guide still switched off, and Go on is the host's", async () => {
          const { onSignOut, onSignedOut, source } =
            await signOutAnswering(false);
          expect(onSignOut).toHaveBeenCalledTimes(1);
          expect(source.release).toHaveBeenCalledTimes(1);
          expect(mockQuestionProps?.notTold).toBe(true);
          expect(mockGuideProps?.disabled).toBe(true);
          expect(onSignedOut).not.toHaveBeenCalled();
          mockQuestionProps?.onGoOn?.();
          expect(onSignedOut).toHaveBeenCalledTimes(1);
        });

        it("an answer of true shows no step: the host leaves", async () => {
          await signOutAnswering(true);
          expect(mockQuestionProps?.notTold).toBe(false);
        });
      });

      it("with no sign-out handler the row does nothing, and a sign-out already running is not asked again", async () => {
        const { source, pending } = fakePlayback();
        mountedProps = {
          run: RUN,
          kidsLock: null,
          playback: source,
          onExit: jest.fn(),
        } as unknown as LiveScreenProps;
        act(() => {
          mounted = create(<LiveScreen {...mountedProps} />);
        });
        await act(async () => pending[0].answer(TARGET));
        openGuide();
        act(() => {
          mockGuideProps?.onMenu("settings");
        });
        act(() => {
          mockSheetProps?.onRow("signOut");
        });
        expect(mockQuestionProps).toBeNull();
        expect(mockSheetProps).not.toBeNull();
      });

      it("the earlier menu's Sign out item (the switch off) still asks the question, as before", async () => {
        await mountAndOpenGuide(jest.fn());
        act(() => {
          mockGuideProps?.onMenu("signOut");
        });
        expect(mockQuestionProps).not.toBeNull();
        expect(mockSheetProps).toBeNull();
      });

      it("the sheet's Libraries row opens the library change (the screen leaves live TV for it) and the sheet has the row only with a handler", async () => {
        const onLibraries = jest.fn();
        const { source, pending } = fakePlayback();
        mountedProps = {
          ...signOutProps(source, jest.fn()),
          onLibraries,
        };
        act(() => {
          mounted = create(<LiveScreen {...mountedProps} />);
        });
        await act(async () => pending[0].answer(TARGET));
        openGuide();
        act(() => {
          mockGuideProps?.onMenu("settings");
        });
        expect(mockSheetProps?.libraries).toBe(true);
        act(() => {
          mockSheetProps?.onRow("libraries");
        });
        expect(onLibraries).toHaveBeenCalledTimes(1);
        expect(mockQuestionProps).toBeNull();
      });

      it("the sheet's Update library row asks for the update, once per press, and not for the sign-out question", async () => {
        const onUpdate = jest.fn();
        const { source, pending } = fakePlayback();
        mountedProps = {
          ...signOutProps(source, jest.fn()),
          onLibraries: jest.fn(),
          onUpdate,
        };
        act(() => {
          mounted = create(<LiveScreen {...mountedProps} />);
        });
        await act(async () => pending[0].answer(TARGET));
        openGuide();
        act(() => {
          mockGuideProps?.onMenu("settings");
        });
        act(() => {
          mockSheetProps?.onRow("update");
        });
        expect(onUpdate).toHaveBeenCalledTimes(1);
        expect(mockQuestionProps).toBeNull();
      });

      it("without a Libraries handler (the demo data) the sheet is told there is no Libraries row", async () => {
        await mountAndOpenGuide(jest.fn());
        act(() => {
          mockGuideProps?.onMenu("settings");
        });
        expect(mockSheetProps?.libraries).toBe(false);
      });

      it("the remote's presses reach the sheet while it is up (not the releases), and nothing after it closes", async () => {
        await mountAndOpenGuide(jest.fn());
        act(() => {
          mockGuideProps?.onMenu("settings");
        });
        // A press in the turn the sheet opened in (the opening press, delivered to another listener of the same event) is not its own.
        act(() => mockKeyHandler?.({ eventType: "select", eventKeyAction: 0 }));
        expect(mockSheetKeys).toEqual([]);
        act(() => mockKeyHandler?.({ eventType: "select", eventKeyAction: 1 }));
        act(() => {
          jest.advanceTimersByTime(1);
        });
        act(() => mockKeyHandler?.({ eventType: "select", eventKeyAction: 0 }));
        act(() => mockKeyHandler?.({ eventType: "select", eventKeyAction: 1 }));
        expect(mockSheetKeys).toEqual(["select"]);
        act(() => {
          mockSheetProps?.onClose();
        });
        act(() => mockKeyHandler?.({ eventType: "select", eventKeyAction: 0 }));
        expect(mockSheetKeys).toEqual(["select"]);
      });

      it("the doors' arming timer does not outlive the screen", async () => {
        await mountAndOpenGuide(jest.fn());
        // A picture is playing: the tuning card's own animation frames are not counted.
        act(() => controller().deps.onPlaying());
        const before = jest.getTimerCount();
        act(() => {
          mockGuideProps?.onMenu("settings");
        });
        expect(jest.getTimerCount()).toBeGreaterThan(before);
        act(() => mounted?.unmount());
        mounted = null;
        expect(jest.getTimerCount()).toBeLessThanOrEqual(before);
      });

      it("a guide that goes away takes the sheet with it, and the next guide opens without it", async () => {
        await mountAndOpenGuide(jest.fn());
        act(() => {
          mockGuideProps?.onMenu("settings");
        });
        act(() => {
          mockGuideProps?.onTune(2);
        });
        expect(mockSheetProps).toBeNull();
        openGuide();
        expect(mockSheetProps).toBeNull();
        expect(mockGuideProps?.disabled).toBe(false);
      });
    });

    it("Sign out on the menu only asks: nothing is signed out until the question is answered with Sign out", async () => {
      const onSignOut = jest.fn();
      await mountAndOpenGuide(onSignOut);
      expect(mockQuestionProps).toBeNull();
      act(() => {
        mockGuideProps?.onMenu("signOut");
      });
      expect(mockQuestionProps).not.toBeNull();
      expect(mockGuideProps?.disabled).toBe(true);
      await act(async () => undefined);
      expect(onSignOut).not.toHaveBeenCalled();
      expect(controller().stop).not.toHaveBeenCalled();
    });

    it("a question left open when the guide goes away is not still open when the guide comes back", async () => {
      await mountAndOpenGuide(jest.fn());
      act(() => {
        mockGuideProps?.onMenu("signOut");
      });
      expect(mockGuideProps?.disabled).toBe(true);
      // The guide closes by a tune, with the question still up.
      act(() => {
        mockGuideProps?.onTune(2);
      });
      openGuide();
      expect(mockGuideProps?.disabled).toBe(false);
    });

    it("the question's Sign out says whether a sign-out started: yes once, no while one is already running", async () => {
      await mountAndOpenGuide(jest.fn());
      act(() => {
        mockGuideProps?.onMenu("signOut");
      });
      let first: string = "";
      let second: string = "";
      act(() => {
        first = mockQuestionProps?.onSignOut() ?? "";
      });
      act(() => {
        second = mockQuestionProps?.onSignOut() ?? "";
      });
      expect(first).toBe("started");
      expect(second).toBe("none");
    });

    it("a sign-out whose first step throws says it threw (so the question can say something went wrong), and can be asked again", async () => {
      await mountAndOpenGuide(jest.fn());
      act(() => {
        mockGuideProps?.onMenu("signOut");
      });
      controller().stop.mockImplementationOnce(() => {
        throw new Error("synthetic");
      });
      let first: string = "";
      let second: string = "";
      act(() => {
        first = mockQuestionProps?.onSignOut() ?? "";
      });
      expect(first).toBe("threw");
      act(() => {
        second = mockQuestionProps?.onSignOut() ?? "";
      });
      expect(second).toBe("started");
    });

    it("the question is given the server's name the screen was given, and none when it had none", async () => {
      const { source, pending } = fakePlayback();
      mountedProps = {
        ...signOutProps(source, jest.fn()),
        serverName: "Synthetic Home",
      };
      act(() => {
        mounted = create(<LiveScreen {...mountedProps} />);
      });
      await act(async () => pending[0].answer(TARGET));
      openGuide();
      act(() => {
        mockGuideProps?.onMenu("signOut");
      });
      expect(mockQuestionProps?.serverName).toBe("Synthetic Home");
    });

    it("Stay signed in closes the question and gives the guide its keys back", async () => {
      const onSignOut = jest.fn();
      await mountAndOpenGuide(onSignOut);
      act(() => {
        mockGuideProps?.onMenu("signOut");
      });
      act(() => {
        mockQuestionProps?.onStay();
      });
      expect(mockGuideProps?.disabled).toBe(false);
      await act(async () => undefined);
      expect(onSignOut).not.toHaveBeenCalled();
    });

    describe("opening the guide does not wait for the next day (#284: the stick showed nothing, the day's build ran first)", () => {
      /** A screen over the fixture day whose `daysAt` is counted. */
      async function mountCounting() {
        const daysAt = jest.fn(() => DAYS);
        const { source, pending } = fakePlayback();
        mountedProps = {
          ...signOutProps(source, jest.fn()),
          run: { ...RUN, daysAt } as unknown as LineupResult,
        };
        act(() => {
          mounted = create(<LiveScreen {...mountedProps} />);
        });
        await act(async () => pending[0].answer(TARGET));
        daysAt.mockClear();
        return daysAt;
      }

      it("builds nothing when the guide's window stays inside the day", async () => {
        const daysAt = await mountCounting();
        openGuide();
        act(() => {
          jest.advanceTimersByTime(1000);
        });
        expect(daysAt).not.toHaveBeenCalled();
        expect(mockGuideProps?.nextDays).toBeUndefined();
      });

      it("builds nothing at open even when the window crosses the day's end (#287: the build froze the stick's JS thread, and Up and Back with it)", async () => {
        jest.setSystemTime(DAY_START + 22 * 60 * MIN);
        const daysAt = await mountCounting();
        openGuide();
        act(() => {
          jest.advanceTimersByTime(60_000);
        });
        expect(daysAt).not.toHaveBeenCalled();
        expect(mockGuideProps?.nextDays).toBeUndefined();
      });

      it("tells the guide where the day ends, so it can ask for the next day when the viewer scrolls there", async () => {
        await mountCounting();
        openGuide();
        expect(mockGuideProps?.dayEndMs).toBe(DAY_START + 24 * 60 * MIN);
      });

      it("builds the next day once the guide asks for it, after that frame, and says so", async () => {
        const daysAt = await mountCounting();
        openGuide();
        const traced = (trace as jest.Mock).mock;
        traced.calls.length = 0;
        act(() => {
          mockGuideProps?.onNeedNextDay?.();
        });
        expect(daysAt).not.toHaveBeenCalled();
        await act(async () => {
          jest.advanceTimersByTime(1);
        });
        expect(daysAt).toHaveBeenCalledTimes(1);
        expect(mockGuideProps?.nextDays).toBeDefined();
        expect(traced.calls).toContainEqual(["guide:nextday", "start"]);
        expect(traced.calls.map((c: unknown[]) => c[0] + ":" + c[1])).toContain(
          "guide:nextday:built",
        );
      });

      it("asked twice, it builds once", async () => {
        const daysAt = await mountCounting();
        openGuide();
        act(() => {
          mockGuideProps?.onNeedNextDay?.();
          mockGuideProps?.onNeedNextDay?.();
        });
        await act(async () => {
          jest.advanceTimersByTime(1000);
        });
        expect(daysAt).toHaveBeenCalledTimes(1);
      });

      it("builds it paced (prepareDays at the day's end), and a guide that closes gives the build up", async () => {
        const prepareDays = jest.fn(
          (_at: bigint, _pacing: { isLive: () => boolean }) =>
            new Promise<void>(() => undefined),
        );
        const { source, pending } = fakePlayback();
        mountedProps = {
          ...signOutProps(source, jest.fn()),
          run: { ...RUN, prepareDays } as unknown as LineupResult,
        };
        act(() => {
          mounted = create(<LiveScreen {...mountedProps} />);
        });
        await act(async () => pending[0].answer(TARGET));
        openGuide();
        act(() => {
          mockGuideProps?.onNeedNextDay?.();
        });
        await act(async () => {
          jest.advanceTimersByTime(1);
        });
        expect(prepareDays).toHaveBeenCalledTimes(1);
        expect(prepareDays.mock.calls[0][0]).toBe(
          BigInt(DAY_START + 24 * 60 * MIN),
        );
        const isLive = prepareDays.mock.calls[0][1].isLive;
        expect(isLive()).toBe(true);
        act(() => {
          mockGuideProps?.onTune(2);
        });
        expect(isLive()).toBe(false);
      });

      it("does not build it for a guide that closed before it was time", async () => {
        const daysAt = await mountCounting();
        openGuide();
        act(() => {
          mockGuideProps?.onNeedNextDay?.();
        });
        act(() => {
          mockGuideProps?.onTune(2);
        });
        act(() => {
          jest.advanceTimersByTime(1000);
        });
        expect(daysAt).not.toHaveBeenCalled();
      });
    });

    it("traces the raw name of every key, lower-cased, for finding what the stick's remote sends (debug only)", async () => {
      const { source, pending } = fakePlayback();
      mountedProps = signOutProps(source, jest.fn());
      act(() => {
        mounted = create(<LiveScreen {...mountedProps} />);
      });
      await act(async () => pending[0].answer(TARGET));
      const traced = (trace as jest.Mock).mock;
      traced.calls.length = 0;
      act(() =>
        mockKeyHandler?.({ eventType: "Page_Down", eventKeyAction: 0 }),
      );
      act(() => mockKeyHandler?.({ eventType: "info", eventKeyAction: 1 }));
      expect(traced.calls).toContainEqual(["tv:raw", "page_down", 0]);
      expect(traced.calls).toContainEqual(["tv:raw", "info", 1]);
    });

    it("traces that the guide was asked to open", async () => {
      const { source, pending } = fakePlayback();
      mountedProps = signOutProps(source, jest.fn());
      act(() => {
        mounted = create(<LiveScreen {...mountedProps} />);
      });
      await act(async () => pending[0].answer(TARGET));
      const traced = (trace as jest.Mock).mock;
      traced.calls.length = 0;
      act(() => {
        pressBack();
      });
      expect(traced.calls).toContainEqual(["guide:open", "requested"]);
    });

    it("traces that the handler is registered and what a Back press did (debug words only)", async () => {
      const { source, pending } = fakePlayback();
      mountedProps = signOutProps(source, jest.fn());
      const traced = (trace as jest.Mock).mock;
      traced.calls.length = 0;
      act(() => {
        mounted = create(<LiveScreen {...mountedProps} />);
      });
      await act(async () => pending[0].answer(TARGET));
      expect(traced.calls).toContainEqual(["back:handler", "registered"]);
      act(() => {
        pressBack();
      });
      expect(traced.calls).toContainEqual(["back:press", "openguide"]);
    });

    it("stops the player, sends the final report, releases the source, then signs out, in that order, once", async () => {
      const order: string[] = [];
      let finishReport!: () => void;
      jest
        .spyOn(LiveReporting.prototype, "closeAndJoin")
        .mockImplementation(() => {
          order.push("report");
          return new Promise<void>((resolve) => {
            finishReport = resolve;
          });
        });
      const { source, pending } = fakePlayback();
      source.release.mockImplementation(() => order.push("release"));
      const onSignOut = jest.fn(() => order.push("signOut"));
      mountedProps = signOutProps(source, onSignOut);
      act(() => {
        mounted = create(<LiveScreen {...mountedProps} />);
      });
      await act(async () => pending[0].answer(TARGET));
      controller().stop.mockImplementation(() => {
        order.push("stop");
        return Promise.resolve();
      });
      openGuide();
      chooseSignOut();
      // A second press while the first is still finishing does nothing.
      chooseSignOut();
      await act(async () => undefined);
      // The token is still the signed-in one until the report is done: nothing after it has run yet.
      expect(order).toEqual(["stop", "report"]);
      await act(async () => {
        finishReport();
      });
      expect(order).toEqual(["stop", "report", "release", "signOut"]);
      expect(onSignOut).toHaveBeenCalledTimes(1);
      // And a press after it finished does nothing either.
      chooseSignOut();
      expect(order).toEqual(["stop", "report", "release", "signOut"]);
    });

    it("traces each step of the sign-out, once, in order, as fixed words (debug builds only)", async () => {
      let finishReport!: () => void;
      jest.spyOn(LiveReporting.prototype, "closeAndJoin").mockImplementation(
        () =>
          new Promise<void>((resolve) => {
            finishReport = resolve;
          }),
      );
      (trace as jest.Mock).mockClear();
      const { source, pending } = fakePlayback();
      const onSignOut = jest.fn();
      mountedProps = signOutProps(source, onSignOut);
      act(() => {
        mounted = create(<LiveScreen {...mountedProps} />);
      });
      await act(async () => pending[0].answer(TARGET));
      openGuide();
      chooseSignOut();
      await act(async () => undefined);
      const steps = () =>
        (trace as jest.Mock).mock.calls
          .filter((c) => c[0] === "signout:step")
          .map((c) => c[1]);
      // The tune is dropped; the final report has not finished.
      expect(steps()).toEqual(["dropped"]);
      await act(async () => {
        finishReport();
      });
      expect(steps()).toEqual(["dropped", "reported", "released", "left"]);
    });

    it("a sign-out in progress stops it (isLive false) without the screen having gone", async () => {
      const prepareDays = jest.fn(
        (_at: bigint, _pacing: { isLive: () => boolean }) =>
          new Promise<void>(() => undefined),
      );
      const onSignOut = jest.fn();
      const { source, pending } = fakePlayback();
      mountedProps = signOutProps(source, onSignOut);
      act(() => {
        mounted = create(
          <LiveScreen
            {...mountedProps}
            run={{ ...RUN, prepareDays } as unknown as LineupResult}
          />,
        );
      });
      await act(async () => pending[0].answer(TARGET));
      act(() => controller().deps.onPlaying());
      act(() => {
        jest.advanceTimersByTime(PREPARE_DAYS_DELAY_MS);
      });
      const isLive = prepareDays.mock.calls[0][1].isLive;
      expect(isLive()).toBe(true);
      openGuide();
      chooseSignOut();
      expect(isLive()).toBe(false);
    });

    it("tunes nothing if the app goes away and comes back while the sign-out finishes", async () => {
      const { source, pending } = fakePlayback();
      const onSignOut = jest.fn();
      mountedProps = signOutProps(source, onSignOut);
      act(() => {
        mounted = create(<LiveScreen {...mountedProps} />);
      });
      await act(async () => pending[0].answer(TARGET));
      openGuide();
      chooseSignOut();
      app.send("background");
      app.send("active");
      await act(async () => undefined);
      expect(pending.map((p) => p.id)).toEqual(["a"]);
      expect(controller().start).toHaveBeenCalledTimes(1);
    });

    it("a screen that has gone before the sign-out finishes does not run onSignOut, but the session's work still finishes", async () => {
      let finishReport!: () => void;
      jest.spyOn(LiveReporting.prototype, "closeAndJoin").mockImplementation(
        () =>
          new Promise<void>((resolve) => {
            finishReport = resolve;
          }),
      );
      const { source, pending } = fakePlayback();
      const onSignOut = jest.fn();
      mountedProps = signOutProps(source, onSignOut);
      act(() => {
        mounted = create(<LiveScreen {...mountedProps} />);
      });
      await act(async () => pending[0].answer(TARGET));
      openGuide();
      chooseSignOut();
      act(() => mounted?.unmount());
      mounted = null;
      // The unmount released the source once; the sign-out's own release is still to come, after the report.
      const afterUnmount = source.release.mock.calls.length;
      await act(async () => {
        finishReport();
      });
      expect(source.release).toHaveBeenCalledTimes(afterUnmount + 1);
      // A screen that has gone has nothing left to sign out.
      expect(onSignOut).not.toHaveBeenCalled();
    });

    it("with no sign-out handler the menu item does nothing", async () => {
      const { source, pending } = fakePlayback();
      mountedProps = {
        run: RUN,
        kidsLock: null,
        playback: source,
        onExit: jest.fn(),
      };
      act(() => {
        mounted = create(<LiveScreen {...mountedProps} />);
      });
      await act(async () => pending[0].answer(TARGET));
      openGuide();
      chooseSignOut();
      expect(controller().stop).not.toHaveBeenCalled();
      expect(source.release).not.toHaveBeenCalled();
    });
  });

  describe("the guide (#175)", () => {
    let pressBack: () => boolean = () => false;
    beforeEach(() => {
      jest
        .spyOn(BackHandler, "addEventListener")
        .mockImplementation((_event, handler) => {
          pressBack = handler as () => boolean;
          return { remove: jest.fn() } as unknown as ReturnType<
            typeof BackHandler.addEventListener
          >;
        });
    });
    const openGuide = () => {
      act(() => {
        pressBack();
      });
      expect(mockGuideProps).not.toBeNull();
    };

    // What the guide's "Playing" means: the channel tuned last, the one playing OR BEING TUNED (the Fire's `playingChannel`, LiveChannel.kt:167-168,
    // "The channel tuned last (the one playing, or being tuned)"). So it is the tuned channel while its picture loads and while a card is up.
    it("tells the guide the tuned channel is the playing one while its describe is still being asked", async () => {
      const { source } = fakePlayback();
      mount(source);
      openGuide();
      expect(mockGuideProps?.currentChannel).toBe(1);
    });

    it("tells the guide what its picture label says: the tune's banner, then what is playing (#806, Fire `pictureLabelOf`)", async () => {
      const lead = () =>
        (mockGuideProps as unknown as { pictureLead?: unknown }).pictureLead as
          { label: string; title: string | null } | undefined;
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(TARGET));
      act(() => controller().deps.onPlaying());
      openGuide();
      expect(lead()?.label).toBe("now");
      // A pick tunes another channel; the guide is opened again while it is on its way.
      act(() => mockGuideProps?.onTune(2));
      openGuide();
      expect(lead()?.label).toBe("tuningIn");
      const title = lead()?.title;
      await act(async () => pending[pending.length - 1].answer(TARGET));
      act(() => controller().deps.onPlaying());
      await act(async () => {
        jest.advanceTimersByTime(1000);
      });
      expect(lead()).toEqual({ label: "now", title });
      // A dead one is a card, with nothing named as playing.
      act(() => controller().deps.onError("timeout"));
      expect(lead()?.label).not.toBe("tuningIn");
    });

    it("and over a card: a channel in its slate is the playing channel", async () => {
      jest.setSystemTime(DAY_START + 70 * MIN);
      const { source } = fakePlayback();
      mount(source);
      openGuide();
      expect(mockGuideProps?.currentChannel).toBe(1);
    });

    it("opens on Back at the channel that is on, and a pick tunes it, closes the guide and settles no flip of its own", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(TARGET));
      // A flip pressed before the guide opens would settle onto channel 2; the guide's pick replaces it.
      act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 0 }));
      act(() => mockKeyHandler?.({ eventType: "up", eventKeyAction: 1 }));
      openGuide();
      expect(mockGuideProps?.currentChannel).toBe(1);
      act(() => mockGuideProps?.onTune(2));
      mockGuideProps = null;
      expect(pending.map((p) => p.id)).toEqual(["a", "c"]);
      act(() => {
        jest.advanceTimersByTime(10 * SETTLE_MS);
      });
      expect(pending.map((p) => p.id)).toEqual(["a", "c"]);
      // The guide is gone: nothing rendered it again.
      expect(mockGuideProps).toBeNull();
    });

    it("closing it leaves live TV: the player stops, onExit runs once, and nothing is tuned", async () => {
      const onExit = jest.fn();
      const { source, pending } = fakePlayback();
      mount(source, { onExit });
      await act(async () => pending[0].answer(TARGET));
      openGuide();
      act(() => mockGuideProps?.onClose());
      expect(controller().stop).toHaveBeenCalledTimes(1);
      expect(onExit).toHaveBeenCalledTimes(1);
      expect(pending.map((p) => p.id)).toEqual(["a"]);
    });

    it("the channels menu item calls onChannels and nothing else", async () => {
      const onChannels = jest.fn();
      const { source, pending } = fakePlayback();
      mount(source, { onChannels });
      await act(async () => pending[0].answer(TARGET));
      openGuide();
      act(() => mockGuideProps?.onMenu("channels"));
      expect(onChannels).toHaveBeenCalledTimes(1);
      expect(controller().stop).not.toHaveBeenCalled();
      expect(pending.map((p) => p.id)).toEqual(["a"]);
    });

    it("while a sign-out finishes, a pick and a close do nothing", async () => {
      const onExit = jest.fn();
      const { source, pending } = fakePlayback();
      mount(source, { onExit, onSignOut: jest.fn() });
      await act(async () => pending[0].answer(TARGET));
      openGuide();
      chooseSignOut();
      const stops = controller().stop.mock.calls.length;
      act(() => mockGuideProps?.onTune(2));
      act(() => mockGuideProps?.onClose());
      expect(pending.map((p) => p.id)).toEqual(["a"]);
      expect(onExit).not.toHaveBeenCalled();
      expect(controller().stop).toHaveBeenCalledTimes(stops);
    });
  });

  describe("choosing a track, a subtitle or a version (#88)", () => {
    const PLAYING = {
      sources: [],
      sourceId: mediaSourceId("src00001"),
      audioIndex: null,
      subtitle: { kind: "off" },
      transcoding: true,
    } as unknown as PlayingTracks;
    const CHOICE: TrackPickerChoice = { kind: "subtitleOff" };

    /** A source that can be chosen on: its verdict, and when the device has kept it, are the test's. */
    function choosable(
      verdict: ChooseVerdict = "applied",
      kept: Promise<boolean> = Promise.resolve(true),
    ) {
      const base = fakePlayback();
      const tracks = {
        playing: jest.fn(() => PLAYING),
        choose: jest.fn(() => ({
          verdict,
          keep: jest.fn(() => kept),
          revert: jest.fn(),
        })),
      };
      const source = Object.assign(base.source, { tracks });
      return { ...base, source, tracks };
    }
    const chooserRef: { current: TrackChooser | null } = { current: null };
    const mountChoosing = (source: PlaybackSource) => {
      chooserRef.current = null;
      mount(source, { trackChooser: chooserRef });
    };

    it("hands the picker UI what plays now, and nothing once the screen has gone", async () => {
      const { source, pending } = choosable();
      mountChoosing(source);
      await act(async () => pending[0].answer(TARGET));
      expect(chooserRef.current?.playing()).toBe(PLAYING);
      act(() => mounted?.unmount());
      mounted = null;
      expect(chooserRef.current).toBeNull();
    });

    it("a source with nothing to choose from leaves the chooser null", async () => {
      const { source, pending } = fakePlayback();
      mountChoosing(source);
      await act(async () => pending[0].answer(TARGET));
      expect(chooserRef.current).toBeNull();
    });

    it("a choice that applies describes the same item again at the current position at once, and plays it", async () => {
      const { source, pending, tracks } = choosable("applied");
      mountChoosing(source);
      await act(async () => pending[0].answer(TARGET));
      let outcome: ChooseOutcome | undefined;
      act(() => {
        outcome = chooserRef.current?.choose(CHOICE);
      });
      expect(outcome?.result).toBe("applied");
      expect(outcome?.retuned).toBe(true);
      expect(tracks.choose).toHaveBeenCalledWith(CHOICE);
      expect(pending.map((p) => p.id)).toEqual(["a", "a"]);
      // The same place in the item, not the opening of it.
      const [first, again] = source.describe.mock.calls;
      expect(again[1]).toBe(first[1]);
      await act(async () => pending[1].answer(NEXT_TARGET));
      expect(controller().start).toHaveBeenLastCalledWith(NEXT_TARGET);
    });

    it("does not wait for the device: it plays while the save is still pending, and `kept` says how it went once the picture plays", async () => {
      let keep!: (saved: boolean) => void;
      const device = new Promise<boolean>((resolve) => {
        keep = resolve;
      });
      const { source, pending, tracks } = choosable("applied", device);
      mountChoosing(source);
      await act(async () => pending[0].answer(TARGET));
      let outcome: ChooseOutcome | undefined;
      act(() => {
        outcome = chooserRef.current?.choose(CHOICE);
      });
      expect(pending.map((p) => p.id)).toEqual(["a", "a"]);
      let saved: boolean | null = null;
      void outcome?.kept.then((value) => {
        saved = value;
      });
      // The device is asked only once the new choice plays (Fire `Switching.kt`: `remember` after the switch took).
      const asked = () =>
        (tracks.choose.mock.results[0].value as { keep: jest.Mock }).keep;
      expect(asked()).not.toHaveBeenCalled();
      await act(async () => pending[1].answer(NEXT_TARGET));
      act(() => controller().deps.onPlaying());
      await act(async () => undefined);
      expect(asked()).toHaveBeenCalledTimes(1);
      expect(saved).toBeNull();
      await act(async () => {
        keep(false);
      });
      expect(saved).toBe(false);
    });

    it("what is already playing, a stale row and a busy source describe nothing again, and say which", async () => {
      for (const verdict of ["unchanged", "stale", "busy"] as const) {
        const { source, pending } = choosable(verdict);
        mountChoosing(source);
        await act(async () => pending[0].answer(TARGET));
        let outcome: ChooseOutcome | undefined;
        act(() => {
          outcome = chooserRef.current?.choose(CHOICE);
        });
        expect(outcome?.result).toBe(verdict);
        expect(outcome?.retuned).toBe(false);
        expect(pending.map((p) => p.id)).toEqual(["a"]);
        act(() => mounted?.unmount());
        mounted = null;
      }
    });

    it("does nothing, and asks the source nothing, while the app is away", async () => {
      const { source, pending, tracks } = choosable();
      mountChoosing(source);
      await act(async () => pending[0].answer(TARGET));
      app.send("background");
      let outcome: ChooseOutcome | undefined;
      act(() => {
        outcome = chooserRef.current?.choose(CHOICE);
      });
      expect(outcome?.result).toBe("ignored");
      expect(outcome?.retuned).toBe(false);
      expect(tracks.choose).not.toHaveBeenCalled();
    });

    it("does nothing while the guide is open, or while a sign-out finishes", async () => {
      let pressBack: () => boolean = () => false;
      jest
        .spyOn(BackHandler, "addEventListener")
        .mockImplementation((_event, handler) => {
          pressBack = handler as () => boolean;
          return { remove: jest.fn() } as unknown as ReturnType<
            typeof BackHandler.addEventListener
          >;
        });
      const { source, pending, tracks } = choosable();
      chooserRef.current = null;
      mount(source, { trackChooser: chooserRef, onSignOut: jest.fn() });
      await act(async () => pending[0].answer(TARGET));
      act(() => {
        pressBack();
      });
      let outcome: ChooseOutcome | undefined;
      act(() => {
        outcome = chooserRef.current?.choose(CHOICE);
      });
      expect(outcome?.result).toBe("ignored");
      // The guide's sign-out begins: a choice made meanwhile is not acted on either.
      chooseSignOut();
      act(() => {
        outcome = chooserRef.current?.choose(CHOICE);
      });
      expect(outcome?.result).toBe("ignored");
      expect(tracks.choose).not.toHaveBeenCalled();
    });

    describe("the re-describe is a seek as far as reporting and the screen go", () => {
      it("reports the seek's start at once and its landing when the new picture plays, at the place it was described from", async () => {
        const seeking = jest.spyOn(LiveReporting.prototype, "seeking");
        const seeked = jest.spyOn(LiveReporting.prototype, "seeked");
        const { source, pending } = choosable("applied");
        mountChoosing(source);
        await act(async () => pending[0].answer(TARGET));
        act(() => controller().deps.onPlaying());
        act(() => {
          chooserRef.current?.choose(CHOICE);
        });
        expect(seeking).toHaveBeenCalledTimes(1);
        const toMs = seeking.mock.calls[0][1];
        expect(source.describe.mock.calls[1][1]).toBe(toMs);
        await act(async () => pending[1].answer(NEXT_TARGET));
        expect(seeked).not.toHaveBeenCalled();
        act(() => controller().deps.onPlaying());
        expect(seeked).toHaveBeenCalledWith(toMs);
      });

      it("a choice whose new stream does not play is gone back on by describing, not by seeking the failing player (#486)", async () => {
        const { source, pending } = choosable("applied");
        mountChoosing(source);
        await act(async () => pending[0].answer(TARGET));
        act(() => controller().deps.onPlaying());
        controller().seek.mockReturnValue(true);
        act(() => {
          chooserRef.current?.choose(CHOICE);
        });
        await act(async () => pending[1].answer(NEXT_TARGET));
        await act(async () => controller().deps.onError("player"));
        expect(controller().seek).not.toHaveBeenCalled();
        expect(pending).toHaveLength(3);
      });

      it("a seek in place after a track switch turns the strip's arc (#486)", async () => {
        const { source, pending } = choosable("applied");
        mountChoosing(source);
        await act(async () => pending[0].answer(TARGET));
        act(() => controller().deps.onPlaying());
        act(() => {
          chooserRef.current?.choose(CHOICE);
        });
        await act(async () => pending[1].answer(NEXT_TARGET));
        act(() => controller().deps.onPlaying());
        controller().seek.mockReturnValue(true);
        act(() => mockKeyHandler?.({ eventType: "rewind", eventKeyAction: 0 }));
        act(() => mockKeyHandler?.({ eventType: "rewind", eventKeyAction: 1 }));
        act(() => {
          jest.advanceTimersByTime(1000);
        });
        expect(controller().seek).toHaveBeenCalledTimes(1);
        expect(JSON.stringify(mounted?.toJSON())).toContain("Seeking");
      });

      it("a choice describes the stream again though the player could seek in place, and so does going back from it (#486)", async () => {
        const { source, pending } = choosable("applied");
        mountChoosing(source);
        await act(async () => pending[0].answer(TARGET));
        act(() => controller().deps.onPlaying());
        controller().seek.mockReturnValue(true);
        act(() => {
          chooserRef.current?.choose(CHOICE);
        });
        expect(pending).toHaveLength(2);
        // The new choice does not play: the previous one is described again, not sought on the player being stopped.
        await act(async () => pending[1].reject());
        expect(pending).toHaveLength(3);
        expect(controller().seek).not.toHaveBeenCalled();
      });

      it("a choice made while paused stays paused on the new describe, as a seek does", async () => {
        const unpaused = jest.spyOn(LiveReporting.prototype, "unpaused");
        const { source, pending } = choosable("applied");
        mountChoosing(source);
        await act(async () => pending[0].answer(TARGET));
        act(() => controller().deps.onPlaying());
        act(() =>
          mockKeyHandler?.({ eventType: "playpause", eventKeyAction: 0 }),
        );
        act(() =>
          mockKeyHandler?.({ eventType: "playpause", eventKeyAction: 1 }),
        );
        act(() => {
          chooserRef.current?.choose(CHOICE);
        });
        await act(async () => pending[1].answer(NEXT_TARGET));
        const pauses = controller().pause.mock.calls.length;
        act(() => controller().deps.onPlaying());
        expect(controller().pause).toHaveBeenCalledTimes(pauses + 1);
        expect(unpaused).not.toHaveBeenCalled();
      });
    });
  });

  describe("Select opens the banner's buttons, Live and Last (Fire's actions banner, v1.0.0)", () => {
    const shown = () => JSON.stringify(mounted?.toJSON());
    const press = (eventType: string) => {
      act(() => mockKeyHandler?.({ eventType, eventKeyAction: 0 }));
      act(() => mockKeyHandler?.({ eventType, eventKeyAction: 1 }));
    };
    const wait = (ms: number) =>
      act(async () => {
        jest.advanceTimersByTime(ms);
      });
    // The buttons as drawn: their words, and which one has the focus.
    const buttons = () =>
      mounted!.root
        .findAll(
          (n) =>
            (n.type as unknown) === "View" &&
            n.props.accessibilityRole === "button",
        )
        .map((n) => ({
          word: n.findAll((t) => (t.type as unknown) === "Text")[0].props
            .children as string,
          focused: n.props.accessibilityState.selected === true,
        }));
    let backs: Array<() => boolean> = [];
    // Channel 1 playing, no banner. With `last`, the viewer came from channel 2 (a flip down then up would also do): channel 1 is on and
    // channel 2 is the one before it. `behind` steps back so that Live shows.
    const open = async (last: boolean, behind = false) => {
      backs = [];
      jest
        .spyOn(BackHandler, "addEventListener")
        .mockImplementation((_e, h) => {
          backs.push(h as () => boolean);
          return { remove: jest.fn() } as never;
        });
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(TARGET));
      act(() => controller().deps.onPlaying());
      await wait(2 * BANNER_MS);
      if (last) {
        press("up");
        await wait(SETTLE_MS + 1);
        await act(async () => pending[1].answer(TARGET));
        act(() => controller().deps.onPlaying());
        await wait(2 * BANNER_MS);
      }
      if (behind) {
        press("rewind");
        await wait(5000);
        await act(async () => pending[pending.length - 1].answer(TARGET));
        act(() => controller().deps.onPlaying());
        await wait(2 * BANNER_MS);
      }
      return { pending };
    };

    it("with nothing else to show (live, no previous channel) Select shows Info alone, focused", async () => {
      await open(false);
      press("select");
      expect(shown()).toContain("Channel 1");
      expect(buttons()).toEqual([{ word: "Info", focused: true }]);
    });

    it("the Info key with no banner up opens the buttons, as Select does (Fire showInfo)", async () => {
      await open(true);
      press("info");
      expect(shown()).toContain("Channel 2");
      expect(buttons()).toEqual([
        { word: "Info", focused: true },
        { word: "Last", focused: false },
      ]);
    });

    const panel = () =>
      mounted!.root.findAll(
        (n) =>
          (n.type as unknown) === "View" && n.props.testID === "info-panel",
      );
    const back = () =>
      act(() => {
        backs[backs.length - 1]();
      });

    it("Select on Info puts the details in the banner's place until Back, which brings the buttons back", async () => {
      await open(true);
      press("select");
      press("select");
      expect(panel()).toHaveLength(1);
      expect(buttons()).toEqual([]);
      expect(shown()).toContain("Back to close");
      // No clock on the details, and Select does nothing on them.
      await wait(3 * ACTIONS_MS);
      press("select");
      press("info");
      expect(panel()).toHaveLength(1);
      back();
      expect(panel()).toHaveLength(0);
      expect(buttons()).toEqual([
        { word: "Info", focused: true },
        { word: "Last", focused: false },
      ]);
    });

    it("the Info key with the banner up opens the details, and Down with nothing to scroll flips", async () => {
      await open(false);
      press("select");
      press("info");
      expect(panel()).toHaveLength(1);
      press("down");
      expect(panel()).toHaveLength(0);
    });

    it("the guide takes the details down", async () => {
      await open(false);
      press("select");
      press("select");
      press("guide");
      expect(panel()).toHaveLength(0);
    });

    it("shows Info focused with Last beside it; Right moves to Last", async () => {
      await open(true);
      press("select");
      expect(buttons()).toEqual([
        { word: "Info", focused: true },
        { word: "Last", focused: false },
      ]);
      press("right");
      press("right");
      expect(buttons()[1].focused).toBe(true);
    });

    it("Select on Last tunes the channel before this one and ends the buttons", async () => {
      const { pending } = await open(true);
      const before = pending.length;
      press("select");
      press("right");
      press("select");
      expect(pending.length).toBe(before + 1);
      expect(shown()).not.toContain("Channel actions");
      expect(shown()).toContain("Channel 1");
    });

    it("shows Live, Info, Last while behind, Info focused; neither end is passed", async () => {
      await open(true, true);
      press("select");
      const focused = () => buttons().map((b) => b.focused);
      expect(buttons().map((b) => b.word)).toEqual(["Live", "Info", "Last"]);
      expect(focused()).toEqual([false, true, false]);
      press("left");
      press("left");
      expect(focused()).toEqual([true, false, false]);
      press("right");
      press("right");
      press("right");
      expect(focused()).toEqual([false, false, true]);
    });

    it("Select on Live with a picture that cannot seek tunes the block again, and the viewer is live", async () => {
      const { pending } = await open(false, true);
      const before = pending.length;
      press("select");
      press("left");
      expect(buttons()).toEqual([
        { word: "Live", focused: true },
        { word: "Info", focused: false },
      ]);
      press("select");
      expect(pending.length).toBe(before + 1);
      expect(buttons()).toEqual([]);
      await act(async () => pending[pending.length - 1].answer(TARGET));
      act(() => controller().deps.onPlaying());
      press("select");
      expect(buttons()).toEqual([{ word: "Info", focused: true }]);
    });

    it("Select on Live seeks the playing picture to its live place, with nothing described (#735)", async () => {
      const unpaused = jest.spyOn(LiveReporting.prototype, "unpaused");
      const { pending } = await open(false, true);
      controller().seek.mockClear();
      controller().seek.mockReturnValue(true);
      const before = pending.length;
      const behind = pending[before - 1];
      const askedAt = Date.now();
      press("select");
      press("left");
      press("select");
      expect(controller().seek).toHaveBeenCalledTimes(1);
      expect(pending).toHaveLength(before);
      expect(unpaused).not.toHaveBeenCalled();
      // The schedule's live place: ahead of where the step back landed by at least the time gone by since.
      const [toMs] = controller().seek.mock.calls[0];
      expect(toMs).toBeGreaterThanOrEqual(
        (behind.offsetMs ?? 0) + Date.now() - askedAt + 10_000,
      );
      // The row stays, Live gone and Info focused, until its time (Fire).
      expect(buttons()).toEqual([{ word: "Info", focused: true }]);
      await wait(ACTIONS_MS);
      expect(buttons()).toEqual([]);
    });

    it("Select on Live once another block is on tunes it: nothing is sought (#735)", async () => {
      const { pending } = await open(false, true);
      controller().seek.mockClear();
      controller().seek.mockReturnValue(true);
      press("select");
      press("left");
      // Past this block's end. The clock alone moves, so the row stays up and no block timer runs.
      jest.setSystemTime(Date.now() + 2 * 60 * 60_000);
      const before = pending.length;
      press("select");
      expect(controller().seek).not.toHaveBeenCalled();
      expect(pending).toHaveLength(before + 1);
    });

    it("Select on Live on a paused picture seeks it and plays (#735)", async () => {
      const unpaused = jest.spyOn(LiveReporting.prototype, "unpaused");
      const { pending } = await open(false, true);
      controller().seek.mockClear();
      controller().seek.mockReturnValue(true);
      const before = pending.length;
      press("select");
      press("left");
      // Paused with the row up: Select is still the row's.
      press("playpause");
      expect(controller().resume).not.toHaveBeenCalled();
      press("select");
      expect(controller().seek).toHaveBeenCalledTimes(1);
      expect(pending).toHaveLength(before);
      expect(unpaused).toHaveBeenCalledTimes(1);
      expect(controller().resume).toHaveBeenCalledTimes(1);
    });

    it("a Go to live seek that shows nothing is tuned at the live place (#735)", async () => {
      const { pending } = await open(false, true);
      controller().seek.mockClear();
      controller().seek.mockReturnValue(true);
      const before = pending.length;
      press("select");
      press("left");
      press("select");
      // The seek's timeout runs for 20 s before it says so.
      jest.setSystemTime(Date.now() + 20_000);
      await act(async () => controller().deps.onError("timeout"));
      expect(controller().seek).toHaveBeenCalledTimes(1);
      expect(pending).toHaveLength(before + 1);
      // Where live is now, not where it was when Live was pressed.
      expect(pending[before].offsetMs).toBeGreaterThanOrEqual(
        controller().seek.mock.calls[0][0] + 20_000,
      );
    });

    it("a pause during a Go to live seek keeps the viewer at its target, not thrown to live (#735)", async () => {
      const { pending } = await open(false, true);
      controller().seek.mockClear();
      controller().seek.mockReturnValue(true);
      const before = pending.length;
      press("select");
      press("left");
      press("select");
      press("playpause");
      press("playpause");
      jest.setSystemTime(Date.now() + 20_000);
      await act(async () => controller().deps.onError("timeout"));
      expect(pending).toHaveLength(before + 1);
      expect(pending[before].offsetMs).toBe(controller().seek.mock.calls[0][0]);
    });

    it("Back closes the buttons and the banner, and is the buttons' alone; the next Back is the guide's", async () => {
      await open(true);
      press("select");
      let handled = false;
      act(() => {
        handled = backs[backs.length - 1]();
      });
      expect(handled).toBe(true);
      expect(buttons()).toEqual([]);
      expect(shown()).not.toContain("Channel 1");
      act(() => {
        handled = backs[backs.length - 1]();
      });
      expect(handled).toBe(true);
      expect(mockGuideProps).not.toBeNull();
    });

    it("the buttons stay ACTIONS_MS after the last key: Left and Right start the time again", async () => {
      await open(true, true);
      press("select");
      await wait(ACTIONS_MS - 1000);
      press("right");
      await wait(ACTIONS_MS - 1000);
      expect(buttons()).toHaveLength(3);
      await wait(1001);
      expect(buttons()).toEqual([]);
      expect(shown()).not.toContain("Channel 1");
    });

    it("a flip press keeps the buttons up (the tune it settles into then ends them)", async () => {
      await open(true);
      press("select");
      await wait(ACTIONS_MS - 1000);
      press("up");
      expect(buttons().map((b) => b.word)).toEqual(["Info", "Last"]);
    });

    it("a tune that lands ends the buttons", async () => {
      const { pending } = await open(true);
      press("select");
      press("up");
      await wait(SETTLE_MS + 1);
      await act(async () => pending[pending.length - 1].answer(TARGET));
      expect(buttons()).toEqual([]);
    });

    it("the keys are not taken while the buttons are not up: Select on a paused picture plays it, and Left steps it back", async () => {
      await open(true);
      press("playpause");
      press("select");
      expect(buttons()).toEqual([]);
      press("playpause");
      press("right");
      press("left");
      expect(buttons()).toEqual([]);
      expect(shown()).not.toContain("Channel actions");
    });
  });
  describe("the Audio, Subtitles and Version chips and the picker they open (Fire BannerActions.kt, TrackPicker.kt, v1.0.0)", () => {
    const shown = () => JSON.stringify(mounted?.toJSON());
    const press = (eventType: string) => {
      act(() => mockKeyHandler?.({ eventType, eventKeyAction: 0 }));
      act(() => mockKeyHandler?.({ eventType, eventKeyAction: 1 }));
    };
    const wait = (ms: number) =>
      act(async () => {
        jest.advanceTimersByTime(ms);
      });
    const texts = (role: "chips" | "rows") =>
      mounted!.root
        .findAll(
          (n) =>
            (n.type as unknown) === "View" &&
            typeof n.props.accessibilityLabel === "string" &&
            (role === "chips"
              ? /^(Audio|Subtitles|Version)(: |, couldn't)/.test(
                  n.props.accessibilityLabel,
                )
              : n.props.accessibilityRole === "button" &&
                !/^(Live|Last)$/.test(n.props.accessibilityLabel) &&
                !/^(Audio|Subtitles|Version)(: |, couldn't)/.test(
                  n.props.accessibilityLabel,
                )),
        )
        .map((n) => ({
          label: n.props.accessibilityLabel as string,
          focused: n.props.accessibilityState?.selected === true,
        }));
    const chips = () => texts("chips");
    // The picker's rows are drawn in the sheet: its Views with a button role that are not the row's own.
    const pickerRows = () =>
      mounted!.root
        .findAll(
          (n) =>
            (n.type as unknown) === "View" &&
            n.props.accessibilityRole === "button" &&
            typeof n.props.accessibilityLabel === "string" &&
            n.props.accessibilityLabel !== undefined &&
            n.props.accessibilityState?.selected !== undefined &&
            !/^(Audio|Subtitles|Version)(: |, couldn't)/.test(
              n.props.accessibilityLabel,
            ),
        )
        .map((n) => n.props.accessibilityLabel as string);
    let backs: Array<() => boolean> = [];
    const open = async (
      verdict: ChooseVerdict = "applied",
      tracksPlaying: PlayingTracks = playingTracks(),
      over: Partial<LiveScreenProps> = {},
    ) => {
      backs = [];
      jest
        .spyOn(BackHandler, "addEventListener")
        .mockImplementation((_e, h) => {
          backs.push(h as () => boolean);
          return { remove: jest.fn() } as never;
        });
      const base = fakePlayback();
      const chosen = {
        verdict,
        keep: jest.fn(() => Promise.resolve(true)),
        revert: jest.fn(),
      };
      const tracks = {
        playing: jest.fn(() => tracksPlaying),
        choose: jest.fn(() => chosen),
      };
      const source = Object.assign(base.source, { tracks });
      mount(source, over);
      await act(async () => base.pending[0].answer(TARGET));
      act(() => controller().deps.onPlaying());
      await wait(2 * BANNER_MS);
      return { pending: base.pending, tracks, chosen };
    };
    const back = () => {
      let handled = false;
      act(() => {
        handled = backs[backs.length - 1]();
      });
      return handled;
    };

    it("Select shows the chips with what plays, 'Converting for this TV', and the first chip with a choice has the focus", async () => {
      await open();
      press("select");
      press("right");
      expect(chips()).toEqual([
        { label: "Audio: English 5.1", focused: true },
        { label: "Subtitles: Off", focused: false },
        { label: "Version: 1080p · HEVC", focused: false },
      ]);
      expect(shown()).toContain("Converting for this TV");
      // The chip's name and value are drawn.
      expect(shown()).toContain("English 5.1");
    });

    it("Left and Right move across the chips and stop at the ends; the banner stays another ACTIONS_MS", async () => {
      await open();
      press("select");
      press("right");
      press("right");
      expect(chips().map((c) => c.focused)).toEqual([false, true, false]);
      press("right");
      press("right");
      expect(chips().map((c) => c.focused)).toEqual([false, true, false]);
      press("left");
      expect(chips().map((c) => c.focused)).toEqual([true, false, false]);
      await wait(ACTIONS_MS - 1000);
      press("right");
      await wait(ACTIONS_MS - 1000);
      expect(chips()).toHaveLength(3);
      await wait(1001);
      expect(chips()).toEqual([]);
    });

    it("an item with nothing to choose from shows its chips and none takes the focus: they go after ACTIONS_MS", async () => {
      await open("applied", playingPlainTracks());
      press("select");
      expect(chips().map((c) => [c.label, c.focused])).toEqual([
        ["Audio: English 2.0", false],
        ["Subtitles: None", false],
        ["Version: 1080p · HEVC", false],
      ]);
      await wait(ACTIONS_MS + 1);
      expect(chips()).toEqual([]);
    });

    it("a source with no tracks to name has no chips", async () => {
      const { source, pending } = fakePlayback();
      mount(source);
      await act(async () => pending[0].answer(TARGET));
      act(() => controller().deps.onPlaying());
      press("select");
      expect(shown()).not.toContain("Converting for this TV");
      expect(chips()).toEqual([]);
    });

    it("Select on a chip opens its picker on the row that plays, and the banner's clock is suspended while it is up", async () => {
      await open();
      press("select");
      press("right");
      press("select");
      expect(pickerRows()).toEqual([
        "English · 5.1 · AC3, playing now, brief pause",
        "Spanish · 2.0 · AAC, brief pause",
      ]);
      await wait(3 * ACTIONS_MS);
      expect(pickerRows()).toHaveLength(2);
    });

    it("Up and Down move in the picker and never flip the channel; every other key is the picker's and does nothing", async () => {
      const { pending, tracks } = await open();
      press("select");
      press("right");
      press("select");
      const before = pending.length;
      const focusAt = () =>
        mounted!.root
          .findAll(
            (n) =>
              (n.type as unknown) === "View" &&
              n.props.accessibilityRole === "button" &&
              /brief pause/.test(String(n.props.accessibilityLabel)),
          )
          .findIndex(
            (n) =>
              n.props.style?.backgroundColor === GUIDE_COLORS.dark.focusFill,
          );
      expect(focusAt()).toBe(0);
      press("down");
      expect(focusAt()).toBe(1);
      press("down");
      expect(focusAt()).toBe(1);
      press("up");
      press("up");
      expect(focusAt()).toBe(0);
      for (const key of [
        "left",
        "right",
        "info",
        "menu",
        "playpause",
        "rewind",
        "fastforward",
        "channel_up",
      ]) {
        press(key);
      }
      await wait(SETTLE_MS + 1);
      expect(pending.length).toBe(before);
      expect(tracks.choose).not.toHaveBeenCalled();
      expect(pickerRows()).toHaveLength(2);
      expect(shown()).toContain("Channel 1");
    });

    it("Select chooses the row under the D-pad: it is handed to the source, and the screen describes the stream again", async () => {
      const { pending, tracks } = await open("applied");
      press("select");
      press("right");
      press("select");
      press("down");
      press("select");
      expect(tracks.choose).toHaveBeenCalledTimes(1);
      expect(tracks.choose).toHaveBeenCalledWith(
        expect.objectContaining({ kind: "audio", index: 2 }),
      );
      expect(pending.map((p) => p.id)).toEqual(["a", "a"]);
      expect(pickerRows()).toEqual([]);
    });

    it("a held Select chooses once, and the release of the Select that opened the picker chooses nothing", async () => {
      const { tracks } = await open("busy");
      act(() => mockKeyHandler?.({ eventType: "select", eventKeyAction: 0 }));
      act(() => mockKeyHandler?.({ eventType: "select", eventKeyAction: 1 }));
      // The first press opens the chips, the second the picker; the release of that second press arrives with the picker up.
      press("right");
      act(() => mockKeyHandler?.({ eventType: "select", eventKeyAction: 0 }));
      act(() => mockKeyHandler?.({ eventType: "select", eventKeyAction: 1 }));
      expect(tracks.choose).not.toHaveBeenCalled();
      // A held Select: one press and two repeats.
      act(() => mockKeyHandler?.({ eventType: "select", eventKeyAction: 0 }));
      act(() => mockKeyHandler?.({ eventType: "select", eventKeyAction: 0 }));
      act(() => mockKeyHandler?.({ eventType: "select", eventKeyAction: 0 }));
      act(() => mockKeyHandler?.({ eventType: "select", eventKeyAction: 1 }));
      expect(tracks.choose).toHaveBeenCalledTimes(1);
    });

    it("the playing row chosen again changes nothing and closes the picker to its chip", async () => {
      const { pending } = await open("unchanged");
      press("select");
      press("right");
      press("select");
      press("select");
      expect(pickerRows()).toEqual([]);
      expect(chips()[0].focused).toBe(true);
      expect(pending.map((p) => p.id)).toEqual(["a"]);
    });

    it("a busy source leaves the picker up; a stale row reads what plays again and closes it", async () => {
      const busy = await open("busy");
      press("select");
      press("right");
      press("select");
      press("select");
      expect(pickerRows()).toHaveLength(2);
      expect(busy.tracks.playing).toHaveBeenCalledTimes(1);
      act(() => mounted?.unmount());
      mounted = null;
      const stale = await open("stale");
      press("select");
      press("right");
      press("select");
      press("select");
      expect(pickerRows()).toEqual([]);
      expect(stale.tracks.playing).toHaveBeenCalledTimes(2);
      expect(chips()).toHaveLength(3);
    });

    it("Back closes the picker to its chip, then the banner; the next Back is the guide's", async () => {
      await open();
      press("select");
      press("right");
      press("right");
      press("select");
      expect(pickerRows().length).toBeGreaterThan(0);
      expect(back()).toBe(true);
      expect(pickerRows()).toEqual([]);
      expect(chips().map((c) => c.focused)).toEqual([false, true, false]);
      // Its clock runs again from the close.
      await wait(ACTIONS_MS - 1000);
      expect(chips()).toHaveLength(3);
      expect(back()).toBe(true);
      expect(chips()).toEqual([]);
      expect(back()).toBe(true);
      expect(mockGuideProps).not.toBeNull();
    });

    it("the Subtitles picker lists Off, the tracks and Server default, with what plays marked", async () => {
      const { tracks } = await open();
      press("select");
      press("right");
      press("right");
      press("select");
      expect(pickerRows()).toEqual(
        [
          "Off, playing now",
          "English · Text",
          "Spanish · Text",
          "Server default",
        ].map((l) => `${l}, brief pause`),
      );
      press("down");
      press("down");
      press("down");
      press("select");
      expect(tracks.choose).toHaveBeenCalledWith({
        kind: "subtitleServerDefault",
      });
    });

    describe("a switch re-tunes under 'Switching ...' and ends on Now, or on the previous choice (Fire Switching.kt)", () => {
      const STREAM_TARGET = {
        kind: "hlsMse",
        tag: "copy",
        route: "stream",
        pin: "src00002",
        sessionKey: 7,
      } as unknown as PlaybackTarget;
      const TRANSCODE_TARGET = {
        kind: "hlsMse",
        tag: "enc",
        route: "transcode",
      } as unknown as PlaybackTarget;
      // Opens the picker of the chip `rights` places along, moves `downs` rows and chooses.
      const choose = (rights: number, downs: number) => {
        press("select");
        // The focus starts on Info, one before the first chip.
        for (let i = 0; i <= rights; i++) press("right");
        press("select");
        for (let i = 0; i < downs; i++) press("down");
        press("select");
      };
      const labelNow = () =>
        /"(SWITCHING [A-Z]+|NOW|TUNING IN)"/.exec(shown())?.[1] ?? null;
      const picture = async (
        pending: { answer: (t: never) => void }[],
        at: number,
      ) => {
        await act(async () => pending[at].answer(NEXT_TARGET as never));
        act(() => controller().deps.onPlaying());
        await wait(MIN_SNOW_MS + 1);
      };

      it("says what is switched while the stream is described again, and Now once the picture plays; the choice is kept only then", async () => {
        const { pending, chosen } = await open();
        choose(0, 1);
        expect(labelNow()).toBe("SWITCHING AUDIO");
        expect(pickerRows()).toEqual([]);
        expect(chosen.keep).not.toHaveBeenCalled();
        await picture(pending, 1);
        expect(labelNow()).toBe("NOW");
        expect(chosen.keep).toHaveBeenCalledTimes(1);
        expect(chosen.revert).not.toHaveBeenCalled();
      });

      it("tells the guide what is being switched until the picture, then Now (#849)", async () => {
        const described = {
          title: "Show a",
          seriesName: null,
          kind: "Movie",
          seasonNumber: null,
          episodeNumber: null,
          productionYear: null,
          runtimeMs: 60 * MIN,
        };
        const { pending } = await open("applied", playingTracks(), {
          run: { ...RUN, describe: () => described } as unknown as LineupResult,
        });
        choose(0, 1);
        act(() => mockKeyHandler?.({ eventType: "guide", eventKeyAction: 0 }));
        expect(mockGuideProps).toMatchObject({
          pictureLead: { label: "switchingAudio", title: "Show a" },
        });
        await picture(pending, 1);
        expect(mockGuideProps).toMatchObject({
          pictureLead: { label: "now", title: "Show a" },
        });
      });

      it("a track switch is no seek: the strip shows no arc", async () => {
        await open();
        choose(0, 1);
        expect(labelNow()).toBe("SWITCHING AUDIO");
        expect(shown()).not.toContain("Seeking");
      });

      it("a switch while behind brings the strip's words back, as its retune does on Fire", async () => {
        const { pending } = await open();
        press("rewind");
        await wait(5000);
        await picture(pending, 1);
        await wait(2 * BANNER_MS);
        expect(shown()).not.toContain("seconds behind");
        choose(1, 1);
        // The linger runs from the picture, however long the new stream takes.
        await wait(2 * BANNER_MS);
        await picture(pending, 2);
        expect(shown()).toContain("seconds behind");
      });

      it("a switch takes lingering strip words down at once (Fire Switching)", async () => {
        const { pending } = await open();
        press("rewind");
        await wait(1600);
        await picture(pending, 1);
        expect(shown()).toContain("seconds behind");
        choose(1, 1);
        expect(shown()).not.toContain("seconds behind");
      });

      it("a switch made while paused takes the strip down until its picture (#755)", async () => {
        const { pending } = await open();
        act(() => controller().deps.onPlaying());
        await wait(MIN_SNOW_MS + 1);
        // Select opens the banner's row (on a paused picture it would play), then the viewer pauses.
        press("select");
        press("playpause");
        expect(shown()).toContain("Paused");
        press("right");
        press("select");
        press("down");
        press("select");
        expect(labelNow()).toContain("SWITCHING");
        await wait(1000);
        expect(shown()).not.toContain("Paused");
        await picture(pending, 1);
        await wait(600);
        expect(shown()).toContain("Paused");
      });

      it("the Switching banner says how far in the switch was made, as well as the minutes left (Fire retuneAt: joined at the place)", async () => {
        await open();
        choose(0, 1);
        expect(labelNow()).toBe("SWITCHING AUDIO");
        expect(shown()).toMatch(/\d+ min in · \d+ min left/);
      });

      it("a subtitle choice says Switching subtitles, and a version choice Switching version", async () => {
        const first = await open();
        choose(1, 1);
        expect(labelNow()).toBe("SWITCHING SUBTITLES");
        await picture(first.pending, 1);
        act(() => mounted?.unmount());
        mounted = null;
        await open();
        choose(2, 0);
        // The playing version chosen again is unchanged, a verdict the screen leaves alone: no label.
        expect(labelNow()).not.toBe("SWITCHING VERSION");
      });

      it("the Select banner reopens on the chip used when the picture is back, and goes after ACTIONS_MS", async () => {
        const { pending } = await open();
        choose(1, 1);
        await picture(pending, 1);
        expect(chips().map((c) => c.focused)).toEqual([false, true, false]);
        expect(chips()[1].label).toBe("Subtitles: Off");
        await wait(ACTIONS_MS + 1);
        expect(chips()).toEqual([]);
      });

      it("a new choice that does not describe is undone, the previous one is tuned again at the same place, and the chip says Couldn't switch", async () => {
        const { pending, chosen } = await open();
        choose(0, 1);
        const place = pending[1].offsetMs;
        await act(async () => pending[1].reject());
        expect(chosen.revert).toHaveBeenCalledTimes(1);
        // Tuned again, same item, same place, under the same label.
        expect(pending.map((p) => p.id)).toEqual(["a", "a", "a"]);
        expect(pending[2].offsetMs).toBe(place);
        expect(labelNow()).toBe("SWITCHING AUDIO");
        expect(shown()).not.toContain("Seeking");
        await picture(pending, 2);
        expect(labelNow()).toBe("NOW");
        expect(chips()[0]).toEqual({
          label: "Audio, couldn't switch, still English 5.1",
          focused: true,
        });
        expect(shown()).toContain("Couldn't switch");
        expect(chosen.keep).not.toHaveBeenCalled();
        // A later look at the banner has no failure on it.
        await wait(ACTIONS_MS + 1);
        press("select");
        expect(shown()).not.toContain("Couldn't switch");
      });

      it("a new choice that finds nothing to play, or whose player times out, is undone the same way", async () => {
        const none = await open();
        choose(0, 1);
        await act(async () =>
          none.pending[1].answer({ kind: "none", reason: "NoStream" } as never),
        );
        expect(none.chosen.revert).toHaveBeenCalledTimes(1);
        expect(none.pending).toHaveLength(3);
        act(() => mounted?.unmount());
        mounted = null;
        const timeout = await open();
        choose(0, 1);
        await act(async () => timeout.pending[1].answer(NEXT_TARGET as never));
        act(() => controller().deps.onError("timeout"));
        expect(timeout.chosen.revert).toHaveBeenCalledTimes(1);
        expect(timeout.pending).toHaveLength(3);
      });

      it("a new choice whose player fails is tried once more as a transcode, as any tune, and only then undone", async () => {
        const { pending, chosen } = await open();
        choose(0, 1);
        await act(async () => pending[1].answer(STREAM_TARGET as never));
        act(() => controller().deps.onError("player"));
        expect(pending).toHaveLength(3);
        expect(pending[2].options?.forceTranscode).toBe(true);
        expect(chosen.revert).not.toHaveBeenCalled();
        await act(async () => pending[2].answer(TRANSCODE_TARGET as never));
        act(() => controller().deps.onError("player"));
        expect(chosen.revert).toHaveBeenCalledTimes(1);
        expect(pending).toHaveLength(4);
      });

      it("when the previous choice does not play either the play is lost, nothing is left waiting, and nothing more is tuned", async () => {
        const { pending, chosen } = await open();
        choose(0, 1);
        await act(async () => pending[1].reject());
        await act(async () => pending[2].reject());
        expect(shown()).toContain("TECHNICAL DIFFICULTIES");
        expect(pending).toHaveLength(3);
        expect(chosen.revert).toHaveBeenCalledTimes(1);
        expect(chosen.keep).not.toHaveBeenCalled();
        await wait(60_000);
        expect(pending.length).toBeLessThanOrEqual(4);
      });

      it("a failure after the switch took is the tune's own: the choice is not undone", async () => {
        const { pending, chosen } = await open();
        choose(0, 1);
        await picture(pending, 1);
        act(() => controller().deps.onError("player"));
        expect(chosen.revert).not.toHaveBeenCalled();
      });

      it("a tune that overtakes a switch ends it: nothing is kept, and the overtaking tune is not mistaken for it", async () => {
        const { pending, chosen } = await open();
        choose(0, 1);
        press("up");
        await wait(SETTLE_MS + 1);
        await act(async () => pending[pending.length - 1].answer(TARGET));
        act(() => controller().deps.onPlaying());
        await wait(MIN_SNOW_MS + 1);
        expect(chosen.keep).not.toHaveBeenCalled();
        // The first switch's own describe lands late and is dropped: it neither keeps nor undoes anything.
        await act(async () => pending[1].reject());
        expect(chosen.revert).not.toHaveBeenCalled();
      });
    });
  });
});
