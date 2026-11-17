// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { LibraryAccount } from "../model/libraryAccount";
import type { ItemId, MediaSourceId } from "../model/ids";

/** Whether the viewer wants subtitles, and in which language. */
export type SubtitlePreference =
  | { readonly kind: "off" }
  | {
      readonly kind: "on";
      readonly language: string;
      readonly hearingImpaired: boolean;
    };

/** The viewer turned subtitles off. */
export const SUBTITLES_OFF: SubtitlePreference = { kind: "off" };

/**
 * The viewer wants subtitles in [language] (a canonical code), and [hearingImpaired] says the track they chose was
 * an SDH one: the next programme then prefers an SDH track in that language and falls back to a plain one.
 */
export function subtitlesOn(
  language: string,
  hearingImpaired = false,
): SubtitlePreference {
  return { kind: "on", language, hearingImpaired };
}

/**
 * What carries from one programme to the next: the audio [audioLanguage] and the [subtitles] choice, both null until
 * the viewer has chosen (then the server's defaults apply). Languages are canonical codes.
 */
export interface TrackPreferences {
  readonly audioLanguage: string | null;
  readonly subtitles: SubtitlePreference | null;
}

/** A [TrackPreferences] from its two parts, both null by default. */
export function trackPreferences(
  audioLanguage: string | null = null,
  subtitles: SubtitlePreference | null = null,
): TrackPreferences {
  return { audioLanguage, subtitles };
}

/** How many items' versions are remembered: the most recently chosen ones. */
export const MAX_VERSIONS = 200;

/**
 * What a viewer chose while watching, kept on this device, one record per [LibraryAccount] (design doc B2.5). It is
 * **never written back to Jellyfin**: that would change the viewer's other apps. Audio and subtitle choices are kept
 * as a language (and subtitles on or off), not as a track, because a track means nothing on the next programme; a
 * version is kept per item, the most recent [MAX_VERSIONS] of them. Faults are `null` and `false`, never exceptions,
 * and nothing is logged.
 */
export interface TrackChoiceStore {
  /** The account's carried preferences; empty when none are saved or the saved record can't be read. */
  preferences(account: LibraryAccount): Promise<TrackPreferences>;

  /**
   * Remembers [language] as the audio language to carry, replacing any earlier one; null clears it (a track with no
   * language leaves nothing to carry). False when it could not be stored.
   */
  saveAudioLanguage(
    account: LibraryAccount,
    language: string | null,
  ): Promise<boolean>;

  /**
   * Remembers the subtitle choice, replacing any earlier one; null clears it, so the server's default decides again
   * (the way back from "Off" or a language). False when it could not be stored.
   */
  saveSubtitles(
    account: LibraryAccount,
    choice: SubtitlePreference | null,
  ): Promise<boolean>;

  /** The version the account last chose for [item], or null when none is remembered. */
  version(account: LibraryAccount, item: ItemId): Promise<MediaSourceId | null>;

  /** Remembers [source] as [item]'s version, replacing any earlier one. False when it could not be stored. */
  saveVersion(
    account: LibraryAccount,
    item: ItemId,
    source: MediaSourceId,
  ): Promise<boolean>;
}

/**
 * The remembered versions as an ordered list, oldest first, for a store to keep. [with] puts an item at the recent end
 * (replacing its earlier entry) and drops the oldest beyond [MAX_VERSIONS].
 */
export class VersionMemory {
  readonly entries: readonly (readonly [ItemId, MediaSourceId])[];

  constructor(entries: readonly (readonly [ItemId, MediaSourceId])[] = []) {
    this.entries = entries;
  }

  /** The version remembered for [item], or null: the last entry whose item matches. */
  get(item: ItemId): MediaSourceId | null {
    for (let i = this.entries.length - 1; i >= 0; i--) {
      const [rememberedItem, source] = this.entries[i];
      if (rememberedItem.value === item.value) return source;
    }
    return null;
  }

  /** This memory with [item] moved to the recent end as [source], dropping the oldest beyond [MAX_VERSIONS]. */
  with(item: ItemId, source: MediaSourceId): VersionMemory {
    const others = this.entries.filter(
      ([rememberedItem]) => rememberedItem.value !== item.value,
    );
    const combined: (readonly [ItemId, MediaSourceId])[] = [
      ...others,
      [item, source],
    ];
    return new VersionMemory(combined.slice(-MAX_VERSIONS));
  }
}
