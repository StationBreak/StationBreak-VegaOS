// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  acknowledgementMatches,
  bindsTo,
  checkCleartext,
  failure,
  flatMap,
  map,
  ok,
  type CleartextAcknowledgement,
  type ResolvedServer,
  type ServerAddress,
  type ServerResult,
  type Session,
  type SignInRequest,
  type StoredSession,
  Session as SessionClass,
} from "@stationbreak/core";

import {
  getEndpoint,
  passwordSignInEndpoint,
  postEndpoint,
  type ApiClient,
} from "./apiClient";
import type { Probe } from "./probe";
import { decodeUserMe, decodeAuthResult, passwordBody } from "./wire";

/**
 * Password sign-in, resuming a stored session and signing out, a port of `Authenticator.kt`. Credentials go only to the
 * address a credential-free probe ended at, after the cleartext gate.
 */
export class Authenticator {
  constructor(
    private readonly probe: Probe,
    private readonly api: ApiClient,
  ) {}

  /** Gate, then probe. Nothing is sent to an address that needs confirmation and has none. */
  reach(
    address: ServerAddress,
    acknowledgement: CleartextAcknowledgement | null,
  ): Promise<ServerResult<ResolvedServer>> {
    const blocked = checkCleartext(address, acknowledgement);
    if (blocked !== null) {
      return Promise.resolve(
        failure({ kind: "CleartextNotConfirmed", causes: [] }),
      );
    }
    return this.probe.probe(address);
  }

  async signIn(request: SignInRequest): Promise<ServerResult<Session>> {
    try {
      const body = passwordBody(request.username, request.password);
      if (body === null) return failure({ kind: "Unknown", causes: [] });
      // Before anything is sent, not even the probe: this transport may be unable to carry a password at all.
      if (!this.api.signInAllowed(request.address, "password")) {
        return failure({ kind: "TransportUnsafe", causes: [] });
      }
      const reached = await this.reach(
        request.address,
        request.acknowledgement,
      );
      if (reached.kind === "failure") return reached;
      const resolved = reached.value;
      // The probe may have adopted a redirect: the password goes only where the gate also allows.
      if (checkCleartext(resolved.address, request.acknowledgement) !== null) {
        return failure({ kind: "CleartextNotConfirmed", causes: [] });
      }
      const answer = await this.api.sendUnbound(
        resolved.address,
        passwordSignInEndpoint(body),
      );
      return flatMap(answer, (text) =>
        this.sessionFrom(text, resolved, request.acknowledgement),
      );
    } finally {
      request.password.fill(0);
    }
  }

  async resume(stored: StoredSession): Promise<ServerResult<Session>> {
    // Before the probe and before any binding is recorded: this transport may be unable to carry a token at all.
    if (!this.api.tokenCallAllowed(stored.address)) {
      return failure({ kind: "TransportUnsafe", causes: [] });
    }
    const reached = await this.reach(stored.address, stored.acknowledgement);
    if (reached.kind === "failure") return reached;
    const resolved = reached.value;
    if (
      resolved.server.id.value !== stored.serverId.value ||
      !bindsTo(resolved.address, stored.address)
    ) {
      return failure({ kind: "ServerMismatch", causes: [] });
    }
    const ack =
      stored.acknowledgement !== null &&
      acknowledgementMatches(stored.acknowledgement, resolved.address)
        ? stored.acknowledgement
        : null;
    const unchecked = new SessionClass(
      stored.userId,
      stored.token,
      resolved.server,
      resolved.address,
      ack,
      false,
    );
    this.api.remember(unchecked);
    const answer = await this.api.sendAuthorized(
      unchecked,
      getEndpoint("Users/Me"),
    );
    const me = flatMap(answer, decodeUserMe);
    // The binding was recorded only so `Users/Me` could carry the token: a token the server did not confirm, for
    // whatever reason, is no longer cleared. This forget is unguarded, unlike the app's `forgetUnheld`: the client binds
    // by token, so a superseded duplicate resume of the same token that fails here also unbinds a live session with
    // that token. Accepted: the live session's next token call probes the server again (one extra check) and then
    // works; it never fails because of it (pinned in authenticator.test.ts).
    if (me.kind !== "ok") {
      this.api.forget(unchecked);
      return me;
    }
    if (me.value.id !== stored.userId.value) {
      this.api.forget(unchecked);
      return failure({ kind: "ServerMismatch", causes: [] });
    }
    return map(
      me,
      ({ isAdministrator }) =>
        new SessionClass(
          stored.userId,
          stored.token,
          resolved.server,
          resolved.address,
          ack,
          isAdministrator,
        ),
    );
  }

  /** Asks the server to forget `session`'s token. The client forgets it either way. */
  async revoke(session: Session): Promise<ServerResult<void>> {
    const answer = await this.api.sendAuthorized(
      session,
      postEndpoint("Sessions/Logout"),
    );
    this.api.forget(session);
    return map(answer, () => undefined);
  }

  sessionFrom(
    text: string,
    resolved: ResolvedServer,
    acknowledgement: CleartextAcknowledgement | null,
  ): ServerResult<Session> {
    const decoded = decodeAuthResult(text);
    if (decoded.kind === "failure") return decoded;
    const auth = decoded.value;
    if (auth.serverId.value !== resolved.server.id.value) {
      return failure({ kind: "ServerMismatch", causes: [] });
    }
    const session = new SessionClass(
      auth.userId,
      auth.accessToken,
      resolved.server,
      resolved.address,
      acknowledgement !== null &&
        acknowledgementMatches(acknowledgement, resolved.address)
        ? acknowledgement
        : null,
      auth.isAdministrator,
    );
    this.api.remember(session);
    return ok(session);
  }
}
