// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { serverAddressBaseUrl, type ServerAddress } from "@stationbreak/core";

/**
 * Whether `url` may carry the session's token: it is an absolute URL on exactly the session's own origin (scheme, host
 * and port as the session's resolved address spells them) and under the address's own subpath. Strict on purpose: a
 * playlist is the server's text, so every URL in it is untrusted.
 *
 * - The text up to and including the subpath must be the address's base URL, character for character, and the next
 *   character must be `/`. That fixes the scheme (no downgrade or upgrade), the host and the port, and leaves no room
 *   for userinfo (`https://host:443@other`) or a longer host (`host.evil`).
 * - Printable ASCII only, no backslash, no fragment, no empty or dot segment in the path (also percent-encoded), and no
 *   encoded slash or backslash: nothing that a server or a platform could read as another path.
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
  if (/%2e|%2f|%5c/i.test(path)) return false;
  return path
    .split("/")
    .every((segment) => segment !== "." && segment !== "..");
}
