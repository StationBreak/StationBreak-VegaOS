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
  if (kind !== undefined) {
    if (!WORD.test(kind)) return null;
    line += ` kind=${kind}`;
  }
  if (n !== undefined) {
    if (!Number.isSafeInteger(n)) return null;
    line += ` n=${n}`;
  }
  return line;
}

export function trace(stage: string, kind?: string, n?: number): void {
  const line = traceLine(__DEV__, stage, kind, n);
  if (line !== null) console.log(line);
}
