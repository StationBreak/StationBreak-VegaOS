// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  defaultPort,
  serverAddress,
  type Scheme,
  type ServerAddress,
} from "@stationbreak/core";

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

function schemeOf(protocol: string): Scheme | null {
  switch (protocol) {
    case "http:":
      return "Http";
    case "https:":
      return "Https";
    default:
      return null;
  }
}

/** The URL's host without the brackets an IPv6 literal carries in a URL. */
function hostOf(url: URL): string {
  const host = url.hostname;
  return host.startsWith("[") && host.endsWith("]")
    ? host.slice(1, host.length - 1)
    : host;
}

/** The URL's explicit port, or the scheme's default when it leaves the port out. */
function portOf(url: URL, scheme: Scheme): number {
  return url.port === "" ? defaultPort(scheme) : Number.parseInt(url.port, 10);
}

/** No query, no fragment, and no credentials smuggled into the URL. */
function isPlain(url: URL): boolean {
  return (
    url.username === "" &&
    url.password === "" &&
    url.search === "" &&
    url.hash === ""
  );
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
  // A raw '?' or '#' means a query or a fragment, even an empty one the URL parser would drop.
  if (target.includes("?") || target.includes("#")) return { kind: "reject" };
  let url: URL;
  try {
    url = new URL(target);
  } catch {
    return { kind: "reject" };
  }
  const scheme = schemeOf(url.protocol);
  if (scheme === null) return { kind: "reject" };
  if (!isPlain(url)) return { kind: "reject" };

  const suffix = `/${endpoint}`;
  const path = url.pathname;
  const sameServer =
    hostOf(url) === original.host &&
    path.endsWith(suffix) &&
    path.slice(0, path.length - suffix.length) === original.subpath;
  if (!sameServer) return { kind: "reject" };

  const port = portOf(url, scheme);
  if (!schemeAndPortMatch(original, current, scheme, port)) {
    return { kind: "reject" };
  }

  const viaFallback = original.viaFallback && scheme === "Http";
  return {
    kind: "adopt",
    address: serverAddress(
      scheme,
      original.host,
      port,
      original.subpath,
      viaFallback,
    ),
  };
}

/**
 * The address a probe of [endpoint] landed on, from the final URL a following transport reported, or null when it is not
 * acceptable (the caller then answers `Redirected`). The origin may differ from [current]'s: this only resolves where the
 * server is, with no credential in the request. Refused: not the probed endpoint, a query, a fragment, userinfo, a
 * scheme other than `http` and `https`, and `https` to `http` (never a downgrade; the way back is a typed address).
 */
export function addressOfFinalUrl(
  original: ServerAddress,
  current: ServerAddress,
  finalUrl: string,
  endpoint: string,
): ServerAddress | null {
  try {
    if (finalUrl.includes("?") || finalUrl.includes("#")) return null;
    const url = new URL(finalUrl);
    const scheme = schemeOf(url.protocol);
    if (scheme === null || !isPlain(url)) return null;
    if (current.scheme === "Https" && scheme === "Http") return null;
    const suffix = `/${endpoint}`;
    const path = url.pathname;
    if (!path.endsWith(suffix)) return null;
    return serverAddress(
      scheme,
      hostOf(url),
      portOf(url, scheme),
      path.slice(0, path.length - suffix.length),
      original.viaFallback && scheme === "Http",
    );
  } catch {
    return null;
  }
}
