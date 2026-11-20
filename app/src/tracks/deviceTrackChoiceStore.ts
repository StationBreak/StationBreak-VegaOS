// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  LanguageCodes,
  MAX_VERSIONS,
  VersionMemory,
  itemId,
  mediaSourceId,
  trackPreferences,
  type ItemId,
  type LibraryAccount,
  type MediaSourceId,
  type SubtitlePreference,
  type TrackChoiceStore,
  type TrackPreferences,
} from "@stationbreak/core";
import { plannerKey } from "../channels/choicesStore";
import { DEVICE_STORE, type KeyValueStore } from "../storage/deviceStore";

// The TrackChoiceStore (core's port, design doc B2.5) on the device: the platform's unencrypted key-value store, one
// JSON record per signed-in user (the planner-id key rule of choicesStore.ts). It holds languages and IDs the viewer
// chose, never a token, and nothing in it is sent to the server. Sign-out leaves it. Faults come back as an empty
// record or false, never as an exception, and the store logs nothing.
//
// A read keeps whatever part of a record is sound: a bad audio language, subtitle choice or version entry is dropped on
// its own and the rest is read. A save reads the record first and writes nothing when that read faults, so a failed
// read cannot wipe what was stored.

const KEY_PREFIX = "stationbreak.tracks.v1.";

/** The only version written and read. */
const ENCODED_VERSION = 1;

/** A stored text longer than this is not read. MAX_VERSIONS entries of two longest IDs come to about 53 000. */
const MAX_ENCODED_CHARS = 65536;

// An item or version ID as the model allows it, at most 128 characters.
const ID_SHAPE = /^[A-Za-z0-9_-]{1,128}$/;

interface StoredRecord {
  readonly preferences: TrackPreferences;
  readonly versions: VersionMemory;
}

const EMPTY: StoredRecord = {
  preferences: trackPreferences(),
  versions: new VersionMemory(),
};

// A language is kept only in the form LanguageCodes.canonical gives: it is server text, and nothing else is a language.
function isLanguage(value: unknown): value is string {
  return typeof value === "string" && LanguageCodes.canonical(value) === value;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function hasExactKeys(value: Record<string, unknown>, keys: string[]): boolean {
  const own = Object.keys(value);
  return own.length === keys.length && keys.every((key) => own.includes(key));
}

function subtitlesOf(value: unknown): SubtitlePreference | null {
  if (!isPlainRecord(value)) return null;
  if (value["kind"] === "off" && hasExactKeys(value, ["kind"])) {
    return { kind: "off" };
  }
  if (
    value["kind"] === "on" &&
    hasExactKeys(value, ["kind", "language", "hearingImpaired"]) &&
    isLanguage(value["language"]) &&
    typeof value["hearingImpaired"] === "boolean"
  ) {
    return {
      kind: "on",
      language: value["language"],
      hearingImpaired: value["hearingImpaired"],
    };
  }
  return null;
}

function versionOf(value: unknown): [ItemId, MediaSourceId] | null {
  if (!Array.isArray(value) || value.length !== 2) return null;
  const [item, source] = value as unknown[];
  if (typeof item !== "string" || typeof source !== "string") return null;
  if (!ID_SHAPE.test(item) || !ID_SHAPE.test(source)) return null;
  return [itemId(item), mediaSourceId(source)];
}

/** The record `text` holds, with every unsound part left out; an empty record for anything unreadable. Never throws. */
function decodeRecord(text: string | null): StoredRecord {
  if (typeof text !== "string" || text.length > MAX_ENCODED_CHARS) {
    return EMPTY;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    return EMPTY;
  }
  if (!isPlainRecord(parsed) || parsed["version"] !== ENCODED_VERSION) {
    return EMPTY;
  }
  const audio = parsed["audio"];
  let versions = new VersionMemory();
  const entries: unknown = parsed["versions"];
  if (Array.isArray(entries)) {
    for (const entry of entries.slice(-MAX_VERSIONS)) {
      const version = versionOf(entry);
      if (version !== null) versions = versions.with(...version);
    }
  }
  return {
    preferences: trackPreferences(
      isLanguage(audio) ? audio : null,
      subtitlesOf(parsed["subtitles"]),
    ),
    versions,
  };
}

function encodeRecord(record: StoredRecord): string {
  return JSON.stringify({
    version: ENCODED_VERSION,
    audio: record.preferences.audioLanguage,
    subtitles: record.preferences.subtitles,
    versions: record.versions.entries.map(([item, source]) => [
      item.value,
      source.value,
    ]),
  });
}

function keyOf(account: LibraryAccount): string | null {
  return plannerKey(KEY_PREFIX, account.server.value, account.user.value);
}

/** The viewer's track choices for each account, kept through a key-value store. */
export class DeviceTrackChoiceStore implements TrackChoiceStore {
  // One writer at a time: a save is a read then a write, and two at once would lose one of them.
  private tail: Promise<unknown> = Promise.resolve();

  constructor(private readonly store: KeyValueStore = DEVICE_STORE) {}

  async preferences(account: LibraryAccount): Promise<TrackPreferences> {
    return (await this.read(account)).preferences;
  }

  saveAudioLanguage(
    account: LibraryAccount,
    language: string | null,
  ): Promise<boolean> {
    if (language !== null && !isLanguage(language))
      return Promise.resolve(false);
    return this.update(account, (record) => ({
      ...record,
      preferences: trackPreferences(language, record.preferences.subtitles),
    }));
  }

  saveSubtitles(
    account: LibraryAccount,
    choice: SubtitlePreference | null,
  ): Promise<boolean> {
    // What is stored is what a read would keep: the same check, so a save never says true for a choice a read drops.
    const sound = choice === null ? null : subtitlesOf(choice);
    if (choice !== null && sound === null) return Promise.resolve(false);
    return this.update(account, (record) => ({
      ...record,
      preferences: trackPreferences(record.preferences.audioLanguage, sound),
    }));
  }

  async version(
    account: LibraryAccount,
    item: ItemId,
  ): Promise<MediaSourceId | null> {
    return (await this.read(account)).versions.get(item);
  }

  saveVersion(
    account: LibraryAccount,
    item: ItemId,
    source: MediaSourceId,
  ): Promise<boolean> {
    if (!ID_SHAPE.test(item.value) || !ID_SHAPE.test(source.value)) {
      return Promise.resolve(false);
    }
    return this.update(account, (record) => ({
      ...record,
      versions: record.versions.with(item, source),
    }));
  }

  // The stored record, or an empty one when there is none, it cannot be read or it does not decode. Never throws.
  private async read(account: LibraryAccount): Promise<StoredRecord> {
    const key = keyOf(account);
    if (key === null) return EMPTY;
    try {
      return decodeRecord(await this.store.getItem(key));
    } catch {
      return EMPTY;
    }
  }

  private update(
    account: LibraryAccount,
    change: (record: StoredRecord) => StoredRecord,
  ): Promise<boolean> {
    const key = keyOf(account);
    if (key === null) return Promise.resolve(false);
    const saved = this.tail.then(async () => {
      try {
        const current = decodeRecord(await this.store.getItem(key));
        await this.store.setItem(key, encodeRecord(change(current)));
        return true;
      } catch {
        return false;
      }
    });
    this.tail = saved;
    return saved;
  }
}
