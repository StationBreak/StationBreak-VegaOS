import { ratingRank } from "@stationbreak/core";
import { dayOf, FULL } from "./liveFixtures";
import {
  decodeSaved,
  encodeSaved,
  lastChannelKey,
  openChannelFor,
} from "./lastChannelCodec";
import { firstChannel, flipEntries, flipOrder } from "./onAir";

const SERVER = "0123456789abcdef0123456789abcdef";
const USER = "fedcba9876543210fedcba9876543210";

describe("what is kept: the last channel's id and its number, nothing else (Fire's FileLastChannelStore)", () => {
  it("is one record per server and user, under a key of the two planner ids", () => {
    expect(lastChannelKey(SERVER, USER)).toBe(
      `stationbreak.lastchannel.v1.${SERVER}.${USER}`,
    );
    expect(lastChannelKey("not-an-id", USER)).toBeNull();
    expect(lastChannelKey(SERVER, "")).toBeNull();
  });

  it("writes the id, then on a second line the number; the id alone when there is no number", () => {
    expect(encodeSaved({ id: "ch-12", number: 12 })).toBe("ch-12\n12");
    expect(encodeSaved({ id: "ch-12", number: null })).toBe("ch-12");
  });

  it("reads them back; a blank or implausibly long id, or no text, is no saved channel", () => {
    expect(decodeSaved("ch-12\n12")).toEqual({ id: "ch-12", number: 12 });
    expect(decodeSaved("ch-12")).toEqual({ id: "ch-12", number: null });
    expect(decodeSaved("  ch-12  \n 7 ")).toEqual({ id: "ch-12", number: 7 });
    expect(decodeSaved(null)).toBeNull();
    expect(decodeSaved("")).toBeNull();
    expect(decodeSaved("   \n5")).toBeNull();
    expect(decodeSaved("x".repeat(257))).toBeNull();
    expect(decodeSaved("x".repeat(256))).toEqual({
      id: "x".repeat(256),
      number: null,
    });
  });

  it("a number that is not a whole non-negative number reads as no number, the id still counts", () => {
    for (const text of [
      "ch-1\nabc",
      "ch-1\n-3",
      "ch-1\n1.5",
      "ch-1\n",
      "ch-1\n99999999999999999999",
    ]) {
      expect(decodeSaved(text)).toEqual({ id: "ch-1", number: null });
    }
  });
});

describe("where the screen opens (Fire's choose: the saved channel, else its neighbour by number, else the first)", () => {
  const days = [dayOf(2, FULL), dayOf(5, FULL), dayOf(9, FULL)];

  it("is the first channel when nothing was saved", () => {
    expect(openChannelFor(days, null)).toBe(2);
  });

  it("with nothing saved, is the lowest PG channel, else the lowest below PG, else the lowest (Fire #375)", () => {
    const rated = (number: number, rating: string | null) => ({
      ...dayOf(number, FULL),
      ceilingRank: rating === null ? null : ratingRank(rating),
    });
    const [tots, teen, pg] = [rated(2, "G"), rated(3, "PG-13"), rated(5, "PG")];
    expect(openChannelFor([tots, teen, pg, rated(9, "PG")], null)).toBe(5);
    expect(openChannelFor([teen, rated(5, "G")], null)).toBe(5);
    expect(openChannelFor([teen, rated(5, null)], null)).toBe(3);
  });

  it("is the saved channel while it is in the lineup", () => {
    expect(openChannelFor(days, { id: "ch-5", number: 5 })).toBe(5);
  });

  it("finds it by id, not by its saved number: a renumbered channel is still the one", () => {
    expect(openChannelFor(days, { id: "ch-9", number: 3 })).toBe(9);
  });

  it("a saved channel that has left lands on the next higher number, by the saved number (#562)", () => {
    expect(openChannelFor(days, { id: "ch-4", number: 4 })).toBe(5);
  });

  it("with none higher, the next lower", () => {
    expect(openChannelFor(days, { id: "ch-12", number: 12 })).toBe(9);
  });

  it("a gone channel the lineup still lists (switched off, hidden) is placed by the number the lineup has, not the saved one", () => {
    const withHidden = [
      dayOf(2, FULL),
      dayOf(7, FULL, "NoMatches"),
      dayOf(9, FULL),
    ];
    expect(openChannelFor(withHidden, { id: "ch-7", number: 1 })).toBe(9);
  });

  it("a gone channel with no saved number lands on the first", () => {
    expect(openChannelFor(days, { id: "ch-4", number: null })).toBe(2);
  });

  it("with Family Mode on, a saved channel it can't open goes to the first, with no neighbour (Fire #789)", () => {
    expect(openChannelFor(days, { id: "ch-4", number: 4 }, true)).toBe(2);
    expect(openChannelFor(days, { id: "ch-9", number: 9 }, true)).toBe(9);
  });

  it("is null when no channel can be flipped to", () => {
    expect(openChannelFor([dayOf(4, FULL, "NoMatches")], null)).toBeNull();
    expect(openChannelFor([], { id: "ch-4", number: 4 })).toBeNull();
  });
});

describe("the opening rule and the flip rule cannot disagree (one list of flippable channels)", () => {
  const days = [
    dayOf(9, FULL),
    dayOf(2, FULL),
    dayOf(5, FULL, "NoMatches"),
    dayOf(null, FULL),
    dayOf(7, FULL),
  ];

  it("flipOrder is the numbers of the flippable entries, and the first one is the first channel", () => {
    expect(flipEntries(days).map((e) => e.number)).toEqual([
      ...flipOrder(days),
    ]);
    expect(flipOrder(days)).toEqual([2, 7, 9]);
    expect(openChannelFor(days, null)).toBe(firstChannel(days));
  });

  it("every flippable channel is where the saved channel opens, and no hidden or numberless one is", () => {
    for (const entry of flipEntries(days)) {
      expect(openChannelFor(days, { id: entry.id, number: null })).toBe(
        entry.number,
      );
    }
    expect(openChannelFor(days, { id: "ch-5", number: 5 })).toBe(7);
  });
});
