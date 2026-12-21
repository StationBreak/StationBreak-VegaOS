// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  checkCleartext,
  failure,
  ok,
  serverAddressBaseUrl,
  serverAddressesEqual,
  type AccessToken,
  type ClientIdentity,
  type DeviceIdProvider,
  type ItemId,
  type MediaServerError,
  type ServerAddress,
  type ServerId,
  type ServerResult,
  type Session,
} from "@stationbreak/core";

import { isUrlUnderItemVideos, withoutApiKey } from "./authorizedUrl";
import { buildAuthHeader } from "./authHeader";
import { fromStatus, mapTransportFailure } from "./errorMapper";
import { sameOrigin } from "./origin";
import type { Probe } from "./probe";
import type { RawResponse, RawTransport } from "./rawTransport";

/** The most of an answer that is read (1 MiB): more is a server error, never a memory problem. */
export const MAX_BODY_BYTES = 1 << 20;

/**
 * The most of one media segment or playlist that [ApiClient.sendAuthorizedBytes] reads (32 MiB): a 6 s segment at the
 * 40 Mb/s ceiling is 30 MB. More is a server error, never a memory problem.
 */
export const MAX_SEGMENT_BYTES = 32 << 20;

/** How long one [ApiClient.sendAuthorizedBytes] call may take, in milliseconds: a segment is bigger than a JSON page. */
export const BYTES_TIMEOUT_MS = 30_000;

/** The cause a bytes call's `ServerError` carries when the answer was over its cap (so a trace can tell it apart). */
export const TOO_LARGE_CAUSE = "ResponseTooLarge";

const REDIRECT_MIN = 300;
const REDIRECT_MAX = 399;
const DEFAULT_TIMEOUT_MS = 15_000;

/** Where a call's secret travels: nowhere, the standard `Authorization` header, the request body or the query. */
export type SecretLocation = "none" | "authHeader" | "body" | "query";

/** Which sign-in a body-secret call is. Password sign-in is held to a stricter rule than Quick Connect. */
export type SignInKind = "password" | "quickConnect";

interface EndpointBase {
  readonly method: "GET" | "POST" | "DELETE";
  readonly path: string;
  readonly query?: readonly (readonly [string, string])[];
  readonly body?: string | null;
}

/** A call whose secret is not in its body. */
export interface PlainEndpoint extends EndpointBase {
  readonly secret: "none" | "authHeader" | "query";
}

/** A sign-in POST whose body holds the secret. Built only by [passwordSignInEndpoint] and [quickConnectSignInEndpoint]. */
export interface BodySecretEndpoint extends EndpointBase {
  readonly secret: "body";
  readonly method: "POST";
  readonly signIn: SignInKind;
}

/** One call: its method, its path under the base address, what it carries and where its secret lives. */
export type Endpoint = PlainEndpoint | BodySecretEndpoint;

const PASSWORD_SIGN_IN_PATH = "Users/AuthenticateByName";

const QUICK_CONNECT_SIGN_IN_PATH = "Users/AuthenticateWithQuickConnect";

/**
 * The kind of body-secret route `path` is, or null. Jellyfin's routing ignores case and a server may sit under a
 * subpath, so the last segments are compared, lower-cased. This is a denylist of known routes whose request body holds
 * a secret: such a call may only be built by a body-secret builder, and is held to the strictest rule whatever it is
 * labelled.
 */
function bodySecretRoute(path: string): SignInKind | "other" | null {
  const segments = path.toLowerCase().split("/");
  const tail = (count: number): string =>
    segments.slice(Math.max(0, segments.length - count)).join("/");
  if (tail(2) === "users/authenticatebyname") return "password";
  // The older per-user route, `Users/{id}/Authenticate`, takes a `pw` query.
  if (segments.length >= 3) {
    const [head, , last] = segments.slice(-3);
    if (head === "users" && last === "authenticate") return "other";
  }
  if (tail(2) === "users/authenticatewithquickconnect") return "quickConnect";
  if (
    tail(2) === "users/forgotpassword" ||
    tail(3) === "users/forgotpassword/pin" ||
    tail(2) === "users/new" ||
    tail(2) === "users/password" ||
    tail(2) === "livetv/listingproviders" ||
    tail(2) === "quickconnect/authorize" ||
    tail(2) === "startup/user"
  ) {
    return "other";
  }
  // Users/{id}/Password and Users/{id}/EasyPassword
  if (segments.length >= 3) {
    const [head, , last] = segments.slice(-3);
    if (head === "users" && (last === "password" || last === "easypassword")) {
      return "other";
    }
  }
  return null;
}

/** A path segment of plain ASCII with no `%`: paths are chosen in code and ids are hex, so nothing else is ever needed. */
function plainSegment(segment: string): boolean {
  // eslint-disable-next-line no-control-regex
  return /^[\x00-\x7f]*$/.test(segment) && !segment.includes("%");
}

function refuseBodySecretPath(path: string): void {
  if (!path.split("/").every(plainSegment)) {
    throw new RangeError("A path is plain ASCII with no percent signs");
  }
  if (bodySecretRoute(path) !== null) {
    throw new RangeError("A body-secret call needs a body-secret builder");
  }
}

/** A GET of `path`. `secret` is `authHeader` (the token call) unless the call says otherwise. */
export function getEndpoint(
  path: string,
  query: readonly (readonly [string, string])[] = [],
  secret: "none" | "authHeader" | "query" = "authHeader",
): Endpoint {
  refuseBodySecretPath(path);
  return { method: "GET", path, query, body: null, secret };
}

/** A DELETE of `path`, with its query and no body. */
export function deleteEndpoint(
  path: string,
  query: readonly (readonly [string, string])[] = [],
  secret: "none" | "authHeader" | "query" = "authHeader",
): Endpoint {
  refuseBodySecretPath(path);
  return { method: "DELETE", path, query, body: null, secret };
}

/**
 * A POST of `path` with a JSON `body` that holds NO secret. A POST whose body holds a secret must use a body-secret
 * builder ([passwordSignInEndpoint], [quickConnectSignInEndpoint]); a path on the body-secret denylist (any case, any
 * subpath) throws a `RangeError` here, as it does in [getEndpoint] and [deleteEndpoint].
 */
export function postEndpoint(
  path: string,
  body: string | null = null,
  secret: "none" | "authHeader" = "authHeader",
): Endpoint {
  refuseBodySecretPath(path);
  return { method: "POST", path, query: [], body, secret };
}

/** `Users/AuthenticateByName`: the password is in `body`. The only way to build this call. */
export function passwordSignInEndpoint(body: string): Endpoint {
  return {
    method: "POST",
    path: PASSWORD_SIGN_IN_PATH,
    query: [],
    body,
    secret: "body",
    signIn: "password",
  };
}

/** `Users/AuthenticateWithQuickConnect`: the Quick Connect secret is in `body`. The only way to build this call. */
export function quickConnectSignInEndpoint(body: string): Endpoint {
  return {
    method: "POST",
    path: QUICK_CONNECT_SIGN_IN_PATH,
    query: [],
    body,
    secret: "body",
    signIn: "quickConnect",
  };
}

/** What the wiring may set on the client. */
export interface ApiClientOptions {
  /**
   * Lets both sign-ins (`Users/AuthenticateByName`, `Users/AuthenticateWithQuickConnect`, their secret in the body) go
   * through a transport that follows redirects, over `https` or over `http` (`http` also needs the caller's cleartext
   * acknowledgement, which is a separate gate). Default false. It needs a transport that
   * [RawTransport.redirectsStripAuthorizationAndAreReported] and that reports the final URL of every answer
   * ([RawResponse.finalUrl]), because the safeguard is the check made AFTER the call: an answer whose final URL is on
   * another origin than the call's is a failure (`Redirected`), its content is discarded and the token's binding is
   * forgotten. ACCEPTED RESIDUAL (issue #46): that check comes after the fact. A server that answers the POST with a 307 or
   * 308 makes a following transport send the same body, secret included, to the redirect target before the check can
   * run; the origin check stops the reply being used, not the secret being sent. A secret already sent cannot be
   * taken back, and a `Redirected` POST has an unknown outcome and is never retried.
   */
  readonly allowSignInOverFollowingTransport?: boolean;
}

interface Binding {
  readonly token: AccessToken;
  readonly address: ServerAddress;
  readonly serverId: ServerId;
}

/** The sign-in rule an endpoint is held to, or null for an ordinary call. A mislabelled or hand-built one is strict. */
function signInOf(endpoint: Endpoint): SignInKind | null {
  const route = bodySecretRoute(endpoint.path);
  if (route === null) return endpoint.secret === "body" ? "password" : null;
  if (route === "quickConnect") {
    return endpoint.secret === "body" && endpoint.signIn === "quickConnect"
      ? "quickConnect"
      : "password";
  }
  return "password";
}

/**
 * Whether `endpoint` is exactly a call [passwordSignInEndpoint] or [quickConnectSignInEndpoint] builds: its path as
 * written, its secret in the body, labelled for that route. A route spelled another way (other case, under a prefix) or
 * labelled otherwise is not, however the denylist sees it, and so is never carried by a following transport.
 */
function isExactSignIn(endpoint: Endpoint): boolean {
  return (
    endpoint.secret === "body" &&
    endpoint.method === "POST" &&
    ((endpoint.signIn === "password" &&
      endpoint.path === PASSWORD_SIGN_IN_PATH) ||
      (endpoint.signIn === "quickConnect" &&
        endpoint.path === QUICK_CONNECT_SIGN_IN_PATH))
  );
}

function failed<T>(error: MediaServerError): ServerResult<T> {
  return failure(error);
}

/** The URL for `endpoint`, or null when a path segment is empty, `.` or `..`: those climb out of the subpath. */
function urlFor(address: ServerAddress, endpoint: Endpoint): string | null {
  const segments = endpoint.path.split("/");
  if (segments.some((s) => s === "" || s === "." || s === "..")) return null;
  if (!segments.every(plainSegment)) return null;
  const path = segments.map((segment) => encodeURIComponent(segment)).join("/");
  const query = (endpoint.query ?? [])
    .map(
      ([name, value]) =>
        `${encodeURIComponent(name)}=${encodeURIComponent(value)}`,
    )
    .join("&");
  return `${serverAddressBaseUrl(address)}/${path}${query === "" ? "" : `?${query}`}`;
}

/** Read through a function: TypeScript narrows a second `signal?.aborted` to false, but it can flip across an await. */
function isAborted(signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true;
}

/**
 * The one choke point every credential- or token-bearing call goes through (R1, R7), a port of `Transport.kt` and
 * `AuthorizedCall.kt`. Before a token is sent it checks, in order: the cleartext gate for the session's own address and
 * acknowledgement, and that the server answering at that address is the one that issued the token (a probe, once per
 * session per run; sessions this client issued or resumed are already bound). A mismatch is `ServerMismatch` and
 * nothing carrying the token has been sent. A 3xx is `Redirected` and a 401 on a token call is `SessionExpired`.
 *
 * Transport contract, checked per call BEFORE anything is sent (a failure is `TransportUnsafe`, naming no address and
 * no secret), by where the call's secret lives ([Endpoint.secret]):
 * - `none`, `authHeader`, `query`: the transport must refuse redirects ([RawTransport.refusesRedirects]) or have been
 *   shown to strip the `Authorization` header on every cross-origin hop and report redirects (the bar; see the note on
 *   that flag for how far the data reaches)
 *   ([RawTransport.redirectsStripAuthorizationAndAreReported]).
 * - `body`, the two sign-ins (password and Quick Connect), over `https` or `http` (`http` also needs the caller's cleartext
 *   acknowledgement, a separate gate): a transport that refuses redirects, or the `allowSignInOverFollowingTransport` option
 *   and a transport that is shown to strip `Authorization` and to report final URLs. The safeguard on the second path is the
 *   origin check after the call ([ApiClient.answeredElsewhere]); a following transport may forward a POST body (307/308)
 *   before it runs, an accepted residual of issue #46.
 * - Any other route on the body-secret denylist (password changes, `Users/New`, `Startup/User`, ...), and a sign-in route
 *   labelled or spelled any other way, needs a transport that refuses redirects, whatever its label says; the endpoint builders refuse to build one except through the body-secret
 *   builders.
 * Neither flag can be derived by the client: only a device test can establish them.
 *
 * An answer that ended on another origin than the call's is `Redirected` too, on every sign-in and token call. A 3xx on a token call is `Redirected`, and the token's binding is forgotten, so the next call must verify the server
 * again. A `Redirected` POST or DELETE has an UNKNOWN outcome: on a following transport it may have run at another
 * address, and this client never repeats one automatically.
 */
export class ApiClient {
  private readonly bound: Binding[] = [];
  /** Probes under way, so a burst of calls after a `Redirected` answer shares one probe per address (#271). */
  private readonly probing: {
    readonly address: ServerAddress;
    readonly pending: ReturnType<Probe["probe"]>;
  }[] = [];

  constructor(
    private readonly transport: RawTransport,
    private readonly probe: Probe,
    private readonly deviceIds: DeviceIdProvider,
    private readonly identity: ClientIdentity,
    private readonly timeoutMs: number = DEFAULT_TIMEOUT_MS,
    private readonly options: ApiClientOptions = {},
  ) {}

  /** Whether the transport lets `endpoint` go to `address`, decided from the flags and the call alone. */
  private transportAllows(address: ServerAddress, endpoint: Endpoint): boolean {
    const refuses = this.transport.refusesRedirects === true;
    const strips =
      this.transport.redirectsStripAuthorizationAndAreReported === true;
    // A sign-in carries its secret in the body, which a following transport may forward: it needs the origin check
    // (`allowSignInOverFollowingTransport`) on top of the strip-and-report bar, or a transport that refuses redirects.
    if (signInOf(endpoint) !== null) {
      return (
        refuses ||
        (this.options.allowSignInOverFollowingTransport === true &&
          strips &&
          isExactSignIn(endpoint))
      );
    }
    return refuses || strips;
  }

  /**
   * Whether sign-in of `kind` may be sent to `address` on this transport, and so may the calls of its flow
   * (`QuickConnect/Enabled`, `Initiate`, `Connect`, which any transport allowed to carry a token call carries). Nothing
   * is sent to find out; a yes is never followed by a refusal for transport reasons.
   */
  /**
   * NOTE: this checks the TYPED address. `sendUnbound` checks the RESOLVED address again, and every answer's final URL
   * is checked against the origin it was sent to ([ApiClient.answeredElsewhere]). Do not drop either check.
   */
  signInAllowed(address: ServerAddress, kind: SignInKind): boolean {
    const signIn =
      kind === "password"
        ? passwordSignInEndpoint("")
        : quickConnectSignInEndpoint("");
    return (
      this.transportAllows(address, signIn) &&
      this.transportAllows(
        address,
        getEndpoint("QuickConnect/Enabled", [], "none"),
      ) &&
      this.transportAllows(
        address,
        getEndpoint("QuickConnect/Connect", [], "query"),
      )
    );
  }

  /**
   * The device id this client signs its calls with, from the one provider it holds. A call that must put the id
   * somewhere else (`stopEncoding`'s query) asks here, so it can never name another device than the header does.
   */
  deviceId(): Promise<string> {
    return this.deviceIds.deviceId();
  }

  /** Records that `session` was just issued by, or confirmed against, the server at its address. */
  remember(session: Session): void {
    if (!this.isBoundExactly(session)) {
      this.bound.push({
        token: session.token,
        address: session.address,
        serverId: session.server.id,
      });
    }
  }

  /** Whether a token call (`authHeader`) may go to `address` on this transport. Nothing is sent to find out. */
  tokenCallAllowed(address: ServerAddress): boolean {
    return this.transportAllows(address, getEndpoint("Users/Me"));
  }

  /** Whether `session` may carry its token right now (cleartext gate, transport contract, binding), without sending. */
  isCleared(session: Session): boolean {
    return (
      checkCleartext(session.address, session.acknowledgement) === null &&
      this.transportAllows(session.address, getEndpoint("Users/Me")) &&
      this.isBoundExactly(session)
    );
  }

  /** Drops every binding of `session`'s token: a revoked or refused token is no longer cleared. */
  forget(session: Session): void {
    for (let index = this.bound.length - 1; index >= 0; index--) {
      if (this.bound[index].token.equals(session.token)) {
        this.bound.splice(index, 1);
      }
    }
  }

  /** Sends `endpoint` to `address` with no token: the sign-in body or a credential-free call. The gate is the caller's. */
  sendUnbound(
    address: ServerAddress,
    endpoint: Endpoint,
  ): Promise<ServerResult<string>> {
    if (!this.transportAllows(address, endpoint)) {
      return Promise.resolve(failed({ kind: "TransportUnsafe", causes: [] }));
    }
    return this.send(address, endpoint, null);
  }

  /**
   * Sends `endpoint` with `session`'s token, once the transport contract, the gate and the binding allow it. A
   * `Redirected` answer to a POST or DELETE means the outcome is unknown (it may have run at another address); it is
   * never retried here. `signal` is the caller's way to give up: one already aborted sends nothing (not even the
   * binding probe) and ends as a `Timeout`; one aborted while the binding probe runs lets the probe finish (it is
   * credential-free and has its own timeout) and sends nothing after it; one aborted later cuts the request, whose
   * outcome is then unknown too (the cut is as good as the transport's: see `RawRequest.signal`).
   */
  async sendAuthorized(
    session: Session,
    endpoint: Endpoint,
    signal?: AbortSignal,
  ): Promise<ServerResult<string>> {
    // First, before the binding's probe can send anything.
    if (!this.transportAllows(session.address, endpoint)) {
      return failed({ kind: "TransportUnsafe", causes: [] });
    }
    if (isAborted(signal)) return failed(mapTransportFailure("timeout"));
    const gate = checkCleartext(session.address, session.acknowledgement);
    const blocked: MediaServerError | null =
      gate !== null
        ? { kind: "CleartextNotConfirmed", causes: [] }
        : await this.ensureBound(session);
    if (blocked !== null) return failed(blocked);
    // Given up on during the probe: no token-bearing request starts, whatever the transport does with a signal.
    if (isAborted(signal)) return failed(mapTransportFailure("timeout"));
    const answer = await this.send(
      session.address,
      endpoint,
      session.token,
      signal,
    );
    if (
      answer.kind === "failure" &&
      (answer.error.kind === "SessionExpired" ||
        answer.error.kind === "Redirected")
    ) {
      // A redirect means the answer may have come from somewhere else: the server must be verified again.
      this.forget(session);
    }
    return answer;
  }

  /**
   * The bytes of an image of the session's own server (`endpoint`, a GET), fetched with `session`'s token in the `Authorization` header only,
   * through the same choke point as [sendAuthorized] (transport contract, cleartext gate, server binding) and with the bytes rules of
   * [sendAuthorizedBytes]: a redirect or an answer from another origin is `Redirected`, more than `maxBytes` is `ServerError`, a refusal is its
   * own error. The caller decides what the bytes are; nothing is logged.
   */
  async sendAuthorizedImage(
    session: Session,
    endpoint: Endpoint,
    maxBytes: number,
    signal?: AbortSignal,
  ): Promise<ServerResult<Uint8Array>> {
    if (!this.transportAllows(session.address, endpoint)) {
      return failed({ kind: "TransportUnsafe", causes: [] });
    }
    const url = urlFor(session.address, endpoint);
    if (url === null) return failed({ kind: "InvalidAddress", causes: [] });
    if (isAborted(signal)) return failed(mapTransportFailure("timeout"));
    const gate = checkCleartext(session.address, session.acknowledgement);
    const blocked: MediaServerError | null =
      gate !== null
        ? { kind: "CleartextNotConfirmed", causes: [] }
        : await this.ensureBound(session);
    if (blocked !== null) return failed(blocked);
    const answer = await this.fetchBytes(session, url, maxBytes, signal);
    if (
      answer.kind === "failure" &&
      (answer.error.kind === "SessionExpired" ||
        answer.error.kind === "Redirected")
    ) {
      this.forget(session);
    }
    return answer;
  }

  /**
   * The bytes of `url` (a playlist or a media segment of `options.item`), fetched with `session`'s token in the
   * `Authorization` header and nowhere else, through the same choke point as [sendAuthorized]: the transport contract
   * first (a transport that neither refuses nor strips on redirects makes it `TransportUnsafe`, nothing sent), then the
   * cleartext gate, then the server binding. On top of that:
   * - `url` must be on the session's own origin and under its subpath, and under `/videos/{item}/` ([isUrlUnderItemVideos]);
   *   anything else, another host, scheme or port, userinfo, a dot segment, another endpoint of the same server, is
   *   `InvalidAddress` and nothing is sent. A playlist's URIs are the server's text, so this is checked for every one of
   *   them, here, and not left to the caller.
   * - every `api_key` / `ApiKey` query parameter is removed before sending ([withoutApiKey]): Jellyfin can put the token
   *   in its playlists' URIs, and a token in a URL is a token in logs and caches.
   * - a 3xx answer, or one whose final URL is on another origin ([ApiClient.answeredElsewhere]), is `Redirected` and the
   *   binding is forgotten as for any token call. LIMIT (issue #46): this is noticed AFTER the fact. A transport that
   *   follows redirects natively (Vega's `fetch` ignores `redirect: "manual"`) has already sent the next request, and a
   *   same-origin redirect re-sends `Authorization` to wherever the server pointed, which is the server's own say. A foreign
   *   origin does not get the header: the stick strips it on a cross-origin hop (measured, issue #46).
   * - at most `min(options.maxBytes, MAX_SEGMENT_BYTES)` bytes are read; more is `ServerError`. The call is cut off after
   *   `BYTES_TIMEOUT_MS`. Whether the cap is enforced while reading depends on the transport (see `readBytes`).
   * The body is handed back as it came, never decoded as text. `url` is never logged or put in an error.
   */
  async sendAuthorizedBytes(
    session: Session,
    url: string,
    options: {
      readonly item: ItemId;
      readonly maxBytes?: number;
      readonly signal?: AbortSignal;
    },
  ): Promise<ServerResult<Uint8Array>> {
    // First, before the binding's probe can send anything.
    if (!this.tokenCallAllowed(session.address)) {
      return failed({ kind: "TransportUnsafe", causes: [] });
    }
    if (!isUrlUnderItemVideos(session.address, url, options.item)) {
      return failed({ kind: "InvalidAddress", causes: [] });
    }
    // Given up before anything is sent (not even the binding's probe); `fetchBytes` checks again just before the request leaves.
    if (isAborted(options.signal))
      return failed(mapTransportFailure("timeout"));
    const gate = checkCleartext(session.address, session.acknowledgement);
    const blocked: MediaServerError | null =
      gate !== null
        ? { kind: "CleartextNotConfirmed", causes: [] }
        : await this.ensureBound(session);
    if (blocked !== null) return failed(blocked);
    const answer = await this.fetchBytes(
      session,
      withoutApiKey(url),
      Math.min(options.maxBytes ?? MAX_SEGMENT_BYTES, MAX_SEGMENT_BYTES),
      options.signal,
    );
    if (
      answer.kind === "failure" &&
      (answer.error.kind === "SessionExpired" ||
        answer.error.kind === "Redirected")
    ) {
      this.forget(session);
    }
    return answer;
  }

  private async fetchBytes(
    session: Session,
    url: string,
    maxBytes: number,
    signal: AbortSignal | undefined,
  ): Promise<ServerResult<Uint8Array>> {
    let answer: RawResponse;
    try {
      const authorization = buildAuthHeader(
        this.identity,
        await this.deviceIds.deviceId(),
        session.token,
      );
      // Given up while the device id was read: the last point before the request leaves.
      if (isAborted(signal)) return failed(mapTransportFailure("timeout"));
      answer = await this.transport.send({
        method: "GET",
        url,
        headers: { Accept: "*/*", Authorization: authorization },
        body: null,
        timeoutMs: BYTES_TIMEOUT_MS,
        maxBodyBytes: maxBytes,
        as: "bytes",
        ...(signal === undefined ? {} : { signal }),
      });
    } catch {
      return failed({ kind: "Unknown", causes: [] });
    }
    if (answer.kind === "failure") {
      return failed(mapTransportFailure(answer.why));
    }
    // A redirect, another origin and a refusal are read from the status and the final URL first, whatever the size: React
    // Native's `fetch` has no reader and often no `Content-Length`, so a 404, a 401, a 403 or a redirect can arrive as
    // "too large", and would otherwise skip the expiry, refusal and redirect handling.
    if (
      (answer.status >= REDIRECT_MIN && answer.status <= REDIRECT_MAX) ||
      this.answeredElsewhere(url, answer)
    ) {
      return failed({ kind: "Redirected", causes: [] });
    }
    if (answer.status < 200 || answer.status > 299) {
      return failed(fromStatus(answer.status, true));
    }
    if (answer.kind === "tooLarge") {
      return failed({ kind: "ServerError", causes: [TOO_LARGE_CAUSE] });
    }
    // A transport that ignored `as: "bytes"` gave text: not bytes, so not accepted.
    if (answer.bytes === undefined) {
      return failed({ kind: "ServerError", causes: [] });
    }
    // Past the cap once read (a length the headers did not show): the same over-size answer as one refused before the read.
    return answer.bytes.byteLength > maxBytes
      ? failed({ kind: "ServerError", causes: [TOO_LARGE_CAUSE] })
      : ok(answer.bytes);
  }

  private isBoundExactly(session: Session): boolean {
    return this.bound.some(
      (held) =>
        held.token.equals(session.token) &&
        serverAddressesEqual(held.address, session.address) &&
        held.serverId.value === session.server.id.value,
    );
  }

  private probeOnce(address: ServerAddress): ReturnType<Probe["probe"]> {
    const held = this.probing.find((p) =>
      serverAddressesEqual(p.address, address),
    );
    if (held !== undefined) return held.pending;
    const entry = {
      address,
      pending: this.probe.probe(address).finally(() => {
        this.probing.splice(this.probing.indexOf(entry), 1);
      }),
    };
    this.probing.push(entry);
    return entry.pending;
  }

  private async ensureBound(
    session: Session,
  ): Promise<MediaServerError | null> {
    if (this.isBoundExactly(session)) return null;
    // A token is bound to the one server that issued it; it is never re-bound to another address.
    if (this.bound.some((held) => held.token.equals(session.token))) {
      return { kind: "ServerMismatch", causes: [] };
    }
    const answer = await this.probeOnce(session.address);
    if (answer.kind === "failure") return answer.error;
    const resolved = answer.value;
    if (resolved.server.id.value !== session.server.id.value) {
      return { kind: "ServerMismatch", causes: [] };
    }
    // The server moved to another address: the session must be resumed to follow it.
    if (!serverAddressesEqual(resolved.address, session.address)) {
      return { kind: "Redirected", causes: [] };
    }
    this.remember(session);
    return null;
  }

  /**
   * Whether an answer to a request for `url` came from somewhere else, so that it must be discarded. A transport that
   * refuses redirects reports nothing and cannot have been redirected. Any other must report the final URL (`null` is
   * "not believed"), and it must be on the origin asked: scheme, host and port. A redirect inside the origin is fine.
   * Checked on EVERY sign-in and token call, after the fact: see [ApiClientOptions.allowSignInOverFollowingTransport].
   */
  private answeredElsewhere(url: string, answer: RawResponse): boolean {
    if (answer.kind === "failure") return false;
    if (answer.finalUrl === undefined) {
      return this.transport.refusesRedirects !== true;
    }
    return answer.finalUrl === null || !sameOrigin(url, answer.finalUrl);
  }

  private async send(
    address: ServerAddress,
    endpoint: Endpoint,
    token: AccessToken | null,
    signal?: AbortSignal,
  ): Promise<ServerResult<string>> {
    const url = urlFor(address, endpoint);
    if (url === null) return failed({ kind: "InvalidAddress", causes: [] });
    let answer: RawResponse;
    try {
      const headers: Record<string, string> = {
        Accept: "application/json",
        Authorization: buildAuthHeader(
          this.identity,
          await this.deviceIds.deviceId(),
          token,
        ),
      };
      // Only a POST carries a body (and so a content type); a GET and a DELETE send none. (The Kotlin sends an empty body
      // with everything but a GET; `fetch` is happy with none on a DELETE, and the server reads none the same.)
      const body = endpoint.method === "POST" ? (endpoint.body ?? "") : null;
      if (body !== null) {
        headers["Content-Type"] = "application/json; charset=utf-8";
      }
      answer = await this.transport.send({
        method: endpoint.method,
        url,
        headers,
        body,
        timeoutMs: this.timeoutMs,
        maxBodyBytes: MAX_BODY_BYTES,
        ...(signal === undefined ? {} : { signal }),
      });
    } catch {
      // A provider or transport that throws: its message could hold a URL or a value, so none is kept.
      return failed({ kind: "Unknown", causes: [] });
    }
    if (answer.kind === "failure") {
      return failed(mapTransportFailure(answer.why));
    }
    // The redirect, origin and status checks come first, whatever the size: with no reader a transport reports "too large"
    // whenever the declared length is past the cap, and a server chooses that, so a refusal or an answer from another origin
    // must not hide behind it (the contract on `answeredElsewhere`: checked on every token call).
    if (
      (answer.status >= REDIRECT_MIN && answer.status <= REDIRECT_MAX) ||
      this.answeredElsewhere(url, answer)
    ) {
      return failed({ kind: "Redirected", causes: [] });
    }
    if (answer.status < 200 || answer.status > 299) {
      return failed(fromStatus(answer.status, token !== null));
    }
    return answer.kind === "tooLarge"
      ? failed({ kind: "ServerError", causes: [] })
      : ok(answer.body);
  }
}
