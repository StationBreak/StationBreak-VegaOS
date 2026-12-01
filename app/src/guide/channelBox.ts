import { channelNumber } from "@stationbreak/core/src/engine/lineup/lineup";
import type { LineupChannel } from "@stationbreak/core/src/engine/lineup/lineup";
import {
  bandOf,
  type StarterCatalogView,
} from "@stationbreak/core/src/engine/lineup/recipe";
import {
  formatClock,
  GUIDE_PANEL_WORDING,
  wordsOf,
  type GuideWords,
} from "./guideDetails";
import { STATION_BREAK, type GuideCell } from "./guideModel";

// The words of the guide's channel box under the name (reference feature/guide/.../ui/ChannelBoxText.kt, #777): its tag
// line, its tags, and what is on now and next. Pure functions; the box itself is drawn by Guide.tsx.
//
// Not ported yet: a custom channel's tag line from the first row of the properties sheet's "What it plays" (the port
// has no custom channel builder or properties sheet), and the hours / "Home to:" / "Mostly:" lines (no holdings).

export type ChannelKind = "starter" | "custom" | "leftovers";

/** Who a channel is, as the box shows it (the reference's ChannelIdentity, without `plays`). */
export interface ChannelIdentity {
  readonly kind: ChannelKind;
  readonly kid: boolean;
  /** The rating ceiling, a rating-ladder name; null for none. */
  readonly ceiling: string | null;
  /** A starter's one line from the catalog; null for any other channel. */
  readonly personality: string | null;
}

/** The identity of `channel` from `catalog`; null for a channel the app cannot read (it is never on the guide). */
export function channelIdentityOf(
  channel: LineupChannel,
  catalog: StarterCatalogView,
): ChannelIdentity | null {
  const source = channel.source;
  switch (source.kind) {
    case "starter": {
      const recipe = catalog.recipes.find((r) => r.key === source.recipeKey);
      return {
        kind: "starter",
        kid: recipe?.band === "kids",
        ceiling: recipe?.maxRating ?? null,
        personality: recipe?.personality ?? null,
      };
    }
    case "leftovers": {
      const recipe = catalog.leftovers.find((r) => r.key === source.recipeKey);
      const number = recipe?.number ?? channelNumber(channel);
      return {
        kind: "leftovers",
        kid: number !== null && bandOf(number) === "kids",
        ceiling: recipe?.maxRating ?? source.maxRating,
        personality: null,
      };
    }
    case "custom":
      return { kind: "custom", kid: false, ceiling: null, personality: null };
    default:
      return null;
  }
}

/** The leftovers channel's line in the properties sheet's words. */
export const PLAYS_LEFTOVERS = "Plays whatever nothing else does";

/** The tag line: its text, and whether it is the recipe's own personality or words about the rules. */
export interface TagLine {
  readonly text: string;
  readonly personality: boolean;
}

const QUOTES = /^["“”'‘’]+|["“”'‘’]+$/g;

/**
 * The line under the channel's name: a starter's personality, without quotation marks; a leftovers channel's "Plays
 * whatever nothing else does"; null when there is nothing to say.
 */
export function tagLineOf(identity: ChannelIdentity): TagLine | null {
  const personality =
    identity.personality?.trim().replace(QUOTES, "").trim() ?? "";
  if (personality !== "") return { text: personality, personality: true };
  if (identity.kind === "leftovers") {
    return { text: PLAYS_LEFTOVERS, personality: false };
  }
  return null;
}

/**
 * The tags, upper-case: "KIDS · UP TO <ceiling>" (or "KIDS" with no ceiling) for a kids channel, then the kind:
 * "BUILT-IN", "CUSTOM" or "LEFTOVERS".
 */
export function channelTagsOf(identity: ChannelIdentity): string[] {
  const tags: string[] = [];
  if (identity.kid) {
    tags.push(
      identity.ceiling === null ? "Kids" : `Kids · up to ${identity.ceiling}`,
    );
  }
  switch (identity.kind) {
    case "starter":
      tags.push("Built-in");
      break;
    case "custom":
      tags.push("Custom");
      break;
    case "leftovers":
      tags.push("Leftovers");
      break;
  }
  return tags.map((t) => t.toUpperCase());
}

const MINUTE_MS = 60_000;

/**
 * The minutes from `nowMs` to `atMs` as the viewer reads them (the reference's ProgramText.minutesUntil): both cut to
 * the minute, at least 1 until `atMs`, 0 from then on.
 */
export function minutesUntil(atMs: number, nowMs: number): number {
  if (atMs <= nowMs) return 0;
  return Math.max(
    1,
    Math.floor(atMs / MINUTE_MS) - Math.floor(nowMs / MINUTE_MS),
  );
}

export const ON_NOW_SEPARATOR = " · ";

/**
 * The On now / Next line in its parts: `onNow` ("On now: <title>") may be ellipsized, `minutesLeft` always shows,
 * `next` ("Next: <title> at <time>") shows only whole; null when nothing follows.
 */
export interface OnNowLine {
  readonly onNow: string;
  readonly minutesLeft: string;
  readonly next: string | null;
}

export function onNowText(line: OnNowLine): string {
  return [line.onNow, line.minutesLeft, line.next]
    .filter((p): p is string => p !== null)
    .join(ON_NOW_SEPARATOR);
}

function gridLabel(cell: GuideCell, words: GuideWords): string {
  switch (cell.kind) {
    case "programme":
      return cell.title !== null && cell.title.trim() !== ""
        ? cell.title
        : words.removed;
    case "slate":
      return words.offAir;
    case "break":
      return STATION_BREAK;
    case "unavailable":
      return words.removed;
  }
}

/**
 * "On now: <title> · <N> min left · Next: <title> at <time>" from the row's own `cells`: the cell airing at `nowMs`,
 * and the first after it that is not a station break. Null when nothing airs at `nowMs`.
 */
export function onNowNextLine(
  cells: readonly GuideCell[],
  nowMs: number,
  time: (ms: number) => string = formatClock,
  words: GuideWords = wordsOf(GUIDE_PANEL_WORDING),
): OnNowLine | null {
  const now = cells.find((c) => c.startMs <= nowMs && nowMs < c.endMs);
  if (now === undefined) return null;
  const next = cells.find((c) => c.startMs >= now.endMs && c.kind !== "break");
  return {
    onNow: `On now: ${gridLabel(now, words)}`,
    minutesLeft: `${minutesUntil(now.endMs, nowMs)} min left`,
    next:
      next === undefined
        ? null
        : `Next: ${gridLabel(next, words)} at ${time(next.startMs)}`,
  };
}
