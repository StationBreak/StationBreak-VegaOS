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

/**
 * One compact line of `name=whole number` fields (in the order given), for a periodic status that must fit one line of a lossy log:
 * `[sb-debug] live:tick rs=4 pa=0 tn=7`. Same rules as `trace`: the stage and each name a short lower-case word, each value a whole
 * number, anything else printed as "invalid"; null (nothing printed) in a release build or for a stage that is not a word.
 */
export function traceFieldsLine(
  debugBuild: boolean,
  stage: string,
  fields: Readonly<Record<string, number>>,
): string | null {
  if (!debugBuild || !WORD.test(stage)) return null;
  let line = `[sb-debug] ${stage}`;
  for (const [name, value] of Object.entries(fields)) {
    line += ` ${WORD.test(name) ? name : "invalid"}=${
      Number.isSafeInteger(value) ? value : "invalid"
    }`;
  }
  return line;
}

/** `traceFieldsLine` through the console, debug builds only; a console that throws never changes what the app does next. */
export function traceFields(
  stage: string,
  fields: Readonly<Record<string, number>>,
): void {
  const line = traceFieldsLine(__DEV__, stage, fields);
  try {
    if (line !== null) console.log(line);
  } catch {
    // Nothing to do.
  }
}

/** An error's class as a trace word ("typeerror"), never its message. */
export const errorClass = (e: unknown): string =>
  e instanceof Error ? e.name.toLowerCase() : typeof e;

export function trace(stage: string, kind?: string, n?: number): void {
  const line = traceLine(__DEV__, stage, kind, n);
  // A trace is only evidence: a console that throws must never change what the app does next.
  try {
    if (line !== null) console.log(line);
  } catch {
    // Nothing to do.
  }
}

/**
 * The same line as `trace`, through `console.error`: for a packaging defect a debug build must not hide (the keystore
 * module missing from the build, docs/design/secret-store.md §4). A release build prints nothing.
 */
export function traceError(stage: string, kind?: string): void {
  const line = traceLine(__DEV__, stage, kind);
  try {
    if (line !== null) console.error(line);
  } catch {
    // Same: a trace never changes control flow.
  }
}
