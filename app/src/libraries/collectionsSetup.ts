// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { StoredLineups } from "../data/serverSource";
import { plannerId } from "../data/snapshotBuilder";

// Where the "Use my collections" switch starts (Fire `LibrariesViewModel.listed`: `household.useMyCollections(account)` and
// `atSetup.lineupFinalised(account)`). The choice is kept in the account's stored lineup, as in Fire (`Lineup.useMyCollections`),
// so there is no second copy of it. Nothing is logged.

export interface CollectionsStart {
  /** The switch's stored value; on when the account has no lineup (the default). */
  readonly on: boolean;
  /** The account already has a finalised lineup (a re-onboarding): a change to the switch waits for tomorrow. */
  readonly finalised: boolean;
}

export const COLLECTIONS_DEFAULT: CollectionsStart = {
  on: true,
  finalised: false,
};

/** The switch's start for `server`'s `user` (Jellyfin ids): from the stored lineup; the default when there is none or it cannot be read. */
export async function collectionsStartOf(
  lineups: Pick<StoredLineups, "start"> | null,
  server: string,
  user: string,
): Promise<CollectionsStart> {
  const s = plannerId(server);
  const u = plannerId(user);
  if (lineups === null || s === null || u === null) return COLLECTIONS_DEFAULT;
  try {
    const { lineup } = await lineups.start(s, u);
    return lineup === null
      ? COLLECTIONS_DEFAULT
      : { on: lineup.useMyCollections, finalised: lineup.finalised };
  } catch {
    return COLLECTIONS_DEFAULT;
  }
}
