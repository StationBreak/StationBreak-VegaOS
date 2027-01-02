// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// "Copy to customise" (#90), from the row's action to the stored copy. Synthetic data: the recipes are picked by band and
// flag, never by name, over made-up server and user IDs and no library.

import React from "react";
import { GuideThemeProvider } from "../layout/GuideThemeContext";
import type { GuideTheme } from "../layout/guideTheme";
import { SET_COLORS } from "../layout/setTheme";
import { Dimensions, StyleSheet, View } from "react-native";
import { pictureRect } from "../layout/pictureRect";
import { safeInsets } from "../layout/screenFit";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import {
  createLineup,
  createLineupChannel,
  LineupIds,
  starterSource,
} from "@stationbreak/core/src/engine/lineup/lineup";
import { LineupEdits } from "@stationbreak/core/src/engine/lineup/lineupEdits";
import { RecipeResolver } from "@stationbreak/core/src/engine/lineup/recipeResolver";
import { StarterCatalog } from "@stationbreak/core/src/engine/lineup/starterCatalog";
import { canonicalId } from "@stationbreak/core/src/model/types";
import {
  NO_LIBRARY,
  NO_NAMES,
} from "@stationbreak/core/src/testing/catalogFixtures";
import {
  parseSeed,
  channelId,
  type ChannelDraft,
  type Lineup,
  type LineupEdit,
  freeNumbers,
} from "@stationbreak/core";
import { createPlan, draftEdit, savePlan } from "./channelEdit";
import type { ChannelLibrary } from "./channelSources";
import type { LineupResult } from "../data/lineupSource";
import {
  copySummary,
  copyRandom,
  copyRefusalText,
  draftCopy,
  type ChannelCopy,
} from "./channelCopy";
import {
  actionsOf,
  channelsKey,
  HOUSEHOLD_FOCUS,
  NEW_FOCUS,
  openChannels,
  panelChoices,
  rowsOf,
  type ChannelsContext,
} from "./channelsModel";
import {
  BUILDER_LINE_MS,
  BUILDER_WAIT_MS,
  ChannelsRoute,
} from "./ChannelsRoute";
import { usePictureLabelCovered } from "../guide/labelCover";

jest.mock("../kids/pbkdfPort", () => ({
  findPbkdfPort: () => ({
    randomBytes: async (n: number) => new Uint8Array(n).fill(0xab),
  }),
}));

let mockList: {
  onCopy: (id: string) => void;
  onEdit: (id: string) => void;
  onNew: () => void;
  onSave: (choices: unknown[], edit: unknown) => void;
  onMoved: () => void;
  gettingReady?: boolean;
  notice?: string | null;
  onReset: () => void;
  onClose: () => void;
  onHousehold: (on: boolean) => void;
  onWatch: (id: string) => void;
  ctx: ChannelsContext;
  focus: string | null;
  library?: unknown;
} | null = null;
jest.mock("./ChannelsScreen", () => ({
  ChannelsScreen: (props: typeof mockList) => {
    mockList = props;
    return null;
  },
}));
let mockSheet: {
  draft: ChannelDraft;
  copy?: boolean;
  preview: { origin?: { value: string } };
  onBack: () => void;
  library?: unknown;
  message: string | null;
  onSave: (draft: ChannelDraft) => void;
  onReshuffle: () => void;
  onDelete: () => void;
} | null = null;
jest.mock("./EditChannelScreen", () => ({
  EditChannelScreen: (props: typeof mockSheet) => {
    mockSheet = props;
    return null;
  },
}));
let mockLook: unknown;
jest.mock("./NewChannelScreen", () => ({
  NewChannelScreen: (props: typeof mockSheet) => {
    const { useContext } = jest.requireActual("react");
    mockLook = {
      set: useContext(jest.requireActual("../setup/SetupFrame").SetLookContext),
      colors: jest
        .requireActual("../layout/GuideThemeContext")
        .useGuideColors(),
    };
    mockSheet = props;
    return null;
  },
}));
const mockReplanned = jest.fn((): Promise<unknown> =>
  Promise.resolve("planned"),
);
jest.mock("./replanned", () => ({
  numberOfChannel: () => 700,
  replanned: () => mockReplanned(),
}));

const SERVER = canonicalId("0".repeat(32));
const recipe = StarterCatalog.recipes.find((r) => !r.optIn)!;
const ID = LineupIds.starter(recipe.key);
const LINEUP: Lineup = createLineup({
  serverId: SERVER,
  userId: canonicalId("1".repeat(32)),
  catalogVersion: 3,
  utcOffsetMinutes: 0,
  finalised: true,
  channels: [
    createLineupChannel({
      id: ID,
      defaultNumber: recipe.number,
      numberOverride: null,
      nameOverride: null,
      state: "on",
      source: starterSource({
        recipeKey: recipe.key,
        edited: false,
        rules: RecipeResolver.resolve(recipe, SERVER, 0, NO_NAMES, NO_LIBRARY),
      }),
      onSinceMs: 0n,
      chosenByViewer: false,
      shelfReason: null,
    }),
  ],
});
const CTX: ChannelsContext = {
  lineup: LINEUP,
  hidden: new Map(),
  nowMs: 1n,
  boundaryMs: 2n,
  canCopy: true,
};
const RANDOM = { newId: "a".repeat(32), seed: 5n };

const planOf = (lineup: Lineup, copy: ChannelCopy, name: string) =>
  createPlan(lineup, { ...copy.draft, name }, copy.newId, copy.origin);

// Save and watch on the builder's name step, under `name`.
const saveAs = (name: string) =>
  mockSheet!.onSave({ ...mockSheet!.draft, name });

const apply = (edit: LineupEdit): Lineup => {
  const out = LineupEdits.apply(LINEUP, edit, 1n, 2n);
  if (out.kind !== "applied") throw new Error(`refused: ${out.kind}`);
  return out.lineup;
};

async function watchCover(): Promise<() => boolean> {
  let covered = false;
  function Probe(): null {
    covered = usePictureLabelCovered();
    return null;
  }
  await act(async () => {
    create(<Probe />);
  });
  return () => covered;
}

describe("Copy to customise", () => {
  it("is offered for a built-in only where a copy can be saved", () => {
    const [row] = rowsOf(LINEUP, CTX);
    expect(actionsOf(row, true)).toContain("copy");
    expect(actionsOf(row)).not.toContain("copy");
    expect(actionsOf({ ...row, starter: false }, true)).not.toContain("copy");
  });

  it("asks the screen's owner to copy the channel", () => {
    let screen = channelsKey(openChannels(CTX, []), "OK", CTX).screen;
    for (let i = panelChoices(screen).indexOf("copy"); i > 0; i--) {
      screen = channelsKey(screen, "down", CTX).screen;
    }
    expect(channelsKey(screen, "OK", CTX).effects).toEqual([
      { kind: "copy", channelId: ID.value },
    ]);
  });

  it("makes a custom channel named as Fire names it, listed as Custom", () => {
    const copy = draftCopy(LINEUP, ID, RANDOM)!;
    expect(copy.draft.name).toMatch(/ \(copy\)$/);
    expect(copy.draft.seed).toBe(5n);
    const plan = planOf(LINEUP, copy, "Mine");
    if (plan.kind !== "edit") throw new Error(plan.reason.kind);
    const lineup = apply(plan.edit);
    const row = rowsOf(lineup, { ...CTX, lineup }).find(
      (r) => r.id === plan.id.value,
    )!;
    expect(row.name).toBe("Mine");
    expect(row.labels).toContain("Custom");
    expect(row.number).toBe(copy.draft.number);
  });

  it("fills a blank name from the first source", () => {
    const copy = draftCopy(LINEUP, ID, RANDOM)!;
    const plan = planOf(LINEUP, copy, "  ");
    if (plan.kind !== "edit") throw new Error(plan.reason.kind);
    const lineup = apply(plan.edit);
    const row = rowsOf(lineup, { ...CTX, lineup }).find(
      (r) => r.id === plan.id.value,
    )!;
    expect(row.name).toBe(copy.draft.sources[0].label);
  });

  it("keeps the rules the builder cannot show, which need the channel copied", () => {
    const copy = draftCopy(LINEUP, ID, RANDOM)!;
    const draft: ChannelDraft = {
      ...copy.draft,
      kept: [{ kind: "years", from: 1980, to: 1989 }],
    };
    expect(createPlan(LINEUP, draft, copy.newId).kind).toBe("refused");
    expect(createPlan(LINEUP, draft, copy.newId, copy.origin).kind).toBe(
      "edit",
    );
  });

  it("copies a Tots built-in into the Tots band, and says when the band has no free number", () => {
    const tots = StarterCatalog.recipes.find((r) => r.band === "kids")!;
    const id = LineupIds.starter(tots.key);
    const channel = createLineupChannel({
      ...LINEUP.channels[0],
      id,
      defaultNumber: tots.number,
      source: starterSource({
        recipeKey: tots.key,
        edited: false,
        rules: RecipeResolver.resolve(tots, SERVER, 0, NO_NAMES, NO_LIBRARY),
      }),
    });
    const lineup = createLineup({ ...LINEUP, channels: [channel] });
    const copy = draftCopy(lineup, id, RANDOM)!;
    expect(copy.draft.tier).toBe("tots");
    const free = freeNumbers(lineup, "tots");
    expect(free).toContain(copy.draft.number);
    const taken = createLineup({
      ...LINEUP,
      channels: [
        channel,
        ...free.map((number) =>
          createLineupChannel({
            ...channel,
            id: LineupIds.starter(`taken-${number}`),
            defaultNumber: number,
          }),
        ),
      ],
    });
    expect(freeNumbers(taken, "tots")).toEqual([]);
    const full = draftCopy(taken, id, RANDOM)!;
    expect(full.draft.number).toBeNull();
    const plan = createPlan(taken, full.draft, full.newId, full.origin);
    if (plan.kind !== "edit") throw new Error(plan.reason.kind);
    expect(LineupEdits.apply(taken, plan.edit, 1n, 2n).kind).not.toBe(
      "applied",
    );
  });

  it("says why an adult one, or one past the free five, is not copied", () => {
    expect(copyRefusalText(LINEUP, false)).toBeNull();
    expect(copyRefusalText(LINEUP, true)).toContain("Adult content");
    let lineup = LINEUP;
    for (let i = 0; i < 5; i++) {
      const copy = draftCopy(lineup, ID, {
        newId: `${i}`.repeat(32),
        seed: 1n,
      })!;
      const plan = planOf(lineup, copy, "Mine");
      if (plan.kind !== "edit") throw new Error(plan.reason.kind);
      const out = LineupEdits.apply(lineup, plan.edit, 1n, 2n);
      if (out.kind !== "applied") throw new Error(out.kind);
      lineup = out.lineup;
    }
    expect(copyRefusalText(lineup, false)).toContain("5 custom channels");
  });

  it("refuses the adult built-in itself without Pro, at the key press and in the builder", () => {
    const adult = StarterCatalog.recipes.find((r) => r.key === "after-hours")!;
    const id = LineupIds.starter(adult.key);
    const channel = createLineupChannel({
      id,
      defaultNumber: adult.number,
      numberOverride: null,
      nameOverride: null,
      state: "shelf",
      source: starterSource({
        recipeKey: adult.key,
        edited: false,
        rules: RecipeResolver.resolve(adult, SERVER, 0, NO_NAMES, NO_LIBRARY),
      }),
      onSinceMs: 0n,
      chosenByViewer: false,
      shelfReason: "optIn",
    });
    const lineup = createLineup({ ...LINEUP, channels: [channel] });
    const ctx = { ...CTX, lineup };
    let screen = channelsKey(openChannels(ctx, []), "OK", ctx).screen;
    for (let i = panelChoices(screen).indexOf("copy"); i > 0; i--) {
      screen = channelsKey(screen, "down", ctx).screen;
    }
    const pressed = channelsKey(screen, "OK", ctx);
    expect(pressed.effects).toEqual([]);
    expect(pressed.screen.message).toContain("Adult content");
    expect(draftCopy(lineup, id, RANDOM)).toBeNull();
  });

  it("takes its ID and seed from the platform's random bytes", async () => {
    await expect(copyRandom()).resolves.toEqual({
      newId: "ab".repeat(16),
      seed: BigInt(`0x${"ab".repeat(8)}`),
    });
    // The top bit set is still a seed stored rules can be read with.
    const all = await copyRandom(async (n) => new Uint8Array(n).fill(0xff));
    expect(parseSeed(all.seed.toString())).toBe(18446744073709551615n);
  });
});

describe("copySummary", () => {
  const copied = draftCopy(LINEUP, ID, { newId: "a".repeat(32), seed: 5n })!;

  it("names the sources, the order and the family tier, as Fire does", () => {
    const draft = {
      ...copied.draft,
      sources: [{ kind: "genre" as const, key: "Western", label: "Western" }],
      order: "rotation" as const,
      tier: "tots" as const,
    };
    expect(copySummary(draft)).toBe("From Western. Rotation, Tots channel");
    expect(copySummary({ ...draft, tier: null, sources: [] })).toBe("Rotation");
  });

  it("names a collection from the library, and never shows an ID", () => {
    const named = "1".repeat(32);
    const unnamed = "2".repeat(32);
    const draft = {
      ...copied.draft,
      tier: null,
      order: null,
      sources: [named, unnamed].map((key) => ({
        kind: "collection" as const,
        key,
        label: key,
      })),
    };
    const library = {
      snapshot: { items: [], series: new Map() },
      collectionNames: {
        ids: [],
        get: (id: string) => (id === named ? "Space films" : null),
      },
    } as unknown as ChannelLibrary;
    expect(copySummary(draft, library)).toBe("From Space films. Shuffle");
    expect(copySummary(draft)).toBe("Shuffle");
  });
});

// Page colour over everything left of the picture and above, right of and under it: never over the picture.
function expectCoverRoundPicture(drawn: ReactTestRenderer) {
  const { width, height } = Dimensions.get("window");
  const hole = pictureRect(width, safeInsets(width, height, "safe"));
  expect(coverOf(drawn)).toEqual([
    expect.objectContaining({ left: 0, width: hole.left, bottom: 0 }),
    expect.objectContaining({ left: hole.left, height: hole.top }),
    expect.objectContaining({ left: hole.left + hole.width, top: hole.top }),
    expect.objectContaining({ left: hole.left, top: hole.top + hole.height }),
  ]);
}

// The chassis painted under a builder page, as places; empty where nothing is painted.
const coverOf = (drawn: ReactTestRenderer) =>
  drawn.root
    .findAll((node) => node.type === View)
    .map((node) => StyleSheet.flatten(node.props.style) ?? {})
    .filter((style) => style.backgroundColor === SET_COLORS.dark.chassis);

describe("ChannelsRoute copying", () => {
  let tree: ReactTestRenderer | null = null;
  afterEach(() => act(() => tree?.unmount()));
  const settle = () => act(async () => undefined);

  async function openRoute(
    edit: jest.Mock,
    onDone = jest.fn(),
    about?: string,
    copy = true,
    theme: GuideTheme = "dark",
  ) {
    mockList = null;
    mockSheet = null;
    const run = {
      lineup: LINEUP,
      days: [],
      boundaryMs: 2n,
      edit,
    } as unknown as LineupResult;
    await act(async () => {
      tree = create(
        <GuideThemeProvider theme={theme} setTheme={jest.fn()}>
          <ChannelsRoute
            run={run}
            store={null}
            mustStore={true}
            onDone={onDone}
            about={about}
          />
        </GuideThemeProvider>,
      );
    });
    if (copy) await act(async () => mockList!.onCopy(ID.value));
    await settle();
  }

  it("opens the builder on the built-in's sources, under the copy's name", async () => {
    await openRoute(jest.fn());
    expect(mockSheet!.copy).toBe(true);
    expect(mockSheet!.draft.name).toMatch(/ \(copy\)$/);
    expect(mockSheet!.draft.sources.map((s) => s.label)).toContain("Preschool");
    expect(mockSheet!.draft.tier).toBe("tots");
    expect(mockSheet!.preview.origin?.value).toBe(ID.value);
  });

  it.each(["dark", "light"] as const)(
    "draws the builder in The set, by the viewer's %s Appearance",
    async (theme) => {
      await openRoute(jest.fn(), jest.fn(), undefined, true, theme);
      const set = SET_COLORS[theme];
      expect(mockLook).toMatchObject({
        set: theme,
        colors: {
          page: set.chassis,
          textPrimary: set.textPrimary,
          textSecondary: set.textSecondary,
          line: set.seam,
        },
      });
    },
  );

  it("leaves the picture showing under a builder page from Channels", async () => {
    await openRoute(jest.fn());
    expect(mockSheet).not.toBeNull();
    // The set's chassis all round it, the hole clear.
    expectCoverRoundPicture(tree!);
  });

  it("saves the copy once on Save and watch, however often pressed, and watches it", async () => {
    const edit = jest.fn((e: LineupEdit) =>
      Promise.resolve({ kind: "saved", lineup: apply(e) }),
    );
    const onDone = jest.fn();
    await openRoute(edit, onDone);
    await act(async () => {
      saveAs("Mine");
      saveAs("Mine");
    });
    await settle();
    expect(edit).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledWith("planned", 700);
  });

  it("says why a name is refused, and that a good one is saving", async () => {
    const edit = jest.fn(() => Promise.resolve({ kind: "failed" }));
    await openRoute(edit);
    await act(async () => saveAs("x".repeat(101)));
    expect(mockSheet!.message).toBe("That name is too long.");
    let answer: (outcome: { kind: string }) => void = () => undefined;
    edit.mockImplementation(
      () => new Promise<{ kind: string }>((resolve) => (answer = resolve)),
    );
    await act(async () => saveAs("Mine"));
    expect(mockSheet!.message).toBe("Saving…");
    await act(async () => answer({ kind: "failed" }));
  });

  it("copies from the guide's About sheet, over a ground that covers the guide", async () => {
    const edit = jest.fn((e: LineupEdit) =>
      Promise.resolve({ kind: "saved", lineup: apply(e) }),
    );
    const onDone = jest.fn();
    const covered = await watchCover();
    await openRoute(edit, onDone, ID.value, false);
    expect(mockList!.ctx.canCopy).toBe(true);
    expect(covered()).toBe(false);
    await act(async () => mockList!.onCopy(ID.value));
    await settle();
    expect(covered()).toBe(true);
    expectCoverRoundPicture(tree!);
    await act(async () => saveAs("Mine"));
    await settle();
    expect(onDone).toHaveBeenCalledWith("planned", 700);
  });

  it("still closes after the save when an earlier replan was rejected under the name step", async () => {
    let reject: (error: Error) => void = () => undefined;
    mockReplanned.mockImplementationOnce(
      () => new Promise((_resolve, no) => (reject = no)),
    );
    const edit = jest.fn((e: LineupEdit) =>
      Promise.resolve({ kind: "saved", lineup: apply(e) }),
    );
    const onDone = jest.fn();
    await openRoute(edit, onDone, undefined, false);
    // The switch alone, then Watch: the close waits for this replan while a copy is opened.
    await act(async () => {
      mockList!.onHousehold(true);
      mockList!.onWatch(ID.value);
      mockList!.onClose();
    });
    await act(async () => mockList!.onCopy(ID.value));
    await settle();
    await act(async () => reject(new Error("synthetic")));
    await act(async () => saveAs("Mine"));
    await settle();
    expect(onDone).toHaveBeenCalledWith("planned", 700);
  });

  // The switch alone, then Watch: the close waits for the replan while the viewer stays on the screen.
  async function watchStillPlanning(onDone: jest.Mock) {
    let land: (planned: unknown) => void = () => undefined;
    mockReplanned.mockImplementationOnce(
      () => new Promise((resolve) => (land = resolve)),
    );
    await openRoute(jest.fn(), onDone, undefined, false);
    await act(async () => {
      mockList!.onHousehold(true);
      mockList!.onWatch(ID.value);
      mockList!.onClose();
    });
    return () => act(async () => land("late"));
  }

  it.each([
    ["a copy", () => mockList!.onCopy(ID.value)],
    ["an edit", () => mockList!.onEdit(ID.value)],
    ["a new channel", () => mockList!.onNew()],
  ])(
    "does not close on an earlier Watch's replan once %s is asked for",
    async (_name, ask) => {
      const onDone = jest.fn();
      const land = await watchStillPlanning(onDone);
      await act(async () => ask());
      await settle();
      await land();
      expect(onDone).not.toHaveBeenCalled();
    },
  );

  it("is not closed again by a replan a later close left behind", async () => {
    const onDone = jest.fn();
    const land = await watchStillPlanning(onDone);
    await act(async () => mockList!.onReset());
    await act(async () => mockList!.onClose());
    await land();
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("does not leave the name step while it saves", async () => {
    let answer: (outcome: { kind: string }) => void = () => undefined;
    const edit = jest.fn(
      () => new Promise<{ kind: string }>((resolve) => (answer = resolve)),
    );
    await openRoute(edit);
    await act(async () => saveAs("Mine"));
    mockList = null;
    await act(async () => mockSheet!.onBack());
    expect(mockList).toBeNull();
    // The queue of edits is the module's: left open, it would hold up every later test.
    await act(async () => answer({ kind: "failed" }));
  });

  it("drops a copy the viewer has moved on from before it was ready", async () => {
    await openRoute(jest.fn());
    await act(async () => mockSheet!.onBack());
    mockSheet = null;
    await act(async () => {
      mockList!.onCopy(ID.value);
      mockList!.onClose();
    });
    await settle();
    expect(mockSheet).toBeNull();
  });

  it.each([
    ["New", "moving on drops it", () => mockList!.onNew(), true],
    ["New", "a long wait gives up", () => mockList!.onNew(), false],
    ["Copy", "moving on drops it", () => mockList!.onCopy(ID.value), true],
    ["Copy", "a long wait gives up", () => mockList!.onCopy(ID.value), false],
    ["Edit", "moving on drops it", () => mockList!.onEdit(ID.value), true],
    ["Edit", "a long wait gives up", () => mockList!.onEdit(ID.value), false],
  ])(
    "says a waiting %s is getting ready; %s",
    async (_kind, _end, ask, move) => {
      let answer: (outcome: { kind: string }) => void = () => undefined;
      await openRoute(
        jest.fn(
          () => new Promise<{ kind: string }>((resolve) => (answer = resolve)),
        ),
        jest.fn(),
        undefined,
        false,
      );
      jest.useFakeTimers();
      await act(async () => {
        mockList!.onSave([], {});
        ask();
      });
      expect(mockList!.gettingReady).toBe(false);
      await act(async () => {
        await jest.advanceTimersByTimeAsync(BUILDER_LINE_MS);
      });
      expect(mockList!.gettingReady).toBe(true);
      await act(async () => {
        if (move) mockList!.onMoved();
        else await jest.advanceTimersByTimeAsync(BUILDER_WAIT_MS);
      });
      expect(mockList!.gettingReady).toBe(false);
      expect(mockList!.notice).toBe(
        move
          ? null
          : "Channels are still getting ready. Try again in a moment.",
      );
      jest.useRealTimers();
      await act(async () => answer({ kind: "failed" }));
      await settle();
      expect(mockSheet).toBeNull();
    },
  );

  it("goes back to the row it was asked from, saving nothing", async () => {
    const edit = jest.fn();
    await openRoute(edit);
    mockList = null;
    await act(async () => mockSheet!.onBack());
    expect(mockList!.focus).toBe(ID.value);
    expect(edit).not.toHaveBeenCalled();
  });

  it("stays on the name step and says a save that failed", async () => {
    const edit = jest.fn(() => Promise.resolve({ kind: "failed" }));
    await openRoute(edit);
    await act(async () => saveAs("Mine"));
    await settle();
    expect(mockSheet!.message).toBe("Couldn't save the channel. Try again.");
  });

  it("says why the store refused it, in the builder's words", async () => {
    const edit = jest.fn(() =>
      Promise.resolve({ kind: "refused", refusal: { kind: "kidsBandOnly" } }),
    );
    await openRoute(edit);
    await act(async () => saveAs("Mine"));
    await settle();
    expect(mockSheet!.message).toMatch(/^Tots channels keep numbers /);
  });
});

describe("ChannelsRoute editing a channel of the viewer's own", () => {
  let tree: ReactTestRenderer | null = null;
  afterEach(() => act(() => tree?.unmount()));

  const made = () => {
    const copy = draftCopy(LINEUP, ID, RANDOM)!;
    const plan = planOf(LINEUP, copy, "Mine");
    if (plan.kind !== "edit") throw new Error(plan.reason.kind);
    return { id: plan.id.value, lineup: apply(plan.edit) };
  };

  const LIBRARY = {
    snapshot: { items: [], series: new Map() },
    collectionNames: { ids: [], get: () => null },
  };

  async function openEdit(fromGuide = false) {
    const { id, lineup } = made();
    let stored = lineup;
    const edit = jest.fn((e: LineupEdit) => {
      const out = LineupEdits.apply(stored, e, 1n, 2n);
      if (out.kind !== "applied") throw new Error(out.kind);
      stored = out.lineup;
      return Promise.resolve({ kind: "saved", lineup: stored });
    });
    mockSheet = null;
    await act(async () => {
      tree = create(
        <ChannelsRoute
          run={
            {
              lineup,
              days: [],
              boundaryMs: 2n,
              edit,
              library: LIBRARY,
            } as unknown as LineupResult
          }
          store={null}
          mustStore={true}
          onDone={jest.fn()}
          about={fromGuide ? id : undefined}
        />,
      );
    });
    // The list's About sheet names sources from it too.
    expect(mockList!.library).toBe(LIBRARY);
    await act(async () => mockList!.onEdit(id));
    expect(mockSheet!.library).toBe(LIBRARY);
    const nameOf = () =>
      rowsOf(stored, { ...CTX, lineup: stored }).find((r) => r.id === id)?.name;
    const channel = () => stored.channels.find((c) => c.id.value === id);
    return { id, edit, nameOf, channel };
  }

  it("covers the guide's picture label for an edit from the About sheet, until Back", async () => {
    const covered = await watchCover();
    await openEdit(true);
    expect(covered()).toBe(true);
    await act(async () =>
      (mockSheet as unknown as { onBack: () => void }).onBack(),
    );
    expect(covered()).toBe(false);
  });

  it("makes a new channel between the switch and the rows, and watches it", async () => {
    let screen = openChannels(CTX, []);
    screen = channelsKey(screen, "up", CTX).screen;
    expect(screen.focus).toBe(NEW_FOCUS);
    expect(channelsKey(screen, "OK", CTX).effects).toEqual([{ kind: "new" }]);
    screen = channelsKey(screen, "up", CTX).screen;
    expect(screen.focus).toBe(HOUSEHOLD_FOCUS);
    const bare = openChannels({ ...CTX, canCopy: false }, []);
    expect(channelsKey(bare, "up", CTX).screen.focus).toBe(HOUSEHOLD_FOCUS);

    let stored = LINEUP;
    const edit = jest.fn((e: LineupEdit) => {
      stored = apply(e);
      return Promise.resolve({ kind: "saved", lineup: stored });
    });
    const onDone = jest.fn();
    await act(async () => {
      tree = create(
        <ChannelsRoute
          run={
            {
              lineup: LINEUP,
              days: [],
              boundaryMs: 2n,
              edit,
            } as unknown as LineupResult
          }
          store={null}
          mustStore={true}
          onDone={onDone}
        />,
      );
    });
    await act(async () => mockList!.onNew());
    const draft = mockSheet!.draft;
    expect(draft).toMatchObject({ name: "", sources: [] });
    // An untouched sheet is asked for a source, not for a name.
    await act(async () => mockSheet!.onSave(draft));
    expect(mockSheet!.message).toBe("Choose at least one source.");
    await act(async () =>
      mockSheet!.onSave({
        ...draft,
        name: "",
        sources: [{ kind: "genre", key: "Western", label: "Western" }],
      }),
    );
    await act(async () => undefined);
    expect(rowsOf(stored, { ...CTX, lineup: stored })).toContainEqual(
      expect.objectContaining({ name: "Western", custom: true }),
    );
    expect(onDone).toHaveBeenCalledWith("planned", 700);
  });

  it("comes back to New channel, and refuses one past the free five", async () => {
    expect(openChannels(CTX, [], false, null, NEW_FOCUS).focus).toBe(NEW_FOCUS);
    let lineup = LINEUP;
    for (let i = 0; i < 5; i++) {
      const plan = planOf(
        lineup,
        draftCopy(lineup, ID, { newId: String(i).repeat(32), seed: 5n })!,
        `Mine ${i}`,
      );
      if (plan.kind !== "edit") throw new Error(plan.reason.kind);
      const out = LineupEdits.apply(lineup, plan.edit, 1n, 2n);
      if (out.kind !== "applied") throw new Error(out.kind);
      lineup = out.lineup;
    }
    const ctx = { ...CTX, lineup };
    const full = openChannels(ctx, [], false, null, NEW_FOCUS);
    const out = channelsKey(full, "OK", ctx);
    expect(out.effects).toEqual([]);
    expect(out.screen.message).toContain("5 custom channels");
  });

  it("is offered for a channel of the viewer's own only", () => {
    const { id, lineup } = made();
    const rows = rowsOf(lineup, { ...CTX, lineup });
    expect(
      actionsOf(
        rows.find((r) => r.id === id)!,
        true,
      ),
    ).toContain("edit");
    expect(
      actionsOf(
        rows.find((r) => r.id === ID.value)!,
        true,
      ),
    ).not.toContain("edit");
  });

  it("asks to edit from the actions panel", () => {
    const { id, lineup } = made();
    const ctx = { ...CTX, lineup };
    let screen = openChannels(ctx, [], false, null, id);
    screen = channelsKey(screen, "OK", ctx).screen;
    for (let i = panelChoices(screen).indexOf("edit"); i > 0; i--) {
      screen = channelsKey(screen, "down", ctx).screen;
    }
    expect(channelsKey(screen, "OK", ctx).effects).toEqual([
      { kind: "edit", channelId: id },
    ]);
  });

  it("saves a new name and goes back to the list", async () => {
    const { edit, nameOf, channel } = await openEdit();
    const before = channel()!;
    expect(mockSheet!.draft.name).toBe("Mine");
    mockList = null;
    await act(async () =>
      mockSheet!.onSave({ ...mockSheet!.draft, name: "Ours" }),
    );
    expect(edit).toHaveBeenCalledTimes(1);
    expect(nameOf()).toBe("Ours");
    // Nothing else of the channel moves: its seed, sources, filters, order, timing and number.
    const rules = (c: typeof before) => {
      if (c.source.kind !== "custom") throw new Error(c.source.kind);
      return c.source.rules;
    };
    const after = channel()!;
    expect(rules(after)).toEqual({ ...rules(before), name: "Ours" });
    expect({ ...after, source: before.source }).toEqual(before);
    expect(mockList).not.toBeNull();
  });

  it("removes the channel on Delete", async () => {
    const { nameOf } = await openEdit();
    await act(async () => mockSheet!.onDelete());
    expect(nameOf()).toBeUndefined();
  });

  it("covers the guide while editing, and returns to the sheet on Save", async () => {
    const { id } = await openEdit(true);
    expectCoverRoundPicture(tree!);
    mockList = null;
    await act(async () =>
      mockSheet!.onSave({ ...mockSheet!.draft, name: "Ours" }),
    );
    expect(mockList).toMatchObject({ about: id });
  });

  it("stores a new order, and a new seed on Reshuffle while staying", async () => {
    const { channel } = await openEdit();
    const rules = () => {
      const source = channel()!.source;
      if (source.kind !== "custom") throw new Error(source.kind);
      return source.rules;
    };
    const saveOrder = async (order: "shuffle" | "rotation") => {
      const draft = { ...mockSheet!.draft, order };
      await act(async () => mockSheet!.onSave(draft));
    };
    // Only a shuffle takes a new seed.
    await saveOrder("shuffle");
    expect(rules().ordering).toMatchObject({ mode: "shuffle" });
    const before = rules();
    const seed = before.seed;
    await act(async () => mockList!.onEdit(channel()!.id.value));
    await act(async () => mockSheet!.onReshuffle());
    // The random bytes, then the store.
    await act(() => new Promise((done) => setTimeout(done, 0)));
    expect(rules()).toEqual({ ...before, seed: rules().seed });
    expect(rules().seed).not.toBe(seed);
    expect(mockSheet!.message).toBe("Saved");
    await saveOrder("rotation");
    expect(rules().ordering).toMatchObject({ mode: "rotation" });
  });

  it("names stored sources from the library, and refuses a save with none", async () => {
    await openEdit();
    const id = "b".repeat(32);
    await act(async () =>
      mockSheet!.onSave({
        ...mockSheet!.draft,
        sources: [{ kind: "collection", key: id, label: id }],
      }),
    );
    const { id: own, lineup } = made();
    const plan = savePlan(lineup, channelId(own), {
      ...draftEdit(lineup, channelId(own))!,
      sources: [{ kind: "collection", key: id, label: id }],
    });
    if (plan.kind !== "edit") throw new Error(plan.kind);
    const out = LineupEdits.apply(lineup, plan.edit, 1n, 2n);
    if (out.kind !== "applied") throw new Error(out.kind);
    const library = {
      snapshot: { items: [], series: new Map() },
      collectionNames: { ids: [id], get: () => "Saturday" },
    } as unknown as ChannelLibrary;
    const opened = draftEdit(out.lineup, channelId(own), library);
    expect(opened!.sources.map((s) => s.label)).toEqual(["Saturday"]);
    const left = savePlan(out.lineup, channelId(own), {
      ...draftEdit(out.lineup, channelId(own))!,
      leaveOut: [{ kind: "collection", key: id, label: id }],
    });
    if (left.kind !== "edit") throw new Error(left.kind);
    const out2 = LineupEdits.apply(out.lineup, left.edit, 1n, 2n);
    if (out2.kind !== "applied") throw new Error(out2.kind);
    expect(
      draftEdit(out2.lineup, channelId(own), library)!.leaveOut.map(
        (s) => s.label,
      ),
    ).toEqual(["Saturday"]);

    await act(async () => mockList!.onEdit(own));
    await act(async () =>
      mockSheet!.onSave({ ...mockSheet!.draft, sources: [] }),
    );
    expect(mockSheet!.message).toBe("Choose at least one source.");
  });
});
