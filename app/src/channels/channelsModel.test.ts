// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { channelId } from "@stationbreak/core/src/model/channelId";
import { canonicalId } from "@stationbreak/core/src/model/types";
import {
  createLineup,
  createLineupChannel,
  LineupIds,
  customSource,
  leftoversSource,
  unusableSource,
  starterSource,
  type ChannelState,
  type Lineup,
  type LineupChannel,
  type ShelfReason,
} from "@stationbreak/core/src/engine/lineup/lineup";
import {
  BAND_NUMBERS,
  type Band,
  type Recipe,
} from "@stationbreak/core/src/engine/lineup/recipe";
import { withAdultMark } from "@stationbreak/core/src/rules/adultMark";
import { StarterCatalog } from "@stationbreak/core/src/engine/lineup/starterCatalog";
import type { ChannelRules } from "@stationbreak/core/src/rules/types";
import { LineupEdits } from "@stationbreak/core/src/engine/lineup/lineupEdits";
import { RecipeResolver } from "@stationbreak/core/src/engine/lineup/recipeResolver";
import {
  NO_LIBRARY,
  NO_NAMES,
} from "@stationbreak/core/src/testing/catalogFixtures";
import {
  actionsOf,
  channelsKey,
  choiceText,
  cleanName,
  confirmText,
  failedText,
  bandFlagText,
  groupFlagText,
  groupSpokenText,
  groupTitle,
  numberBandOf,
  kidsBandText,
  lastOnText,
  needsText,
  noNumberText,
  focusAfterDelete,
  openChannels,
  optInText,
  panelChoices,
  pickerKey,
  pickerOf,
  pickerValue,
  rangeText,
  reasonText,
  rereadChannels,
  resetText,
  rowNote,
  rowStatus,
  rowsOf,
  shelfText,
  swapText,
  type ChannelGroup,
  type ChannelKey,
  type ChannelRow,
  type ChannelsContext,
  type ChannelsScreen,
  type PanelChoice,
  type Picker,
  stripeBandOf,
} from "./channelsModel";

// These cases are about what a change does, so Pro is on; the free viewer's note has its own cases.
const mockPro = { on: true };
jest.mock("../kids/proGate", () =>
  Object.defineProperty(
    { ...jest.requireActual<object>("../kids/proGate") },
    "PRO_ENTITLED",
    { get: () => mockPro.on, enumerable: true },
  ),
);

import { panelLabels, panelTitle } from "./channelsSpeech";
import { deletePlan } from "./channelEdit";
import { formatClock } from "../guide/guideDetails";

// Synthetic data only: made-up leftovers channel IDs and numbers, never anything from a real library. A starter channel
// needs a catalog recipe for its name and its opt-in flag, so the recipes below are picked by band and flag, never by
// name: no test here says anything about one particular channel.

const SERVER = canonicalId("0".repeat(32));
const USER = canonicalId("1".repeat(32));

// 2026-11-11T20:00:00Z, a Wednesday evening; the next broadcast day starts six hours later.
const NOW_MS = 1_794_427_200_000n;
const BOUNDARY_MS = NOW_MS + 21_600_000n;

// A starter carries its recipe's rules as the planner resolves them (the core's edits read them, for example to keep the
// lineup's curation basis), so a starter built for these tests holds the real resolved rules.
function rulesOf(recipe: Recipe): ChannelRules {
  return RecipeResolver.resolve(recipe, SERVER, 0, NO_NAMES, NO_LIBRARY);
}

function recipeWith(pick: (recipe: Recipe) => boolean): Recipe {
  const found = StarterCatalog.recipes.find(pick);
  if (found === undefined) {
    throw new Error("The catalog has no recipe for this test");
  }
  return found;
}

function kidRecipe(): Recipe {
  return recipeWith((recipe) => recipe.band === "kids");
}

function plainRecipe(): Recipe {
  return recipeWith((recipe) => recipe.band !== "kids" && !recipe.optIn);
}

function secondRecipe(): Recipe {
  const plain = plainRecipe();
  return recipeWith(
    (recipe) =>
      recipe.band !== "kids" && !recipe.optIn && recipe.key !== plain.key,
  );
}

function thirdRecipe(): Recipe {
  const plain = plainRecipe();
  const second = secondRecipe();
  return recipeWith(
    (recipe) =>
      recipe.band !== "kids" &&
      !recipe.optIn &&
      recipe.key !== plain.key &&
      recipe.key !== second.key,
  );
}

function optInRecipe(): Recipe {
  return recipeWith((recipe) => recipe.optIn);
}

/** The ID text a starter channel of `recipe` has. */
function starterId(recipe: Recipe): string {
  return LineupIds.starter(recipe.key).value;
}

interface ChannelOptions {
  readonly state?: ChannelState;
  readonly nameOverride?: string | null;
  readonly numberOverride?: number | null;
  readonly chosenByViewer?: boolean;
  readonly shelfReason?: ShelfReason | null;
  /** The recipe key the source carries; by default one made up from the number. */
  readonly recipeKey?: string;
}

function starterChannel(
  recipe: Recipe,
  options: ChannelOptions = {},
): LineupChannel {
  return createLineupChannel({
    id: LineupIds.starter(recipe.key),
    defaultNumber: recipe.number,
    numberOverride: options.numberOverride ?? null,
    nameOverride: options.nameOverride ?? null,
    state: options.state ?? "on",
    source: starterSource({
      recipeKey: recipe.key,
      edited: false,
      rules: rulesOf(recipe),
    }),
    onSinceMs: NOW_MS - 3_600_000n,
    chosenByViewer: options.chosenByViewer ?? false,
    shelfReason: options.shelfReason ?? null,
  });
}

function leftoversChannel(
  id: string,
  number: number | null,
  options: ChannelOptions = {},
): LineupChannel {
  return createLineupChannel({
    id: channelId(id),
    defaultNumber: number,
    numberOverride: options.numberOverride ?? null,
    nameOverride: options.nameOverride ?? null,
    state: options.state ?? "on",
    source: leftoversSource({
      recipeKey: options.recipeKey ?? `example-${number === null ? 0 : number}`,
      maxRating: null,
    }),
    onSinceMs: NOW_MS - 3_600_000n,
    chosenByViewer: options.chosenByViewer ?? false,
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

function context(
  lineup: Lineup,
  hidden: ReadonlyMap<string, string> = new Map(),
): ChannelsContext {
  return { lineup, hidden, nowMs: NOW_MS, boundaryMs: BOUNDARY_MS };
}

function rowOfScreen(screen: ChannelsScreen, id: string): ChannelRow {
  const row = screen.rows.find((candidate) => candidate.id === id);
  if (row === undefined) throw new Error(`The screen has no row ${id}`);
  return row;
}

function rowById(rows: readonly ChannelRow[], id: string): ChannelRow {
  const row = rows.find((candidate) => candidate.id === id);
  if (row === undefined) throw new Error(`No row ${id}`);
  return row;
}

function rowFor(input: {
  readonly id?: string;
  readonly number?: number | null;
  readonly group?: ChannelGroup;
  readonly reason?: string | null;
  readonly shelfReason?: ShelfReason | null;
  readonly hasOverride?: boolean;
}): ChannelRow {
  return {
    id: input.id ?? "leftovers:example",
    number: input.number ?? 100,
    name: "Example",
    group: input.group ?? "on",
    kid: false,
    labels: "",
    optIn: false,
    starter: false,
    custom: false,
    reason: input.reason ?? null,
    shelfReason: input.shelfReason ?? null,
    hasOverride: input.hasOverride ?? false,
    gettingReady: false,
    startsAtMs: null,
    leavesAtMs: null,
    markKey: null,
  };
}

/** The keys that take `picker` to `target`, and the picker they leave behind. */
function numberKeys(
  picker: Picker,
  target: number,
): { readonly keys: ChannelKey[]; readonly picker: Picker } {
  const text = String(target).padStart(3, "0");
  const positions: readonly (0 | 1 | 2)[] = [0, 1, 2];
  const keys: ChannelKey[] = [];
  let current = picker;
  for (const at of positions) {
    while (current.at < at) {
      current = pickerKey(current, "right");
      keys.push("right");
    }
    while (current.at > at) {
      current = pickerKey(current, "left");
      keys.push("left");
    }
    const want = Number(text.charAt(at));
    const steps = (want - current.digits[at] + 10) % 10;
    for (let hop = 0; hop < steps; hop++) {
      current = pickerKey(current, "up");
      keys.push("up");
    }
  }
  return { keys, picker: current };
}

/** The screen with the focus moved to the row `id`. */
function focusRow(
  ctx: ChannelsContext,
  screen: ChannelsScreen,
  id: string,
): ChannelsScreen {
  let current = screen;
  for (let hop = 0; hop <= screen.rows.length; hop++) {
    if (current.focus === id) return current;
    current = channelsKey(current, "down", ctx).screen;
  }
  throw new Error(`The focus never reaches ${id}`);
}

/** The screen with the actions panel of the focused row open, its choice on `name`. */
function choose(
  ctx: ChannelsContext,
  screen: ChannelsScreen,
  name: PanelChoice,
): ChannelsScreen {
  const opened = channelsKey(screen, "OK", ctx).screen;
  const options = panelChoices(opened);
  const at = options.indexOf(name);
  if (at < 0) throw new Error(`The panel does not offer ${name}`);
  let moved = opened;
  for (let step = 0; step < at; step++) {
    moved = channelsKey(moved, "down", ctx).screen;
  }
  return moved;
}

/** The keys that take the open number picker to `target`, then OK. */
function askNumber(
  ctx: ChannelsContext,
  screen: ChannelsScreen,
  target: number,
): { readonly screen: ChannelsScreen; readonly effects: readonly unknown[] } {
  const picker = screen.picker;
  if (picker === null) throw new Error("The number picker is not open");
  let current = screen;
  for (const key of numberKeys(picker, target).keys) {
    current = channelsKey(current, key, ctx).screen;
  }
  const outcome = channelsKey(current, "OK", ctx);
  return { screen: outcome.screen, effects: outcome.effects };
}

afterEach(() => {
  mockPro.on = true;
});

// A channel the viewer made: without Pro, the only kind they number.
function mine(
  id: string,
  defaultNumber: number,
  numberOverride: number | null = null,
): LineupChannel {
  return createLineupChannel({
    id: channelId(id),
    defaultNumber,
    numberOverride,
    nameOverride: null,
    state: "on",
    source: customSource(rulesOf(kidRecipe())),
    onSinceMs: NOW_MS - 3_600_000n,
    chosenByViewer: true,
  });
}

// --- the rows ---------------------------------------------------------------------------------------------------------

describe("stripeBandOf (Fire bandOf: Tots 1-33, Kids 34-66, Teens 67-99, Adults none)", () => {
  it("names the band of a number, at each edge", () => {
    expect(stripeBandOf(1)).toBe("tots");
    expect(stripeBandOf(33)).toBe("tots");
    expect(stripeBandOf(34)).toBe("kids");
    expect(stripeBandOf(66)).toBe("kids");
    expect(stripeBandOf(67)).toBe("teens");
    expect(stripeBandOf(99)).toBe("teens");
  });

  it("has no stripe for Adults, a number below 1, or no number", () => {
    expect(stripeBandOf(100)).toBeNull();
    expect(stripeBandOf(512)).toBeNull();
    expect(stripeBandOf(0)).toBeNull();
    expect(stripeBandOf(null)).toBeNull();
  });
});

describe("rowsOf", () => {
  it("lists the On group first, then the shelf, then the channels the viewer switched off", () => {
    const lineup = lineupOf([
      leftoversChannel("leftovers:off", 150, { state: "userHidden" }),
      leftoversChannel("leftovers:three", 300),
      leftoversChannel("leftovers:one", 100),
      leftoversChannel("leftovers:thin", null, { state: "shelf" }),
      leftoversChannel("leftovers:two", 200, { state: "shelf" }),
      leftoversChannel("leftovers:last", null, { state: "shelf" }),
    ]);
    const rows = rowsOf(lineup, context(lineup));
    expect(rows.map((row) => row.id)).toEqual([
      "leftovers:one",
      "leftovers:three",
      "leftovers:two",
      "leftovers:thin",
      "leftovers:last",
      "leftovers:off",
    ]);
    expect(rows.map((row) => row.group)).toEqual([
      "on",
      "on",
      "shelf",
      "shelf",
      "shelf",
      "off",
    ]);
  });

  it("names a channel by its catalog recipe, and an unknown leftovers channel by its recipe key, as the guide does", () => {
    const recipe = plainRecipe();
    const lineup = lineupOf([
      starterChannel(recipe),
      leftoversChannel("leftovers:example", 640),
      starterChannel(secondRecipe(), { nameOverride: "My channel" }),
    ]);
    const rows = rowsOf(lineup, context(lineup));
    expect(
      rowOfScreen({ rows } as unknown as ChannelsScreen, starterId(recipe))
        .name,
    ).toBe(recipe.name);
    expect(
      rowOfScreen({ rows } as unknown as ChannelsScreen, "leftovers:example")
        .name,
    ).toBe("example-640");
    expect(
      rowOfScreen(
        { rows } as unknown as ChannelsScreen,
        starterId(secondRecipe()),
      ).name,
    ).toBe("My channel");
  });

  it("cleans a name before the row carries it, and falls back to the ID when nothing is left", () => {
    const recipe = plainRecipe();
    const lineup = lineupOf([
      starterChannel(recipe, { nameOverride: "\u0007My\u2066 channel\u0000" }),
      leftoversChannel("leftovers:nameless", 640, {
        nameOverride: "\u0000\u009f\u202e",
      }),
    ]);
    const rows = rowsOf(lineup, context(lineup));
    const screen = { rows } as unknown as ChannelsScreen;
    expect(rowOfScreen(screen, starterId(recipe)).name).toBe("My channel");
    expect(rowOfScreen(screen, "leftovers:nameless").name).toBe(
      "leftovers:nameless",
    );
  });

  it("says whether a channel is a kid one and whether it is opt-in", () => {
    const kid = kidRecipe();
    const optIn = optInRecipe();
    const lineup = lineupOf([
      starterChannel(kid, { state: "shelf" }),
      starterChannel(plainRecipe(), { state: "shelf" }),
      starterChannel(optIn, { state: "shelf" }),
      leftoversChannel("leftovers:kids", 5, { state: "shelf" }),
    ]);
    const rows = rowsOf(lineup, context(lineup));
    const screen = { rows } as unknown as ChannelsScreen;
    expect(rowOfScreen(screen, starterId(kid)).kid).toBe(true);
    expect(rowOfScreen(screen, starterId(plainRecipe())).kid).toBe(false);
    expect(rowOfScreen(screen, "leftovers:kids").kid).toBe(true);
    expect(rowOfScreen(screen, starterId(optIn)).optIn).toBe(true);
    expect(rowOfScreen(screen, starterId(kid)).optIn).toBe(false);
    expect(rowOfScreen(screen, "leftovers:kids").optIn).toBe(false);
  });

  it("never calls a leftovers channel opt-in, even with an opt-in recipe's key", () => {
    const optIn = optInRecipe();
    const lineup = lineupOf([
      starterChannel(optIn, { state: "shelf" }),
      leftoversChannel("leftovers:borrowed", 640, {
        state: "shelf",
        recipeKey: optIn.key,
      }),
    ]);
    const rows = rowsOf(lineup, context(lineup));
    const screen = { rows } as unknown as ChannelsScreen;
    // The consent gate reads the source's kind, so a leftovers source borrows a recipe's name but never its consent.
    expect(rowOfScreen(screen, starterId(optIn)).optIn).toBe(true);
    expect(rowOfScreen(screen, "leftovers:borrowed").optIn).toBe(false);
  });

  it("reports why an on channel has nothing to air, and why a channel sits on the shelf", () => {
    const on = plainRecipe();
    const shelf = secondRecipe();
    const off = thirdRecipe();
    const lineup = lineupOf([
      starterChannel(on),
      starterChannel(shelf, { state: "shelf", shelfReason: "belowCap" }),
      starterChannel(off, { state: "userHidden", shelfReason: "empty" }),
    ]);
    const hidden = new Map([[starterId(on), "NoMatches"]]);
    const rows = rowsOf(lineup, context(lineup, hidden));
    const screen = { rows } as unknown as ChannelsScreen;
    expect(rowOfScreen(screen, starterId(on)).reason).toBe("NoMatches");
    expect(rowOfScreen(screen, starterId(on)).shelfReason).toBeNull();
    expect(rowOfScreen(screen, starterId(shelf)).reason).toBeNull();
    expect(rowOfScreen(screen, starterId(shelf)).shelfReason).toBe("belowCap");
    expect(rowOfScreen(screen, starterId(off)).reason).toBeNull();
    expect(rowOfScreen(screen, starterId(off)).shelfReason).toBeNull();
  });

  it("says when the number a row shows is the viewer's rather than the channel's own", () => {
    const recipe = plainRecipe();
    const moved = lineupOf([starterChannel(recipe, { numberOverride: 640 })]);
    const movedRow = rowsOf(moved, context(moved))[0];
    expect(movedRow?.number).toBe(640);
    expect(movedRow?.hasOverride).toBe(true);

    const untouched = lineupOf([starterChannel(recipe)]);
    const untouchedRow = rowsOf(untouched, context(untouched))[0];
    expect(untouchedRow?.number).toBe(recipe.number);
    expect(untouchedRow?.hasOverride).toBe(false);

    const same = lineupOf([
      starterChannel(recipe, { numberOverride: recipe.number }),
    ]);
    const sameRow = rowsOf(same, context(same))[0];
    expect(sameRow?.number).toBe(recipe.number);
    expect(sameRow?.hasOverride).toBe(false);
  });
});

// --- the actions ------------------------------------------------------------------------------------------------------

describe("actionsOf", () => {
  it("offers Watch, switching off and a new number on a channel that airs", () => {
    expect(actionsOf(rowFor({ group: "on" }))).toEqual([
      "watch",
      "switchOff",
      "changeNumber",
      "about",
    ]);
  });

  it("does not offer Watch on a channel with nothing to air", () => {
    expect(actionsOf(rowFor({ group: "on", reason: "EmptyToday" }))).toEqual([
      "switchOff",
      "changeNumber",
      "about",
    ]);
  });

  it("offers switching on for a channel that is not on", () => {
    expect(actionsOf(rowFor({ group: "shelf" }))).toEqual([
      "switchOn",
      "changeNumber",
      "about",
    ]);
    expect(actionsOf(rowFor({ group: "off" }))).toEqual([
      "switchOn",
      "changeNumber",
      "about",
    ]);
  });

  it("offers the way back to the default number once the viewer has given one", () => {
    expect(actionsOf(rowFor({ group: "on", hasOverride: true }))).toEqual([
      "watch",
      "switchOff",
      "changeNumber",
      "defaultNumber",
      "about",
    ]);
  });
});

// --- the copy ---------------------------------------------------------------------------------------------------------

describe("the copy", () => {
  it("says why a channel has nothing to air", () => {
    expect(reasonText("CollectionsNotSynced")).toBe(
      "Still reading your collections",
    );
    expect(reasonText("NoMatches")).toBe(
      "Nothing in your libraries fits this channel",
    );
    expect(reasonText("NothingMadeForKids")).toBe(
      "No rated kids' titles fit this channel",
    );
    expect(reasonText("ChildrensRatingsOnly")).toBe(
      "Kids' titles air on the Tots channels",
    );
    expect(reasonText("AllExcluded")).toBe("Everything that fits is excluded");
    expect(reasonText("AllBlockedByCeiling")).toBe(
      "All above the rating limit, or unrated",
    );
    expect(reasonText("EmptyToday")).toBe(
      "Nothing to air today; back when there is",
    );
    expect(reasonText("SomethingElse")).toBe("");
    expect(reasonText(null)).toBe("");
  });

  it("says why a channel sits on the shelf", () => {
    expect(shelfText("empty")).toBe(
      "Nothing in your libraries fits this channel yet",
    );
    expect(shelfText("tooThin")).toBe(
      "Not enough left once other channels take their shows",
    );
    expect(shelfText("belowCap")).toBe(
      "Fits, but your lineup is full. Switch it on to add it.",
    );
    expect(shelfText("optIn")).toBe("Stays off until you switch it on");
    // The Fire's line (channels_shelf_no_number): a starter with no free number has no room to air.
    expect(shelfText("noNumber")).toBe(
      "There is no free channel number for this channel",
    );
    expect(shelfText("nope")).toBe("");
    expect(shelfText(null)).toBe("");
  });

  it("puts one line under a row", () => {
    expect(rowStatus(rowFor({ group: "on", reason: "AllExcluded" }))).toBe(
      "Everything that fits is excluded",
    );
    expect(rowStatus(rowFor({ group: "on" }))).toBe("");
    const shelved = rowFor({ group: "shelf", shelfReason: "optIn" });
    expect([rowStatus(shelved), rowNote(shelved)]).toEqual([
      "",
      "Stays off until you switch it on",
    ]);
    expect(rowNote(rowFor({ group: "off", shelfReason: "empty" }))).toBe("");
  });

  it("names every choice", () => {
    expect(choiceText("watch")).toBe("Watch");
    expect(choiceText("switchOn")).toBe("Switch on");
    expect(choiceText("switchOff")).toBe("Switch off");
    expect(choiceText("changeNumber")).toBe("Change number");
    expect(choiceText("defaultNumber")).toBe("Default number");
    expect(choiceText("about")).toBe("About this channel");
    expect(choiceText("cancel")).toBe("Cancel");
    expect(choiceText("confirm")).toBe("");
    expect(choiceText("nope")).toBe("");
  });

  it("names the confirm choice of each question", () => {
    expect(confirmText(null)).toBe("Reset");
    expect(confirmText({ kind: "confirmOptIn", id: "leftovers:example" })).toBe(
      "Switch on",
    );
    expect(
      confirmText({
        kind: "swap",
        id: "leftovers:example",
        number: 5,
        holder: "leftovers:other",
        holderName: "Other",
        toDefault: false,
      }),
    ).toBe("Swap");
    expect(confirmText({ kind: "actions", id: "leftovers:example" })).toBe(
      "Reset",
    );
  });

  it("names every group", () => {
    expect(groupTitle("on")).toBe("On the air");
    expect(groupTitle("shelf")).toBe("More channels");
    expect(groupTitle("off")).toBe("Switched off");
    expect(groupTitle("nope")).toBe("");
  });

  it("words a group's flag and a band's flag as Fire does", () => {
    expect(groupFlagText("on", 12)).toBe("ON THE AIR \u00b7 12");
    expect(groupFlagText("off", 0)).toBe("SWITCHED OFF \u00b7 0");
    expect(groupSpokenText("on", 48)).toBe("On the air, 48 channels");
    expect(groupSpokenText("off", 1)).toBe("Switched off, 1 channel");
    expect(bandFlagText("tots")).toBe("TOTS \u00b7 1-33");
    expect(bandFlagText("kids")).toBe("KIDS \u00b7 34-66");
    expect(bandFlagText("teens")).toBe("TEENS \u00b7 67-99");
    expect(bandFlagText("adults")).toBe("ADULTS \u00b7 100+");
    expect(numberBandOf(null)).toBeNull();
    expect(numberBandOf(1)).toBe("tots");
    expect(numberBandOf(34)).toBe("kids");
    expect(numberBandOf(99)).toBe("teens");
    expect(numberBandOf(100)).toBe("adults");
    expect(numberBandOf(950)).toBe("adults");
  });

  it("says what a refused key left undone", () => {
    expect(kidsBandText()).toBe("Numbers 1 to 33 are for Tots channels.");
    expect(lastOnText()).toBe("Keep at least one channel on.");
    expect(noNumberText()).toBe("There is no free number for this channel.");
    expect(failedText()).toBe("Something went wrong. Nothing was changed.");
    expect(rangeText()).toBe("Choose a number from 1 to 999.");
  });

  it("asks the questions", () => {
    expect(optInText("Kids")).toBe("Kids shows adult content. Switch it on?");
    expect(swapText(5, "Kids")).toBe("Channel 5 is Kids. Swap numbers?");
    expect(swapText(null, "Kids")).toBe("Kids has that number. Swap numbers?");
    expect(resetText()).toBe(
      "Reset channels? Your numbers and switched-off channels on this TV will be lost.",
    );
  });
});

// --- cleaning a name --------------------------------------------------------------------------------------------------

describe("cleanName", () => {
  it("drops the invisible formatting characters too", () => {
    const hidden =
      "\u061c\u200b\u200c\u200d\u2028\u2029\u2060\u2064\u206a\u206f\ufeff\ufff9\ufffb";
    expect(cleanName(`Mo${hidden}vies`)).toBe("Movies");
  });

  it("drops the control and bidi characters and trims what is left", () => {
    expect(cleanName("\u0007Kids\u0000 News\u009f")).toBe("Kids News");
    expect(cleanName("\u202ePulled\u200e out\u2069")).toBe("Pulled out");
    expect(cleanName("  spaced  ")).toBe("spaced");
    expect(cleanName("plain")).toBe("plain");
  });

  it("cuts a long name to 40 characters, on code point boundaries", () => {
    expect(cleanName("x".repeat(100))).toBe("x".repeat(40));
    const face = "\u{1f642}";
    expect(cleanName(face.repeat(50))).toBe(face.repeat(40));
  });

  it("leaves an empty result to the caller, which falls back to the ID", () => {
    expect(cleanName("\u0000\u001f\u007f\u009f\u202e")).toBe("");
    expect(cleanName("")).toBe("");
  });
});

// --- the number picker ------------------------------------------------------------------------------------------------

describe("the number picker", () => {
  it("starts on the first digit, zero-padded", () => {
    const picker = pickerOf(5);
    expect(picker.digits).toEqual([0, 0, 5]);
    expect(picker.at).toBe(0);
    expect(pickerValue(picker)).toBe(5);
  });

  it("clamps what it is given", () => {
    expect(pickerOf(null).digits).toEqual([0, 0, 0]);
    expect(pickerOf(1234).digits).toEqual([9, 9, 9]);
    expect(pickerOf(0).digits).toEqual([0, 0, 0]);
    expect(pickerOf(999).digits).toEqual([9, 9, 9]);
    expect(pickerValue(pickerOf(999))).toBe(999);
  });

  it("steps the focused digit, wrapping at both ends", () => {
    const picker = pickerOf(5);
    expect(pickerKey(picker, "up").digits).toEqual([1, 0, 5]);
    expect(pickerKey(picker, "up").at).toBe(0);
    expect(pickerKey(picker, "down").digits).toEqual([9, 0, 5]);
  });

  it("moves the focus, clamped to the first and the last digit", () => {
    const picker = pickerOf(5);
    expect(pickerKey(picker, "left").at).toBe(0);
    const right = pickerKey(pickerKey(picker, "right"), "right");
    expect(right.at).toBe(2);
    expect(pickerKey(right, "right").at).toBe(2);
  });

  it("wraps a nine to zero and back", () => {
    const nines = pickerOf(9);
    const last = pickerKey(pickerKey(nines, "right"), "right");
    expect(pickerKey(last, "up").digits).toEqual([0, 0, 0]);
    expect(pickerKey(last, "down").digits).toEqual([0, 0, 8]);
    expect(pickerValue(pickerKey(pickerOf(990), "right"))).toBe(990);
  });
});

// --- the list of rows -------------------------------------------------------------------------------------------------

describe("a channel switched on since the screen opened", () => {
  it("says it is getting ready and offers no Watch (#722)", () => {
    const lineup = lineupOf([
      leftoversChannel("leftovers:one", 100),
      leftoversChannel("leftovers:off", 150, { state: "userHidden" }),
    ]);
    const ctx = context(lineup);
    let screen = openChannels(ctx, []);
    for (const key of ["down", "OK", "OK"] as const) {
      screen = channelsKey(screen, key, ctx).screen;
    }
    const row = screen.rows.find((r) => r.id === "leftovers:off")!;
    expect(row).toMatchObject({ group: "on", gettingReady: true });
    expect(rowStatus(row)).toBe("Getting ready");
    expect(actionsOf(row)).not.toContain("watch");
  });

  it("is also getting ready on a screen opened before the replan lands (#759)", () => {
    const planned = lineupOf([
      leftoversChannel("leftovers:off", 150, { state: "userHidden" }),
    ]);
    const saved = lineupOf([leftoversChannel("leftovers:off", 150)]);
    const [row] = openChannels({ ...context(saved), planned }, []).rows;
    expect(row).toMatchObject({ group: "on", gettingReady: true });
    expect(actionsOf(row)).not.toContain("watch");
  });

  it("is ready once the replan lands under the open screen, the focused choice kept", () => {
    const off = lineupOf([
      leftoversChannel("leftovers:off", 150, { state: "userHidden" }),
    ]);
    const saved = lineupOf([leftoversChannel("leftovers:off", 150)]);
    let screen = openChannels({ ...context(saved), planned: off }, []);
    screen = channelsKey(screen, "OK", context(saved)).screen;
    screen = channelsKey(screen, "down", context(saved)).screen;
    const focused = panelChoices(screen)[screen.choice];
    const landed = rereadChannels(screen, context(saved));
    expect(landed.rows[0]).toMatchObject({ gettingReady: false });
    expect(panelChoices(landed)).toContain("watch");
    expect(panelChoices(landed)[landed.choice]).toBe(focused);
  });
});

describe("a row that starts or leaves (Fire)", () => {
  const at = (ms: bigint) => formatClock(Number(ms));
  const rowOfChange = (
    change: Partial<LineupChannel>,
    hidden?: readonly [string, string],
  ) => {
    const lineup = lineupOf([
      { ...leftoversChannel("leftovers:one", 100), ...change },
    ]);
    const ctx = context(lineup);
    return openChannels(
      hidden === undefined ? ctx : { ...ctx, hidden: new Map([hidden]) },
      [],
    ).rows[0];
  };
  const { nowMs } = context(lineupOf([]));
  const later = nowMs + 3_600_000n;

  it("says when an On row leaves, without dimming or a shelf line", () => {
    const row = rowOfChange({ leavesAtMs: later });
    expect([rowStatus(row), rowNote(row)]).toEqual([
      "",
      `Leaves at ${at(later)}`,
    ]);
    expect(row.shelfReason).toBeNull();
  });

  it("is on the shelf once its time to leave has passed", () => {
    expect(rowOfChange({ leavesAtMs: nowMs }).group).toBe("shelf");
  });

  it("says when a channel waiting for the next day starts", () => {
    const row = rowOfChange({ onSinceMs: later }, [
      "leftovers:one",
      "EmptyToday",
    ]);
    expect(rowStatus(row)).toBe(`Starts at ${at(later)}`);
  });
});

describe("channelsKey in the list", () => {
  function threeRows(): { ctx: ChannelsContext; screen: ChannelsScreen } {
    const lineup = lineupOf([
      leftoversChannel("leftovers:one", 100),
      leftoversChannel("leftovers:two", 200),
      leftoversChannel("leftovers:three", 300),
    ]);
    const ctx = context(lineup);
    return { ctx, screen: openChannels(ctx, []) };
  }

  it("opens with the focus on the first row and nothing else set", () => {
    const { screen } = threeRows();
    expect(screen.rows.map((row) => row.id)).toEqual([
      "leftovers:one",
      "leftovers:two",
      "leftovers:three",
    ]);
    expect(screen.focus).toBe("leftovers:one");
    expect(screen.panel).toBeNull();
    expect(screen.picker).toBeNull();
    expect(screen.message).toBe("");
    expect(screen.changed).toBe(false);
    expect(screen.choices).toEqual([]);
  });

  it("opens on the switch or Reset when asked to", () => {
    const { ctx } = threeRows();
    for (const focus of ["household", "reset"]) {
      expect(openChannels(ctx, [], false, null, focus).focus).toBe(focus);
    }
  });

  it("opens on the Reset row when the lineup holds no row", () => {
    const lineup = lineupOf([]);
    const ctx = context(lineup);
    const screen = openChannels(ctx, []);
    expect(screen.rows).toEqual([]);
    expect(screen.focus).toBe("reset");
    expect(channelsKey(screen, "OK", ctx).screen.confirmingReset).toBe(true);
  });

  it("moves the focus and clamps at both ends", () => {
    const { ctx, screen } = threeRows();
    // The "Use my collections" switch stands above the first row.
    const top = channelsKey(screen, "up", ctx).screen;
    expect(top.focus).toBe("household");
    expect(channelsKey(top, "up", ctx).screen.focus).toBe("household");
    expect(channelsKey(top, "down", ctx).screen.focus).toBe("leftovers:one");
    let moved = channelsKey(screen, "down", ctx).screen;
    expect(moved.focus).toBe("leftovers:two");
    moved = channelsKey(moved, "down", ctx).screen;
    expect(moved.focus).toBe("leftovers:three");
    moved = channelsKey(moved, "down", ctx).screen;
    expect(moved.focus).toBe("reset");
    expect(channelsKey(moved, "down", ctx).screen.focus).toBe("reset");
    expect(channelsKey(moved, "up", ctx).screen.focus).toBe("leftovers:three");
  });

  it("turns the switch on OK, which asks the caller to store it, and OK again turns it back", () => {
    const { ctx, screen } = threeRows();
    const top = channelsKey(screen, "up", ctx).screen;
    expect(top.household).toBe(ctx.lineup.useMyCollections);
    const off = channelsKey(top, "OK", ctx);
    expect(off.screen.household).toBe(!top.household);
    expect(off.effects).toEqual([{ kind: "household", on: !top.household }]);
    const back = channelsKey(off.screen, "OK", ctx);
    expect(back.screen.household).toBe(top.household);
    expect(back.effects).toEqual([{ kind: "household", on: top.household }]);
  });

  it("leaves the screen on Back", () => {
    const { ctx, screen } = threeRows();
    expect(channelsKey(screen, "back", ctx).effects).toEqual([
      { kind: "close" },
    ]);
  });

  it("keeps IDs that differ only in case apart", () => {
    const { ctx, screen } = threeRows();
    expect(screen.rowIndex.get("leftovers:two")).toBe(1);
    expect(screen.rowIndex.get("LEFTOVERS:TWO")).toBeUndefined();
    // A focus that differs only in case from the second row is no row it knows, so the focus stands at the first.
    const stale: ChannelsScreen = { ...screen, focus: "LEFTOVERS:TWO" };
    expect(channelsKey(stale, "down", ctx).screen.focus).toBe("leftovers:two");
  });

  it("never changes the screen it was handed", () => {
    const { ctx, screen } = threeRows();
    const outcome = channelsKey(screen, "OK", ctx);
    expect(screen.panel).toBeNull();
    expect(screen.focus).toBe("leftovers:one");
    expect(outcome.screen.panel).toEqual({
      kind: "actions",
      id: "leftovers:one",
    });
  });
});

// --- the actions panel ------------------------------------------------------------------------------------------------

describe("channelsKey in the actions panel", () => {
  it("opens on the focused row and moves the choice, clamped", () => {
    const lineup = lineupOf([leftoversChannel("leftovers:one", 100)]);
    const ctx = context(lineup);
    let screen = openChannels(ctx, []);
    screen = channelsKey(screen, "OK", ctx).screen;
    expect(screen.panel).toEqual({ kind: "actions", id: "leftovers:one" });
    expect(screen.choice).toBe(0);
    expect(panelChoices(screen)).toEqual([
      "watch",
      "switchOff",
      "changeNumber",
      "about",
    ]);
    expect(channelsKey(screen, "down", ctx).screen.choice).toBe(1);
    expect(channelsKey(screen, "up", ctx).screen.choice).toBe(0);
    expect(channelsKey(screen, "up", ctx).screen.choice).toBe(0);
    const closed = channelsKey(screen, "back", ctx).screen;
    expect(closed.panel).toBeNull();
    expect(closed.focus).toBe("leftovers:one");
  });

  it("tunes the channel and leaves the screen on Watch", () => {
    const lineup = lineupOf([leftoversChannel("leftovers:one", 100)]);
    const ctx = context(lineup);
    let screen = openChannels(ctx, []);
    screen = channelsKey(screen, "OK", ctx).screen;
    const outcome = channelsKey(screen, "OK", ctx);
    expect(outcome.effects).toEqual([
      { kind: "watch", channelId: "leftovers:one" },
      { kind: "close" },
    ]);
    expect(outcome.screen.panel).toBeNull();
  });
});

// --- switching off and on ---------------------------------------------------------------------------------------------

describe("the properties sheet (Fire `ChannelPropertiesSheet`)", () => {
  const lineup = lineupOf([
    leftoversChannel("leftovers:one", 100),
    leftoversChannel("leftovers:shelf", 200, { state: "shelf" }),
  ]);
  const ctx = context(lineup);
  const about = (id: string, readOnly = false) => {
    const screen = focusRow(ctx, openChannels(ctx, [], readOnly), id);
    return channelsKey(choose(ctx, screen, "about"), "OK", ctx).screen;
  };

  it("opens from the actions panel with the row's actions but About", () => {
    const screen = about("leftovers:one");
    expect(screen.about).toBe("leftovers:one");
    expect(screen.panel).toBeNull();
    expect(panelChoices(screen)).toEqual([
      "watch",
      "switchOff",
      "changeNumber",
    ]);
  });

  it("goes back to the list on Back, the focus still on the row", () => {
    const out = channelsKey(about("leftovers:shelf"), "back", ctx);
    expect(out.effects).toEqual([]);
    expect(out.screen.about).toBeNull();
    expect(out.screen.focus).toBe("leftovers:shelf");
  });

  it("applies a change and stays open with the new actions", () => {
    const out = channelsKey(about("leftovers:shelf"), "OK", ctx);
    expect(out.effects.map((effect) => effect.kind)).toEqual(["save"]);
    expect(out.screen.about).toBe("leftovers:shelf");
    // No Watch yet: nothing is planned for it (#722).
    expect(panelChoices(out.screen)[0]).toBe("switchOff");
  });

  it("keeps the sheet under the number panel, and Back closes the panel only", () => {
    let screen = about("leftovers:shelf");
    screen = channelsKey(screen, "down", ctx).screen;
    screen = channelsKey(screen, "OK", ctx).screen;
    expect(screen.panel?.kind).toBe("number");
    screen = channelsKey(screen, "back", ctx).screen;
    expect(screen.panel).toBeNull();
    expect(screen.about).toBe("leftovers:shelf");
  });

  it("closes only the panel on Cancel, the sheet staying up", () => {
    const optIn = optInRecipe();
    const gated = lineupOf([starterChannel(optIn, { state: "shelf" })]);
    const gatedCtx = context(gated);
    let screen = choose(gatedCtx, openChannels(gatedCtx, []), "about");
    screen = channelsKey(screen, "OK", gatedCtx).screen;
    // Switch on, which asks first; Cancel is under the focus.
    screen = channelsKey(screen, "OK", gatedCtx).screen;
    expect(screen.panel?.kind).toBe("confirmOptIn");
    screen = channelsKey(screen, "OK", gatedCtx).screen;
    expect(screen.panel).toBeNull();
    expect(screen.about).toBe(starterId(optIn));
  });

  it("opened from the guide, leaves the screen when the sheet is left", () => {
    const screen = openChannels(ctx, [], false, "leftovers:one");
    expect(screen.about).toBe("leftovers:one");
    expect(channelsKey(screen, "back", ctx).effects).toEqual([
      { kind: "close" },
    ]);
  });

  it("opened from the guide, leaves the screen by Cancel too", () => {
    const screen = openChannels(ctx, [], true, "leftovers:shelf");
    expect(panelChoices(screen)).toEqual(["cancel"]);
    expect(channelsKey(screen, "OK", ctx).effects).toEqual([{ kind: "close" }]);
  });

  it("scrolls what is above the actions when Up or Down runs out of them", () => {
    const screen = openChannels(ctx, [], false, "leftovers:shelf");
    expect(channelsKey(screen, "up", ctx).effects).toEqual([
      { kind: "scrollSheet", down: false },
    ]);
    const last = { ...screen, choice: panelChoices(screen).length - 1 };
    expect(channelsKey(last, "down", ctx).effects).toEqual([
      { kind: "scrollSheet", down: true },
    ]);
  });

  it("watches and closes from the sheet", () => {
    const out = channelsKey(about("leftovers:one"), "OK", ctx);
    expect(out.effects).toEqual([
      { kind: "watch", channelId: "leftovers:one" },
      { kind: "close" },
    ]);
  });

  it("offers only Watch on a read-only lineup, and Cancel where there is nothing to do", () => {
    expect(panelChoices(about("leftovers:one", true))).toEqual(["watch"]);
    const none = about("leftovers:shelf", true);
    expect(panelChoices(none)).toEqual(["cancel"]);
    expect(channelsKey(none, "OK", ctx).screen.about).toBeNull();
  });
});

describe("channelsKey switching a channel off", () => {
  const lineup = () =>
    lineupOf([
      leftoversChannel("leftovers:one", 100),
      leftoversChannel("leftovers:two", 200),
    ]);

  it("saves the choices and moves the row to Off", () => {
    const ctx = context(lineup());
    let screen = openChannels(ctx, []);
    screen = choose(ctx, screen, "switchOff");
    const outcome = channelsKey(screen, "OK", ctx);
    expect(outcome.effects).toEqual([
      {
        kind: "save",
        edit: { kind: "switchOff", id: channelId("leftovers:one") },
        choices: [
          {
            id: "leftovers:one",
            state: "userHidden",
            numberOverride: null,
            optInConfirmed: false,
          },
        ],
      },
    ]);
    expect(outcome.screen.changed).toBe(true);
    expect(outcome.screen.focus).toBe("leftovers:one");
    expect(rowOfScreen(outcome.screen, "leftovers:one").group).toBe("off");
    expect(rowStatus(rowOfScreen(outcome.screen, "leftovers:one"))).toBe("");
  });
});

describe("channelsKey switching a channel on", () => {
  it("saves the choice without consent for a channel that is not opt-in", () => {
    const lineup = lineupOf([
      leftoversChannel("leftovers:one", 100),
      leftoversChannel("leftovers:shelf", 200, { state: "shelf" }),
    ]);
    const ctx = context(lineup);
    let screen = focusRow(ctx, openChannels(ctx, []), "leftovers:shelf");
    expect(panelChoices(choose(ctx, screen, "switchOn"))).toEqual([
      "switchOn",
      "changeNumber",
      "about",
    ]);
    screen = choose(ctx, screen, "switchOn");
    const outcome = channelsKey(screen, "OK", ctx);
    expect(outcome.effects).toEqual([
      {
        kind: "save",
        edit: {
          kind: "switchOn",
          id: channelId("leftovers:shelf"),
          confirmedOptIn: false,
        },
        choices: [
          {
            id: "leftovers:shelf",
            state: "on",
            numberOverride: null,
            optInConfirmed: false,
          },
        ],
      },
    ]);
    expect(rowOfScreen(outcome.screen, "leftovers:shelf").group).toBe("on");
  });

  it("asks before switching on an opt-in channel, with Cancel focused, and stores consent only when confirmed", () => {
    const optIn = optInRecipe();
    const id = starterId(optIn);
    const lineup = lineupOf([starterChannel(optIn, { state: "shelf" })]);
    const ctx = context(lineup);
    let screen = openChannels(ctx, []);
    screen = choose(ctx, screen, "switchOn");
    // Cancel first: nothing happens and no consent is stored.
    const asked = channelsKey(screen, "OK", ctx);
    expect(asked.effects).toEqual([]);
    expect(asked.screen.panel).toEqual({ kind: "confirmOptIn", id });
    expect(asked.screen.choice).toBe(1);
    expect(panelChoices(asked.screen)).toEqual(["confirm", "cancel"]);
    const cancelled = channelsKey(asked.screen, "OK", ctx);
    expect(cancelled.effects).toEqual([]);
    expect(cancelled.screen.panel).toBeNull();
    expect(cancelled.screen.choices).toEqual([]);
    expect(rowOfScreen(cancelled.screen, id).group).toBe("shelf");
    // Then the question again, with the confirmation under the focus.
    const askedAgain = channelsKey(
      choose(ctx, cancelled.screen, "switchOn"),
      "OK",
      ctx,
    );
    expect(askedAgain.screen.panel).toEqual({ kind: "confirmOptIn", id });
    const focused = channelsKey(askedAgain.screen, "up", ctx).screen;
    expect(focused.choice).toBe(0);
    const confirmed = channelsKey(focused, "OK", ctx);
    expect(confirmed.effects).toEqual([
      {
        kind: "save",
        edit: {
          kind: "switchOn",
          id: channelId(id),
          confirmedOptIn: true,
        },
        choices: [
          {
            id,
            state: "on",
            numberOverride: null,
            optInConfirmed: true,
          },
        ],
      },
    ]);
    expect(rowOfScreen(confirmed.screen, id).group).toBe("on");
  });

  it("refuses to switch off the only channel that is on", () => {
    const lineup = lineupOf([leftoversChannel("leftovers:only", 100)]);
    const ctx = context(lineup);
    let screen = openChannels(ctx, []);
    screen = choose(ctx, screen, "switchOff");
    const outcome = channelsKey(screen, "OK", ctx);
    expect(outcome.effects).toEqual([]);
    expect(outcome.screen.message).toBe("Keep at least one channel on.");
    expect(outcome.screen.panel).toBeNull();
    expect(rowOfScreen(outcome.screen, "leftovers:only").group).toBe("on");
    // The next key clears the message.
    expect(channelsKey(outcome.screen, "down", ctx).screen.message).toBe("");
  });
});

// --- the number -------------------------------------------------------------------------------------------------------

describe("channelsKey changing a number", () => {
  function twoOn(): { ctx: ChannelsContext; screen: ChannelsScreen } {
    const lineup = lineupOf([
      leftoversChannel("leftovers:one", 100),
      leftoversChannel("leftovers:two", 200),
    ]);
    const ctx = context(lineup);
    return { ctx, screen: openChannels(ctx, []) };
  }

  it("opens on the number the row shows and saves the number the viewer picks", () => {
    const { ctx, screen } = twoOn();
    const opened = channelsKey(
      choose(ctx, screen, "changeNumber"),
      "OK",
      ctx,
    ).screen;
    expect(opened.panel).toEqual({ kind: "number", id: "leftovers:one" });
    expect(pickerValue(opened.picker ?? pickerOf(null))).toBe(100);
    const asked = askNumber(ctx, opened, 640);
    expect(asked.effects).toEqual([
      {
        kind: "save",
        edit: {
          kind: "setNumber",
          id: channelId("leftovers:one"),
          number: 640,
          swapWith: null,
        },
        choices: [
          {
            id: "leftovers:one",
            state: "on",
            numberOverride: 640,
            optInConfirmed: false,
          },
        ],
      },
    ]);
    const row = rowOfScreen(asked.screen, "leftovers:one");
    expect(row.number).toBe(640);
    expect(row.hasOverride).toBe(true);
    expect(asked.screen.focus).toBe("leftovers:one");
  });

  it("closes the picker on Back without saving", () => {
    const { ctx, screen } = twoOn();
    const opened = channelsKey(
      choose(ctx, screen, "changeNumber"),
      "OK",
      ctx,
    ).screen;
    const closed = channelsKey(opened, "back", ctx);
    expect(closed.effects).toEqual([]);
    expect(closed.screen.panel).toBeNull();
    expect(rowOfScreen(closed.screen, "leftovers:one").number).toBe(100);
  });

  it("asks before taking a number a channel the viewer made holds, then swaps", () => {
    const mine = createLineupChannel({
      id: channelId("custom:mine"),
      defaultNumber: 200,
      numberOverride: null,
      nameOverride: null,
      state: "on",
      source: customSource(rulesOf(kidRecipe())),
      onSinceMs: NOW_MS - 3_600_000n,
      chosenByViewer: true,
    });
    const lineup = lineupOf([leftoversChannel("leftovers:one", 100), mine]);
    const ctx = context(lineup);
    const asked = askNumber(
      ctx,
      channelsKey(choose(ctx, openChannels(ctx, []), "changeNumber"), "OK", ctx)
        .screen,
      200,
    );
    expect(asked.effects).toEqual([]);
    expect(asked.screen.panel).toMatchObject({
      kind: "swap",
      id: "leftovers:one",
      number: 200,
      holder: "custom:mine",
      toDefault: false,
    });
    expect(asked.screen.choice).toBe(0);
    const swapped = channelsKey(asked.screen, "OK", ctx);
    expect(swapped.effects).toHaveLength(1);
    expect(rowOfScreen(swapped.screen, "leftovers:one").number).toBe(200);
    expect(rowOfScreen(swapped.screen, "custom:mine").number).toBe(100);
  });

  it("says a number a channel the viewer did not make holds is taken, with no swap", () => {
    mockPro.on = false;
    const lineup = lineupOf([
      mine("custom:one", 100),
      leftoversChannel("leftovers:two", 200),
    ]);
    const ctx = context(lineup);
    const screen = openChannels(ctx, []);
    const asked = askNumber(
      ctx,
      channelsKey(choose(ctx, screen, "changeNumber"), "OK", ctx).screen,
      200,
    );
    expect(asked.effects).toEqual([]);
    expect(asked.screen.panel).toBeNull();
    expect(asked.screen.message).toBe("That number is taken. Choose another.");
  });

  const holderOf = (
    id: string,
    source: LineupChannel["source"],
  ): LineupChannel =>
    createLineupChannel({
      id: channelId(id),
      defaultNumber: 200,
      numberOverride: null,
      nameOverride: null,
      state: "on",
      source,
      onSinceMs: NOW_MS - 3_600_000n,
      chosenByViewer: true,
    });

  it.each([
    [
      "a retired built-in kept as custom",
      holderOf("leftovers:two", customSource(rulesOf(kidRecipe()))),
    ],
    [
      "a custom channel that cannot be read",
      holderOf("custom:odd", unusableSource("{}")),
    ],
  ])("offers no swap with %s", (_name, holder) => {
    mockPro.on = false;
    const lineup = lineupOf([mine("custom:one", 100), holder]);
    const ctx = context(lineup);
    const asked = askNumber(
      ctx,
      channelsKey(choose(ctx, openChannels(ctx, []), "changeNumber"), "OK", ctx)
        .screen,
      200,
    );
    expect(asked.screen.panel).toBeNull();
    expect(asked.screen.message).toBe("That number is taken. Choose another.");
  });

  it("offers no swap for a default number a channel the viewer did not make holds", () => {
    mockPro.on = false;
    const lineup = lineupOf([
      mine("custom:one", 200, 100),
      leftoversChannel("leftovers:two", 300, { numberOverride: 200 }),
    ]);
    const ctx = context(lineup);
    const asked = channelsKey(
      choose(ctx, openChannels(ctx, []), "defaultNumber"),
      "OK",
      ctx,
    );
    expect(asked.screen.panel).toBeNull();
    expect(asked.screen.message).toBe("That number is taken.");
  });

  it("refuses a number in the Kids band for a grown-up channel", () => {
    const { ctx, screen } = twoOn();
    const asked = askNumber(
      ctx,
      channelsKey(choose(ctx, screen, "changeNumber"), "OK", ctx).screen,
      5,
    );
    expect(asked.effects).toEqual([]);
    expect(asked.screen.message).toBe("Numbers 1 to 33 are for Tots channels.");
    expect(asked.screen.panel).toBeNull();
    expect(rowOfScreen(asked.screen, "leftovers:one").number).toBe(100);
  });

  it.each([
    [
      "teen",
      "Teens channels start at channel 67. Please use a channel in a higher tier.",
    ],
    [
      "general",
      "Channels 1-99 are reserved for Family Mode stations. Please use a channel in a higher tier.",
    ],
  ])(
    "refuses a number below a %s channel's floor as Fire words it",
    (band, text) => {
      const recipe = recipeWith((r) => r.band === band && !r.optIn);
      const lineup = lineupOf([
        starterChannel(recipe, { numberOverride: 150 }),
        leftoversChannel("leftovers:two", 200),
      ]);
      const ctx = context(lineup);
      const asked = askNumber(
        ctx,
        channelsKey(
          choose(ctx, openChannels(ctx, []), "changeNumber"),
          "OK",
          ctx,
        ).screen,
        BAND_NUMBERS[band as Band].first - 1,
      );
      expect(asked.effects).toEqual([]);
      expect(asked.screen.message).toBe(text);
    },
  );

  // No key press reaches the family line: everything under 34 is the Tots band, whose refusal comes first.
  it("words the Kids floor as Fire does", () => {
    expect(needsText("family")).toBe(
      "Kids channels start at channel 34. Please use a channel in a higher tier.",
    );
  });

  it("refuses 000 with the range copy", () => {
    const { ctx, screen } = twoOn();
    const asked = askNumber(
      ctx,
      channelsKey(choose(ctx, screen, "changeNumber"), "OK", ctx).screen,
      0,
    );
    expect(asked.effects).toEqual([]);
    expect(asked.screen.message).toBe("Choose a number from 1 to 999.");
    expect(asked.screen.panel).toBeNull();
  });

  it("goes back to the default number", () => {
    const { ctx, screen } = twoOn();
    const moved = askNumber(
      ctx,
      channelsKey(choose(ctx, screen, "changeNumber"), "OK", ctx).screen,
      640,
    );
    expect(rowOfScreen(moved.screen, "leftovers:one").hasOverride).toBe(true);
    const actions = channelsKey(moved.screen, "OK", ctx).screen;
    expect(panelChoices(actions)).toEqual([
      "watch",
      "switchOff",
      "changeNumber",
      "defaultNumber",
      "about",
    ]);
    const outcome = channelsKey(
      choose(ctx, moved.screen, "defaultNumber"),
      "OK",
      ctx,
    );
    expect(outcome.effects).toHaveLength(1);
    const row = rowOfScreen(outcome.screen, "leftovers:one");
    expect(row.number).toBe(100);
    expect(row.hasOverride).toBe(false);
  });
});

// --- the reset question -----------------------------------------------------------------------------------------------

describe("channelsKey and the reset question", () => {
  it("asks with Cancel focused, and Reset stays on the screen", () => {
    const lineup = lineupOf([leftoversChannel("leftovers:one", 100)]);
    const ctx = context(lineup);
    let screen = channelsKey(openChannels(ctx, []), "down", ctx).screen;
    expect(screen.focus).toBe("reset");
    screen = channelsKey(screen, "OK", ctx).screen;
    expect(screen.confirmingReset).toBe(true);
    expect(screen.choice).toBe(1);
    expect(panelChoices(screen)).toEqual(["confirm", "cancel"]);
    const cancelled = channelsKey(screen, "OK", ctx);
    expect(cancelled.effects).toEqual([]);
    expect(cancelled.screen.confirmingReset).toBe(false);
    const again = channelsKey(cancelled.screen, "OK", ctx).screen;
    const focused = channelsKey(again, "up", ctx).screen;
    expect(focused.choice).toBe(0);
    const outcome = channelsKey(focused, "OK", ctx);
    expect(outcome.effects).toEqual([{ kind: "reset" }]);
    expect(outcome.screen.confirmingReset).toBe(false);
  });
});

describe("a read-only screen (Fire's LineupAccess.ReadOnly)", () => {
  const lineup = lineupOf([leftoversChannel("leftovers:one", 100)]);
  const ctx = context(lineup);
  const open = () => openChannels(ctx, [], true);

  it("offers no change on a row", () => {
    const panel = channelsKey(open(), "OK", ctx).screen;
    expect(panel.panel?.kind).toBe("actions");
    for (const choice of panelChoices(panel)) {
      expect(["watch", "about"]).toContain(choice);
    }
  });

  it("neither turns the switch nor asks to reset", () => {
    for (const key of ["up", "down"] as const) {
      const at = channelsKey(open(), key, ctx).screen;
      const out = channelsKey(at, "OK", ctx);
      expect(out.effects).toEqual([]);
      expect(out.screen.household).toBe(at.household);
      expect(out.screen.confirmingReset).toBe(false);
    }
  });
});

describe("leftovers names (#126)", () => {
  it("names a leftovers channel from the leftovers recipes, as the guide does", () => {
    const lineup = lineupOf([
      leftoversChannel("leftovers:odds-and-ends", 199, {
        recipeKey: "odds-and-ends",
      }),
      leftoversChannel("leftovers:kids-odds-and-ends", 99, {
        recipeKey: "kids-odds-and-ends",
      }),
    ]);
    const rows = rowsOf(lineup, context(lineup));
    const names = new Map(rows.map((row) => [row.id, row.name]));
    expect(names.get("leftovers:odds-and-ends")).toBe("Odds & Ends");
    expect(names.get("leftovers:kids-odds-and-ends")).toBe("Tots' Odds & Ends");
  });
});

describe("a channel rules' name (review of #129)", () => {
  function namedStarter(name: string): LineupChannel {
    const recipe = plainRecipe();
    return createLineupChannel({
      id: LineupIds.starter(recipe.key),
      defaultNumber: recipe.number,
      numberOverride: null,
      nameOverride: null,
      state: "on",
      source: starterSource({
        recipeKey: recipe.key,
        edited: true,
        rules: { ...rulesOf(recipe), name },
      }),
      onSinceMs: NOW_MS - 3_600_000n,
      chosenByViewer: false,
      shelfReason: null,
    });
  }

  it("is cleaned of bidi controls and cut to 40 characters", () => {
    const channel = namedStarter(`\u202Esynthetic\u2066${"x".repeat(60)}`);
    const lineup = lineupOf([channel]);
    const [row] = rowsOf(lineup, context(lineup));
    expect(row?.name).toBe(`synthetic${"x".repeat(31)}`);
  });

  it("falls back to the channel ID when it is only characters that draw as nothing", () => {
    const channel = namedStarter("\u3164\u00AD\uFE0F\u{E0041}\u115F\u2800");
    const lineup = lineupOf([channel]);
    const [row] = rowsOf(lineup, context(lineup));
    expect(row?.name).toBe(channel.id.value);
  });
});

describe("a row's mark key", () => {
  // The reference's ChannelsMarksTest: a row takes its channel's recipe key, whatever the group, and a custom
  // channel has none.
  const custom = (id: string, state: ChannelState): LineupChannel =>
    createLineupChannel({
      id: channelId(id),
      defaultNumber: 620,
      numberOverride: null,
      nameOverride: null,
      state,
      source: customSource(rulesOf(kidRecipe())),
      onSinceMs: NOW_MS - 3_600_000n,
      chosenByViewer: true,
    });

  it("is a starter's or a leftovers channel's recipe key", () => {
    const recipe = kidRecipe();
    const lineup = lineupOf([
      starterChannel(recipe),
      leftoversChannel("leftovers:example", 100, { recipeKey: "example-key" }),
    ]);
    const rows = rowsOf(lineup, context(lineup));
    expect(rowById(rows, starterId(recipe)).markKey).toBe(recipe.key);
    expect(rowById(rows, "leftovers:example").markKey).toBe("example-key");
  });

  it("is null for a custom channel, so it shows initials", () => {
    const lineup = lineupOf([custom("custom:mine", "on")]);
    expect(rowsOf(lineup, context(lineup))[0].markKey).toBeNull();
  });

  it("is null for a channel the app cannot read", () => {
    const lineup = lineupOf([
      createLineupChannel({
        id: channelId("custom:odd"),
        defaultNumber: 621,
        numberOverride: null,
        nameOverride: null,
        state: "on",
        source: unusableSource("{}"),
        onSinceMs: NOW_MS - 3_600_000n,
        chosenByViewer: false,
      }),
    ]);
    expect(rowsOf(lineup, context(lineup))[0].markKey).toBeNull();
  });

  it("is kept whatever the group", () => {
    const recipe = kidRecipe();
    const lineup = lineupOf([starterChannel(recipe, { state: "userHidden" })]);
    const row = rowsOf(lineup, context(lineup))[0];
    expect(row.group).toBe("off");
    expect(row.markKey).toBe(recipe.key);
  });
});

describe("a row's labels (Fire labelsOf)", () => {
  it("says Tots for a kids channel and Everything else for leftovers, in brackets", () => {
    const recipe = kidRecipe();
    const lineup = lineupOf([
      starterChannel(recipe),
      leftoversChannel("leftovers:example", 100),
    ]);
    const rows = rowsOf(lineup, context(lineup));
    const kid = rowById(rows, starterId(recipe));
    expect(kid.kid).toBe(true);
    expect(kid.labels).toBe("(Tots)");
    expect(rowById(rows, "leftovers:example").labels).toBe("(Everything else)");
  });
});

describe("custom channels in a lineup without Pro", () => {
  beforeEach(() => {
    mockPro.on = false;
  });
  const custom = (
    n: number,
    state: ChannelState,
    adult = false,
  ): LineupChannel =>
    createLineupChannel({
      id: channelId(`custom:${n}`),
      defaultNumber: 620 + n,
      numberOverride: null,
      nameOverride: null,
      state,
      source: customSource(withAdultMark(rulesOf(kidRecipe()), adult)),
      onSinceMs: NOW_MS - 3_600_000n,
      chosenByViewer: true,
    });
  const six = [1, 2, 3, 4, 5, 6].map((n) => custom(n, "on"));

  it("lists only the free number of them, the lowest IDs, and keeps the rest in the lineup", () => {
    const lineup = lineupOf([...six].reverse());
    expect(rowsOf(lineup, context(lineup)).map((r) => r.id)).toEqual(
      [1, 2, 3, 4, 5].map((n) => `custom:${n}`),
    );
    expect(lineup.channels).toHaveLength(6);
  });

  it("says a number an unlisted one holds is taken, and offers no swap", () => {
    const lineup = lineupOf([mine("custom:0", 100), ...six]);
    const ctx = context(lineup);
    const screen = openChannels(ctx, [], false);
    const picking = channelsKey(
      choose(ctx, screen, "changeNumber"),
      "OK",
      ctx,
    ).screen;
    const asked = askNumber(ctx, picking, 626);
    expect(asked.effects).toEqual([]);
    expect(asked.screen.panel).toBeNull();
    expect(asked.screen.message).toBe("That number is taken. Choose another.");
  });

  it("says it shorter when an unlisted one holds the default number", () => {
    const lineup = lineupOf([mine("custom:0", 626, 100), ...six]);
    const ctx = context(lineup);
    const asked = channelsKey(
      choose(ctx, openChannels(ctx, []), "defaultNumber"),
      "OK",
      ctx,
    );
    expect(asked.screen.panel).toBeNull();
    expect(asked.screen.message).toBe("That number is taken.");
  });

  it("asks before switching on a copy of an adult channel, and confirms it as consent", () => {
    const lineup = lineupOf([custom(1, "userHidden", true), custom(2, "on")]);
    const ctx = context(lineup);
    expect(rowById(rowsOf(lineup, ctx), "custom:1").optIn).toBe(true);
    expect(rowById(rowsOf(lineup, ctx), "custom:2").optIn).toBe(false);
    // The one that is off is listed after the one that is on.
    const below = channelsKey(openChannels(ctx, []), "down", ctx).screen;
    const screen = choose(ctx, below, "switchOn");
    const asked = channelsKey(screen, "OK", ctx).screen;
    expect(asked.panel).toEqual({ kind: "confirmOptIn", id: "custom:1" });
    const focused = channelsKey(asked, "up", ctx).screen;
    expect(channelsKey(focused, "OK", ctx).effects).toMatchObject([
      { kind: "save", edit: { kind: "switchOn", confirmedOptIn: true } },
    ]);
  });
});

describe("focusAfterDelete (Fire `mended`)", () => {
  const rows = ["a", "b", "c"].map((id) => ({ id })) as never;

  it("lands on the neighbouring row once the core's delete is in", () => {
    const lineup = lineupOf([
      mine("custom:one", 10),
      mine("custom:two", 11),
      mine("custom:three", 12),
    ]);
    const plan = deletePlan(lineup, channelId("custom:two"));
    if (plan.kind !== "edit") throw new Error("The delete was refused");
    const outcome = LineupEdits.apply(
      lineup,
      plan.edit,
      NOW_MS,
      BOUNDARY_MS,
      StarterCatalog,
    );
    if (outcome.kind === "refused") throw new Error("The delete did not apply");
    const focus = focusAfterDelete(
      rowsOf(lineup, context(lineup)),
      "custom:two",
    );
    const after = context(outcome.lineup);
    const screen = openChannels(after, [], false, null, focus);
    expect(screen.rows.map((row) => row.id)).toEqual([
      "custom:one",
      "custom:three",
    ]);
    expect(screen.focus).toBe("custom:three");
  });

  it("takes the row that moves into its place, the last one, else Reset", () => {
    expect(focusAfterDelete(rows, "b")).toBe("c");
    expect(focusAfterDelete(rows, "c")).toBe("b");
    expect(focusAfterDelete([{ id: "a" }] as never, "a")).toBe("reset");
  });
});

describe("a free viewer and what is part of Pro (Fire `proNeedOf`)", () => {
  beforeEach(() => {
    mockPro.on = false;
  });

  it.each(["switchOff", "changeNumber"] as const)(
    "shows the note for %s on a built-in channel and changes nothing",
    (name) => {
      const lineup = lineupOf([leftoversChannel("leftovers:one", 100)]);
      const ctx = context(lineup);
      const out = channelsKey(
        choose(ctx, openChannels(ctx, []), name),
        "OK",
        ctx,
      );
      expect(out.effects).toEqual([]);
      expect(out.screen.lineup).toBe(lineup);
      expect(panelTitle(out.screen)).toContain("part of StationBreak Pro");
      expect(panelLabels(out.screen)).toEqual(["OK"]);
      const closed = channelsKey(out.screen, "OK", ctx).screen;
      expect(closed.panel).toBeNull();
      expect(closed.focus).toBe("leftovers:one");
    },
  );

  it("shows the note for Reset channels instead of the question", () => {
    const lineup = lineupOf([]);
    const ctx = context(lineup);
    const out = channelsKey(openChannels(ctx, []), "OK", ctx);
    expect(out.screen.confirmingReset).toBe(false);
    expect(panelTitle(out.screen)).toBe(
      "Resetting your channels is part of StationBreak Pro.",
    );
    expect(channelsKey(out.screen, "back", ctx).screen.panel).toBeNull();
  });
});
