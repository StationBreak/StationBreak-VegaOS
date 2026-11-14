import type {
  RuleItem,
  RuleSeries,
  RuleSnapshot,
  CanonicalId,
} from "@stationbreak/core/src/model/types";
import type { ProgramInfo } from "../guide/guideModel";

// What the guide and the banner show of a programme, made from the names the snapshot builder already holds. The names
// are server data: they go to the screen only, never to a log, an error or the debug report, and they are cleaned and
// capped here before anything displays them. No React or Vega imports.

/** The longest title or series name shown, in characters. A server can send a name of any length. */
export const MAX_TITLE_CHARS = 80;

const ELLIPSIS = "…";

// Controls (C0, C1), the line and paragraph separators, zero-width and bidirectional formatting characters: none of
// them is a letter, and bidi overrides can reorder the text around them. As code point ranges, inclusive.
const UNSEEN_RANGES: readonly (readonly [number, number])[] = [
  [0x0000, 0x001f],
  [0x007f, 0x009f],
  [0x00ad, 0x00ad],
  [0x034f, 0x034f],
  [0x061c, 0x061c],
  [0x180e, 0x180e],
  [0x200b, 0x200f],
  [0x2028, 0x202e],
  [0x2060, 0x206f],
  [0xfe00, 0xfe0f],
  [0xfeff, 0xfeff],
  [0xfff9, 0xfffb],
  [0xe0000, 0xe007f],
  [0xe0100, 0xe01ef],
];

const UNSEEN = new RegExp(
  `[${UNSEEN_RANGES.map(([from, to]) => `${hex(from)}-${hex(to)}`).join("")}]`,
  "gu",
);

function hex(code: number): string {
  return `\\u{${code.toString(16)}}`;
}

/**
 * `text` as one line of at most MAX_TITLE_CHARS characters (counted as whole code points, so a pair is never cut in
 * half): unseen characters become spaces, runs of space collapse, and a cut ends in an ellipsis. An empty result is null.
 */
export function displayText(text: string): string | null {
  const clean = text.replace(UNSEEN, " ").replace(/\s+/g, " ").trim();
  if (clean === "") return null;
  const points = Array.from(clean);
  if (points.length <= MAX_TITLE_CHARS) return clean;
  return `${points
    .slice(0, MAX_TITLE_CHARS - 1)
    .join("")
    .trimEnd()}${ELLIPSIS}`;
}

/**
 * The item id to what to show, for the items the snapshot holds. An item with no usable name, or one the snapshot does
 * not hold, is null (the guide shows it as unavailable).
 */
export function describerFor(
  snapshot: RuleSnapshot,
  names: ReadonlyMap<string, string>,
): (itemId: string) => ProgramInfo | null {
  const items = new Map<string, RuleItem>();
  for (const row of snapshot.items) items.set(row.item.id, row);
  const series: ReadonlyMap<CanonicalId, RuleSeries> = snapshot.series;
  const cache = new Map<string, ProgramInfo | null>();
  return (itemId) => {
    if (cache.has(itemId)) return cache.get(itemId) ?? null;
    const row = items.get(itemId);
    const raw = names.get(itemId);
    const title = raw === undefined ? null : displayText(raw);
    let info: ProgramInfo | null = null;
    if (row !== undefined && title !== null) {
      const seriesId = row.item.seriesId;
      const seriesRaw =
        row.item.kind === "Episode" && seriesId !== null
          ? series.get(seriesId)?.name
          : null;
      info = {
        title,
        seriesName:
          seriesRaw === null || seriesRaw === undefined
            ? null
            : displayText(seriesRaw),
        kind: row.item.kind,
        seasonNumber: row.item.seasonNumber,
        episodeNumber: row.item.episodeNumber,
        productionYear: row.item.productionYear,
        runtimeMs: Number(row.item.runtimeMs),
      };
    }
    cache.set(itemId, info);
    return info;
  };
}
