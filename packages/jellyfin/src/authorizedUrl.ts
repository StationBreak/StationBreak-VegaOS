// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  serverAddressBaseUrl,
  type ItemId,
  type ServerAddress,
} from "@stationbreak/core";

/**
 * Whether `url` may carry the session's token: it is an absolute URL on exactly the session's own origin (scheme, host
 * and port as the session's resolved address spells them) and under the address's own subpath. Strict on purpose: a
 * playlist is the server's text, so every URL in it is untrusted.
 *
 * - The text up to and including the subpath must be the address's base URL, character for character, and the next
 *   character must be `/`. That fixes the scheme (no downgrade or upgrade), the host and the port, and leaves no room
 *   for userinfo (`https://host:443@other`) or a longer host (`host.evil`).
 * - Printable ASCII only, no backslash, no fragment, no empty or dot segment in the path (also percent-encoded), no `;`
 *   (a path parameter some proxies drop), and no encoded slash or backslash: nothing that a server or a platform could read as another path.
 */
export function isUrlOnSessionOrigin(
  address: ServerAddress,
  url: string,
): boolean {
  if (typeof url !== "string" || !/^[\x21-\x7e]+$/.test(url)) return false;
  if (url.includes("\\") || url.includes("#")) return false;
  const base = serverAddressBaseUrl(address);
  if (!url.startsWith(`${base}/`)) return false;
  const rest = url.slice(base.length + 1);
  const path = rest.split("?")[0];
  // `;` starts a path parameter some reverse proxies drop (`..;/`), so a path with one is not the path it looks like.
  if (/%2e|%2f|%5c|;|%3b/i.test(path)) return false;
  return path
    .split("/")
    .every((segment) => segment !== "." && segment !== "..");
}

/**
 * Whether `url` is one a stream request may fetch: on the session's origin ([isUrlOnSessionOrigin]) and under that
 * item's own video path, `{base}/videos/{item}/`, compared without case (the server's routes and ids are
 * case-insensitive). A playlist's relative URI that climbs out of the item's folder (`../../Users/...`) is resolved to
 * a same-origin path by the feeder; this is what stops it from reaching any other endpoint with the token.
 */
export function isUrlUnderItemVideos(
  address: ServerAddress,
  url: string,
  item: ItemId,
): boolean {
  if (!isUrlOnSessionOrigin(address, url)) return false;
  const rest = url.slice(serverAddressBaseUrl(address).length + 1);
  const path = rest.split("?")[0].toLowerCase();
  return path.startsWith(
    `videos/${encodeURIComponent(item.value).toLowerCase()}/`,
  );
}

/** Whether a raw (still percent-encoded) query parameter name is Jellyfin's token-in-a-URL spelling, in any case. */
function isApiKeyName(raw: string): boolean {
  let name: string;
  try {
    name = decodeURIComponent(raw.replace(/\+/g, " "));
  } catch {
    // A name that does not decode is not one worth sending.
    return true;
  }
  const lower = name.toLowerCase();
  return lower === "api_key" || lower === "apikey";
}

/**
 * `url` without any `api_key` / `ApiKey` query parameter (any case, any percent-encoding of the name). Jellyfin can put
 * the token in the URIs of its own playlists; the token travels in the `Authorization` header only, so none is ever
 * sent in a query, whatever the playlist says.
 */
export function withoutApiKey(url: string): string {
  const at = url.indexOf("?");
  if (at < 0) return url;
  const kept = url
    .slice(at + 1)
    .split("&")
    .filter((pair) => pair !== "" && !isApiKeyName(pair.split("=")[0]));
  return kept.length === 0
    ? url.slice(0, at)
    : `${url.slice(0, at)}?${kept.join("&")}`;
}
