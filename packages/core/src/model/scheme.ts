// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

/** The transport a server address uses. Only these two exist: anything else is an invalid address. */
export const SCHEMES = ["Http", "Https"] as const;

export type Scheme = (typeof SCHEMES)[number];

const HTTP_PORT = 80;
const HTTPS_PORT = 443;

/** The port a URL leaves out for this scheme: 80 for `Http`, 443 for `Https`. */
export function defaultPort(scheme: Scheme): number {
  return scheme === "Http" ? HTTP_PORT : HTTPS_PORT;
}

/** The scheme's text in a URL. */
export function schemeText(scheme: Scheme): string {
  return scheme === "Http" ? "http" : "https";
}
