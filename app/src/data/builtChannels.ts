// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  createLineup,
  isViewerMade,
  type Lineup,
  type LineupChannel,
} from "@stationbreak/core";

/**
 * The viewer's own channels of one account as the channel builder last left them, shared by every run and source over the
 * same store, so a plan made before a build cannot undo it. Nothing is held until the first build.
 */
export class BuiltChannels {
  /** Counts the builds: a plan that started from an older count does not hold the last one. */
  version = 0;
  private channels: readonly LineupChannel[] | null = null;

  /** `lineup` with the viewer's own channels replaced by the ones held; as it is when nothing is held. */
  onto(lineup: Lineup): Lineup {
    const held = this.channels;
    if (held === null) return lineup;
    const ids = new Set(held.map((c) => c.id.value));
    return createLineup({
      ...lineup,
      channels: [
        ...lineup.channels.filter(
          (c) => !isViewerMade(c) && !ids.has(c.id.value),
        ),
        ...held,
      ],
    });
  }

  /** False when `lineup` lacks a held channel. */
  allIn(lineup: Lineup): boolean {
    const ids = new Set(lineup.channels.map((c) => c.id.value));
    return (this.channels ?? []).every((c) => ids.has(c.id.value));
  }

  /** The held channels, or those of `lineup` when nothing is held. */
  of(lineup: Lineup): readonly LineupChannel[] {
    return this.channels ?? lineup.channels.filter(isViewerMade);
  }

  /** Holds a build's channels from now, and gives them back up if `store` cannot store `lineup`. */
  async build(lineup: Lineup, store: () => Promise<boolean>): Promise<boolean> {
    const before = this.channels;
    this.channels = lineup.channels.filter(isViewerMade);
    this.version += 1;
    if (await store()) return true;
    this.channels = before;
    this.version += 1;
    return false;
  }

  /** A later plan was stored: what is held follows it. */
  stored(lineup: Lineup): void {
    if (this.channels !== null) {
      this.channels = lineup.channels.filter(isViewerMade);
    }
  }
}

const accounts = new WeakMap<object, Map<string, BuiltChannels>>();

/** The one `BuiltChannels` of an account in `store`. */
export function builtChannelsOf(
  store: object,
  server: string,
  user: string,
): BuiltChannels {
  const byAccount = accounts.get(store) ?? new Map<string, BuiltChannels>();
  accounts.set(store, byAccount);
  const key = `${server}.${user}`;
  const built = byAccount.get(key) ?? new BuiltChannels();
  byAccount.set(key, built);
  return built;
}
