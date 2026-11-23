// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

const DEFAULT_PORTS: Readonly<Record<string, string>> = {
  "http:": "80",
  "https:": "443",
};

/**
 * The origin (scheme, host, port) of an absolute `http` or `https` URL, lower-cased, with the scheme's default port made
 * explicit, or null for anything else (a relative URL, another scheme, something that does not parse). A `URL` that is
 * partly unimplemented on a device may throw from a getter: that is null too, never a crash.
 */
export function originOf(url: string): string | null {
  try {
    const parsed = new URL(url);
    const port = DEFAULT_PORTS[parsed.protocol];
    if (port === undefined) return null;
    const host = parsed.hostname.toLowerCase();
    if (host === "") return null;
    return `${parsed.protocol}//${host}:${parsed.port === "" ? port : parsed.port}`;
  } catch {
    return null;
  }
}

/** Whether two absolute URLs are on the same origin. Either one not being a usable URL is false (fail closed). */
export function sameOrigin(a: string, b: string): boolean {
  const left = originOf(a);
  return left !== null && left === originOf(b);
}
