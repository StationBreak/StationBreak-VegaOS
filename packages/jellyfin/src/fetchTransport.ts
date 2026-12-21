// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { TransportFailure } from "./errorMapper";
import { parseHttpUrl } from "./origin";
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

/** What a thrown value says about its cause: nothing (no code anywhere), a code, or a nested list whose codes disagree or are missing. */
type CodeSearch =
  | { readonly kind: "none" }
  | { readonly kind: "mixed" }
  | { readonly kind: "code"; readonly code: string };

/**
 * The code a thrown value carries: on itself, on its `cause` or that cause's `cause`, or on the errors of an `errors` list (own or the cause's; a
 * connection refused for several addresses arrives as an `AggregateError`). Nothing but a string `code` is read. A list whose codes differ, or
 * some of whose errors carry none, is "mixed", so a mix of "refused" and "timed out" can't read as a plain refusal. "none" means the value has
 * no code, no `errors` and no `cause` at all (the stick's one generic failure: a TypeError with none); any other shape is "mixed" (final).
 */
function codeOf(error: unknown): CodeSearch {
  const cause = propertyOf(error, "cause");
  const deeper = propertyOf(cause, "cause");
  for (const node of [error, cause, deeper]) {
    const code = stringProperty(node, "code");
    if (code !== null) return { kind: "code", code };
  }
  let common: string | null = null;
  let listed = false;
  for (const holder of [error, cause]) {
    const nested = propertyOf(holder, "errors");
    if (nested === undefined || nested === null) continue;
    listed = true;
    if (!Array.isArray(nested)) return { kind: "mixed" };
    for (const item of nested as readonly unknown[]) {
      const ofItem = stringProperty(item, "code");
      if (ofItem === null || (common !== null && ofItem !== common)) {
        return { kind: "mixed" };
      }
      common = ofItem;
    }
  }
  if (common !== null) return { kind: "code", code: common };
  // An empty list or any cause at all (an Error, a string, a nested chain): something was reported, so it is not the bare generic failure.
  const hasCause = cause !== undefined && cause !== null;
  return listed || hasCause ? { kind: "mixed" } : { kind: "none" };
}

/**
 * The failure kind of a thrown value. A React Native style fetch rejects with a `TypeError` that carries no code at all: that is "unnamed"
 * (nothing about it can be named, and only a bare address's http fallback acts on it). A code this port does not recognise, and mixed codes,
 * are "other": final.
 */
function whyOf(error: unknown): TransportFailure {
  // A throwing accessor or proxy on the thrown value must not escape the catch (the contract is a RawResponse): fail closed, no fallback.
  try {
    return classify(error);
  } catch {
    return "other";
  }
}

function classify(error: unknown): TransportFailure {
  if (stringProperty(error, "name") === "AbortError") return "timeout";
  const found = codeOf(error);
  if (found.kind === "none") return "unnamed";
  if (found.kind === "mixed") return "other";
  const named = CODE_FAILURES.get(found.code);
  if (named !== undefined) return named;
  return found.code.startsWith("ERR_SSL_") ? "tls-handshake" : "other";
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
    (response.status >= REDIRECT_MIN && response.status <= REDIRECT_MAX)
  );
}

/**
 * Whether two URLs are the same resource: scheme and host without case, the default port spelled or not, and the path, query and
 * fragment exactly. A URL [parseHttpUrl] refuses is never the same as anything (fail closed).
 */
function sameUrl(a: string, b: string): boolean {
  const left = parseHttpUrl(a);
  const right = parseHttpUrl(b);
  return (
    left !== null &&
    right !== null &&
    left.scheme === right.scheme &&
    left.host === right.host &&
    left.port === right.port &&
    left.path === right.path &&
    left.suffix === right.suffix
  );
}

/**
 * The URL the answer says it came from, or null when that cannot be believed: no URL, an `X-Request-URL` header (how
 * whatwg-fetch fills in a missing URL, and a server controls it), or `redirected` with the very URL asked for (a round
 * trip A to B to A looks like no redirect, so a platform that says it redirected and ends where it began is not trusted).
 * Whether that URL is acceptable is the caller's call: it checks the origin.
 */
function finalUrlOf(response: Response, requested: string): string | null {
  const ended: unknown = response.url;
  if (typeof ended !== "string" || ended === "") return null;
  if (response.headers?.get("X-Request-URL") != null) return null;
  // A URL parseHttpUrl refuses is never `sameUrl`, so it is reported here; safe only because apiClient's `finalUrl === null || !sameOrigin(...)` fails closed on it.
  if (response.redirected === true && sameUrl(ended, requested)) return null;
  return ended;
}

async function interpret(
  response: Response,
  request: RawRequest,
  allowBytesWithoutLength: boolean,
): Promise<RawResponse> {
  const status = response.status;
  const finalUrl = finalUrlOf(response, request.url);
  if (isRedirect(response)) {
    // A redirect's body is never read; let the connection go.
    void response.body?.cancel().catch(() => undefined);
    return {
      kind: "response",
      status:
        status >= REDIRECT_MIN && status <= REDIRECT_MAX
          ? status
          : OPAQUE_REDIRECT_STATUS,
      // A `Location` from an answer that came from another URL belongs to that other server: never passed on.
      location:
        status >= REDIRECT_MIN &&
        status <= REDIRECT_MAX &&
        finalUrl !== null &&
        sameUrl(finalUrl, request.url)
          ? response.headers.get("Location")
          : null,
      body: "",
      finalUrl,
    };
  }
  const read =
    request.as === "bytes"
      ? await readBytes(response, request.maxBodyBytes, allowBytesWithoutLength)
      : await readWhole(response, request.maxBodyBytes);
  return read.kind === "failure" ? read : { ...read, finalUrl };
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
 * The one implementation of [RawTransport]: `fetch` with redirects left alone, a whole-call timeout, and a cap on how much
 * of a body is read. Whatever it throws, only a code (never a message) becomes the failure's kind.
 *
 * A platform that follows redirects natively (Vega's `fetch`; it ignores `redirect: "manual"`) has already sent the
 * redirected request by the time anything is noticed. So a followed redirect is an ordinary answer here, carrying its
 * `finalUrl` ([RawResponse.finalUrl], `null` when it cannot be believed), and the caller decides: sign-in and token calls
 * check the origin ([ApiClient]), the probe keeps the origin it landed on. A 3xx status or an opaque redirect is still
 * handed back as a redirect, with no body. Cookie isolation (`credentials`) is only as good as the platform's honouring of
 * it: on the Vega Virtual Device a `Set-Cookie` was stored and sent again despite `credentials: "omit"`, to every port of
 * that host. Jellyfin itself uses no cookies, but a reverse proxy in front of it may (a proxy session cookie is a
 * credential), so cookie-based proxy auth is not isolated here; no credential of this app may ever live in a cookie. No
 * `cache` option is passed: see the note at the call. Fetch errors on such a platform carry no code, so every failure
 * reads as "unnamed", and a bare address then falls back to http (`allowsHttpFallback`, #270: the reference's rule, widened for exactly that
 * one failure, with its cost written in docs/known-limitations.md). A failure that DOES carry a code stays named, or "other" and final:
 * never widen it, and never read an error message to tell causes apart.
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
      // Once the server has answered, a throw is not "the connection could not be made" whatever it carries (see the catch).
      let answered = false;
      // A platform may ignore the abort and leave `fetch` pending for good (#271): the call still settles when it fires.
      const aborted = new Promise<RawResponse>((resolve) => {
        controller.signal.addEventListener("abort", () => {
          resolve({ kind: "failure", why: "timeout" });
        });
      });
      const call = async (): Promise<RawResponse> => {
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
        answered = true;
        return await interpret(
          response,
          request,
          options.allowBytesWithoutContentLength === true,
        );
      };
      try {
        return await Promise.race([call(), aborted]);
      } catch (error) {
        // A body that fails after the server answered (a cut stream, a read error) must not read as "unnamed" or as refused / unreachable /
        // not-tls, or a bare address would try http although the https server answered. An abort stays a timeout.
        const why = whyOf(error);
        return {
          kind: "failure",
          // Whatever it carries, a throw after the answer is never a "could not connect" kind that lets a bare address try http.
          why: answered ? (why === "timeout" ? "timeout" : "other") : why,
        };
      } finally {
        clearTimeout(timer);
        request.signal?.removeEventListener("abort", onCallerAbort);
      }
    },
  });
}
