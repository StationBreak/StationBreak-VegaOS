// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { KIDS_CAPS, type KidsCap } from "./kidsLockState";

// The viewer's names for Kids Mode and its caps (Fire at 07fbfd66: `feature/guide` strings `guide_settings_kids_mode`,
// `guide_kids_cap_*`, `NumberBand.kt`). A rename only: the code names `KidsCap`, "kids" / "family" / "teen" and their stored values
// stay as they are, as the Fire keeps its own, and the numbers do not change (1 to 33, 66, 99).

/** The cap's word on the screen: Tots (channels 1 to 33), Kids (1 to 66), Teens (1 to 99). */
export const FAMILY_CAP_WORDS: Readonly<Record<KidsCap, string>> =
  Object.freeze({
    kids: "Tots",
    family: "Kids",
    teen: "Teens",
  });

/** The caps, narrowest first, as the cap row shows them. */
export const FAMILY_CAPS: readonly KidsCap[] = KIDS_CAPS;

/** Which channels each cap reaches, as the PIN pad's cap line says it (Fire `guide_kids_cap_*_channels`; the caps are cumulative). */
export const FAMILY_CAP_CHANNELS: Readonly<Record<KidsCap, string>> =
  Object.freeze({
    kids: "Channels 1 to 33.",
    family: "Channels 1 to 66: Tots and Kids.",
    teen: "Channels 1 to 99: Tots, Kids and Teens.",
  });
