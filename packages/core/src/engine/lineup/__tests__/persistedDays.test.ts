// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { crc32Update } from "../../../primitives/crc32";
import { NO_EXTRAS, type ChannelRules } from "../../../rules/types";
import {
  canonicalId,
  FilmCollections,
  type RuleItem,
  type RuleSnapshot,
} from "../../../model/types";
import { TITLE_KEEPS_NONE, titleWeightsOf } from "../../../model/schedule";
import { episode, idOf, movie, snapshot } from "../../../testing/snapshots";
import { scheduleItemGroupId, type CanonicalId } from "../../../model/types";
import { runSync } from "../../stepping";
import {
  channelDays,
  dayRestorer,
  scheduledAt,
  type ChannelDay,
  type Scheduled,
} from "../channelDays";
import { lineupDayInputs } from "../dayInputs";
import {
  createLineup,
  createLineupChannel,
  customSource,
  leftoversSource,
  LineupIds,
  type ChannelState,
  type Lineup,
  type LineupChannel,
} from "../lineup";
import {
  DAY_FILE_VERSION,
  DAY_HOLDS,
  digestOf,
  encodeDaysSteps,
  nameOf,
  PersistedDays,
  readBodySteps,
  readHeaderSteps,
  type DayAccount,
  type DayKey,
  type DaySnapshotEvent,
  type DaySnapshotMiss,
  type DayStore,
  type StoredText,
} from "../persistedDays";
import { StarterCatalog } from "../starterCatalog";

// The built days kept on disk (the reference's `PersistedDaysTest`, `DaySnapshotCodecTest` and the file-size test): a file gives
// back exactly the days it was written from, and only while every input of those days is as it was. Anything else (another
// key, a torn or corrupt file, a format it does not know) is a miss, and the caller builds as if there were no file. The
// cases the reference has for a home set, keeps, a repair record and a Fire-only file format have no counterpart here (see
// persistedDays.ts); the rest are ported with the same shape.

const SERVER = idOf(0x5e);
const USER = idOf(0x5f);
const ACCOUNT: DayAccount = { server: SERVER, user: USER };
const LIBRARIES = [idOf(0xa0)];
const HOUR = 3_600_000n;
const DAY = 24n * HOUR;
const NOON = 1_792_411_200_000n;
const STAMP = "stamp-1";
const APP = "0.1.0";
const PACING = { pause: () => Promise.resolve(), now: () => 0 };

function rules(genre: string, start: string | null = null): ChannelRules {
  return {
    formatVersion: 1,
    name: null,
    seed: 7n,
    sources: [{ kind: "genre", name: genre, extras: NO_EXTRAS }],
    exclusions: null,
    maxRating: null,
    ordering: null,
    timing: {
      blockLength: null,
      alignToGrid: null,
      epochHours: null,
      graceHours: null,
      gridMinutes: null,
      minRuntimeSeconds: null,
      broadcastDay: { utcOffsetMinutes: 0, start, extras: NO_EXTRAS },
      extras: NO_EXTRAS,
    },
    filler: null,
    filters: null,
    extras: NO_EXTRAS,
  };
}

function custom(
  id: string,
  number: number,
  forRules: ChannelRules,
  state: ChannelState = "on",
): LineupChannel {
  return createLineupChannel({
    id: { idKind: "ChannelId", value: id },
    defaultNumber: number,
    numberOverride: null,
    nameOverride: null,
    state,
    source: customSource(forRules),
    onSinceMs: 0n,
  });
}

function leftovers(key: string, number: number): LineupChannel {
  return createLineupChannel({
    id: LineupIds.leftovers(key),
    defaultNumber: number,
    numberOverride: null,
    nameOverride: null,
    state: "on",
    source: leftoversSource({ recipeKey: key, maxRating: null }),
    onSinceMs: 0n,
  });
}

function lineupOf(...channels: LineupChannel[]): Lineup {
  return createLineup({
    serverId: SERVER,
    userId: USER,
    catalogVersion: StarterCatalog.VERSION,
    utcOffsetMinutes: 0,
    finalised: true,
    channels,
  });
}

const lineup = lineupOf(
  custom("custom:comedy", 110, rules("Comedy")),
  custom("custom:crime", 210, rules("Crime")),
  custom("custom:hidden", 310, rules("Horror"), "userHidden"),
  // On a second day start (noon), so two cut-offs are in play.
  custom("custom:late", 401, rules("Western", "12:00")),
  // Nothing matches it: its day is empty, with a reason.
  custom("custom:empty", 402, rules("Opera")),
  leftovers("odds-and-ends", 199),
);

const items: RuleItem[] = [
  ...[1, 2, 3, 4].map((n) => movie(idOf(n), { genres: ["Comedy"] })),
  ...[5, 6, 7].map((n) => movie(idOf(n), { genres: ["Crime"] })),
  ...[8, 9].map((n) => movie(idOf(n), { genres: ["Western"] })),
  movie(idOf(10), { genres: ["Horror"] }),
  // An episode of a series with a premiere date, and a movie that is deleted later.
  {
    ...episode(idOf(0x700), idOf(0x701), { genres: ["Crime"] }),
    item: {
      ...episode(idOf(0x700), idOf(0x701), { genres: ["Crime"] }).item,
      premiereDate: "2001-02-03",
      seasonNumber: 1,
      episodeNumber: 2,
    },
  },
  movie(idOf(0x702), { genres: ["Comedy"], deletedAtMs: NOON + DAY }),
].sort((a, b) => (a.item.id < b.item.id ? -1 : 1));

const snapshotAt = (cutoffMs: bigint): RuleSnapshot => ({
  ...snapshot({ items }),
  cutoffMs,
});

function scheduledOn(atMs: bigint, of: Lineup = lineup): Scheduled[] {
  return [...scheduledAt(of, atMs, { extrasFromMs: null })];
}

function builtOn(atMs: bigint, of: Lineup = lineup): ChannelDay[] {
  return [...channelDays(of, atMs, snapshotAt, { extrasFromMs: null })];
}

class MemoryDayStore implements DayStore {
  readonly files = new Map<string, string>();
  failReads = false;
  failWrites = false;
  private at = (account: DayAccount, name: string) =>
    `${account.server}.${account.user}.${name}`;

  read(account: DayAccount, name: string): Promise<StoredText> {
    if (this.failReads) return Promise.resolve({ kind: "failed" });
    const text = this.files.get(this.at(account, name));
    return Promise.resolve(
      text === undefined ? { kind: "absent" } : { kind: "present", text },
    );
  }
  write(account: DayAccount, name: string, text: string): Promise<boolean> {
    if (this.failWrites) return Promise.resolve(false);
    this.files.set(this.at(account, name), text);
    return Promise.resolve(true);
  }
  names(account: DayAccount): Promise<string[]> {
    const prefix = this.at(account, "");
    return Promise.resolve(
      [...this.files.keys()]
        .filter((k) => k.startsWith(prefix))
        .map((k) => k.slice(prefix.length)),
    );
  }
  delete(account: DayAccount, name: string): Promise<boolean> {
    this.files.delete(this.at(account, name));
    return Promise.resolve(true);
  }
  only(): [string, string] {
    expect(this.files.size).toBe(1);
    return [...this.files.entries()][0];
  }
}

/** Every fact of the days, the laid-out schedule included: equal lists are the same days. */
function describeDays(days: readonly ChannelDay[]): unknown {
  return days.map((d) => [
    d.channel,
    d.name,
    d.settings,
    d.n,
    d.epochStartMs,
    d.pool,
    d.hidden,
    d.ceilingRank,
    [...d.weights.byTitle],
    [...d.homed].sort(),
    d.films.entries,
    d.day.blocks,
  ]);
}

const OPTIONS = { extrasFromMs: null };
const restore = dayRestorer(lineup, OPTIONS);

let store: MemoryDayStore;
let events: DaySnapshotEvent[];

function persisted(app = APP, holds: readonly string[] = DAY_HOLDS) {
  return new PersistedDays(store, app, (e) => events.push(e), holds);
}

function keyOf(
  days: PersistedDays,
  o: {
    scheduled?: Scheduled[];
    account?: DayAccount;
    libraries?: string[];
    stamp?: string;
    of?: Lineup;
    catalog?: number;
    offset?: number;
  } = {},
): DayKey {
  const of = o.of ?? lineup;
  return days.keyOf({
    account: o.account ?? ACCOUNT,
    libraries: o.libraries ?? LIBRARIES,
    stamp: o.stamp ?? STAMP,
    utcOffsetMinutes: o.offset ?? of.utcOffsetMinutes,
    inputs: digestOf(lineupDayInputs(of, null)),
    catalog: o.catalog ?? StarterCatalog.VERSION,
    scheduled: o.scheduled ?? scheduledOn(NOON, of),
  });
}

async function save(
  days = persisted(),
  key = keyOf(days),
  built = builtOn(NOON),
): Promise<boolean> {
  return days.save(ACCOUNT, key, built, PACING);
}

function load(
  days = persisted(),
  key = keyOf(days),
  scheduled = scheduledOn(NOON),
  account = ACCOUNT,
): Promise<ChannelDay[] | null> {
  return days.load(account, key, scheduled, restore, PACING);
}

const lastMiss = (): DaySnapshotMiss => {
  const last = events[events.length - 1];
  if (last.kind !== "Miss") throw new Error(last.kind);
  return last.reason;
};

beforeEach(() => {
  store = new MemoryDayStore();
  events = [];
});

describe("PersistedDays", () => {
  it("aSavedDayReadsBackAsExactlyTheDaysItWasWrittenFrom", async () => {
    const scheduled = scheduledOn(NOON);
    expect(new Set(scheduled.map((s) => s.cut.cutoffMs)).size).toBeGreaterThan(
      1,
    );
    expect(await save()).toBe(true);
    const loaded = await load();
    expect(loaded).not.toBeNull();
    expect(describeDays(loaded!)).toEqual(describeDays(builtOn(NOON)));
    expect(loaded!.some((d) => d.hidden !== null)).toBe(true);
    expect(loaded!.some((d) => d.pool.some((i) => i.seriesId !== null))).toBe(
      true,
    );
    expect(
      loaded!.some((d) => d.pool.some((i) => i.deletedAtMs !== null)),
    ).toBe(true);
    expect(events[0].kind).toBe("Saved");
    expect(events[events.length - 1].kind).toBe("Hit");
  });

  it("aWeightAndAFilmMapRoundTrip", async () => {
    const built = builtOn(NOON);
    const base = built.find((d) => d.channel.id.value === "custom:comedy")!;
    const movieId = base.pool.find((i) => i.kind === "Movie")!.id;
    const title = base.pool[0].id;
    const days = built.map((d) =>
      d === base
        ? restore(
            scheduledOn(NOON).find((s) => s.channel.id === d.channel.id)!,
            {
              pool: d.pool,
              films: FilmCollections.of(new Map([[movieId, idOf(0xc0)]])),
              weights: titleWeightsOf(new Map([[title, 3]])),
              keeps: TITLE_KEEPS_NONE,
              hidden: null,
              homed: d.homed,
            },
          )
        : d,
    );
    const key = keyOf(persisted());
    const file = runSync(encodeDaysSteps(key, sortedById(days)));
    const header = runSync(readHeaderSteps(file));
    if (header.kind !== "read") throw new Error("header");
    const body = runSync(readBodySteps(file, header, days.length));
    const got = body.find((b) => b.channel === "custom:comedy")!.stored;
    expect(got.films.entries).toEqual([[movieId, idOf(0xc0)]]);
    expect([...got.weights.byTitle]).toEqual([[title, 3]]);
  });

  it("aDayFileWhoseChannelsDoNotMatchIsAMiss", async () => {
    await save();
    const [where, text] = store.only();
    const lines = text.split("\n");
    const dayAt = lines.length - scheduledOn(NOON).length;
    [lines[dayAt], lines[dayAt + 1]] = [lines[dayAt + 1], lines[dayAt]];
    store.files.set(where, withChecksum(lines.join("\n")));
    expect(await load()).toBeNull();
    expect(lastMiss()).toBe("Channels");
  });

  it("noFileIsAMiss", async () => {
    expect(await load()).toBeNull();
    expect(lastMiss()).toBe("Absent");
  });

  it("anotherAppBuildMisses", async () => {
    await save();
    const updated = persisted("0.2.0");
    expect(await load(updated, keyOf(updated))).toBeNull();
    expect(lastMiss()).toBe("App");
  });

  it("theHoldNamesAreKidHoldFifteenAndGrownUpHoldSixteen", () => {
    expect(DAY_HOLDS).toContain("kid-hold-15");
    expect(DAY_HOLDS).toContain("grown-up-hold-16");
    expect(DAY_HOLDS).toContain("curation-3");
    expect(DAY_HOLDS).toContain("extras-1");
  });

  it("anotherHoldVersionMisses", async () => {
    await save();
    const held = persisted(APP, ["kid-hold-0", "grown-up-hold-2"]);
    expect(await load(held, keyOf(held))).toBeNull();
    expect(lastMiss()).toBe("Holds");
  });

  it("anotherAccountFindsNoFileAndAForeignHeaderMisses", async () => {
    await save();
    const other = { server: SERVER, user: idOf(0xe0) };
    const days = persisted();
    expect(
      await load(
        days,
        keyOf(days, { account: other }),
        scheduledOn(NOON),
        other,
      ),
    ).toBeNull();
    expect(lastMiss()).toBe("Absent");
    // Were another account's file ever found under this one, its header still tells.
    expect(await load(days, keyOf(days, { account: other }))).toBeNull();
    expect(lastMiss()).toBe("Account");
  });

  it.each<[string, Parameters<typeof keyOf>[1], DaySnapshotMiss]>([
    ["otherLibraries", { libraries: [idOf(0xd0)] }, "Libraries"],
    ["aSnapshotChange", { stamp: "stamp-2" }, "Snapshot"],
    ["anotherCatalog", { catalog: StarterCatalog.VERSION + 1 }, "Catalog"],
    ["anotherUtcOffset", { offset: 60 }, "Offset"],
  ])("%s misses", async (_name, change, reason) => {
    await save();
    const days = persisted();
    expect(await load(days, keyOf(days, change))).toBeNull();
    expect(lastMiss()).toBe(reason);
  });

  it("aChangedChannelRuleMisses", async () => {
    await save();
    const days = persisted();
    const edited = lineupOf(
      ...lineup.channels.map((c) =>
        c.id.value === "custom:comedy"
          ? custom("custom:comedy", 110, rules("Drama"))
          : c,
      ),
    );
    expect(
      await load(
        days,
        keyOf(days, { of: edited, scheduled: scheduledOn(NOON, edited) }),
      ),
    ).toBeNull();
    expect(lastMiss()).toBe("Lineup");
  });

  it("aRenumberOrRenameKeepsTheFile", async () => {
    await save();
    const days = persisted();
    const renumbered = lineupOf(
      ...lineup.channels.map((c) =>
        c.id.value === "custom:crime" ? { ...c, defaultNumber: 211 } : c,
      ),
    );
    const key = keyOf(days, {
      of: renumbered,
      scheduled: scheduledOn(NOON, renumbered),
    });
    expect(await load(days, key, scheduledOn(NOON, renumbered))).not.toBeNull();
  });

  it("theNextDayHasItsOwnFile", async () => {
    await save();
    const days = persisted();
    const tomorrow = scheduledOn(NOON + DAY);
    expect(
      await load(days, keyOf(days, { scheduled: tomorrow }), tomorrow),
    ).toBeNull();
    expect(lastMiss()).toBe("Absent");
  });

  it("aHeaderForOtherCutoffsOrDaysMisses", async () => {
    await save();
    const days = persisted();
    const key = keyOf(days);
    // A file found under the name of other cut-offs (it was moved, say) still tells by its header.
    const shifted = {
      ...key,
      cutoffs: key.cutoffs.map((c) => (BigInt(c) + 1n).toString()),
    };
    store.files.set(`${SERVER}.${USER}.${nameOf(shifted)}`, store.only()[1]);
    store.files.delete(`${SERVER}.${USER}.${nameOf(key)}`);
    expect(await load(days, shifted)).toBeNull();
    expect(lastMiss()).toBe("Cutoffs");
    store.files.set(`${SERVER}.${USER}.${nameOf(key)}`, store.only()[1]);
    expect(
      await load(days, {
        ...key,
        days: key.days.map((d) => (BigInt(d) + 1n).toString()),
      }),
    ).toBeNull();
    expect(lastMiss()).toBe("Channels");
    expect(
      await load(days, { ...key, channels: [...key.channels].reverse() }),
    ).toBeNull();
    expect(lastMiss()).toBe("Channels");
  });

  it.each([
    [
      "another format",
      (t: string) => t.replace(`"format":${DAY_FILE_VERSION},`, '"format":99,'),
    ],
    [
      "an older format",
      (t: string) => t.replace(`"format":${DAY_FILE_VERSION},`, '"format":0,'),
    ],
  ])("%s misses and is never decoded", async (_name, change) => {
    await save();
    const [where, text] = store.only();
    store.files.set(where, change(text));
    expect(await load()).toBeNull();
    expect(lastMiss()).toBe("Format");
  });

  it("aTornFileMisses", async () => {
    await save();
    const [where, text] = store.only();
    for (const length of [
      0,
      10,
      text.length / 3,
      text.length / 2,
      text.length - 2,
    ]) {
      store.files.set(where, text.slice(0, Math.floor(length)));
      expect(await load()).toBeNull();
      expect(lastMiss()).toBe("Unreadable");
    }
  });

  it("aFlippedDigitInTheKeyFailsTheChecksumRatherThanMissingAsAnotherKey", async () => {
    await save();
    const [where, text] = store.only();
    const flipped = text.replace('"stamp":"stamp-1"', '"stamp":"stamp-2"');
    store.files.set(where, flipped);
    expect(await load()).toBeNull();
    expect(lastMiss()).toBe("Unreadable");
    // With a checksum made for it, the same header is read, and is another snapshot.
    store.files.set(where, withChecksum(flipped));
    expect(await load()).toBeNull();
    expect(lastMiss()).toBe("Snapshot");
  });

  it("aFlippedDigitOrBitFailsTheChecksumAndMisses", async () => {
    await save();
    const [where, text] = store.only();
    const body = text.slice(text.indexOf("\n") + 1);
    // A runtime digit, a date digit and a character of a pool's bitset: each still decodes, as another schedule.
    const runtime = body.indexOf('"1800000"') + 1;
    const date = body.indexOf('"2001-') + 4;
    const bits = body.indexOf('"bits":"') + '"bits":"'.length;
    for (const at of [runtime, date, bits]) {
      const chars = [...body];
      chars[at] = chars[at] === "1" ? "2" : "1";
      const flipped = chars.join("");
      expect(flipped).not.toBe(body);
      const head = text.slice(0, text.indexOf("\n"));
      store.files.set(where, `${head}\n${flipped}`);
      expect(await load()).toBeNull();
      expect(lastMiss()).toBe("Unreadable");
      // The same change with a checksum to match is read: it is the checksum that refused it.
      store.files.set(where, withChecksum(`${head}\n${flipped}`));
      const got = await load();
      expect(got === null ? lastMiss() : "read").toBe("read");
    }
  });

  it("aCorruptFileMisses", async () => {
    await save();
    const [where, text] = store.only();
    const head = text.slice(0, text.indexOf("\n"));
    const count = scheduledOn(NOON).length;
    const ids = scheduledOn(NOON)
      .map((s) => s.channel.id.value)
      .sort();
    const a = "a".repeat(32);
    const dayLines = (day: string, n: number) =>
      Array.from({ length: n }, (_, i) =>
        JSON.stringify({ c: ids[i] ?? "extra", ...JSON.parse(day) }),
      ).join("\n");
    const one = (itemsLine: string, days: string, n = count) =>
      `{"series":[],"collections":[],"titles":[],"items":1,"days":${n}}\n${itemsLine}\n${dayLines(days, n)}`;
    const item = (kind: number, series: number | null = null) =>
      `[["${a}",${kind},"60000","0",null,null,null,${series},null,null]]`;
    const corrupt = [
      "not json at all",
      `{"format":${DAY_FILE_VERSION}}\n{}`,
      `${head}\n{"series":[],"collections":[],"titles":[],"items":0,"days":0}`,
      withChecksum(`${head}\n{"unknown":1}`),
      // A negative row, and a row past the end.
      withChecksum(`${head}\n${one(item(0), '{"rows":[-1]}')}`),
      withChecksum(`${head}\n${one(item(0), '{"rows":[1]}')}`),
      // A bitset longer than the table (bit 8 of one item), and base64 that is not base64.
      withChecksum(`${head}\n${one(item(0), '{"bits":"AAE="}')}`),
      withChecksum(`${head}\n${one(item(0), '{"bits":"!!not base64!!"}')}`),
      // One day more than are scheduled, and a day written both ways.
      withChecksum(`${head}\n${one(item(0), '{"rows":[0]}', count + 1)}`),
      withChecksum(`${head}\n${one(item(0), '{"rows":[0],"bits":"AQ=="}')}`),
      // An item of no known kind, and a series index the table lacks.
      withChecksum(`${head}\n${one(item(7), '{"rows":[0]}')}`),
      withChecksum(`${head}\n${one(item(1, -1), '{"rows":[0]}')}`),
    ];
    for (const bytes of corrupt) {
      store.files.set(where, bytes);
      expect(await load()).toBeNull();
      expect(lastMiss()).toBe("Unreadable");
    }
    // The well-formed control: one item, one row each, reads.
    store.files.set(
      where,
      withChecksum(`${head}\n${one(item(0), '{"rows":[0]}')}`),
    );
    expect(await load()).not.toBeNull();
  });

  it("aWeightOutsideItsRangeOrForATitleTheDayDoesNotAirIsAFault", async () => {
    const days = persisted();
    const key = keyOf(days);
    const built = builtOn(NOON);
    const base = built.find((d) => d.channel.id.value === "custom:comedy")!;
    const title = base.pool[0].id;
    const withWeight = built.map((d) =>
      d === base
        ? restore(
            scheduledOn(NOON).find((s) => s.channel.id === d.channel.id)!,
            {
              pool: d.pool,
              films: d.films,
              weights: titleWeightsOf(new Map([[title, 2]])),
              keeps: TITLE_KEEPS_NONE,
              hidden: null,
              homed: d.homed,
            },
          )
        : d,
    );
    const text = runSync(encodeDaysSteps(key, sortedById(withWeight)));
    expect(text).toContain('"weights":[[0,2]]');
    const stranger = idOf(0x7777);
    const head = text.slice(0, text.indexOf("\n"));
    const lines = text.split("\n");
    const titlesAt = lines.findIndex((l) => l.startsWith('{"series"'));
    const read = (t: string) => {
      const h = runSync(readHeaderSteps(withChecksum(t)));
      if (h.kind !== "read") throw new Error("header");
      return runSync(readBodySteps(withChecksum(t), h, built.length));
    };
    expect(() => read(text)).not.toThrow();
    for (const bad of [
      '"weights":[[0,4]]',
      '"weights":[[0,0]]',
      '"weights":[[-1,2]]',
      '"weights":[[0,2],[0,3]]',
    ]) {
      expect(() => read(text.replace('"weights":[[0,2]]', bad))).toThrow();
    }
    // A title the day does not air.
    const foreign = lines.map((l, i) =>
      i === titlesAt
        ? l.replace(`"titles":["${title}"]`, `"titles":["${stranger}"]`)
        : l,
    );
    expect(() => read(foreign.join("\n"))).toThrow();
    expect(head.length).toBeGreaterThan(0);
  });

  it("aFailedReadMisses", async () => {
    await save();
    store.failReads = true;
    expect(await load()).toBeNull();
    expect(lastMiss()).toBe("Unreadable");
  });

  it("aFailedWriteIsReportedAndKeepsNothing", async () => {
    store.failWrites = true;
    expect(await save()).toBe(false);
    expect(events[events.length - 1].kind).toBe("SaveFailed");
    expect(store.files.size).toBe(0);
  });

  it("aKeyWhoseWriteFailedIsNotEncodedAgainInThisProcess", async () => {
    const days = persisted();
    store.failWrites = true;
    expect(await save(days)).toBe(false);
    store.failWrites = false;
    expect(await save(days)).toBe(false);
    expect(events.map((e) => e.kind)).toEqual(["SaveFailed"]);
    expect(store.files.size).toBe(0);
    // Another key is written as usual, and so is the same key in a new process.
    const tomorrow = scheduledOn(NOON + DAY);
    expect(
      await save(
        days,
        keyOf(days, { scheduled: tomorrow }),
        builtOn(NOON + DAY),
      ),
    ).toBe(true);
    expect(await save(persisted())).toBe(true);
  });

  it("aDisabledCacheFindsAndKeepsNothing", async () => {
    const off = PersistedDays.disabled();
    expect(off.enabled).toBe(false);
    expect(await off.save(ACCOUNT, keyOf(off), builtOn(NOON), PACING)).toBe(
      false,
    );
    expect(await load(off, keyOf(off))).toBeNull();
  });

  it("aNameIsShortWhateverTheNumberOfCutoffs", () => {
    const key = keyOf(persisted());
    const many = {
      ...key,
      cutoffs: Array.from({ length: 500 }, (_, i) => String(10 ** 15 + i)),
    };
    for (const k of [key, many]) {
      expect(nameOf(k)).toMatch(/^[0-9a-z_-]{1,64}$/);
    }
    expect(nameOf(key)).not.toBe(
      nameOf({ ...key, cutoffs: [...key.cutoffs, "99999999999999"] }),
    );
  });

  async function saveAt(days: PersistedDays, atMs: bigint) {
    const scheduled = scheduledOn(atMs);
    await save(days, keyOf(days, { scheduled }), builtOn(atMs));
  }
  const nameAt = (atMs: bigint) =>
    nameOf(keyOf(persisted(), { scheduled: scheduledOn(atMs) }));

  it("onlyTheLatestThreeSetsOfCutoffsAreKept", async () => {
    const days = persisted();
    const stray = { server: idOf(0xf0), user: USER };
    await store.write(stray, "1_2_3", "x");
    await store.write(ACCOUNT, "not-a-day", "x");
    for (let day = 0n; day <= 4n; day++) await saveAt(days, NOON + day * DAY);
    const wanted = [2n, 3n, 4n].map((d) => nameAt(NOON + d * DAY));
    expect(new Set(await store.names(ACCOUNT))).toEqual(new Set(wanted));
    expect(await store.names(stray)).toEqual(["1_2_3"]);
  });

  it("withTwoDayStartsTheCurrentDayOutlivesBothOfTheNextOnes", async () => {
    const days = persisted();
    const current = NOON - HOUR / 2n;
    const morning = NOON + 18n * HOUR;
    expect(new Set([nameAt(current), nameAt(NOON), nameAt(morning)]).size).toBe(
      3,
    );
    for (const at of [current, NOON, morning]) await saveAt(days, at);
    const scheduled = scheduledOn(current);
    expect(
      await load(days, keyOf(days, { scheduled }), scheduled),
    ).not.toBeNull();
    expect((await store.names(ACCOUNT)).length).toBe(3);
  });

  it("aSetDatedFurtherAheadThanADayCanBeIsDropped", async () => {
    const days = persisted();
    await saveAt(days, NOON + 30n * DAY);
    await saveAt(days, NOON + 3n * DAY);
    await saveAt(days, NOON);
    const kept = new Set(await store.names(ACCOUNT));
    expect(kept.has(nameAt(NOON + 30n * DAY))).toBe(false);
    expect(kept).toEqual(new Set([nameAt(NOON), nameAt(NOON + 3n * DAY)]));
  });

  it("theFileHoldsNoNamesOrTitles", async () => {
    await save();
    const text = store.only()[1];
    for (const word of ["Comedy", "Crime", "Western", "Opera"]) {
      // A genre is a rule, not in the file; only IDs and numbers are.
      expect(text).not.toContain(word);
    }
  });

  it("aRestoredDayLaysOutNothingUntilItsScheduleIsRead", async () => {
    await save();
    const loaded = (await load())!;
    for (const day of loaded) {
      const layout = Object.getOwnPropertyDescriptor(day, "day");
      expect(layout?.get).toBeDefined();
      expect(layout?.value).toBeUndefined();
    }
    // The day's own start and end need no layout.
    expect(loaded[0].epochEndMs - loaded[0].epochStartMs).toBe(DAY);
    expect(loaded[0].day).toBe(loaded[0].day);
  });

  it("keepsTheHomesOfADayAndRejectsAHomeTheDayDoesNotAir", () => {
    const built = builtOn(NOON);
    const base = built.find((d) => d.channel.id.value === "custom:comedy")!;
    const restored = (homed: ReadonlySet<CanonicalId>) =>
      built.map((d) =>
        d === base
          ? restore(
              scheduledOn(NOON).find((s) => s.channel.id === d.channel.id)!,
              {
                pool: d.pool,
                films: d.films,
                weights: d.weights,
                keeps: TITLE_KEEPS_NONE,
                hidden: null,
                homed,
              },
            )
          : d,
      );
    const read = (days: readonly ChannelDay[]) => {
      const file = runSync(
        encodeDaysSteps(keyOf(persisted()), sortedById(days)),
      );
      const header = runSync(readHeaderSteps(file));
      if (header.kind !== "read") throw new Error("header");
      return runSync(readBodySteps(file, header, days.length)).find(
        (b) => b.channel === "custom:comedy",
      )!.stored;
    };
    const home = scheduleItemGroupId(base.pool[0]);

    expect([...read(restored(new Set([home]))).homed]).toEqual([home]);
    expect(() => read(restored(new Set([idOf(0xfff)])))).toThrow();

    // A home list the writer never makes, under a checksum that is right.
    const days = sortedById(restored(new Set([home])));
    const file = runSync(encodeDaysSteps(keyOf(persisted()), days));
    const row = /"homes":\[(\d+)\]/.exec(file)![1];
    for (const homes of [`[${row},${row}]`, "[999999]", "1"]) {
      const forged = withChecksum(
        file.replace(`"homes":[${row}]`, `"homes":${homes}`),
      );
      const header = runSync(readHeaderSteps(forged));
      if (header.kind !== "read") throw new Error("header");
      expect(() =>
        runSync(readBodySteps(forged, header, days.length)),
      ).toThrow();
    }
  });

  it("aRestoredDayEqualsTheBuiltOneAndLaysItOutTheSame", () => {
    const built = builtOn(NOON);
    const scheduled = scheduledOn(NOON);
    const again = scheduled.map((s, i) =>
      restore(s, {
        pool: built[i].pool,
        films: built[i].films,
        weights: built[i].weights,
        keeps: TITLE_KEEPS_NONE,
        hidden: built[i].hidden,
        homed: built[i].homed,
      }),
    );
    expect(describeDays(again)).toEqual(describeDays(built));
  });
});

describe("the size of the file", () => {
  it("is small and quick to read for about a hundred channels over a large library", async () => {
    const lib: RuleItem[] = Array.from({ length: 20_000 }, (_, i) =>
      movie(canonicalId((i + 1).toString(16).padStart(32, "0")), {
        genres: [["Comedy", "Crime", "Western", "Drama"][i % 4]],
        runtimeMs: BigInt([5_400_000, 7_200_000, 3_600_000][i % 3]),
      }),
    );
    const channels = [
      ...Array.from({ length: 98 }, (_, n) =>
        custom(
          `custom:${n}`,
          400 + n,
          rules(["Comedy", "Crime", "Western", "Drama"][n % 4]),
        ),
      ),
      leftovers("odds-and-ends", 199),
    ];
    const big = lineupOf(...channels);
    const at = (cutoffMs: bigint): RuleSnapshot => ({
      ...snapshot({ items: lib }),
      cutoffMs,
    });
    const days = [...channelDays(big, NOON, at, OPTIONS)];
    const scheduled = [...scheduledAt(big, NOON, OPTIONS)];
    const store2 = new MemoryDayStore();
    const keeper = new PersistedDays(store2, APP, (e) => events.push(e));
    const key = keeper.keyOf({
      account: ACCOUNT,
      libraries: LIBRARIES,
      stamp: STAMP,
      utcOffsetMinutes: 0,
      inputs: digestOf(lineupDayInputs(big, null)),
      catalog: StarterCatalog.VERSION,
      scheduled,
    });
    const t0 = Date.now();
    expect(await keeper.save(ACCOUNT, key, days, PACING)).toBe(true);
    const encodeMs = Date.now() - t0;
    const text = store2.only()[1];
    // Pauses a slice at a time: count the steps and the longest slice of an unpaced read.
    const restoreBig = dayRestorer(big, OPTIONS);
    let longest = 0;
    let last = Date.now();
    const timed = {
      pause: () => {
        const now = Date.now();
        longest = Math.max(longest, now - last);
        last = now;
        return Promise.resolve();
      },
      now: () => Date.now(),
      budgetMs: 8,
    };
    const t1 = Date.now();
    const read = await keeper.load(ACCOUNT, key, scheduled, restoreBig, timed);
    const readMs = Date.now() - t1;
    expect(describeDays(read!)).toEqual(describeDays(days));
    console.info(
      `PersistedDaysSize channels=${scheduled.length} items=${lib.length} chars=${text.length} encodeMs=${encodeMs} readMs=${readMs} longestSliceMs=${longest}`,
    );
    expect(text.length).toBeLessThan(8 * 1024 * 1024);
  }, 120_000);
});

function sortedById(days: readonly ChannelDay[]): ChannelDay[] {
  return [...days].sort((a, b) =>
    a.channel.id.value < b.channel.id.value ? -1 : 1,
  );
}

// `text` with its header's CRC-32 worked out again over its key and body, as the codec does.
function withChecksum(text: string): string {
  const newline = text.indexOf("\n");
  const header = JSON.parse(text.slice(0, newline)) as {
    format: number;
    crc: number;
    key: unknown;
  };
  const crc = crc32Update(
    crc32Update(0, JSON.stringify(header.key)),
    text.slice(newline + 1),
  );
  return `${JSON.stringify({ ...header, crc })}${text.slice(newline)}`;
}

describe("digestOf", () => {
  it("tells different text apart and is stable", () => {
    expect(digestOf("a")).toBe(digestOf("a"));
    expect(digestOf("a")).not.toBe(digestOf("b"));
    expect(digestOf("")).toBe("00000000-0");
  });
});
