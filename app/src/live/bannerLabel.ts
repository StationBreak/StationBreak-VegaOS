// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { formatClock } from "../guide/guideDetails";
import type { OnAir } from "./onAir";

// The words and the decisions of the Fire's banner label and "Next" line (feature/live Banners.kt, LiveState.kt `BannerLabel`, Sitting.kt
// `showWatching`, ui/CableBanner.kt `labelText`, core/ui `program_next`; tag v1.0.0). No React or Vega imports.

/** What a banner says about its show (Fire `BannerLabel`, the ones this screen can reach). */
export type BannerLabel =
  | "tuningIn"
  | "now"
  | "upNext"
  | "fillingIn"
  | "switchingAudio"
  | "switchingSubtitles"
  | "switchingVersion";

/** The label's words (Fire strings `live_label_*`); the banner draws them in capitals. A stand-in's is "Programme change". */
export const LABEL_WORDS: Readonly<Record<BannerLabel, string>> = {
  tuningIn: "Tuning in",
  now: "Now",
  upNext: "Up next",
  fillingIn: "Programme change",
  switchingAudio: "Switching audio",
  switchingSubtitles: "Switching subtitles",
  switchingVersion: "Switching version",
};

/** Once the picture plays, "Tuning in" and a switch's "Switching ..." become "Now" and the rest stay (Fire `showWatching`: "Programme change stays"). */
export function labelAtPicture(label: BannerLabel): BannerLabel {
  return label === "tuningIn" ||
    label === "switchingAudio" ||
    label === "switchingSubtitles" ||
    label === "switchingVersion"
    ? "now"
    : label;
}

/** A card for what comes next has not begun: no progress line and no minutes left (Fire `CableBanner`). */
export function showsProgress(label: BannerLabel | null): boolean {
  return label !== "upNext";
}

/** How many following blocks are looked through for the next program (Fire `UP_NEXT_WINDOW`: a day of half hours). */
export const UP_NEXT_WINDOW = 48;

/** The program that follows a banner: its title as the banner shows it, and its start (Fire `NextProgram`). */
export interface NextProgram {
  readonly title: string;
  readonly startMs: number;
}

/**
 * The first program with a name to show among the blocks after `from` (Fire `firstProgramBefore`, widened as `upNextBlock` does): a slate is
 * passed over, and so is a program the library no longer names (`named` false), which would hide the one after it. `after` gives the block
 * that follows a block, null at the end of what is built. Null when none is found within `UP_NEXT_WINDOW` blocks.
 */
export function nextProgram(
  from: OnAir,
  after: (air: OnAir) => OnAir | null,
  named: (itemId: string) => boolean,
): Extract<OnAir, { kind: "program" }> | null {
  let at = from;
  for (let i = 0; i < UP_NEXT_WINDOW; i++) {
    const next = after(at);
    if (
      next === null ||
      next.kind === "offAir" ||
      (at.kind !== "offAir" && next.blockStartMs < at.blockEndMs)
    ) {
      return null;
    }
    if (next.kind === "program" && named(next.itemId)) return next;
    at = next;
  }
  return null;
}

/** The "Next" line in three parts, so the title alone gives way (Fire cuts the title so the time always shows). */
export function nextParts(next: NextProgram): {
  readonly lead: string;
  readonly title: string;
  readonly tail: string;
} {
  return {
    lead: "Up next: ",
    title: next.title,
    tail: ` at ${formatClock(next.startMs)}`,
  };
}

/** The "Next" line whole, for a screen reader (Fire `program_next`: "Up next: %1$s at %2$s"). */
export function nextSpoken(next: NextProgram): string {
  const { lead, title, tail } = nextParts(next);
  return `${lead}${title}${tail}`;
}
