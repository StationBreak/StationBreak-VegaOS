// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { ChannelDraft } from "@stationbreak/core";
import { channelId } from "@stationbreak/core";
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

  it("words each other refusal as Fire", () => {
    const draft = { tier: null, number: null };
    const said = (reason: Parameters<typeof refusalLine>[0]) =>
      refusalLine(reason, draft);
    expect(said({ kind: "noFreeNumber" })).toBe(
      "There is no free number for this channel.",
    );
    expect(said({ kind: "lastOn" })).toBe("Keep at least one channel on.");
    expect(said({ kind: "kidsBand" })).toMatch(
      /^Tots channels keep numbers \d+ to \d+, and other channels can't use them\.$/,
    );
    expect(said({ kind: "outsideTierBand", tier: "teens" })).toMatch(
      /^Teens channels keep numbers /,
    );
    expect(said({ kind: "belowBand", needs: "kids" })).toMatch(
      /^Kids channels start at channel /,
    );
    expect(said({ kind: "belowBand", needs: "teens" })).toMatch(
      /^Teens channels start at channel /,
    );
    expect(said({ kind: "belowBand", needs: null })).toMatch(
      /reserved for Family Mode stations/,
    );
    expect(said({ kind: "outOfRange" })).toBe(
      "That number isn't one a channel can have.",
    );
    expect(said({ kind: "unknownChannel" })).toBe("That channel is gone.");
    expect(said({ kind: "notCustom" })).toBe(
      "That channel can't be changed here.",
    );
    expect(said({ kind: "notShuffle" })).toBe(
      "Only a shuffle channel can be reshuffled.",
    );
    expect(
      said({ kind: "numberTaken", holder: { value: "c1" } as never }),
    ).toBe("That number is taken. Choose another.");
    for (const kind of [
      "customLimit",
      "needsPro",
      "optInNotConfirmed",
    ] as const)
      expect(said({ kind })).toBe("Something went wrong. Nothing was changed.");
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

it("names who has a number taken in the meantime (Fire `builder_number_held`)", () => {
  const holder = channelId("custom:abc");
  const lineup = {
    channels: [{ id: holder, nameOverride: "Westerns" }],
  } as unknown as Parameters<typeof refusalLine>[2];
  const said = (number: number | null) =>
    refusalLine(
      { kind: "numberTaken", holder },
      { tier: null, number },
      lineup,
    );
  expect(said(600)).toBe("Channel 600 is Westerns. Choose another number.");
  expect(said(null)).toBe("That number is taken. Choose another.");
});
