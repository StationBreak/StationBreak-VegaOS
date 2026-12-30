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
  isStepsCancelled,
  type KidsLockState,
  type MediaServerError,
  type ServerAddress,
  type Session,
} from "@stationbreak/core";
import { kidsLockActive } from "@stationbreak/core";
import { createKidsLock, kidsLockKeyValueStore } from "./kids/kidsLockPlatform";
import { PRO_ENTITLED } from "./kids/proGate";
import { useEffectiveLock, useHoursPeriod } from "./kids/useHoursPeriod";
import { LOCKED_NOTE } from "./live/settingsSheet";
import { LiveRecovery } from "./live/liveRecovery";
import { RESTORE_DEADLINE_MS } from "./session/sessionService";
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
import { errorText, sessionLost } from "./session/errorText";
import { copyFor } from "./setup/errorCopy";
import { useForgetCopiesOnSignOut } from "./live/useForgetCopiesOnSignOut";
import { DEBUG_BUILD, type SessionHolder } from "./session";
import { Action } from "./layout/Action";
import { RESTORING, type Screen } from "./launch/launchRouting";
import { SelectionMessage } from "./launch/SelectionMessage";
import { useLaunchRouting } from "./launch/useLaunchRouting";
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
  type StoredSelection,
  type ChangeResult,
} from "./libraries";
import {
  UPDATING_LINE,
  updatedLine,
  updateFailedLine,
} from "./libraries/updateLine";
import { PlaybackReporter } from "./live/report/playbackReporter";
import type { ReportServer } from "./live/report/reportCalls";
import { debugPresetOf } from "./signin/debugPreset";
import { renumbered } from "./channels/replanned";
import { ChoicesStore, choicesKey } from "./channels/choicesStore";
import {
  type LastChannelStore,
  lastChannelKeeper,
  type LastChannelKeeper,
} from "./live/lastChannel";
import { DeviceTrackChoiceStore } from "./tracks/deviceTrackChoiceStore";
import { ChannelsRoute, type ChoicesKeeper } from "./channels/ChannelsRoute";
import type { ReadLibraries } from "./channels/useNamedLibrary";
import { readyLine } from "./channels/readyLine";
import { collectionsStartOf } from "./libraries/collectionsSetup";
import type { PickerState } from "./libraries/libraryPicker";
import { readForPlan } from "./channels/choicesWriter";
import {
  deviceLineups,
  deviceDays,
  deviceRepairs,
  deviceSnapshots,
  forgetViewerState,
} from "./lineup/deviceLineups";
import { planChoices } from "./channels/planRead";
import { hasDeviceStore } from "./storage/deviceStore";
import {
  decodeRepairs,
  encodeRepairs,
  recordOf,
  withoutLibraries,
  keptOverRefresh,
} from "./data/removedLibraries";
import { nothingBuilt } from "./data/lineupSource";
import { firstChannel } from "./live/onAir";
import { useKeplerAppStateManager } from "@amazon-devices/react-native-kepler";
import { plannerId } from "./data/snapshotBuilder";
import { STAY_CURRENT_MS, watchStayCurrent } from "./data/stayCurrent";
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
  onChannels: (about?: string, playing?: number) => void;
  /** The Channels screen, over the guide while it is open (`LiveScreen`'s `channelsSlot`). */
  channelsSlot?: React.ReactNode;
  /** Closes that screen when the app goes to the background, where that drops nothing (`LiveScreen`'s `onCloseSlot`). */
  onCloseSlot?: () => void;
  /** The Settings sheet's Libraries row (a server lineup): the library picker, which replaces the live screen. Absent for the demo data. */
  onLibraries?: () => void;
  /** Reads the server's library names, for the guide (a server lineup). */
  readLibraries?: ReadLibraries;
  /** The Settings sheet's Update library row (a server lineup): rebuilds the lineup for the stored choice. Absent for the demo data. */
  onUpdate?: () => void;
  /** The line under that row: updating, when it updated, or why it did not. */
  updateLine?: string | null;
  startChannel: number | null;
  /** Watch on the Channels screen, to tune in place (`LiveScreen`'s `tuneRequest`). */
  tuneRequest?: { readonly number: number };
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
          onCloseSlot={props.onCloseSlot}
          onLibraries={props.onLibraries}
          readLibraries={props.readLibraries}
          onUpdate={props.onUpdate}
          updateLine={props.updateLine}
          startChannel={props.startChannel}
          tuneRequest={props.tuneRequest}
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
  // The running load's watchdog (`LOAD_WATCHDOG_MS`): one at a time, stopped when the load ends, is superseded, or the viewer leaves (unmount,
  // sign-out, leaving), so no ten-minute timer outlives what it watches. Belt and braces for `leave`: Back is only offered once the load has ended
  // (its timer is already cleared), and the demo's leave does not sign out, so it is safe because the demo load has ended; a sign-out reaches
  // `onCleared`.
  const watchdog = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stopWatchdog = useCallback(() => {
    if (watchdog.current !== null) clearTimeout(watchdog.current);
    watchdog.current = null;
  }, []);
  // The setup on screen, or last on it, began at Welcome (Fire's `firstRun` route argument).
  const [firstRun, setFirstRun] = useState(false);
  // Launch routing: the screen, the restore at launch, the held session's stored library choice, and the sign-in's address and notice.
  const {
    screen,
    setScreen,
    screenNow,
    showNow,
    mounted,
    loadId,
    signOutHeld,
    rememberedAddress,
    signInNotice,
    showNotice,
    readSelection,
    retryRestore,
    changeServer,
    refuse,
  } = useLaunchRouting({
    service,
    holder,
    selection,
    begin: (session, ids) => launch(() => serverSourceFor(session, ids)),
    stopWatchdog,
  });
  // The name the viewer typed to sign in, for "Signed in as". In memory only, as Fire's: none after Quick Connect or a restored
  // session, and it counts for that sign-in's session alone.
  const typedName = useRef<{ session: Session; name: string } | null>(null);
  // Signed out (however): the name and the old session go with it.
  useEffect(
    () =>
      holder.subscribe((session) => {
        if (session === null) typedName.current = null;
      }),
    [holder],
  );
  // The picker's list as it was left, across Back to "Signed in as" and Continue; dropped once the viewer goes anywhere else.
  const pickerKept = useRef<PickerState | null>(null);
  useEffect(() => {
    if (screen.kind !== "libraries" && screen.kind !== "signedIn") {
      pickerKept.current = null;
    }
  }, [screen.kind]);
  // The cheer is held over live TV after the first sync (`CheerCover`), until it lifts: how long it had run, or null when it is not held.
  const [cheerCover, setCheerCover] = useState<number | null>(null);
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
  // Closes the Channels screen as Back does, while it is up.
  const leaveChannels = useRef<(() => void) | null>(null);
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
  const goneCard = screen.kind === "selectionGone" && !screen.noneListed;
  useEffect(() => {
    if (!goneCard) return;
    const sub = addBackListener(() => {
      setScreen({ kind: "libraries" });
      return true;
    });
    return () => sub.remove();
  }, [goneCard, setScreen]);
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
  }, [resultsRun, setScreen]);
  // Switch user is under way (a second press does nothing).
  const switchingUser = useRef(false);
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
  // The line under Update library (Fire's `SyncNowState`): it stays until the next press, for the session that asked. The session whose
  // update is still out: a second press does nothing.
  const [updateStatus, setUpdateStatus] = useState<{
    readonly session: Session;
    readonly line: string;
  } | null>(null);
  const updating = useRef<Session | null>(null);
  // One change of libraries being opened at a time (a second Select while the stored choice is read).
  const opening = useRef(false);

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
      (server, user) => CHOICES_STORE.forget(server, user),
      deviceRepairs(),
    );
  // The Settings sheet's Libraries and Update library rows: read the stored choice, once at a time, and go on with it only if the live screen of
  // `run` is still the screen (signed out, or somewhere else, or another lineup, while it was read: nothing to do).
  const withStoredChoice = (
    run: LineupResult,
    then: (
      session: Session,
      stored: StoredSelection,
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
        (stored) => stored,
        (): StoredSelection => ({ kind: "unreadable" }),
      )
      .then((stored) => {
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
        then(session, stored, now);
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
          change: (ticked, previous, onStored) => {
            const change = changeChoice(session, ticked, previous, onStored);
            alsoChanging(change);
            changingLibraries.current = change;
            return change;
          },
          // A refused session: signed out (cleared), and sign-in says why, as for the first-run picker.
          onSessionLost: refuse,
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
    onStored: () => void,
  ): Promise<ChangeResult> => {
    const held = () => mounted.current && holder.current() === session;
    const librariesChanged = behind.current?.librariesChanged === true;
    const keep = (ids: ReadonlySet<string>) =>
      within(
        () =>
          selection.save(session.server.id.value, session.userId.value, ids),
        RESTORE_SAVE_WAIT_MS,
        false,
      );
    // The lineup as it played and the repairs as kept before this change, for a change that is undone.
    let unrepaired: LineupResult | null = null;
    let keptRepairs: string | null | undefined;
    const revert = async () => {
      if (previous === null || !held()) return;
      // Not put back: the new choice stays stored.
      if (!(await keep(previous))) return;
      if (behind.current !== null)
        behind.current.librariesChanged = librariesChanged;
      if (keptRepairs !== undefined) await deviceRepairs().write(keptRepairs);
      if (unrepaired !== null) adopt(unrepaired);
    };
    if (!held()) return "Failed";
    // A device with no store keeps nothing: the choice then applies to this run only.
    if (!(await keep(ticked)) && hasDeviceStore()) return "Failed";
    // An Update library still out was built from the libraries before this change: its result is dropped.
    newestBuild.current++;
    if (behind.current !== null) behind.current.librariesChanged = true;
    // Only removals: today's programmes are repaired before "Saved.", as Fire's. With a library added, the build replaces them.
    const now = screenNow.current;
    const playing =
      now.kind === "channels" ? (rebuilt.current ?? now.run) : null;
    const before = await deviceRepairs().read();
    keptRepairs = before;
    if (previous !== null && ![...ticked].every((id) => previous.has(id))) {
      await deviceRepairs().write(null);
    } else if (playing !== null) {
      const without = await withoutLibraries(
        playing,
        ticked,
        BigInt(Date.now()),
      );
      if (!held()) return "Failed";
      if (without !== playing) {
        unrepaired = playing;
        const account = {
          server: session.server.id.value,
          user: session.userId.value,
        };
        const record = recordOf(
          account,
          playing,
          without,
          decodeRepairs(before, account.server, account.user),
        );
        await deviceRepairs().write(encodeRepairs(record));
        adopt(without);
      }
    }
    onStored();
    const source = serverSourceFor(session, ticked);
    try {
      const result = await buildBehind(source, held);
      if (!held()) return "Failed";
      if (result === null) {
        await revert();
        return "Failed";
      }
      if (result.kind === "failure") {
        if (sessionLost(result.error)) service.signOut();
        else await revert();
        return "Failed";
      }
      if (nothingBuilt(result.value.counts) !== null) {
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

  // A lineup built behind live TV, which keeps playing. `null`: it did not end within `LOAD_WATCHDOG_MS`.
  const buildBehind = (source: LineupSource, held: () => boolean) => {
    let hung = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    return Promise.race([
      loadFrom(source, undefined, () => held() && !hung, true),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => {
          hung = true;
          resolve(null);
        }, LOAD_WATCHDOG_MS);
      }),
    ]).finally(() => clearTimeout(timer));
  };
  // The background build that is wanted: an older one is stopped before it stores anything, and its result is not used.
  const newestBuild = useRef(0);
  // The newest channel edit's replan: an older one's lineup is not shown over a fetched one. Only edits count: a library change that
  // fails leaves the replan wanted (#785), and one that is saved puts up its own lineup, or holds it in `rebuilt`.
  const newestReplan = useRef(0);
  // The last of those library changes (one runs at a time). None rejects.
  const changingLibraries = useRef<Promise<unknown> | null>(null);
  // The library changes made in Settings and the replans after channel edits, all of them: each ends by storing a lineup. None rejects.
  const changing = useRef<Promise<unknown> | null>(null);
  const alsoChanging = (next: Promise<unknown>) => {
    // Settles to nothing: a chain that kept what each ended with would hold every lineup for the life of the app.
    changing.current = Promise.all([changing.current, next]).then(
      () => undefined,
    );
  };

  // A sync's lineup over the one playing: programmes the server no longer lists leave today's days without moving the rest
  // (Fire `LostRepair`, after every sync).
  const keptOverSync = (
    playing: LineupResult,
    fresh: LineupResult,
    session: Session,
    wanted: () => boolean,
  ) => {
    const repairs = deviceRepairs();
    return keptOverRefresh(
      playing,
      fresh,
      { server: session.server.id.value, user: session.userId.value },
      {
        read: () => repairs.read(),
        // A library change while this ran: that load's record stands.
        write: async (text) => {
          if (wanted()) await repairs.write(text);
        },
      },
      BigInt(Date.now()),
    );
  };

  // A lineup built by a change: kept for when the panel closes; once it has closed, it replaces the lineup in use at once.
  const adopt = (run: LineupResult) => {
    const now = screenNow.current;
    if (now.kind !== "channels") return;
    if (now.view === "libraries") rebuilt.current = run;
    else if (now.view === "live") setScreen(rebuiltScreen(now, run));
    // Under the Channels screen: it takes the new lineup and stays open.
    else if (now.view === "manage") {
      setScreen({
        ...now,
        run,
        liveKey: now.liveKey ?? String(now.run.nowMs),
      });
    }
  };

  // Libraries: the Settings sheet's row opens the panel over live TV (the live screen keeps its key, so nothing is re-tuned). A choice that
  // cannot be read is never answered with wide defaults (as at launch, `beginWith`): live TV stays, with a line saying so. No device store
  // keeps nothing, so the panel then has no choice to show and is read-only.
  const changeLibraries = (run: LineupResult) =>
    withStoredChoice(run, (_session, stored, now) => {
      if (stored.kind === "unreadable") {
        setLiveNotice(LIBRARIES_UNREADABLE);
        return;
      }
      rebuilt.current = null;
      setScreen({
        ...now,
        view: "libraries",
        stored: stored.kind === "chosen" ? stored.ids : null,
      });
    });

  // Update library (Fire's Sync now): the lineup is built again from the server for the stored choice, which is not touched, while live TV
  // keeps playing and the sheet stays up. The line under the row says how it stands. A failure leaves the lineup that was playing.
  const updateLibrary = (run: LineupResult) =>
    withStoredChoice(run, (session, stored) => {
      // An update still out: its line stays.
      if (updating.current === session) return;
      if (stored.kind === "unreadable") {
        setUpdateStatus({ session, line: LIBRARIES_UNREADABLE });
      } else if (stored.kind !== "chosen") {
        // Nothing stored (a device with no store keeps nothing): there is no choice to build from, and trying again does not help.
        setUpdateStatus({ session, line: LIBRARIES_NONE_CHOSEN });
      } else {
        updating.current = session;
        setUpdateStatus({ session, line: UPDATING_LINE });
        update(session, stored.ids).finally(() => {
          if (updating.current === session) updating.current = null;
        });
      }
    });

  const update = async (
    session: Session,
    chosen: ReadonlySet<string>,
  ): Promise<void> => {
    // A change still building may yet put the previous choice back (it never rejects): build from what it leaves stored. Read again until no
    // newer change has started meanwhile (a queued one starts as the one before it ends).
    let ids = chosen;
    let seen: typeof changing.current;
    do {
      seen = changing.current;
      await seen;
      // A store that does not answer must not leave "Updating…" up: the ids already read are used.
      const after = await within(
        () => selection.load(session.server.id.value, session.userId.value),
        RESTORE_SAVE_WAIT_MS,
        null,
      );
      if (after?.kind === "chosen") ids = after.ids;
    } while (seen !== changing.current);
    // Signed out while that was awaited: another session's loads are not to be touched.
    if (holder.current() !== session) return;
    // The launch's refresh still out is older than this: neither swapped in nor stored.
    loadId.current++;
    const mine = ++newestBuild.current;
    const wanted = () => newestBuild.current === mine;
    const held = () => mounted.current && holder.current() === session;
    const say = (line: string) => {
      if (held()) setUpdateStatus({ session, line });
    };
    const source = serverSourceFor(session, ids);
    try {
      const result = await buildBehind(source, () => held() && wanted());
      if (!held()) return;
      // A library or channel change overtook this one: run again after it, so the press still gets its answer.
      if (!wanted()) return update(session, ids);
      else if (result === null) say(updateFailedLine(null));
      else if (result.kind === "failure") {
        // A refused token signs out, as for any load.
        if (sessionLost(result.error)) service.signOut();
        else say(updateFailedLine(result.error));
      } else {
        const nothing = nothingBuilt(result.value.counts);
        if (nothing !== null) return say(updateFailedLine(nothing));
        const now = screenNow.current;
        const playing =
          now.kind === "channels" ? (rebuilt.current ?? now.run) : null;
        const fresh =
          playing === null
            ? result.value
            : await keptOverSync(
                playing,
                result.value,
                session,
                () => held() && wanted(),
              );
        if (!held()) return;
        if (!wanted()) return update(session, ids);
        adopt(fresh);
        say(updatedLine(Number(fresh.nowMs)));
        setTimeout(() => {
          const still = () => held() && wanted();
          if (still()) source.afterShown?.(still).catch(() => undefined);
        }, 2000);
      }
    } catch {
      // No detail: a thrown value could hold something that must not be shown.
      if (!wanted()) return update(session, ids);
      say(updateFailedLine(null));
    }
  };

  // `again` makes another source like `source`: with it a server load is kept current afterwards (`refreshBehind`).
  const load = (source: LineupSource, again?: () => LineupSource) => {
    const mine = ++loadId.current;
    // Setup is done: a picker opened later has no step line (Fire: a new route, `firstRun` false).
    setFirstRun(false);
    // This load is still wanted (mounted, not replaced); `current` also says it has not been given up by the watchdog, which takes effect at
    // once, so whatever the load settles afterwards is ignored.
    let gaveUp = false;
    const alive = () => mounted.current && loadId.current === mine;
    const current = () => alive() && !gaveUp;
    // Loads the same source again, for a failed screen: a server load with a session still held.
    const retryOf = (): (() => void) | undefined =>
      source.kind === "server" ? () => load(source, again) : undefined;
    // A server library read for the first time is Fire's first-sync screen; any other load keeps the plain line.
    const firstSync = source.kind === "server";
    setScreen({ kind: "loading", progress: null, firstSync });
    trace("load:start", source.kind);
    // A load that has not ended by `LOAD_WATCHDOG_MS` is given up: whatever it settles later is ignored and the screen says so, with Retry.
    stopWatchdog();
    const timer = setTimeout(() => {
      if (!current()) return;
      gaveUp = true;
      trace("load:failed", "timeout");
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
          if (sessionLost(result.error)) service.signOut();
          // A first sync says it in Fire's error table: a sentence and a details line.
          const copy = firstSync ? copyFor(result.error) : null;
          setScreen({
            kind: "failed",
            message: copy?.message ?? errorText(result.error),
            details: copy?.details,
            source: source.kind,
            firstSync,
            // A refused or foreign token signs out: nothing to retry with.
            retry: sessionLost(result.error) ? undefined : retryOf(),
          });
          return;
        }
        trace("load:done", undefined, result.value.channels.length);
        // A stored selection with none of its libraries left on the server loads nothing, and a server that lists no library at
        // all has nothing to build from (whatever was asked): say so, never show an empty guide as if it were the lineup.
        const nothing = nothingBuilt(result.value.counts);
        if (nothing !== null && source.kind === "server") {
          setScreen({
            kind: "selectionGone",
            noneListed: nothing === "noneListed",
          });
          return;
        }
        const shown: Screen = {
          kind: "channels",
          run: result.value,
          view: "live",
        };
        // Fire's first sync ends with Stan's cheer, then live TV; with no channel on the air there is nothing to cheer.
        const cheers = firstSync && firstChannel(result.value.days) !== null;
        setScreen(cheers ? { kind: "cheer", then: shown } : shown);
        if (again !== undefined && source.kind === "server") {
          refreshBehind(null, again, result.value, alive);
        }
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
        if (current()) {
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
  const launch = (makeSource: () => LineupSource) => {
    const source = makeSource();
    const stored = source.loadStored;
    if (stored === undefined) {
      load(source, makeSource);
      return;
    }
    const mine = ++loadId.current;
    const still = () => mounted.current && loadId.current === mine;
    stopWatchdog();
    stored.call(source, loadArgsNow(undefined, still)).then(
      (run) => {
        if (!still()) return;
        if (run === null) {
          load(source, makeSource);
          return;
        }
        trace("launch", "stored", run.channels.length);
        setScreen({ kind: "channels", run, view: "live" });
        refreshBehind(source, makeSource, run, still);
      },
      () => {
        if (still()) load(source, makeSource);
      },
    );
  };

  // That fetch, and the channel edits made meanwhile (#715): `stale` holds what a later fetch may replace: the stored lineup and its
  // replans, which have the old library, and a lineup fetched while an edit was still planning (#796). An edit of one of them that lands
  // is stored (a failed one may be), so another fetch after it plans the new library with it. `fetched` is the last fetch's lineup,
  // `edits` counts the ended ones (a fetch is shown only if none ended while it ran) and `busy` keeps fetches one at a time.
  const behind = useRef<{
    readonly stale: WeakSet<LineupResult>;
    fetched: LineupResult | null;
    edits: number;
    // Edits' replans still out.
    replans: number;
    busy: boolean;
    // When the library in use was last read from the server; 0 until a launch from stored data has fetched.
    fetchedAt: number;
    // When a fetch behind live TV last ran and was refused.
    refusedAt: number;
    librariesChanged: boolean;
    readonly fetch: () => Promise<void>;
  } | null>(null);
  // An edit over the stored lineup has ended: the fetch running now is not shown, and another follows it.
  const editEnded = (state: NonNullable<typeof behind.current>) => {
    state.edits++;
    if (!state.busy) state.fetch();
  };
  // The fetch behind a launch from stored data. It stores the new lineup and library itself; here the result only replaces the lineup in
  // use. It never shows an error: offline, or any failure, keeps what plays (only a refused token signs out, as any load does). The swap
  // changes `run` under a live screen that keeps its key, so nothing is retuned: the programme on air plays on from the days it was
  // tuned with, and the new days are read where the screen already reads them, at the day boundary (`refreshDays` over `run.daysAt`).
  // Not swapped when the viewer has changed libraries meanwhile: what is stored is the new one. A panel over live TV does not stop
  // the swap; the Channels screen does, unless the fetch is an edit's.
  // With no `first` source the lineup shown was just read from the server, so nothing is fetched until it is old.
  const refreshBehind = (
    first: LineupSource | null,
    makeSource: () => LineupSource,
    shown: LineupResult,
    still: () => boolean,
  ) => {
    // A source that was cancelled holds no session, and one still to keep its library is not to be loaded again: one per fetch.
    let unused = first;
    // A live sign-out clears the session before the screen leaves, and `still` holds until then.
    const session = holder.current();
    const fetch = async () => {
      state.busy = true;
      // A library change still out decides whether this fetch is still wanted.
      await changingLibraries.current;
      const edits = state.edits;
      let cancelled = false;
      // Every fetch here reads the libraries chosen at launch: never stored over a newer choice.
      const wanted = () => {
        const is =
          still() && holder.current() === session && !state.librariesChanged;
        cancelled ||= !is;
        return is;
      };
      if (!wanted()) {
        state.busy = false;
        return;
      }
      const source = unused ?? makeSource();
      unused = null;
      try {
        const result = await loadFrom(source, undefined, wanted, true);
        if (!wanted()) return;
        if (result.kind === "failure") {
          trace("refresh:failed", result.error.kind.toLowerCase());
          if (result.error.kind === "ServerError") state.refusedAt = Date.now();
          if (sessionLost(result.error)) service.signOut();
          return;
        }
        // A fetch that built nothing. Every chosen library gone stops live TV for the card that says so, as Fire's (spec 26);
        // a server that lists none keeps the stored lineup playing.
        const nothing = nothingBuilt(result.value.counts);
        if (nothing !== null) {
          trace("refresh:failed", "empty");
          state.refusedAt = Date.now();
          const at = screenNow.current;
          if (
            nothing === "selectionGone" &&
            at.kind === "channels" &&
            at.view === "live"
          ) {
            setScreen({ kind: "selectionGone", noneListed: false });
          }
          return;
        }
        const playing = screenNow.current;
        const fresh =
          playing.kind === "channels" && session !== null
            ? await keptOverSync(playing.run, result.value, session, wanted)
            : result.value;
        if (!wanted()) return;
        state.fetched = fresh;
        state.fetchedAt = Date.now();
        const now = screenNow.current;
        // The libraries are back: live TV again, without the picker.
        if (now.kind === "selectionGone" && !now.noneListed) {
          setScreen({ kind: "channels", run: fresh, view: "live" });
          return;
        }
        if (
          // An edit that landed during this fetch is not surely in it: the next one has it.
          state.edits === edits &&
          now.kind === "channels" &&
          (now.view !== "manage" || edits > 0) &&
          state.stale.has(now.run)
        ) {
          // An edit still planning from the old lineup may fail with its change saved: this one is then fetched over too
          // (#796), and so is an edit made from it.
          if (state.replans > 0) state.stale.add(fresh);
          setScreen({
            ...now,
            run: fresh,
            liveKey: now.liveKey ?? String(now.run.nowMs),
          });
          trace("refresh:swapped", undefined, fresh.channels.length);
        } else {
          trace("refresh:kept");
        }
        setTimeout(() => {
          if (wanted()) source.afterShown?.(wanted).catch(() => undefined);
        }, 2000);
      } catch {
        trace("refresh:failed", "thrown");
      } finally {
        state.busy = false;
        // Cancelled by a library change that may yet fail: asked again once it has ended.
        if ((state.edits !== edits || cancelled) && still()) fetch();
      }
    };
    const state: NonNullable<typeof behind.current> = {
      stale: new WeakSet([shown]),
      fetched: null,
      edits: 0,
      replans: 0,
      busy: first !== null,
      fetchedAt: first === null ? Date.now() : 0,
      refusedAt: 0,
      librariesChanged: false,
      fetch,
    };
    behind.current = state;
    if (first !== null) setTimeout(fetch, REFRESH_DELAY_MS);
  };

  // Fire keeps the library current on each open and every 6 hours. Vega has no incremental pass, so the whole fetch behind
  // live TV runs again, and only once the library in use is that old.
  const refreshDue = useRef<(returned: boolean) => void>(() => undefined);
  refreshDue.current = (returned) => {
    const state = behind.current;
    const now = screenNow.current;
    // The gone-libraries card asks too: the libraries may be back.
    const gone = now.kind === "selectionGone" && !now.noneListed;
    if (state === null || state.busy || (now.kind !== "channels" && !gone)) {
      return;
    }
    if (Date.now() - state.fetchedAt < STAY_CURRENT_MS) return;
    // A fetch the server answered and that was refused would be read whole again for the same answer: as Fire, whose periodic
    // job is 6 hours apart, only a return asks sooner. A server that could not be reached is asked at each check.
    if (!returned && Date.now() - state.refusedAt < STAY_CURRENT_MS) return;
    // The lineup in use is the old one now, whatever made it.
    if (now.kind === "channels") state.stale.add(now.run);
    state.fetch();
  };
  const appState = useKeplerAppStateManager();
  useEffect(
    () =>
      watchStayCurrent(appState, (returned) => refreshDue.current(returned)),
    [appState],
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
  const leave = (
    kind: LineupKind,
    start: SetupStart = "serverScreen",
    accepted?: ServerAddress,
  ) => {
    stopWatchdog();
    signOutHeld.current = false;
    // Any sign-in still in flight is no longer wanted.
    service.abandonAttempts();
    // What the server answers is not shown here, as Fire's Switch user shows nothing (#872): only the live sign-out's question says it.
    if (leavingSignsOut(kind)) service.signOut();
    // After a sign-out the holder's own notice does this; with no session left to clear (an expired token already
    // signed out, demo data) nothing else would.
    loadId.current++;
    showNow({ kind: "signin", start, accepted });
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
      else retryRestore();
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
        onRetry={retryRestore}
        // Family Mode keeps the sign-in out of reach: a new session has no stored choice and lands on the gated picker for good.
        onChangeServer={lockOn ? null : changeServer}
      />
    );
  }

  // The launch line: the same frame as the unavailable screen, with no title above it (Fire's `LaunchScreen`).
  if (screen === RESTORING) return <LaunchChecking />;

  if (screen.kind === "signin") {
    return (
      <SetupFlow
        start={screen.start}
        accepted={screen.accepted}
        onFirstRun={setFirstRun}
        probe={(typed) => service.probe(typed)}
        remember={(typed) => {
          service.rememberProbed(typed);
        }}
        onSignIn={async (input) => {
          const outcome = await service.signIn(input);
          const session = holder.current();
          if (outcome.ok && session !== null) {
            typedName.current = { session, name: input.username };
          }
          return outcome;
        }}
        onLeave={() => service.abandonAttempts()}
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

  // The held session is the holder's. A screen that needs it with none held is the instant before the sign-out's own screen.
  const held = holder.current();
  if (
    held === null &&
    (screen.kind === "libraries" ||
      screen.kind === "signedIn" ||
      screen.kind === "selectionGone" ||
      screen.kind === "selectionUnreadable")
  ) {
    return <LaunchChecking />;
  }

  if (screen.kind === "libraries" && held !== null) {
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
        showStep={firstRun}
        kept={pickerKept}
        onFinished={(ids, collections) => {
          const again = () => serverSourceFor(held, ids, collections);
          load(again(), again);
        }}
        // A refused session: signed out (cleared), and sign-in says why (the Fire app routes back through launch).
        onSessionLost={refuse}
        onBack={() => setScreen({ kind: "signedIn" })}
      />
    );
  }

  if (screen.kind === "signedIn" && held !== null) {
    return (
      <SignedInScreen
        key={`${held.server.id.value}:${held.userId.value}`}
        serverName={held.server.name}
        userName={
          typedName.current?.session === held ? typedName.current.name : null
        }
        onContinue={() => setScreen({ kind: "libraries" })}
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
              leave("server", "launch", held.acknowledgement?.address);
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
    // The server's library names, for the guide and the Channels screen.
    const readLibraries =
      run.source === "server"
        ? async () => {
            const session = holder.current();
            if (session === null) return null;
            const read = await service.server.libraries(session);
            return read.kind === "failure" ? null : read.value;
          }
        : undefined;
    return (
      <>
        <LiveRoute
          readLibraries={readLibraries}
          lastChannels={services.lastChannels}
          cover={
            cheerCover !== null ? (
              <CheerCover at={cheerCover} onLift={() => setCheerCover(null)} />
            ) : null
          }
          onPicture={() => setCheerCover(null)}
          key={`${screen.liveKey ?? String(run.nowMs)}:${screen.startChannel ?? ""}`}
          onChannels={(about, playing) => {
            // The Channels screen lists every channel: switched off while Family Mode is on.
            if (lockOnRef.current) return;
            setScreen({ ...live, view: "manage", about, playing });
          }}
          channelsSlot={
            live.view === "manage" ? (
              <ChannelsRoute
                run={run}
                libraries={readLibraries}
                about={live.about}
                playing={live.playing}
                leaveRef={leaveChannels}
                store={choicesKeeperFor(run, holder)}
                mustStore={run.source === "server"}
                // A replan runs behind the live screen, which keeps playing: when it lands the lineup is swapped in (no re-key), unless the
                // viewer has moved on from the lineup it was made from (Channels, still or again open, gets it too). The fetch behind the
                // launch is not the viewer moving on: an edit with nothing newer is shown over the lineup that fetch swapped in.
                onReplanning={(replanning, switchedOn) => {
                  // It also overtakes an update still out, which planned without the change.
                  newestBuild.current++;
                  const mine = ++newestReplan.current;
                  alsoChanging(replanning.catch(() => undefined));
                  const atStart = behind.current;
                  if (atStart !== null) {
                    atStart.replans++;
                    const over = () => {
                      atStart.replans--;
                    };
                    replanning.then(over, over);
                  }
                  replanning.then(
                    (fresh) => {
                      const state = behind.current;
                      const stale = state?.stale.has(run) === true;
                      if (stale) state.stale.add(fresh);
                      const takes = (now: Screen) =>
                        now.kind === "channels" &&
                        (now.run === run ||
                          (rebuilt.current === null &&
                            newestReplan.current === mine &&
                            stale &&
                            state.fetched === now.run));
                      // Told only of a lineup that is put up.
                      if (takes(screenNow.current)) {
                        const line = readyLine(fresh, switchedOn);
                        if (line !== null) setLiveNotice(line);
                      }
                      setScreen((now) =>
                        now.kind === "channels" && takes(now)
                          ? {
                              ...now,
                              run: fresh,
                              liveKey: now.liveKey ?? String(run.nowMs),
                            }
                          : now,
                      );
                      if (stale) editEnded(state);
                    },
                    (error: unknown) => {
                      // A later replan took its place, and tells of its own end.
                      if (isStepsCancelled(error)) return;
                      // What it changed may be saved all the same, and a fetch kept off the screen is not put up later:
                      // fetched again, as after a replan that lands (#783).
                      const state = behind.current;
                      if (state?.stale.has(run) !== true) return;
                      editEnded(state);
                    },
                  );
                }}
                onDone={(next, watch) => {
                  // The live screen under it stays as it is (the same key) unless a change asks for a new one; Watch alone tunes it in place.
                  const tuneTo = (number: number | null) =>
                    number === null ? undefined : { tune: { number } };
                  setScreen((now) =>
                    // Nothing new from the screen: what is under it stays, a reset's or a fetch's lineup included.
                    next === run
                      ? now.kind === "channels"
                        ? {
                            ...now,
                            view: "live",
                            // The number is the old lineup's: the same channel may have another in the one now up.
                            ...(watch !== null &&
                              tuneTo(
                                now.run === run
                                  ? watch
                                  : renumbered(run, now.run, watch),
                              )),
                          }
                        : now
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
          // Each closes as with Back: a library change still out goes on, and Channels and About plan their saved changes.
          onCloseSlot={
            live.view === "libraries"
              ? () => leaveLibraries(live)
              : live.view === "manage"
                ? () => leaveChannels.current?.()
                : undefined
          }
          onLibraries={
            run.source === "server" ? () => changeLibraries(run) : undefined
          }
          onUpdate={
            run.source === "server" ? () => updateLibrary(run) : undefined
          }
          updateLine={
            updateStatus !== null && updateStatus.session === signedIn
              ? updateStatus.line
              : null
          }
          startChannel={screen.startChannel ?? null}
          tuneRequest={screen.tune}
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
            <Text style={styles.text} aria-live="polite">
              {liveNotice}
            </Text>
          </View>
        )}
      </>
    );
  }

  if (screen.kind === "selectionGone" && held !== null) {
    return (
      <SelectionMessage
        kind={screen.noneListed ? "noneListed" : "gone"}
        serverName={held.server.name}
        onRetry={() => setScreen({ kind: "libraries" })}
        onBack={() => leave("server")}
      />
    );
  }

  if (screen.kind === "selectionUnreadable" && held !== null) {
    return (
      <SelectionMessage
        kind="unreadable"
        serverName={held.server.name}
        onRetry={() => readSelection(held)}
        onBack={() => leave("server")}
      />
    );
  }

  if (screen.kind === "cheer") {
    const cheer = screen;
    return (
      <FirstSyncScreen
        progress={null}
        cheering
        onCheered={(cheered) => {
          // Only if nothing has moved the screen on since (sign-out, Back).
          if (screenNow.current !== cheer) return;
          setScreen(cheer.then);
          setCheerCover(cheer.then.kind === "channels" ? cheered : null);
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
    // Only for a run with no stored lineup to write: one that can write it resets through the plan.
    forget: () =>
      forgetViewerState(
        () => CHOICES_STORE.forget(server, user),
        deviceLineups(),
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
    number: { color: c.highlight, fontSize: 28, width: 90 },
    name: { color: c.textPrimary, fontSize: 28, flex: 1 },
    // The buttons of a screen that offers a choice, side by side as the Fire's are.
    actions: { flexDirection: "row", columnGap: 24, alignItems: "flex-start" },
    playing: { color: c.textSecondary, fontSize: 26, width: 360 },
  });
