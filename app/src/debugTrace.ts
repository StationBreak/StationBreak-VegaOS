// Debug builds only: one console line per app step, for device tests read through `vega device start-log-stream`
// (docs/debug-signin.md). Fixed words and whole numbers only: `stage` and `kind` must be short lower-case words, so no
// address, name, title, id, token or URL can pass, and anything else is dropped, not printed. A release build prints nothing.

const WORD = /^[a-z][a-z0-9:_-]{0,39}$/;

/** The line `trace` prints, or null when it prints nothing (also exported for the tests). */
export function traceLine(
  debugBuild: boolean,
  stage: string,
  kind?: string,
  n?: number,
): string | null {
  if (!debugBuild || !WORD.test(stage)) return null;
  let line = `[sb-debug] ${stage}`;
  // A field that is not a word or a whole number is printed as "invalid", not dropped with its line: a lost line hid a
  // player error on the stick.
  if (kind !== undefined) line += ` kind=${WORD.test(kind) ? kind : "invalid"}`;
  if (n !== undefined) line += ` n=${Number.isSafeInteger(n) ? n : "invalid"}`;
  return line;
}

/** An error's class as a trace word ("typeerror"), never its message. */
export const errorClass = (e: unknown): string =>
  e instanceof Error ? e.name.toLowerCase() : typeof e;

export function trace(stage: string, kind?: string, n?: number): void {
  const line = traceLine(__DEV__, stage, kind, n);
  if (line !== null) console.log(line);
}
