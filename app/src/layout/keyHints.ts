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
