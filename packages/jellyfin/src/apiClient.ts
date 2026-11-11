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
  type MediaServerError,
  type ServerAddress,
  type ServerId,
  type ServerResult,
  type Session,
} from "@stationbreak/core";

import { buildAuthHeader } from "./authHeader";
import { fromStatus, mapTransportFailure } from "./errorMapper";
import type { Probe } from "./probe";
import type { RawResponse, RawTransport } from "./rawTransport";

/** The most of an answer that is read (1 MiB): more is a server error, never a memory problem. */
export const MAX_BODY_BYTES = 1 << 20;

const REDIRECT_MIN = 300;
const REDIRECT_MAX = 399;
const DEFAULT_TIMEOUT_MS = 15_000;

/** One call: its method, its path under the base address, and what it carries. */
export interface Endpoint {
  readonly method: "GET" | "POST" | "DELETE";
  readonly path: string;
  readonly query?: readonly (readonly [string, string])[];
  readonly body?: string | null;
}

/** A GET of `path`. */
export function getEndpoint(
  path: string,
  query: readonly (readonly [string, string])[] = [],
): Endpoint {
  return { method: "GET", path, query, body: null };
}

/** A DELETE of `path`, with its query and no body. */
export function deleteEndpoint(
  path: string,
  query: readonly (readonly [string, string])[] = [],
): Endpoint {
  return { method: "DELETE", path, query, body: null };
}

/** A POST of `path` with a JSON `body`. */
export function postEndpoint(
  path: string,
  body: string | null = null,
): Endpoint {
  return { method: "POST", path, query: [], body };
}

interface Binding {
  readonly token: AccessToken;
  readonly address: ServerAddress;
  readonly serverId: ServerId;
}

function failed<T>(error: MediaServerError): ServerResult<T> {
  return failure(error);
}

/** The URL for `endpoint`, or null when a path segment is empty, `.` or `..`: those climb out of the subpath. */
function urlFor(address: ServerAddress, endpoint: Endpoint): string | null {
  const segments = endpoint.path.split("/");
  if (segments.some((s) => s === "" || s === "." || s === "..")) return null;
  const path = segments.map((segment) => encodeURIComponent(segment)).join("/");
  const query = (endpoint.query ?? [])
    .map(
      ([name, value]) =>
        `${encodeURIComponent(name)}=${encodeURIComponent(value)}`,
    )
    .join("&");
  return `${serverAddressBaseUrl(address)}/${path}${query === "" ? "" : `?${query}`}`;
}

/**
 * The one choke point every credential- or token-bearing call goes through (R1, R7), a port of `Transport.kt` and
 * `AuthorizedCall.kt`. Before a token is sent it checks, in order: the cleartext gate for the session's own address and
 * acknowledgement, and that the server answering at that address is the one that issued the token (a probe, once per
 * session per run; sessions this client issued or resumed are already bound). A mismatch is `ServerMismatch` and
 * nothing carrying the token has been sent. A 3xx is `Redirected` and a 401 on a token call is `SessionExpired`.
 *
 * It is built only on a transport that says it refuses redirects ([RawTransport.refusesRedirects]), which only a device
 * test can establish. On any other transport a credential or token would be sent to wherever a redirect points.
 */
export class ApiClient {
  private readonly bound: Binding[] = [];

  constructor(
    private readonly transport: RawTransport,
    private readonly probe: Probe,
    private readonly deviceIds: DeviceIdProvider,
    private readonly identity: ClientIdentity,
    private readonly timeoutMs: number = DEFAULT_TIMEOUT_MS,
  ) {
    if (transport.refusesRedirects !== true) {
      throw new Error(
        "Credentials need a transport that has been shown to refuse redirects on the device",
      );
    }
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

  /** Whether `session` may carry its token right now, decided without sending anything. */
  isCleared(session: Session): boolean {
    return (
      checkCleartext(session.address, session.acknowledgement) === null &&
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
    return this.send(address, endpoint, null);
  }

  /** Sends `endpoint` with `session`'s token, once the gate and the binding allow it. */
  async sendAuthorized(
    session: Session,
    endpoint: Endpoint,
  ): Promise<ServerResult<string>> {
    const gate = checkCleartext(session.address, session.acknowledgement);
    const blocked: MediaServerError | null =
      gate !== null
        ? { kind: "CleartextNotConfirmed", causes: [] }
        : await this.ensureBound(session);
    if (blocked !== null) return failed(blocked);
    const answer = await this.send(session.address, endpoint, session.token);
    if (answer.kind === "failure" && answer.error.kind === "SessionExpired") {
      this.forget(session);
    }
    return answer;
  }

  private isBoundExactly(session: Session): boolean {
    return this.bound.some(
      (held) =>
        held.token.equals(session.token) &&
        serverAddressesEqual(held.address, session.address) &&
        held.serverId.value === session.server.id.value,
    );
  }

  private async ensureBound(
    session: Session,
  ): Promise<MediaServerError | null> {
    if (this.isBoundExactly(session)) return null;
    // A token is bound to the one server that issued it; it is never re-bound to another address.
    if (this.bound.some((held) => held.token.equals(session.token))) {
      return { kind: "ServerMismatch", causes: [] };
    }
    const answer = await this.probe.probe(session.address);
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

  private async send(
    address: ServerAddress,
    endpoint: Endpoint,
    token: AccessToken | null,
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
      });
    } catch {
      // A provider or transport that throws: its message could hold a URL or a value, so none is kept.
      return failed({ kind: "Unknown", causes: [] });
    }
    switch (answer.kind) {
      case "failure":
        return failed(mapTransportFailure(answer.why));
      case "tooLarge":
        return failed({ kind: "ServerError", causes: [] });
      case "response":
        if (answer.status >= REDIRECT_MIN && answer.status <= REDIRECT_MAX) {
          return failed({ kind: "Redirected", causes: [] });
        }
        if (answer.status < 200 || answer.status > 299) {
          return failed(fromStatus(answer.status, token !== null));
        }
        return ok(answer.body);
    }
  }
}
