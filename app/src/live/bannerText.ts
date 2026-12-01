import { formatRange } from "../guide/guideDetails";
import type { ProgramInfo } from "../guide/guideModel";

// The banner's second line, as the Fire's banner writes it (94c4c413: `ProgramText.slot` and `BannerText.minutesLeft` over
// `ProgramText.minutesUntil`, core/ui ProgramText.kt:127-139). The slot reuses the guide's `formatRange`. No React or Vega imports.

const MINUTE_MS = 60_000;

/**
 * The minutes from `nowMs` to `endMs` as the viewer reads them: the clock's minute against the slot's minute (both cut to the minute),
 * at least 1 until the end and 0 from then on; counted from `startMs` before the programme starts. A programme ending at 8:51:40
 * with the clock at 8:29 has 22 minutes left, as on a cable box (the Fire's #440).
 */
export function minutesLeft(
  startMs: number,
  endMs: number,
  nowMs: number,
): number {
  const now = Math.max(nowMs, startMs);
  if (endMs <= now) return 0;
  return Math.max(
    1,
    Math.floor(endMs / MINUTE_MS) - Math.floor(now / MINUTE_MS),
  );
}

/** "8:00 PM - 8:30 PM · 22 min left": the slot and the minutes left. */
export function bannerMeta(
  startMs: number,
  endMs: number,
  nowMs: number,
): string {
  return `${formatRange(startMs, endMs)} · ${minutesLeft(startMs, endMs, nowMs)} min left`;
}

/**
 * "S2 E5 · episode title" for an episode of a known series (the numbers that are known, else the title alone); null for a movie and for
 * anything without a series name (its title is then the banner's own). The Fire's `ProgramText.episodeLine`
 * (core/ui ProgramText.kt:147-167; the strings `program_episode_both`, `_season` and `_number`).
 */
export function episodeLine(info: ProgramInfo): string | null {
  if (info.kind !== "Episode" || info.seriesName === null) return null;
  const { seasonNumber: season, episodeNumber: episode, title } = info;
  if (season !== null && episode !== null) {
    return `S${season} E${episode} · ${title}`;
  }
  if (season !== null) return `S${season} · ${title}`;
  if (episode !== null) return `E${episode} · ${title}`;
  return title;
}
