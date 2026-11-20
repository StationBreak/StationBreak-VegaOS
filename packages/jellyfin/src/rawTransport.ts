// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { TransportFailure } from "./errorMapper";

/**
 * One request as the transport sees it. `timeoutMs` bounds the whole call, `maxBodyBytes` bounds how much of the body
 * is ever read. No URL, header value or body from here reaches an error or a log line (Angua (Security) R11).
 */
export interface RawRequest {
  readonly method: "GET" | "POST" | "DELETE";
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string | null;
  readonly timeoutMs: number;
  readonly maxBodyBytes: number;
  /**
   * How the body is read: `text` (the default) or `bytes`, which are handed back untouched in [RawResponse]'s `bytes`
   * and never decoded as text. The cap applies to bytes either way.
   */
  readonly as?: "text" | "bytes";
  /**
   * The caller's way to give up on the call: when it aborts, the request is cut and the call ends as a `timeout`
   * failure; one already aborted sends nothing. Only the fact that it aborted is used, never its `reason`, which can
   * carry text. Best effort: it relies on the platform's `fetch` honouring the signal it is given, which is unmeasured on
   * Vega (docs/spikes/vega-device-checks.md); the reporter's own timeout still ends the wait either way.
   */
  readonly signal?: AbortSignal;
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
      /** Set only for a request made `as: "bytes"` (and then `body` is empty). */
      readonly bytes?: Uint8Array;
    }
  | { readonly kind: "tooLarge"; readonly status: number }
  | { readonly kind: "failure"; readonly why: TransportFailure };

/** The seam all HTTP goes through: nothing above it knows about `fetch`, or may follow a redirect itself. */
export interface RawTransport {
  send(request: RawRequest): Promise<RawResponse>;

  /**
   * True only for a transport that has been shown, on the device it runs on, to refuse a redirect before the redirected
   * request goes out. A credential or a token is sent through a transport that says so and through no other: on a
   * platform that follows redirects natively the second request has already left, with the headers, by the time a
   * redirect is noticed. Absent means not shown, which means not safe.
   */
  readonly refusesRedirects?: boolean;

  /**
   * True only for a transport that has been shown, on the device it runs on (name the device class and OS build in the
   * wiring that sets it), to drop the standard `Authorization` header on every cross-origin hop of every redirect it
   * follows and never restore it, and to report the final URL truthfully, so that a followed redirect always reaches
   * the caller as a redirect (this is the bar, not what is measured). It says nothing about request bodies: a following transport may forward a POST body
   * (307/308) to the redirect target, so a secret in a body is not covered by this flag.
   *
   * A chain that ends back at the original URL (A to B to A) looks like no redirect at all unless the platform sets
   * `response.redirected`; the on-device test that sets this flag must include that round trip.
   *
   * A secret in a query (the Quick Connect poll) is allowed through such a transport as an ACCEPTED RESIDUAL under issue
   * #46, relying on exactly this: a redirect target receives only the URL the redirecting server chose; the poll's secret
   * was already sent to the first server; and the platform does not copy the query onto a new target by itself.
   * Absent means not shown.
   *
   * NOTE: the virtual-device data does not meet this bar ("never restore"); what was measured is in
   * docs/spikes/vega-device-checks.md, "What the transport contract rests on". The debug wiring sets the flag anyway, as
   * an accepted residual for debug builds only. The two query-secret reasons above are assumed, not measured.
   */
  readonly redirectsStripAuthorizationAndAreReported?: boolean;
}
