// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { ChannelDraft } from "@stationbreak/core";
import { problemShown, problemText, refusalLine } from "./familyText";

describe("what the builder says of a refused save", () => {
  it("names the tier whose band is full", () => {
    expect(
      refusalLine({ kind: "kidsBandFull" }, { tier: null, number: null }),
    ).toBe("No free Tots number; free one up in Channels");
    expect(
      refusalLine(
        { kind: "tierBandFull", tier: "teens" },
        { tier: null, number: null },
      ),
    ).toBe("No free Teens number; free one up in Channels");
  });
});

describe("what is wrong with a draft (Fire problemText)", () => {
  const none = { tier: null, number: null };

  it("names the band by the cap, or by the number's own", () => {
    expect(
      problemText("tierNumberOutsideBand", { tier: "kids", number: 1 }),
    ).toBe("A Kids channel needs a number from 34 to 66.");
    expect(
      problemText("grownUpNumberInYoungBand", { tier: null, number: 70 }),
    ).toBe("Numbers 67 to 99 are for Teens channels.");
    expect(problemText("kidsNumberOutsideBand", none)).toBe(
      "A Tots channel needs a number from 1 to 33.",
    );
    expect(problemText("grownUpNumberInKidsBand", none)).toBe(
      "Numbers 1 to 33 are for Tots channels.",
    );
    expect(problemText("tooManyGenres", none)).toBe("Too many genres.");
  });

  it("says it on the step where it can be put right, and on the sheet all", () => {
    const draft = {
      sources: [{ kind: "genre", key: "a", label: "a" }],
      leaveOut: [],
      kept: [],
      filters: {
        genres: [],
        yearFrom: 2000,
        yearTo: 1990,
        minMinutes: null,
        maxMinutes: null,
        maxRating: null,
      },
      name: "",
      tier: null,
      number: null,
      numberChosen: false,
      order: "shuffle",
      seriesCap: null,
      filmCap: null,
    } as unknown as ChannelDraft;
    expect(problemShown(draft, "sources")).toBe("The years run backwards.");
    expect(problemShown(draft, "play")).toBeNull();
    expect(problemShown(draft, "name")).toBe("Give the channel a name.");
    expect(problemShown(draft, null)).toBe("The years run backwards.");
  });
});
