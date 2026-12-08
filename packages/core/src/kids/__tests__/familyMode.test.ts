// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  FAMILY_CAPS,
  FAMILY_CAP_CHANNELS,
  FAMILY_CAP_WORDS,
} from "../familyMode";
import { kidsCapUpTo } from "../kidsLockState";

// Fire at 07fbfd66: the cap words are Tots, Kids, Teens (`guide_kids_cap_*`) for the caps that reach 1 to 33, 66 and 99.
describe("Family Mode's names for the caps", () => {
  it("are Tots, Kids, Teens, narrowest first, for 33, 66 and 99", () => {
    expect(
      FAMILY_CAPS.map((c) => [FAMILY_CAP_WORDS[c], kidsCapUpTo(c)]),
    ).toEqual([
      ["Tots", 33],
      ["Kids", 66],
      ["Teens", 99],
    ]);
  });
});

// Fire's cap lines (`guide_kids_cap_*_channels`): which channels each cap reaches; the caps are cumulative.
describe("the cap lines the PIN pad shows", () => {
  it("say the channels each cap reaches", () => {
    expect(FAMILY_CAPS.map((c) => FAMILY_CAP_CHANNELS[c])).toEqual([
      "Channels 1 to 33.",
      "Channels 1 to 66: Tots and Kids.",
      "Channels 1 to 99: Tots, Kids and Teens.",
    ]);
  });
});
