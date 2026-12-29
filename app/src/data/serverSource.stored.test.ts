import {
  AccessToken,
  clientIdentity,
  serverAddress,
  serverId,
  storedSession,
  userId,
} from "@stationbreak/core";
import { JellyfinMediaServer } from "@stationbreak/jellyfin";
import {
  blankDraft,
  createChannel,
  deleteChannel,
  setNumberEdit,
  StarterCatalog,
  switchOffEdit,
  switchOnEdit,
  useMyCollectionsEdit,
  type Lineup,
  type LineupEdit,
} from "@stationbreak/core";
import {
  channelNumber,
  copyLineupChannel,
  starterSource,
} from "@stationbreak/core/src/engine/lineup/lineup";
import {
  genre,
  rules,
} from "@stationbreak/core/src/testing/lineupCodecFixtures";
import { applyChoices, type ViewerChoices } from "../channels/viewerChoices";
import { slottedFileKeyValueStore } from "../kids/slottedFileStore";
import {
  LineupFileStore,
  lineupFileKey,
  MOVE_MARKER_FLOOR_MS,
} from "../lineup/lineupFileStore";
import { LineupKeeper } from "../lineup/lineupKeeper";
import type { FilePort } from "../platform/filePort";
import {
  ALL_LIBRARIES,
  type LibrarySelection,
} from "../libraries/librarySelection";
import { plannerId } from "./snapshotBuilder";
import {
  MAX_PLAN_ATTEMPTS,
  ServerLineupSource,
  type StoredLineups,
} from "./serverSource";
import {
  FakeJellyfin,
  SERVER_ID,
  SYNTHETIC_TOKEN,
  USER_ID,
} from "./testing/fakeJellyfin";
import { saveDays, type StoredDays } from "./storedDays";

// The server path with a stored lineup (Fire's LineupService over this app's two-slot files): the load refreshes what was stored,
// stores what it plans, and reads the v1 choices only when no stored lineup governs. Synthetic data only.

const NOW_MS = 1_794_427_200_000n;
const LATER_MS = NOW_MS + 24n * 3_600_000n;
const server = plannerId(SERVER_ID)!;
const user = plannerId(USER_ID)!;

class FakeFiles implements FilePort {
  readonly files = new Map<string, string>();
  failRead = false;
  async exists(path: string) {
    return this.files.has(path);
  }
  async read(path: string) {
    if (this.failRead) throw new Error("io");
    const text = this.files.get(path);
    if (text === undefined) throw new Error("missing");
    return text;
  }
  async write(path: string, text: string) {
    if (this.files.has(path)) throw new Error("AlreadyExists");
    this.files.set(path, text);
  }
  async remove(path: string) {
    this.files.delete(path);
  }
}

const ticks = () => {
  let t = 0;
  return () => (t += 5);
};

function world(files = new FakeFiles()) {
  const store = new LineupFileStore(slottedFileKeyValueStore(files));
  return { files, store, keeper: new LineupKeeper(store) };
}

async function loadResult(
  keeper: StoredLineups,
  options: {
    choices?: () => Promise<ViewerChoices>;
    selection?: LibrarySelection;
    nowMs?: bigint;
    useMyCollections?: boolean;
    onSource?: (source: ServerLineupSource) => void;
    forget?: () => Promise<unknown>;
  } = {},
) {
  const fake = new FakeJellyfin();
  const media = new JellyfinMediaServer(
    fake,
    { deviceId: () => Promise.resolve("synthetic-device") },
    clientIdentity("StationBreak", "Synthetic TV", "0.0.1"),
    { timeoutMs: 1000 },
  );
  const resumed = await media.resume(
    storedSession(
      userId(USER_ID),
      new AccessToken(SYNTHETIC_TOKEN),
      serverId(SERVER_ID),
      serverAddress("Https", "media.example", 443),
      null,
    ),
  );
  if (resumed.kind !== "ok") throw new Error("setup");
  const source = new ServerLineupSource(
    media,
    resumed.value,
    options.selection ?? ALL_LIBRARIES,
    options.choices === undefined ? undefined : options.choices,
    { pause: () => Promise.resolve(), now: () => 0 },
    keeper,
    undefined,
    undefined,
    options.useMyCollections,
    options.forget,
  );
  options.onSource?.(source);
  return source.load({
    nowMs: options.nowMs ?? NOW_MS,
    offsetMinutes: 0,
    clock: ticks(),
  });
}

async function load(...args: Parameters<typeof loadResult>) {
  const result = await loadResult(...args);
  if (result.kind !== "ok") throw new Error("load failed");
  return result.value;
}

const firstOn = (run: Awaited<ReturnType<typeof load>>) =>
  run.lineup.channels.find((c) => c.state === "on")!;

// The keeper, with a channel change saved during each of the first `edits` attempts: an edit that lands while the refresh
// plans (`read`: right after the stored lineup is read) or after it has planned (`save`: just before its save). Each gives
// `target` the next number from 991.
function editedWhilePlanning(
  keeper: LineupKeeper,
  target: string,
  edits: number,
  when: "read" | "save" = "read",
) {
  const seen = { reads: 0, saves: 0 };
  let last: Awaited<ReturnType<LineupKeeper["start"]>>;
  const edit = async (s: string, u: string) => {
    if (seen.reads > edits) return;
    const edited = applyChoices(
      last.lineup!,
      [
        {
          id: target,
          state: "on",
          numberOverride: 990 + seen.reads,
          optInConfirmed: false,
        },
      ],
      LATER_MS,
      LATER_MS + 24n * 3_600_000n,
    );
    expect(await keeper.save(s, u, edited, last.meta)).toBe(true);
  };
  const lineups: StoredLineups = {
    start: async (s, u) => {
      last = await keeper.start(s, u);
      seen.reads += 1;
      if (when === "read") await edit(s, u);
      return last;
    },
    save: async (s, u, lineup, meta, pause, since) => {
      seen.saves += 1;
      if (when === "save") await edit(s, u);
      return keeper.save(s, u, lineup, meta, pause, since);
    },
    changedSince: (s, u, revision) => keeper.changedSince(s, u, revision),
    edit: (s, u, apply) => keeper.edit(s, u, apply),
  };
  return { lineups, seen };
}

const numberIn = (
  lineup: Awaited<ReturnType<typeof load>>["lineup"],
  id: string,
) => channelNumber(lineup.channels.find((c) => c.id.value === id)!);

describe("ServerLineupSource with a stored lineup", () => {
  it("keeps a channel change saved while the refresh plans, and plans again from it", async () => {
    const { files, keeper } = world();
    const target = firstOn(await load(keeper)).id.value;
    const { lineups, seen } = editedWhilePlanning(keeper, target, 1);
    const run = await load(lineups, { nowMs: LATER_MS });
    const kept = await world(files).keeper.start(server, user);
    expect(numberIn(kept.lineup!, target)).toBe(991);
    expect(numberIn(run.lineup, target)).toBe(991);
    expect(seen.reads).toBe(2);
    // The outdated plan was given up before its days were built and saved.
    expect(seen.saves).toBe(1);
    // And the refresh itself was stored, not only the change.
    expect(kept.lineup).toEqual(run.lineup);
  });

  it.each([
    ["while it plans", "read", 0],
    ["as it saves", "save", MAX_PLAN_ATTEMPTS],
  ] as const)(
    "fails the load and leaves the newest change when every attempt is overtaken %s",
    async (_name, when, saves) => {
      const { files, keeper } = world();
      const target = firstOn(await load(keeper)).id.value;
      const { lineups, seen } = editedWhilePlanning(keeper, target, 99, when);
      const result = await loadResult(lineups, { nowMs: LATER_MS });
      expect(result.kind).toBe("failure");
      expect(seen).toEqual({ reads: MAX_PLAN_ATTEMPTS, saves });
      const kept = await world(files).keeper.start(server, user);
      expect(numberIn(kept.lineup!, target)).toBe(990 + MAX_PLAN_ATTEMPTS);
    },
  );

  it("a refresh with no change in between plans once and saves", async () => {
    const { files, keeper } = world();
    const target = firstOn(await load(keeper)).id.value;
    const { lineups, seen } = editedWhilePlanning(keeper, target, 0);
    const save = jest.spyOn(keeper, "save");
    await load(lineups, { nowMs: LATER_MS });
    expect(seen.reads).toBe(1);
    expect(save).toHaveBeenCalledTimes(1);
    await expect(save.mock.results[0].value).resolves.toBe(true);
    expect((await world(files).keeper.start(server, user)).reason).toBe(
      "loaded",
    );
  });

  it("stores the lineup it plans, and the next start refreshes it to the same channels", async () => {
    const { files, keeper } = world();
    const first = await load(keeper);
    expect((await world(files).keeper.start(server, user)).reason).toBe(
      "loaded",
    );
    const next = await load(world(files).keeper, { nowMs: LATER_MS });
    expect(next.lineup.channels.map((c) => c.id.value)).toEqual(
      first.lineup.channels.map((c) => c.id.value),
    );
  });

  it("stores the switch the viewer changed at setup on the first lineup, and a finalised one takes it from the next day", async () => {
    const { files, keeper } = world();
    const first = await load(keeper, { useMyCollections: false });
    expect(first.lineup.useMyCollections).toBe(false);
    const kept = await world(files).keeper.start(server, user);
    expect(kept.lineup?.useMyCollections).toBe(false);

    // Back on at a later setup: the stored, finalised lineup keeps today's flag until its next boundary.
    const again = await load(world(files).keeper, {
      nowMs: LATER_MS,
      useMyCollections: true,
    });
    expect(again.lineup.useMyCollections).toBe(true);
    expect(again.lineup.curationBasis?.household).toBe(false);
    // A later start with no switch keeps the stored flag.
    const next = await load(world(files).keeper, { nowMs: LATER_MS });
    expect(next.lineup.useMyCollections).toBe(true);
  });

  it("migrates the v1 choices into the lineup's marks once: the next start does not read them, and keeps them", async () => {
    const { files, keeper } = world();
    const plain = await load(world().keeper);
    const target = firstOn(plain).id.value;
    const v1: ViewerChoices = [
      { id: target, state: "on", numberOverride: 991, optInConfirmed: false },
    ];
    let reads = 0;
    const migrated = await load(keeper, {
      choices: () => {
        reads += 1;
        return Promise.resolve(v1);
      },
    });
    expect(reads).toBe(1);
    const mark = migrated.lineup.channels.find((c) => c.id.value === target)!;
    expect(channelNumber(mark)).toBe(991);
    expect(mark.chosenByViewer).toBe(true);

    // The next run: the stored lineup governs, the v1 reader is not asked, and the number is still the viewer's.
    const next = await load(world(files).keeper, {
      nowMs: LATER_MS,
      choices: () => {
        reads += 1;
        return Promise.resolve([]);
      },
    });
    expect(reads).toBe(1);
    const kept = next.lineup.channels.find((c) => c.id.value === target)!;
    expect(channelNumber(kept)).toBe(991);
    expect(kept.chosenByViewer).toBe(true);
  });

  it("a file of a newer version is not written over, and the v1 choices still apply (nothing is wiped)", async () => {
    const { store, keeper } = world();
    const plain = await load(world().keeper);
    const target = firstOn(plain).id.value;
    const newer = `{"version":99,"serverId":"${server}"}`;
    await store.save(server, user, newer);
    const run = await load(keeper, {
      choices: () =>
        Promise.resolve([
          {
            id: target,
            state: "on",
            numberOverride: 991,
            optInConfirmed: false,
          },
        ]),
    });
    expect(
      channelNumber(run.lineup.channels.find((c) => c.id.value === target)!),
    ).toBe(991);
    expect(await store.load(server, user)).toEqual({
      kind: "present",
      text: newer,
    });
  });

  it("a stored file that does not read is set aside whole; the v1 choices apply and the new lineup carries them", async () => {
    const { store, keeper } = world();
    const plain = await load(world().keeper);
    const target = firstOn(plain).id.value;
    await store.save(server, user, "{broken");
    const run = await load(keeper, {
      choices: () =>
        Promise.resolve([
          {
            id: target,
            state: "on",
            numberOverride: 991,
            optInConfirmed: false,
          },
        ]),
    });
    expect(await store.asideCopies(server, user)).toEqual(["{broken"]);
    expect(
      channelNumber(run.lineup.channels.find((c) => c.id.value === target)!),
    ).toBe(991);
    expect((await keeper.start(server, user)).reason).toBe("loaded");
  });

  it("a file that fails to read is left alone and nothing is written; the choices apply", async () => {
    const { files, store, keeper } = world();
    await load(keeper);
    const before = await store.load(server, user);
    files.failRead = true;
    let reads = 0;
    await load(world(files).keeper, {
      choices: () => {
        reads += 1;
        return Promise.resolve([]);
      },
    });
    expect(reads).toBe(1);
    files.failRead = false;
    expect(await store.load(server, user)).toEqual(before);
  });

  it("a replan (the Channels screen's close) stores the lineup it makes", async () => {
    const { files, keeper } = world();
    const run = await load(keeper);
    const target = firstOn(run).id.value;
    await run.replanAsync(
      [
        {
          id: target,
          state: "on",
          numberOverride: 992,
          optInConfirmed: false,
        },
      ],
      NOW_MS,
    );
    // The save is paced and not awaited by the replan; the keeper runs one call at a time per account, so this start follows it.
    await keeper.start(server, user);
    const next = await world(files).keeper.start(server, user);
    const channel = next.lineup!.channels.find((c) => c.id.value === target)!;
    expect(channelNumber(channel)).toBe(992);
  });

  it("a snapshot with no items does not replace a stored lineup", async () => {
    const { store, keeper } = world();
    await load(keeper);
    const before = await store.load(server, user);
    const empty = await load(keeper, {
      selection: { kind: "chosen", ids: new Set<string>() },
    });
    expect(empty.counts.selectionEmpty).toBe(true);
    expect(await store.load(server, user)).toEqual(before);
  });

  it("a device with nowhere to keep it plans from nothing, as before", async () => {
    const run = await load(undefined as unknown as LineupKeeper);
    expect(run.lineup.channels.length).toBeGreaterThan(0);
  });
});

describe("the move marker reaches the plan and the kept days", () => {
  const nowMs = BigInt(MOVE_MARKER_FLOOR_MS) + 3n * 86_400_000n;

  it("moves a stored edited starter at the load", async () => {
    const { files, keeper } = world();
    const first = await load(keeper, { nowMs });
    const target = firstOn(first);
    const edited = {
      ...first.lineup,
      channels: first.lineup.channels.map((c) =>
        c.id.value === target.id.value
          ? copyLineupChannel(c, {
              source: starterSource({
                recipeKey: (c.source as { recipeKey: string }).recipeKey,
                edited: true,
                rules: rules("Mine", [genre("Drama")]),
              }),
            })
          : c,
      ),
    };
    const { meta } = await keeper.start(server, user);
    expect(await keeper.save(server, user, edited, meta)).toBe(true);
    const kv = slottedFileKeyValueStore(files);
    await kv.setItem(
      `${lineupFileKey(server, user)}.move7`,
      String(MOVE_MARKER_FLOOR_MS),
    );

    const next = await load(keeper, { nowMs });

    const moved = next.lineup.channels.find(
      (c) => c.id.value === target.id.value,
    )!;
    expect(
      (moved.source as { rules: { formatVersion: number } }).rules
        .formatVersion,
    ).toBe(7);
  });

  it("is part of what the kept days are filed under", async () => {
    const { keeper } = world();
    const { lineup } = await load(keeper, { nowMs });
    const inputs: string[] = [];
    const days = {
      keyOf: (of: { inputs: string }) => {
        inputs.push(of.inputs);
        return "key";
      },
      load: () => Promise.resolve(null),
      save: () => Promise.resolve(true),
    };
    for (const moveMarkerMs of [null, BigInt(MOVE_MARKER_FLOOR_MS)]) {
      await saveDays(
        days as unknown as StoredDays,
        { server, user, libraries: [], stamp: "1", moveMarkerMs },
        lineup,
        nowMs,
        [],
        {},
      );
    }
    expect(inputs[0]).not.toBe(inputs[1]);
  });
});

// One stored lineup (Fire's `LineupService`): every change the viewer makes is an edit of the file, and a plan from it
// (`replanAsync(null, ...)`) never writes over a later one.
describe("edits of the stored lineup", () => {
  const optIn = StarterCatalog.recipes.find((r) => r.optIn)!.key;
  const channelIn = (lineup: Lineup, id: string) =>
    lineup.channels.find((c) => c.id.value === id)!;
  const kept = async (files: FakeFiles) =>
    (await world(files).keeper.start(server, user)).lineup!;
  const edit = async (
    run: Pick<Awaited<ReturnType<typeof load>>, "edit">,
    change: LineupEdit,
  ) => {
    const done = await run.edit!(change, NOW_MS);
    if (done.kind !== "saved") throw new Error(done.kind);
    return done.lineup;
  };
  const replan = (run: Awaited<ReturnType<typeof load>>) =>
    run.replanAsync(null, NOW_MS);
  const added = (lineup: Lineup) => {
    const plan = createChannel({
      lineup,
      draft: {
        ...blankDraft(lineup, null, 7n),
        name: "Mine",
        sources: [{ kind: "genre", key: "Comedy", label: "Comedy" }],
      },
      origin: null,
      newId: "ab".repeat(16),
      pro: false,
    });
    if (plan.kind !== "edit") throw new Error(plan.reason.kind);
    return plan;
  };

  it("carries today's stored choices over: hidden, renumbered and consented channels stay so", async () => {
    const { files, keeper } = world();
    const plain = await load(world().keeper);
    const [hidden, moved] = plain.lineup.channels
      .filter((c) => c.state === "on")
      .map((c) => c.id.value);
    const adult = plain.lineup.channels.find(
      (c) => c.source.kind === "starter" && c.source.recipeKey === optIn,
    )!.id.value;
    const v1: ViewerChoices = [
      {
        id: hidden!,
        state: "userHidden",
        numberOverride: null,
        optInConfirmed: false,
      },
      {
        id: moved!,
        state: "on",
        numberOverride: 991,
        optInConfirmed: false,
      },
      { id: adult, state: "on", numberOverride: null, optInConfirmed: true },
    ];
    await load(keeper, { choices: () => Promise.resolve(v1) });

    const next = await load(world(files).keeper, { nowMs: LATER_MS });
    for (const lineup of [(await replan(next)).lineup, await kept(files)]) {
      expect(channelIn(lineup, hidden!).state).toBe("userHidden");
      expect(channelNumber(channelIn(lineup, moved!))).toBe(991);
      expect(channelIn(lineup, adult).state).toBe("on");
    }
  });

  it("keeps both of two edits asked for at once, and an older run's replan does not undo them", async () => {
    const { files, keeper } = world();
    const run = await load(keeper);
    // General channels: a kid channel's number stays in its band.
    const [first, second] = run.lineup.channels
      .filter((c) => c.state === "on" && channelNumber(c)! >= 100)
      .map((c) => c.id);
    const free = channelNumber(channelIn(run.lineup, first!.value))!;

    await Promise.all([
      edit(run, setNumberEdit(first!, 991, null)),
      edit(run, switchOffEdit(second!)),
    ]);
    // The number the first one left is taken by another channel.
    await edit(run, setNumberEdit(second!, free, null));
    const after = (await replan(run)).lineup;

    for (const lineup of [after, await kept(files)]) {
      expect(channelNumber(channelIn(lineup, first!.value))).toBe(991);
      expect(channelNumber(channelIn(lineup, second!.value))).toBe(free);
      expect(channelIn(lineup, second!.value).state).toBe("userHidden");
    }
    await edit(run, switchOnEdit(second!, false));
    expect(channelIn((await replan(run)).lineup, second!.value).state).toBe(
      "on",
    );
  });

  it("does not store an older run's replan over a newer load's lineup", async () => {
    const { keeper } = world();
    let saves = 0;
    const lineups: StoredLineups = {
      start: (s, u) => keeper.start(s, u),
      save: (...args) => {
        saves += 1;
        return keeper.save(...args);
      },
      changedSince: (s, u, revision) => keeper.changedSince(s, u, revision),
      edit: (s, u, apply) => keeper.edit(s, u, apply),
    };
    const older = await load(lineups);
    await replan(older);
    expect(saves).toBe(2);
    const newer = await load(lineups, { nowMs: LATER_MS });
    await replan(older);
    expect(saves).toBe(3);
    await replan(newer);
    expect(saves).toBe(4);
    // With choices: the older run still gets its plan and stores nothing, but its reset is stored.
    const shown = await older.replanAsync([], LATER_MS, undefined, false);
    expect(shown.lineup.channels.length).toBeGreaterThan(0);
    expect(saves).toBe(4);
    (await older.replanAsync([], LATER_MS, undefined, true)).keep!();
    expect(saves).toBe(5);
    await older.replanAsync(null, LATER_MS, undefined, true);
    expect(saves).toBe(6);
  });

  it("keeps a channel the viewer built through replans and a reset, and a deleted one stays deleted", async () => {
    const { files, keeper } = world();
    const run = await load(keeper);
    const plan = added(run.lineup);
    const made = await edit(run, plan.edit);
    const later = await replan(run);
    expect(later.lineup.channels.map((c) => c.id.value)).toContain(
      plan.id.value,
    );
    const reset = await run.replanAsync(null, NOW_MS, undefined, true);
    expect(reset.lineup.channels.map((c) => c.id.value)).toContain(
      plan.id.value,
    );
    // Stored by the replan itself: nothing is left for the screen to keep or forget.
    expect(reset.keep).toBeUndefined();
    expect((await kept(files)).channels.map((c) => c.id.value)).toContain(
      plan.id.value,
    );

    const gone = deleteChannel(made, plan.id, false);
    if (gone.kind !== "edit") throw new Error(gone.reason.kind);
    await edit(later, gone.edit);
    for (const lineup of [(await replan(run)).lineup, await kept(files)]) {
      expect(lineup.channels.map((c) => c.id.value)).not.toContain(
        plan.id.value,
      );
    }
  });

  it("keeps the collections switch an edit saved, through a replan and a reset", async () => {
    const { files, keeper } = world();
    const run = await load(keeper, { useMyCollections: true });
    await edit(run, useMyCollectionsEdit(false));
    const after = await run.replanAsync(null, NOW_MS + 24n * 3_600_000n);
    expect(after.lineup.useMyCollections).toBe(false);
    const reset = await after.replanAsync(
      null,
      NOW_MS + 24n * 3_600_000n,
      undefined,
      true,
    );
    expect(reset.lineup.useMyCollections).toBe(false);
    expect((await kept(files)).useMyCollections).toBe(false);
  });

  it("a later load of the same source does not put the setup switch back over an edit", async () => {
    const { files, keeper } = world();
    let source: ServerLineupSource | undefined;
    const run = await load(keeper, {
      useMyCollections: true,
      onSource: (s) => (source = s),
    });
    await edit(run, useMyCollectionsEdit(false));
    await source!.load({
      nowMs: NOW_MS + 24n * 3_600_000n,
      offsetMinutes: 0,
      clock: ticks(),
    });
    expect((await kept(files)).useMyCollections).toBe(false);
  });

  it("a plan that cannot be stored: a refresh is shown, a reset is refused, a file written each time is given up", async () => {
    const { keeper } = world();
    let answer: false | "changed" | null = null;
    let saves = 0;
    const lineups: StoredLineups = {
      start: (s, u) => keeper.start(s, u),
      save: (s, u, lineup, meta, pause, since) => {
        if (answer === null) {
          return keeper.save(s, u, lineup, meta, pause, since);
        }
        saves += 1;
        return Promise.resolve(answer);
      },
      changedSince: (s, u, revision) => keeper.changedSince(s, u, revision),
      edit: (s, u, apply) => keeper.edit(s, u, apply),
    };
    const run = await load(lineups);

    answer = false;
    await expect(replan(run)).resolves.toBeDefined();
    await expect(
      run.replanAsync(null, NOW_MS, undefined, true),
    ).rejects.toThrow("stored");
    answer = "changed";
    saves = 0;
    await expect(replan(run)).rejects.toThrow("stored");
    expect(saves).toBe(3);
  });

  it("forgets the old v1 choices at a stored reset, and at no other replan", async () => {
    const { keeper } = world();
    // Never returns: the reset must not wait for it.
    const forget = jest.fn(() => new Promise<boolean>(() => {}));
    let refuse = false;
    const lineups: StoredLineups = {
      start: (s, u) => keeper.start(s, u),
      save: (s, u, lineup, meta, pause, since) =>
        refuse
          ? Promise.resolve(false)
          : keeper.save(s, u, lineup, meta, pause, since),
      changedSince: (s, u, revision) => keeper.changedSince(s, u, revision),
      edit: (s, u, apply) => keeper.edit(s, u, apply),
    };
    const run = await load(lineups, { forget });
    const reset = () => run.replanAsync(null, NOW_MS, undefined, true);

    await replan(run);
    refuse = true;
    await expect(reset()).rejects.toThrow("stored");
    expect(forget).not.toHaveBeenCalled();

    refuse = false;
    await reset();
    expect(forget.mock.calls).toEqual([[server, user]]);
  });

  it("plans again when an edit lands while it plans", async () => {
    const { files, keeper } = world();
    const run = await load(keeper);
    const target = firstOn(run).id;

    const running = replan(run);
    await edit(run, setNumberEdit(target, 991, null));

    expect(channelNumber(channelIn((await running).lineup, target.value))).toBe(
      991,
    );
    expect(channelNumber(channelIn(await kept(files), target.value))).toBe(991);
  });

  it("changes nothing when the file cannot be read or the engine refuses", async () => {
    const { files, keeper } = world();
    const run = await load(keeper);
    const target = firstOn(run).id;
    const on = switchOnEdit(target, false);
    files.failRead = true;
    expect(await run.edit!(on, NOW_MS)).toEqual({ kind: "failed" });
    await expect(run.replanAsync(null, NOW_MS)).rejects.toThrow("read");
    files.failRead = false;
    expect(
      await run.edit!(setNumberEdit(target, 0, null), NOW_MS),
    ).toMatchObject({ kind: "refused" });
  });
});
