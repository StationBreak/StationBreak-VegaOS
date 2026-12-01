// What the neighbour's byte warm-up reads of the server's own playlists (no React or Vega imports): the first variant of the master
// playlist, then the init segment and the first segment of that variant's media playlist. The text is the server's, so anything odd
// is "none", never a throw. Nothing here is fetched: the caller fetches through the authorised fetch, which checks every URL.

const lines = (text: string): string[] =>
  text.split(/\r?\n/).map((l) => l.trim());

/** The URI of the first variant of a master playlist (the line after its first `#EXT-X-STREAM-INF`), or null. */
export function variantUriOf(master: string): string | null {
  const all = lines(master);
  const at = all.findIndex((l) => l.startsWith("#EXT-X-STREAM-INF"));
  if (at < 0) return null;
  for (const line of all.slice(at + 1)) {
    if (line === "" || line.startsWith("#")) continue;
    return line;
  }
  return null;
}

/** The init segment (the map's quoted URI) and the first segment of a media playlist; each null when it has none. */
export function mediaUrisOf(media: string): {
  readonly init: string | null;
  readonly firstSegment: string | null;
} {
  let init: string | null = null;
  let firstSegment: string | null = null;
  const all = lines(media);
  for (let i = 0; i < all.length; i++) {
    const line = all[i];
    if (init === null && line.startsWith("#EXT-X-MAP")) {
      const uri = /(?:^|[:,])URI="([^"]*)"/.exec(line);
      if (uri !== null && uri[1] !== "") init = uri[1];
    }
    if (firstSegment === null && line.startsWith("#EXTINF")) {
      for (const next of all.slice(i + 1)) {
        if (next === "" || next.startsWith("#")) continue;
        firstSegment = next;
        break;
      }
    }
  }
  return { init, firstSegment };
}

/** `reference` resolved against `base` (a playlist's URL), or null when it cannot be. */
export function resolveUri(reference: string, base: string): string | null {
  try {
    return new URL(reference, base).href;
  } catch {
    return null;
  }
}

/** The key a URL is kept and looked up by: its normal form, so one address written two ways is one key; text that is no URL is its own key. */
export function cacheKeyOf(url: string): string {
  try {
    return new URL(url).href;
  } catch {
    return url;
  }
}
