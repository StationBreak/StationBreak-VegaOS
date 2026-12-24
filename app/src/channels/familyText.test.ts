// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { refusalLine } from "./familyText";

describe("what the builder says of a refused save", () => {
  it("names the tier whose band is full", () => {
    expect(refusalLine({ kind: "kidsBandFull" })).toBe(
      "No free Tots number; free one up in Channels",
    );
    expect(refusalLine({ kind: "tierBandFull", tier: "teens" })).toBe(
      "No free Teens number; free one up in Channels",
    );
  });
});
