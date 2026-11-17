// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { ServerId, UserId } from "./ids";

/** One viewer on one server: the key for anything kept per signed-in user on this device. */
export interface LibraryAccount {
  readonly server: ServerId;
  readonly user: UserId;
}

/** A [LibraryAccount] from its server and user. */
export function libraryAccount(server: ServerId, user: UserId): LibraryAccount {
  return { server, user };
}
