// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { TransportFailure } from "./errorMapper";
import type { RawRequest, RawResponse, RawTransport } from "./rawTransport";

/** A redirect status is reported with its `Location` and no body: a redirect's body is never read. */
const REDIRECT_MIN = 300;
const REDIRECT_MAX = 399;
/** What a response with no status at all (an opaque redirect) is reported as. */
const OPAQUE_REDIRECT_STATUS = 302;

/**
 * The platform error code and the failure kind it names. Only a code from this table ever leaves the transport: a code
 * is a fixed name, while a message can hold a URL or a host.
 */
const CODE_FAILURES: ReadonlyMap<string, TransportFailure> = new Map<
  string,
  TransportFailure
>([
  ["ECONNREFUSED", "refused"],
  ["ENOTFOUND", "dns"],
  ["EAI_AGAIN", "dns"],
  ["ETIMEDOUT", "timeout"],
  ["UND_ERR_CONNECT_TIMEOUT", "timeout"],
  ["EHOSTUNREACH", "unreachable"],
  ["ENETUNREACH", "unreachable"],
  ["DEPTH_ZERO_SELF_SIGNED_CERT", "tls-untrusted"],
  ["SELF_SIGNED_CERT_IN_CHAIN", "tls-untrusted"],
  ["UNABLE_TO_VERIFY_LEAF_SIGNATURE", "tls-untrusted"],
  ["UNABLE_TO_GET_ISSUER_CERT_LOCALLY", "tls-untrusted"],
  ["ERR_TLS_CERT_ALTNAME_INVALID", "tls-hostname"],
  ["CERT_HAS_EXPIRED", "tls-expired"],
  ["CERT_NOT_YET_VALID", "tls-not-yet-valid"],
  // Only a wrong-version alert is read as "this port speaks http". `EPROTO` and the other TLS alerts are a failed
  // handshake, which is final: the reference only falls back when a plaintext marker is present.
  ["ERR_SSL_WRONG_VERSION_NUMBER", "not-tls"],
  ["EPROTO", "tls-handshake"],
]);

/** A string property of a thrown value, or null. Only ever called for `code` and `name`, never for a message. */
function stringProperty(value: unknown, key: string): string | null {
  if (typeof value !== "object" || value === null) return null;
  const held: unknown = (value as Readonly<Record<string, unknown>>)[key];
  return typeof held === "string" ? held : null;
}

function propertyOf(value: unknown, key: string): unknown {
  if (typeof value !== "object" || value === null) return undefined;
  return (value as Readonly<Record<string, unknown>>)[key];
}

/**
 * The code a thrown value carries: on itself, on its `cause`, or on an error nested in that cause's `errors` list (a
 * connection refused for several addresses arrives as an `AggregateError`). Nothing but a string `code` is read.
 */
function codeOf(error: unknown): string | null {
  const direct = stringProperty(error, "code");
  if (direct !== null) return direct;
  const cause = propertyOf(error, "cause");
  const ofCause = stringProperty(cause, "code");
  if (ofCause !== null) return ofCause;
  const nested = propertyOf(cause, "errors");
  if (!Array.isArray(nested)) return null;
  // Several addresses failed: the code stands only if every one of them failed the same way, so that a mix of
  // "refused" and "timed out" can't read as a plain refusal and allow the http fallback.
  const list: readonly unknown[] = nested;
  let common: string | null = null;
  for (const item of list) {
    const ofItem = stringProperty(item, "code");
    if (ofItem === null || (common !== null && ofItem !== common)) return null;
    common = ofItem;
  }
  return common;
}

/**
 * The failure kind of a thrown value. A React Native style fetch rejects with a `TypeError` that carries no code at
 * all, so those all become "other": nothing about them can be named safely.
 */
function whyOf(error: unknown): TransportFailure {
  if (stringProperty(error, "name") === "AbortError") return "timeout";
  const code = codeOf(error);
  if (code === null) return "other";
  const named = CODE_FAILURES.get(code);
  if (named !== undefined) return named;
  return code.startsWith("ERR_SSL_") ? "tls-handshake" : "other";
}

function joinChunks(chunks: readonly Uint8Array[], total: number): Uint8Array {
  const out = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.byteLength;
  }
  return out;
}

/**
 * A response's body read whole as bytes, never decoded, stopping as soon as it passes `maxBytes`.
 *
 * Where the platform has no readable stream (React Native's `fetch` has none) nothing can stop a read part way, so the
 * cap can only be enforced from the declared `Content-Length`, before the body is read. An answer with no usable
 * `Content-Length` (chunked) could be any size and would be buffered whole before a length check, so it is refused
 * (`tooLarge`) unless `allowWithoutLength` is set. RESIDUAL even then: a `Content-Length` that understates the body,
 * or a compressed body the platform expands, is buffered before the post-read check; a native read would close that.
 */
async function readBytes(
  response: Response,
  maxBytes: number,
  allowWithoutLength: boolean,
): Promise<RawResponse> {
  const reader = response.body?.getReader();
  if (reader === undefined) {
    const declared = response.headers.get("Content-Length");
    const length =
      declared !== null && /^\d+$/.test(declared.trim())
        ? Number.parseInt(declared, 10)
        : null;
    if (length === null ? !allowWithoutLength : length > maxBytes) {
      return { kind: "tooLarge", status: response.status };
    }
    const buffer = await response.arrayBuffer();
    if (buffer.byteLength > maxBytes) {
      return { kind: "tooLarge", status: response.status };
    }
    return {
      kind: "response",
      status: response.status,
      location: null,
      body: "",
      bytes: new Uint8Array(buffer),
    };
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const step = await reader.read();
    if (step.done) break;
    total += step.value.byteLength;
    if (total > maxBytes) {
      try {
        await reader.cancel();
      } catch {
        // The cap is what matters; a stream that will not cancel is dropped with the response.
      }
      return { kind: "tooLarge", status: response.status };
    }
    chunks.push(step.value);
  }
  return {
    kind: "response",
    status: response.status,
    location: null,
    body: "",
    bytes: joinChunks(chunks, total),
  };
}

/** A response's body read whole, stopping as soon as it passes `maxBytes`. */
async function readWhole(
  response: Response,
  maxBytes: number,
): Promise<RawResponse> {
  const reader = response.body?.getReader();
  if (reader === undefined) return readByText(response, maxBytes);
  const decoder = new TextDecoder();
  const parts: string[] = [];
  let total = 0;
  for (;;) {
    const step = await reader.read();
    if (step.done) break;
    total += step.value.byteLength;
    if (total > maxBytes) {
      try {
        await reader.cancel();
      } catch {
        // The cap is what matters; a stream that will not cancel is dropped with the response.
      }
      return { kind: "tooLarge", status: response.status };
    }
    parts.push(decoder.decode(step.value, { stream: true }));
  }
  parts.push(decoder.decode());
  return {
    kind: "response",
    status: response.status,
    location: null,
    body: parts.join(""),
  };
}

/**
 * The fallback for a response with no readable stream (React Native's fetch has none): the declared length, then the
 * text. LIMIT: a chunked or compressed answer with no usable `Content-Length` is read whole before the length check, so
 * on such a platform the cap bounds what is parsed, not what is buffered. Closing that needs a native read.
 */
async function readByText(
  response: Response,
  maxBytes: number,
): Promise<RawResponse> {
  const declared = response.headers.get("Content-Length");
  if (declared !== null) {
    const length = Number.parseInt(declared, 10);
    if (Number.isFinite(length) && length > maxBytes) {
      return { kind: "tooLarge", status: response.status };
    }
  }
  const text = await response.text();
  if (text.length > maxBytes) {
    return { kind: "tooLarge", status: response.status };
  }
  return {
    kind: "response",
    status: response.status,
    location: null,
    body: text,
  };
}

/** A redirect is handed back as a status and a `Location`, never as a body. */
function isRedirect(response: Response): boolean {
  return (
    response.type === "opaqueredirect" ||
    response.redirected === true ||
    (response.status >= REDIRECT_MIN && response.status <= REDIRECT_MAX)
  );
}

/**
 * A platform whose `fetch` ignores `redirect: "manual"` (React Native's XHR-based one follows redirects natively and
 * never says so) can only be caught out by the URL the answer says it came from, so the check fails CLOSED: an answer
 * with no URL, or from anywhere but the URL that was asked for, is treated as a redirect and the probe returns
 * `Redirected`. An `X-Request-URL` header is how whatwg-fetch fills in a missing URL, and a server controls it, so an
 * answer that carries one is never trusted either. (Consequence: where the platform reports no final URL at all, every
 * probe reads as `Redirected`; that is the safe failure, and it needs a native transport to fix, not a looser check.)
 */
function endedElsewhere(response: Response, requested: string): boolean {
  const ended: unknown = response.url;
  if (typeof ended !== "string" || ended === "") return true;
  if (response.headers?.get("X-Request-URL") != null) return true;
  return !sameUrl(ended, requested);
}

/** Scheme and host compare without case; the path and everything after it compare exactly. */
function sameUrl(a: string, b: string): boolean {
  const split = (url: string): readonly [string, string] | null => {
    const start = url.indexOf("://");
    if (start < 0) return null;
    const slash = url.indexOf("/", start + 3);
    return slash < 0
      ? [url.toLowerCase(), ""]
      : [url.slice(0, slash).toLowerCase(), url.slice(slash)];
  };
  const left = split(a);
  const right = split(b);
  return (
    left !== null &&
    right !== null &&
    left[0] === right[0] &&
    left[1] === right[1]
  );
}

async function interpret(
  response: Response,
  request: RawRequest,
  allowBytesWithoutLength: boolean,
): Promise<RawResponse> {
  const status = response.status;
  const viaStatus = status >= REDIRECT_MIN && status <= REDIRECT_MAX;
  if (
    viaStatus ||
    isRedirect(response) ||
    endedElsewhere(response, request.url)
  ) {
    // A redirect's body is never read; let the connection go.
    void response.body?.cancel().catch(() => undefined);
    return {
      kind: "response",
      status: viaStatus ? status : OPAQUE_REDIRECT_STATUS,
      // A `Location` from an answer that came from another URL belongs to that other server: never passed on.
      location:
        viaStatus && !endedElsewhere(response, request.url)
          ? response.headers.get("Location")
          : null,
      body: "",
    };
  }
  return request.as === "bytes"
    ? readBytes(response, request.maxBodyBytes, allowBytesWithoutLength)
    : readWhole(response, request.maxBodyBytes);
}

/** Settings for [createFetchTransport]. */
export interface FetchTransportOptions {
  /** Set true only once a device has shown that a redirect is refused before it is sent. Default false: no credentials. */
  readonly redirectsRefusedOnDevice?: boolean;
  /**
   * Set true only once a device has shown that every followed redirect loses the standard `Authorization` header on a
   * cross-origin hop and that the final URL is reported truthfully; see
   * [RawTransport.redirectsStripAuthorizationAndAreReported]. It never makes this transport `refusesRedirects`. Default
   * false.
   */
  readonly redirectsStripAuthorizationOnDevice?: boolean;
  /**
   * Whether a `bytes` answer with no usable `Content-Length` is read on a platform with no body stream. Default false:
   * such an answer is refused (`tooLarge`), because the size cap cannot be enforced on it (see `readBytes`). Set it only
   * once a measurement shows the server's segments come without a length, and accept the residual described there.
   * MEASURED: Jellyfin 12.4 serves fMP4 segments with `Content-Length` (e.g. 142461 bytes, `video/mp4`), not chunked, so
   * refusing a length-less answer is safe as the default.
   */
  readonly allowBytesWithoutContentLength?: boolean;
}

/**
 * SAFE ONLY WHERE `response.url` is the final URL the platform reports, and not for token-bearing calls until a device
 * has shown that redirects can be refused before they are sent: on a platform that follows redirects natively the
 * redirected request has already gone out, with whatever headers it carried, by the time this notices. Cookie isolation
 * (`credentials`) is likewise only as good as the platform's honouring of it: on the Vega Virtual Device a `Set-Cookie`
 * was stored and sent again despite `credentials: "omit"`, to every port of that host. Jellyfin itself uses no cookies,
 * but a reverse proxy in front of it may (a proxy session cookie is a credential), so cookie-based proxy auth is not
 * isolated here; no credential of this app may ever live in a cookie. No `cache` option is
 * passed: see the note at the call. Fetch errors
 * on such a platform carry no code, so every failure reads as "other" and `discover` never falls back to http; do not
 * "fix" that by reading an error message.
 *
 * On a following transport the answer's `Location` is always null (see `interpret`), so the probe's redirect adoption
 * (R9) can never happen: a redirect is `Redirected`. That fail-closed behaviour is by design for now, and a server that sits
 * behind an http to https redirect fails to connect until it is given at its https address.
 *
 * The one implementation of [RawTransport]: `fetch` with redirects left alone, a whole-call timeout, and a cap on how
 * much of a body is read. Whatever it throws, only a code (never a message) becomes the failure's kind.
 */
export function createFetchTransport(
  fetchImpl: typeof fetch = globalThis.fetch,
  options: FetchTransportOptions = {},
): RawTransport {
  return Object.freeze({
    // Only the app's wiring may set this, after the on-device redirect smoke test; see [RawTransport.refusesRedirects].
    refusesRedirects: options.redirectsRefusedOnDevice === true,
    // Likewise set only by the wiring, naming the device class and OS build that was tested.
    redirectsStripAuthorizationAndAreReported:
      options.redirectsStripAuthorizationOnDevice === true,
    async send(request: RawRequest): Promise<RawResponse> {
      // A call the caller has already given up on sends nothing, whatever the platform's `fetch` does with an aborted signal.
      if (request.signal?.aborted === true) {
        return { kind: "failure", why: "timeout" };
      }
      const controller = new AbortController();
      const timer = setTimeout(() => {
        controller.abort();
      }, request.timeoutMs);
      // The caller's signal cuts the request through the controller `fetch` was given; no reason is passed on.
      const onCallerAbort = (): void => {
        controller.abort();
      };
      request.signal?.addEventListener("abort", onCallerAbort);
      try {
        const response = await fetchImpl(request.url, {
          method: request.method,
          // A standard HTTP cache must not store a response to a request that says no-store; unlike the `cache` option
          // this leaves the URL alone (see below).
          headers: {
            ...request.headers,
            "Cache-Control": "no-store",
            // A byte answer's size can only be capped from its Content-Length (see readBytes), and a compressed or
            // chunked answer has none: ask for the bytes as they are. Whether the device honours this is TO BE MEASURED.
            ...(request.as === "bytes"
              ? { "Accept-Encoding": "identity" }
              : {}),
          },
          body: request.body,
          redirect: "manual",
          // Asks the platform for no cookie jar (R9); whether it complies is the platform's, see the note above.
          credentials: "omit",
          // No `cache` option: React Native's fetch (whatwg-fetch) turns `no-store`/`no-cache` on a GET or HEAD into a
          // `_=<time>` query parameter, so `response.url` never equals the URL asked for and every GET would read as
          // Redirected. Never "fix" that with a URL comparison that ignores `_=`: it would let a redirect chain end on the
          // asked-for URL plus `_=...` unseen. On the Vega Virtual Device, with no `cache` option, no fresh-cache hit was
          // seen for a `max-age` 200 or a 301 (docs/spikes/vega-device-checks.md); a stick run is still owed.
          signal: controller.signal,
        });
        return await interpret(
          response,
          request,
          options.allowBytesWithoutContentLength === true,
        );
      } catch (error) {
        return { kind: "failure", why: whyOf(error) };
      } finally {
        clearTimeout(timer);
        request.signal?.removeEventListener("abort", onCallerAbort);
      }
    },
  });
}
