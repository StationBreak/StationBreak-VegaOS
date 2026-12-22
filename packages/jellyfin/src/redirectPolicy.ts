// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  defaultPort,
  serverAddress,
  type Scheme,
  type ServerAddress,
} from "@stationbreak/core";

import { parseHttpUrl, type HttpUrl } from "./origin";

/**
 * When a request may follow a redirect (Angua (Security) R9), ported from the reference's `RedirectPolicy.kt`. A
 * redirect is adopted only if the target is the same endpoint of the same server: the same host and subpath, on
 * `http` or on `https`, with `http` to `https` the only change of scheme allowed, and a matching port (the target
 * scheme's default, or the port the original used). Never `https` to `http`.
 */
export type RedirectDecision =
  | { readonly kind: "adopt"; readonly address: ServerAddress }
  | { readonly kind: "reject" };

/** At most this many redirected hops are followed. */
export const MAX_REDIRECTS = 5;

/** The host without the brackets an IPv6 literal carries in a URL. */
function bareHost(host: string): string {
  return host.startsWith("[") && host.endsWith("]")
    ? host.slice(1, host.length - 1)
    : host;
}

/** Whether [url] is on [server]'s host. The one host comparison: `ServerAddress.host` is already lower-case, `parseHttpUrl`'s is too. */
function onHostOf(url: HttpUrl, server: ServerAddress): boolean {
  return bareHost(url.host) === server.host;
}

/** The same scheme and port as where the request is now, or `http` upgraded to `https`. Never back to `http`. */
function schemeAndPortMatch(
  original: ServerAddress,
  current: ServerAddress,
  scheme: Scheme,
  port: number,
): boolean {
  if (scheme === current.scheme) return port === current.port;
  if (current.scheme === "Http" && scheme === "Https") {
    return port === defaultPort("Https") || port === original.port;
  }
  return false;
}

/**
 * Decides on [target], the absolute URL a probe of [original]'s [endpoint] was redirected to. [current] is where the
 * probe is now after earlier adopted hops: host and subpath are judged against [original], the scheme against
 * [current], so `http` to `https` to `http` is refused at the last step.
 */
export function decideRedirect(
  original: ServerAddress,
  target: string,
  endpoint: string,
  current: ServerAddress = original,
): RedirectDecision {
  // A `URL` that is partly unimplemented on a device may throw from a getter: that is a reject, never a crash.
  try {
    return decide(original, target, endpoint, current);
  } catch {
    return { kind: "reject" };
  }
}

/** `target` must be absolute: a caller resolves a relative `Location` against the request URL first. */
function decide(
  original: ServerAddress,
  target: string,
  endpoint: string,
  current: ServerAddress,
): RedirectDecision {
  // Read by `parseHttpUrl`, not `URL`: React Native's global `URL` is a regex polyfill that can be fooled (see origin.ts).
  // It also refuses userinfo, another scheme and a malformed host. A raw '?' or '#' means a query or a fragment, even an
  // empty one.
  const url = parseHttpUrl(target);
  if (url === null || url.suffix !== "") return { kind: "reject" };
  const scheme: Scheme = url.scheme === "https" ? "Https" : "Http";

  const suffix = `/${endpoint}`;
  const sameServer =
    onHostOf(url, original) &&
    url.path.endsWith(suffix) &&
    url.path.slice(0, url.path.length - suffix.length) === original.subpath;
  if (!sameServer) return { kind: "reject" };

  if (!schemeAndPortMatch(original, current, scheme, url.port)) {
    return { kind: "reject" };
  }

  const viaFallback = original.viaFallback && scheme === "Http";
  return {
    kind: "adopt",
    address: serverAddress(
      scheme,
      original.host,
      url.port,
      original.subpath,
      viaFallback,
    ),
  };
}

/**
 * The address a probe of [endpoint] landed on, from the final URL a following transport reported, or null when it is not
 * acceptable (the caller then answers `Redirected`). The request carried no credential, but the address saved is where
 * every later credential goes, so the landing may change the scheme and the port but NEVER the host:
 * - `http` to `https` on the same host, any port (the upgrade), and the same scheme on the same port.
 * - A different host is refused whatever the start scheme. A legitimate https server can be sent through a cleartext hop
 *   by a network attacker, who can then send the probe on to a host of their own with a valid certificate: nothing
 *   authenticates the hops in between, and the user would never see the new host. (This narrows "keep the origin it
 *   lands on" to same-host landings; the way to another host is to type it.)
 * Residuals, accepted: an https same-host landing may use ANY port (it needs a valid certificate for the host); a single-label
 * host with a trailing dot can never be confirmed on a following transport (and `parseHttpUrl` refuses a trailing-dot host
 * anyway); a landed subpath may contain `@` (it is path, not userinfo).
 * Always refused: not the probed endpoint, a query, a fragment, userinfo, another scheme, `https` to `http`.
 * The URL is read by [parseHttpUrl], not by `URL` (React Native's polyfill is not a parser to trust).
 */
export function addressOfFinalUrl(
  original: ServerAddress,
  current: ServerAddress,
  finalUrl: string,
  endpoint: string,
): ServerAddress | null {
  // `serverAddress` throws on a value it refuses (a host or subpath it cannot hold): that is a refusal, never a crash.
  try {
    const url = parseHttpUrl(finalUrl);
    if (url === null || url.suffix !== "") return null;
    const scheme: Scheme = url.scheme === "https" ? "Https" : "Http";
    if (current.scheme === "Https" && scheme === "Http") return null;
    if (!onHostOf(url, original)) return null;
    if (scheme === "Http" && url.port !== current.port) return null;
    const suffix = `/${endpoint}`;
    if (!url.path.endsWith(suffix)) return null;
    return serverAddress(
      scheme,
      original.host,
      url.port,
      url.path.slice(0, url.path.length - suffix.length),
      original.viaFallback && scheme === "Http",
    );
  } catch {
    return null;
  }
}
