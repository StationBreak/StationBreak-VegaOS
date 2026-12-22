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
   * A transport that ignores the signal altogether is still bounded: [ApiClient] sends nothing once it has aborted, and the
   * reporter's race against its timeout (`reportCalls`) settles the call; only the fetch transport races the signal itself.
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
      /**
       * Where the answer says it came from, after any redirect the platform followed: the final URL. `undefined` means
       * the transport does not report one (a transport that refuses redirects has nothing to report). `null` means the
       * transport follows redirects and could not say, or could not be believed: the URL was missing, a server-controlled
       * header stood in for it, or the platform said it had redirected yet ended on the very URL asked for (a round trip
       * A to B to A cannot be told from no redirect, so it is not trusted). A caller that sends a credential or a token
       * through a following transport checks this on every answer ([ApiClient]), and treats `null` as a failure. The check
       * compares the ORIGIN only: a same-origin redirect to a different path is accepted by design. The probe instead reads
       * `undefined` as "use the current address" (see [finalUrlReport]).
       */
      readonly finalUrl?: string | null;
    }
  | {
      readonly kind: "tooLarge";
      readonly status: number;
      /** As [RawResponse.finalUrl] on a response: an over-size answer may be a redirect target's or a refusal, and is checked the same. */
      readonly finalUrl?: string | null;
    }
  | { readonly kind: "failure"; readonly why: TransportFailure };

/** [RawResponse.finalUrl] with its three states named: the one place that reads them, for the probe and [ApiClient]. */
export type FinalUrlReport =
  | { readonly kind: "unreported" }
  | { readonly kind: "unbelieved" }
  | { readonly kind: "landed"; readonly url: string };

export function finalUrlReport(
  finalUrl: string | null | undefined,
): FinalUrlReport {
  if (finalUrl === undefined) return { kind: "unreported" };
  return finalUrl === null
    ? { kind: "unbelieved" }
    : { kind: "landed", url: finalUrl };
}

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
   * NOTE: what was measured, on the stick and on the virtual device, is in docs/spikes/vega-device-checks.md, "What the
   * transport contract rests on". The wiring sets the flag in every build on the strength of the stick measurements, with
   * the origin check after every call and the accepted residuals of issue #46. The two query-secret reasons above are
   * assumed, not measured.
   */
  readonly redirectsStripAuthorizationAndAreReported?: boolean;
}
