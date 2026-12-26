// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { ChannelDraft, KeptItem } from "@stationbreak/core";
import { keptInForce } from "@stationbreak/core/src/builder/channelDraft";
import { keptFromText, keptShown, keptText } from "./keptSettings";

const KEPT: readonly KeptItem[] = [
  { kind: "order", mode: "chronological" },
  { kind: "years", from: 1980, to: 1989 },
  { kind: "studioSource", name: "Synthetic" },
  { kind: "studioExclusion", name: "Other" },
  { kind: "blockLength", n: 2 },
  { kind: "noCaps" },
  { kind: "epochHours", hours: 6 },
  { kind: "backToBackOff" },
  { kind: "filler" },
  { kind: "otherSettings" },
];

describe("the kept settings", () => {
  it("are the ones core holds in force, whatever the viewer has chosen", () => {
    for (const kept of [KEPT, KEPT.slice(1), []]) {
      for (const order of [null, "shuffle", "rotation", "inOrder"] as const) {
        for (const seriesCap of [null, 3]) {
          for (const filmCap of [null, 1]) {
            const draft = { kept, order, seriesCap, filmCap } as ChannelDraft;
            expect(keptShown(draft)).toEqual(keptInForce(draft));
          }
        }
      }
    }
  });

  it("are worded as Fire words them", () => {
    expect(KEPT.map(keptText)).toEqual([
      "Order: by air date",
      "Years 1980 to 1989, as a source",
      "Studio Synthetic, as a source",
      "Studio Other, left out",
      "2 in a row",
      "No limit on episodes in a row",
      "Day cut into 6-hour blocks",
      "Back to back is off",
      "Filler",
      "Other settings",
    ]);
    expect(keptFromText("Synthetic channel")).toBe(
      "Kept from Synthetic channel",
    );
    expect(keptFromText(undefined)).toBe(
      "Kept from the channel this was copied from",
    );
  });
});
