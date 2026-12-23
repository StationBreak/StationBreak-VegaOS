// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// What the details panel keeps when it is short (Fire `DropOrder`, GuidePanel.kt): each line is kept whole or left out whole, never clipped through
// its glyphs. In this order they are kept while they fit, so the last of them goes first: the overview gives way before any (it takes only what is
// left), then the tags, the meta line, the episode line, the progress line, the time, the title and the channel.

export type PanelSlotKey =
  "channel" | "title" | "time" | "progress" | "episode" | "meta" | "tags";

/** The slots from the one kept longest to the one dropped first (Fire's `DropOrder`). */
export const KEEP_ORDER: readonly PanelSlotKey[] = [
  "channel",
  "title",
  "time",
  "progress",
  "episode",
  "meta",
  "tags",
];

export interface PanelFit<K extends string = PanelSlotKey> {
  /** The slots that are drawn. */
  readonly kept: ReadonlySet<K>;
  /** The height they take, which the overview leaves out of `room`. */
  readonly used: number;
  /** Whether the room and every size were known, so that the choice was made; false means everything is kept. */
  readonly measured: boolean;
}

/**
 * Which of the `present` slots fit in `room` (the panel body's height), given each one's natural height. A slot is kept when it fits under those
 * already kept, taken in `KEEP_ORDER`, and one that does not is left out whole while a later, shorter one may still be kept (Fire's loop). With
 * `room` null, or a slot whose height is not known yet, everything present is kept: the panel clips, as it did before the sizes came.
 */
export function fitSlots<K extends string = PanelSlotKey>(
  present: ReadonlySet<K>,
  heights: Readonly<Partial<Record<K, number>>>,
  room: number | null,
  /** From the one kept longest to the one dropped first. */
  order: readonly K[] = KEEP_ORDER as readonly string[] as readonly K[],
): PanelFit<K> {
  const wanted = order.filter((slot) => present.has(slot));
  const known = wanted.every((slot) => heights[slot] !== undefined);
  if (room === null || !known) {
    return { kept: new Set(wanted), used: 0, measured: false };
  }
  const kept = new Set<K>();
  let used = 0;
  for (const slot of wanted) {
    const next = used + (heights[slot] ?? 0);
    if (next <= room) {
      used = next;
      kept.add(slot);
    }
  }
  return { kept, used, measured: true };
}

/** The room the overview has: what the kept lines leave of `room`, or null while the room or the sizes are not known (it then draws at its natural height). */
export function overviewRoom<K extends string>(
  room: number | null,
  fit: PanelFit<K>,
): number | null {
  return room === null || !fit.measured ? null : Math.max(0, room - fit.used);
}
