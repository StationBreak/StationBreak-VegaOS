// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { ItemId, MediaSourceId } from "../model/ids";
import type { LibraryAccount } from "../model/libraryAccount";
import {
  VersionMemory,
  trackPreferences,
  type SubtitlePreference,
  type TrackChoiceStore,
  type TrackPreferences,
} from "../tracks/trackChoiceStore";

/** The map key for [account]: its server's and user's id values, kept apart by a separator no id can hold. */
function accountKey(account: LibraryAccount): string {
  return `${account.server.value}\u0000${account.user.value}`;
}

/** A [TrackChoiceStore] in memory for tests. It can be told to fail a save, and never throws for a fault. */
export class InMemoryTrackChoiceStore implements TrackChoiceStore {
  private readonly preferenceRecords = new Map<string, TrackPreferences>();

  private readonly versionRecords = new Map<string, VersionMemory>();

  /** When true, every save says false and stores nothing. */
  failSave = false;

  async preferences(account: LibraryAccount): Promise<TrackPreferences> {
    return (
      this.preferenceRecords.get(accountKey(account)) ?? trackPreferences()
    );
  }

  async saveAudioLanguage(
    account: LibraryAccount,
    language: string | null,
  ): Promise<boolean> {
    return this.save(() => {
      const key = accountKey(account);
      const current = this.preferenceRecords.get(key) ?? trackPreferences();
      this.preferenceRecords.set(
        key,
        trackPreferences(language, current.subtitles),
      );
    });
  }

  async saveSubtitles(
    account: LibraryAccount,
    choice: SubtitlePreference | null,
  ): Promise<boolean> {
    return this.save(() => {
      const key = accountKey(account);
      const current = this.preferenceRecords.get(key) ?? trackPreferences();
      this.preferenceRecords.set(
        key,
        trackPreferences(current.audioLanguage, choice),
      );
    });
  }

  async version(
    account: LibraryAccount,
    item: ItemId,
  ): Promise<MediaSourceId | null> {
    const memory = this.versionRecords.get(accountKey(account));
    return memory !== undefined ? memory.get(item) : null;
  }

  async saveVersion(
    account: LibraryAccount,
    item: ItemId,
    source: MediaSourceId,
  ): Promise<boolean> {
    return this.save(() => {
      const key = accountKey(account);
      const memory = this.versionRecords.get(key) ?? new VersionMemory();
      this.versionRecords.set(key, memory.with(item, source));
    });
  }

  private save(write: () => void): boolean {
    if (this.failSave) return false;
    write();
    return true;
  }
}
