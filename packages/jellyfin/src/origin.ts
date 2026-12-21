// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

/** An absolute `http` or `https` URL taken apart by [parseHttpUrl]. */
export interface HttpUrl {
  readonly scheme: "http" | "https";
  /** Lower-cased; an IPv6 literal keeps its brackets. */
  readonly host: string;
  /** Explicit, the scheme's default when the URL leaves it out. */
  readonly port: number;
  /** From the first `/` after the authority up to any `?` or `#`; `/` when there is none. */
  readonly path: string;
  /** From the first `?` or `#` to the end, exactly as written; empty when the URL has neither (a bare `?` is not empty). */
  readonly suffix: string;
}

// The authority runs to the first `/`, `?` or `#` and may hold no `@` (userinfo) and no backslash: nothing in it can then
// make a browser-style parser read another host than the one this reads.
const URL_SHAPE = /^(https?):\/\/([^/?#\\@\s]+)([/?#][^\s]*)?$/i;
const HOST_PORT =
  /^(\[[0-9a-f:.]+\]|[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?)(?::(\d{1,5}))?$/i;
const DEFAULT_PORT = { http: 80, https: 443 } as const;

/**
 * Takes an absolute `http` or `https` URL apart, or null (fail closed) for anything else: a relative URL, another scheme,
 * userinfo, a backslash, whitespace, a non-ASCII or percent-encoded host, a port over 65535.
 *
 * Deliberately NOT built on `URL`: on React Native (Vega, Hermes) the global `URL` is React Native's own small
 * regex-based polyfill (`Libraries/Blob/URL.js`, installed by `setUpXHR`), not a WHATWG parser. Its `hostname` skips
 * everything up to the last `@` in the whole string, so `https://attacker.example/x@media.example/` reads as host
 * `media.example`, and its `port` matches `:123` anywhere, in the path too. The reported final URL is the server's to
 * shape, so an origin check built on that polyfill could be fooled. This parser is the same everywhere.
 */
export function parseHttpUrl(url: string): HttpUrl | null {
  const m = URL_SHAPE.exec(url);
  if (m === null) return null;
  const hostPort = HOST_PORT.exec(m[2]);
  if (hostPort === null) return null;
  const scheme = m[1].toLowerCase() as "http" | "https";
  const port =
    hostPort[2] === undefined
      ? DEFAULT_PORT[scheme]
      : Number.parseInt(hostPort[2], 10);
  if (port < 1 || port > 65535) return null;
  const rest = m[3] ?? "";
  const cut = rest.search(/[?#]/);
  const path = cut < 0 ? rest : rest.slice(0, cut);
  return {
    scheme,
    host: hostPort[1].toLowerCase(),
    port,
    path: path === "" ? "/" : path,
    suffix: cut < 0 ? "" : rest.slice(cut),
  };
}

/** The origin (scheme, host, port) of an absolute `http` or `https` URL, or null when it cannot be read. */
export function originOf(url: string): string | null {
  const parsed = parseHttpUrl(url);
  return parsed === null
    ? null
    : `${parsed.scheme}://${parsed.host}:${parsed.port}`;
}

/** Whether two absolute URLs are on the same origin. Either one not being a usable URL is false (fail closed). */
export function sameOrigin(a: string, b: string): boolean {
  const left = originOf(a);
  return left !== null && left === originOf(b);
}
