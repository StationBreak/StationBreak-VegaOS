// The limits a stream URL asks the server's transcode to stay within, read back from the URL the app built, for the debug
// trace `play:limits` (#127: what was the picture asked to be?). Only whole numbers of six named query parameters come out;
// no other text of the URL (host, ids, play session, any key) is ever returned. No React or Vega imports.

const LIMITS: ReadonlyArray<readonly [param: string, word: string]> = [
  ["MaxStreamingBitrate", "maxbitrate"],
  ["VideoBitrate", "videobitrate"],
  ["MaxWidth", "width"],
  ["MaxHeight", "height"],
  ["h264-level", "level"],
  ["h264-videobitdepth", "bitdepth"],
];

const WHOLE = /^\d{1,10}$/;

/** `[word, number]` for each of the six limits the URL carries as a whole non-negative number, in a fixed order. */
export function limitsOf(url: string): [string, number][] {
  const start = url.indexOf("?");
  if (start < 0) return [];
  const query = url.slice(start + 1).split("#")[0];
  const values = new Map<string, string>();
  for (const pair of query.split("&")) {
    const eq = pair.indexOf("=");
    if (eq > 0) values.set(pair.slice(0, eq), pair.slice(eq + 1));
  }
  const out: [string, number][] = [];
  for (const [param, word] of LIMITS) {
    const value = values.get(param);
    if (value !== undefined && WHOLE.test(value))
      out.push([word, Number(value)]);
  }
  return out;
}
