// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  createLineup,
  createLineupChannel,
  customSource,
  LineupIds,
  starterSource,
  viewerCustomCount,
  type Lineup,
  type LineupChannel,
} from "../../engine/lineup/lineup";
import {
  LineupEdits,
  switchOffEdit,
  switchOnEdit,
} from "../../engine/lineup/lineupEdits";
import { canonicalId } from "../../model/types";
import { isAdultMarked } from "../../rules/adultMark";
import { readRulesText } from "../../rules/reader";
import type { ChannelRules } from "../../rules/types";
import type { ChannelDraft } from "../channelDraft";
import {
  blankDraft,
  buildRefusalOf,
  canAddCustom,
  createChannel,
  deleteChannel,
  freeNumbers,
  openChannel,
  reshuffleChannel,
  saveChannel,
  type BuildPlan,
} from "../channelBuild";

// Cases after the reference's `ChannelBuildManagerTest.kt` (Fire v1.0.0), over the pure plans.

const id = (n: number) => canonicalId(n.toString(16).padStart(32, "0"));

function rules(extra: object = {}): ChannelRules {
  const result = readRulesText(
    JSON.stringify({
      formatVersion: 3,
      seed: "7",
      sources: [{ type: "genre", name: "Comedy" }],
      timing: { broadcastDay: { utcOffsetMinutes: 0, start: "06:00" } },
      ...extra,
    }),
  );
  if (result.kind !== "ok") throw new Error(result.kind);
  return result.rules;
}

function channel(
  channelId: LineupChannel["id"],
  number: number,
  source: LineupChannel["source"],
): LineupChannel {
  return createLineupChannel({
    id: channelId,
    defaultNumber: number,
    numberOverride: null,
    nameOverride: null,
    state: "on",
    source,
    onSinceMs: 0n,
  });
}

const custom = (n: number, number: number) =>
  channel(LineupIds.custom(id(n)), number, customSource(rules()));
const starter = (key: string, number: number) =>
  channel(
    LineupIds.starter(key),
    number,
    starterSource({
      recipeKey: key,
      edited: false,
      rules: rules({ name: key }),
    }),
  );

function lineupOf(...channels: LineupChannel[]): Lineup {
  return createLineup({
    serverId: id(100),
    userId: id(101),
    catalogVersion: 34,
    utcOffsetMinutes: 0,
    finalised: true,
    channels,
  });
}

const lineup = lineupOf(
  starter("comedy-club", 300),
  starter("after-hours", 500),
  custom(1, 600),
);
// Six of its own, held out of ID order: the lock ranks by ID.
const five = lineupOf(...[6, 1, 2, 3, 4, 5].map((n) => custom(n, 599 + n)));

const labelOf = (s: { key: string }) => s.key;
const open = (
  key: LineupChannel["id"],
  copy: boolean,
  pro = false,
  from = lineup,
) => openChannel({ lineup: from, id: key, copy, pro, seed: 99n, labelOf });

const draft = (change: Partial<ChannelDraft> = {}): ChannelDraft => ({
  ...blankDraft(lineup, null, 1n),
  name: "Mine",
  sources: [{ kind: "genre", key: "Comedy", label: "Comedy" }],
  ...change,
});

function applied(plan: BuildPlan, on = lineup): Lineup {
  if (plan.kind !== "edit") throw new Error(plan.reason.kind);
  const outcome = LineupEdits.apply(on, plan.edit, 1n, 2n);
  if (outcome.kind !== "applied") throw new Error(outcome.refusal.kind);
  return outcome.lineup;
}

const reason = (plan: BuildPlan) =>
  plan.kind === "refused" ? plan.reason.kind : "edit";

describe("the builder's plans", () => {
  it("starts a blank draft at the first free number of its tier", () => {
    expect(blankDraft(lineup, null, 5n)).toMatchObject({
      number: 601,
      seed: 5n,
    });
    expect(blankDraft(lineup, "tots", 5n)).toMatchObject({
      number: 1,
      filters: { maxRating: "PG" },
    });
    expect(freeNumbers(lineup, null, LineupIds.custom(id(1)))[0]).toBe(600);
    expect(freeNumbers(lineup, null)[0]).toBe(601);
  });

  it("creates a channel the lineup takes", () => {
    const plan = createChannel({
      lineup,
      draft: draft(),
      origin: null,
      newId: id(9),
      pro: false,
    });
    const made = applied(plan);
    expect(viewerCustomCount(made)).toBe(2);
    expect(made.channels[made.channels.length - 1].numberOverride).toBe(601);
  });

  it("copies a built-in under a new seed, never editing it in place", () => {
    const opened = open(LineupIds.starter("comedy-club"), true);
    if (opened.kind !== "opened") throw new Error(opened.kind);
    expect(opened.builtInName).toBe("comedy-club");
    expect(opened.draft).toMatchObject({ seed: 99n, number: 601, tier: null });
    const plan = createChannel({
      lineup,
      draft: opened.draft,
      origin: opened.origin,
      newId: id(9),
      pro: false,
    });
    expect(applied(plan).channels).toHaveLength(4);
    expect(open(LineupIds.starter("comedy-club"), false).kind).toBe(
      "notCustomisable",
    );
  });

  it("needs Pro to copy an adult built-in, and keeps the mark", () => {
    const key = LineupIds.starter("after-hours");
    expect(open(key, true).kind).toBe("needsPro");
    const opened = open(key, true, true);
    if (opened.kind !== "opened") throw new Error(opened.kind);
    const request = {
      lineup,
      draft: opened.draft,
      origin: opened.origin,
      newId: id(9),
    };
    expect(reason(createChannel({ ...request, pro: false }))).toBe("needsPro");
    expect(reason(createChannel({ ...request, pro: true }))).toBe(
      "optInNotConfirmed",
    );
    expect(reason(createChannel({ ...request, origin: null, pro: true }))).toBe(
      "unknownChannel",
    );
    const plan = createChannel({ ...request, pro: true, confirmedOptIn: true });
    if (plan.kind !== "edit" || plan.edit.kind !== "addCustom")
      throw new Error();
    expect(isAdultMarked(plan.edit.rules)).toBe(true);
    // The copy asks again whenever it is switched back on.
    const off = applied(
      { kind: "edit", id: plan.id, edit: switchOffEdit(plan.id) },
      applied(plan),
    );
    expect(LineupEdits.apply(off, switchOnEdit(plan.id), 1n, 2n)).toEqual({
      kind: "refused",
      refusal: { kind: "optInNotConfirmed" },
    });
  });

  it("holds a free lineup to five channels of its own", () => {
    const full = lineupOf(...[1, 2, 3, 4, 5].map((n) => custom(n, 599 + n)));
    const plan = createChannel({
      lineup: full,
      draft: draft({ number: 700 }),
      origin: null,
      newId: id(9),
      pro: false,
    });
    if (plan.kind !== "edit") throw new Error(plan.reason.kind);
    expect(LineupEdits.apply(full, plan.edit, 1n, 2n)).toEqual({
      kind: "refused",
      refusal: { kind: "customLimit" },
    });
    expect(canAddCustom(full, false)).toBe(false);
    expect(canAddCustom(full, true)).toBe(true);
  });

  it("locks the channels past the free five without Pro", () => {
    const sixth = LineupIds.custom(id(6));
    expect(reason(saveChannel(five, sixth, draft(), false))).toBe("needsPro");
    expect(reason(deleteChannel(five, sixth, false))).toBe("needsPro");
    expect(reason(reshuffleChannel(five, sixth, 2n, false))).toBe("needsPro");
    expect(open(sixth, false, false, five).kind).toBe("needsPro");
    expect(
      applied(deleteChannel(five, sixth, true), five).channels,
    ).toHaveLength(5);
  });

  it("saves over a custom channel and keeps its seed and number", () => {
    const key = LineupIds.custom(id(1));
    const saved = applied(saveChannel(lineup, key, draft(), false));
    const held = saved.channels.find((c) => c.id.value === key.value);
    expect(held?.numberOverride ?? held?.defaultNumber).toBe(600);
    if (held?.source.kind !== "custom") throw new Error();
    expect(held.source.rules.seed).toBe(7n);
    const builtIn = LineupIds.starter("comedy-club");
    expect(reason(saveChannel(lineup, builtIn, draft(), false))).toBe(
      "notCustom",
    );
    expect(reason(saveChannel(lineup, key, draft({ name: "" }), false))).toBe(
      "invalid",
    );
  });

  it("words the engine's refusals", () => {
    expect(buildRefusalOf({ kind: "noFreeNumber" }, "tots")).toEqual({
      kind: "kidsBandFull",
    });
    expect(buildRefusalOf({ kind: "noFreeNumber" }, "teens")).toEqual({
      kind: "tierBandFull",
      tier: "teens",
    });
    expect(buildRefusalOf({ kind: "belowBand", needs: "teen" }, null)).toEqual({
      kind: "belowBand",
      needs: "teens",
    });
    expect(buildRefusalOf({ kind: "idTaken" }, null)).toBeNull();
  });

  it("opens a custom channel to edit, in the tier of its number", () => {
    const kids = lineupOf(custom(1, 40), custom(2, 601));
    const opened = open(LineupIds.custom(id(1)), false, false, kids);
    if (opened.kind !== "opened") throw new Error(opened.kind);
    expect(opened.draft).toMatchObject({
      tier: "kids",
      number: 40,
      filters: { maxRating: "PG" },
    });
    expect(opened.builtInName).toBeNull();
  });

  it("copies a kids built-in as a Tots channel", () => {
    const kids = lineupOf(starter("comedy-club", 5));
    const opened = open(LineupIds.starter("comedy-club"), true, false, kids);
    if (opened.kind !== "opened") throw new Error(opened.kind);
    expect(opened.draft).toMatchObject({ tier: "tots", number: 1 });
  });

  it("moves a channel into the kids band when Tots is turned on", () => {
    const key = LineupIds.custom(id(1));
    const saved = applied(
      saveChannel(lineup, key, draft({ tier: "tots" }), false),
    );
    const held = saved.channels.find((c) => c.id.value === key.value);
    expect(held?.numberOverride).toBe(1);
  });

  it("reshuffles, and refuses kept settings with no origin", () => {
    const key = LineupIds.custom(id(1));
    const next = applied(reshuffleChannel(lineup, key, 123n, false));
    const held = next.channels.find((c) => c.id.value === key.value);
    if (held?.source.kind !== "custom") throw new Error();
    expect(held.source.rules.seed).toBe(123n);
    const kept = draft({ kept: [{ kind: "filler" }] });
    const request = { lineup, draft: kept, newId: id(9), pro: false };
    expect(reason(createChannel({ ...request, origin: null }))).toBe(
      "unknownChannel",
    );
  });

  it("refuses an adult draft sent with another origin", () => {
    const request = {
      lineup,
      draft: draft({ adult: true }),
      origin: LineupIds.starter("comedy-club"),
      newId: id(9),
      pro: true,
      confirmedOptIn: true,
    };
    expect(reason(createChannel(request))).toBe("unknownChannel");
  });

  it("opens no copy of a custom channel, and nothing that is gone", () => {
    expect(open(LineupIds.custom(id(1)), true).kind).toBe("notCustomisable");
    expect(open(LineupIds.custom(id(50)), false).kind).toBe("notFound");
    expect(
      buildRefusalOf({ kind: "outsideBand", band: "family" }, "kids"),
    ).toEqual({ kind: "outsideTierBand", tier: "kids" });
    const holder = LineupIds.custom(id(1));
    expect(buildRefusalOf({ kind: "numberTaken", holder }, null)).toEqual({
      kind: "numberTaken",
      holder,
    });
  });

  it("asks Pro and the opt-in yes again for a copy of a marked custom channel", () => {
    const marked = channel(
      LineupIds.custom(id(7)),
      610,
      customSource(rules({ stationbreakAdult: true })),
    );
    const held = lineupOf(marked);
    const request = {
      lineup: held,
      draft: draft(),
      origin: marked.id,
      newId: id(9),
    };
    expect(reason(createChannel({ ...request, pro: false }))).toBe("needsPro");
    expect(reason(createChannel({ ...request, pro: true }))).toBe(
      "optInNotConfirmed",
    );
  });

  it("edits a retired kid starter kept as custom as a Tots channel", () => {
    const retired = channel(
      LineupIds.starter("saturday-morning"),
      610,
      customSource(rules()),
    );
    const opened = open(retired.id, false, false, lineupOf(retired));
    if (opened.kind !== "opened") throw new Error(opened.kind);
    expect(opened.draft.tier).toBe("tots");
  });
});
