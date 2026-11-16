// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { channelId } from "@stationbreak/core/src/model/channelId";
import { canonicalId } from "@stationbreak/core/src/model/types";
import {
  channelNumber,
  createLineup,
  createLineupChannel,
  leftoversSource,
  type ChannelState,
  type Lineup,
  type LineupChannel,
} from "@stationbreak/core/src/engine/lineup/lineup";
import {
  MAX_CHOICES,
  MAX_ENCODED_CHARS,
  applyChoices,
  checkChoices,
  choiceFor,
  choicesAfter,
  decodeChoices,
  encodeChoices,
  isChoiceId,
  type ViewerChoice,
  type ViewerChoices,
} from "./viewerChoices";

// Synthetic only: made-up channel IDs, defaults and numbers, never anything from a real library.

const SERVER = canonicalId("0".repeat(32));
const USER = canonicalId("1".repeat(32));

// 2026-11-11T20:00:00Z, a Wednesday evening; the next broadcast day starts six hours later.
const NOW_MS = 1_794_427_200_000n;
const BOUNDARY_MS = NOW_MS + 21_600_000n;

const ONE: ViewerChoice = {
  id: "starter:example-one",
  state: "on",
  numberOverride: null,
  optInConfirmed: true,
};

const TWO: ViewerChoice = {
  id: "starter:example-two",
  state: "userHidden",
  numberOverride: 700,
  optInConfirmed: false,
};

function range(count: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < count; i++) out.push(i);
  return out;
}

/** A planned channel with the core's own constructor; a leftovers source needs no rules to build. */
function channel(input: {
  readonly id: string;
  readonly number: number;
  readonly state?: ChannelState;
  readonly numberOverride?: number | null;
  readonly chosenByViewer?: boolean;
}): LineupChannel {
  return createLineupChannel({
    id: channelId(input.id),
    defaultNumber: input.number,
    numberOverride: input.numberOverride ?? null,
    nameOverride: null,
    state: input.state ?? "on",
    source: leftoversSource({
      recipeKey: `example-${input.number}`,
      maxRating: null,
    }),
    onSinceMs: NOW_MS - 3_600_000n,
    chosenByViewer: input.chosenByViewer ?? true,
  });
}

function lineupOf(channels: readonly LineupChannel[]): Lineup {
  return createLineup({
    serverId: SERVER,
    userId: USER,
    catalogVersion: 3,
    utcOffsetMinutes: 0,
    finalised: true,
    channels,
  });
}

function choice(input: {
  readonly id: string;
  readonly state?: "on" | "userHidden";
  readonly numberOverride?: number | null;
  readonly optInConfirmed?: boolean;
}): ViewerChoice {
  return {
    id: input.id,
    state: input.state ?? "on",
    numberOverride: input.numberOverride ?? null,
    optInConfirmed: input.optInConfirmed ?? false,
  };
}

function stateOf(lineup: Lineup, id: string): ChannelState | null {
  return lineup.channels.find((c) => c.id.value === id)?.state ?? null;
}

function numberOf(lineup: Lineup, id: string): number | null {
  const found = lineup.channels.find((c) => c.id.value === id);
  return found === undefined ? null : channelNumber(found);
}

describe("isChoiceId", () => {
  it("takes the IDs a channel has", () => {
    expect(isChoiceId("starter:example-one")).toBe(true);
    expect(isChoiceId("leftovers:kids")).toBe(true);
    expect(isChoiceId("a")).toBe(true);
    expect(isChoiceId("x".repeat(64))).toBe(true);
  });

  it("refuses anything else", () => {
    expect(isChoiceId("x".repeat(65))).toBe(false);
    expect(isChoiceId("Starter:example")).toBe(false);
    expect(isChoiceId("starter:example one")).toBe(false);
    expect(isChoiceId("starter:example\none")).toBe(false);
    expect(isChoiceId("")).toBe(false);
    expect(isChoiceId(7)).toBe(false);
    expect(isChoiceId(null)).toBe(false);
    expect(isChoiceId(undefined)).toBe(false);
    expect(isChoiceId(["starter:example"])).toBe(false);
  });
});

describe("checkChoices", () => {
  it("copies a valid list, plainly", () => {
    const given = [ONE, TWO];
    const checked = checkChoices(given);
    expect(checked).toEqual(given);
    expect(checked).not.toBe(given);
    expect(checked?.[0]).not.toBe(given[0]);
  });

  it("takes an empty list", () => {
    expect(checkChoices([])).toEqual([]);
  });

  it("refuses a bad ID", () => {
    expect(checkChoices([{ ...ONE, id: "Starter:example" }])).toBeNull();
    expect(checkChoices([{ ...ONE, id: "" }])).toBeNull();
    expect(checkChoices([{ ...ONE, id: "x".repeat(65) }])).toBeNull();
  });

  it("refuses a state that is not a choice", () => {
    expect(checkChoices([{ ...ONE, state: "shelf" }])).toBeNull();
    expect(checkChoices([{ ...ONE, state: 1 }])).toBeNull();
  });

  it("refuses a number that is not a whole one in range", () => {
    expect(checkChoices([{ ...ONE, numberOverride: 0 }])).toBeNull();
    expect(checkChoices([{ ...ONE, numberOverride: 1000 }])).toBeNull();
    expect(checkChoices([{ ...ONE, numberOverride: 7.5 }])).toBeNull();
    expect(checkChoices([{ ...ONE, numberOverride: "700" }])).toBeNull();
  });

  it("refuses a missing or an extra field", () => {
    expect(
      checkChoices([{ id: ONE.id, state: "on", numberOverride: null }]),
    ).toBeNull();
    expect(checkChoices([{ ...ONE, extra: true }])).toBeNull();
    expect(checkChoices([{ ...ONE, optInConfirmed: "true" }])).toBeNull();
  });

  it("refuses the same ID twice", () => {
    expect(checkChoices([ONE, { ...ONE }])).toBeNull();
  });

  it("refuses the same number twice", () => {
    expect(
      checkChoices([{ ...ONE, numberOverride: 700 }, { ...TWO }]),
    ).toBeNull();
  });

  it("refuses consent for a channel that is not on", () => {
    expect(checkChoices([{ ...TWO, optInConfirmed: true }])).toBeNull();
  });

  it("refuses more choices than it keeps", () => {
    const many = range(MAX_CHOICES + 1).map((i) => ({
      id: `starter:example-${String(i).padStart(3, "0")}`,
      state: "on",
      numberOverride: null,
      optInConfirmed: false,
    }));
    expect(checkChoices(many.slice(0, MAX_CHOICES))).not.toBeNull();
    expect(checkChoices(many)).toBeNull();
  });

  it("refuses what is not a list", () => {
    expect(checkChoices(null)).toBeNull();
    expect(checkChoices("starter:example-one")).toBeNull();
    expect(checkChoices({ choices: [ONE] })).toBeNull();
  });
});

describe("encodeChoices and decodeChoices", () => {
  it("round trips a list", () => {
    const given: ViewerChoices = [TWO, ONE];
    expect(decodeChoices(encodeChoices(given))).toEqual([ONE, TWO]);
  });

  it("writes the choices in ID order with their fields in order", () => {
    expect(encodeChoices([TWO, ONE])).toBe(
      '{"version":1,"choices":[{"id":"starter:example-one","state":"on","numberOverride":null,"optInConfirmed":true},{"id":"starter:example-two","state":"userHidden","numberOverride":700,"optInConfirmed":false}]}',
    );
  });

  it("keeps an empty list", () => {
    const text = encodeChoices([]);
    expect(text).toBe('{"version":1,"choices":[]}');
    expect(decodeChoices(text)).toEqual([]);
  });

  it("throws for a list it cannot store", () => {
    expect(() => encodeChoices([{ ...ONE, id: "Upper" }])).toThrow(RangeError);
  });

  it("throws for a list whose text is too long", () => {
    const long: ViewerChoice[] = range(60).map((i) => ({
      id: `starter:${"x".repeat(50)}-${String(i).padStart(2, "0")}`,
      state: "on",
      numberOverride: null,
      optInConfirmed: false,
    }));
    expect(checkChoices(long)).not.toBeNull();
    expect(() => encodeChoices(long)).toThrow(RangeError);
  });

  it("reads junk as no choices", () => {
    expect(decodeChoices(7)).toEqual([]);
    expect(decodeChoices(null)).toEqual([]);
    expect(decodeChoices(undefined)).toEqual([]);
    expect(decodeChoices("")).toEqual([]);
    expect(decodeChoices("{")).toEqual([]);
    expect(decodeChoices("null")).toEqual([]);
    expect(decodeChoices("[1,2,3]")).toEqual([]);
    expect(decodeChoices('{"version":2,"choices":[]}')).toEqual([]);
    expect(decodeChoices('{"version":"1","choices":[]}')).toEqual([]);
    expect(decodeChoices('{"version":1}')).toEqual([]);
    expect(decodeChoices('{"version":1,"choices":[],"extra":true}')).toEqual(
      [],
    );
    expect(decodeChoices("x".repeat(MAX_ENCODED_CHARS + 1))).toEqual([]);
  });

  it("reads choices that do not pass the checks as no choices", () => {
    expect(
      decodeChoices(
        '{"version":1,"choices":[{"id":"Starter:example","state":"on","numberOverride":null,"optInConfirmed":false}]}',
      ),
    ).toEqual([]);
    expect(
      decodeChoices(
        '{"version":1,"choices":[{"id":"starter:example-one","state":"on","numberOverride":null,"optInConfirmed":false},{"id":"starter:example-one","state":"userHidden","numberOverride":null,"optInConfirmed":false}]}',
      ),
    ).toEqual([]);
  });
});

describe("choiceFor", () => {
  it("finds a choice by its exact ID", () => {
    expect(choiceFor([ONE, TWO], "starter:example-two")).toEqual(TWO);
    expect(choiceFor([ONE, TWO], "starter:example-three")).toBeNull();
    expect(choiceFor([ONE, TWO], "STARTER:EXAMPLE-ONE")).toBeNull();
    expect(choiceFor([], ONE.id)).toBeNull();
  });
});

describe("choicesAfter", () => {
  // The planner's own channel, two the viewer chose, one they hid, one on the shelf and one they renumbered.
  const planned = () =>
    lineupOf([
      channel({
        id: "leftovers:example-planned",
        number: 100,
        chosenByViewer: false,
      }),
      channel({ id: "leftovers:example-edited", number: 101 }),
      channel({
        id: "leftovers:example-hidden",
        number: 102,
        state: "userHidden",
      }),
      channel({ id: "leftovers:example-shelf", number: 103, state: "shelf" }),
      channel({
        id: "leftovers:example-renumbered",
        number: 104,
        numberOverride: 640,
      }),
    ]);

  it("keeps the viewer's channels that are on the air or hidden, and no others", () => {
    expect(choicesAfter([], planned(), null, false)).toEqual([
      choice({ id: "leftovers:example-edited" }),
      choice({ id: "leftovers:example-hidden", state: "userHidden" }),
      choice({ id: "leftovers:example-renumbered", numberOverride: 640 }),
    ]);
  });

  it("keeps the consent of the switch-on the screen just confirmed", () => {
    const after = choicesAfter([], planned(), "leftovers:example-edited", true);
    expect(choiceFor(after, "leftovers:example-edited")?.optInConfirmed).toBe(
      true,
    );
    expect(
      after.every(
        (c) => c.id === "leftovers:example-edited" || !c.optInConfirmed,
      ),
    ).toBe(true);
  });

  it("keeps consent already stored while the channel stays on", () => {
    const previous: ViewerChoices = [
      choice({ id: "leftovers:example-edited", optInConfirmed: true }),
    ];
    const after = choicesAfter(previous, planned(), null, false);
    expect(choiceFor(after, "leftovers:example-edited")?.optInConfirmed).toBe(
      true,
    );
  });

  it("drops consent once the channel is not on", () => {
    const previous: ViewerChoices = [
      choice({ id: "leftovers:example-hidden", optInConfirmed: true }),
    ];
    const after = choicesAfter(previous, planned(), null, false);
    expect(choiceFor(after, "leftovers:example-hidden")?.optInConfirmed).toBe(
      false,
    );
  });

  it("keeps at most the first MAX_CHOICES by ID", () => {
    const many = lineupOf(
      range(MAX_CHOICES + 1).map((i) =>
        channel({
          id: `starter:example-${String(i).padStart(3, "0")}`,
          number: 200 + i,
        }),
      ),
    );
    const after = choicesAfter([], many, null, false);
    expect(after).toHaveLength(MAX_CHOICES);
    expect(after[0]?.id).toBe("starter:example-000");
    expect(after[after.length - 1]?.id).toBe("starter:example-099");
  });
});

describe("applyChoices", () => {
  const planned = () =>
    lineupOf([
      channel({ id: "leftovers:example-one", number: 100 }),
      channel({ id: "leftovers:example-two", number: 101 }),
      channel({ id: "leftovers:example-shelf", number: 102, state: "shelf" }),
      channel({
        id: "leftovers:example-hidden",
        number: 103,
        state: "userHidden",
      }),
    ]);

  it("switches a hidden channel off", () => {
    const applied = applyChoices(
      planned(),
      [choice({ id: "leftovers:example-one", state: "userHidden" })],
      NOW_MS,
      BOUNDARY_MS,
    );
    expect(stateOf(applied, "leftovers:example-one")).toBe("userHidden");
    expect(stateOf(applied, "leftovers:example-two")).toBe("on");
  });

  it("switches a chosen channel on", () => {
    const applied = applyChoices(
      planned(),
      [choice({ id: "leftovers:example-shelf" })],
      NOW_MS,
      BOUNDARY_MS,
    );
    expect(stateOf(applied, "leftovers:example-shelf")).toBe("on");
    expect(numberOf(applied, "leftovers:example-shelf")).toBe(102);
  });

  it("switches a hidden channel back on when the viewer chose it on", () => {
    const applied = applyChoices(
      planned(),
      [choice({ id: "leftovers:example-hidden" })],
      NOW_MS,
      BOUNDARY_MS,
    );
    expect(stateOf(applied, "leftovers:example-hidden")).toBe("on");
  });

  it("moves a channel to the number the viewer gave it", () => {
    const applied = applyChoices(
      planned(),
      [choice({ id: "leftovers:example-two", numberOverride: 640 })],
      NOW_MS,
      BOUNDARY_MS,
    );
    expect(numberOf(applied, "leftovers:example-two")).toBe(640);
  });

  it("leaves a channel at the number the viewer gave it again", () => {
    const applied = applyChoices(
      planned(),
      [choice({ id: "leftovers:example-two", numberOverride: 101 })],
      NOW_MS,
      BOUNDARY_MS,
    );
    expect(numberOf(applied, "leftovers:example-two")).toBe(101);
  });

  it("ignores a choice the lineup has no channel for", () => {
    const before = planned();
    const applied = applyChoices(
      before,
      [
        choice({ id: "leftovers:example-absent", state: "userHidden" }),
        choice({ id: "leftovers:example-absent-too", numberOverride: 640 }),
      ],
      NOW_MS,
      BOUNDARY_MS,
    );
    expect(applied.channels).toEqual(before.channels);
  });

  it("skips an edit the engine refuses", () => {
    const single = lineupOf([
      channel({ id: "leftovers:example-one", number: 100 }),
    ]);
    const applied = applyChoices(
      single,
      [choice({ id: "leftovers:example-one", state: "userHidden" })],
      NOW_MS,
      BOUNDARY_MS,
    );
    expect(applied.channels).toEqual(single.channels);
  });

  it("skips a number another channel holds", () => {
    const applied = applyChoices(
      planned(),
      [choice({ id: "leftovers:example-two", numberOverride: 100 })],
      NOW_MS,
      BOUNDARY_MS,
    );
    expect(numberOf(applied, "leftovers:example-two")).toBe(101);
  });

  it("applies two channels the viewer swapped as one swap", () => {
    const applied = applyChoices(
      planned(),
      [
        choice({ id: "leftovers:example-one", numberOverride: 101 }),
        choice({ id: "leftovers:example-two", numberOverride: 100 }),
      ],
      NOW_MS,
      BOUNDARY_MS,
    );
    expect(numberOf(applied, "leftovers:example-one")).toBe(101);
    expect(numberOf(applied, "leftovers:example-two")).toBe(100);
  });

  it("applies every step of a list at once", () => {
    const applied = applyChoices(
      planned(),
      [
        choice({ id: "leftovers:example-one", state: "userHidden" }),
        choice({ id: "leftovers:example-shelf" }),
        choice({ id: "leftovers:example-two", numberOverride: 640 }),
      ],
      NOW_MS,
      BOUNDARY_MS,
    );
    expect(stateOf(applied, "leftovers:example-one")).toBe("userHidden");
    expect(stateOf(applied, "leftovers:example-shelf")).toBe("on");
    expect(numberOf(applied, "leftovers:example-two")).toBe(640);
  });
});
