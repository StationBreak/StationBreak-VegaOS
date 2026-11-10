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
  ["ERR_SSL_WRONG_VERSION_NUMBER", "not-tls"],
  ["EPROTO", "not-tls"],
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
  const list: readonly unknown[] = nested;
  for (const item of list) {
    const ofItem = stringProperty(item, "code");
    if (ofItem !== null) return ofItem;
  }
  return null;
}

/**
 * The failure kind of a thrown value. A React Native style fetch rejects with a `TypeError` that carries no code at
 * all, so those all become "other": nothing about them can be named safely.
 */
function whyOf(error: unknown): TransportFailure {
  if (stringProperty(error, "name") === "AbortError") return "timeout";
  const code = codeOf(error);
  const named = code === null ? undefined : CODE_FAILURES.get(code);
  return named ?? "other";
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

/** The fallback for a response with no readable stream: the declared length, then the text. */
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

async function interpret(
  response: Response,
  maxBytes: number,
): Promise<RawResponse> {
  if (isRedirect(response)) {
    return {
      kind: "response",
      status: response.status === 0 ? OPAQUE_REDIRECT_STATUS : response.status,
      location: response.headers.get("Location"),
      body: "",
    };
  }
  return readWhole(response, maxBytes);
}

/**
 * The one implementation of [RawTransport]: `fetch` with redirects left alone, a whole-call timeout, and a cap on how
 * much of a body is read. Whatever it throws, only a code (never a message) becomes the failure's kind.
 */
export function createFetchTransport(
  fetchImpl: typeof fetch = globalThis.fetch,
): RawTransport {
  return {
    async send(request: RawRequest): Promise<RawResponse> {
      const controller = new AbortController();
      const timer = setTimeout(() => {
        controller.abort();
      }, request.timeoutMs);
      try {
        const response = await fetchImpl(request.url, {
          method: request.method,
          headers: { ...request.headers },
          body: request.body,
          redirect: "manual",
          signal: controller.signal,
        });
        return await interpret(response, request.maxBodyBytes);
      } catch (error) {
        return { kind: "failure", why: whyOf(error) };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
