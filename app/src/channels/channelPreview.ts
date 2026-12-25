// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// What the builder's channel would air next, or that nothing in the libraries fits it (Fire `PreviewRow` on the sheet,
// `Footer` on the steps): worked out by the core's `previewSteps` after a quiet 400 ms, paced as background work, as the
// picture plays beside it.

import { useEffect, useMemo, useState } from "react";
import {
  isStepsCancelled,
  previewSteps,
  runAsync,
  type ChannelDraft,
  type ChannelId,
  type ChannelPreview,
  type Lineup,
  type PreviewItem,
  type SkippedPick,
} from "@stationbreak/core";
import { pacingNow } from "../data/pacingClock";
import { BACKGROUND_BUDGET_MS } from "../data/plan";
import { backgroundYield } from "../data/yieldNow";
import { PRO_ENTITLED } from "../kids/proGate";
import type { ChannelLibrary } from "./channelSources";

/** Fire's `PREVIEW_DEBOUNCE`. */
export const PREVIEW_DEBOUNCE_MS = 400;
// Fire's `PREVIEW_ITEMS`.
const PREVIEW_ITEMS = 3;

const itemText = (item: PreviewItem): string =>
  item.seriesName !== null && item.season !== null && item.episode !== null
    ? `${item.seriesName} S${item.season}E${item.episode} (${item.minutes} min)`
    : `${item.name ?? "Untitled"} (${item.minutes} min)`;

const NOTHING_FITS = "Nothing in your libraries fits this channel yet";
// Fire's `SKIPPED_SHOWN`.
const SKIPPED_SHOWN = 2;

// How many fit, and how long they run once that is known (Fire `barCountText`).
function countText(count: number, minutes: number): string {
  if (minutes <= 0) return `${count} fit so far`;
  const hours = Math.floor(minutes / 60);
  const rest = `${minutes % 60} min`;
  return `${count} fit, ${hours > 0 ? `${hours} h ${rest}` : rest} of programmes`;
}

function skippedText(skipped: readonly SkippedPick[]): string {
  const picks = skipped.map(
    (s) =>
      `${s.label} (${s.reason === "notMadeForKids" ? "Not made for kids" : "Rated above the kids limit"})`,
  );
  const more = picks.length - SKIPPED_SHOWN;
  const shown = picks.slice(0, SKIPPED_SHOWN).join(", ");
  return `Skipped for Tots: ${more > 0 ? `${shown} and ${more} more` : shown}`;
}

const nextText = (next: readonly PreviewItem[]) =>
  `Up next: ${next.slice(0, PREVIEW_ITEMS).map(itemText).join(" · ")}`;

/** Fire's words for an answer on the sheet: what is next, or else the count. */
export function previewText(preview: ChannelPreview): string {
  if (preview.kind === "nothingFits") return NOTHING_FITS;
  if (preview.kind === "unavailable") return "Preview not available right now";
  return preview.next.length === 0
    ? countText(preview.itemCount, preview.totalRuntimeMinutes)
    : nextText(preview.next);
}

/** The sheet's line, and under it the picks a Tots channel leaves out (Fire `SheetLine.Skipped`). */
function sheetText(preview: ChannelPreview, tots: boolean): string {
  const line = previewText(preview);
  return tots && preview.kind !== "unavailable" && preview.skipped.length > 0
    ? `${line}\n${skippedText(preview.skipped)}`
    : line;
}

/** Fire's words under a step: the count, what is next, and for a Tots channel the picks it leaves out. */
export function footerText(preview: ChannelPreview, tots: boolean): string {
  if (preview.kind === "unavailable") return previewText(preview);
  const lines =
    preview.kind === "nothingFits"
      ? [countText(0, 0), NOTHING_FITS]
      : [countText(preview.itemCount, preview.totalRuntimeMinutes)];
  if (preview.kind === "ready" && preview.next.length > 0)
    lines.push(nextText(preview.next));
  if (tots && preview.skipped.length > 0)
    lines.push(skippedText(preview.skipped));
  return lines.join("\n");
}

// The preview does not depend on the name or the number, so typing one does not start the wait again.
const poolOf = (d: ChannelDraft) =>
  JSON.stringify([
    d.sources,
    d.leaveOut,
    d.filters,
    d.order,
    d.seriesCap,
    d.filmCap,
    d.tier,
  ]);

export interface PreviewOf {
  readonly lineup: () => Lineup;
  /** The channel being edited; null for a new one. */
  readonly editing: ChannelId | null;
  /** The channel a new one is copied from, whose kept rules it carries. */
  readonly origin?: ChannelId;
}

/** The lines for `draft`, a step's `footer` or the sheet's; null when there is no library to preview it from. */
export function usePreviewLine(
  draft: ChannelDraft,
  library: ChannelLibrary | undefined,
  of: PreviewOf | undefined,
  footer = false,
): string | null {
  const pool = poolOf(draft);
  // Nothing to draw from airs nothing, without reading the library.
  const bare = draft.sources.length === 0 && draft.kept.length === 0;
  const [answer, setAnswer] = useState<{
    pool: string;
    preview: ChannelPreview;
  } | null>(null);
  const asked = useMemo(
    () => ({ draft, of }),
    // Only what the pool depends on asks again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pool],
  );
  const snapshot = library?.snapshot;
  useEffect(() => {
    const { draft: wanted, of: target } = asked;
    if (snapshot === undefined || target === undefined || bare)
      return undefined;
    let live = true;
    const timer = setTimeout(() => {
      runAsync(
        previewSteps({
          draft: wanted,
          editing: target.editing,
          origin: target.origin ?? null,
          lineup: target.lineup(),
          atMs: BigInt(Date.now()),
          readSnapshot: () => snapshot,
          adultAllowed: PRO_ENTITLED,
        }),
        {
          now: pacingNow,
          pause: backgroundYield,
          budgetMs: BACKGROUND_BUDGET_MS,
          isLive: () => live,
        },
      ).then(
        (preview) => {
          if (live) setAnswer({ pool, preview });
        },
        (e: unknown) => {
          if (live && !isStepsCancelled(e))
            setAnswer({ pool, preview: { kind: "unavailable" } });
        },
      );
    }, PREVIEW_DEBOUNCE_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [asked, pool, bare, snapshot]);
  if (snapshot === undefined || of === undefined) return null;
  if (bare) return previewText({ kind: "nothingFits", skipped: [] });
  if (answer?.pool !== pool) return "Counting what fits…";
  const tots = draft.tier === "tots";
  return footer
    ? footerText(answer.preview, tots)
    : sheetText(answer.preview, tots);
}
