// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { TransportFailure } from "./errorMapper";

/**
 * One request as the transport sees it. `timeoutMs` bounds the whole call, `maxBodyBytes` bounds how much of the body
 * is ever read. No URL, header value or body from here reaches an error or a log line (Angua (Security) R11).
 */
export interface RawRequest {
  readonly method: "GET" | "POST";
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string | null;
  readonly timeoutMs: number;
  readonly maxBodyBytes: number;
}

/**
 * What came back: a response (a redirect included, as its status and `Location` with no body at all), a body past its
 * cap, or a transport failure named by its kind alone.
 */
export type RawResponse =
  | {
      readonly kind: "response";
      readonly status: number;
      readonly location: string | null;
      readonly body: string;
    }
  | { readonly kind: "tooLarge"; readonly status: number }
  | { readonly kind: "failure"; readonly why: TransportFailure };

/** The seam all HTTP goes through: nothing above it knows about `fetch`, or may follow a redirect itself. */
export interface RawTransport {
  send(request: RawRequest): Promise<RawResponse>;
}
