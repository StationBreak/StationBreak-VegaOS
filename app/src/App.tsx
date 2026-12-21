import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { addBackListener } from "./stan/openingGate";
import { LogBox, BackHandler, Pressable, StyleSheet, View } from "react-native";
import { Text } from "./layout/Text";
import { FlashList } from "@shopify/flash-list";
import {
  type KidsLockState,
  type MediaServerError,
  type Session,
} from "@stationbreak/core";
import { kidsLockActive } from "@stationbreak/core";
import { createKidsLock, kidsLockKeyValueStore } from "./kids/kidsLockPlatform";
import { PRO_ENTITLED } from "./kids/proGate";
import { useEffectiveLock, useHoursPeriod } from "./kids/useHoursPeriod";
import { LOCKED_NOTE } from "./live/settingsSheet";
import { LiveRecovery } from "./live/liveRecovery";
import { StationCard } from "./live/StationCard";
import { SIGN_OUT_NOT_TOLD } from "./live/SignOutQuestion";
import { RESTORE_DEADLINE_MS } from "./session/sessionService";
import { NO_LIBRARIES_SPEC } from "./live/stationCards";
import { useKidsLockStatus } from "./kids/useKidsLockStatus";
import { useKidsIdleFallback } from "./kids/useKidsIdleFallback";
import { useFamilyMode, type FamilyMode } from "./kids/useFamilyMode";
import { loadDetailsFor } from "./guide/loadDetails";
import type { LoadDetails } from "./guide/useItemDetails";
import { createGuideLogos, type GuideLogos } from "./guide/guideLogos";
import {
  recoverPin as startPinRecovery,
  type PinRecovery,
} from "./kids/pinRecovery";
import { errorText, refusalText } from "./session/errorText";
import { copyFor } from "./setup/errorCopy";
import { useForgetCopiesOnSignOut } from "./live/useForgetCopiesOnSignOut";
import { DEBUG_BUILD, type SessionHolder, watchSessions } from "./session";
import { createAppServices, type AppServices } from "./composition";
import type { GuideColors } from "./layout/guideTheme";
import { useSafeInsets, useScreenPadding } from "./layout/ScreenFitContext";
import { ViewerPreferencesHost } from "./layout/ViewerPreferencesHost";
import { useThemedStyles } from "./layout/useThemedStyles";
import { CheerCover } from "./firstsync/CheerCover";
import { FirstSyncScreen } from "./firstsync/FirstSyncScreen";
import {
  LaunchChecking,
  LaunchUnavailable,
  SetupFlow,
  type SetupStart,
} from "./setup";
import {
  LibrariesPanel,
  LibrariesScreen,
  LibraryChoices,
  SignedInScreen,
  UNREADABLE,
  type ChangeResult,
} from "./libraries";
import {
  updatedLine,
  updateFailedLine,
  type UpdateWhy,
} from "./libraries/updateLine";
import { PlaybackReporter } from "./live/report/playbackReporter";
import type { ReportServer } from "./live/report/reportCalls";
import { debugPresetOf } from "./signin/debugPreset";
import { ChoicesStore, choicesKey } from "./channels/choicesStore";
import {
  type LastChannelStore,
  lastChannelKeeper,
  type LastChannelKeeper,
} from "./live/lastChannel";
import { DeviceTrackChoiceStore } from "./tracks/deviceTrackChoiceStore";
import { ChannelsRoute, type ChoicesKeeper } from "./channels/ChannelsRoute";
import { collectionsStartOf } from "./libraries/collectionsSetup";
import { readForPlan } from "./channels/choicesWriter";
import {
  deviceLineups,
  deviceDays,
  deviceSnapshots,
  forgetViewerState,
} from "./lineup/deviceLineups";
import { planChoices } from "./channels/planRead";
import { hasDeviceStore } from "./storage/deviceStore";
import { plannerId } from "./data/snapshotBuilder";
import { trace } from "./debugTrace";
import { useFullyDrawn } from "./fullyDrawn";
import { OpeningHost, type LaunchState } from "./stan/OpeningHost";
import {
  displayText,
  ServerLineupSource,
  SyntheticLineupSource,
  type LineupResult,
  type LineupSource,
  type LoadArgs,
  type LoadProgress,
} from "./data";
import { leavingSignsOut, type LineupKind } from "./leave";
import { conditions, postFocus, postReport } from "./report";
import {
  LiveScreen,
  ServerPlaybackSource,
  SyntheticPlaybackSource,
  vegaCapabilities,
  type PlaybackSource,
  type ServerMedia,
} from "./live";

// Debug builds only (docs/debug-signin.md). The literal `__DEV__` (not DEBUG_BUILD, which lives in another module) so a
// Release bundle folds this to null before dependencies are collected: the preset file is not bundled at all there.
// Debug builds: the warning banners stay off the screen (they still reach the console), so they don't take D-pad focus
// from the app on a Fire TV stick.
if (__DEV__) LogBox.ignoreAllLogs();

const DEBUG_PRESET_RAW: unknown = __DEV__
  ? require("./signin/debugPreset.local").DEBUG_PRESET_RAW
  : null;

// A plain, TV-safe shell: sign in (or take the demo data), load the lineup, list the channels. Not the guide design.
// The session is held in memory and kept between launches only sealed, through the session store (issue #60,
// docs/design/secret-store.md); a launch restores it while "Signing in..." shows, and sign-out clears it.

const LIBRARY_SIZE = 5000;
// Sizes the debug report also times; 15000 is the core size test's library.
const REPORT_SIZES = [1000, 15000];
const WARM_RUNS = 2;
// The extra warm and size runs of the synthetic engine for the debug report (the Vega Virtual Device timing spike). Off:
// on a Fire TV stick one 5000-item run takes about 22 s and blocks the JS thread, so these kept the guide from painting
// for minutes after the first run finished. Turn on only for a timing run on the virtual device.
const BENCHMARK_RUNS = false;

// `performance.now` where Hermes has it, else the wall clock.
const clock: () => number =
  typeof performance !== "undefined" && typeof performance.now === "function"
    ? () => performance.now()
    : () => Date.now();
const clockName = clock === Date.now ? "Date.now" : "performance.now";

// The device's standard offset (not daylight saving): the larger of January's and July's offsets, west-positive.
function standardOffsetMinutes(now: Date): number {
  const year = now.getFullYear();
  const jan = new Date(year, 0, 1).getTimezoneOffset();
  const jul = new Date(year, 6, 1).getTimezoneOffset();
  return -Math.max(jan, jul);
}

function loadArgsNow(
  onProgress?: (progress: LoadProgress) => void,
  isCurrent?: () => boolean,
  background?: boolean,
): LoadArgs {
  const now = new Date();
  return {
    nowMs: BigInt(now.getTime()),
    offsetMinutes: standardOffsetMinutes(now),
    clock,
    onProgress,
    isCurrent,
    background,
  };
}

async function loadFrom(
  source: LineupSource,
  onProgress?: (progress: LoadProgress) => void,
  isCurrent?: () => boolean,
  background?: boolean,
) {
  return source.load(loadArgsNow(onProgress, isCurrent, background));
}

/**
 * How long a launch from the stored lineup waits before it fetches the library again (Fire refreshes in the background, after the
 * screen is up): the first picture is not made to share the thread with the fetch's parsing.
 */
export const REFRESH_DELAY_MS = 3000;

/**
 * How long a lineup load may run, from its start, before it is given up as hung (#185): longer than the load's own budget (`MAX_LOAD_MS`,
 * five minutes of server calls) and a slow planning of a big library, so it fires only when a promise or a timer in the load's own chain
 * never settles, never on a slow load. It ends the load as failed, with Retry. It does NOT help when the JS timers themselves stall (the
 * suspected cause of the one debug-build hang): a timer cannot end that. The release-build check is the issue's device batch.
 */
export const LOAD_WATCHDOG_MS = 600_000;
const LOAD_HUNG_TEXT = "Loading is taking too long. Choose Retry to try again.";

/**
 * How long a failed or hung rebuild waits for the previous library choice to be stored again before it goes back to the lineup that was
 * playing anyway (a store that does not answer must not keep the viewer on "Loading"): the same wait as Switch user's.
 */
const RESTORE_SAVE_WAIT_MS = 2000;

/**
 * What `start` gives, or `fallback` when it throws (also synchronously), rejects or has not settled in `ms` (its timer never outlives the
 * answer). The call is made inside, so a throw in `start` itself is caught too.
 */
function within<T>(
  start: () => Promise<T>,
  ms: number,
  fallback: T,
): Promise<T> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    Promise.resolve()
      .then(start)
      .then(
        (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        () => {
          clearTimeout(timer);
          resolve(fallback);
        },
      );
  });
}

/** How long Switch user waits for the stored library choice to be cleared before it signs out regardless. */
const CLEAR_WAIT_MS = 2000;

// DRAFT copy for Phil: the line when the stored choice cannot be read as the Libraries row is opened (live TV stays).
const LIBRARIES_UNREADABLE = "Couldn’t read your saved libraries. Try again.";
// DRAFT copy for Phil: the line when Update library finds no stored choice to build from.
const LIBRARIES_NONE_CHOSEN = "No libraries chosen. Choose them in Libraries.";

// The live screen with what it plays, made once per lineup.
const LiveRoute = (props: {
  run: LineupResult;
  media: ServerMedia & ReportServer;
  holder: SessionHolder;
  lastChannels: LastChannelStore;
  /** The server said the session has expired while a stream was playing: signs out, as an expiry during a load does. */
  onSessionExpired: () => void;
  onExit: () => void;
  /** The first sync's cheer, held over live TV until it stops standing by (`CheerCover`); `onPicture` is that. */
  cover?: React.ReactNode;
  onPicture?: () => void;
  onChannels: () => void;
  /** The Channels screen, over the guide while it is open (`LiveScreen`'s `channelsSlot`). */
  channelsSlot?: React.ReactNode;
  /** The Settings sheet's Libraries row (a server lineup): the library picker, which replaces the live screen. Absent for the demo data. */
  onLibraries?: () => void;
  /** The Settings sheet's Update library row (a server lineup): rebuilds the lineup for the stored choice. Absent for the demo data. */
  onUpdate?: () => void;
  startChannel: number | null;
  /** The guide's Sign out: back to sign-in, signing out of the server (demo data just leaves). `false`: the server could not be told. */
  onSignOut: () => Promise<boolean>;
  /** Select or Back on the question's not-told step. */
  onSignedOut: () => void;
  onDebugResults?: () => void;
  /** Family Mode's lock for the live screen: always a state (`kidsLockStateOf`), `null` is no lock and is never passed. */
  kidsLock: KidsLockState;
  /** Family Mode's rows and PIN pad for the Settings sheet: the view is always present once there is a lock (never `undefined`). */
  familyMode: FamilyMode;
  /** The guide's details panel asks the server about the programme the focus rests on; absent for the demo data. */
  loadDetails?: LoadDetails;
  /** The logos the details panel draws as the programme's title; absent for the demo data. */
  logos?: GuideLogos;
}) => {
  const { run, media, holder, onSessionExpired } = props;
  const playback = useMemo(
    () => playbackFor(run, media, holder, onSessionExpired),
    // Only the kind of source decides it: a refreshed lineup of the same server keeps the source (and the stream) that is playing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [run.source, media, holder, onSessionExpired],
  );
  // A sign-out ends what the source remembers of failed copies (the holder's notice).
  useForgetCopiesOnSignOut(holder, playback);
  // Playback reporting (ADR-0018) for the signed-in server's lineup only; made once per live screen and closed by it.
  const reporter = useMemo(() => {
    const session = holder.current();
    if (run.source !== "server" || session === null) return null;
    return new PlaybackReporter(media, session, undefined, undefined, () => {
      // The reporter's lines are fixed labels and positions only; nothing is logged in a release build.
    });
  }, [run.source, media, holder]);
  const lastChannel = useMemo(
    () => lastChannelFor(props.lastChannels, run, holder),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [run.source, holder],
  );
  // The signed-in server's name, as the held session has it (the libraries screen shows it too); none for the demo data.
  const serverName = useMemo(
    () =>
      run.source === "server" ? (holder.current()?.server.name ?? null) : null,
    [run.source, holder],
  );
  return (
    <>
      <LiveRecovery>
        <LiveScreen
          onPicture={props.onPicture}
          run={run}
          // The lock as the stored one reads (`kidsLockStateOf`): while it has not been read, or cannot be, the narrowest lock. Never `null`.
          kidsLock={props.kidsLock}
          family={props.familyMode.family}
          onFamily={props.familyMode.onFamily}
          pinPad={props.familyMode.pinPad}
          loadDetails={props.loadDetails}
          logos={props.logos}
          playback={playback}
          reporter={reporter}
          testStream={run.source === "synthetic" && DEBUG_BUILD}
          onExit={props.onExit}
          onSignOut={props.onSignOut}
          onSignedOut={props.onSignedOut}
          serverName={serverName}
          onChannels={props.onChannels}
          channelsSlot={props.channelsSlot}
          onLibraries={props.onLibraries}
          onUpdate={props.onUpdate}
          startChannel={props.startChannel}
          lastChannel={lastChannel}
          onDebugResults={props.onDebugResults}
        />
      </LiveRecovery>
      {props.cover}
    </>
  );
};

// What plays for a lineup. The signed-in server's lineup plays from the server, through the Jellyfin client, in every build (token calls are
// allowed on the strength of the stick measurements of #46: session/client.ts).
// The demo library plays the local test stream in a debug build (the same clip for every item, said on screen), else nothing.
function playbackFor(
  run: LineupResult,
  media: ServerMedia,
  holder: SessionHolder,
  onSessionExpired: () => void,
): PlaybackSource {
  return run.source === "server"
    ? new ServerPlaybackSource(media, () => holder.current(), {
        onSessionExpired,
        capabilities: vegaCapabilities,
        tracks: TRACK_CHOICES,
      })
    : new SyntheticPlaybackSource(DEBUG_BUILD);
}

const ms = (value: number) => `${value.toFixed(1)} ms`;

/** The first screen: a stored session is being restored (issue #60). One object, so the App can tell it is still up. */
const RESTORING = {
  kind: "loading",
  progress: null,
  // The Fire app's launch line (`launch_checking`).
  label: "Checking your server…",
} as const;

type Screen =
  | { readonly kind: "signin"; readonly start?: SetupStart }
  // The library picker (the Fire app's Libraries screen): shown when a held session has no stored selection.
  | { readonly kind: "libraries"; readonly session: Session }
  // "Signed in as" (the Fire app's SignedInRoute): Back from the first-run or sign-in picker. Continue and Back return to the picker; only
  // Switch user signs out. Not reached from the Settings row's Libraries panel (`view: "libraries"`), whose Back is live TV, as in Fire.
  | { readonly kind: "signedIn"; readonly session: Session }
  // A stored selection whose libraries are all gone from the server: nothing was loaded, the choice is kept.
  // `noneListed`: the server lists no library at all (not "the ones you chose are gone").
  | {
      readonly kind: "selectionGone";
      readonly session: Session;
      readonly noneListed: boolean;
    }
  // The store failed when the stored choice was read: Retry reads it again (never wide defaults over a choice it could not read).
  | { readonly kind: "selectionUnreadable"; readonly session: Session }
  // The stored server could not be asked at launch (the Fire app's `LaunchPhase.Unavailable`): the session is kept, Retry
  // asks again, Change server goes to sign-in with the address filled in.
  | { readonly kind: "unavailable"; readonly error: MediaServerError }
  | {
      readonly kind: "loading";
      readonly progress: LoadProgress | null;
      /** Text in place of the load's own, while a stored session is being restored at launch. */
      readonly label?: string;
      /** The first load of a signed-in server's library (not a rebuild behind live TV): the first-sync screen, as on Fire. */
      readonly firstSync?: boolean;
    }
  // The first sync's cheer ("Your library is ready"), then `then`: the screen the finished load would have shown.
  | { readonly kind: "cheer"; readonly then: Screen }
  // `results` is the timings screen, reachable in debug builds only; otherwise a loaded lineup shows the live screen.
  | {
      readonly kind: "channels";
      readonly run: LineupResult;
      // `manage` is the Channels screen (#89), opened from the guide's menu row. `libraries` is Settings, Libraries (a panel over live
      // TV, in the same slot): `stored` is the choice it opened over (null: none to show).
      readonly view: "live" | "results" | "manage" | "libraries";
      readonly stored?: ReadonlySet<string> | null;
      /** The channel the live screen tunes first: Watch on the Channels screen. */
      readonly startChannel?: number | null;
      /**
       * Names the live screen while a refreshed lineup replaces `run` under it (`refreshBehind`): the screen keeps playing, where a new
       * `nowMs` would make it a new screen.
       */
      readonly liveKey?: string;
    }
  // `source` is what failed, so Back knows whether a session is still held.
  | {
      readonly kind: "failed";
      readonly message: string;
      /** The details line under the message (a first sync's failure: Fire's error table has one for every error). */
      readonly details?: string;
      readonly source: LineupKind;
      /** Loads the same lineup again; only for a server load whose session is still held (never after a refused or foreign token). */
      readonly retry?: () => void;
      /** The failed load was a first sync: Fire's "Your library isn't ready yet" shows in place of the plain failed screen. */
      readonly firstSync?: boolean;
    };

// The debug report: one run of the server path, or the synthetic path's cold, warm and size runs. Counts and timings
// only, whichever source: `postReport` sends no titles, names, ids or URLs.
async function reportRuns(first: LineupResult): Promise<void> {
  if (!__DEV__) return;
  const runs = [
    { label: first.source === "server" ? "server" : "cold", run: first },
  ];
  if (BENCHMARK_RUNS && first.source === "synthetic") {
    for (let i = 0; i < WARM_RUNS; i++) {
      const warm = await loadFrom(new SyntheticLineupSource(LIBRARY_SIZE));
      if (warm.kind === "ok")
        runs.push({ label: `warm${i + 1}`, run: warm.value });
    }
    for (const size of REPORT_SIZES) {
      const sized = await loadFrom(new SyntheticLineupSource(size));
      if (sized.kind === "ok")
        runs.push({ label: `size${size}`, run: sized.value });
    }
  }
  await postReport(conditions(clockName), runs);
}

/** Where the viewer's channel choices are kept on this device. */
const CHOICES_STORE = new ChoicesStore();

/** Where the viewer's audio, subtitle and version choices are kept on this device (#88); read when a stream is described. */
const TRACK_CHOICES = new DeviceTrackChoiceStore();

// DRAFT copy for Phil (no Fire equivalent): the card where Family Mode is on and there is nothing yet to go back to (no live TV, no chosen libraries).
// Nothing on it can turn Family Mode off, so it says how to start over: a lock whose record cannot be read has no other way out (the design's
// cabinet-lock recovery).
const LOCKED_AT_LAUNCH =
  "Family Mode is on, so libraries can't be chosen yet. To start over, clear this app's data in the TV's settings.";

// How long a live sign-out waits for the server before it shows the not-told step: a hung revoke must not trap the viewer (Fire has no limit).
const SIGN_OUT_WAIT_MS = RESTORE_DEADLINE_MS;

export const App = () => {
  // The one composition root (composition.ts): the holder, the client and the service, made once.
  const services = useMemo(() => createAppServices(), []);
  return (
    <ViewerPreferencesHost settings={services}>
      <OpeningHost>
        {(onLaunch) => <AppScreens services={services} onLaunch={onLaunch} />}
      </OpeningHost>
    </ViewerPreferencesHost>
  );
};

const AppScreens = ({
  services,
  onLaunch,
}: {
  readonly services: AppServices;
  /** Tells Stan's opening, drawn over everything at the start, whether launch has somewhere to go. */
  readonly onLaunch: (state: LaunchState) => void;
}) => {
  const { holder, media, service, selection } = services;
  const loadDetails = useMemo(
    () => loadDetailsFor(media, holder),
    [media, holder],
  );
  const logos = useMemo(() => createGuideLogos(media, holder), [media, holder]);
  const pad = useScreenPadding();
  const insets = useSafeInsets();
  const styles = useThemedStyles(stylesFor);
  // A launch first tries the stored session; sign-in shows only once that has settled without one.
  const [screen, setScreen] = useState<Screen>(RESTORING);
  // The cheer is held over live TV after the first sync (`CheerCover`), until it lifts.
  const [cheerCover, setCheerCover] = useState(false);
  const screenNow = useRef<Screen>(screen);
  screenNow.current = screen;
  useEffect(() => {
    onLaunch(
      screen === RESTORING
        ? "waiting"
        : screen.kind === "unavailable"
          ? "needsScreen"
          : "ready",
    );
  }, [screen, onLaunch]);
  // The fully drawn marker (#164): once a screen the viewer can use is up (not while restoring or loading), and again
  // on each return from the background.
  useFullyDrawn(screen.kind !== "loading");
  // The lineup the last change in Settings, Libraries built, while the panel is up: the live screen under it keeps playing the old one
  // until the panel closes (`leaveLibraries`), as Channels does.
  const rebuilt = useRef<LineupResult | null>(null);
  // Live TV on a lineup a change built: the same live screen, which swaps the lineup in and keeps playing (Fire's guide reloads in place).
  const rebuiltScreen = (
    now: Extract<Screen, { kind: "channels" }>,
    run: LineupResult,
  ): Screen => ({
    ...now,
    run,
    view: "live",
    liveKey: now.liveKey ?? String(now.run.nowMs),
  });
  // The panel is closed (Back, or Family Mode turning on): back to live TV, on the rebuilt lineup when a change built one.
  const leaveLibraries = (now: Extract<Screen, { kind: "channels" }>) => {
    const run = rebuilt.current;
    rebuilt.current = null;
    setScreen(
      run === null ? { ...now, view: "live" } : rebuiltScreen(now, run),
    );
  };
  // Debug builds: which screen is shown, so a device test can see the guide replace "Loading...".
  useEffect(() => {
    trace("screen", screen.kind);
  }, [screen.kind]);
  // Family Mode's lock: the one lock of this device, read once. The state it gives is never `null`: unread (or unreadable, or no store at all) is
  // the narrowest lock, so nothing the lock guards opens until the stored lock says so.
  const kidsLockStore = useMemo(() => createKidsLock(), []);
  const kidsLockStatus = useKidsLockStatus(kidsLockStore);
  // Two hours with no key and the mode off with a PIN set: it comes back on (Fire's free idle fallback).
  useKidsIdleFallback(kidsLockStore);
  // Hours of operation (Pro): the period now and the lock, the more restrictive, the PIN overriding the period. With Pro off, the lock itself.
  const hours = useHoursPeriod(PRO_ENTITLED, kidsLockKeyValueStore);
  const kidsLockState = useEffectiveLock(hours.period, kidsLockStatus);
  const lockOn = kidsLockActive(kidsLockState);
  // What the callbacks read: the committed lock, set after the render (not while rendering).
  const lockOnRef = useRef(lockOn);
  useLayoutEffect(() => {
    lockOnRef.current = lockOn;
  }, [lockOn]);
  // A screen that Family Mode switches off, up when the lock turns on, goes back to the live TV it came from.
  useEffect(() => {
    if (!lockOn) return;
    const now = screenNow.current;
    if (
      now.kind === "channels" &&
      (now.view === "manage" || now.view === "results")
    ) {
      setScreen({ kind: "channels", run: now.run, view: "live" });
    } else if (now.kind === "channels" && now.view === "libraries") {
      leaveLibraries(now);
    }
    // Reads the committed screen and refs only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lockOn]);
  // The gone-libraries card: Back opens the picker, as OK does (there is no guide to go back to, and Back would exit the app).
  const goneSession =
    screen.kind === "selectionGone" && !screen.noneListed
      ? screen.session
      : null;
  useEffect(() => {
    if (goneSession === null) return;
    const sub = addBackListener(() => {
      setScreen({ kind: "libraries", session: goneSession });
      return true;
    });
    return () => sub.remove();
  }, [goneSession]);
  // The debug timings screen (Menu key, debug builds): Back closes it, back to the live TV it came from.
  const resultsRun =
    screen.kind === "channels" && screen.view === "results" ? screen.run : null;
  useEffect(() => {
    if (resultsRun === null) return;
    const sub = addBackListener(() => {
      setScreen({ kind: "channels", run: resultsRun, view: "live" });
      return true;
    });
    return () => sub.remove();
  }, [resultsRun]);
  // A load that was started and then walked away from (sign-out, Back) must not land on a later screen.
  const loadId = useRef(0);
  // The running load's watchdog (`LOAD_WATCHDOG_MS`): one at a time, stopped when the load ends, is superseded, or the viewer leaves (unmount,
  // sign-out, leaving), so no ten-minute timer outlives what it watches. Belt and braces for `leave`: Back is only offered once the load has ended
  // (its timer is already cleared), and the demo's leave does not sign out, so it is safe because the demo load has ended; a sign-out reaches
  // `onCleared`.
  const watchdog = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stopWatchdog = useCallback(() => {
    if (watchdog.current !== null) clearTimeout(watchdog.current);
    watchdog.current = null;
  }, []);
  // Switch user is under way (a second press does nothing).
  const switchingUser = useRef(false);
  // A live sign-out is waiting for the server (`signOutLive`): the holder's clearing does not leave the live screen yet.
  const signOutHeld = useRef(false);
  const mounted = useRef(true);
  const restoreId = useRef(0);
  // The last signed-in server's address, for the sign-in field, and the one line why a stored session was refused.
  const [rememberedAddress, setRememberedAddress] = useState<string | null>(
    null,
  );
  const [signInNotice, setNotice] = useState<string | null>(null);
  // Which event owns the sign-in notice: moved by every change of it (`showNotice`) and by every server sign-out (`leave`), so a late answer of
  // an older sign-out never lands on a notice, a screen or a server that came after it.
  const noticeId = useRef(0);
  // A line over live TV: a library change that could not be built (the lineup that was playing is back). Cleared after a few seconds.
  const [liveNotice, setLiveNotice] = useState<string | null>(null);
  // Forgot PIN?: a Quick Connect code an administrator of this TV's own server approves clears the PIN (kids/pinRecovery.ts).
  const recoverPin = useCallback(
    (onStep: (step: PinRecovery) => void) =>
      startPinRecovery(
        {
          current: () => holder.current(),
          server: service.server,
          resetPin: () => kidsLockStore.resetPin(),
        },
        onStep,
      ),
    [holder, service, kidsLockStore],
  );
  // Family Mode's Settings rows and PIN pad over the same lock.
  const familyMode = useFamilyMode(
    kidsLockStore,
    kidsLockStatus,
    setLiveNotice,
    recoverPin,
  );
  useEffect(() => {
    if (liveNotice === null) return;
    const id = setTimeout(() => setLiveNotice(null), 8000);
    return () => clearTimeout(id);
  }, [liveNotice]);
  // The line belongs to live TV: gone with whatever leaves it (Channels, sign-out, an expiry), so it never shows over a later session.
  const onLive = screen.kind === "channels" && screen.view === "live";
  useEffect(() => {
    if (!onLive) setLiveNotice(null);
  }, [onLive]);
  // One change of libraries being opened at a time (a second Select while the stored choice is read).
  const opening = useRef(false);
  const showNotice = useCallback((text: string | null) => {
    noticeId.current++;
    setNotice(text);
  }, []);

  useEffect(() => {
    mounted.current = true;
    // Undoes a `close` from a cleanup that was followed by a mount with this same service (Fast Refresh, StrictMode).
    service.reopen();
    // Restore the stored session. A held one reaches `watchSessions` below, which starts the load; anything else shows
    // sign-in (with the server's address filled in, and why if the session was refused) or the unavailable screen, but only
    // if this mount and this restore are still the current ones and nothing has moved the screen on.
    runRestore();
    return () => {
      mounted.current = false;
      stopWatchdog();
      // Signs out, and a sign-in that answers after this is revoked, not held. A load still running sees `current()`
      // turn false (it checks `mounted`) and sends nothing more.
      service.close();
    };
    // `runRestore` only reads refs and the stable service.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [service]);

  // Launch routing (the Fire app's `LaunchRouter`): the screen is "Checking your server…" until the restore settles.
  function runRestore(): void {
    const mine = ++restoreId.current;
    service
      .restore()
      .then(async (result) => {
        if (result.kind === "held") return;
        // The remembered address is read before the screen changes, so sign-in opens with it already in the field.
        if (result.kind !== "unavailable") {
          const stored = await service.storedAddress();
          if (!mounted.current || restoreId.current !== mine) return;
          setRememberedAddress(stored);
        }
        if (!mounted.current || restoreId.current !== mine) return;
        // Nothing moved the screen on while the server was being asked (a sign-in, the demo data).
        if (screenNow.current !== RESTORING) return;
        if (result.kind === "unavailable") {
          setScreen({ kind: "unavailable", error: result.error });
          return;
        }
        if (result.kind === "refused") showNotice(refusalText(result.error));
        setScreen({ kind: "signin" });
      })
      .catch(() => {
        // `restore` never rejects; if something does, the launch is never left on "Checking your server…".
        if (
          mounted.current &&
          restoreId.current === mine &&
          screenNow.current === RESTORING
        ) {
          setScreen({ kind: "signin" });
        }
      });
  }

  // The server source for a held session and the libraries chosen for it (null: none chosen yet). The viewer's stored channel
  // choices go into the plan (channels/choicesStore.ts; owner decision 2026-11-16).
  const serverSourceFor = (
    session: Session,
    chosen: ReadonlySet<string>,
    collections?: boolean,
  ): LineupSource =>
    new ServerLineupSource(
      service.server,
      session,
      { kind: "chosen", ids: chosen },
      (server, user) =>
        readForPlan(() =>
          planChoices(server, user, CHOICES_STORE, () => !hasDeviceStore()),
        ),
      undefined,
      deviceLineups() ?? undefined,
      deviceSnapshots() ?? undefined,
      deviceDays() ?? undefined,
      collections,
    );
  // `chosen`: the stored choice; null for none (the picker); UNREADABLE when the store failed reading it.
  const beginWith = (
    session: Session,
    chosen: ReadonlySet<string> | null | typeof UNREADABLE,
  ) => {
    // Signed out, or another session, while the choice was being read: nothing to start.
    if (!mounted.current || holder.current() !== session) return;
    trace(
      "selection",
      chosen === UNREADABLE
        ? "unreadable"
        : chosen === null
          ? "none"
          : "chosen",
    );
    if (chosen === UNREADABLE) {
      // A device with no store at all keeps nothing (every call fails): the picker each launch. One with a store that failed
      // this time asks again, rather than offering wide defaults that would overwrite a narrower choice.
      if (hasDeviceStore()) setScreen({ kind: "selectionUnreadable", session });
      else setScreen({ kind: "libraries", session });
      return;
    }
    if (chosen === null) setScreen({ kind: "libraries", session });
    else launch(serverSourceFor(session, chosen), session);
  };
  const readSelection = (session: Session) =>
    selection.load(session.server.id.value, session.userId.value).then(
      (chosen) => beginWith(session, chosen),
      // A read that rejects is a read that failed: never the picker with wide defaults over a choice it could not read.
      () => beginWith(session, UNREADABLE),
    );

  // The Settings sheet's Libraries and Update library rows: read the stored choice, once at a time, and go on with it only if the live screen of
  // `run` is still the screen (signed out, or somewhere else, or another lineup, while it was read: nothing to do).
  const withStoredChoice = (
    run: LineupResult,
    then: (
      session: Session,
      chosen: ReadonlySet<string> | null | typeof UNREADABLE,
      now: Extract<Screen, { kind: "channels" }>,
    ) => void,
  ) => {
    const session = holder.current();
    // Family Mode switches Libraries and Update library off (Fire `KIDS_LOCKED_ROWS`).
    if (lockOnRef.current) return;
    if (session === null || opening.current) return;
    opening.current = true;
    selection
      .load(session.server.id.value, session.userId.value)
      .then(
        (chosen) => chosen,
        () => UNREADABLE as typeof UNREADABLE,
      )
      .then((chosen) => {
        const now = screenNow.current;
        if (
          !mounted.current ||
          holder.current() !== session ||
          now.kind !== "channels" ||
          now.view !== "live" ||
          now.run !== run ||
          // The lock may have turned on while the choice was read.
          lockOnRef.current
        ) {
          return;
        }
        then(session, chosen, now);
      })
      .catch(() => undefined)
      .finally(() => {
        opening.current = false;
      });
  };

  // The signed-in session's Settings, Libraries state: what is pressed and still out belongs to it, across visits (Fire's ViewModel). One per
  // session. Its calls read only refs and stable functions, so the render that made it is never stale.
  const libraryChoices = useRef<{
    readonly session: Session;
    readonly choices: LibraryChoices;
  } | null>(null);
  const choicesFor = (session: Session): LibraryChoices => {
    if (libraryChoices.current?.session !== session) {
      libraryChoices.current = {
        session,
        choices: new LibraryChoices({
          list: () => service.server.libraries(session),
          change: (ticked, previous) => changeChoice(session, ticked, previous),
          onSessionLost: (error) => {
            // A refused session: signed out (cleared), and sign-in says why, as for the first-run picker.
            showNotice(refusalText(error));
            service.signOut();
            setScreen({ kind: "signin" });
          },
        }),
      };
    }
    return libraryChoices.current.choices;
  };

  // One change in Settings, Libraries: the choice is stored and the lineup is built from it behind live TV, which keeps playing. A build
  // that cannot be made (it fails, hangs, or finds none of the chosen libraries) stores the previous choice again. A refused session signs
  // out, as for any load. Signed out meanwhile: nothing more is stored or shown.
  const changeChoice = async (
    session: Session,
    ticked: ReadonlySet<string>,
    previous: ReadonlySet<string> | null,
  ): Promise<ChangeResult> => {
    const held = () => mounted.current && holder.current() === session;
    const keep = (ids: ReadonlySet<string>) =>
      within(
        () =>
          selection.save(session.server.id.value, session.userId.value, ids),
        RESTORE_SAVE_WAIT_MS,
        false,
      );
    const revert = async () => {
      if (previous !== null && held()) await keep(previous);
    };
    if (!held()) return "Failed";
    // A device with no store keeps nothing: the choice then applies to this run only.
    if (!(await keep(ticked)) && hasDeviceStore()) return "Failed";
    let hung = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const source = serverSourceFor(session, ticked);
    try {
      const result = await Promise.race([
        loadFrom(source, undefined, () => held() && !hung, true),
        new Promise<null>((resolve) => {
          timer = setTimeout(() => {
            hung = true;
            resolve(null);
          }, LOAD_WATCHDOG_MS);
        }),
      ]).finally(() => clearTimeout(timer));
      if (!held()) return "Failed";
      if (result === null) {
        await revert();
        return "Failed";
      }
      if (result.kind === "failure") {
        if (
          result.error.kind === "SessionExpired" ||
          result.error.kind === "ServerMismatch"
        ) {
          service.signOut();
        } else await revert();
        return "Failed";
      }
      if (
        result.value.counts.selectionEmpty ||
        result.value.counts.listedLibraries === 0
      ) {
        await revert();
        return "NotListed";
      }
      adopt(result.value);
      // The library kept for the next start is written once the lineup is in use.
      setTimeout(() => {
        if (held()) source.afterShown?.(held).catch(() => undefined);
      }, 2000);
      return "Saved";
    } catch {
      // No detail: a thrown value could hold something that must not be shown.
      await revert();
      return "Failed";
    }
  };

  // A lineup built by a change: kept for when the panel closes; once it has closed, it replaces the lineup in use at once.
  const adopt = (run: LineupResult) => {
    const now = screenNow.current;
    if (now.kind !== "channels") return;
    if (now.view === "libraries") rebuilt.current = run;
    else if (now.view === "live") setScreen(rebuiltScreen(now, run));
  };

  // Libraries: the Settings sheet's row opens the panel over live TV (the live screen keeps its key, so nothing is re-tuned). A choice that
  // cannot be read is never answered with wide defaults (as at launch, `beginWith`): live TV stays, with a line saying so. No device store
  // keeps nothing, so the panel then has no choice to show and is read-only.
  const changeLibraries = (run: LineupResult) =>
    withStoredChoice(run, (_session, chosen, now) => {
      if (chosen === UNREADABLE && hasDeviceStore()) {
        setLiveNotice(LIBRARIES_UNREADABLE);
        return;
      }
      rebuilt.current = null;
      setScreen({
        ...now,
        view: "libraries",
        stored: typeof chosen === "string" ? null : chosen,
      });
    });

  // Update library (Fire's Sync now): the lineup is built again from the server for the stored choice, which is not touched. A failure leaves the lineup that was playing. With no choice to build from, a line says so.
  const updateLibrary = (run: LineupResult) =>
    withStoredChoice(run, (session, chosen) => {
      if (chosen === UNREADABLE && hasDeviceStore()) {
        setLiveNotice(LIBRARIES_UNREADABLE);
        return;
      }
      // Nothing stored (a device with no store keeps nothing): there is no choice to build from, and trying again does not help.
      if (chosen === null || chosen === UNREADABLE) {
        setLiveNotice(LIBRARIES_NONE_CHOSEN);
        return;
      }
      load(serverSourceFor(session, chosen), session, { run });
    });

  // `restore`: an Update library (nothing was changed): one that cannot be built must not cost the viewer live TV. The lineup that was playing
  // is back, with a line saying so, and a finished one says when. A refused session still signs out, as for any load.
  const load = (
    source: LineupSource,
    session?: Session,
    restore?: { readonly run: LineupResult },
  ) => {
    const mine = ++loadId.current;
    // This load is still wanted (mounted, not replaced); `current` also says it has not been given up by the watchdog, which takes effect at
    // once (before any await), so whatever the load settles afterwards is ignored and only the watchdog's own restore goes on.
    let gaveUp = false;
    const alive = () => mounted.current && loadId.current === mine;
    const current = () => alive() && !gaveUp;
    const restoreLive = async (why: UpdateWhy): Promise<boolean> => {
      if (restore === undefined) return false;
      if (!alive()) return true;
      setScreen({ kind: "channels", run: restore.run, view: "live" });
      // Family Mode switches Libraries off (an unread lock counts as on): a line about changing or updating them would point at what is not there.
      if (!lockOnRef.current) setLiveNotice(updateFailedLine(why));
      return true;
    };
    // Loads the same source again, for a failed screen: a server load with a session still held.
    const retryOf = (): (() => void) | undefined =>
      source.kind === "server" && session !== undefined
        ? () => load(source, session)
        : undefined;
    // A server library read for the first time (no lineup playing behind it) is Fire's first-sync screen; any other load keeps the plain line.
    const firstSync = source.kind === "server" && restore === undefined;
    setScreen({ kind: "loading", progress: null, firstSync });
    trace("load:start", source.kind);
    // A load that has not ended by `LOAD_WATCHDOG_MS` is given up. A rebuild that has a lineup playing (`restore`) goes back to it with its
    // line, as a failed one does (`restoreLive`, asked while this load is still the current one); any other load stops being the current one
    // (whatever it settles later is ignored) and the screen says so, with Retry.
    stopWatchdog();
    const timer = setTimeout(async () => {
      if (!current()) return;
      gaveUp = true;
      trace("load:failed", "timeout");
      try {
        if (await restoreLive(null)) return;
      } catch {
        // No detail; the failed screen below is the way out.
      }
      if (!alive()) return;
      setScreen({
        kind: "failed",
        message: LOAD_HUNG_TEXT,
        source: source.kind,
        retry: retryOf(),
        firstSync,
      });
    }, LOAD_WATCHDOG_MS);
    watchdog.current = timer;
    // Let "Loading..." paint first: the engine blocks the JS thread while it runs.
    setTimeout(async () => {
      try {
        const result = await loadFrom(
          source,
          (progress) => {
            if (current()) {
              trace("load:progress", progress.phase, progress.items);
              setScreen({ kind: "loading", progress, firstSync });
            }
          },
          current,
        );
        // The load has its answer: from here the screen is decided in seconds, so the watchdog is done.
        clearTimeout(timer);
        if (watchdog.current === timer) watchdog.current = null;
        if (!current()) return;
        if (result.kind === "failure") {
          trace("load:failed", result.error.kind.toLowerCase());
          // signOut never rejects: nothing to wait for or catch here.
          // A refused token, or a token that belongs to another server: the same end, as in the library picker.
          if (
            result.error.kind === "SessionExpired" ||
            result.error.kind === "ServerMismatch"
          ) {
            service.signOut();
          } else if (await restoreLive(result.error)) return;
          // A first sync says it in Fire's error table: a sentence and a details line.
          const copy = firstSync ? copyFor(result.error) : null;
          setScreen({
            kind: "failed",
            message: copy?.message ?? errorText(result.error),
            details: copy?.details,
            source: source.kind,
            firstSync,
            // A refused or foreign token signs out: nothing to retry with.
            retry:
              result.error.kind === "SessionExpired" ||
              result.error.kind === "ServerMismatch"
                ? undefined
                : retryOf(),
          });
          return;
        }
        trace("load:done", undefined, result.value.channels.length);
        // A stored selection with none of its libraries left on the server loads nothing, and a server that lists no library at
        // all has nothing to build from (whatever was asked): say so, never show an empty guide as if it were the lineup.
        if (
          (result.value.counts.selectionEmpty ||
            result.value.counts.listedLibraries === 0) &&
          session !== undefined
        ) {
          if (await restoreLive("gone")) return;
          setScreen({
            kind: "selectionGone",
            session,
            noneListed: result.value.counts.listedLibraries === 0,
          });
          return;
        }
        const shown: Screen = {
          kind: "channels",
          run: result.value,
          view: "live",
        };
        // Fire's first sync ends with Stan's cheer, then live TV.
        setScreen(firstSync ? { kind: "cheer", then: shown } : shown);
        if (restore !== undefined)
          setLiveNotice(updatedLine(Number(result.value.nowMs)));
        // After the guide has had a chance to paint.
        setTimeout(() => {
          if (current()) reportRuns(result.value).catch(() => undefined);
        }, 2000);
        // The library kept for the next start is written once the guide is up.
        setTimeout(() => {
          if (current()) source.afterShown?.(current).catch(() => undefined);
        }, 2000);
      } catch {
        // No detail: a thrown value could hold something that must not be shown.
        trace("load:failed", "thrown");
        if (current() && !(await restoreLive(null))) {
          const unknown: MediaServerError = { kind: "Unknown", causes: [] };
          const copy = firstSync ? copyFor(unknown) : null;
          setScreen({
            kind: "failed",
            message: copy?.message ?? errorText(unknown),
            details: copy?.details,
            source: source.kind,
            firstSync,
            retry: retryOf(),
          });
        }
      } finally {
        clearTimeout(timer);
        if (watchdog.current === timer) watchdog.current = null;
      }
    }, 100);
  };

  // A launch (the Fire app's `LaunchRouter` then `LineupService`): with a stored lineup and library for this account and choice the
  // viewer goes straight to live TV, built from them without a request, and the fetch runs behind it. With nothing usable stored (a first
  // run, another account or choice, files that do not read) it is the load, with its "Loading" screen, as before. The screen up while
  // the stored data is read stays as it was ("Checking your server…"). A source that keeps nothing loads at once.
  const launch = (source: LineupSource, session: Session) => {
    const stored = source.loadStored;
    if (stored === undefined) {
      load(source, session);
      return;
    }
    const mine = ++loadId.current;
    const still = () => mounted.current && loadId.current === mine;
    stopWatchdog();
    stored.call(source, loadArgsNow(undefined, still)).then(
      (run) => {
        if (!still()) return;
        if (run === null) {
          load(source, session);
          return;
        }
        trace("launch", "stored", run.channels.length);
        setScreen({ kind: "channels", run, view: "live" });
        refreshBehind(source, run, still);
      },
      () => {
        if (still()) load(source, session);
      },
    );
  };

  // The fetch behind a launch from stored data. It stores the new lineup and library itself; here the result only replaces the lineup in
  // use. It never shows an error: offline, or any failure, keeps what plays (only a refused token signs out, as any load does). The swap
  // changes `run` under a live screen that keeps its key, so nothing is retuned: the programme on air plays on from the days it was
  // tuned with, and the new days are read where the screen already reads them, at the day boundary (`refreshDays` over `run.daysAt`).
  // Not swapped when the viewer has left live TV or changed the lineup meanwhile (Channels, Libraries): what is stored is the new one.
  const refreshBehind = (
    source: LineupSource,
    shown: LineupResult,
    still: () => boolean,
  ) => {
    setTimeout(async () => {
      if (!still()) return;
      try {
        const result = await loadFrom(source, undefined, still, true);
        if (!still()) return;
        if (result.kind === "failure") {
          trace("refresh:failed", result.error.kind.toLowerCase());
          if (
            result.error.kind === "SessionExpired" ||
            result.error.kind === "ServerMismatch"
          ) {
            service.signOut();
          }
          return;
        }
        const fresh = result.value;
        // Libraries that are gone or none listed is a fetch that built nothing: the stored lineup keeps playing.
        if (fresh.counts.selectionEmpty || fresh.counts.listedLibraries === 0) {
          trace("refresh:failed", "empty");
          return;
        }
        const now = screenNow.current;
        if (
          now.kind === "channels" &&
          now.view === "live" &&
          now.run === shown
        ) {
          setScreen({
            ...now,
            run: fresh,
            liveKey: now.liveKey ?? String(shown.nowMs),
          });
          trace("refresh:swapped", undefined, fresh.channels.length);
        } else {
          trace("refresh:kept");
        }
        setTimeout(() => {
          if (still()) source.afterShown?.(still).catch(() => undefined);
        }, 2000);
      } catch {
        trace("refresh:failed", "thrown");
      }
    }, REFRESH_DELAY_MS);
  };

  // A session appearing starts the server load; sign-out (or an expired token) returns to the sign-in screen. Only the
  // current sign-in attempt can put a session in the holder (`SessionService`), so none reaches it from an attempt the
  // user has left.
  useEffect(
    () =>
      watchSessions(holder, service, {
        wanted: () => mounted.current,
        onSession: (session) => {
          showNotice(null);
          // The sign-in just stored the address; the field shows it after a sign-out.
          service.storedAddress().then(
            (stored) => {
              if (mounted.current && stored !== null)
                setRememberedAddress(stored);
            },
            () => undefined,
          );
          // The viewer's stored library choice decides what loads: none stored shows the picker (the Fire app's Libraries screen).
          readSelection(session);
        },
        onCleared: () => {
          stopWatchdog();
          if (!mounted.current) return;
          // A live sign-out keeps the live screen (and its question) until the server answers: `signOutLive`.
          if (signOutHeld.current) return;
          // Stops a running load: it asks `current()` before its next request.
          loadId.current++;
          screenNow.current = { kind: "signin", start: "serverScreen" };
          setScreen({ kind: "signin", start: "serverScreen" });
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [holder, service],
  );

  // An expired session while a stream plays signs out through the service, the same as an expiry during a load; the
  // holder's notice then returns to the sign-in screen. Stable, so the playback source is not rebuilt.
  const onSessionExpired = useCallback(() => {
    service.signOut();
  }, [service]);

  // The live screen's Sign out (server lineup), as the Fire's question does it: the screen and its question stay until the server has answered. The
  // holder is cleared at once (as before; `onCleared` leaves the screen alone while `signOutHeld`; `leave("synthetic")` below only navigates), the stored data and the revoke run as before.
  // Told: leaves. Not told, or no answer within `SIGN_OUT_WAIT_MS` (a late answer is ignored): `false`, and the question says so; its Select or Back is `onSignedOut`.
  const signOutLive = async (): Promise<boolean> => {
    stopWatchdog();
    service.abandonAttempts();
    noticeId.current++;
    signOutHeld.current = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const result = await Promise.race([
      service.signOut(),
      new Promise<"incomplete">((resolve) => {
        timer = setTimeout(() => resolve("incomplete"), SIGN_OUT_WAIT_MS);
      }),
    ]);
    clearTimeout(timer);
    if (result === "incomplete" && mounted.current) return false;
    leave("synthetic");
    return true;
  };

  // `start`: where setup opens. After a sign-out it is the server step (Fire `afterSignOut`); Switch user asks the stored server and goes
  // to sign-in (Fire replaces the stack with the sign-in route).
  const leave = (kind: LineupKind, start: SetupStart = "serverScreen") => {
    stopWatchdog();
    signOutHeld.current = false;
    // Any sign-in still in flight is no longer wanted.
    service.abandonAttempts();
    if (leavingSignsOut(kind)) {
      // The sign-out's answer: when the server could not be told (or a leftover could not be read), the sign-in screen says so, as the Fire's
      // sign-out question does (`settings_signed_out_not_revoked`). Only while no session is held again and the App is still here.
      // Its answer counts only if nothing changed the notice or began another sign-out since (`noticeId`) and the sign-in screen is still the
      // screen: a late answer must not name a server, or show over a screen, that came after it.
      const mine = ++noticeId.current;
      service.signOut().then(
        (result) => {
          if (
            result === "incomplete" &&
            mounted.current &&
            noticeId.current === mine &&
            screenNow.current.kind === "signin" &&
            holder.current() === null
          ) {
            setNotice(SIGN_OUT_NOT_TOLD);
          }
        },
        () => undefined,
      );
    }
    // After a sign-out the holder's own notice does this; with no session left to clear (an expired token already
    // signed out, demo data) nothing else would.
    loadId.current++;
    // The ref is set now, not at the next render: the sign-out's answer may come before it.
    screenNow.current = { kind: "signin", start };
    setScreen({ kind: "signin", start });
  };

  // Family Mode switches off what could undo or sidestep it: the library picker, the saved-libraries screens and channel management (they
  // list every channel and library). One that is up when the lock turns on goes back to live TV; at launch (no live screen to go back to) a
  // plain card holds until the lock says otherwise. Unread, the lock counts as on.
  // The live screen waits for the lock to be read too: opened on the narrowest lock it would open on the wrong channel (the saved one is
  // outside the kids cap) and not go back to it when the lock is read. It still gets the narrowest state if it were ever mounted unread.
  // The hours schedule too, with Pro on: live TV opened before it is read would tune at the raw lock level.
  const unreadLive =
    (kidsLockStatus.kind === "unknown" || !hours.read) &&
    screen.kind === "channels" &&
    screen.view === "live";
  // Screens that could undo or sidestep the lock; each is a card while it is on, and Retry (which only reads again, never signs out)
  // stays where a viewer would otherwise be stranded.
  const gatedScreen =
    lockOn &&
    (screen.kind === "libraries" ||
      screen.kind === "selectionGone" ||
      screen.kind === "selectionUnreadable" ||
      screen.kind === "signedIn" ||
      screen.kind === "failed" ||
      (screen.kind === "channels" &&
        (screen.view === "manage" ||
          screen.view === "results" ||
          screen.view === "libraries")));
  if (gatedScreen || unreadLive) {
    // Retry that only reloads: reads the stored choice again for a held session (anything but a readable choice lands on the gated picker,
    // which opens nothing), else restores. It never signs out and never touches the lock.
    const retry = () => {
      const session = holder.current();
      if (session !== null) readSelection(session);
      else {
        setScreen(RESTORING);
        runRestore();
      }
    };
    return (
      <View style={[styles.screen, pad]}>
        <Text style={styles.title}>StationBreak</Text>
        <Text style={styles.text}>
          {kidsLockStatus.kind === "unknown"
            ? "Checking Family Mode…"
            : screen.kind === "libraries" ||
                screen.kind === "selectionGone" ||
                screen.kind === "selectionUnreadable" ||
                screen.kind === "signedIn"
              ? LOCKED_AT_LAUNCH
              : LOCKED_NOTE}
        </Text>
        {(screen.kind === "selectionUnreadable" || screen.kind === "failed") &&
          kidsLockStatus.kind !== "unknown" && (
            <View style={styles.actions}>
              <Action
                label="Retry"
                hint="Reads your saved libraries again"
                onPress={retry}
                preferred
              />
            </View>
          )}
      </View>
    );
  }

  if (screen.kind === "unavailable") {
    return (
      <LaunchUnavailable
        error={screen.error}
        onRetry={() => {
          setScreen(RESTORING);
          runRestore();
        }}
        // Family Mode keeps the sign-in out of reach: a new session has no stored choice and lands on the gated picker for good.
        onChangeServer={
          lockOn
            ? null
            : () => {
                // The address is read first, so sign-in opens with it already in the field.
                service.storedAddress().then(
                  (stored) => {
                    if (!mounted.current) return;
                    setRememberedAddress(stored);
                    showNotice(null);
                    // Fire's Change server opens the server step, with the stored address.
                    setScreen({ kind: "signin", start: "serverScreen" });
                  },
                  () => undefined,
                );
              }
        }
      />
    );
  }

  // The launch line: the same frame as the unavailable screen, with no title above it (Fire's `LaunchScreen`).
  if (screen === RESTORING) return <LaunchChecking />;

  if (screen.kind === "signin") {
    return (
      <SetupFlow
        start={screen.start}
        probe={(typed) => service.probe(typed)}
        onSignIn={(input) => service.signIn(input)}
        availability={(typed) => service.availability(typed)}
        onQuickConnect={(input, onView) => service.quickConnect(input, onView)}
        preset={debugPresetOf(DEBUG_PRESET_RAW, DEBUG_BUILD)}
        initialAddress={rememberedAddress}
        notice={signInNotice}
        // Demo data is a developer path: debug builds only. The literal `__DEV__`, so a release bundle folds it away.
        onDemo={
          __DEV__
            ? () => {
                showNotice(null);
                // A sign-in still in flight is revoked when it answers.
                service.abandonAttempts();
                trace("demo:start", undefined, LIBRARY_SIZE);
                load(new SyntheticLineupSource(LIBRARY_SIZE));
              }
            : undefined
        }
      />
    );
  }

  if (screen.kind === "libraries") {
    const held = screen.session;
    return (
      <LibrariesScreen
        key={`${held.server.id.value}:${held.userId.value}`}
        list={() => service.server.libraries(held)}
        save={async (ids) =>
          // A device with no store keeps nothing: the choice then applies to this run only, and the picker shows next launch.
          (await selection.save(
            held.server.id.value,
            held.userId.value,
            ids,
          )) || !hasDeviceStore()
        }
        readCollections={() =>
          collectionsStartOf(
            deviceLineups(),
            held.server.id.value,
            held.userId.value,
          )
        }
        onFinished={(ids, collections) =>
          load(serverSourceFor(held, ids, collections), held)
        }
        onSessionLost={(error) => {
          // A refused session: signed out (cleared), and sign-in says why (the Fire app routes back through launch).
          showNotice(refusalText(error));
          service.signOut();
          setScreen({ kind: "signin" });
        }}
        onBack={() => setScreen({ kind: "signedIn", session: held })}
      />
    );
  }

  if (screen.kind === "signedIn") {
    const held = screen.session;
    return (
      <SignedInScreen
        key={`${held.server.id.value}:${held.userId.value}`}
        serverName={held.server.name}
        onContinue={() => setScreen({ kind: "libraries", session: held })}
        onSwitchUser={() => {
          if (switchingUser.current) return;
          switchingUser.current = true;
          // The next user chooses their libraries afresh (Fire: `LibrarySetup.clear`), then the existing sign-out and sign-in screen.
          // The sign-out waits for the clear, so a late remove cannot wipe the next user's choice, but only up to CLEAR_WAIT_MS: a store
          // that never answers must not keep the viewer signed in. A clear that fails or times out leaves the choice, which is only
          // ever read back for its own server and user.
          let timer: ReturnType<typeof setTimeout> | undefined;
          Promise.race([
            selection.clear().catch(() => false),
            new Promise<boolean>((resolve) => {
              timer = setTimeout(() => resolve(false), CLEAR_WAIT_MS);
            }),
          ]).then(() => {
            clearTimeout(timer);
            switchingUser.current = false;
            if (mounted.current && screenNow.current === screen)
              leave("server", "launch");
          });
        }}
      />
    );
  }

  if (
    screen.kind === "channels" &&
    (screen.view === "live" ||
      screen.view === "manage" ||
      screen.view === "libraries")
  ) {
    const live = screen;
    const run = screen.run;
    const signedIn = holder.current();
    return (
      <>
        <LiveRoute
          lastChannels={services.lastChannels}
          cover={
            cheerCover ? (
              <CheerCover onLift={() => setCheerCover(false)} />
            ) : null
          }
          onPicture={() => setCheerCover(false)}
          key={`${screen.liveKey ?? String(run.nowMs)}:${screen.startChannel ?? ""}`}
          onChannels={() => {
            // The Channels screen lists every channel: switched off while Family Mode is on.
            if (lockOnRef.current) return;
            setScreen({ ...live, view: "manage" });
          }}
          channelsSlot={
            live.view === "manage" ? (
              <ChannelsRoute
                run={run}
                store={choicesKeeperFor(run, holder)}
                mustStore={run.source === "server"}
                onDone={(next, watch, replanning) => {
                  // A replan runs behind the live screen, which keeps playing: when it lands the lineup is swapped in
                  // (no re-key), unless the viewer has moved on from the lineup it was made from (Channels reopened meanwhile gets it too).
                  replanning?.then(
                    (fresh) => {
                      const now = screenNow.current;
                      if (
                        now.kind === "channels" &&
                        (now.view === "live" || now.view === "manage") &&
                        now.run === run
                      ) {
                        setScreen({
                          ...now,
                          run: fresh,
                          liveKey: now.liveKey ?? String(run.nowMs),
                        });
                      }
                    },
                    () => undefined,
                  );
                  // The live screen under it stays as it is (the same key) unless a change or Watch asks for a new one.
                  setScreen(
                    next === run && watch === null
                      ? { ...live, view: "live" }
                      : {
                          kind: "channels",
                          run: next,
                          view: "live",
                          startChannel: watch,
                          liveKey: `channels:${Date.now()}`,
                        },
                  );
                }}
              />
            ) : live.view === "libraries" && signedIn !== null ? (
              <LibrariesPanel
                choices={choicesFor(signedIn)}
                stored={live.stored ?? null}
                serverName={
                  signedIn.server.name.length > 0 ? signedIn.server.name : null
                }
                onDone={() => leaveLibraries(live)}
              />
            ) : undefined
          }
          onLibraries={
            run.source === "server" ? () => changeLibraries(run) : undefined
          }
          onUpdate={
            run.source === "server" ? () => updateLibrary(run) : undefined
          }
          startChannel={screen.startChannel ?? null}
          run={run}
          media={media}
          holder={holder}
          onSessionExpired={onSessionExpired}
          onExit={() => BackHandler.exitApp()}
          onSignOut={async () => {
            // Defence in depth: the guide and the sheet already switch Sign out off while the lock is on.
            if (lockOnRef.current) return true;
            if (run.source !== "server") {
              leave(run.source);
              return true;
            }
            return signOutLive();
          }}
          // "synthetic" signs nothing out: the sign-out has run, this only goes to sign-in.
          onSignedOut={() => leave("synthetic")}
          kidsLock={kidsLockState}
          familyMode={familyMode}
          loadDetails={run.source === "server" ? loadDetails : undefined}
          logos={run.source === "server" ? logos : undefined}
          onDebugResults={
            DEBUG_BUILD
              ? () => setScreen({ kind: "channels", run, view: "results" })
              : undefined
          }
        />
        {liveNotice !== null && (
          <View
            style={[
              styles.liveNotice,
              { top: insets.top, left: insets.left, right: insets.right },
            ]}
            pointerEvents="none"
          >
            <Text style={styles.text}>{liveNotice}</Text>
          </View>
        )}
      </>
    );
  }

  // Fire's NoLibraries card. Its Back-then-Menu path has no guide to open here, so OK and Back go straight to the picker.
  if (screen.kind === "selectionGone" && !screen.noneListed) {
    const { session } = screen;
    return (
      <View style={styles.screen}>
        <StationCard spec={NO_LIBRARIES_SPEC} bannerShown={false} />
        <Pressable
          role="button"
          aria-label="Choose libraries"
          hasTVPreferredFocus
          onPress={() => setScreen({ kind: "libraries", session })}
          style={StyleSheet.absoluteFill}
        />
      </View>
    );
  }

  if (screen.kind === "cheer") {
    const cheer = screen;
    return (
      <FirstSyncScreen
        progress={null}
        cheering
        onCheered={() => {
          // Only if nothing has moved the screen on since (sign-out, Back).
          if (screenNow.current !== cheer) return;
          setScreen(cheer.then);
          setCheerCover(cheer.then.kind === "channels");
        }}
      />
    );
  }

  if (screen.kind === "loading" && screen.firstSync === true) {
    return <FirstSyncScreen progress={screen.progress} />;
  }

  if (screen.kind === "failed" && screen.firstSync === true) {
    return (
      <FirstSyncScreen
        progress={null}
        failure={{
          message: screen.message,
          details: screen.details,
          onRetry: screen.retry ?? (() => leave(screen.source)),
          signIn: screen.retry === undefined,
          onBack:
            screen.retry === undefined ? undefined : () => leave(screen.source),
        }}
      />
    );
  }

  return (
    <View style={[styles.screen, pad]}>
      <Text style={styles.title}>StationBreak</Text>
      {screen.kind === "loading" && (
        <Text style={styles.text}>
          {screen.label ?? loadingText(screen.progress)}
        </Text>
      )}
      {screen.kind === "selectionGone" && screen.noneListed && (
        <>
          <Text style={styles.error}>
            {`This server has no libraries StationBreak can use. Add a movie or TV library in ${screen.session.server.name}, then choose Retry.`}
          </Text>
          <Action
            label="Retry"
            hint="Shows the libraries on this server"
            onPress={() =>
              setScreen({ kind: "libraries", session: screen.session })
            }
            preferred
          />
          <Action
            label="Back"
            hint="Signs out and returns to sign-in"
            onPress={() => leave("server")}
          />
        </>
      )}
      {screen.kind === "selectionUnreadable" && (
        <>
          <Text style={styles.error}>
            Couldn’t read your saved libraries on this TV. Choose Retry to try
            again.
          </Text>
          <Action
            label="Retry"
            hint="Reads your saved libraries again"
            onPress={() => readSelection(screen.session)}
            preferred
          />
          <Action
            label="Back"
            hint="Signs out and returns to sign-in"
            onPress={() => leave("server")}
          />
        </>
      )}
      {screen.kind === "failed" && (
        <>
          <Text style={styles.error}>{screen.message}</Text>
          {screen.retry !== undefined && (
            <Action
              label="Retry"
              hint="Loads your channels again"
              onPress={screen.retry}
              preferred
            />
          )}
          <Action
            label="Back"
            hint="Returns to sign-in"
            onPress={() => leave(screen.source)}
            preferred={screen.retry === undefined}
          />
        </>
      )}
      {screen.kind === "channels" && (
        <>
          <Text style={styles.text}>
            {screen.run.source === "server"
              ? "Your library"
              : "Synthetic library"}{" "}
            of {screen.run.librarySize} items ({screen.run.itemCount} movies and
            episodes). Plan {ms(screen.run.timings.planMs)}, build today{" "}
            {ms(screen.run.timings.daysMs)} ({clockName}).
          </Text>
          <Action
            label="Live"
            hint="Returns to the live screen"
            onPress={() =>
              setScreen({
                kind: "channels",
                run: screen.run,
                view: "live",
              })
            }
            preferred
          />
          <Action
            label={screen.run.source === "server" ? "Sign out" : "Back"}
            hint="Returns to sign-in"
            onPress={() => leave(screen.run.source)}
          />
          <FlashList
            data={screen.run.channels}
            keyExtractor={(row) => String(row.number)}
            renderItem={({ item, index }) => (
              <Row
                number={item.number}
                name={item.name}
                nowPlaying={item.nowPlaying}
                first={index === 0}
              />
            )}
          />
        </>
      )}
    </View>
  );
};

// Where the Channels screen keeps the viewer's choices for this lineup: the device store under the signed-in server
// and user, or nowhere for demo data (or when the IDs are not ones the store takes).
function choicesKeeperFor(
  run: LineupResult,
  holder: SessionHolder,
): ChoicesKeeper | null {
  if (run.source !== "server") return null;
  const session = holder.current();
  if (session === null) return null;
  const server = plannerId(session.server.id.value);
  const user = plannerId(session.userId.value);
  if (server === null || user === null) return null;
  return {
    scope: choicesKey(server, user) ?? undefined,
    storeMissing: () => !hasDeviceStore(),
    read: () => CHOICES_STORE.read(server, user),
    write: (choices) => CHOICES_STORE.write(server, user, choices),
    // Reset channels takes the stored lineup with the choices: its marks are the same choices.
    forget: () =>
      forgetViewerState(
        () => CHOICES_STORE.forget(server, user),
        deviceLineups(),
        server,
        user,
      ),
  };
}

// Where the live screen keeps the last channel watched (F1.4 S1.4.2): the device store under the signed-in server's and
// user's planner ids, or nowhere for demo data (or when the ids are not ones the store takes). It holds a channel id and
// number and nothing else; sign-out leaves it. The keeper's server and user are fixed for a lineup: LiveRoute makes it with
// the lineup (`run`) and the screen is made again for every new lineup, which a sign-in or sign-out starts, so a keeper never
// outlives the account it was made for.
function lastChannelFor(
  store: LastChannelStore,
  run: LineupResult,
  holder: SessionHolder,
): LastChannelKeeper | null {
  if (run.source !== "server") return null;
  const session = holder.current();
  if (session === null) return null;
  const server = plannerId(session.server.id.value);
  const user = plannerId(session.userId.value);
  if (server === null || user === null) return null;
  return lastChannelKeeper(store, server, user);
}

// Counts only, never a title or a name.
function loadingText(p: LoadProgress | null): string {
  if (p === null) return "Loading...";
  if (p.phase === "planning") {
    return `Planning channels from ${p.items} items...`;
  }
  return `Loading your library: ${p.libraries} libraries, ${p.items} items, ${p.series} series, ${p.collections} collections...`;
}

const Action = (props: {
  label: string;
  hint: string;
  onPress: () => void;
  preferred?: boolean;
}) => {
  const styles = useThemedStyles(stylesFor);
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      role="button"
      accessibilityHint={props.hint}
      onPress={props.onPress}
      hasTVPreferredFocus={props.preferred === true}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={[styles.action, focused && styles.rowFocused]}
    >
      <Text style={styles.actionLabel}>{props.label}</Text>
    </Pressable>
  );
};

const Row = (props: {
  number: number;
  name: string;
  nowPlaying: string | null;
  first: boolean;
}) => {
  const styles = useThemedStyles(stylesFor);
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      role="button"
      accessibilityHint="Does nothing yet"
      hasTVPreferredFocus={props.first}
      onFocus={() => {
        setFocused(true);
        if (__DEV__) {
          postFocus(props.number);
        }
      }}
      onBlur={() => setFocused(false)}
      style={[styles.row, focused && styles.rowFocused]}
    >
      <Text style={styles.number}>{props.number}</Text>
      <Text style={styles.name}>{props.name}</Text>
      <Text style={styles.playing}>
        {displayText(props.nowPlaying ?? "") ?? "Off air"}
      </Text>
    </Pressable>
  );
};

const stylesFor = (c: GuideColors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.page },
    title: { color: c.textPrimary, fontSize: 40 },
    text: { color: c.textSecondary, fontSize: 24, marginVertical: 16 },
    error: { color: c.error, fontSize: 24, marginVertical: 16 },
    liveNotice: {
      // At the top, in the safe area: the channel banner sits at the bottom, and the line was drawn over it (device check).
      position: "absolute",
      backgroundColor: c.sheet,
      paddingHorizontal: 24,
    },
    row: {
      flexDirection: "row",
      alignItems: "center",
      paddingVertical: 10,
      paddingHorizontal: 20,
      borderWidth: 3,
      borderColor: "transparent",
    },
    // A ring marks the focus, not only a colour.
    rowFocused: { borderColor: c.focusFill, backgroundColor: c.card },
    action: {
      alignSelf: "flex-start",
      paddingVertical: 10,
      paddingHorizontal: 20,
      marginBottom: 12,
      borderWidth: 3,
      borderColor: "transparent",
    },
    number: { color: c.highlight, fontSize: 28, width: 90 },
    name: { color: c.textPrimary, fontSize: 28, flex: 1 },
    // A button's label: no `flex` (the row's `name` has it): in a column it stretched the button down the screen.
    actionLabel: { color: c.textPrimary, fontSize: 28 },
    // The buttons of a screen that offers a choice, side by side as the Fire's are.
    actions: { flexDirection: "row", columnGap: 24, alignItems: "flex-start" },
    playing: { color: c.textSecondary, fontSize: 26, width: 360 },
  });
