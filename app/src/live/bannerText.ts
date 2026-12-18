import { formatRange, slotOf } from "../guide/guideDetails";
import { BANNER_SLOT_LIKE_FIRE } from "./liveTimings";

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

/**
 * How far in the viewer joined (Fire `BannerText.joined`, ui/BannerText.kt:149): "12 min in", or "Just started" under a minute (whole minutes,
 * rounded down); null when `joinedMs` is null (a cut at the start, an "up next").
 */
export function joinedText(joinedMs: number | null): string | null {
  if (joinedMs === null) return null;
  const minutes = Math.floor(joinedMs / MINUTE_MS);
  return minutes < 1 ? "Just started" : `${minutes} min in`;
}

/**
 * "8:00 – 8:30 PM · 12 min in · 22 min left": the slot and the minutes left. The slot is the Fire's banner slot, `ProgramText.slot` (CableBanner.kt:260-262:
 * the panel's slot without the weekday: the meridiem once when both ends are in the same half of the day, an en dash); with `fireSlot` false
 * (`BANNER_SLOT_LIKE_FIRE`) it is the guide's earlier form, "8:00 PM - 8:30 PM". The banner is intentionally on `slot`, not `slotOn`: it names no
 * weekday, as the Fire's does not.
 */
export function bannerMeta(
  startMs: number,
  endMs: number,
  nowMs: number,
  fireSlot: boolean = BANNER_SLOT_LIKE_FIRE,
  withLeft: boolean = true,
  joinedMs: number | null = null,
): string {
  const slot = fireSlot ? slotOf(startMs, endMs) : formatRange(startMs, endMs);
  // A card for what comes next has not begun, so it has no minutes left (Fire `CableBanner` `MetaLine`).
  // "N min in" sits between the slot and the minutes left, and both show on a tune banner (Fire `MetaLine`).
  const parts = [slot, joinedText(joinedMs)];
  if (withLeft) parts.push(`${minutesLeft(startMs, endMs, nowMs)} min left`);
  return parts.filter((p) => p !== null).join(" · ");
}
