import {
  STATION_BREAK,
  type GuideCell,
  type GuideRow,
  type ProgramInfo,
} from "./guideModel";
import type { GuideKey } from "./guideNav";
import type { ItemDetails } from "@stationbreak/core";

// Pure text for the guide: the details of the focused cell and the key mapping. The reference's details panel
// (feature/guide/.../ui/GuidePanel.kt, spec 17 decision 6) shows: title (S/E for an episode), channel number and
// name, air time with "Now" or "Starts in N min". Its overview comes from the server on a dwell; there is none here.

const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);

/** "8:30 PM" in the device's local time. */
export function formatClock(ms: number): string {
  const d = new Date(ms);
  const h = d.getHours();
  return `${h % 12 === 0 ? 12 : h % 12}:${pad(d.getMinutes())} ${h < 12 ? "AM" : "PM"}`;
}

/**
 * Whether the guide shows a clock at the left of its time header, as the Fire's does (94c4c413, `FG/GuideGrid.kt:383-385`:
 * `ProgramText.dayTime(nowMs, zone, is24h).uppercase()` in the channel column's width). `false` is the revert: the box stays empty.
 */
export const GUIDE_CLOCK = true;

const WEEKDAYS = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"] as const;

/**
 * The weekday and the wall-clock time in the device's zone, in capitals, "MON 8:12 PM": the Fire's `ProgramText.dayTime` (the weekday in
 * "EEE" form, a space, the time, upper-cased). Cut to the minute, as `formatClock` is. Always 12-hour here, as `formatClock` is (the
 * Fire follows the device's 24-hour setting: gap B3 of the gaps file).
 */
export function dayTimeText(ms: number): string {
  // Capitals already: the weekdays are, and so are AM and PM (the Fire upper-cases its "Mon 8:12 PM").
  return `${WEEKDAYS[new Date(ms).getDay()]} ${formatClock(ms)}`;
}

export function formatRange(startMs: number, endMs: number): string {
  return `${formatClock(startMs)} - ${formatClock(endMs)}`;
}

/**
 * "S2 E5 · episode title" for an episode of a known series (the numbers that are known, else the title alone); null for a movie and for
 * anything without a series name (its title is then the heading's own). The one episode line of the guide's panel and the live banner, as
 * in the Fire (`ProgramText.episodeLine`, core/ui ProgramText.kt:147-167, used by both `GuideText.episodeLine` and `BannerText.episodeLine`;
 * strings `program_episode_both`, `_season`, `_number`). A number that is not a number (undefined) is taken as unknown.
 */
export function episodeLine(info: ProgramInfo): string | null {
  if (info.kind !== "Episode" || info.seriesName === null) return null;
  const season =
    typeof info.seasonNumber === "number" ? info.seasonNumber : null;
  const episode =
    typeof info.episodeNumber === "number" ? info.episodeNumber : null;
  if (season !== null && episode !== null) {
    return `S${season} E${episode} · ${info.title}`;
  }
  if (season !== null) return `S${season} · ${info.title}`;
  if (episode !== null) return `E${episode} · ${info.title}`;
  return info.title;
}

function minutes(ms: number): number {
  return Math.max(1, Math.round(ms / 60_000));
}

const META_SEPARATOR = " · ";
/** How many genres the meta line names (Fire `META_GENRES`). */
const META_GENRES = 2;

/**
 * The one short line under the title (Fire `metaLine`, GuideText.kt): the year, the runtime (rounded down to whole minutes; under a minute counts
 * as absent: "45 min", "2 h", "1 h 5 min") and the first two genres, in that order, " · " apart; null when there is nothing to say.
 */
export function metaLine(
  year: number | null,
  runtimeMs: number | null,
  genres: readonly string[],
): string | null {
  const total = runtimeMs === null ? 0 : Math.floor(runtimeMs / 60_000);
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  const runtime =
    total <= 0
      ? null
      : hours === 0
        ? `${rest} min`
        : rest === 0
          ? `${hours} h`
          : `${hours} h ${rest} min`;
  const named = genres
    .filter((g) => g.trim() !== "")
    .slice(0, META_GENRES)
    .join(", ");
  const parts = [
    year === null ? null : String(year),
    runtime,
    named === "" ? null : named,
  ].filter((p): p is string => p !== null);
  return parts.length === 0 ? null : parts.join(META_SEPARATOR);
}

/** The status word of a programme that is over (`statusOf`'s; `detailsOf` drops it with `noEndedStatus`). */
export const ENDED = "Ended";

/** The status word of a programme on now (Fire `guide_now`). */
export const NOW = "Now";

/** "Now", "Starts in 25 min" (or "1 h 5 min"), or "Ended". */
export function statusOf(cell: GuideCell, nowMs: number): string {
  if (cell.startMs <= nowMs && nowMs < cell.endMs) {
    return NOW;
  }
  if (cell.startMs > nowMs) {
    const m = minutes(cell.startMs - nowMs);
    return m < 60
      ? `Starts in ${m} min`
      : `Starts in ${Math.floor(m / 60)} h ${m % 60} min`;
  }
  return ENDED;
}

export interface CellDetails {
  readonly title: string;
  /** "S1 E2  ·  Episode title" for an episode; null otherwise. */
  readonly episode: string | null;
  readonly channel: string;
  readonly time: string;
  /**
   * "Now", "Starts in N min" or "Ended"; the EMPTY string means no status text (a programme that is over, with `noEndedStatus`).
   */
  readonly status: string;
  /** Year, runtime and genres, when known (`metaLine`); a break's is what is up next. */
  readonly meta: string | null;
  /** What the server says the programme is about, once fetched (Fire's overview); null until then and for anything but a programme. */
  readonly overview: string | null;
  readonly onAir: boolean;
}

/**
 * A break's meta line: "Up next: <title> at <time>", or "Up next at <time>" when the programme that follows has no
 * title (it is unavailable) or nothing does. The time is when it starts, or the break's end when nothing follows.
 */
export function upNextLine(cell: GuideCell): string {
  const time = formatClock(cell.upNextMs ?? cell.endMs);
  const title = cell.upNextTitle;
  return title !== null && title !== undefined && title.trim() !== ""
    ? `Up next: ${title} at ${time}`
    : `Up next at ${time}`;
}

/**
 * Whether the panel's channel line says the channel is the one live TV is on ("3 · Name · Playing"): the Fire's `GuideText.channelLine`
 * with the `guide_playing` word (94c4c413, GuidePanel.kt:103-104,206-211: `playing = current != null && shown.channel == current`, for every
 * kind of cell). "Playing" there means the channel TUNED LAST, the one playing or being tuned (`LiveChannel.kt:167-168` `playingChannel`: "The
 * channel tuned last (the one playing, or being tuned)"), so it shows while the picture loads and over a card, as in the Fire; the Vega
 * `currentChannel` is the same (set when a tune starts). The Fire's channel panel (`GuideChannelPanel.kt`) has no such word, so neither has the
 * channel box here. `false` is the revert: number and name only.
 */
export const GUIDE_PLAYING_MARKER = true;

/** The word the channel line adds for the playing channel (the Fire's `guide_playing`). */
const PLAYING_WORD = "Playing";

/**
 * The details panel's time wording, one switch each, `false` restoring the earlier text exactly (94c4c413, the Fire):
 * - `slotLikeFire`: a slot reads "8:00 – 8:30 PM" (the meridiem once when both ends are in the same half of the day, an en dash, the weekday
 *   in front when it starts on another day than today) as `ProgramText.slotOn` writes it (core/ui ProgramText.kt:64-101); before it was
 *   "8:00 PM - 8:30 PM".
 * - `noEndedStatus`: a programme that is over shows no status text, as `GuidePanel.kt`'s `LaterTimes` shows none (`else -> null`, :384); before it
 *   said "Ended".
 * - `removedWord`: a programme that left the library is "Removed" (`GuideText.kt` `cellTitle`, string `guide_unavailable`); before, "Unavailable".
 * - `offTheAirWord`: a slate is "Off the air until 8:30 PM" (string `program_off_air_until`); before, "Off air until 8:30 PM".
 */
export interface PanelWording {
  readonly slotLikeFire: boolean;
  readonly noEndedStatus: boolean;
  readonly removedWord: boolean;
  readonly offTheAirWord: boolean;
}

export const GUIDE_PANEL_WORDING: PanelWording = {
  slotLikeFire: true,
  noEndedStatus: true,
  removedWord: true,
  offTheAirWord: true,
};

/** The words the slate and a removed programme are called, in the panel, on the grid and in the channel box: ONE source, so they cannot drift. */
export interface GuideWords {
  readonly offAir: string;
  readonly removed: string;
}

/** The Fire's words ("Off the air", `guide_off_air`; "Removed", `guide_unavailable`) or, per switch, the earlier ones ("Off air", "Unavailable"). */
export function wordsOf(wording: PanelWording): GuideWords {
  return {
    offAir: wording.offTheAirWord ? "Off the air" : "Off air",
    removed: wording.removedWord ? "Removed" : "Unavailable",
  };
}

const SHORT_WEEKDAYS = [
  "Sun",
  "Mon",
  "Tue",
  "Wed",
  "Thu",
  "Fri",
  "Sat",
] as const;

const meridiem = (ms: number): string =>
  new Date(ms).getHours() < 12 ? "AM" : "PM";

/** "8:30" for the minutes of a 12-hour clock, with no meridiem. */
function plainClock(ms: number): string {
  const d = new Date(ms);
  const h = d.getHours();
  return `${h % 12 === 0 ? 12 : h % 12}:${pad(d.getMinutes())}`;
}

/**
 * A slot as the Fire writes it (`ProgramText.slotOn`): "8:00 – 8:30 PM", "11:30 AM – 12:00 PM" when the ends are in different halves of the
 * day, with the weekday in front ("Tue 1:00 – 1:30 AM") when it starts on another day than `todayMs`. Always 12-hour here, as `formatClock`
 * is (the Fire follows the device's 24-hour setting: gap B3, held).
 */
export function slotOf(
  startMs: number,
  endMs: number,
  todayMs?: number,
): string {
  const sameHalf = meridiem(startMs) === meridiem(endMs);
  const first = sameHalf ? plainClock(startMs) : formatClock(startMs);
  const slot = `${first} – ${formatClock(endMs)}`;
  // No day to compare to (the Fire's banner slot, `ProgramText.slot`): no weekday.
  if (todayMs === undefined) return slot;
  return sameDay(startMs, todayMs) ? slot : `${weekdayOf(startMs)} ${slot}`;
}

const weekdayOf = (ms: number): string =>
  SHORT_WEEKDAYS[new Date(ms).getDay()]!;

const sameDay = (a: number, b: number): boolean =>
  new Date(a).toDateString() === new Date(b).toDateString();

/** A half hour's label on the clock strip: the time, with "Tue" in front where it is in another day than `beforeMs` (Fire `ClockStrip`). */
export function tickText(ms: number, beforeMs: number): string {
  return sameDay(ms, beforeMs)
    ? formatClock(ms)
    : `${weekdayOf(ms)} ${formatClock(ms)}`;
}

export function detailsOf(
  row: GuideRow,
  cell: GuideCell,
  nowMs: number,
  playing = false,
  wording: PanelWording = GUIDE_PANEL_WORDING,
  item: ItemDetails | null = null,
): CellDetails {
  const channel = `${row.channelNumber} · ${row.channelName}${playing ? ` · ${PLAYING_WORD}` : ""}`;
  const time = wording.slotLikeFire
    ? slotOf(cell.startMs, cell.endMs, nowMs)
    : formatRange(cell.startMs, cell.endMs);
  const said = statusOf(cell, nowMs);
  const status = wording.noEndedStatus && said === ENDED ? "" : said;
  const words = wordsOf(wording);
  const onAir = status === NOW;
  if (cell.kind === "break") {
    // The reference's panel: the title "Station break", the meta line what is up next (upNextLine).
    return {
      title: STATION_BREAK,
      episode: null,
      channel,
      time,
      status,
      meta: upNextLine(cell),
      overview: null,
      onAir,
    };
  }
  if (cell.kind === "slate") {
    return {
      title: `${words.offAir} until ${formatClock(cell.endMs)}`,
      episode: null,
      channel,
      time,
      status,
      meta: null,
      overview: null,
      onAir,
    };
  }
  const info = cell.info;
  if (info === null) {
    return {
      title: words.removed,
      episode: null,
      channel,
      time,
      status,
      meta: null,
      overview: null,
      onAir,
    };
  }
  const title = cell.title ?? info.title;
  const episode = episodeLine(info);
  // What the server says once it has (the Fire's panel is built from it alone); until then the year and runtime the lineup holds.
  const meta =
    item === null
      ? metaLine(info.productionYear, info.runtimeMs, [])
      : metaLine(
          item.productionYear ?? info.productionYear,
          item.runtime === null ? info.runtimeMs : Number(item.runtime),
          item.genres,
        );
  return {
    title,
    episode,
    channel,
    time,
    status,
    meta,
    overview: item?.overview ?? null,
    onAir,
  };
}

/**
 * What a screen reader says of a grid cell (Fire `cellDescription` and `CellLabels.kt`): "Title, 8:30 – 9:00 PM", ", on now", and
 * ", playing" for the one on now on the channel live TV is on. A slate is its plate; a break is its panel title and what is up next.
 * Always 12-hour (`slotOf`).
 */
export function cellSpokenLabel(
  cell: GuideCell,
  nowMs: number,
  playing: boolean,
  wording: PanelWording = GUIDE_PANEL_WORDING,
): string {
  const words = wordsOf(wording);
  const title =
    cell.kind === "slate"
      ? words.offAir.toUpperCase()
      : cell.kind === "break"
        ? `${STATION_BREAK}${META_SEPARATOR}${upNextLine(cell)}`
        : (cell.title ?? words.removed);
  const said = `${title}, ${slotOf(cell.startMs, cell.endMs)}`;
  if (nowMs < cell.startMs || nowMs >= cell.endMs) return said;
  return `${said}, on now${playing ? ", playing" : ""}`;
}

/** A remote event (`HWEvent.eventType`) as a guide key; null for keys the guide ignores. */
export function keyOf(eventType: string): GuideKey | null {
  switch (eventType) {
    case "up":
    case "down":
    case "left":
    case "right":
    case "select":
    case "back":
    case "menu":
      return eventType;
    default:
      return null;
  }
}

/**
 * What a screen reader says of the focused programme (Fire `DetailsPanel`'s live region): not the minutes left, which
 * change every minute, nor the overview, which arrives later and would have it all said again.
 */
export function spokenDetails(details: CellDetails): string {
  return [
    details.channel,
    details.title,
    details.episode,
    details.onAir ? NOW : null,
    details.meta,
    details.time,
  ]
    .filter(Boolean)
    .join(", ");
}
