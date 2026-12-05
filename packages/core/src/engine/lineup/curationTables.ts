// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  containsMatcher,
  exactMatcher,
  wordMatcher,
  type NameMatcher,
} from "./theme";

/**
 * Name tables the curation reads, frozen under `VERSION_NAME`: a change to either is a new version. Studio and network
 * names are allowed in this file only.
 */
export const CurationTables: {
  readonly VERSION_NAME: string;
  readonly ANIME_STUDIOS: readonly NameMatcher[];
  readonly ADULT_ANIMATION_NETWORKS: readonly NameMatcher[];
} = {
  /** The version name of both tables. Later code (day inputs, the curation digest) refers to this constant. */
  VERSION_NAME: "curation-3",

  /**
   * Studios and networks that mark an animated title as anime. A one-word name is a whole-word match, so a short name
   * does not match inside a longer one; a name of several words is a substring match. "Sunrise" is an exact match (with its
   * legal name): a longer name that starts with it, such as "Sunrise Productions", is another company.
   */
  ANIME_STUDIOS: [
    containsMatcher("Tokyo MX"),
    wordMatcher("AT-X"),
    wordMatcher("Nippon"),
    containsMatcher("Fuji TV"),
    containsMatcher("TV Tokyo"),
    wordMatcher("Aniplex"),
    exactMatcher("Sunrise"),
    exactMatcher("Sunrise Inc."),
    exactMatcher("Sunrise Inc"),
    containsMatcher("Toei Animation"),
    wordMatcher("Madhouse"),
    containsMatcher("Production I.G"),
    wordMatcher("Bones"),
    wordMatcher("MAPPA"),
    containsMatcher("Kyoto Animation"),
    wordMatcher("Tatsunoko"),
    wordMatcher("KADOKAWA"),
    wordMatcher("Crunchyroll"),
    containsMatcher("Studio Ghibli"),
    wordMatcher("Tokuma"),
    wordMatcher("TMS"),
    wordMatcher("Pierrot"),
    containsMatcher("Kinema Citrus"),
    wordMatcher("OLM"),
    wordMatcher("Gonzo"),
    wordMatcher("Shaft"),
    containsMatcher("Wit Studio"),
    containsMatcher("A-1 Pictures"),
    containsMatcher("J.C.Staff"),
    containsMatcher("Studio Bind"),
    wordMatcher("BS11"),
  ],

  /** Networks whose animation is for grown-ups. */
  ADULT_ANIMATION_NETWORKS: [
    containsMatcher("Adult Swim"),
    containsMatcher("Comedy Central"),
    wordMatcher("FX"),
    wordMatcher("FXX"),
    containsMatcher("MTV"),
    containsMatcher("Netflix"),
  ],
};
