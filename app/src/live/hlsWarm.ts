// What the neighbour's byte warm-up reads of the server's own playlists (no React or Vega imports): the first variant of the master
// playlist, then the init segment and the first segment of that variant's media playlist. The text is the server's, so anything odd
// is "none", never a throw, and every read is ONE linear pass that stops at what it wants. Nothing here is fetched: the caller fetches
// through the authorised fetch, which checks every URL.

/** The longest line read: a longer one is skipped before any pattern is run on it (a hostile server's text must not cost time). */
export const MAX_LINE_CHARS = 4096;
/** The most of a master playlist the warm-up reads: it lists a handful of variants. */
export const MAX_MASTER_BYTES = 64 * 1024;
/** The most of a media playlist the warm-up reads: Jellyfin lists every segment of the item, so a long film is some hundreds of KiB. */
export const MAX_MEDIA_BYTES = 1024 * 1024;

/**
 * Calls `visit` with each trimmed line of `text` in order until it returns true. A line over `MAX_LINE_CHARS` is passed as `null`
 * (its text is never copied or trimmed). One pass, no array of lines.
 */
function eachLine(
  text: string,
  visit: (line: string | null) => boolean | void,
): void {
  let at = 0;
  while (at <= text.length) {
    let end = text.indexOf("\n", at);
    if (end < 0) end = text.length;
    const line = end - at > MAX_LINE_CHARS ? null : text.slice(at, end).trim();
    if (visit(line) === true) return;
    at = end + 1;
  }
}

/**
 * The first variant of a master playlist: the URI on the line after its first `#EXT-X-STREAM-INF` and that tag's `BANDWIDTH` (bits
 * per second, null when it has none), or null.
 */
export function variantOf(
  master: string,
): { readonly uri: string; readonly bandwidth: number | null } | null {
  let found: { uri: string; bandwidth: number | null } | null = null;
  let bandwidth: number | null = null;
  let waiting = false;
  eachLine(master, (line) => {
    if (!waiting) {
      if (line !== null && line.startsWith("#EXT-X-STREAM-INF")) {
        waiting = true;
        const b = /[:,]BANDWIDTH=(\d{1,12})(?![\d])/.exec(line);
        bandwidth = b === null ? null : Number(b[1]);
      }
      return;
    }
    if (line === "" || (line !== null && line.startsWith("#"))) return;
    // The first line that is a URI: too long to be one is none.
    if (line !== null) found = { uri: line, bandwidth };
    return true;
  });
  return found;
}

/**
 * The init segment (the map's quoted URI) and the first segment of a media playlist; each null when it has none. The map comes before
 * the first segment, so the read stops there.
 */
export function mediaUrisOf(media: string): {
  readonly init: string | null;
  readonly firstSegment: string | null;
  /** `#EXT-X-TARGETDURATION` in seconds, or null. */
  readonly targetSeconds: number | null;
} {
  let init: string | null = null;
  let firstSegment: string | null = null;
  let targetSeconds: number | null = null;
  let waiting = false;
  eachLine(media, (line) => {
    if (waiting) {
      if (line === "" || (line !== null && line.startsWith("#"))) return;
      firstSegment = line;
      return true;
    }
    if (line === null) return;
    if (init === null && line.startsWith("#EXT-X-MAP")) {
      const uri = /(?:^|[:,])URI="([^"]*)"/.exec(line);
      if (uri !== null && uri[1] !== "") init = uri[1];
    } else if (line.startsWith("#EXT-X-TARGETDURATION:")) {
      const t = /^#EXT-X-TARGETDURATION:(\d{1,6})$/.exec(line);
      if (t !== null) targetSeconds = Number(t[1]);
    } else if (line.startsWith("#EXTINF")) {
      waiting = true;
    }
  });
  return { init, firstSegment, targetSeconds };
}

// RFC 3986, Appendix B: the five parts of a reference. It has no nested or ambiguous repeats, so it cannot backtrack badly.
const PARTS =
  /^(?:([^:/?#]+):)?(?:\/\/([^/?#]*))?([^?#]*)(?:\?([^#]*))?(?:#(.*))?$/;
const SCHEME = /^[A-Za-z][A-Za-z0-9+.-]*$/;

interface Parts {
  readonly scheme: string | null;
  readonly authority: string | null;
  readonly path: string;
  readonly query: string | null;
}

function partsOf(text: string): Parts | null {
  if (text.length > MAX_LINE_CHARS) return null;
  const m = PARTS.exec(text);
  if (m === null) return null;
  if (m[1] !== undefined && !SCHEME.test(m[1])) return null;
  return {
    scheme: m[1] ?? null,
    authority: m[2] ?? null,
    path: m[3],
    query: m[4] ?? null,
  };
}

/** RFC 3986 section 5.2.4: `.` and `..` segments removed from a path. */
function withoutDotSegments(path: string): string {
  const out: string[] = [];
  const segments = path.split("/");
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i];
    const last = i === segments.length - 1;
    if (s === ".") {
      if (last) out.push("");
    } else if (s === "..") {
      if (out.length > 1) out.pop();
      if (last) out.push("");
    } else {
      out.push(s);
    }
  }
  return out.join("/");
}

function joined(
  scheme: string,
  authority: string,
  path: string,
  query: string | null,
): string {
  return (
    `${scheme}:` + `//${authority}${path}` + (query === null ? "" : `?${query}`)
  );
}

/**
 * `reference` resolved against `base` (a playlist's URL) by RFC 3986 section 5.2, or null when it cannot be (a base with no scheme
 * and host, a bad scheme, a reference over `MAX_LINE_CHARS`). The project's own: the global `URL` is never consulted (React
 * Native's polyfill is pattern-based, as the transport's tests say). The fragment is dropped.
 */
export function resolveUri(reference: string, base: string): string | null {
  const b = partsOf(base);
  const r = partsOf(reference);
  if (b === null || r === null) return null;
  if (b.scheme === null || b.authority === null) return null;
  if (r.scheme !== null) {
    // An absolute reference needs a host: `mailto:x` is no media URL.
    if (r.authority === null) return null;
    return joined(r.scheme, r.authority, withoutDotSegments(r.path), r.query);
  }
  if (r.authority !== null) {
    return joined(b.scheme, r.authority, withoutDotSegments(r.path), r.query);
  }
  if (r.path === "") {
    return joined(b.scheme, b.authority, b.path, r.query ?? b.query);
  }
  if (r.path.startsWith("/")) {
    return joined(b.scheme, b.authority, withoutDotSegments(r.path), r.query);
  }
  // Merge: the base's path up to its last slash, then the reference's.
  const merged =
    b.path === ""
      ? `/${r.path}`
      : b.path.slice(0, b.path.lastIndexOf("/") + 1) + r.path;
  return joined(b.scheme, b.authority, withoutDotSegments(merged), r.query);
}

/**
 * The key a URL is kept and looked up by: scheme and host in lower case, the scheme's default port dropped, dot segments removed, an
 * empty path as `/`, no fragment; so one address written two ways is one key. Text that is no URL is its own key.
 */
export function cacheKeyOf(url: string): string {
  const p = partsOf(url);
  if (p === null || p.scheme === null || p.authority === null) return url;
  const scheme = p.scheme.toLowerCase();
  const at = p.authority.lastIndexOf("@");
  const host = p.authority.slice(at + 1).toLowerCase();
  const defaultPort =
    scheme === "https" ? ":443" : scheme === "http" ? ":80" : "";
  const authority =
    p.authority.slice(0, at + 1) +
    (defaultPort !== "" && host.endsWith(defaultPort)
      ? host.slice(0, -defaultPort.length)
      : host);
  const path = withoutDotSegments(p.path);
  return joined(scheme, authority, path === "" ? "/" : path, p.query);
}
