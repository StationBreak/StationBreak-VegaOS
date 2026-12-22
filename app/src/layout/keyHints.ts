// What a hint row says, apart from React so it can be tested without a renderer (the drawing is KeyHintRow.tsx). No React or Vega imports.

/** One pair of a hint row: the key as its cap shows it, what it does, the round OK cap, and the key's name in words for a screen reader. */
export interface KeyHintPair {
  readonly key: string;
  readonly action: string;
  readonly round?: boolean;
  readonly spokenKey?: string;
}

/** Fire `HINT_SPACE`: what goes between two pairs when a hint row is read out as one line. */
const HINT_SPACE = "   ";

/** The OK key's pair (Fire `hint_key_ok`): the round cap. */
export const okHint = (action: string): KeyHintPair => ({
  key: "OK",
  action,
  round: true,
});

/** The Back key's pair (Fire `hint_key_back`). */
export const backHint = (action: string): KeyHintPair => ({
  key: "Back",
  action,
});

/** The Left and Right keys' pair (Fire `hint_key_left_right`): arrows on the cap, words for a screen reader. */
export const changeHint = (action: string): KeyHintPair => ({
  key: "◂ ▸",
  action,
  spokenKey: "Left or right",
});

/** How a hint row reads out (Fire `spokenHint`): each pair's spoken key and action, the pairs `HINT_SPACE` apart. */
export function spokenHint(pairs: readonly KeyHintPair[]): string {
  return pairs
    .map((p) => `${p.spokenKey ?? p.key} ${p.action}`)
    .join(HINT_SPACE);
}

/** How long a pair stays when a row is too narrow for all of them (Fire `HINT_RANK_*`): the highest rank goes first. Back, OK, Left and Right, Menu. */
export function hintRank(pair: KeyHintPair, index: number): number {
  switch (pair.key) {
    case "Back":
    case "▸": // The channel column's way out, on its arrow cap.
      return 0;
    case "OK":
      return 1;
    case "◂ ▸":
    case "◂":
      return 2;
    case "Menu":
      return 3;
    default:
      // A pair Fire's guide has no rank for: after those four, in its place in the row.
      return 4 + index;
  }
}

/**
 * Which pairs fit in `available` px (Fire `visibleHints`): `widths` and `ranks` are in display order, `gap` is the space between two shown
 * pairs. Pairs are kept in rank order (lowest first) while they fit, and the first that does not, with every pair after it in rank order, is
 * dropped whole: a half-hint, or a later pair slipping in past a dropped one, would read as a different row. The first-ranked pair is always kept.
 */
export function visibleHints(
  widths: readonly number[],
  ranks: readonly number[],
  gap: number,
  available: number,
): boolean[] {
  const shown = widths.map(() => false);
  const order = widths.map((_, i) => i).sort((a, b) => ranks[a] - ranks[b]);
  let used = 0;
  let count = 0;
  for (const i of order) {
    const next = used + widths[i] + (count > 0 ? gap : 0);
    if (count > 0 && next > available) break;
    shown[i] = true;
    used = next;
    count++;
  }
  return shown;
}
