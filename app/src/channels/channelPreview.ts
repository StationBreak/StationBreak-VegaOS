// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// What the sheet's channel would air next, or that nothing in the libraries fits it (Fire `PreviewRow`): worked out by
// the core's `previewSteps` after a quiet 400 ms, paced as background work, as the picture plays beside it.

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

/** Fire's words for an answer. */
export function previewText(preview: ChannelPreview): string {
  if (preview.kind === "nothingFits")
    return "Nothing in your libraries fits this channel yet";
  if (preview.kind === "unavailable") return "Preview not available right now";
  if (preview.next.length === 0) return `${preview.itemCount} fit so far`;
  return `Up next: ${preview.next
    .slice(0, PREVIEW_ITEMS)
    .map(itemText)
    .join(" · ")}`;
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

/** The line for `draft`; null when there is no library to preview it from. */
export function usePreviewLine(
  draft: ChannelDraft,
  library: ChannelLibrary | undefined,
  of: PreviewOf | undefined,
): string | null {
  const pool = poolOf(draft);
  // Nothing to draw from airs nothing, without reading the library.
  const bare = draft.sources.length === 0 && draft.kept.length === 0;
  const [answer, setAnswer] = useState<{ pool: string; text: string } | null>(
    null,
  );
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
          if (live) setAnswer({ pool, text: previewText(preview) });
        },
        (e: unknown) => {
          if (live && !isStepsCancelled(e))
            setAnswer({ pool, text: previewText({ kind: "unavailable" }) });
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
  return answer?.pool === pool ? answer.text : "Counting what fits…";
}
