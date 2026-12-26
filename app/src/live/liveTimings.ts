// Defaults for the live screen (issue #9: timings as configurable defaults).

/** How long the channel banner stays after a tune. */
export const BANNER_MS = 4000;
/**
 * Whether the banner's title for an episode of a known series is the series name, as the guide's cells and the Fire's banner show it
 * (94c4c413, Banners.kt `titleOf`: an episode of a known series shows the series name, anything else the item's title). `false` is the
 * revert: the item's own title. The episode line ("S2 E5 · episode title", the Fire's `ProgramText.episodeLine`) is under this switch too: it
 * is what keeps an episode's own title on the banner once the title is the series name, so the two go together.
 */
export const BANNER_SERIES_TITLE = true;

/**
 * Whether the banner has the Fire's second line under the title: the programme's slot and the minutes left, read once when the banner
 * appears (the Fire's `CableBanner` meta line, 94c4c413: the slot from `ProgramText.slot`, "N min left" from `BannerText.minutesLeft`).
 * `false` is the revert: number, name and title only. Not under this switch: a film's year, "N min in", the label and the Next line.
 */
export const BANNER_TIME_LINE = true;
/**
 * Whether the banner's slot is the Fire's, "8:00 – 8:30 PM" (`ProgramText.slot`, CableBanner.kt:260-262), as the guide's panel now writes it, rather
 * than the guide's earlier "8:00 PM - 8:30 PM". `false` is the revert.
 */
export const BANNER_SLOT_LIKE_FIRE = true;

/**
 * Whether a programme that starts on its own (the block before it ended) shows the banner once its picture plays, for `BANNER_MS`, as the
 * Fire does (94c4c413, Sitting.kt `playProgram` ~465-468: the label is "Now" for a cut at a block boundary, and `showWatching` ~630-660
 * shows the banner for `bannerLinger`). Its label is "Now" (`bannerLabel.ts`). `false` is the revert.
 */
export const NOW_BANNER_AT_BLOCK_START = true;
/** How long the Select banner (Live, Last) stays after the last key (the Fire's actionsLinger, LiveTimings.kt at v1.0.0). */
export const ACTIONS_MS = 4000;
/** The least time the snow shows from the start of a channel change, even when the picture is ready sooner (the Fire's minSnow). */
export const MIN_SNOW_MS = 500;
/** How much of `MIN_SNOW_MS` is left at `nowMs` for a change that began at `sinceMs`; 0 for a straight cut (`sinceMs` null). */
export function snowLeftMs(sinceMs: number | null, nowMs: number): number {
  return sinceMs === null ? 0 : Math.max(0, MIN_SNOW_MS - (nowMs - sinceMs));
}
/** How long the "Technical difficulties" slate holds before a dead programme is moved on from (the Fire's slateHold, LiveTimings.kt at v1.0.0). */
export const SLATE_HOLD_MS = 3000;
/** How long a paused place is kept while the app is away (the Fire's pauseHoldMax). */
export const PAUSE_HOLD_MS = 60 * 60_000;
/** The most left in a dead block for the sitting to move on to the next show; more gets stand-ins (the Fire's standInThreshold, 30 min). */
export const STAND_IN_THRESHOLD_MS = 30 * 60 * 1000;
/** How many stand-ins may fail before the ident card holds to the block's end (the Fire's standInAttempts). */
export const STAND_IN_ATTEMPTS = 2;
/** How long a flip waits for another press before the player is retuned. */
export const SETTLE_MS = 400;
/**
 * How long a tune may go without a first picture before it is a timeout (the Fire's PLAYING_TIMEOUT, 20 s; not retried). Every tune
 * has it but the first of the app process (`COLD_PLAY_TIMEOUT_MS`); a seek, a resume and a retry come later, so 20 s too.
 */
export const PLAY_TIMEOUT_MS = 20_000;
/**
 * How long the FIRST tune of the app process may go without a first picture (the Fire's COLD_PLAYING_TIMEOUT, 45 s, TuneController.kt
 * at tag v1.0.0, #1215): a cold process parses the stream's index slowly. The claim is spent by that first tune whatever its outcome
 * (`claimColdPlay`, the Fire's `coldPlay.getAndSet(false)`), so a retry or a later tune waits `PLAY_TIMEOUT_MS`.
 */
export const COLD_PLAY_TIMEOUT_MS = 45_000;
let coldPlayClaimed = false;
/** True once, for the first tune of the process; false for every later one. */
export function claimColdPlay(): boolean {
  const first = !coldPlayClaimed;
  coldPlayClaimed = true;
  return first;
}
/**
 * How long a describe (the capabilities, the choices and the server's playback answer) may take before the tune fails: the play
 * timeout's 20 s, which starts only once a player does. A describe that is slower fails then, with no retry: its worst case is
 * about 25 s (15 s for the playback info plus 10 s for the binding probe), accepted. A seek whose describe sticks used to
 * leave the old player playing at the old position; now it fails at the deadline, with the card. A describe that answers after
 * the deadline is dropped, and the source stops any transcode it started (`ServerPlaybackSource.describe`, overtaken by the
 * release the failure makes). A 403's session check is waited for only as far as this leaves room.
 */
export const DESCRIBE_TIMEOUT_MS = 20_000;
/** How long before a block ends the next programme on the channel is asked for (Fire `preResolveLead`). */
export const PRE_RESOLVE_LEAD_MS = 45_000;
/** What that answer is kept past the programme's start, so the block's timer finds it. */
export const PRE_RESOLVE_SLACK_MS = 10_000;
/** How long after a neighbour's block ends they are looked at again (#814): past that answer's expiry. */
export const LOOK_AGAIN_SLACK_MS = 1_000;
/** The guide's now-line moves at every multiple of this (the minute boundary). */
export const CLOCK_TICK_MS = 60_000;
/** How long a held Up or Down waits after its first step before it steps again (Fire's flipRepeatDelay). */
export const FLIP_REPEAT_DELAY_MS = 400;
/** How often a held Up or Down steps after that (Fire's flipRepeatEvery), whatever rate the remote repeats at. */
export const FLIP_REPEAT_EVERY_MS = 250;
/** How long after a held key's last down or repeat the channel is tuned when its release never arrives (Fire's flipReleaseFallback). */
export const FLIP_RELEASE_FALLBACK_MS = 1000;
/** How long after a day is held the next one starts to be built in the background (it waits for the picture and the first key). */
export const PREPARE_DAYS_DELAY_MS = 30_000;
/** How long the screen waits for the saved last channel before it opens on the first channel instead (a store that hangs). */
export const LAST_CHANNEL_READ_MS = 400;
/**
 * Whether a flip pressed before the screen has a channel (while the last channel is read) is kept and applied, in order, as one flip
 * from the channel it opens on, as the Fire's `EarlyPresses` do (94c4c413, Flipping.kt:334-340, 363-370; EarlyPresses.kt). `false` drops
 * it, as before. At most `MAX_HELD_FLIPS` are kept.
 */
export const HOLD_EARLY_FLIPS = true;
/**
 * Whether the guide opens by itself, once, over the first channel of a first visit: when the store is read and has no last channel for this
 * server and user, after that channel's tune has started (the Fire's `onFirstVisit`, 94c4c413: LiveChannel.kt `choose` sets
 * `firstVisit = saved == null`, and the landing of the first sitting calls it once, #94, before any picture, so a slate or a stream that
 * later fails still gets it). As in the Fire an unreadable or damaged record reads as nothing saved (`FileLastChannelStore.load`: null "when
 * none is saved or the saved value can't be read"), so it is a first visit too; the one case the Fire has not is the 400 ms read limit
 * (`LAST_CHANNEL_READ_MS`): a read that hangs past it is not known, so no guide. Not when the viewer chose the channel, nor when a viewer's
 * action (a guide pick, a number, a flip) tuned inside the read: the opening tune then does not run. The record is per server and user and
 * sign-out leaves it, so it is once per user per server, not per launch. A lineup with no store (the demo library) never has one. Its
 * welcome note (the Fire's `FirstVisitNote`) stands in the guide's details panel until the first key press (`Guide` `firstVisitNote`). `false` is the revert.
 */
export const FIRST_VISIT_GUIDE = true;
/**
 * The most flips kept (mine; the Fire keeps all): a key held at the remote's repeat rate adds one press, so 20 distinct presses within
 * the 400 ms window is a stuck key or a test, and more would only spin the channel. `HOLD_EARLY_FLIPS` and this are build-time
 * constants (a revert, not runtime switches).
 */
export const MAX_HELD_FLIPS = 20;
/** How long after the first picture the restored days are laid out behind it (not before: it slows the tune, #903). */
export const WARM_LAYOUTS_DELAY_MS = 2_000;
