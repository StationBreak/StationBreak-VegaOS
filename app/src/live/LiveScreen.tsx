import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { addBackListener, unlessOpening } from "../stan/openingGate";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import { Text } from "../layout/Text";
import { errorClass, trace, traceFields } from "../debugTrace";
import { monotonicMs } from "../input/quietGate";
import {
  useKeplerAppStateManager,
  useTVEventHandler,
} from "@amazon-devices/react-native-kepler";
import {
  KeplerCaptionsView,
  KeplerVideoSurfaceView,
  type VideoPlayer,
} from "@amazon-devices/react-native-w3cmedia";
import { trackPickers, type TrackPickerChoice } from "@stationbreak/core";
import { PAUSE_HOLD_MS, SLATE_HOLD_MS } from "./liveTimings";
import { Guide } from "../guide/Guide";
import type { ReadLibraries } from "../channels/useNamedLibrary";
import { MovedNote } from "../guide/MovedNote";
import { useMovedNote } from "../guide/movedNote";
import { LiveReporting } from "./report/liveReporting";
import type { PlaybackReporter } from "./report/playbackReporter";
import {
  currentDays,
  daysStale,
  earliestEnd,
  nextBoundary,
  type LineupResult,
} from "../data";
import { LOAD_BUDGET_MS, warmLayouts } from "../data/plan";
import { yieldNow } from "../data/yieldNow";
import { isStepsCancelled } from "@stationbreak/core";
import { FlipSettler } from "./flipSettler";
import { ChannelHistory, recallTarget } from "./channelHistory";
import type { LastChannelKeeper } from "./lastChannel";
import { openChannelFor, type SavedChannel } from "./lastChannelCodec";
import { HeldFlip } from "./heldFlip";
import { dayEndMs } from "./guideDays";
import { backFromLive } from "./liveBack";
import {
  itemsOf,
  focusedOf,
  moveFocus,
  movePicker,
  openPicker,
  pickedRow,
  rowViewOf,
  switchOf,
  type ChipKey,
  type RowKey,
  type RowState,
} from "./actionsRow";
import {
  commitTyped,
  DIGIT_COMMIT_MS,
  DIGIT_ENTRY,
  DIGIT_REPEAT_WINDOW_MS,
  NO_SUCH_CHANNEL_MS,
  typeDigit,
  type Typed,
} from "./digitEntry";
import {
  digitOf,
  eventWordOf,
  GUIDE_KEY,
  pausedKeyOf,
  pictureKeyOf,
  type PictureKey,
} from "./liveKeys";
import { useSafeInsets } from "../layout/ScreenFitContext";
import { pictureRect } from "../layout/pictureRect";
import { useGuideColors } from "../layout/GuideThemeContext";
import { useChannelChange } from "../layout/ChannelChangeContext";
import { GUIDE_COLORS } from "../layout/guideTheme";
import { dpFor } from "../layout/designScale";
import { SET_COLORS } from "../layout/setTheme";
import { SET_TABULAR, setFontFor } from "../layout/setType";
import { useScaledStyles } from "../layout/useScaledStyles";
import { ChromeRim, chromeSurface } from "./chromeSurface";
import { InfoPanel, type OverviewStep } from "./InfoPanel";
import { oneLine } from "./oneLine";
import { SettingsSheet } from "./SettingsSheet";
import { KidsPinPad } from "../kids/KidsPinPad";
import type { LoadDetails } from "../guide/useItemDetails";
import type { GuideLogos } from "../guide/guideLogos";
import type { PinPadHost } from "../kids/useFamilyMode";
import type { FamilyIntent, FamilyView } from "./settingsSheet";
import { useLiveCrash } from "./liveRecovery";
import { pictureLeadOf } from "./pictureLead";
import { keptReturn, type KeptPlace } from "./keptPlace";
import { StationCard } from "./StationCard";
import {
  NO_CHANNELS_SPEC,
  GONE_SPEC,
  nowOnSpec,
  offAirSpec,
  STARTING_SPEC,
  TROUBLE_SPEC,
  tuningSpec,
  type Returns,
  type StationSpec,
} from "./stationCards";
import { StaticNoise } from "./StaticNoise";
import { SignOutQuestion, type SignOutStart } from "./SignOutQuestion";
import {
  ACTIONS_MS,
  BANNER_MS,
  snowLeftMs,
  BANNER_SERIES_TITLE,
  BANNER_TIME_LINE,
  BANNER_SLOT_LIKE_FIRE,
  NOW_BANNER_AT_BLOCK_START,
  CLOCK_TICK_MS,
  DESCRIBE_TIMEOUT_MS,
  PLAY_TIMEOUT_MS,
  COLD_PLAY_TIMEOUT_MS,
  claimColdPlay,
  SETTLE_MS,
  LAST_CHANNEL_READ_MS,
  HOLD_EARLY_FLIPS,
  FIRST_VISIT_GUIDE,
  MAX_HELD_FLIPS,
  PREPARE_DAYS_DELAY_MS,
  WARM_LAYOUTS_DELAY_MS,
  PRE_RESOLVE_LEAD_MS,
  LOOK_AGAIN_SLACK_MS,
  PRE_RESOLVE_SLACK_MS,
  FLIP_REPEAT_DELAY_MS,
  FLIP_REPEAT_EVERY_MS,
  FLIP_RELEASE_FALLBACK_MS,
} from "./liveTimings";
import {
  afterDeadItem,
  driftAfterMoveOn,
  driftClears,
  nextFillIn,
  pieceFailed,
  startFillIn,
  type FillInState,
} from "./deadItem";
import type { CanonicalId } from "@stationbreak/core";
import { standIns, type StandInPiece } from "./standIns";
import {
  afterBlock,
  dayOfChannel,
  firstChannel,
  flipOrder,
  msUntilBlockEnd,
  onAirAt,
  stepChannel,
  type OnAir,
} from "./onAir";
import type { DescribeOptions, PlaybackSource } from "./playbackSource";
import {
  FallbackPolicy,
  type FallbackAttempt,
  type FallbackTrigger,
} from "./fallbackPolicy";
import { PlayerController } from "./player/playerController";
import {
  clearMediaControlTarget,
  setMediaControlTarget,
  w3cPlatform,
} from "./player/w3cPlatform";
import {
  CommandGate,
  LiveMediaControlHandler,
  type LiveCommand,
} from "./player/liveMediaControls";
import { TransportMath } from "./transport/transportMath";
import { LiveTransport, type TransportAction } from "./transport/liveTransport";
import { AudioFocusPolicy } from "./audioFocus";
import { BackgroundGate } from "./backgroundGate";
import type { ChooseOutcome, TrackChooser } from "./liveTrackChoice";
import type { Chosen } from "./playbackSource";
import { watchBackground } from "./watchBackground";
import { ChannelFloors } from "@stationbreak/core";
import { StarterCatalog } from "@stationbreak/core";
import { Ceilings } from "@stationbreak/core";
import type { ChannelDay, LineupChannel } from "@stationbreak/core";
import { kidsAllowsChannel, kidsLockActive } from "@stationbreak/core";
import type { KidsLockState } from "@stationbreak/core";
import { displayTitle } from "../guide/guideModel";
import { bannerMeta } from "./bannerText";
import {
  labelAtPicture,
  nextProgram,
  showsProgress,
  type BannerLabel,
  type NextProgram,
} from "./bannerLabel";
import { TransportStrip } from "./TransportStrip";
import { TuneBanner } from "./TuneBanner";
import { proLockedIds } from "../kids/proGate";
import { markKeyOfChannel } from "../marks/markKey";
import { episodeLine } from "../guide/guideDetails";

/** A remote key event as `useTVEventHandler` hands it over. */
type RemoteKeyEvent = Parameters<Parameters<typeof useTVEventHandler>[0]>[0];

// The live screen (issue #9): the current channel's programme full screen, the channel banner for 4 s after a tune, and
// the guide over the picture. Keys (spec 17, decision P1): Back from the picture opens the guide; Back in the guide
// leaves live TV (the guide's own first Back returns to the playing channel). Up/Down and Channel Up/Down flip, with a
// 400 ms settle before the player is retuned. Select in the guide on a programme airing now tunes it and closes the
// guide. Play/Pause pauses and resumes the picture, and Back 10 s and Ahead 30 s step it (spec 20): the transport holds
// what is behind, and its line shows while the viewer is behind or paused.
//
// Player errors show fixed text on a neutral card: never a URL or text the server or the platform said. The player is
// stopped and released when the screen unmounts (sign-out, leaving, Fast Refresh), whatever it was doing.

export interface LiveScreenProps {
  readonly run: LineupResult;
  /** Called when live TV stops standing by (a picture, or a card that says why not): lifts the cheer held over it (`CheerCover`). */
  readonly onPicture?: () => void;
  /**
   * Family Mode's state for the Settings sheet's Family Mode group, and what its keys ask of the app (turning it on, a cap, the PIN pad:
   * the lock's part). Absent (no lock yet): the sheet has no such group.
   */
  readonly family?: FamilyView;
  readonly onFamily?: (intent: FamilyIntent) => void;
  /** The Family Mode PIN pad the sheet's keys open: drawn over the sheet while `request` is set. */
  readonly pinPad?: PinPadHost;
  /** The guide's details panel asks the server about the programme the focus rests on; absent for the demo data. */
  readonly loadDetails?: LoadDetails;
  /** The logos the details panel draws as the programme's title; absent with `loadDetails`. */
  readonly logos?: GuideLogos;
  /**
   * Family Mode, the Fire's Kids Mode (#403): required, so every caller chooses. `null` is no lock. A state is asked about the channel
   * actually picked (`kidsAllowsChannel`, its own floor): a channel under its band's floor, above the cap, or any channel while `offAir`,
   * is not in the days the screen reads, so it is not flipped to, tuned, looked ahead or shown; one that is playing when the lock
   * changes is stopped and its source released. While the stored lock is unread the caller passes an enabled state, never `null`.
   */
  readonly kidsLock: KidsLockState | null;
  readonly playback: PlaybackSource;
  /** Leaves live TV: exits the app. It must not sign out; the session is only ended by an explicit sign-out or an expiry. */
  readonly onExit: () => void;
  /**
   * The guide's menu row, Sign out: ends the session and, when it answers `true`, returns to sign-in (the host leaves). The player is released
   * first. `false`: the server could not be told; the question says so and Select or Back then calls `onSignedOut`.
   */
  readonly onSignOut?: () => Promise<boolean>;
  /** Select or Back on the question's not-told step: the host leaves for sign-in. */
  readonly onSignedOut?: () => void;
  /** The signed-in server's name (as the libraries screen shows it, never its address), for the sign-out question's "Signed in to" line. */
  readonly serverName?: string | null;
  /** The Settings sheet's Libraries row: opens the library picker, which replaces this screen (live TV re-tunes on return; a server lineup only; absent, the sheet has no such row). */
  readonly onLibraries?: () => void;
  /** Reads the server's library names, for the guide; absent without a server. */
  readonly readLibraries?: ReadLibraries;
  /** The Settings sheet's Update library row (with Libraries, a server lineup only): rebuilds the lineup from the server for the stored choice. */
  readonly onUpdate?: () => void;
  /** The line under that row: updating, when it updated, or why it did not. */
  readonly updateLine?: string | null;
  /**
   * The guide's menu row, Channels: opens channel management (#89), with the number of the channel on. With `about`, the guide's About
   * entry: on that channel only (#504).
   */
  readonly onChannels?: (about?: string, playing?: number) => void;
  /**
   * The Channels screen, drawn over the guide while it is open (Fire keeps the live picture in the guide's hole under it). The picture stays
   * where it is in the hole and the guide takes no keys; the slot is the screen, which reads its own.
   */
  readonly channelsSlot?: React.ReactNode;
  /**
   * Closes `channelsSlot` when the app goes to the background (Fire `CloseGuideOnPause`), and the guide closes with it. Absent: what is
   * in the slot cannot be closed from outside without dropping a change (Channels, its About sheet), so it and the guide stay.
   */
  readonly onCloseSlot?: () => void;
  /** The channel number to tune first (Watch on the Channels screen); absent or not on the air, the saved channel, else the first. */
  readonly startChannel?: number | null;
  /** Watch on the Channels screen: each new object tunes its channel in place, as a pick in the guide does (#729). */
  readonly tuneRequest?: { readonly number: number };
  /**
   * The last channel watched, kept for the next launch (F1.4 S1.4.2): read once when the screen opens on no chosen channel,
   * written when a different channel is tuned. Null or absent: nothing is read or written (demo data, or ids the store has
   * no key for).
   */
  readonly lastChannel?: LastChannelKeeper | null;
  /** Debug builds: the timings screen. */
  readonly onDebugResults?: () => void;
  /** Debug builds: says the picture is the local test stream, not the item on the schedule. */
  readonly testStream?: boolean;
  /** A test seam for `NOW_BANNER_AT_BLOCK_START`: absent, the constant. */
  readonly nowBannerAtBlockStart?: boolean;
  /** A test seam for `HOLD_EARLY_FLIPS`: absent, the constant. */
  readonly holdEarlyFlips?: boolean;
  /** A test seam for `GUIDE_KEY`: absent, the constant. */
  readonly guideKey?: boolean;
  /** A test seam for `FIRST_VISIT_GUIDE`: absent, the constant. */
  readonly firstVisitGuide?: boolean;
  /** A test seam for `REUSE_PLAYER_ACROSS_TUNES`: absent, the constant. */
  readonly reusePlayerAcrossTunes?: boolean;
  /** A test seam for `ONE_WAY_PLAY_PAUSE`: absent, the constant. */
  readonly oneWayPlayPause?: boolean;
  /** A test seam for `BANNER_SERIES_TITLE`: absent, the constant. */
  readonly bannerSeriesTitle?: boolean;
  /** A test seam for `BANNER_TIME_LINE`: absent, the constant. */
  readonly bannerTimeLine?: boolean;
  /** A test seam for `BANNER_SLOT_LIKE_FIRE`: absent, the constant. */
  readonly bannerSlotLikeFire?: boolean;
  /** Playback reporting to the signed-in server (ADR-0018); null or absent reports nothing. */
  readonly reporter?: PlaybackReporter | null;
  /**
   * Filled with what the picker UI calls (#88): what plays now, and choosing a picker row. Null while the screen is not
   * mounted. Absent: nothing is offered.
   */
  readonly trackChooser?: { current: TrackChooser | null };
}

/** How long a sign-out waits for the final playback report before going ahead without it. */
const SIGN_OUT_REPORT_LIMIT_MS = 2000;

// A block's one retry is kept under this.
const blockKey = (air: ProgramAir): string =>
  `${air.channel}:${air.blockStartMs}`;

type Status =
  | { readonly kind: "loading" }
  | { readonly kind: "playing" }
  | {
      readonly kind: "card";
      readonly text: string;
      /** What a screen reader says instead of `text`, when it differs. */
      readonly spoken?: string;
      /**
       * The Fire's station card for it (Stan, headline, status, detail), full screen, or in the picture's corner while the guide is up;
       * none for a card the Fire has no screen for.
       */
      readonly station?: StationSpec;
      /** A station card's own banner (Fire `CardBanner`: what comes next, else the channel), drawn for as long as the card is. */
      readonly banner?: Banner | null;
    };

const CARD_TEXT = {
  none: "Playback isn't available for this channel yet.",
  audioLost: "Another app took the sound. Pick a channel to tune again.",
  // DRAFT copy for Phil: no Fire equivalent (in Fire a channel the lock refuses is not in the lineup at all).
  locked: "Not available in Family Mode.",
} as const;

// A tune that is dead (a failed play with no retry left, a timeout, a stream that could not be described): the Fire's
// "Technical difficulties" screen (`difficultiesSpec`, drawn by `StationCard`). After the slate's hold (`afterDeadItem`) the screen
// does what the Fire does: with 30 minutes or less left it moves on to the next show from its start (the clock then runs ahead, `driftRef`),
// else it plays stand-ins until the block ends (`fillStep`), and holds the ident card after two failures.
const stationCard = (station: StationSpec): Status => ({
  kind: "card",
  text: station.status,
  station,
});

const TROUBLE = stationCard(TROUBLE_SPEC);
const GONE = stationCard(GONE_SPEC);
const NO_CHANNELS = stationCard(NO_CHANNELS_SPEC);

interface Banner {
  readonly channel: number;
  readonly name: string;
  readonly title: string | null;
  /** The episode's own title and numbers, under the series name used as the title (`BANNER_SERIES_TITLE`); null for anything else. */
  readonly episode: string | null;
  /** See `TuneBannerData.filmYear`. */
  readonly filmYear?: true;
  /** The slot and the minutes left of a programme (`BANNER_TIME_LINE`); null for a slate or off air. */
  readonly meta: string | null;
  /** The channel's mark key, and the programme's slot (null for a slate or off air), for the banner's mark and progress line. */
  readonly markKey: string | null;
  readonly startMs: number | null;
  readonly endMs: number | null;
  /** What the banner says about its show (Fire `BannerLabel`); null for a slate with nothing coming up, or off air. */
  readonly label: BannerLabel | null;
  /** The programme that follows, for the "Next" line; null when none is named. */
  readonly next: NextProgram | null;
  /** The Select banner's buttons and chips: the focus, and the picker open over a chip; null for a banner without them. */
  readonly row: RowState | null;
}

/** A block of a programme, the only kind of air the transport runs on. */
type ProgramAir = Extract<OnAir, { kind: "program" }>;

/** A player and the views it draws on. */
interface Screen {
  readonly key: number;
  readonly player: PlayerController<VideoPlayer>;
}

/** `statusCode` while a picture is up. */
const PICTURE_UP = 1;

/** `playerToken` for a held player kept up only for its frozen frame (#821): it is no tune's. */
const KEPT_FOR_FRAME = -2;

/** How often the transport is ticked: a step that fell due to settle, and the catch-up at a block's end. */
const TRANSPORT_TICK_MS = 500;

const realTimers = {
  set: (callback: () => void, ms: number): unknown => setTimeout(callback, ms),
  clear: (handle: unknown): void =>
    clearTimeout(handle as ReturnType<typeof setTimeout>),
};

// Required only under the literal __DEV__, so a release bundle holds none of the marker (releaseBundle.test.ts).
const DebugMarker = __DEV__
  ? (require("./DebugMarker") as typeof import("./DebugMarker")).DebugMarker
  : null;

export function LiveScreen(props: LiveScreenProps) {
  // The channel banner keeps to the safe area of the viewer's screen fit (S3b).
  const insets = useSafeInsets();
  const overlay = useScaledStyles(overlayStylesFor);
  const { width: screenWidth } = useWindowDimensions();
  const groundColor = useGuideColors().page;
  const { style: changeStyle } = useChannelChange();
  // The static's tiles could not be decoded on this device: the stand-by card stands in for the rest of the run.
  const [noiseFailed, setNoiseFailed] = useState(false);
  const bannerFit = useMemo(
    () => ({ left: insets.left, right: insets.right, bottom: insets.bottom }),
    [insets],
  );
  const {
    run,
    family,
    onFamily,
    pinPad,
    loadDetails,
    logos,
    kidsLock,
    playback,
    onExit,
    onSignOut,
    onSignedOut,
    serverName,
    onLibraries,
    onUpdate,
    updateLine,
    onChannels,
    channelsSlot,
    onDebugResults,
    testStream,
    trackChooser,
  } = props;
  const { describe } = run;
  // Today's days as built, replaced by the days for the moment once the planned day is over (`refreshDays`). `days` is what the screen
  // reads: these without the channels the Kids Mode lock refuses.
  const [rawDays, setRawDays] = useState(run.days);
  const rawDaysRef = useRef(rawDays);
  // The run as it is now, for callbacks made once (the background gate).
  const runRef = useRef(run);
  runRef.current = run;
  // The lock the callbacks and effects read: the COMMITTED one, set in a layout effect and not while rendering (a render React throws away
  // must not leave a looser lock in it). What a render derives (`days`, `nextDays`) reads the prop itself.
  const kidsLockRef = useRef(kidsLock);
  useLayoutEffect(() => {
    kidsLockRef.current = kidsLock;
  }, [kidsLock]);
  // Asks the lock about the programme on air and holds if it is refused; true when it held. Set once `holdForLock` exists.
  const checkLockRef = useRef<() => boolean>(() => false);
  // The channel's floor (`ChannelFloors.of`), read as the lineup's own ceilings do (`Ceilings.of`, with its `catalogVersion`: an old
  // lineup's custom channels in the young bands are held to PG), never from the built-in catalog alone. Made when first asked.
  // Keyed on the run, so another lineup (another `catalogVersion`) never reads the last one's ceilings.
  const ceilingsOf = useMemo(() => {
    let made: Ceilings | null = null;
    return () =>
      (made ??= new Ceilings(StarterCatalog, run.lineup.catalogVersion));
  }, [run]);
  const floorOf = useCallback(
    (channel: LineupChannel) =>
      ChannelFloors.of(channel, StarterCatalog, (c) => ceilingsOf().of(c)),
    [ceilingsOf],
  );
  // The custom channels locked without Pro (Fire `ProLock.kt`): kept in the lineup, never shown or tuned.
  const proLocked = useMemo<ReadonlySet<string>>(
    () => proLockedIds(run.lineup),
    [run],
  );
  // Whether `lock` lets `channel` (the one actually picked) be shown; `undefined` is a channel that is not there.
  const allowedUnder = useCallback(
    (lock: KidsLockState | null, channel: LineupChannel | undefined) =>
      !(channel !== undefined && proLocked.has(channel.id.value)) &&
      (lock === null || kidsAllowsChannel(lock, channel, floorOf)),
    [floorOf, proLocked],
  );
  // Nothing to refuse: no lock and no locked channel, so the days are read as they are.
  const unfiltered = useCallback(
    (lock: KidsLockState | null) => lock === null && proLocked.size === 0,
    [proLocked],
  );
  // The same under the committed lock, for callbacks and effects.
  const channelAllowed = useCallback(
    (channel: LineupChannel | undefined) =>
      allowedUnder(kidsLockRef.current, channel),
    [allowedUnder],
  );
  const visibleOf = useCallback(
    (all: LineupResult["days"]) =>
      unfiltered(kidsLockRef.current)
        ? all
        : all.filter((d) => channelAllowed(d.channel)),
    [channelAllowed, unfiltered],
  );
  const days = useMemo(
    () =>
      unfiltered(kidsLock)
        ? rawDays
        : rawDays.filter((d) => allowedUnder(kidsLock, d.channel)),
    [rawDays, kidsLock, allowedUnder, unfiltered],
  );
  // Whether a first picture has played: the next days are not built before there is one.
  const [hasPlayed, setHasPlayed] = useState(false);
  const debugBuild = onDebugResults !== undefined;

  const [channel, setChannel] = useState<number | null>(null);
  const [banner, setBanner] = useState<Banner | null>(null);
  // The banner as the last render drew it, for the key handler (it reads the row's state, never the picture's).
  const bannerRef = useRef<Banner | null>(null);
  bannerRef.current = banner;
  // True while a channel change's banner waits for its picture (or a card) to start its linger.
  const bannerWaiting = useRef(false);
  // A channel number being typed (a Vega addition, `DIGIT_ENTRY`): what was typed, whether it is no channel, and the name of the channel it is.
  const [entry, setEntry] = useState<{
    readonly text: string;
    readonly unknown: boolean;
    readonly name: string | null;
  } | null>(null);
  const typed = useRef("");
  // The digit keys that are down and when each was last pressed (a digit's own state: it shares nothing with the held flip's keyDown).
  const digitsDown = useRef(new Map<string, number>());
  const entryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [status, setStatus] = useState<Status>({ kind: "loading" });
  const standingBy = status.kind === "loading";
  const { onPicture } = props;
  useEffect(() => {
    if (!standingBy) onPicture?.();
  }, [standingBy, onPicture]);
  // The channel the stand-by card names (Fire `Tuning(banner.number)`); null before the first tune (Fire `Starting`).
  const [tuningChannel, setTuningChannel] = useState<number | null>(null);
  // Debug builds only: the screen's own fields for the periodic `live:tick` line, and the stamps for the first-frame line.
  const statusCode = useRef(0);
  statusCode.current =
    status.kind === "loading" ? 0 : status.kind === "playing" ? PICTURE_UP : 2;
  // When the last flip key went down, and when the tune that followed was asked for (`flip:first-frame`).
  const keyAt = useRef(0);
  const tuneAskAt = useRef(0);
  // The press-to-ask time of the tune a settled flip is making (set only around that tune call), and of the tune now playing.
  const pendingKk = useRef(-1);
  const tuneKk = useRef(-1);
  const [guideOpen, setGuideOpen] = useState(false);
  // The first visit's guide carries Fire's welcome note; any other opening, and every close, clears it.
  const [firstVisitNote, setFirstVisitNote] = useState(false);
  // The guide's state as the media commands see it: they follow the keys, which the guide takes while it is open.
  const guideOpenRef = useRef(false);
  guideOpenRef.current = guideOpen;
  // The overlays over the guide: the sign-out question and the Settings sheet (their state is below), each with the door the remote's presses
  // go through, and whether that door takes presses yet: it opens a turn after the overlay did, so the press that opened it (delivered to
  // the other listeners of the same event) never answers it.
  const questionKeys = useRef<((eventType: string) => void) | null>(null);
  const settingsKeys = useRef<((eventType: string) => void) | null>(null);
  // The PIN pad's door for the remote's presses: set while the pad is up.
  const padKeys = useRef<((eventType: string) => void) | null>(null);
  // The moved-channels note's door.
  const movedKeys = useRef<((eventType: string) => void) | null>(null);
  // Whether any key from the pad's time is held: with `padKeysDown`, the key traces of exactly those keys stay off after the pad closes, each until it comes up.
  const padTraceHold = useRef(false);
  // The keys that went down while the pad was up and have not come up: their releases (and repeats) are the PIN's too, even after the pad closes.
  const padKeysDown = useRef(new Set<string>());
  // Ends the hold: nothing from the pad's time is still down (the guide closed, or the app went away, with a key down: its release may never come).
  const clearPadHold = () => {
    // The pad still up (the app went to the background with it open): its keys are still the PIN's, so the held set stays.
    if (padKeys.current !== null) return;
    padTraceHold.current = false;
    padKeysDown.current.clear();
  };
  // Whether the key in hand is a PIN's (set for each event): everything that traces a key reads it, `handleKey`'s traces included.
  // Known limit (debug builds only): `applyTyped`'s and `tune`'s traces are not behind it. A repeat of a still-held PIN digit that lands after the
  // Guide key closed the guide and before the effect that ends the hold runs would type a channel number and trace it (`digit:entry`, and
  // `tune:same` with the channel number, so at most one digit of it). The Guide key cannot do this while the sheet is open.
  const keyQuiet = useRef(false);
  const doorArmed = useRef({
    question: true,
    sheet: true,
    pad: true,
    moved: true,
  });
  const overlayUp = useRef(false);
  const pausedKeys = useRef(new Map<string, PictureKey>());
  const armTimers = useRef(new Set<ReturnType<typeof setTimeout>>());
  const armDoor = useCallback(
    (which: "question" | "sheet" | "pad" | "moved") => {
      doorArmed.current[which] = false;
      const timer = setTimeout(() => {
        armTimers.current.delete(timer);
        doorArmed.current[which] = true;
      }, 0);
      armTimers.current.add(timer);
    },
    [],
  );
  // The arming timers do not outlive the screen.
  useEffect(() => {
    const timers = armTimers.current;
    return () => {
      for (const timer of timers) clearTimeout(timer);
      timers.clear();
    };
  }, []);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [transportLine, setTransportLine] = useState("");
  // Whether the strip's time is still running, read with its words: a change here redraws even when the words were already "".
  const [stripUp, setStripUp] = useState(false);

  // What the callbacks below read, so they stay the same functions across renders.
  const latest = useRef({ days, playback, describe, channel });
  latest.current = { ...latest.current, playback, describe, channel };
  // The days (derived from the lock) are committed like the lock is, not written while rendering.
  useLayoutEffect(() => {
    latest.current.days = days;
  }, [days]);
  const tuneToken = useRef(0);
  // A seek the transport made that has not landed yet: where it was aimed. Reported to the reporter when it lands: the
  // player's `seeked`, or a new player's picture (#87).
  const pendingSeek = useRef<number | null>(null);
  // A seek in place changes no status: this draws the strip again when it lands, so its spinner goes.
  const [, setSeekTick] = useState(0);
  // The tune of a track switch's describe: it seeks to the place the viewer is at, which is not the viewer's seek (Fire retunes there).
  const switchToken = useRef(0);
  // The token of the tune that started the player now playing: a player's failure is the current tune's only while it still
  // equals `tuneToken`.
  const playerToken = useRef(-1);
  const blockTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lookAheadTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const nextUpTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const armNextUpRef = useRef<
    (
      slate?: Extract<OnAir, { kind: "slate" }>,
      tomorrow?: readonly ChannelDay[],
    ) => void
  >(() => undefined);
  const wasBehind = useRef(false);
  // How far the sitting runs ahead of the clock after a dead programme was moved on from (Fire `Sitting.driftMs`), and the end of the days it
  // was started in: a drift that reaches it goes back to the clock (`driftClears`).
  const driftRef = useRef(0);
  const driftLimit = useRef(Number.POSITIVE_INFINITY);
  const vnow = useCallback(() => Date.now() + driftRef.current, []);
  // The stand-ins of a dead block (Fire `fillIn`): the dead air, the failures so far, the pieces laid, the tune token of the piece playing,
  // and the timer of its end. The dead hold's timer is `deadTimer`.
  const fill = useRef<{
    dead: ProgramAir;
    state: FillInState;
    pieces: StandInPiece[] | null;
    token: number;
    timer: ReturnType<typeof setTimeout> | null;
  } | null>(null);
  const deadTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The paused place kept while the app is away, and the one the screen was given back, until it is played or left.
  const keptRef = useRef<KeptPlace<NonNullable<typeof fill.current>> | null>(
    null,
  );
  const untended = useRef<KeptPlace | null>(null);
  const deadRef = useRef<() => void>(() => undefined);
  const fillStepRef = useRef<() => "end" | "ident" | "play" | "none">(
    () => "none",
  );
  const cancelDead = useCallback(() => {
    if (deadTimer.current !== null) clearTimeout(deadTimer.current);
    deadTimer.current = null;
    if (fill.current?.timer) clearTimeout(fill.current.timer);
    fill.current = null;
  }, []);
  // The tune whose first picture's drift was traced (`play:drift`), so a resume or a later `playing` does not trace it again.
  const driftTraced = useRef(0);
  const bannerTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // When the snow of a viewer's channel change began (Fire's `began` in `tuneAndShow`): the picture is shown `MIN_SNOW_MS` after it at the
  // soonest. Null for a straight cut.
  const snowFrom = useRef<number | null>(null);
  const snowTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The banner goes `BANNER_MS` from now (the Fire's `bannerLinger`, which runs from the picture of a tune).
  // The Select banner's buttons stay `ACTIONS_MS` after the last key (Fire's `actionsLinger`).
  const rowFocus = useRef<RowKey | null>(null);
  // A switch of audio, subtitles or version whose new stream is being described or has not played yet (Fire `Switching.kt`): the tune it
  // is, the place it re-tunes at, the chip it came from, its choice (kept when it plays, undone when it does not) and what `kept` waits
  // for. `phase` "back" is the previous choice tuned again after the new one did not play. At most one at a time.
  const switching = useRef<{
    token: number;
    readonly atMs: number;
    readonly chip: ChipKey;
    phase: "new" | "back";
    readonly chosen: Chosen;
    readonly settle: (kept: boolean) => void;
  } | null>(null);
  // Called where a tune fails: true when it was a switch's new choice and the previous one is tuned again instead; set below.
  const retreatRef = useRef<(token: number) => boolean>(() => false);
  // A seek in place that has not landed, and the way to make it again with a new player: the element's seek is not
  // proven on every stream, so one that shows nothing is described instead of ending on the trouble card.
  const seekingInPlace = useRef(false);
  // That seek is Go to live's: made again, it must go where live is by then, not where it was when asked.
  const goingLive = useRef(false);
  const seekAnewRef = useRef<(toMs: number) => void>(() => undefined);
  const crashRef = useRef(useLiveCrash());
  // Called when the picture of tune `token` plays: ends a switch that was waiting for it; set below.
  const landedRef = useRef<(token: number) => void>(() => undefined);
  // The details over the picture (Fire `LiveInfo`), with the words of the banner it was opened from. Any banner, and any
  // clearing of one, closes it (Fire: a new state from the sitting or a flip does).
  const [info, setInfo] = useState<{
    readonly banner: Banner;
    readonly itemId: string | null;
  } | null>(null);
  const infoRef = useRef(info);
  const overviewStep = useRef<OverviewStep | null>(null);
  const closeInfoRef = useRef<() => void>(() => undefined);
  const putInfo = useCallback((next: typeof info) => {
    infoRef.current = next;
    setInfo(next);
  }, []);
  const clearBanner = useCallback(() => {
    putInfo(null);
    rowFocus.current = null;
    setBanner(null);
  }, [putInfo]);
  // Drops `channel`'s banner, picker and all, when a card takes over from what it said; another channel's (a flip in hand) stays.
  const clearBannerOf = useCallback(
    (channel: number) => {
      if (bannerRef.current?.channel === channel) clearBanner();
    },
    [clearBanner],
  );
  const armBanner = useCallback(
    (ms = BANNER_MS) => {
      if (bannerTimer.current !== null) clearTimeout(bannerTimer.current);
      bannerWaiting.current = false;
      bannerTimer.current = setTimeout(clearBanner, ms);
    },
    [clearBanner],
  );
  // What shows the banner of a programme that started on its own, once its picture plays (every tune resets it).
  const bannerAtPlay = useRef<(() => void) | null>(null);
  // The banner of the tune on its way, until its picture: the guide's label says its words though the guide takes the banner down.
  const [onItsWay, setOnItsWay] = useState<Banner | null>(null);
  const airing = useRef<{ channel: number; blockStartMs: number } | null>(null);
  // The air the transport is on, for a seek that replays the same item from another place.
  const onAirNow = useRef<ProgramAir | null>(null);
  // The block whose one retry was taken (Fire's BlockRetries: one per block, whatever came of it), as "channel:blockStart".
  const retried = useRef<string | null>(null);
  // The tune whose paused picture failed: it holds with nothing playing until any other tune replaces it.
  const heldBroken = useRef(-1);
  // The transport whose picture has played: a tune that never showed one is a plain failure.
  const pictured = useRef<LiveTransport | null>(null);
  // Gives the failed programme up: the trouble card, then the stand-ins or the move on. Set below.
  const loseRef = useRef<() => void>(() => undefined);
  // Holds a paused picture that failed; false when the failure is not one to hold. Set below.
  const holdRef = useRef<(keepPicture?: true) => boolean>(() => false);
  // Retunes the block that failed, once; set below where the schedule is in reach. False: no retry (taken, or the block is over).
  const retryRef = useRef<() => boolean>(() => false);
  // Describes the neighbour channels ahead of a flip (the source's look-ahead); set below, where the days are in reach.
  const lookAheadRef = useRef<() => void>(() => undefined);
  // The direction of the last flip press: the neighbour that way has its bytes kept ahead (Fire's `noteFlip`: down until a flip).
  const lastFlip = useRef<"up" | "down">("down");
  // Flips pressed before the screen has a channel (the last channel is still being read), applied once it has one (`HOLD_EARLY_FLIPS`).
  const earlyFlips = useRef<Array<"up" | "down">>([]);
  // Carries out the tune's one fallback when the policy allows it; false when there is none to make.
  const fallbackRef = useRef<(trigger: FallbackTrigger) => boolean>(
    () => false,
  );
  // What the current tune's stream was: the air and offset it was described for, its token and how it reaches the screen.
  const attempt = useRef<
    | (FallbackAttempt & {
        readonly air: ProgramAir;
        readonly offsetMs: number;
        readonly sessionKey: number | undefined;
      })
    | null
  >(null);
  // Decides the tune's one fallback; the screen only carries the decision out.
  const fallback = useRef(new FallbackPolicy());
  const transport = useRef<LiveTransport | null>(null);
  // The key event type last seen down, so a press while it is still down counts as a repeat.
  const keyDown = useRef<string | null>(null);
  // When the Guide key was last pressed (null after its release): a press soon after is the key repeating.
  const guideKeyAt = useRef<number | null>(null);
  // When each key that acts once per press was last seen down (dropped at its release): OK, and the PIN pad's digits and Delete.
  const onceDown = useRef(new Map<string, number>());
  // Debug builds read it: what the current hold of a flip key was (counts only).
  const hold = useRef({ downs: 0, steps: 0, otherReleases: 0 });
  // The platform's media controls (remote transport keys, voice) come to the transport too; the gate drops their echo of
  // a remote key this screen already handled (#131).
  const commandGate = useRef(new CommandGate());
  // Set while a guide sign-out finishes the session's work: the guide tunes nothing more meanwhile, and no
  // media command acts (crew:security on #134).
  const signingOut = useRef(false);
  // False once the screen has gone: a sign-out still finishing then does not run `onSignOut` for a later screen.
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      // A switch still waiting for its picture keeps nothing: the screen is gone.
      switching.current?.settle(false);
    };
  }, []);

  // The reporter outlives every tune and is closed when the screen goes.
  const reporting = useRef<LiveReporting | null>(null);
  if (reporting.current === null) {
    reporting.current = new LiveReporting(props.reporter ?? null);
  }
  // Before the effects that report: a screen mounted after a crash recovery takes back the reporter the last one closed.
  useEffect(() => {
    props.reporter?.reopen();
  }, [props.reporter]);

  // The flip settler is made once `tune` exists (below); declared here so the teardown can reach it.
  const settler = useRef<FlipSettler | null>(null);
  // The channel before this one, for Menu; kept for this run of the screen only.
  const history = useRef(new ChannelHistory());
  // The channel number last written to (or opened from) the last-channel record: a tune of another number writes again.
  const rememberedNumber = useRef<number | null>(null);
  // The pace of a held Up or Down: steps on a fixed grid whatever rate the remote repeats at.
  const heldFlip = useRef(
    new HeldFlip(FLIP_REPEAT_DELAY_MS, FLIP_REPEAT_EVERY_MS),
  );

  // What the player's audio focus events do (#199); made below, where the teardown it uses exists.
  const focusPolicy = useRef<AudioFocusPolicy | null>(null);

  // One player across tunes (`REUSE_PLAYER_ACROSS_TUNES`): read once, as the controller is made once.
  const reuseAcrossRef = useRef(
    props.reusePlayerAcrossTunes ?? REUSE_PLAYER_ACROSS_TUNES,
  );
  const controller = useRef<PlayerController<VideoPlayer> | null>(null);
  // The other player of a cut (see `cutToNext`): the one that was on screen. Kept after its release starts, so going to the
  // background can still free it before returning.
  const retiring = useRef<PlayerController<VideoPlayer> | null>(null);
  const cutting = useRef(false);
  // A player and its own video surface and captions views. One is up; a second only during a cut.
  const [makeScreen] = useState(() => {
    let keys = 0;
    return (): Screen => {
      // What a player says counts only while it is the one in `controller`: nothing of an outgoing one does.
      const own: PlayerController<VideoPlayer> =
        new PlayerController<VideoPlayer>({
          platform: w3cPlatform,
          // A new player per tune (#124): keeping one and switching its source froze the app for minutes on the stick by the
          // 8th tune. Each old player's engine (Shaka) is destroyed, the player is deinitialised, and it gets a moment to be
          // freed before the next one is made.
          releaseSettleMs: RELEASE_SETTLE_MS,
          // Keeping a player across tunes needs the controller's reuse on, so it turns it on by itself.
          reusePlayer: REUSE_PLAYER_FOR_FALLBACK || reuseAcrossRef.current,
          // Absent when off, so the controller is exactly as before.
          reuseAcrossTunes: reuseAcrossRef.current ? true : undefined,
          sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
          // A player keeps one surface for its life (#124): it is given the handle, and gives it back before it is dropped.
          onPlayer: () => undefined,
          // The platform's player paused or lost the audio focus, or got it back (#199).
          onAudioFocus: (event) => {
            if (controller.current !== own) return;
            // Paused or lost: the player coming up may never play, so the outgoing one does not wait for it.
            if (event !== "granted") endCut();
            // A held picture never plays without a press: what its player says of the focus starts and drops nothing.
            if (heldBroken.current === tuneToken.current) {
              // Except a player kept for its frame: one that says it resumed is paused again, one that lost the focus goes.
              if (playerToken.current === KEPT_FOR_FRAME) {
                if (event === "lost") {
                  stopPlayer();
                  latest.current.playback.release?.();
                } else {
                  controller.current?.pause();
                }
              }
              return;
            }
            // A pause by the platform is a pause for the ledger too: the paused minutes are not watched time (#87). The grant
            // that follows tunes the channel again, which ends this visit.
            if (event === "paused") {
              reporting.current?.paused(
                controller.current?.positionMs() ?? null,
              );
            }
            focusPolicy.current?.handle(event);
          },
          onError: (kind, httpStatus) => {
            if (controller.current !== own) return;
            // Only a failure of the current tune's player counts: asking for the next stream stops the old one's transcode, so
            // that player fails, and acting on it would undo the describe that is about to recover.
            if (playerToken.current !== tuneToken.current) return;
            if (heldBroken.current === tuneToken.current) return;
            const seekTo = pendingSeek.current;
            if (
              kind === "timeout" &&
              seekingInPlace.current &&
              seekTo !== null
            ) {
              // A paused one holds instead, as any paused play that breaks (Fire `heldBroken`). Its player has only run out of
              // data, so it stays up for its frozen frame (#821).
              // While the platform has the player paused for the audio focus nothing is tuned over it: the grant tunes live.
              if (!holdRef.current(true) && !focusPolicy.current?.waiting) {
                seekAnewRef.current(seekTo);
              }
              return;
            }
            // The tune's one fallback first (a failed copy goes to a forced transcode of the same version); the policy refuses a
            // timeout, a 401 or a 403 (the session's), so those go on to the retry below like any other failure.
            if (
              fallbackRef.current({ kind: "error", failure: kind, httpStatus })
            )
              return;
            // A switch's new choice that did not play: the previous one is tuned again, not the block retried (Fire `retuneTo`).
            if (retreatRef.current(tuneToken.current)) return;
            // The copy's one fallback and a switch's way back come first, above.
            if (holdRef.current()) return;
            // One retry for a failed play, from the clock and under the snow; none after a timeout (it would only cost another
            // 20 s), none once the block's retry is taken (Fire's Sitting: `!retries.take() || outcome.timedOut`).
            if (kind !== "timeout" && retryRef.current()) return;
            loseRef.current();
          },
          onLandingMiss: () => {
            if (controller.current !== own) return;
            // The picture plays, but later than it was asked to start (Fire's SeekCheck): a copy gets the tune's one fallback, the
            // same as a failure; a transcode, or a tune that already had it, has nowhere to go and plays on.
            if (playerToken.current !== tuneToken.current) return;
            // A visit already open is not watching while the replacement loads, as for a failed play.
            if (fallbackRef.current({ kind: "landingMiss" })) {
              reporting.current?.failed();
            }
          },
          // Debug builds only (absent otherwise: the controller then reads nothing for it): how far the tune's first picture is from the
          // schedule, in whole seconds (the tune's own describe, settle and load time shows here: the picture lands on the offset asked at the
          // tune, not on the clock at the picture). From the controller's first readable position, not the first `playing` (the platform
          // reports 0 then). A seek marks its token as traced: a Back press is the viewer's own step, not tune latency.
          onFirstPosition: debugBuild
            ? (positionMs) => {
                if (
                  controller.current !== own ||
                  playerToken.current !== tuneToken.current ||
                  driftTraced.current === tuneToken.current
                ) {
                  return;
                }
                driftTraced.current = tuneToken.current;
                const drift = transport.current?.driftMs(vnow(), positionMs);
                if (drift === undefined || !Number.isFinite(drift)) return;
                const seconds = Math.round(Math.abs(drift) / 1000);
                trace(
                  "play:drift",
                  seconds === 0 ? "ontime" : drift > 0 ? "behind" : "ahead",
                  seconds,
                );
              }
            : undefined,
          onEnded: () => {
            if (controller.current === own) endedRef.current();
          },
          onSeeked: () => {
            if (controller.current !== own) return;
            const seek = pendingSeek.current;
            if (seek === null || playerToken.current !== tuneToken.current)
              return;
            pendingSeek.current = null;
            seekingInPlace.current = false;
            reporting.current?.seeked(seek);
            setSeekTick((n) => n + 1);
          },
          onPlaying: () => {
            if (controller.current !== own) return;
            // The new picture of a cut is up: the outgoing view goes, and its player with it.
            if (playerToken.current === tuneToken.current) retire();
            // One-way: a picture did play, whichever player it was (unlike the status below, which is the current tune's).
            setHasPlayed(true);
            if (playerToken.current === tuneToken.current) {
              pictured.current = transport.current;
            }
            // Only the current tune's player opens the visit: an old one still current while a describe is in flight is not
            // its first picture (#87).
            if (playerToken.current === tuneToken.current) {
              // The ledger starts from where the player really is at this picture (#208); it stays in the ledger.
              reporting.current?.playing(
                controller.current?.positionMs() ?? null,
              );
            }
            // The picture of a seek is up (the new player's, not the old one still current while the describe is in flight):
            // watched time runs on from the landing.
            const seek = pendingSeek.current;
            if (seek !== null && playerToken.current === tuneToken.current) {
              pendingSeek.current = null;
              seekingInPlace.current = false;
              // A switch's picture, or a held one's, is back: a viewer behind gets the strip's words again (Fire `BehindPlay.shown`).
              if (switchToken.current === tuneToken.current) {
                transport.current?.show(vnow());
              }
              reporting.current?.seeked(seek);
            }
            // A new player plays at once (a first load's, a seek's, a track choice's, the fallback's): one for a paused viewer is
            // held paused, as Fire holds it.
            if (
              playerToken.current === tuneToken.current &&
              transport.current?.paused === true
            ) {
              controller.current?.pause();
              reporting.current?.paused(
                seek ?? controller.current?.positionMs() ?? null,
              );
            }
            // Only the current tune's player says the picture is up: a stale one (an old player still current while a describe
            // is in flight, a released one) must not clear "Tuning...".
            if (playerToken.current === tuneToken.current) {
              const token = tuneToken.current;
              const from = snowFrom.current;
              snowFrom.current = null;
              const showPicture = () => {
                snowTimer.current = null;
                if (tuneToken.current !== token) return;
                setOnItsWay(null);
                setStatus({ kind: "playing" });
                // "Tuning in" becomes "Now" once the picture plays (Fire `showWatching`); the banner of a channel change lingers from it.
                setBanner((b) =>
                  b !== null &&
                  b.label !== null &&
                  b.channel === airing.current?.channel
                    ? { ...b, label: labelAtPicture(b.label) }
                    : b,
                );
                if (bannerWaiting.current) armBanner();
                landedRef.current(token);
                // A programme that started on its own shows its banner now, unless the viewer is choosing another channel (that banner is
                // the flip's).
                const atPlay = bannerAtPlay.current;
                bannerAtPlay.current = null;
                if (atPlay !== null && settler.current?.choosing !== true)
                  atPlay();
                // The picture of the current tune is up: the neighbours are described ahead (Fire's resolve-only look-ahead).
                lookAheadRef.current();
              };
              // The snow shows for at least `MIN_SNOW_MS` from the start of the tune, even when the picture is ready sooner.
              const left = snowLeftMs(from, Date.now());
              if (left > 0) snowTimer.current = setTimeout(showPicture, left);
              else showPicture();
            }
            // A picture that came up for a channel the lock now refuses is stopped (a describe that answered before the lock's effect ran).
            checkLockRef.current();
          },
          watchdogMs: debugBuild ? 10000 : undefined,
          // Debug builds only: the alive trace (position, ready state, frames) every 5 s while a tune is loaded.
          aliveMs: debugBuild ? 5000 : undefined,
          // Debug builds only: the screen's fields on the tick line, and the first-frame line (key to frame, from the player's signs of a picture).
          tickExtras: debugBuild
            ? () => ({
                st: statusCode.current,
                tn: tuneToken.current,
                gd: guideOpenRef.current ? 1 : 0,
              })
            : undefined,
          onFrameSignals: debugBuild
            ? (signals) => {
                if (
                  controller.current !== own ||
                  playerToken.current !== tuneToken.current
                ) {
                  return;
                }
                const ask = tuneAskAt.current;
                const after = (stamp: number | null): number =>
                  stamp === null ? -1 : stamp - ask;
                // The press to the tune ask (the settle) when a settled flip began this tune, else -1 (a guide pick, a number, a block end).
                const kk = tuneKk.current;
                const pg = after(signals.playing);
                const tu = after(signals.update);
                const fr = after(signals.frames);
                // The latest of the signs that came (the picture is up once the label can go AND a frame was decoded), else the first timeupdate.
                const best = Math.max(pg, fr) >= 0 ? Math.max(pg, fr) : tu;
                // ms: the press (or, with kk -1, the tune ask) to the best sign of a picture: the later of the playing event (pg, when "Tuning..."
                // goes) and the first decoded frame (fr), else the first timeupdate (tu). fq: whether the platform has a frame counter at all
                // (fr -1 with fq 1 is "not seen yet", with fq 0 "cannot say"). Every value is whole milliseconds, a count or a 0/1 flag.
                traceFields("flip:first-frame", {
                  ms: best < 0 ? -1 : (kk >= 0 ? kk : 0) + best,
                  kk,
                  pl: after(signals.playCalledAt),
                  pg,
                  tu,
                  fr,
                  fq: signals.counter ? 1 : 0,
                  tn: tuneToken.current,
                  ch: latest.current.channel ?? -1,
                });
              }
            : undefined,
          playTimeoutMs: PLAY_TIMEOUT_MS,
          coldPlay: { timeoutMs: COLD_PLAY_TIMEOUT_MS, claim: claimColdPlay },
        });
      return { key: ++keys, player: own };
    };
  });
  const [screens, setScreens] = useState<readonly Screen[]>(() => [
    makeScreen(),
  ]);
  controller.current ??= screens[0].player;

  // Ends a cut: the outgoing view goes and its player is released. False when there is no cut.
  const retire = useCallback(() => {
    if (!cutting.current) return false;
    cutting.current = false;
    void retiring.current?.stop();
    setScreens((up) => up.slice(0, 1));
    return true;
  }, []);
  // The same, when the new picture is not up and no longer waited for: what follows loads as any tune does.
  const endCut = useCallback(() => {
    if (retire()) {
      setStatus((s) => (s.kind === "playing" ? { kind: "loading" } : s));
    }
  }, [retire]);
  const stopPlayer = useCallback(() => {
    endCut();
    void controller.current?.stop();
  }, [endCut]);
  // A cut at a block's end with a picture up: the next programme starts on a second player and a second surface, under the
  // one on screen, which is left as it is until the new one plays (Amazon's two players and two surfaces, as for ads; one
  // shared surface goes black at `clearSurfaceHandle`). Fire cuts straight.
  const cutToNext = useCallback(() => {
    retiring.current = controller.current;
    const next = makeScreen();
    controller.current = next.player;
    cutting.current = true;
    // Put before the outgoing one, so it is drawn under it and the outgoing view is never moved.
    setScreens((up) => [next, ...up.slice(0, 1)]);
  }, [makeScreen]);

  // The entry's timer calls these through refs, so it uses the render it fires in, not the one the last digit was typed in (the commit's
  // `tune` is the one `applyTypedRef` holds, from the latest render).
  const refreshDaysRef = useRef<(now: number) => typeof days>(() => days);
  const applyTypedRef = useRef<(result: Typed) => void>(() => undefined);
  // (The guide opening, a card appearing, and the screen going end it too: see the effects below.)
  // Ends a number being typed, or the "No such channel" that followed one: nothing is tuned for it.
  const clearEntry = useCallback(() => {
    typed.current = "";
    if (entryTimer.current !== null) clearTimeout(entryTimer.current);
    entryTimer.current = null;
    setEntry(null);
  }, []);

  useEffect(() => {
    if (guideOpen) clearEntry();
    // Not when leaving for the background closed it: a PIN pad's keys stay held, as with the pad still up.
    else if (!gate.current?.inBackground) clearPadHold();
  }, [guideOpen, clearEntry]);
  // A card (a failure, nothing to play, a slate) ends it: the timer must not tune over the card.
  useEffect(() => {
    if (status.kind === "card") clearEntry();
  }, [status.kind, clearEntry]);
  // A card ends a tune that held its banner for a picture: the banner goes `BANNER_MS` later.
  useEffect(() => {
    if (status.kind === "card" && bannerWaiting.current) armBanner();
  }, [status.kind, armBanner]);
  useEffect(
    () => () => {
      if (entryTimer.current !== null) clearTimeout(entryTimer.current);
    },
    [],
  );

  // Opens the guide over the picture: Back, the Guide key and the first visit all come here. A number being typed ends HERE, not only in the
  // effect on `guideOpen`: that effect runs once the guide has mounted (about 0.35 s on the stick), and a commit timer that expires in that window
  // would tune or say "No such channel" under the opening guide.
  const openGuide = useCallback(() => {
    setFirstVisitNote(false);
    // Debug builds only: the guide was asked for; the guide's own "guide:open mounted" and "guide:shown layout" follow.
    trace("guide:open", "requested");
    clearEntry();
    clearBanner();
    earlyFlips.current = [];
    // The keys read the open state from here until the next render, so a key right after the request is the guide's, not the picture's.
    guideOpenRef.current = true;
    setGuideOpen(true);
  }, [clearEntry, clearBanner]);

  // The file ended before its block did (the player's `ended`): the ident card to the block's end, as the Fire does (`Sitting.kt` Held.Ended
  // and EndedInBlock -> `holdIdent`, which stops the player and shows the ident until the block's end; REFERENCE_COMMIT 9bac16f). The same
  // card and teardown as a slate block (`playAir`); the block timer, still armed, then tunes what follows, which also ends the card. Ended at
  // or after the block's end, or for a tune that is over, changes nothing.
  const endedRef = useRef<() => void>(() => undefined);

  // The next named program after `from`, for the banner's "Up next" and the ident card's "returns at" (Fire `upNextBlock`).
  const followsOf = useCallback(
    (from: OnAir) =>
      nextProgram(
        from,
        (a) =>
          afterBlock(
            latest.current.days,
            a,
            a.kind === "offAir" ? vnow() : a.blockEndMs,
          ),
        (id) => latest.current.describe(id) !== null,
      ),
    [vnow],
  );

  // The Fire's ident card for a gap or a show that ended (`offAirSpec`): it says when the channel returns, from the same lookup as the banner.
  const identOf = useCallback(
    (air: OnAir): Status => {
      const up = followsOf(air);
      const returns: Returns | null =
        up === null
          ? null
          : { channelName: air.name, startMs: up.blockStartMs };
      return stationCard(offAirSpec(returns));
    },
    [followsOf],
  );

  // Ends what is on the air: the air, its transport and reporting visit, and the player. The off-air and slate branch of
  // `playAir` ends only this and releases the source itself; `dropTune` adds the rest.
  const endAir = useCallback(() => {
    airing.current = null;
    // A seek that had not landed ends with its tune: the next play is not its landing (#87).
    pendingSeek.current = null;
    onAirNow.current = null;
    transport.current = null;
    reporting.current?.leave();
    stopPlayer();
  }, [stopPlayer]);

  endedRef.current = () => {
    if (playerToken.current !== tuneToken.current) return;
    const air = onAirNow.current;
    if (air === null || air.kind !== "program" || vnow() >= air.blockEndMs) {
      return;
    }
    // A stand-in that ends early is a failed one (Fire `holdPiece`: EndedInBlock while live): the next is picked.
    if (fill.current?.token === tuneToken.current) {
      deadRef.current();
      return;
    }
    // Debug builds only: the file ended before its block, the card is up.
    trace("play:endedhold");
    endAir();
    latest.current.playback.release?.(true);
    // The transport is gone, so nothing recomputes its line: a "Paused" or "behind" label would stay over the card (the slate branch clears it too).
    setTransportLine("");
    // The banner of what was playing is not the card's.
    clearBannerOf(air.channel);
    setStatus(cardFor(identOf(air), air));
  };

  // The channel on has left the lineup (switched off, shelved): its show plays out first (Fire `departure`). Any tune clears it.
  const departed = useRef<{
    readonly id: string;
    readonly number: number;
  } | null>(null);
  // Its show is over: the "NOW ON" card for the slate's hold, then the neighbour. Set below, where `openChannel` exists.
  const leaveRef = useRef<(air: ProgramAir) => void>(() => undefined);

  // Ends the tune the screen is on: nothing more is started or fed from it. The one copy of that teardown, used when the
  // app goes to the background, when a sign-out begins and when the screen goes; each adds only what is its own.
  const dropTune = useCallback(() => {
    tuneToken.current++;
    earlyFlips.current = [];
    if (blockTimer.current !== null) clearTimeout(blockTimer.current);
    blockTimer.current = null;
    if (nextUpTimer.current !== null) clearTimeout(nextUpTimer.current);
    if (lookAheadTimer.current !== null) clearTimeout(lookAheadTimer.current);
    cancelDead();
    settler.current?.cancel();
    clearEntry();
    endAir();
  }, [endAir, clearEntry, cancelDead]);

  // Whether the lock allows the channel `air` is on, asked of the channel with that id (not of a number).
  const airAllowed = useCallback(
    (air: { readonly channelId: string }) =>
      unfiltered(kidsLockRef.current) ||
      channelAllowed(
        rawDaysRef.current.find((d) => d.channel.id.value === air.channelId)
          ?.channel,
      ),
    [channelAllowed, unfiltered],
  );

  // Kids Mode refuses what is on: nothing is tuned or fed from it, the player is stopped and the source released, no banner stays, and a
  // card says so. The one copy of that, for a refused tune, a refused (re)start, a lock that changed under the picture and a block that
  // ends into a channel the lock refuses. `heldByLock` lets a lock that opens again tune the channel back.
  const heldByLock = useRef(false);
  const holdForLock = useCallback(() => {
    heldByLock.current = true;
    dropTune();
    latest.current.playback.release?.();
    clearBanner();
    if (bannerTimer.current !== null) clearTimeout(bannerTimer.current);
    setTransportLine("");
    setStatus({ kind: "card", text: CARD_TEXT.locked });
  }, [dropTune, clearBanner]);

  checkLockRef.current = () => {
    const on = onAirNow.current;
    if (on === null || airAllowed(on)) return false;
    // Debug builds only: why a picture was stopped.
    trace("play:stopped", "kidslock");
    holdForLock();
    return true;
  };

  // Vega's app-state manager: feeds the background gate and is the media-controls target's component instance.
  const appState = useKeplerAppStateManager();

  // Reads the paused place before the tune is dropped (Fire `LivePeriod.leave`): live or playing behind keeps nothing.
  const keepPlace = () => {
    const t = transport.current;
    const air = onAirNow.current;
    keptRef.current = null;
    if (
      t?.paused !== true ||
      air?.kind !== "program" ||
      departed.current !== null
    ) {
      return;
    }
    const now = vnow();
    // A step still settling is where the viewer is going.
    t.hold(now);
    const mediaMs = t.mediaAt(now, null);
    const standIn =
      fill.current?.token === tuneToken.current ? fill.current : null;
    keptRef.current = {
      block: t.block,
      air: standIn?.dead ?? air,
      mediaMs,
      keptAtMs: untended.current?.keptAtMs ?? Date.now(),
      // Before its picture no visit is open yet: what was kept with it still counts.
      watched: standIn
        ? null
        : (reporting.current?.kept(mediaMs) ??
          untended.current?.watched ??
          null),
      fill: standIn,
    };
  };

  // Tunes the kept place, paused; false to join live. Set below, where `playAir` exists.
  const resumePlaceRef = useRef<() => boolean>(() => false);

  // Tunes again once the app is back; set below, where `tune` exists.
  const retuneRef = useRef<() => void>(() => undefined);

  // Amazon's media-app rule: playback resources are released when the app goes to the background (Home, another app, the
  // TV turning off). Returning tunes the channel that was on again, live, so a viewer who was paused or behind comes back
  // to the live picture.
  // Held in a ref, like the controller and the settler: it has state, and the settler's first-render `tune` reads it.
  const gate = useRef<BackgroundGate | null>(null);
  // The app's screen over the guide (Channels, About, Libraries), and how to close it, for the gate made once below.
  const slot = useRef<{ up: boolean; close?: () => void }>({ up: false });
  slot.current = { up: channelsSlot != null, close: props.onCloseSlot };
  if (gate.current === null) {
    gate.current = new BackgroundGate({
      dropTune: () => {
        keepPlace();
        clearPadHold();
        dropTune();
        // Before this returns: Vega ends an app that still holds its player shortly after it leaves (#921).
        controller.current?.releaseNow();
        // And the outgoing player of a cut.
        retiring.current?.releaseNow();
        // Fire `CloseGuideOnPause`: the return shows the picture, not the guide or what was open in it. Kept while a sign-out runs
        // (its "server couldn't be told" step is in the guide) and under an app screen that cannot be closed from here (`onCloseSlot`).
        const { up, close } = slot.current;
        if (!signingOut.current && (!up || close !== undefined)) {
          close?.();
          guideOpenRef.current = false;
          setGuideOpen(false);
        }
      },
      releaseSource: () => latest.current.playback.release?.(),
      // Asleep past the day built ahead (#872): that day is built paced before anything tunes, not on the spot by the tune.
      catchUp: (isWanted) => {
        const prepare = runRef.current.prepareDays;
        const now = Date.now();
        // (A fake result in a test may have none.)
        if (prepare === undefined || !daysStale(rawDaysRef.current, now)) {
          return null;
        }
        return prepare(BigInt(now), {
          pause: yieldNow,
          budgetMs: LOAD_BUDGET_MS,
          isLive: () => isWanted() && mountedRef.current && !signingOut.current,
        });
      },
      retune: () => {
        // A catch-up can end after the screen has gone.
        if (!mountedRef.current) return;
        if (!resumePlaceRef.current()) retuneRef.current();
        // The clock was not drawn while away: show the wall clock now, not at the next minute.
        tickClockRef.current();
      },
    });
  }

  // Audio focus (#199): lost stops playback and frees the source as a failed stream does, and says why; a pause then a
  // grant tunes the channel again, live, the way a return from the background does.
  if (focusPolicy.current === null) {
    focusPolicy.current = new AudioFocusPolicy({
      tune: () => tuneToken.current,
      stop: () => {
        dropTune();
        latest.current.playback.release?.();
        setStatus({ kind: "card", text: CARD_TEXT.audioLost });
      },
      // The paused player is dropped first (tuning the channel that is already on would do nothing), and the source frees
      // its transcode as for a return from the background, even if the channel has no air to tune.
      retune: () => {
        dropTune();
        latest.current.playback.release?.();
        retuneRef.current();
      },
    });
  }

  // Days restored from disk lay themselves out on first read. Once a picture is up they are laid out ahead, one channel at
  // a time, so the guide does not lay out every day when it opens. Not during a tune, the launch's or a later one, which it
  // slows (#903): a tune stops it, and it goes on with the days left once the picture is up again.
  // Runs for every run on purpose: a built run's days are already laid out, so only restored ones cost anything. Paced by
  // the defaults, as the app's source is (only tests give it their own pacing).
  useEffect(() => {
    if (!hasPlayed || standingBy) return undefined;
    let live = true;
    const timer = setTimeout(() => {
      // A day already laid out costs nothing; a cancelled run leaves the rest to their first read.
      warmLayouts(run.days, {
        isLive: () => live && mountedRef.current && !signingOut.current,
      }).catch(() => undefined);
    }, WARM_LAYOUTS_DELAY_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [run, hasPlayed, standingBy]);

  // The days after the ones held are built in the background, paused between steps (8 ms slices), PREPARE_DAYS_DELAY_MS after
  // the first picture is up (never before there is one), for the moment the first channel's day ends (the rollover needs new
  // days as soon as ANY channel's day is over), so the rollover and the guide's next-day ask find them ready instead of building
  // them on the spot. `prepareDays` keeps what it built and `daysAt` hands it back only for a moment whose schedule is the same
  // (`channelDaysKey`); with nothing prepared, or any difference, `daysAt` builds synchronously as it always did, so a rollover
  // that comes during the delay or the preparation pays the full build. The slices compete with key input for the thread, a
  // slice at a time. It stops when the screen goes, a sign-out starts or the end changes (the effect runs again for the new
  // days), writes nothing to a run that is dead, waits while the app is in the background, and is NOT retried when it fails or
  // is cancelled (the next days, or `daysAt`, build). Keyed on the END (a string), not the days array, so a refresh that
  // returns the same days cannot restart the wait or cancel a build in flight.
  const prepareEnd = useMemo(() => {
    const end = earliestEnd(days);
    return end === null ? null : end.toString();
  }, [days]);
  useEffect(() => {
    const prepare = run.prepareDays;
    // (A fake result in a test may have none.)
    if (prepare === undefined || !hasPlayed || prepareEnd === null) {
      return undefined;
    }
    const boundary = BigInt(prepareEnd);
    let live = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const go = () => {
      timer = null;
      if (!live) return;
      if (gate.current?.inBackground) {
        timer = setTimeout(go, PREPARE_DAYS_DELAY_MS);
        return;
      }
      // Debug builds only: the next day's preparation, by fixed words.
      trace("days:prepare", "start");
      prepare(boundary, {
        isLive: () => live && mountedRef.current && !signingOut.current,
      }).then(
        () => trace("days:prepare", "done"),
        (e: unknown) =>
          trace("days:prepare", isStepsCancelled(e) ? "cancelled" : "failed"),
      );
    };
    timer = setTimeout(go, PREPARE_DAYS_DELAY_MS);
    return () => {
      live = false;
      if (timer !== null) clearTimeout(timer);
    };
  }, [run, prepareEnd, hasPlayed]);

  // The days to read at `now`: the held ones while they hold the moment, else the rebuilt ones, so a channel never sits
  // on "Off air" for a lineup that has content. Read through `latest`, so a caller sees the new days at once.
  const refreshDays = useCallback(
    (now: number) => {
      // Away, or still catching up: nothing is built on the spot.
      if (gate.current?.inBackground) return latest.current.days;
      const held = rawDaysRef.current;
      const fresh = currentDays(held, run.daysAt, now);
      if (fresh !== held) {
        rawDaysRef.current = fresh;
        latest.current.days = visibleOf(fresh);
        setRawDays(fresh);
      }
      return latest.current.days;
    },
    [run, visibleOf],
  );

  const seriesTitle = props.bannerSeriesTitle ?? BANNER_SERIES_TITLE;
  const timeLine = props.bannerTimeLine ?? BANNER_TIME_LINE;
  const fireSlot = props.bannerSlotLikeFire ?? BANNER_SLOT_LIKE_FIRE;
  // The name a programme goes by on the banner and the guide's picture label; null for a slate, off air or an unknown item.
  const nameOf = useCallback(
    (a: OnAir | null) => {
      const i =
        a?.kind === "program" ? latest.current.describe(a.itemId) : null;
      return i === null ? null : seriesTitle ? displayTitle(i) : i.title;
    },
    [seriesTitle],
  );

  const bannerOf = useCallback(
    (
      air: OnAir,
      tuning = false,
      dead = false,
      joinedAt: number | null = null,
    ): Banner | null => {
      // A channel the lock refuses never shows its name or title.
      if (!airAllowed(air)) return null;
      const { describe } = latest.current;
      const follows = followsOf;
      // A stand-in plays for a dead block (Fire `fillIn`): "Programme change", and the "Next" is what follows the dead block.
      const f = fill.current;
      const deadBlock =
        f !== null &&
        f.token === tuneToken.current &&
        air.kind === "program" &&
        air.channel === f.dead.channel &&
        air.itemId !== f.dead.itemId
          ? f.dead
          : null;
      // A slate, or a dead programme's "Technical difficulties" hold (`dead`), with a program coming up is a card for it ("Up next", Fire
      // `upNext`): the program's names and slot, none of its minutes. A dead programme with none coming up shows the channel only.
      const upNext = air.kind === "slate" || dead ? follows(air) : null;
      const shown = upNext ?? (dead ? null : air);
      const label: BannerLabel | null =
        upNext !== null
          ? "upNext"
          : air.kind !== "program" || dead
            ? null
            : deadBlock !== null
              ? "fillingIn"
              : tuning
                ? "tuningIn"
                : "now";
      const following =
        air.kind === "program" && !dead ? follows(deadBlock ?? air) : null;
      const nextTitle = nameOf(following);
      const next =
        following === null || nextTitle === null
          ? null
          : { title: nextTitle, startMs: following.blockStartMs };
      const info = shown?.kind === "program" ? describe(shown.itemId) : null;
      const title = nameOf(shown);
      // The episode's own title and numbers go on a line of their own, so an episode's banner never says less than before the title
      // became the series name (it is what the Fire's banner line shows).
      // A film has no episode line: its production year takes the place (Fire `BannerText.yearLine`).
      const episode =
        info?.kind === "Movie"
          ? (info.productionYear?.toString() ?? null)
          : seriesTitle && info !== null
            ? episodeLine(info)
            : null;
      // How far in the viewer joined, on a tune and on a stand-in's banner (Fire `joined`, Sitting.kt:466, DeadItems.kt:67); not a cut at the start.
      // A switch's retune joins at the media position it was made at (Fire `retuneAt`: `mediaMs`), whatever the clock says.
      const joinedMs =
        shown?.kind !== "program" || upNext !== null
          ? null
          : (joinedAt ??
            (tuning || deadBlock !== null
              ? Math.max(0, vnow() - shown.blockStartMs)
              : null));
      const metaOf = (joined: number | null) =>
        timeLine && shown?.kind === "program"
          ? bannerMeta(
              shown.blockStartMs,
              shown.blockEndMs,
              vnow(),
              fireSlot,
              showsProgress(label),
              joined,
            )
          : null;
      const meta = metaOf(joinedMs);
      const channelOf = rawDaysRef.current.find(
        (d) => d.channel.id.value === air.channelId,
      )?.channel;
      return {
        channel: air.channel,
        name: air.name,
        title,
        episode,
        ...(info?.kind === "Movie" ? { filmYear: true as const } : {}),
        meta,
        ...(joinedMs === null ? {} : { rowMeta: metaOf(null) ?? undefined }),
        markKey: channelOf === undefined ? null : markKeyOfChannel(channelOf),
        startMs: shown?.kind === "program" ? shown.blockStartMs : null,
        endMs: shown?.kind === "program" ? shown.blockEndMs : null,
        label,
        next,
        row: null,
      };
    },
    [seriesTitle, timeLine, fireSlot, airAllowed, vnow, followsOf, nameOf],
  );

  // A station card for `air` with its banner: what comes next, else the channel, for a slate or a programme that cannot play or ended
  // early (Fire `deadItem`, `holdIdent`).
  const cardFor = useCallback(
    (card: Status, air: OnAir): Status =>
      card.kind === "card"
        ? {
            ...card,
            banner: bannerOf(air, false, true),
          }
        : card,
    [bannerOf],
  );

  const showBanner = useCallback(
    (
      air: OnAir,
      untilPicture = false,
      tuning = false,
      joinedAt: number | null = null,
    ) => {
      const made = bannerOf(air, tuning, false, joinedAt);
      if (made === null) return null;
      // A channel change's, a stand-in's and a switch's: kept for the guide's label until their picture.
      if (untilPicture) setOnItsWay(made);
      putInfo(null);
      setBanner(made);
      rowFocus.current = null;
      // A channel change's banner stays over the snow and lingers from the picture (`armBanner`), as the Fire's does.
      if (bannerTimer.current !== null) clearTimeout(bannerTimer.current);
      bannerWaiting.current = untilPicture;
      if (!untilPicture) armBanner();
      return made;
    },
    [armBanner, bannerOf, putInfo],
  );

  // Describes `air`'s item from `offsetMs` and starts the player on it. Used by a tune and by a seek: `token` tells a
  // stale answer from a live one, and a failure drops the air and the transport, since nothing plays.
  const startAt = useCallback(
    (
      air: ProgramAir,
      offsetMs: number,
      token: number,
      options?: DescribeOptions,
      // A cut at a block's end keeps the picture on screen until the new one or a failure: no stand-by card (Fire `Sitting`,
      // `snow`). A card still up then (a slate, a dead tune) gives way to the stand-by card as before.
      cut?: boolean,
    ) => {
      // Whatever is described now, a seek in place is no longer awaited, nor is the picture of a cut.
      seekingInPlace.current = false;
      endCut();
      // Kids Mode: every describe, a seek's, a track choice's and the fallback's included, goes through here.
      if (!airAllowed(air)) {
        // Debug builds only: why a describe was not made.
        trace("start:skipped", "kidslock");
        holdForLock();
        return;
      }
      const { playback: source } = latest.current;
      setStatus((s) =>
        cut === true && s.kind === "playing" ? s : { kind: "loading" },
      );
      // One held for its frozen frame goes now instead: a Pause and Play meanwhile must not resume it.
      if (playerToken.current === KEPT_FOR_FRAME) stopPlayer();
      // A seek's, a restart's or a fallback's old player keeps playing while the describe is in flight (a channel change has
      // released it already, `playAir`); its position is no longer the viewer's (#125).
      controller.current?.dropPosition();
      // Nothing plays now: the old player is stopped, and the source frees what it may have started before it threw
      // (`describe` records the new transcode before the parts that can throw), as for a failed stream (#181).
      const failed = () => {
        // A switch's new choice that did not play is undone and the previous one tuned again (Fire `Switched.FellBack`).
        if (retreatRef.current(token) || holdRef.current()) return;
        airing.current = null;
        transport.current = null;
        setTransportLine("");
        pendingSeek.current = null;
        reporting.current?.failed();
        stopPlayer();
        source.release?.();
        setStatus(TROUBLE);
        deadRef.current();
      };
      // The describe has no deadline of its own (its capabilities call is unbounded), and the play timeout starts only once a
      // player does: a describe that never settles would leave the screen on "Tuning...". It ends as a failed describe does.
      // Whichever of the answer and the deadline comes first settles it; a late answer is dropped.
      let settled = false;
      const deadline = setTimeout(() => {
        if (settled || tuneToken.current !== token || !mountedRef.current) {
          return;
        }
        settled = true;
        // Debug builds only: the describe did not answer in time.
        trace("describe:timeout");
        failed();
      }, DESCRIBE_TIMEOUT_MS);
      source.describe(air.itemId, offsetMs, options).then(
        (target) => {
          clearTimeout(deadline);
          if (settled || tuneToken.current !== token) return;
          settled = true;
          // A throw in this handler is a rejected promise nobody awaits: the screen would sit on its tune card for good.
          try {
            // The lock may have changed while the describe was in flight (the screen committed, its effect not yet run): a refused
            // channel never starts.
            if (!airAllowed(air)) {
              // Debug builds only: why a stream was not started.
              trace("start:skipped", "kidslock-late");
              holdForLock();
              return;
            }
            if (target.kind === "none") {
              // Debug builds only: why nothing plays (a fixed word of the source's reason), the one thing a log cannot otherwise
              // tell a "not available" card from a dead tune's slate by.
              trace("play:none", target.reason.toLowerCase());
              // No stream (the server did not answer, or has none for this device) is a dead tune, as Fire's: one retry from
              // the clock, then the slate and on to the next show or stand-ins, so the channel comes back without a key
              // press (#408). A 403 for one item on a good session arrives as this too (#811). A refused or unchecked session is
              // not one: releasing the source would end its check.
              if (target.reason === "noStream") {
                if (retreatRef.current(token) || holdRef.current()) return;
                if (retryRef.current()) return;
                failed();
                return;
              }
              if (retreatRef.current(token) || holdRef.current()) return;
              airing.current = null;
              transport.current = null;
              setTransportLine("");
              pendingSeek.current = null;
              reporting.current?.failed();
              stopPlayer();
              setStatus({ kind: "card", text: CARD_TEXT.none });
            } else {
              reporting.current?.described(target.report);
              attempt.current = {
                token,
                air,
                offsetMs,
                sessionKey: target.sessionKey,
                route:
                  target.route === "stream"
                    ? { route: "stream", pin: target.pin }
                    : { route: "transcode" },
              };
              playerToken.current = token;
              // The fallback of a failed copy is the only describe that forces a transcode, and (without `REUSE_PLAYER_ACROSS_TUNES`) the
              // only tune that keeps the player and replaces its engine (`fallbackRef` dropped it); a seek or a tune never forces one.
              // With the switch on, every tune keeps the player: the engine was dropped at the ask (or is dropped now).
              if (cut === true && statusCode.current === PICTURE_UP)
                cutToNext();
              if (options?.forceTranscode === true || reuseAcrossRef.current) {
                controller.current?.start(target, { keepPlayer: true });
              } else {
                controller.current?.start(target);
              }
            }
          } catch (e) {
            crashRef.current(e);
          }
        },
        () => {
          clearTimeout(deadline);
          if (settled || tuneToken.current !== token) return;
          settled = true;
          failed();
        },
      );
    },
    [airAllowed, holdForLock, endCut, stopPlayer, cutToNext],
  );

  // The last-channel record, as of the latest render (the callbacks below are made once).
  const lastChannelRef = useRef(props.lastChannel ?? null);
  lastChannelRef.current = props.lastChannel ?? null;

  // Keeps `number` as the last channel when it is not the one already kept: a landing on a channel, not each block of it.
  const remember = useCallback((number: number) => {
    if (rememberedNumber.current === number) return;
    rememberedNumber.current = number;
    const keeper = lastChannelRef.current;
    const day = dayOfChannel(latest.current.days, number);
    if (keeper === null || day === undefined) return;
    const done = (ok: boolean) =>
      // Debug builds only: whether the last channel was kept (the app's own number).
      trace("lastchannel:save", ok ? "ok" : "failed", number);
    keeper.write({ id: day.channel.id.value, number }).then(done, () => {
      done(false);
    });
  }, []);

  // Plays `air`, and arranges to move to the next block when it ends. `quiet` (the block timer, a retry, a catch-up: none a viewer's
  // tune) skips the banner at the tune and leaves the picture alone when that block is already on; `atBlockStart` (the block timer
  // only) has the banner shown instead when the block's first picture plays (`NOW_BANNER_AT_BLOCK_START`).
  const playAirRef = useRef<
    (
      air: OnAir,
      quiet: boolean,
      atBlockStart?: boolean,
      kept?: KeptPlace<NonNullable<typeof fill.current>>,
    ) => void
  >(() => undefined);
  // What is on `channel` at the sitting's time (not before `atLeastMs`). A drift that has nothing on, or reaches the end of the days it was
  // started in, goes back to the clock and what is on then (Fire `followFrom`).
  const onAirDrifted = useCallback(
    (channel: number, atLeastMs = 0) => {
      const at = Math.max(vnow(), atLeastMs);
      // A drift is looked up in the days held, not rebuilt for a time past them: reaching their end is what clears it (`driftLimit`).
      const days = driftRef.current > 0 ? latest.current.days : refreshDays(at);
      const air = onAirAt(days, channel, at);
      const start =
        air === null || air.kind === "offAir" ? null : air.blockStartMs;
      if (!driftClears(driftRef.current, start, driftLimit.current)) return air;
      driftRef.current = 0;
      const now = Date.now();
      return onAirAt(refreshDays(now), channel, now);
    },
    [refreshDays, vnow],
  );
  const onAirDriftedRef = useRef(onAirDrifted);
  onAirDriftedRef.current = onAirDrifted;
  const airAllowedRef = useRef(airAllowed);
  airAllowedRef.current = airAllowed;
  // The last open found no channel, and nothing has been tuned since: a new lineup is opened again.
  const noneOn = useRef(false);
  const playAir = useCallback(
    (
      air: OnAir,
      quiet: boolean,
      atBlockStart = false,
      kept?: KeptPlace<NonNullable<typeof fill.current>>,
    ) => {
      // Nothing is tuned while the app is in the background: a block timer or a flip that settles then must not start the
      // player again.
      if (gate.current?.inBackground) {
        // Debug builds only: why a tune was not made.
        trace("tune:skipped", "background");
        return;
      }
      // Nothing is tuned while a sign-out finishes the session's work, or once the screen has gone.
      if (signingOut.current || !mountedRef.current) {
        // Debug builds only: why a tune was not made.
        trace("tune:skipped", signingOut.current ? "signingout" : "unmounted");
        return;
      }
      // Kids Mode (#403): the channel actually picked is asked, whatever number reached here (a tune from a stale air, a block's end).
      if (!airAllowed(air)) {
        // Debug builds only: why a tune was not made.
        trace("tune:skipped", "kidslock");
        holdForLock();
        return;
      }
      const number = air.channel;
      // A broken paused picture is not playing: choosing its channel again tunes it.
      const same =
        heldBroken.current !== tuneToken.current &&
        air.kind !== "offAir" &&
        airing.current?.channel === number &&
        airing.current.blockStartMs === air.blockStartMs;
      // A viewer's tune (the caller read the clock itself) starts a new sitting: no drift. A tune of the block that is playing keeps it.
      if (!quiet && !same) {
        driftRef.current = 0;
        reporting.current?.newSitting();
      }
      const nowTune = vnow();
      tuneAskAt.current = nowTune;
      tuneKk.current = pendingKk.current;
      if (same) {
        // Debug builds only: a tune of the block already playing (the app's own channel number).
        trace("tune:same", undefined, number);
        // Already playing this block (a guide Select on the channel that is on): nothing to restart.
        // A stand-in on the first piece is "the same block": the banner is the piece's, not the dead programme's.
        if (!quiet)
          showBanner(
            fill.current?.token === tuneToken.current && onAirNow.current
              ? onAirNow.current
              : air,
          );
        return;
      }
      noneOn.current = false;
      departed.current = null;
      // The server's library no longer has this programme (Fire `goneItem`): its card at once, to the block's end. No describe, no
      // "Technical difficulties", no stand-ins and no move on. The synthetic source has no library to leave.
      const gone =
        air.kind === "program" &&
        props.run.source === "server" &&
        latest.current.describe(air.itemId) === null;
      // Any tune ends a number being typed (this one may be its own), and the flips queued before the screen's first tune.
      clearEntry();
      // A tune ends the Select banner's buttons (Fire: a tune writes the next state in their place).
      if (rowFocus.current !== null) {
        rowFocus.current = null;
        setBanner((b) => (b === null ? b : { ...b, row: null }));
      }
      earlyFlips.current = [];
      // A viewer's change from the channel that is playing to another (a flip, a number, the guide), as against a restart of
      // the same channel (the block ending, going live, the retry): only that lets the old player go at the ask.
      const channelChange =
        !quiet && airing.current !== null && airing.current.channel !== number;
      if (blockTimer.current !== null) clearTimeout(blockTimer.current);
      blockTimer.current = null;
      if (nextUpTimer.current !== null) clearTimeout(nextUpTimer.current);
      // Any tune ends a dead hold or stand-ins in progress (a channel change, the next block).
      cancelDead();
      const token = ++tuneToken.current;
      if (kept?.fill) fill.current = { ...kept.fill, token, timer: null };
      untended.current = kept ?? null;
      setOnItsWay(null);
      // Every tune drops the last one's banner-at-play; a programme starting on its own sets its own, shown once its picture plays.
      bannerAtPlay.current =
        (props.nowBannerAtBlockStart ?? NOW_BANNER_AT_BLOCK_START) &&
        atBlockStart &&
        air.kind === "program" &&
        !gone
          ? () => showBanner(air)
          : null;
      // A new tune: a seek that had not landed is over (#87).
      pendingSeek.current = null;
      setChannel(number);
      // The key handler reads the channel from here, not from state: a press between this tune and React's commit is a normal press.
      latest.current = { ...latest.current, channel: number };
      setTuningChannel(number);
      history.current.moveTo(air.channelId);
      remember(number);
      setTransportLine("");
      snowFrom.current = channelChange ? nowTune : null;
      // A card carries its own banner (`cardFor`), so only a programme has a tune banner.
      // Any tune with a banner is on its way, one that restarts its own channel too.
      if (!quiet && air.kind === "program" && !gone)
        setOnItsWay(showBanner(air, channelChange, true));

      if (air.kind === "offAir" || air.kind === "slate" || gone) {
        // Not `dropTune()`: that also cancels a pending flip, and a block that ends on its own must not cancel the
        // viewer's flip in progress.
        endAir();
        // Nothing plays here, so the source frees what it holds elsewhere (the last stream's transcode) and overtakes a
        // describe in flight.
        latest.current.playback.release?.(quiet && air.kind === "slate");
        // A quiet tune keeps another channel's banner (a flip in hand); any other takes down what was up.
        if (quiet) clearBannerOf(air.channel);
        else clearBanner();
        setStatus(cardFor(gone ? GONE : identOf(air), air));
        if (air.kind === "slate") armNextUpRef.current(air);
      } else {
        airing.current = { channel: number, blockStartMs: air.blockStartMs };
        onAirNow.current = air;
        transport.current = new LiveTransport(
          kept?.block ?? {
            startMs: air.blockStartMs,
            endMs: air.blockEndMs,
            itemId: air.itemId,
            mediaStartOffsetMs: air.offsetMs - (nowTune - air.blockStartMs),
          },
        );
        const fromMs = kept?.mediaMs ?? air.offsetMs;
        if (kept !== undefined) {
          // Paused before its picture, and held as a broken paused picture if none comes (Fire `tunePaused`).
          transport.current.startPaused(fromMs, nowTune);
          pictured.current = transport.current;
          if (kept.watched !== null) reporting.current?.seed(kept.watched);
        }
        // A stand-in is never reported.
        if (!kept?.fill) {
          reporting.current?.tuned(
            number,
            air.blockStartMs,
            air.itemId,
            fromMs,
          );
        }
        // The old player is let go now, while the new stream is asked for, so its teardown and the settle wait overlap the
        // describe and are not in front of the new player (Fire stops it at the ask too). Only for a channel change: a seek,
        // a restart of the same channel and the fallback keep theirs (the fallback reuses it, `dropEngine`). `stop()` is the
        // full release, not awaited: the next `start` queues behind it and makes a new player (#124).
        if (RELEASE_AT_TUNE_ASK && channelChange) {
          // Debug builds only: the old player's release began at the ask, not at the answer.
          trace("tune:release");
          // One player across tunes: only its engine is let go now (the player, its surface and captions stay).
          if (reuseAcrossRef.current) controller.current?.dropEngine();
          else stopPlayer();
        }
        startAt(air, fromMs, token, undefined, atBlockStart);
      }

      const wait = msUntilBlockEnd(air, nowTune);
      if (air.kind !== "offAir" && wait !== null) {
        // Debug builds only: the block this tune plays and when its timer is armed, in whole seconds: the second of the minute it starts
        // and ends at (blocks need not start on a minute; the guide shows minutes), its length, and the wait until the timer.
        trace("tune:block", "start", Math.floor(air.blockStartMs / 1000) % 60);
        trace("tune:block", "end", Math.floor(air.blockEndMs / 1000) % 60);
        trace(
          "tune:block",
          "length",
          Math.round((air.blockEndMs - air.blockStartMs) / 1000),
        );
        trace("tune:block", "wait", Math.round(wait / 1000));
      }
      if (wait !== null) {
        blockTimer.current = setTimeout(() => {
          const now = vnow();
          const behind = transport.current?.behind === true;
          // Debug builds only: the block's timer ran, how many whole seconds after the block's end (a late switch shows here), and
          // whether the viewer was behind (then nothing is tuned: the transport's own tick catches up).
          trace(
            "block:end",
            behind ? "behind" : "go",
            Math.max(0, Math.round((now - (nowTune + wait)) / 1000)),
          );
          // A viewer behind stays put: the transport's own tick catches up at the item's end.
          if (behind) return;
          if (air.kind === "program" && departed.current !== null) {
            leaveRef.current(air);
            return;
          }
          // Through refs: a lineup swapped in since this tune, and its lock, apply.
          const next =
            driftRef.current > 0
              ? onAirDriftedRef.current(
                  air.channel,
                  air.kind === "offAir" ? 0 : air.blockEndMs,
                )
              : afterBlock(refreshDaysRef.current(now), air, now);
          if (next !== null) playAirRef.current(next, true, true);
          // The lock refuses the channel this block was on (it turned on or changed): the old player must not run on.
          else if (!airAllowedRef.current(air)) holdForLock();
        }, wait);
      }
    },
    [
      showBanner,
      identOf,
      cardFor,
      clearBanner,
      clearBannerOf,
      startAt,
      endAir,
      remember,
      clearEntry,
      airAllowed,
      holdForLock,
      props.nowBannerAtBlockStart,
      props.run.source,
      vnow,
      cancelDead,
      stopPlayer,
    ],
  );
  playAirRef.current = playAir;

  // Carries out what the transport asked for, then shows what it is (`LiveTransport.line`).
  // `anew`: a seek that must describe the stream again (a track choice, and going back from one that failed).
  const applyTransport = useCallback(
    (actions: TransportAction[], anew = false) => {
      // A key or a catch-up during a cut is about the new programme: the outgoing one does not play on behind it.
      if (actions.length > 0) endCut();
      // In the same player where its stream is this item's and playing (Fire `play.control.seekTo`): no stand-by card, and
      // a paused picture stays paused. False when there is no such player.
      const seekInPlace = (air: ProgramAir, toMs: number): boolean => {
        const was = attempt.current;
        // Read before the player moves, for the ledger.
        const fromMs = controller.current?.positionMs() ?? null;
        if (
          was === null ||
          was.token !== tuneToken.current ||
          playerToken.current !== was.token ||
          was.air.itemId !== air.itemId ||
          !airAllowed(air) ||
          controller.current?.seek(toMs) !== true
        ) {
          return false;
        }
        reporting.current?.seeking(fromMs, toMs);
        pendingSeek.current = toMs;
        seekingInPlace.current = true;
        goingLive.current = false;
        // A fallback of this stream starts at this seek's target.
        attempt.current = { ...was, offsetMs: toMs };
        driftTraced.current = was.token;
        bannerAtPlay.current = null;
        // No switch is on its way: the strip says "Seeking" for this one.
        switchToken.current = 0;
        // Refs alone changed: draw the arc now.
        setSeekTick((n) => n + 1);
        return true;
      };
      // The viewer asks a broken paused picture to play (Fire `playAfterBreak`). At the cut, what is on now; else the one retry of
      // the block, or of the stand-in's piece; with it taken, what is on now once the block is over, else the programme is given up.
      const unhold = (
        air: ProgramAir,
        toMs: number | null,
      ): "tune" | "live" | "lost" => {
        heldBroken.current = -1;
        // The new tune has to show its own picture before it can be held again.
        pictured.current = null;
        if (toMs !== null && transport.current?.atCut(toMs) === true) {
          return "live";
        }
        const key =
          fill.current?.token === tuneToken.current
            ? `${blockKey(air)}:${air.itemId}`
            : blockKey(air);
        if (retried.current !== key) {
          retried.current = key;
          return "tune";
        }
        if (vnow() >= air.blockEndMs) return "live";
        transport.current = null;
        setTransportLine("");
        loseRef.current();
        return "lost";
      };
      // Sought to live and played in the same player, as Fire `BehindPlay.goLive`; false when there is no such player.
      const goLiveInPlace = (
        air: ProgramAir,
        toMs: number,
        wasPaused?: true,
      ): boolean => {
        if (!seekInPlace(air, toMs)) return false;
        goingLive.current = true;
        if (wasPaused) {
          reporting.current?.unpaused();
          controller.current?.resume();
        }
        return true;
      };
      // Play on a held picture retunes its place: that seek takes the strip down until its picture.
      let afterHold = false;
      const queue = [...actions];
      for (const action of queue) {
        // Debug builds only: which transport action ran, and a seek's target in whole seconds (#125).
        trace(
          "transport",
          action.kind.toLowerCase(),
          action.kind === "seek" ? Math.round(action.toMs / 1000) : undefined,
        );
        switch (action.kind) {
          case "pause":
            // A viewer who pauses has left Go to live: a seek still out is made again at its own target.
            goingLive.current = false;
            // The player's position goes to the ledger only; the server is told the safe position (ADR-0018).
            reporting.current?.paused(controller.current?.positionMs() ?? null);
            controller.current?.pause();
            break;
          case "resume": {
            untended.current = null;
            reporting.current?.unpaused();
            const air = onAirNow.current;
            const t = transport.current;
            if (
              heldBroken.current !== tuneToken.current ||
              air === null ||
              t === null
            ) {
              controller.current?.resume();
            } else {
              const toMs = t.mediaAt(vnow(), null);
              const then = unhold(air, toMs);
              // The place is tuned, as a seek to it.
              afterHold = then === "tune";
              if (afterHold) queue.push({ kind: "seek", toMs });
              else if (then === "live") queue.push({ kind: "catchUp" });
            }
            break;
          }
          case "seek": {
            const air = onAirNow.current;
            // A step on a broken picture moves the place only.
            if (
              air === null ||
              (!anew && heldBroken.current === tuneToken.current)
            ) {
              break;
            }
            if (!anew && seekInPlace(air, action.toMs)) break;
            const fromMs = controller.current?.positionMs() ?? null;
            const token = ++tuneToken.current;
            // A seek on a stand-in keeps the fill-in: its piece is the one now being tuned.
            if (fill.current?.token === token - 1) fill.current.token = token;
            // No `play:drift` for a seek's picture (the viewer's own step).
            driftTraced.current = token;
            // A seek is the viewer's: its picture is not the block's first, so no banner for the block's start.
            bannerAtPlay.current = null;
            reporting.current?.seeking(fromMs, action.toMs);
            pendingSeek.current = action.toMs;
            // Fire `tuneAgain` publishes no strip; its picture brings the words back (`shown`).
            if (afterHold) {
              switchToken.current = token;
              transport.current?.hide();
            }
            startAt(air, action.toMs, token);
            break;
          }
          case "goLive":
          case "catchUp": {
            if (
              fill.current?.token === tuneToken.current ||
              departed.current !== null
            ) {
              const piece = onAirNow.current;
              const t = transport.current;
              if (
                !anew &&
                action.kind === "goLive" &&
                piece?.kind === "program" &&
                t !== null
              ) {
                // On a stand-in, live is its piece at the sitting's time, never the dead item. A channel that left has
                // no schedule to look in: live is its show.
                const toMs = TransportMath.liveMs(t.block, vnow());
                if (
                  !t.atCut(toMs) &&
                  goLiveInPlace(piece, toMs, action.wasPaused)
                ) {
                  break;
                }
              }
              // The show of a channel that left is over, or cannot be sought.
              if (departed.current !== null) {
                if (piece?.kind === "program") leaveRef.current(piece);
                break;
              }
              // The piece is over, or nothing can be sought: the next pick (Fire `holdPiece`).
              if (fillStepRef.current() !== "end") break;
            }
            const number = latest.current.channel;
            if (number === null) break;
            const now = vnow();
            const air = onAirAt(refreshDays(now), number, now);
            if (air === null) break;
            // The block that is playing is sought to its live place.
            if (
              !anew &&
              action.kind === "goLive" &&
              air.kind === "program" &&
              airing.current?.blockStartMs === air.blockStartMs &&
              goLiveInPlace(air, air.offsetMs, action.wasPaused)
            ) {
              break;
            }
            // Another block is on, or nothing can be sought: tuned at the schedule's position for it.
            airing.current = null;
            playAirRef.current(air, true);
            break;
          }
        }
      }
      const line = transport.current?.line(
        vnow(),
        controller.current?.positionMs() ?? null,
      );
      setTransportLine(line ?? "");
      setStripUp(transport.current?.visible(vnow()) === true);
      // Fire `BehindPlay.begin` drops the programme asked for ahead: it is not what follows for a viewer behind. Back at
      // live it is asked for again.
      const behind = transport.current?.behind === true;
      if (behind === wasBehind.current) return;
      wasBehind.current = behind;
      if (behind) latest.current.playback.dropNextUp?.();
      else armNextUpRef.current();
    },
    [startAt, airAllowed, refreshDays, vnow, endCut],
  );

  // A picker row chosen (#88): the source applies it to the programme on air and the stream is described again at the
  // current position, at once; the device keeps it in the background (`kept`). Nothing is done in a state the
  // keys would not act in.
  const chooseTrack = useCallback(
    (choice: TrackPickerChoice): ChooseOutcome => {
      const tracks = latest.current.playback.tracks;
      const t = transport.current;
      const idle =
        gate.current?.inBackground === true ||
        signingOut.current ||
        !mountedRef.current ||
        guideOpenRef.current;
      if (tracks === undefined || idle || t === null) {
        return {
          result: "ignored",
          retuned: false,
          kept: Promise.resolve(true),
        };
      }
      const chosen = tracks.choose(choice);
      if (chosen.verdict !== "applied") {
        return {
          result: chosen.verdict,
          retuned: false,
          kept: Promise.resolve(true),
        };
      }
      const at = t.mediaAt(vnow(), controller.current?.positionMs() ?? null);
      // A switch still waiting for its picture is over: its choice stays as made, and nothing of it is kept.
      switching.current?.settle(false);
      const { chip, label } = switchOf(choice.kind);
      const air = onAirNow.current;
      // The strip goes until the new picture is up (Fire `publishTransport(null)`).
      t.hide();
      applyTransport([{ kind: "seek", toMs: at }], true);
      switchToken.current = tuneToken.current;
      // The tune banner says what is being switched, over the snow, and the Select banner reopens on the chip at the picture.
      if (air !== null) {
        showBanner(air, true, false, at);
        setBanner((b) => (b === null ? b : { ...b, label }));
        // The guide may have the banner down: its label says the switch from this one.
        setOnItsWay((b) => (b === null ? b : { ...b, label }));
      }
      const kept = new Promise<boolean>((resolve) => {
        switching.current = {
          token: tuneToken.current,
          atMs: at,
          chip,
          phase: "new",
          chosen,
          settle: (saved) => {
            if (switching.current?.chosen === chosen) switching.current = null;
            resolve(saved);
          },
        };
      });
      return { result: "applied", retuned: true, kept };
    },
    [applyTransport, vnow, showBanner],
  );

  // What the picker UI calls (#88).
  // Null while the screen is not mounted, and when the source has nothing to choose from.
  const hasTracks = playback.tracks !== undefined;
  useEffect(() => {
    if (trackChooser === undefined || !hasTracks) return undefined;
    trackChooser.current = {
      playing: () => latest.current.playback.tracks?.playing() ?? null,
      choose: chooseTrack,
    };
    return () => {
      trackChooser.current = null;
    };
  }, [trackChooser, hasTracks, chooseTrack]);

  // Plays what is on `number` now.
  const tune = useCallback(
    (number: number) => {
      const now = Date.now();
      const air = onAirAt(refreshDays(now), number, now);
      if (air !== null) playAir(air, false);
    },
    [playAir, refreshDays],
  );

  refreshDaysRef.current = refreshDays;

  // The settler is built once: it tunes with the latest `tune`, so a new lineup's lock and days apply to a settled flip.
  const tuneRef = useRef(tune);
  tuneRef.current = tune;

  if (settler.current === null) {
    settler.current = new FlipSettler(
      realTimers,
      SETTLE_MS,
      (number) => {
        // Debug builds only: a flip that settled, and the channel it settled on (the app's own number).
        trace("flip:settle", undefined, number);
        // Debug builds only (the stamps are read by the first-frame line alone): this tune was made by a settled flip, the press to now.
        pendingKk.current = keyAt.current > 0 ? Date.now() - keyAt.current : -1;
        try {
          tuneRef.current(number);
        } finally {
          pendingKk.current = -1;
        }
      },
      FLIP_RELEASE_FALLBACK_MS,
    );
  }

  // The screen's opening tune is under way: the flips pressed before it (the queue) are applied now, in order, as one flip from `first`
  // (the settle starts now). Only that tune calls this, with the queue it took: any other tune, the guide opening, the app leaving
  // for the background and the screen's teardown empty the queue instead, so a stale press is never applied relative to some other channel.
  const flushEarlyFlips = useCallback(
    (first: number, presses: readonly ("up" | "down")[]) => {
      if (presses.length === 0) return;
      const now = Date.now();
      const current = refreshDaysRef.current(now);
      // A flip key still down when the tune starts is a held key (its last press is the one down): the settler waits for its release
      // and the held key's grid starts, as for a press made after the first tune.
      const downKey =
        keyDown.current === null
          ? null
          : pictureKeyOf(keyDown.current, debugBuild);
      const heldKey = downKey === "flipUp" || downKey === "flipDown";
      let shown: number | null = null;
      presses.forEach((direction, i) => {
        const downAt = heldKey && i === presses.length - 1 ? now : undefined;
        shown =
          settler.current?.press(current, first, direction, downAt) ?? shown;
      });
      if (heldKey) {
        heldFlip.current.press(now);
        hold.current = { downs: 1, steps: 0, otherReleases: 0 };
      }
      // The look-ahead keeps the neighbour in the direction of the last flip (as for a press made after the first tune).
      lastFlip.current = presses[presses.length - 1];
      // Debug builds only: how many held flips were applied (a whole number).
      trace("flip:early", undefined, presses.length);
      if (shown !== null) {
        const air = onAirAt(current, shown, now);
        if (air !== null) showBanner(air, false, true);
      }
    },
    [showBanner, debugBuild],
  );

  // Feeds the app's background and foreground changes to the gate. It runs before the screen's first tune (below), so a
  // screen that opens while the app is already in the background enters the gate first and tunes nothing.
  // The gate is made during render, so it is there by the time effects run.
  useEffect(() => watchBackground(gate.current!, appState), [appState]);

  // Tunes the channel the screen opens on: the wanted one when it is on the air, else the first.
  const openChannel = useCallback(() => {
    const wanted = props.startChannel ?? null;
    // Any tune made after this point (a guide pick, a typed number, a flip, the app leaving) moves the token: the opening tune then
    // finds something already tuned and does not replace it.
    const openedAt = tuneToken.current;
    const open = (first: number | null, firstVisit = false) => {
      // The queue goes with this tune (any other tune empties it): it is applied from `first`, once the tune has started. It is taken
      // first because it must be emptied whatever happens next.
      const queued = earlyFlips.current;
      earlyFlips.current = [];
      if (tuneToken.current !== openedAt) return;
      noneOn.current = first === null;
      if (first !== null) {
        tune(first);
        // Only when the tune started (it does not in the background, while signing out, or for a channel with nothing on air): a press
        // made in the background, before the screen could tune, is dropped with the queue.
        if (tuneToken.current !== openedAt) {
          if (firstVisit && (props.firstVisitGuide ?? FIRST_VISIT_GUIDE)) {
            // The guide covers the picture: a press made before the first channel is not applied under it.
            openGuide();
            setFirstVisitNote(true);
          } else {
            flushEarlyFlips(first, queued);
          }
        }
      } else {
        // None to open on: the lock refuses every channel there is (then it opening again opens one), or there are none.
        // A channel locked without Pro is not Family Mode's: it does not count.
        const locked =
          kidsLockActive(kidsLockRef.current) &&
          firstChannel(
            rawDaysRef.current.filter(
              (d) => !proLocked.has(d.channel.id.value),
            ),
          ) !== null;
        heldByLock.current = locked;
        // A new lineup can leave none while a channel plays (#748): it does not play on under the card.
        dropTune();
        latest.current.playback.release?.();
        clearBanner();
        setStatus(
          locked ? { kind: "card", text: CARD_TEXT.locked } : NO_CHANNELS,
        );
      }
    };
    const openFrom = (saved: SavedChannel | null, readOk: boolean) => {
      if (!mountedRef.current) return;
      const held = latest.current.days;
      const number = openChannelFor(
        held,
        saved,
        kidsLockActive(kidsLockRef.current),
      );
      // Debug builds only: how the screen opened (the app's own number).
      trace(
        "lastchannel:open",
        saved === null ? "none" : "saved",
        number ?? undefined,
      );
      // The channel opened on is already the kept one: no write for it. Nor when the record was not read in time, so the
      // stand-in does not replace it; the viewer's next channel change is kept.
      const day = number === null ? undefined : dayOfChannel(held, number);
      if (!readOk || (saved !== null && day?.channel.id.value === saved.id)) {
        rememberedNumber.current = number;
      }
      // A first visit: the store answered and had no last channel.
      open(number, readOk && saved === null);
    };
    const chosen =
      wanted !== null && flipOrder(latest.current.days).includes(wanted);
    const keeper = lastChannelRef.current;
    if (chosen || keeper === null) {
      open(chosen ? wanted : openChannelFor(latest.current.days, null));
      return;
    }
    // The viewer chose no channel: the last one watched, else its neighbour, else the first (Fire's choose). A store that
    // hangs must not hold the screen on a blank: after a short wait it opens on the first channel, and an answer that comes
    // later is ignored.
    let opened = false;
    const finish = (saved: SavedChannel | null, readOk: boolean) => {
      clearTimeout(timer);
      if (opened) return;
      opened = true;
      openFrom(saved, readOk);
    };
    const timer = setTimeout(() => {
      finish(null, false);
    }, LAST_CHANNEL_READ_MS);
    keeper.read().then(
      (saved) => {
        finish(saved, true);
      },
      () => {
        finish(null, false);
      },
    );
    // Only when the screen opens: a later startChannel is a new screen (the caller remounts it). `openGuide` and the other callbacks used
    // here are stable (their dependencies are), so the list is the two that can change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tune, flushEarlyFlips]);

  // The programme after `on` on its channel, past every station break and ident before it. `dayEnd` when the day is over
  // first and `tomorrow` (the days from that moment) is not given; null when nothing follows.
  const programmeAfter = (
    on: Exclude<OnAir, { kind: "offAir" }>,
    tomorrow?: readonly ChannelDay[],
  ) => {
    let days = latest.current.days;
    let last = on;
    for (;;) {
      const next = afterBlock(days, last, last.blockEndMs);
      if (next?.kind === "program") return next;
      if (next?.kind === "slate") last = next;
      else if (next?.reason !== "dayOver") return null;
      else if (tomorrow === undefined) {
        return { kind: "dayEnd" as const, atMs: last.blockEndMs };
      } else if (days !== tomorrow) days = tomorrow;
      else return null;
    }
  };
  // Fire's `NextUp`: that programme is asked for a lead before it starts, so the cut has no wait for the server in it
  // (#815). Armed again each time a picture comes up, on a tune into a station break or ident (`slate`), and when a viewer
  // behind is back at live.
  const armNextUp = (
    slate?: Extract<OnAir, { kind: "slate" }>,
    tomorrow?: readonly ChannelDay[],
  ) => {
    if (nextUpTimer.current !== null) clearTimeout(nextUpTimer.current);
    const on = slate ?? onAirNow.current;
    const token = tuneToken.current;
    if (on === null || fill.current?.token === token) return;
    const soon = programmeAfter(on, tomorrow);
    if (soon === null) return;
    const ask = () => {
      const prepare = latest.current.playback.prepare;
      if (prepare === undefined || tuneToken.current !== token) return;
      if (gate.current?.inBackground || signingOut.current) return;
      if (transport.current?.behind === true || !airAllowedRef.current(on)) {
        return;
      }
      // The first programme of a new day: that day is built first, paced as the background preparation is (which has
      // usually made it already), and the look-ahead armed again with it.
      if (soon.kind === "dayEnd") {
        const at = BigInt(soon.atMs);
        const ready =
          run.prepareDays?.(at, {
            isLive: () => mountedRef.current && !signingOut.current,
          }) ?? Promise.resolve();
        ready
          .then(() => {
            if (tuneToken.current !== token) return;
            armNextUpRef.current(slate, visibleOf(run.daysAt(at)));
          })
          .catch(() => {
            // Not built (given up, or it threw): the cut builds it, as before.
          });
        return;
      }
      // Read again: a lineup or a lock swapped in since applies.
      const next = programmeAfter(on, tomorrow);
      if (next?.kind !== "program" || !airAllowedRef.current(next)) return;
      prepare.call(
        latest.current.playback,
        next.itemId,
        next.blockStartMs - vnow() + PRE_RESOLVE_SLACK_MS,
        false,
        true,
      );
    };
    const startsMs = soon.kind === "program" ? soon.blockStartMs : soon.atMs;
    const wait = startsMs - PRE_RESOLVE_LEAD_MS - vnow();
    if (wait > 0) nextUpTimer.current = setTimeout(ask, wait);
    else ask();
  };
  armNextUpRef.current = armNextUp;

  // Once the picture plays, and only if the viewer is not choosing: the next channel up and down are described ahead, with the time left in
  // their block (the source keeps them a short while for a flip). Nothing is asked in the background, while signing out, or for a
  // neighbour that is in a slate or off air; the source never reports a failure of it.
  lookAheadRef.current = () => {
    if (lookAheadTimer.current !== null) clearTimeout(lookAheadTimer.current);
    armNextUp();
    const prepare = latest.current.playback.prepare;
    const tuned = latest.current.channel;
    if (prepare === undefined || tuned === null) return;
    if (settler.current?.choosing === true) return;
    if (gate.current?.inBackground || signingOut.current) return;
    const now = Date.now();
    const dayList = refreshDays(now);
    // The neighbours come from the days the lock lets through. A tuned channel it refuses has none, and each neighbour is asked again: the
    // days may be a moment older than the lock.
    const on = onAirNow.current;
    if (on !== null && !airAllowed(on)) return;
    // The neighbour in the direction of the last flip (down before any, as in the Fire) has its bytes kept too; the other is only
    // described. With one neighbour for both directions, that one.
    const neighbours = new Map<number, boolean>();
    for (const direction of ["up", "down"] as const) {
      const next = stepChannel(dayList, tuned, direction);
      if (next === null || next === tuned) continue;
      neighbours.set(
        next,
        (neighbours.get(next) ?? false) || direction === lastFlip.current,
      );
    }
    // Fire `keepAround`: looked again when the first neighbour's block ends, so a flip long after still finds an answer.
    let soonest: number | null = null;
    for (const [next, warm] of neighbours) {
      const air = onAirAt(dayList, next, now);
      if (air === null || air.kind === "offAir" || !airAllowed(air)) continue;
      soonest = Math.min(soonest ?? air.blockEndMs, air.blockEndMs);
      if (air.kind !== "program") continue;
      prepare.call(
        latest.current.playback,
        air.itemId,
        air.blockEndMs - now,
        warm,
      );
    }
    if (soonest !== null) {
      const token = tuneToken.current;
      lookAheadTimer.current = setTimeout(
        () => {
          if (tuneToken.current === token) lookAheadRef.current();
        },
        soonest - now + LOOK_AGAIN_SLACK_MS,
      );
    }
  };

  // The tune's one fallback: when the policy allows it, the failed stream is stopped and described again as the decision says.
  fallbackRef.current = (trigger) => {
    const was = attempt.current;
    const decision = fallback.current.decide(was, trigger, tuneToken.current);
    if (was === null || decision === null) return false;
    fallback.current.take(was.token);
    // A copy that failed on the player itself (a player or decode error: the codec's word, unlike a server error, a timeout or a
    // refusal) is remembered for its item, so its next tunes and seeks go straight to a transcode.
    // A plain 500 on the copy that then ran the fallback is remembered the same way (`REMEMBER_AFTER_SERVER_ERROR`): a missing file
    // answers 500 on a segment, and a repeat tune would only retry the copy first. The other 5xx (501 to 504 and the rest: a gateway
    // timeout, a server restarting, overload) are usually short-lived and could pin the item to transcodes under load, so they are not;
    // nor is no status (a network failure), a 4xx (the session's 401 and 403, a 404, 408, 429) or a landing miss.
    if (
      trigger.kind === "error" &&
      (trigger.failure === "player" ||
        (REMEMBER_AFTER_SERVER_ERROR &&
          trigger.failure === "stream" &&
          trigger.httpStatus !== undefined &&
          trigger.httpStatus === SERVER_ERROR_REMEMBERED))
    ) {
      latest.current.playback.rememberFailedCopy?.(
        was.air.itemId,
        was.sessionKey,
      );
    }
    // Debug builds only: a copy that failed, replaced once by a forced transcode of the same version at the same place.
    trace("play:fallback");
    // A paused viewer's replacement is held where the picture was paused, not where the stream was last asked from.
    // Read before the engine goes. Not after a missed landing: the player's position is the wrong one then.
    const t = transport.current;
    // A seek still out says where the viewer is, not the player.
    const from =
      trigger.kind === "error" && t?.paused === true
        ? (pendingSeek.current ??
          t.mediaAt(vnow(), controller.current?.positionMs() ?? null))
        : was.offsetMs;
    // The abandoned encode is stopped by the source's next describe, before its request (`PlaybackSource.describe`). The
    // player stays: its engine is torn down now, while the next stream is asked for, and the new stream plays on it.
    controller.current?.dropEngine();
    startAt(was.air, from, was.token, decision);
    return true;
  };

  seekAnewRef.current = (toMs) =>
    applyTransport(
      [goingLive.current ? { kind: "goLive" } : { kind: "seek", toMs }],
      true,
    );
  // A switch's new choice did not play (the describe failed or found nothing, the player failed or timed out, even after the tune's one
  // fallback): the choice is undone and the previous one is tuned again at the same place (Fire `Switching.kt` `retuneTo`). If that does not
  // play either the play is lost, as any failed tune is: nothing is left waiting, and the screen's own failure path runs.
  retreatRef.current = (token) => {
    const sw = switching.current;
    if (sw === null || sw.token !== token) return false;
    if (sw.phase === "back") {
      sw.settle(false);
      return false;
    }
    if (onAirNow.current === null) {
      sw.settle(false);
      return false;
    }
    sw.chosen.revert();
    sw.phase = "back";
    stopPlayer();
    applyTransport([{ kind: "seek", toMs: sw.atMs }], true);
    sw.token = tuneToken.current;
    switchToken.current = tuneToken.current;
    return true;
  };

  // The picture of a switch's tune plays (Fire `Switching.kt`): a new choice that took is kept on the device; the Select banner reopens
  // on the chip used (Fire `showWatching`), reading "Couldn't switch" when the previous choice is what plays. A switch whose tune was
  // overtaken (another tune, a flip) is over and keeps nothing.
  landedRef.current = (token) => {
    const sw = switching.current;
    if (sw === null) return;
    if (sw.token !== token) {
      sw.settle(false);
      return;
    }
    const failed = sw.phase === "back";
    if (failed) sw.settle(false);
    else void sw.chosen.keep().then(sw.settle);
    switching.current = null;
    const pickers = lookAtTracks();
    const hasLast =
      recallTarget(history.current, refreshDays(Date.now())) !== null;
    const row: RowState = {
      hasLast,
      focus: null,
      pickers,
      picker: null,
      failed: failed ? sw.chip : null,
    };
    const focus = itemsOf(transport.current?.behind === true, hasLast, pickers);
    const first = focus.includes(sw.chip) ? sw.chip : (focus[0] ?? null);
    if (first === null && pickers === null) return;
    rowFocus.current = first;
    setBanner((b) =>
      b === null ? b : { ...b, row: { ...row, focus: first } },
    );
    armBanner(ACTIONS_MS);
  };

  // A paused picture that fails, the player or the describe of its new stream, shows no card and is not retuned (Fire
  // `heldBroken`): the strip keeps "Paused", steps move the place and Play tunes it.
  holdRef.current = (keepPicture) => {
    const t = transport.current;
    if (
      t?.paused !== true ||
      pictured.current !== t ||
      onAirNow.current === null
    ) {
      return false;
    }
    heldBroken.current = tuneToken.current;
    t.hold(vnow());
    attempt.current = null;
    pendingSeek.current = null;
    bannerAtPlay.current = null;
    snowFrom.current = null;
    // A banner or picker up goes: nothing on it can be chosen now.
    clearBanner();
    reporting.current?.failed();
    controller.current?.dropPosition();
    if (keepPicture) {
      // Nothing more it says counts, and it is not sought again: Play tunes anew, which stops it.
      playerToken.current = KEPT_FOR_FRAME;
    } else {
      stopPlayer();
      latest.current.playback.release?.();
    }
    setStatus({ kind: "playing" });
    setTransportLine(t.line(vnow(), null));
    setStripUp(true);
    return true;
  };

  loseRef.current = () => {
    // Tuning the same channel again is a retry.
    airing.current = null;
    pendingSeek.current = null;
    bannerAtPlay.current = null;
    reporting.current?.failed();
    setStatus(TROUBLE);
    // Nothing plays now: the failed player is stopped (Shaka does not retry an on-demand stream after an error event,
    // #182, so it would only sit there holding the decoder) and the source frees the failed stream's transcode, as for
    // a slate.
    stopPlayer();
    latest.current.playback.release?.();
    deadRef.current();
  };

  // The block's one retry (see `retried`): the same block again from the clock, under the snow.
  retryRef.current = () => {
    const air = onAirNow.current;
    if (air === null) return false;
    // Playing behind live, a programme or a stand-in (Fire `BehindPlay.retry`): tuned again at its place, not at live.
    // It is a broken picture that asks to play at once, so the retry, the cut and giving up go as for a paused one.
    const t = transport.current;
    if (air.kind === "program" && t?.behind === true && !t.paused) {
      t.broke(
        vnow(),
        pendingSeek.current ?? controller.current?.positionMs() ?? null,
      );
      heldBroken.current = tuneToken.current;
      reporting.current?.failed();
      stopPlayer();
      latest.current.playback.release?.();
      applyTransport([{ kind: "resume" }]);
      return true;
    }
    // A stand-in that fails live is not retried: it is the next pick's turn (`pieceFailed`).
    if (fill.current?.token === tuneToken.current) return false;
    const key = blockKey(air);
    if (retried.current === key) return false;
    retried.current = key;
    const now = vnow();
    const fresh = onAirAt(refreshDays(now), air.channel, now);
    // The block is over, or another one is on: there is nothing to retry.
    if (
      fresh === null ||
      fresh.kind !== "program" ||
      fresh.blockStartMs !== air.blockStartMs
    ) {
      return false;
    }
    // Debug builds only: the one retry of a block.
    trace("tune:retry");
    reporting.current?.failed();
    pendingSeek.current = null;
    stopPlayer();
    latest.current.playback.release?.();
    airing.current = null;
    playAirRef.current(fresh, true);
    return true;
  };

  // The next step of the stand-ins of a dead block (Fire `fillIn`): the piece on at the sitting's time, joined at its position; the block's
  // timer, still armed, ends them and plays what follows; no piece or two failures hold the ident card.
  const fillStep = useCallback(() => {
    const f = fill.current;
    if (f === null) return "none";
    if (f.timer !== null) clearTimeout(f.timer);
    f.timer = null;
    const at = vnow();
    const dead = f.dead;
    if (f.pieces === null) {
      const day = latest.current.days.find(
        (d) => d.channel.id.value === dead.channelId,
      );
      f.pieces =
        day === undefined
          ? []
          : standIns(
              day,
              { startMs: dead.blockStartMs, endMs: dead.blockEndMs },
              f.state.exclude as ReadonlySet<CanonicalId>,
              latest.current.describe,
            );
    }
    const step = nextFillIn(f.state, f.pieces, at, dead.blockEndMs);
    if (step.kind === "end") {
      fill.current = null;
      return "end";
    }
    const token = ++tuneToken.current;
    f.token = token;
    setTransportLine("");
    // A stand-in is not the dead item's visit: nothing of it is reported (Fire reports no stand-in as the programme it stands in for).
    reporting.current?.leave();
    if (step.kind === "ident") {
      fill.current = null;
      endAir();
      latest.current.playback.release?.();
      clearBannerOf(f.dead.channel);
      setStatus(cardFor(identOf(f.dead), f.dead));
      return "ident";
    }
    const { piece, positionMs } = step;
    const pieceAir: ProgramAir = {
      ...dead,
      itemId: piece.itemId,
      blockStartMs: piece.startMs,
      blockEndMs: piece.endMs,
      offsetMs: positionMs,
    };
    airing.current = { channel: dead.channel, blockStartMs: piece.startMs };
    onAirNow.current = pieceAir;
    pendingSeek.current = null;
    bannerAtPlay.current = null;
    snowFrom.current = Date.now();
    transport.current = new LiveTransport({
      startMs: piece.startMs,
      endMs: piece.endMs,
      itemId: piece.itemId,
      mediaStartOffsetMs: positionMs - (at - piece.startMs),
    });
    showBanner(pieceAir, true);
    startAt(pieceAir, positionMs, token);
    // The piece's end, unless the viewer is behind in it (the transport's catch-up goes on from there); a seek or track pick moved `f.token`.
    f.timer = setTimeout(() => {
      if (
        fill.current === f &&
        f.token === tuneToken.current &&
        transport.current?.behind !== true
      ) {
        fillStepRef.current();
      }
    }, piece.endMs - at);
    return "play";
  }, [vnow, endAir, identOf, cardFor, clearBannerOf, showBanner, startAt]);
  fillStepRef.current = fillStep;

  // A tune is dead (Fire `deadItem`, and `fillIn` when a stand-in is): after the slate's hold, move on to the next show when 30 minutes or
  // less of the block is left, else play stand-ins.
  deadRef.current = () => {
    const token = tuneToken.current;
    const air = onAirNow.current;
    if (air === null || air.kind !== "program") return;
    // The dead block's visit ends before the slate, so no check-in reports it as playing (Fire `visiting.leave`, `deadItem`).
    reporting.current?.leave();
    const f = fill.current;
    if (f !== null && f.token === token) {
      f.state = pieceFailed(f.state, air.itemId);
      f.pieces = null;
      fillStep();
      return;
    }
    cancelDead();
    // The slate's hold shows the card for what comes next (Fire `deadItem`: `TechnicalDifficulties(upNext(onAir))`).
    if (air.blockEndMs > vnow()) {
      clearBannerOf(air.channel);
      setStatus((s) => cardFor(s, air));
    }
    afterDeadItem(
      air.blockEndMs - vnow(),
      (ms) =>
        new Promise((resolve) => {
          deadTimer.current = setTimeout(resolve, ms);
        }),
      () =>
        tuneToken.current !== token ||
        !mountedRef.current ||
        signingOut.current,
    ).then((outcome) => {
      if (outcome === "moveOn") {
        // The next show plays from its start: the sitting now runs ahead of the clock.
        if (driftRef.current === 0) {
          const day = dayOfChannel(latest.current.days, air.channel);
          driftLimit.current = day ? Number(day.day.endMs) : Infinity;
        }
        driftRef.current = driftAfterMoveOn(
          driftRef.current,
          air.blockEndMs,
          Date.now(),
        );
        const next = onAirDriftedRef.current(air.channel);
        if (next !== null) playAirRef.current(next, true, true);
      } else if (outcome === "fillIn") {
        fill.current = {
          dead: air,
          state: startFillIn(air.itemId),
          pieces: null,
          token,
          timer: null,
        };
        fillStepRef.current();
      }
    });
  };

  // Back from the background: the channel that was on, or the opening one when the screen opened while away.
  retuneRef.current = () => {
    const back = latest.current.channel;
    // A channel that left the lineup while away has nothing to tune: its neighbour is opened.
    if (back !== null && dayOfChannel(latest.current.days, back)) tune(back);
    else openChannel();
  };

  resumePlaceRef.current = () => {
    const kept = keptRef.current;
    keptRef.current = null;
    if (kept === null || kept.air.channel !== latest.current.channel) {
      return false;
    }
    const now = Date.now();
    const back = keptReturn(refreshDays(now), kept, now, PAUSE_HOLD_MS);
    if (back === null) return false;
    playAirRef.current(back.air, false, false, {
      ...kept,
      mediaMs: back.placeMs,
    });
    // The strip says "Paused" from the start.
    applyTransport([]);
    return true;
  };

  leaveRef.current = (air) => {
    const left = departed.current;
    departed.current = null;
    const next =
      left === null ? null : openChannelFor(latest.current.days, left);
    if (next === null) {
      openChannel();
      return;
    }
    // Not `dropTune()`: a flip the viewer has in hand goes on.
    const token = ++tuneToken.current;
    cancelDead();
    endAir();
    latest.current.playback.release?.();
    setTransportLine("");
    setStatus(cardFor(stationCard(nowOnSpec(air.name, next)), air));
    if (blockTimer.current !== null) clearTimeout(blockTimer.current);
    blockTimer.current = setTimeout(() => {
      if (tuneToken.current === token) tuneRef.current(next);
    }, SLATE_HOLD_MS);
  };

  // Tune the first channel when the screen opens: once. A new `run` (a library change) changes `openChannel` too, and must not re-open.
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    openChannel();
  }, [openChannel]);

  // A lineup built by a library change replaces the days under the screen (Fire: the guide reloads in place and the sitting plays on, the
  // Settings sheet stays up): the channel is tuned again only when the new lineup has none by its number. shortcut: by number, as `channel`
  // is; a lineup that moved another channel onto it keeps the picture until the next tune.
  const shownRun = useRef(run);
  useEffect(() => {
    if (shownRun.current === run) return;
    shownRun.current = run;
    const number = latest.current.channel;
    // The channel the screen was on, a programme, a slate or off air, by its id.
    const wasOn =
      onAirNow.current?.channelId ??
      (number === null
        ? undefined
        : dayOfChannel(rawDaysRef.current, number)?.channel.id.value);
    rawDaysRef.current = run.days;
    latest.current.days = visibleOf(run.days);
    setRawDays(run.days);
    // The channel playing is now locked without Pro (another may have taken its number): it stops at once, so nothing plays on while
    // one is picked and no lock check reads it as Family Mode's.
    const stopped = wasOn !== undefined && proLocked.has(wasOn);
    if (stopped) {
      dropTune();
      latest.current.playback.release?.();
      clearBanner();
      latest.current.channel = null;
    }
    // The channel of the show on air has left the lineup altogether: the show plays out, then `leaveRef`. Under Family Mode's
    // lock, or where another channel has taken its number, the change applies at once, as before.
    const on = onAirNow.current;
    const playsOut =
      !stopped &&
      !gate.current?.inBackground &&
      !kidsLockActive(kidsLockRef.current) &&
      on?.kind === "program" &&
      vnow() < on.blockEndMs &&
      dayOfChannel(latest.current.days, on.channel) === undefined &&
      !latest.current.days.some((d) => d.channel.id.value === on.channelId);
    departed.current = playsOut
      ? { id: on.channelId, number: on.channel }
      : null;
    if (playsOut) return;
    if (
      stopped ||
      noneOn.current ||
      (number !== null &&
        dayOfChannel(latest.current.days, number) === undefined)
    ) {
      // Away, nothing is tuned: with no channel on, the return opens one.
      if (gate.current?.inBackground) latest.current.channel = null;
      else openChannel();
    }
  }, [run, visibleOf, openChannel, proLocked, dropTune, clearBanner, vnow]);

  // The lock changed (turned on, its cap moved, the hours put the TV off the air): the channel on is asked again. Refused, it is stopped
  // and its source released; a lock that lets it back tunes it again (or opens a channel, when none was open).
  useEffect(() => {
    const number = latest.current.channel;
    const on = onAirNow.current;
    // A programme on air is asked by its channel's id (a renumbering since cannot make this approve another channel); a slate or an
    // off-air channel has no programme, so it is asked by its number.
    // Only an active lock refuses here: a channel newly locked without Pro was stopped by the new lineup, above.
    const refused =
      kidsLockActive(kidsLockRef.current) &&
      (on !== null
        ? !airAllowed(on)
        : number !== null &&
          !channelAllowed(dayOfChannel(rawDaysRef.current, number)?.channel));
    // A question to sign out that is up when the lock turns on is closed: Family Mode switches Sign out off.
    if (kidsLockActive(kidsLock) && !signingOut.current) setAskSignOut(false);
    if (refused) {
      holdForLock();
    } else if (heldByLock.current) {
      heldByLock.current = false;
      // In the background nothing is tuned: the return from it tunes the channel (or opens one).
      if (!gate.current?.inBackground) {
        if (number === null) openChannel();
        else retuneRef.current();
      }
    }
  }, [kidsLock, channelAllowed, airAllowed, holdForLock, openChannel]);

  // Everything is released when the screen goes: timers, a flip that has not settled, the player and its feed.
  useEffect(
    () => () => {
      // Nothing can step or seek from here on (crew:security on #134).
      dropTune();
      if (bannerTimer.current !== null) clearTimeout(bannerTimer.current);
      if (snowTimer.current !== null) clearTimeout(snowTimer.current);
      reporting.current?.close();
    },
    [dropTune],
  );

  // What the source holds elsewhere (a server transcode) is freed when the screen goes, or the source is replaced.
  useEffect(
    () => () => {
      playback.release?.();
    },
    [playback],
  );

  // A replaced source ends the tune (#173): what it was describing or playing belonged to the old source, which the
  // effect above has just released. The token moves on, so the old source's late answer (even "nothing to play") is
  // ignored, and the channel that was on is tuned again on the new one (nothing is tuned while the app is away: it
  // happens on the return).
  const sourceOfTune = useRef(playback);
  useEffect(() => {
    if (sourceOfTune.current === playback) return;
    sourceOfTune.current = playback;
    dropTune();
    retuneRef.current();
  }, [playback, dropTune]);

  // The guide's clock (the header and the Now marker), moved at each minute boundary, as the Fire's tick is due at the next minute
  // (GuideViewModel.tickLoop): a timer started on a fixed 60 s interval showed the minute of its last tick for most of each minute.
  // Each wake is re-armed from the wall clock, so a timer that fires a little early just ticks again a moment later.
  const tickClock = useCallback(() => {
    // Nothing is drawn while the app is in the background.
    if (gate.current?.inBackground) return;
    const now = Date.now();
    setNowMs(now);
    refreshDays(now);
  }, [refreshDays]);
  const tickClockRef = useRef(tickClock);
  tickClockRef.current = tickClock;
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const arm = () => {
      timer = setTimeout(
        () => {
          tickClock();
          arm();
        },
        CLOCK_TICK_MS - (Date.now() % CLOCK_TICK_MS),
      );
    };
    arm();
    return () => clearTimeout(timer);
  }, [tickClock]);

  // The transport's clock: a step that fell due to settle, and the catch-up when a behind play reaches the block's end.
  useEffect(() => {
    const timer = setInterval(() => {
      const t = transport.current;
      if (t === null) return;
      applyTransport(t.tick(vnow(), controller.current?.positionMs() ?? null));
    }, TRANSPORT_TICK_MS);
    return () => clearInterval(timer);
  }, [applyTransport, vnow]);

  // Flip, banner, the transport keys and the debug screen, from the picture only: the guide takes its own keys.
  // A media control command (a remote transport key the platform also saw, or a voice command): the same live rules as
  // the keys, applied once.
  const onMediaCommand = useCallback(
    (command: LiveCommand) => {
      // The same gates as the keys (crew:security on #134): nothing while the guide is open, while a sign-out finishes
      // the session's work, or once the screen has gone.
      if (guideOpenRef.current || signingOut.current || !mountedRef.current) {
        trace("kmc", "ignored");
        return;
      }
      const now = Date.now();
      if (!commandGate.current.accept(command, now)) {
        trace("kmc", "echo");
        return;
      }
      trace("kmc", command);
      const t = transport.current;
      // While a flip's number is still moving the picture up is the channel being left (Fire `routeTransport`).
      if (t === null || settler.current?.choosing === true) return;
      const positionMs = controller.current?.positionMs() ?? null;
      switch (command) {
        case "toggle":
          applyTransport(t.toggle(vnow(), positionMs));
          break;
        case "play":
          applyTransport(t.play(vnow(), positionMs));
          break;
        case "pause":
          applyTransport(t.pause(vnow(), positionMs));
          break;
        case "ahead":
        case "back":
          applyTransport([
            ...t.stepKey(command, vnow(), positionMs, false),
            ...t.stepReleased(vnow()),
          ]);
          break;
      }
    },
    [applyTransport, vnow],
  );
  const onMediaCommandRef = useRef(onMediaCommand);
  onMediaCommandRef.current = onMediaCommand;
  useEffect(() => {
    let handler: LiveMediaControlHandler | null = null;
    try {
      handler = new LiveMediaControlHandler((command) =>
        onMediaCommandRef.current(command),
      );
      setMediaControlTarget({
        componentInstance: appState.getComponentInstance(),
        handler,
      });
    } catch {
      // No component instance: the platform's own controls stay in charge; the keys still work.
    }
    return () => {
      if (handler !== null) clearMediaControlTarget(handler);
    };
  }, [appState]);

  useTVEventHandler(
    unlessOpening((event) => {
      // Debug builds only: every remote key the live screen is handed (a picture key, or "other") and whether it is the
      // press (0) or the release (1). Flips went unanswered on the stick with no trace at all.
      const seen = pictureKeyOf(
        event.eventType,
        debugBuild,
        props.oneWayPlayPause,
      );
      // Not while the PIN pad is up, nor for the keys that went down while it was up until each of them comes up: the key names (the D-pad's, the
      // digits, how many "other" presses) are then a PIN, and no PIN ever reaches a trace, however it was typed. The release of the last digit is held
      // too (the pad may close at once), and so is the release of an earlier key still down when it did (a rollover); a key pressed after the pad
      // closed is traced as ever.
      const padUp = padKeys.current !== null;
      if (padUp) {
        padTraceHold.current = true;
        if (event.eventKeyAction !== 1)
          padKeysDown.current.add(event.eventType);
        else padKeysDown.current.delete(event.eventType);
      }
      const quiet =
        padUp ||
        (padTraceHold.current && padKeysDown.current.has(event.eventType));
      keyQuiet.current = quiet;
      if (!padUp && padTraceHold.current && event.eventKeyAction === 1) {
        padKeysDown.current.delete(event.eventType);
        // Nothing is down from the pad's time (or nothing was recorded, a release the pad's opening press left): the hold is over.
        if (padKeysDown.current.size === 0) padTraceHold.current = false;
      }
      if (!quiet) {
        trace(
          "tv:key",
          seen === null ? eventWordOf(event.eventType) : seen.toLowerCase(),
          event.eventKeyAction,
        );
        // Debug builds only: the key's own name, lower-cased and kept to the trace's word rules (an odd one prints as "invalid"), so a
        // run can show which names the stick's remote and inputd-cli really deliver.
        trace(
          "tv:raw",
          String(event.eventType).toLowerCase(),
          event.eventKeyAction,
        );
      }
      // The sign-out question, else the Settings sheet, takes the presses while it is up (the guide is disabled under them, and handleKey
      // leaves the guide's keys alone). THIS is the one listener for them, and one door is chosen per event: which listener the platform calls
      // first can never send one press to both. A door that opened during this same event (its opening press) takes nothing until a later turn.
      // OK acts once per press, as Fire `remoteKeyToAct`: a held one does not cycle a row or answer the question it opened. On the PIN pad
      // so does every key but the D-pad's, a held digit or Delete among them (Fire `KidsPin`, `repeatCount == 0`). A release that never
      // comes ends the hold after the repeat window.
      let held = false;
      if (
        event.eventType === "select" ||
        (padUp && !/^(up|down|left|right)$/.test(event.eventType))
      ) {
        if (event.eventKeyAction === 1) {
          onceDown.current.delete(event.eventType);
        } else {
          const at = monotonicMs();
          const last = onceDown.current.get(event.eventType);
          held = last !== undefined && at - last <= DIGIT_REPEAT_WINDOW_MS;
          onceDown.current.set(event.eventType, at);
        }
      }
      try {
        if (event.eventKeyAction !== 1 && !held) {
          if (questionKeys.current !== null) {
            if (doorArmed.current.question)
              questionKeys.current(event.eventType);
          } else if (padKeys.current !== null) {
            if (doorArmed.current.pad) padKeys.current(event.eventType);
          } else if (settingsKeys.current !== null) {
            if (doorArmed.current.sheet) settingsKeys.current(event.eventType);
          } else if (movedKeys.current !== null) {
            if (doorArmed.current.moved) movedKeys.current(event.eventType);
          }
        }
        handleKey(event);
      } catch (e) {
        // Debug builds only (LogBox hides it there): a throw from the handler, by class, never its message.
        trace("tv:threw", errorClass(e));
      }
    }),
  );

  // A digit typed on the picture (`DIGIT_ENTRY`): the entry goes on, or tunes (through `tune`, as a settled flip does), or says
  // "No such channel" and leaves the picture alone. Ignored while a card is up, a flip is pending, the app is away or signing out.
  function typeDigitKey(digit: number): void {
    if (
      status.kind === "card" ||
      settler.current?.choosing === true ||
      gate.current?.inBackground ||
      signingOut.current
    ) {
      return;
    }
    applyTyped(
      typeDigit(typed.current, digit, flipOrder(refreshDays(Date.now()))),
    );
  }

  function applyTyped(result: Typed): void {
    if (entryTimer.current !== null) clearTimeout(entryTimer.current);
    entryTimer.current = null;
    // Debug builds only: what typing did (a fixed word).
    trace("digit:entry", result.kind);
    if (result.kind === "tune") {
      clearEntry();
      tune(result.number);
      return;
    }
    typed.current = result.kind === "typing" ? result.text : "";
    const value = Number.parseInt(result.text, 10);
    const name =
      result.kind === "typing"
        ? (dayOfChannel(refreshDays(Date.now()), value)?.name ?? null)
        : null;
    setEntry({ text: result.text, unknown: result.kind === "unknown", name });
    entryTimer.current = setTimeout(
      () => {
        entryTimer.current = null;
        if (result.kind === "unknown") {
          setEntry(null);
          return;
        }
        // The delay ended on digits that could still have been longer: the number is taken as it is. Through the refs: this closure is
        // from the render of the last digit, the screen may have moved on since.
        const taken = commitTyped(
          typed.current,
          flipOrder(refreshDaysRef.current(Date.now())),
        );
        typed.current = "";
        if (taken === null) {
          setEntry(null);
        } else {
          applyTypedRef.current(taken);
        }
      },
      result.kind === "unknown" ? NO_SUCH_CHANNEL_MS : DIGIT_COMMIT_MS,
    );
  }
  applyTypedRef.current = applyTyped;

  // The Select banner's row: the buttons now (Live only while paused or behind, Last only with a previous channel), then the chips that have
  // something to choose between (Fire `canPick`), and the focus.
  function rowItems(row: RowState): RowKey[] {
    return itemsOf(
      transport.current?.behind === true,
      row.hasLast,
      row.pickers,
    );
  }
  function setRow(change: (row: RowState) => RowState): void {
    setBanner((b) =>
      b === null || b.row === null ? b : { ...b, row: change(b.row) },
    );
  }
  // What plays now, read when the row comes up (the source is pull only): the chips and the rows of their pickers.
  function lookAtTracks() {
    const playing = latest.current.playback.tracks?.playing() ?? null;
    return playing === null ? null : trackPickers(playing);
  }
  // On a stand-in the banner is the piece's, not the dead programme's (as a guide Select of this channel shows it).
  function shownAir(tuned: number, now: number): OnAir | null {
    const air = onAirAt(refreshDays(now), tuned, now);
    return air !== null &&
      fill.current?.token === tuneToken.current &&
      onAirNow.current
      ? onAirNow.current
      : air;
  }
  function openInfo(now: number): void {
    const { channel: tuned } = latest.current;
    const air = tuned === null ? null : shownAir(tuned, now);
    const made = air === null ? null : bannerOf(air);
    if (air === null || made === null) return;
    // The banner goes, and its clock with it: the details stay until they are closed.
    if (bannerTimer.current !== null) clearTimeout(bannerTimer.current);
    bannerTimer.current = null;
    bannerWaiting.current = false;
    clearBanner();
    putInfo({
      banner: made,
      itemId: air.kind === "program" ? air.itemId : null,
    });
  }
  // Back from the details is back to the Select banner (Fire `dismiss`).
  closeInfoRef.current = () => {
    putInfo(null);
    const now = Date.now();
    const { channel: tuned } = latest.current;
    const air = tuned === null ? null : shownAir(tuned, now);
    if (air === null) return;
    showBanner(air);
    openRow(now);
  };
  function openRow(now: number): void {
    const hasLast = recallTarget(history.current, refreshDays(now)) !== null;
    const pickers = lookAtTracks();
    const row: RowState = { hasLast, focus: null, pickers, picker: null };
    const first = focusedOf(rowItems(row), null);
    rowFocus.current = first;
    setBanner((b) =>
      b === null ? b : { ...b, row: { ...row, focus: first } },
    );
    armBanner(ACTIONS_MS);
  }
  function moveRowFocus(direction: "left" | "right"): void {
    const row = bannerRef.current?.row;
    const focus = rowFocus.current;
    if (row == null || focus === null) return;
    const to = moveFocus(rowItems(row), focus, direction);
    if (to === null) return;
    rowFocus.current = to;
    setRow((r) => ({ ...r, focus: to }));
    armBanner(ACTIONS_MS);
  }
  // Select on the focused button: Live goes back to the schedule's place, Last tunes the channel before this one (Menu's own), a chip
  // opens its picker over the banner (Fire `OpenPicker`: the banner's clock is suspended while one is open).
  function pressRowButton(now: number): void {
    const row = bannerRef.current?.row;
    const focus = rowFocus.current;
    if (row == null || focus === null) return;
    const pressed = focusedOf(rowItems(row), focus);
    if (pressed === null) return;
    if (pressed === "info") {
      openInfo(now);
      return;
    }
    if (pressed !== "live" && pressed !== "last") {
      const picker = openPicker(row.pickers, pressed);
      if (picker === null) return;
      if (bannerTimer.current !== null) clearTimeout(bannerTimer.current);
      bannerTimer.current = null;
      setRow((r) => ({ ...r, picker }));
      return;
    }
    if (pressed === "live") {
      // The row stays for its time and Live goes; Info takes its focus (Fire `Overlays`, `InfoTakesOverFromLive`).
      rowFocus.current = "info";
      setRow((r) => ({ ...r, focus: "info" }));
      if (transport.current !== null)
        applyTransport(transport.current.goLive());
    } else {
      clearBanner();
      const wanted = recallTarget(history.current, refreshDays(now));
      if (wanted !== null) {
        settler.current?.cancel();
        tune(wanted);
      }
    }
  }
  // Back, or a choice, closes the picker to its chip, and the banner's clock starts again (Fire `closePicker`).
  const closePicker = useCallback(() => {
    setBanner((b) =>
      b === null || b.row === null
        ? b
        : { ...b, row: { ...b.row, picker: null } },
    );
    armBanner(ACTIONS_MS);
  }, [armBanner]);
  // A key while a picker is open (Fire `pickerCommand`: Up and Down move in it and never flip, Select chooses, Back closes; every other
  // key is the focus's and does nothing). The press is judged once: a repeat of Select or of a key that opened it chooses nothing.
  function handlePickerKey(event: RemoteKeyEvent, open: RowState): void {
    if (event.eventKeyAction === 1) {
      if (keyDown.current === event.eventType) keyDown.current = null;
      return;
    }
    const repeat = keyDown.current === event.eventType;
    keyDown.current = event.eventType;
    const key = pictureKeyOf(
      event.eventType,
      debugBuild,
      props.oneWayPlayPause,
    );
    const picker = open.picker;
    if (picker === null || open.pickers === null) return;
    if (key === "flipUp" || key === "flipDown") {
      const count = open.pickers[picker.kind].rows.length;
      setRow((r) => ({
        ...r,
        picker:
          r.picker === null
            ? null
            : movePicker(r.picker, count, key === "flipUp" ? "up" : "down"),
      }));
    } else if (key === "actions" && !repeat) {
      const row = pickedRow(open.pickers, picker);
      if (row === null) return;
      const chosen = chooseTrack(row.choice);
      // `busy`: nothing is chosen on right now, and the row is not stale: the picker stays. `stale`: the pickers were built from an old
      // look at what plays; they are read again.
      if (chosen.result === "busy" || chosen.result === "ignored") return;
      if (chosen.result === "stale") {
        setRow((r) => ({ ...r, pickers: lookAtTracks(), picker: null }));
        armBanner(ACTIONS_MS);
      } else if (chosen.result === "unchanged") {
        closePicker();
      }
      // `applied`: the stream is described again, and `chooseTrack` has put the switch's own banner up in place of the picker.
    }
  }

  function handleKey(event: RemoteKeyEvent): void {
    // While the pad is up every key is a PIN's and the picture's keys are moot (the guide is open under it); its release still lets go of what it held.
    if (padKeys.current !== null) {
      if (event.eventKeyAction === 1) {
        if (keyDown.current === event.eventType) keyDown.current = null;
        digitsDown.current.delete(event.eventType);
      }
      return;
    }
    const now = Date.now();
    // A paused picture's own keys (`pausedKeyOf`). The press that took one is remembered, so its release is the same key's even when the
    // press un-paused the picture (OK plays it).
    let key = pictureKeyOf(event.eventType, debugBuild, props.oneWayPlayPause);
    if (event.eventKeyAction === 1) {
      key = pausedKeys.current.get(event.eventType) ?? key;
      pausedKeys.current.delete(event.eventType);
    } else if (
      transport.current?.paused === true &&
      settler.current?.choosing !== true &&
      !overlayUp.current &&
      !guideOpenRef.current &&
      rowFocus.current === null &&
      infoRef.current === null
    ) {
      const paused = pausedKeyOf(event.eventType);
      if (paused !== null) {
        key = paused;
        pausedKeys.current.set(event.eventType, paused);
      }
    }
    if (event.eventKeyAction !== 1) {
      // This screen owns the transport keys, guide open or not: the platform's echo of them is dropped.
      // Play, Pause and the toggle are one kind of command to the gate: the platform reports any of them back as a media command.
      if (key === "playPause" || key === "play" || key === "pause") {
        commandGate.current.keyHandled("toggle", now);
      }
      if (key === "stepBack") commandGate.current.keyHandled("back", now);
      if (key === "stepAhead") commandGate.current.keyHandled("ahead", now);
    }
    // The Guide key toggles the guide, once per press. A press within the repeat window of the last one, with no release between, is the
    // remote repeating it (the digits' rule: the event carries no repeat flag); a later one is a fresh press, so a release that never
    // comes does not leave the key dead. Nothing while the sign-out question is up or a sign-out runs (the Guide component is disabled
    // then, and the Fire's "Sign out?" is a screen of its own).
    if (key === "guide" && (props.guideKey ?? GUIDE_KEY)) {
      if (event.eventKeyAction === 1) {
        guideKeyAt.current = null;
      } else {
        const at = monotonicMs();
        const last = guideKeyAt.current;
        guideKeyAt.current = at;
        const fresh = last === null || at - last > DIGIT_REPEAT_WINDOW_MS;
        if (fresh && !overlayUp.current && !signingOut.current) {
          // The open state is read and set here, not from the render: two quick presses before a render open and close it.
          if (guideOpenRef.current) {
            guideOpenRef.current = false;
            setGuideOpen(false);
          } else {
            openGuide();
          }
        }
      }
      return;
    }
    if (guideOpenRef.current) {
      if (event.eventKeyAction === 1 && keyDown.current === event.eventType) {
        keyDown.current = null;
      }
      // Debug builds only: a flip key the open guide took.
      if (key === "flipUp" || key === "flipDown") {
        if (!keyQuiet.current) trace("flip:guide");
      }
      return;
    }
    // A picker open over the Select banner's chips has every key (`handlePickerKey`).
    const open = bannerRef.current?.row;
    if (open?.picker != null) {
      handlePickerKey(event, open);
      return;
    }
    // A digit key (a Vega addition): a press types it; a press of a key that is down, soon after its last press, is the remote repeating it
    // and types nothing; a release lets go. A digit keeps its own state (`digitsDown`), apart from the held flip key's.
    // The event carries only its type and its press or release (`eventKeyAction`): no repeat flag or count is known, so a repeat is told by
    // its timing (`DIGIT_REPEAT_WINDOW_MS`), read on the monotonic clock (a wall clock that goes back would make a press look like a repeat).
    const digit = DIGIT_ENTRY ? digitOf(event.eventType) : null;
    if (digit !== null) {
      if (event.eventKeyAction === 1) {
        digitsDown.current.delete(event.eventType);
      } else {
        const at = monotonicMs();
        const last = digitsDown.current.get(event.eventType);
        digitsDown.current.set(event.eventType, at);
        if (last === undefined || at - last > DIGIT_REPEAT_WINDOW_MS) {
          typeDigitKey(digit);
        }
      }
      return;
    }
    // A flip key and Menu end a number being typed (Back does it by opening the guide).
    if (
      event.eventKeyAction !== 1 &&
      (key === "flipUp" || key === "flipDown" || key === "recall")
    ) {
      clearEntry();
    }
    if (
      key === "stepBack" ||
      key === "stepAhead" ||
      key === "playPause" ||
      key === "play" ||
      key === "pause"
    ) {
      // Debug builds only: each transport key's press and release, so a missing release shows (#125).
      if (!keyQuiet.current)
        trace(
          event.eventKeyAction === 1 ? "key:up" : "key:down",
          key.toLowerCase(),
        );
    }
    if (event.eventKeyAction === 1) {
      // The release of a step key settles its steps, and the release of a flip key tunes the channel it reached; every other
      // release does nothing.
      // Only the release of the key that is down ends its hold: another key's release in between (a platform echo, a second
      // event stream) must not make the held key's next repeat look like a fresh press.
      if (keyDown.current === event.eventType) keyDown.current = null;
      else if (keyDown.current !== null) hold.current.otherReleases += 1;
      if (key === "flipUp" || key === "flipDown") {
        // Debug builds only: whether the flip key's release reaches the screen (the held flip tunes by it), and what the hold
        // was: key-down events, steps taken, and releases of other keys in between (whole numbers).
        if (!keyQuiet.current) trace("key:up", key.toLowerCase());
        if (!keyQuiet.current) trace("key:hold", "downs", hold.current.downs);
        if (!keyQuiet.current) trace("key:hold", "steps", hold.current.steps);
        if (!keyQuiet.current)
          trace("key:hold", "others", hold.current.otherReleases);
        settler.current?.release(now);
      }
      if (
        (key === "stepBack" || key === "stepAhead") &&
        transport.current !== null
      ) {
        applyTransport(transport.current.stepReleased(vnow()));
      }
      return;
    }
    // A press of a key already down is the remote repeating it, not a fresh press.
    const repeat = keyDown.current === event.eventType;
    keyDown.current = event.eventType;
    const positionMs = controller.current?.positionMs() ?? null;
    // As a media command: the transport keys are not for the channel a flip is leaving.
    const picture =
      settler.current?.choosing === true ? null : transport.current;
    if ((key === "stepBack" || key === "stepAhead") && picture !== null) {
      applyTransport(
        picture.stepKey(
          key === "stepBack" ? "back" : "ahead",
          vnow(),
          positionMs,
          repeat,
        ),
      );
    } else if (key === "playPause" || key === "play" || key === "pause") {
      if (!repeat && picture !== null) {
        const t = picture;
        applyTransport(
          key === "play"
            ? t.play(vnow(), positionMs)
            : key === "pause"
              ? t.pause(vnow(), positionMs)
              : t.toggle(vnow(), positionMs),
        );
      }
    } else {
      const { channel: tuned } = latest.current;
      // Up and Down move an overview that does not all show (Fire `overviewScrollForward`); the channel keys still flip.
      if (
        infoRef.current !== null &&
        (event.eventType === "up" || event.eventType === "down") &&
        overviewStep.current?.(event.eventType === "down") === true
      ) {
        return;
      }
      if (key === "flipUp" || key === "flipDown") {
        if (tuned === null) {
          // Kept for the first channel, as the Fire keeps a press made before its first sitting has a channel; a key held down adds
          // one press, not one per repeat.
          // (A release that never came makes the next press of that key look like a repeat, and it is not kept: the same limit as
          // a held key's pacing elsewhere.)
          const keep =
            (props.holdEarlyFlips ?? HOLD_EARLY_FLIPS) &&
            !repeat &&
            earlyFlips.current.length < MAX_HELD_FLIPS;
          if (keep) earlyFlips.current.push(key === "flipUp" ? "up" : "down");
          // Debug builds only: a flip with no channel tuned yet, kept for it or not.
          if (!keyQuiet.current) trace("flip:press", keep ? "held" : "notuned");
          return;
        }
        keyAt.current = now;
        // A new press starts the held key's grid; a repeat steps only when the grid says it is due (Fire's HeldFlip), else it
        // only keeps the key's fallback going.
        if (!repeat) {
          heldFlip.current.press(now);
          hold.current = { downs: 1, steps: 0, otherReleases: 0 };
        } else {
          hold.current.downs += 1;
        }
        if (repeat && !heldFlip.current.repeatSteps(now)) {
          settler.current?.hold(now);
          return;
        }
        hold.current.steps += 1;
        lastFlip.current = key === "flipUp" ? "up" : "down";
        const current = refreshDays(now);
        const shown = settler.current?.press(
          current,
          tuned,
          key === "flipUp" ? "up" : "down",
          now,
        );
        // Debug builds only: what a flip press did, and the channel it shows (the app's own number).
        if (!keyQuiet.current)
          trace(
            "flip:press",
            shown === null || shown === undefined ? "none" : "shown",
            shown ?? undefined,
          );
        if (shown !== null && shown !== undefined) {
          const air = onAirAt(current, shown, now);
          // A flip keeps the Select banner's buttons up and re-arms their time (Fire `Overlays.keepActions`).
          const keep = rowFocus.current;
          const hadRow =
            keep !== null ? (bannerRef.current?.row ?? null) : null;
          if (air !== null) showBanner(air, false, true);
          if (air !== null && hadRow !== null) {
            rowFocus.current = keep;
            setBanner((b) => (b === null ? b : { ...b, row: hadRow }));
            armBanner(ACTIONS_MS);
          }
        }
      } else if (key === "recall" && tuned !== null && !repeat) {
        const wanted = recallTarget(history.current, refreshDays(now));
        // Debug builds only: whether Menu had a channel to go back to (the app's own number).
        if (!keyQuiet.current)
          trace(
            "recall:press",
            wanted === null ? "none" : "tune",
            wanted ?? undefined,
          );
        if (wanted !== null) {
          // The newest intent: a flip still settling is dropped, and the channel is tuned now, with no settle.
          settler.current?.cancel();
          tune(wanted);
        }
      } else if (
        (key === "left" || key === "right") &&
        rowFocus.current !== null
      ) {
        // Left and Right move the focus between the Select banner's buttons; the banner stays for another `ACTIONS_MS`.
        if (!repeat) moveRowFocus(key);
      } else if (key === "actions" && rowFocus.current !== null) {
        if (!repeat) pressRowButton(now);
      } else if (
        (key === "banner" || key === "actions") &&
        tuned !== null &&
        infoRef.current === null &&
        // Only over a picture, and not while a flip is choosing (Fire `Overlays.shownWatching`): a card has its own banner up.
        status.kind === "playing" &&
        settler.current?.choosing !== true
      ) {
        // The Info key with a banner up opens the details (Fire `showInfo`); with none it does what Select does.
        if (key === "banner" && bannerRef.current !== null) {
          if (!repeat) openInfo(now);
          return;
        }
        const air = shownAir(tuned, now);
        if (air !== null) {
          showBanner(air);
          openRow(now);
        }
      } else if (key === "results") {
        onDebugResults?.();
      }
    }
  }

  // Back from the picture opens the guide. While the guide is open it registers its own, later and so first.
  useEffect(() => {
    if (guideOpen) return undefined;
    const sub = addBackListener(() => {
      // Back closes an open picker to its chip, then the Select banner's buttons (Fire: Back closes an overlay; with none up it opens the guide).
      if (bannerRef.current?.row?.picker != null) {
        closePicker();
        return true;
      }
      if (infoRef.current !== null) {
        closeInfoRef.current();
        return true;
      }
      if (rowFocus.current !== null) {
        clearBanner();
        return true;
      }
      // Debug builds only: whether the platform's Back reaches the picture's handler at all, and what it does.
      if (backFromLive({ guideOpen: false }).kind !== "openGuide") {
        trace("back:press", "ignored");
        return false;
      }
      trace("back:press", "openguide");
      openGuide();
      return true;
    });
    trace("back:handler", "registered");
    return () => {
      sub.remove();
      trace("back:handler", "removed");
    };
  }, [guideOpen, openGuide, clearBanner, closePicker]);

  // The day after, for a guide window that crosses the boundary. It is the engine's whole schedule for every channel, and it
  // runs on the JS thread, where no key is handled until it is done: built at open (#284) or just after (#285) it froze the
  // stick's guide for seconds (#287). So it is built only when the guide says the viewer's viewport has reached the end of today,
  // and after the frame that showed it. The guide keeps the viewer's place when it arrives.
  // The day after as built (every channel); `nextDays` is what the guide gets, derived under the lock as it is now, so a lock that tightens
  // while the guide is open shrinks the list in the same render and never waits for a rebuild.
  const [rawNextDays, setRawNextDays] = useState<typeof rawDays | null>(null);
  const nextDays = useMemo(
    () =>
      rawNextDays === null || unfiltered(kidsLock)
        ? rawNextDays
        : rawNextDays.filter((d) => allowedUnder(kidsLock, d.channel)),
    [rawNextDays, kidsLock, allowedUnder, unfiltered],
  );
  const [nextDayWanted, setNextDayWanted] = useState(false);
  useEffect(() => {
    if (!guideOpen) {
      setRawNextDays(null);
      setNextDayWanted(false);
      return undefined;
    }
    if (!nextDayWanted) return undefined;
    const boundary = nextBoundary(rawDays);
    if (boundary === null) {
      setRawNextDays([]);
      return undefined;
    }
    let live = true;
    const timer = setTimeout(() => {
      // Debug builds only: how long the build takes (whole milliseconds); its steps are traced by the step observer.
      trace("guide:nextday", "start");
      const started = Date.now();
      // The day after is built from the whole lineup and kept whole; the lock filters what is shown (`nextDays`), so a change of the lock
      // never rebuilds it. It is built paced, as the background preparation (keys and the picture stay live); the guide closing or a
      // new lineup (`rawDays`) gives it up, and `daysAt` then hands the prepared days back without a build.
      const prepared =
        run.prepareDays?.(boundary, {
          isLive: () => live && mountedRef.current && !signingOut.current,
        }) ?? Promise.resolve();
      prepared
        .then(() => {
          if (!live) return;
          try {
            setRawNextDays(run.daysAt(boundary));
          } catch {
            setRawNextDays([]);
          }
          trace("guide:nextday", "built", Date.now() - started);
        })
        .catch((e: unknown) => {
          if (isStepsCancelled(e)) return;
          if (live) setRawNextDays([]);
        });
    }, 0);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [guideOpen, nextDayWanted, rawDays, run]);
  // The menu items Family Mode switches off (the Channels screen lists every channel; Sign out ends the session the lock protects).
  const guideLocked = useMemo(
    () =>
      kidsLockActive(kidsLock)
        ? (["about", "channels", "signOut"] as const)
        : undefined,
    [kidsLock],
  );
  const guideDayEnd = useMemo(() => dayEndMs(days), [days]);
  const onNeedNextDay = useCallback(() => setNextDayWanted(true), []);

  const onGuideTune = useCallback(
    (number: number) => {
      if (signingOut.current) return;
      settler.current?.cancel();
      setGuideOpen(false);
      tune(number);
    },
    [tune],
  );

  // One held at mount was for the screen this one replaced.
  const { tuneRequest } = props;
  const takenRequest = useRef(tuneRequest);
  useEffect(() => {
    if (tuneRequest === takenRequest.current) return;
    takenRequest.current = tuneRequest;
    if (tuneRequest !== undefined) onGuideTune(tuneRequest.number);
  }, [tuneRequest, onGuideTune]);

  const onGuideClose = useCallback(() => {
    // A sign-out still finishing ends on the sign-in screen; leaving the app meanwhile would skip the sign-out.
    if (signingOut.current) return;
    // Back in the guide leaves live TV (spec 17, P1), which is not a sign-out. The player is released first.
    settler.current?.cancel();
    stopPlayer();
    onExit();
  }, [onExit, stopPlayer]);

  // The Fire asks "Sign out?" before it signs out (SignOutDestination): Select on the menu's Sign out only opens the question.
  const [askSignOut, setAskSignOut] = useState(false);
  // The sign-out ran but the server could not be told: the question stays up and says so (Fire `NotRevoked`).
  const [signOutNotTold, setSignOutNotTold] = useState(false);
  // The guide's Settings sheet (the menu's Settings; its Account row's Sign out asks the question above, over the sheet).
  const [settingsOpen, setSettingsOpen] = useState(false);
  // The pad over the sheet: asked for by the sheet's keys, gone with the sheet.
  const padRequest = pinPad?.request ?? null;
  const closePad = pinPad?.onClose;
  useEffect(() => {
    if (padRequest !== null) armDoor("pad");
  }, [padRequest, armDoor]);
  useEffect(() => {
    if (!settingsOpen && padRequest !== null) closePad?.();
  }, [settingsOpen, padRequest, closePad]);
  // The channels moved since the viewer last looked, told once over the guide (never under Family Mode).
  const movedNote = useMovedNote(run, guideOpen, kidsLockActive(kidsLock));
  const movedUp = movedNote.moved.length > 0 && channelsSlot == null;
  useEffect(() => {
    if (movedUp) armDoor("moved");
  }, [movedUp, armDoor]);
  overlayUp.current = askSignOut || settingsOpen || movedUp;
  // The guide, a card or the stand-by over the picture takes the details down.
  useEffect(() => {
    if (guideOpen || status.kind !== "playing") putInfo(null);
  }, [guideOpen, status.kind, putInfo]);
  // A question or the sheet left up when the guide goes away is gone with it.
  useEffect(() => {
    if (!guideOpen) {
      setAskSignOut(false);
      setSettingsOpen(false);
    }
  }, [guideOpen]);

  // How a Select on Sign out went (`SignOutStart`): "started" (the sign-out runs), "none" (no handler, or one already running: the question falls
  // back to Stay), "threw" (the first step threw, nothing was signed out and the guard is released: the question asks again and says so).
  const startSignOut = useCallback((): SignOutStart => {
    // The question may have been up when the lock turned on: Select on Sign out then ends nothing.
    if (kidsLockActive(kidsLockRef.current)) return "none";
    if (onSignOut === undefined || signingOut.current) return "none";
    signingOut.current = true;
    let reports: LiveReporting | null = null;
    try {
      // Everything that uses the session's token finishes first (crew:security on #117): the player stops, the final
      // Stopped report is sent and the server transcode is stopped while the session is still the signed-in one,
      // then the sign-out. Reporting gets at most SIGN_OUT_REPORT_LIMIT_MS; after that it is cut off and no further
      // report call starts (one already in flight was started while the session was current).
      // A block ending meanwhile tunes nothing (crew:security re-check on #134): playAir also stops while signing out.
      dropTune();
      reports = reporting.current;
      // Debug builds only: the sign-out's steps, one line each, to show where a hang stops (fixed words).
      trace("signout:step", "dropped");
    } catch {
      // The first step threw: nothing was signed out, the guard is released, and the question says something went wrong and asks again.
      signingOut.current = false;
      return "threw";
    }
    void (async () => {
      try {
        await reports?.closeAndJoin(SIGN_OUT_REPORT_LIMIT_MS);
      } catch {
        // Reporting never holds up a sign-out.
      }
      trace("signout:step", "reported");
      try {
        playback.release?.();
        trace("signout:step", "released");
      } finally {
        // Only while this screen is still there: one that has gone has nothing left to sign out.
        if (mountedRef.current) {
          trace("signout:step", "left");
          // The host never rejects. Anything but `false` (told, or nothing to answer) leaves it to the host.
          if ((await onSignOut()) === false && mountedRef.current) {
            setSignOutNotTold(true);
          }
        }
      }
    })();
    return "started";
  }, [onSignOut, playback, dropTune]);

  // Sign out asked for, from the menu (`GUIDE_SETTINGS_MENU` off) or the Settings sheet's Account row: the same question either way.
  const askToSignOut = useCallback(() => {
    if (kidsLockActive(kidsLockRef.current)) return;
    if (onSignOut === undefined || signingOut.current) return;
    armDoor("question");
    setAskSignOut(true);
  }, [onSignOut, armDoor]);
  const [aboutOpen, setAboutOpen] = useState(false);
  const onGuideMenu = useCallback(
    (item: "channels" | "settings" | "signOut") => {
      // Family Mode switches off what could undo or sidestep it (Fire `KIDS_LOCKED_ROWS`): the Channels screen lists every channel, and
      // Sign out ends the session the lock protects. Settings stays: it is where Family Mode is turned off.
      if (item !== "settings" && kidsLockActive(kidsLockRef.current)) return;
      // Whatever the menu opens next covers the guide as usual, not as About's sheet does.
      setAboutOpen(false);
      if (item === "signOut") askToSignOut();
      else if (item === "settings") {
        armDoor("sheet");
        setSettingsOpen(true);
      } else onChannels?.(undefined, channel ?? undefined);
    },
    [askToSignOut, armDoor, onChannels, channel],
  );
  // The guide's About entry: the slot draws only a sheet at the side, so the guide stays in view under it.
  const onGuideAbout = useCallback(
    (channelId: string) => {
      if (kidsLockActive(kidsLockRef.current)) return;
      setAboutOpen(true);
      onChannels?.(channelId);
    },
    [onChannels],
  );
  const channelsCoverGuide = channelsSlot != null && !aboutOpen;

  // The picture's place while the guide (or Channels over it) is up: undefined on the whole screen.
  const corner =
    guideOpen || channelsSlot != null
      ? pictureRect(screenWidth, insets)
      : undefined;

  // A card's own banner stays under any banner shown over it, and is back when that one has gone.
  const drawnBanner =
    banner ?? (status.kind === "card" ? (status.banner ?? null) : null);

  // What the guide's picture label says (`pictureLeadOf`); a stand-in's own name is what plays.
  const said = pictureLeadOf({
    kind: status.kind,
    channel,
    card: status.kind === "card" ? status.banner : null,
    onItsWay,
    playing:
      guideOpen && onAirNow.current?.channel === channel
        ? nameOf(onAirNow.current)
        : undefined,
  });
  const leadLabel = said?.label;
  const leadTitle = said?.title ?? null;
  const pictureLead = useMemo(
    () =>
      leadLabel === undefined
        ? undefined
        : { label: leadLabel, title: leadTitle },
    [leadLabel, leadTitle],
  );

  return (
    <View
      style={[
        styles.screen,
        // While the guide is up its ground is the palette's page, with the picture small in the top-right, as on Fire.
        (guideOpen || channelsSlot != null) && {
          backgroundColor: groundColor,
        },
      ]}
    >
      {screens.map(({ key, player }) => (
        <React.Fragment key={key}>
          <KeplerVideoSurfaceView
            style={
              corner
                ? [styles.video, styles.videoInGuide, corner]
                : styles.video
            }
            onSurfaceViewCreated={(handle: string) =>
              player.attachSurface(handle)
            }
            onSurfaceViewDestroyed={(handle: string) =>
              player.detachSurface(handle)
            }
          />
          {/* Text subtitles (#88): the platform draws the player's selected text track here, in the viewer's system
              caption style. Above the picture, below everything the app draws; it takes no input. */}
          <KeplerCaptionsView
            style={styles.captions}
            show={!guideOpen && channelsSlot == null}
            onCaptionViewCreated={(handle: string) =>
              player.attachCaptions(handle)
            }
            onCaptionViewDestroyed={(handle: string) =>
              player.detachCaptions(handle)
            }
          />
        </React.Fragment>
      ))}
      {debugBuild && DebugMarker !== null && (
        <DebugMarker
          read={() => controller.current?.debugSnapshot() ?? null}
          keyAgeMs={() => (keyAt.current > 0 ? Date.now() - keyAt.current : -1)}
        />
      )}
      {/* While the channel changes: the static if it was chosen and its tiles decode, else the stand-by card (Fire
          `tuningSpec`; `startingSpec` before any channel is chosen). In the picture's corner while the guide is up. */}
      {status.kind === "loading" &&
        (changeStyle === "snow" && !noiseFailed ? (
          <View style={[styles.cornerNoise, corner]} pointerEvents="none">
            <StaticNoise onError={() => setNoiseFailed(true)} size={corner} />
          </View>
        ) : (
          <StationCard
            spec={
              tuningChannel === null
                ? STARTING_SPEC
                : tuningSpec(
                    tuningChannel,
                    banner?.channel === tuningChannel ? banner.title : null,
                  )
            }
            bannerShown={
              corner === undefined && (banner !== null || info !== null)
            }
            frame={corner}
          />
        ))}
      {/* With the guide up it is drawn in the picture's corner, so a dead tune is not a black hole there (Fire `PictureLayers`). */}
      {status.kind === "card" && status.station !== undefined && (
        <StationCard
          spec={status.station}
          bannerShown={
            corner === undefined && drawnBanner !== null && entry === null
          }
          frame={corner}
        />
      )}
      {status.kind === "card" && status.station === undefined && (
        <View
          style={
            corner
              ? [styles.center, styles.videoInGuide, corner]
              : styles.center
          }
          pointerEvents="none"
        >
          <View style={overlay.card} role="alert">
            <ChromeRim s={(px) => dpFor(screenWidth)(px / 2)} />
            <Text style={overlay.cardText} aria-label={status.spoken}>
              {status.text}
            </Text>
          </View>
        </View>
      )}
      {entry !== null && !guideOpen && (
        <View style={[overlay.entry, bannerFit]} pointerEvents="none">
          <ChromeRim s={(px) => dpFor(screenWidth)(px / 2)} />
          <Text style={overlay.entryNumber}>{entry.text}</Text>
          <Text style={overlay.entryName} numberOfLines={1}>
            {entry.unknown
              ? "No such channel"
              : (entry.name ?? "Enter a channel number")}
          </Text>
        </View>
      )}
      {info !== null && entry === null && !guideOpen && (
        <InfoPanel
          banner={info.banner}
          itemId={info.itemId}
          load={loadDetails}
          stepRef={overviewStep}
        />
      )}
      {drawnBanner !== null && entry === null && !guideOpen && (
        <TuneBanner
          banner={drawnBanner}
          nowMs={vnow()}
          row={rowViewOf(transport.current?.behind === true, drawnBanner.row)}
          choosing={settler.current?.choosing === true}
        />
      )}
      {/* Fire hides the strip whole, arc and all, when its time is up. A trouble or message card has none. */}
      {!guideOpen && status.kind !== "card" && (
        <TransportStrip
          line={transportLine}
          seeking={
            pendingSeek.current !== null &&
            switchToken.current !== tuneToken.current &&
            stripUp
          }
        />
      )}
      {testStream === true && !guideOpen && (
        <Text style={styles.testLabel}>Test stream (debug build)</Text>
      )}
      {guideOpen && (
        // Kept mounted (its place is kept) but not drawn while the Channels screen is over it; About's sheet leaves it in view.
        <View
          style={[
            StyleSheet.absoluteFill,
            channelsCoverGuide && { opacity: 0 },
          ]}
          pointerEvents={channelsCoverGuide ? "none" : "auto"}
        >
          <Guide
            loadDetails={loadDetails}
            logos={logos}
            lockedMenu={guideLocked}
            firstVisitNote={firstVisitNote}
            days={days}
            nextDays={nextDays ?? undefined}
            dayEndMs={guideDayEnd}
            onNeedNextDay={onNeedNextDay}
            nowMs={nowMs}
            describe={describe}
            library={run.library}
            libraries={props.readLibraries}
            held={status.kind === "playing" ? onAirNow.current : null}
            currentChannel={channel}
            onTune={onGuideTune}
            onClose={onGuideClose}
            onMenu={onGuideMenu}
            onAbout={onGuideAbout}
            pictureLead={pictureLead}
            disabled={
              askSignOut || settingsOpen || movedUp || channelsSlot != null
            }
          />
          {settingsOpen && (
            <SettingsSheet
              onClose={() => setSettingsOpen(false)}
              onRow={(row) =>
                // The rows Family Mode switches off do nothing while it is on, whatever the sheet shows (Fire `isInert`).
                kidsLockActive(kidsLockRef.current)
                  ? undefined
                  : row === "libraries"
                    ? onLibraries?.()
                    : row === "update"
                      ? onUpdate?.()
                      : row === "signOut"
                        ? askToSignOut()
                        : undefined
              }
              libraries={onLibraries !== undefined}
              updateLine={updateLine}
              family={family}
              onFamily={onFamily}
              keys={settingsKeys}
              covered={
                askSignOut || padRequest !== null || channelsSlot != null
              }
            />
          )}
          {settingsOpen && pinPad !== undefined && padRequest !== null && (
            <KidsPinPad
              purpose={padRequest.purpose}
              cap={padRequest.cap}
              submit={pinPad.submit}
              recover={pinPad.recover}
              onClose={pinPad.onClose}
              keys={padKeys}
            />
          )}
          {movedUp && (
            <MovedNote
              moved={movedNote.moved}
              onDone={movedNote.dismiss}
              keys={movedKeys}
            />
          )}
          {askSignOut && (
            <SignOutQuestion
              keys={questionKeys}
              serverName={serverName}
              onStay={() => setAskSignOut(false)}
              onSignOut={startSignOut}
              notTold={signOutNotTold}
              onGoOn={onSignedOut}
            />
          )}
        </View>
      )}
      {channelsSlot != null && (
        <View style={StyleSheet.absoluteFill}>{channelsSlot}</View>
      )}
    </View>
  );
}

/**
 * The pause between dropping one tune's player and making the next one's (#124). 0 froze the stick in 2 of 2 runs; 150 was clean
 * over a 42-flip soak (500 held the picture back 330 ms longer for no gain).
 */
const RELEASE_SETTLE_MS = 150;
// The kill switch of the fallback's player reuse: false is a full release and a new player for the fallback, as every tune has
// (#124 froze the platform from switching the source on one player, which only the stick can show for this).
const REUSE_PLAYER_FOR_FALLBACK = true;
// The kill switch of keeping ONE VideoPlayer alive across every tune (flips and block-end retunes), on the Shaka path. OFF: each tune
// releases the player in full and makes a new one (#124), as today. The #138/#139 freeze at the 8th flip was the earlier custom HLS feeder;
// this is the retry on Shaka. ON: the engine is destroyed at each tune (the source unloaded, the player paused, the tune's listeners taken
// back), the surface handle is cleared before the new load and set again once it is ready, and a reused tune that fails makes the next one
// a fresh player. Turns the controller's reuse on by itself (REUSE_PLAYER_FOR_FALLBACK is then not needed). Turn it on by setting this to true (or `reusePlayerAcrossTunes` in a test).
const REUSE_PLAYER_ACROSS_TUNES = false;
// The kill switch of remembering a copy that failed with a 500 and then ran the fallback: false remembers only a player or decode error,
// as before.
const REMEMBER_AFTER_SERVER_ERROR = true;
const SERVER_ERROR_REMEMBERED = 500;
// The kill switch of the early release: true lets the old player go when a tune is asked (the picture ends then, under "Tuning...",
// and its teardown and settle wait overlap the describe); false keeps it playing until the new stream is ready, as before.
const RELEASE_AT_TUNE_ASK = true;

// What the live screen draws over the picture is always Dark, whatever the viewer's appearance: Fire's live banner "always uses Dark"
// (core/ui GuideColors.kt at 94c4c413), and the "Tuning..." card and the card of a tune that cannot play sit over the same dark picture.
const LIVE = GUIDE_COLORS.dark;

const styles = StyleSheet.create({
  // The ground behind the picture: black, in every appearance.
  screen: { flex: 1, backgroundColor: "#000000" },
  video: { ...StyleSheet.absoluteFillObject },
  // The whole screen, until the guide's rectangle is laid over it.
  cornerNoise: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    overflow: "hidden",
  },
  // The picture in the guide's hole: `pictureRect` gives the place; the fill is undone.
  videoInGuide: { right: undefined, bottom: undefined },
  // As Amazon's captions guide lays it out: the whole screen, transparent, text centred along the bottom.
  captions: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "transparent",
    flexDirection: "column",
    alignItems: "center",
  },
  center: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
  },
  testLabel: {
    position: "absolute",
    right: 24,
    top: 16,
    color: LIVE.textSecondary,
    fontSize: 20,
  },
});

// The message card and the number entry, over the picture: Fire's dp, scaled to the screen (the TV's window is 960 wide), on the live
// chrome's ground in The set's faces, night always. Fire has no number keys; the entry wears its flip bar (`ChannelBanner`): 52 dp high,
// the number 24 sp, the name Jost 20 sp.
const overlayStylesFor = (_: unknown, dp: (n: number) => number) => {
  const surface = chromeSurface((px) => dp(px / 2));
  const colors = SET_COLORS.dark;
  return StyleSheet.create({
    card: {
      ...surface,
      paddingVertical: dp(14),
      paddingHorizontal: dp(20),
      maxWidth: dp(450),
    },
    cardText: {
      color: colors.textPrimary,
      fontSize: dp(16),
      fontFamily: setFontFor("PlusJakartaSans", "600"),
      textAlign: "center",
    },
    entry: {
      ...surface,
      position: "absolute",
      flexDirection: "row",
      alignItems: "center",
      minHeight: dp(52),
      paddingHorizontal: dp(16),
    },
    entryNumber: {
      color: colors.textPrimary,
      ...oneLine(dp(24)),
      fontFamily: setFontFor("PlusJakartaSans", "700"),
      ...SET_TABULAR,
      minWidth: dp(40),
      marginRight: dp(12),
    },
    entryName: {
      flex: 1,
      color: colors.textPrimary,
      ...oneLine(dp(20)),
      fontFamily: setFontFor("Jost", "700"),
    },
  });
};
