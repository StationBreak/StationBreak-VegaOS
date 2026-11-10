// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { concealClass, concealFields } from "./concealed";
import type { ServerId, UserId } from "./ids";
import type { AccessToken } from "./secrets";
import {
  serverAddressToString,
  type CleartextAcknowledgement,
  type ServerAddress,
} from "./serverAddress";
import type { ServerInfo } from "./serverInfo";

/**
 * A signed-in user on one server. It carries the [address] it was issued for and its [acknowledgement], so every
 * token-bearing call can run the cleartext gate without asking anyone else. `toString` and `toJSON` show neither the
 * token nor the host.
 */
export class Session {
  readonly userId: UserId;
  readonly token: AccessToken;
  readonly server: ServerInfo;
  readonly address: ServerAddress;
  readonly acknowledgement: CleartextAcknowledgement | null;
  readonly isAdministrator: boolean;

  constructor(
    userId: UserId,
    token: AccessToken,
    server: ServerInfo,
    address: ServerAddress,
    acknowledgement: CleartextAcknowledgement | null,
    isAdministrator: boolean,
  ) {
    this.userId = userId;
    this.token = token;
    this.server = server;
    this.address = address;
    this.acknowledgement = acknowledgement;
    this.isAdministrator = isAdministrator;
    concealFields(this);
  }

  /** What survives a restart: the token and the server it is bound to, without the server's name and the user's name. */
  toStored(): StoredSession {
    return new StoredSession(
      this.userId,
      this.token,
      this.server.id,
      this.address,
      this.acknowledgement,
    );
  }

  toString(): string {
    const shown =
      `isAdministrator=${this.isAdministrator}, ` +
      `address=${serverAddressToString(this.address)}, ` +
      `token=${this.token.toString()}`;
    return `Session(${shown}, user=<redacted>)`;
  }

  toJSON(): string {
    return this.toString();
  }
}

/** A checked [Session] from its six parts (the Kotlin constructor, which has no `require`). */
export function session(
  userId: UserId,
  token: AccessToken,
  server: ServerInfo,
  address: ServerAddress,
  acknowledgement: CleartextAcknowledgement | null,
  isAdministrator: boolean,
): Session {
  return new Session(
    userId,
    token,
    server,
    address,
    acknowledgement,
    isAdministrator,
  );
}

/**
 * What survives a restart: the token and the server it is bound to (`serverId` and `address`). Not the device ID,
 * which has its own key. The server's name and the user's rights are read again after a restore. `toString` and
 * `toJSON` show neither the token nor the host.
 */
export class StoredSession {
  readonly userId: UserId;
  readonly token: AccessToken;
  readonly serverId: ServerId;
  readonly address: ServerAddress;
  readonly acknowledgement: CleartextAcknowledgement | null;

  constructor(
    userId: UserId,
    token: AccessToken,
    serverId: ServerId,
    address: ServerAddress,
    acknowledgement: CleartextAcknowledgement | null,
  ) {
    this.userId = userId;
    this.token = token;
    this.serverId = serverId;
    this.address = address;
    this.acknowledgement = acknowledgement;
    concealFields(this);
  }

  toString(): string {
    return (
      `StoredSession(address=${serverAddressToString(this.address)}, ` +
      `token=${this.token.toString()}, user=<redacted>)`
    );
  }

  toJSON(): string {
    return this.toString();
  }
}

/** A checked [StoredSession] from its five parts (the Kotlin constructor, which has no `require`). */
export function storedSession(
  userId: UserId,
  token: AccessToken,
  serverId: ServerId,
  address: ServerAddress,
  acknowledgement: CleartextAcknowledgement | null,
): StoredSession {
  return new StoredSession(userId, token, serverId, address, acknowledgement);
}

/**
 * A password sign-in. The [password] is a `Uint8Array` so it can be wiped: the adapter zero-fills it when the call
 * ends, whatever the outcome. Hold it no longer than the call. `toString` and `toJSON` show neither the password, nor
 * the user's name, nor the host.
 */
export class SignInRequest {
  readonly address: ServerAddress;
  readonly username: string;
  readonly password: Uint8Array;
  readonly acknowledgement: CleartextAcknowledgement | null;

  constructor(
    address: ServerAddress,
    username: string,
    password: Uint8Array,
    acknowledgement: CleartextAcknowledgement | null,
  ) {
    this.address = address;
    this.username = username;
    this.password = password;
    this.acknowledgement = acknowledgement;
    concealFields(this);
  }

  toString(): string {
    return `SignInRequest(address=${serverAddressToString(this.address)}, username=<redacted>, password=***)`;
  }

  toJSON(): string {
    return this.toString();
  }
}

/** A checked [SignInRequest] from its four parts (the Kotlin constructor, which has no `require`). */
export function signInRequest(
  address: ServerAddress,
  username: string,
  password: Uint8Array,
  acknowledgement: CleartextAcknowledgement | null,
): SignInRequest {
  return new SignInRequest(address, username, password, acknowledgement);
}

// The fields are not enumerable (see concealed.ts); this makes util.inspect print the redacted text as well.
concealClass(Session.prototype);
concealClass(StoredSession.prototype);
concealClass(SignInRequest.prototype);
