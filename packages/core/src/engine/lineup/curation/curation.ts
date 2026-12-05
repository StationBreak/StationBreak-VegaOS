// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { ChannelId } from "../../../model/channelId";
import type { SchedulerSettings } from "../../../model/schedule";
import {
  titleKeepsOf,
  titleWeightsOf,
  type TitleKeeps,
  type TitleWeights,
} from "../../../model/schedule";
import type {
  CanonicalId,
  RuleSnapshot,
  ScheduleItem,
} from "../../../model/types";
import type { ChannelRules } from "../../../rules/types";
import { CurationTables } from "../curationTables";
import { QUALIFYING_BAR, type Recipe } from "../recipe";
import { CurationDefaults, minLong, wrapLong } from "./curationDefaults";
import { LaneBuilder, TONES, type Lane } from "./curationLanes";
import { lateOnPool, type LateOnPool } from "./lateOnPool";
import { runSync, type Steps } from "../../stepping";

/**
 * One channel the curation reads: its recipe, whether it is a kid channel, its resolved `rules` (household sources
 * already applied), its `settings`, and its `pool`, evaluated under its kid or grown-up policy. The curation only ever
 * takes items out of `pool`; it never adds one. Build one with `createCurationChannel`.
 */
export interface CurationChannel {
  readonly id: ChannelId;
  readonly number: number;
  readonly recipe: Recipe;
  readonly kid: boolean;
  readonly rules: ChannelRules;
  readonly settings: SchedulerSettings;
  readonly pool: readonly ScheduleItem[];
}

/** The `CurationChannel` of `input`: a plain carrier, with no checks. */
export function createCurationChannel(input: CurationChannel): CurationChannel {
  return { ...input };
}

/**
 * A channel's pool after curation. `items` are its members' airable items in canonical-ID order; `claimed` is the
 * same list (trimming is the scheduler's, from `keeps`, so a trimmed item is still claimed). `keeps` holds the share
 * cap in ms of every member series over it.
 */
export interface CuratedPool {
  readonly items: readonly ScheduleItem[];
  readonly claimed: readonly ScheduleItem[];
  readonly weights: TitleWeights;
  readonly keeps: TitleKeeps;
}

/** The `CuratedPool` of `input`: a plain carrier, with no checks. */
export function createCuratedPool(input: CuratedPool): CuratedPool {
  return { ...input };
}

/** What a channel holds after homing: its titles, their hours whole and under the share cap, and its anchors. */
export interface ChannelStats {
  readonly titles: number;
  readonly totalMs: bigint;
  readonly cappedMs: bigint;
  readonly anchors: number;
  readonly qualifies: boolean;
}

/** The `ChannelStats` of `input`: a plain carrier, with no checks. */
export function createChannelStats(input: ChannelStats): ChannelStats {
  return { ...input };
}

/**
 * Where every title lives, and what each channel holds when homed. The Kotlin constructor is `internal`: only the
 * curation and the selection's tests build one. A channel ID is an object here, so the per-channel maps are keyed by
 * the ID's text (`ChannelId.value`), which is what the Kotlin value type compares.
 */
export class Homes {
  private readonly titleIndex: ReadonlyMap<CanonicalId, number>;

  private readonly homeOfTitle: readonly (ChannelId | null)[];

  private readonly statsOf: ReadonlyMap<string, ChannelStats>;

  private readonly candidatesOf: ReadonlyMap<string, number>;

  constructor(
    titleIndex: ReadonlyMap<CanonicalId, number>,
    homeOfTitle: readonly (ChannelId | null)[],
    statsOf: ReadonlyMap<string, ChannelStats>,
    candidatesOf: ReadonlyMap<string, number>,
  ) {
    this.titleIndex = titleIndex;
    this.homeOfTitle = homeOfTitle;
    this.statsOf = statsOf;
    this.candidatesOf = candidatesOf;
  }

  /** The home channel of `title`, or null when no channel has it as a candidate. */
  homeOf(title: CanonicalId): ChannelId | null {
    const index = this.titleIndex.get(title);
    if (index === undefined) return null;
    return this.homeOfTitle[index] ?? null;
  }

  /** The stats of `channel`, which must be one of the channels the homes were worked out over. */
  stats(channel: ChannelId): ChannelStats {
    const stats = this.statsOf.get(channel.value);
    if (stats === undefined) {
      throw new RangeError("The channel was not one of the curated channels");
    }
    return stats;
  }

  /**
   * How many titles `channel` has as candidates: the titles of its airable pool that the anime rule admits. Zero
   * means nothing fits the channel at all; it does not depend on which other channels were curated with it.
   */
  candidates(channel: ChannelId): number {
    const count = this.candidatesOf.get(channel.value);
    if (count === undefined) {
      throw new RangeError("The channel was not one of the curated channels");
    }
    return count;
  }
}

/** The result of `Curation.curate`: each channel's curated pool, and where every candidate title lives. */
export interface Curated {
  readonly pools: ReadonlyMap<ChannelId, CuratedPool>;
  readonly homes: Homes;
}

/**
 * Homes a subset of the channels it was built over. A channel's lane (candidates, hours, anchors, scores) depends only
 * on the channel and the snapshot, never on the other channels, so the lanes are built once and a subset re-runs only
 * the homing and the stats.
 */
export interface Homing {
  /** The homes over `channels`, or over every channel when null. Channels it was not built over are ignored. */
  homes(channels: ReadonlySet<ChannelId> | null): Homes;
}

class CurationHoming implements Homing {
  private readonly built: LaneBuilder;

  constructor(built: LaneBuilder) {
    this.built = built;
  }

  homes(channels: ReadonlySet<ChannelId> | null): Homes {
    let lanes: readonly Lane[];
    if (channels === null) {
      lanes = this.built.lanes;
    } else {
      const wanted = new Set<string>();
      for (const id of channels) wanted.add(id.value);
      lanes = this.built.lanes.filter((lane) =>
        wanted.has(lane.channel.id.value),
      );
    }
    return new CurationRun(this.built, lanes).homes();
  }
}

/**
 * The cross-channel curation step (spec 23, `curation-1`): one home per title by an integer fit score; guests on
 * grown-up channels, under a 30 % share except on guest-only (decade) channels, which are built from guests; the 25 %
 * share cap as per-series keeps; and weights 3/2/1. Title facts come from the snapshot, so the channels passed do not
 * change them. Integer arithmetic only, and every result is in channel-number or canonical-ID order, so any input
 * order gives the same answer.
 *
 * The maps of pools are keyed by the channel's own `ChannelId` object (the one in `CurationChannel.id`), in channel
 * order.
 */
export const Curation = {
  VERSION_NAME: CurationTables.VERSION_NAME,

  /** Homes every candidate title onto `channels` and gives each channel's stats. */
  homes(snapshot: RuleSnapshot, channels: readonly CurationChannel[]): Homes {
    return Curation.homing(snapshot, channels).homes(null);
  },

  /** A homing over `channels` that works out their lanes once and homes any subset of them. */
  homing(snapshot: RuleSnapshot, channels: readonly CurationChannel[]): Homing {
    return runSync(Curation.homingSteps(snapshot, channels));
  },

  /** `homing`, as steps (the lanes are the long part): the same work, yielding every `CURATION_CHUNK_ITEMS` items. */
  *homingSteps(
    snapshot: RuleSnapshot,
    channels: readonly CurationChannel[],
  ): Steps<Homing> {
    return new CurationHoming(
      yield* LaneBuilder.steps(snapshot, sortedChannels(channels)),
    );
  },

  /**
   * The pool `channel` airs when it is switched on after the basis `homes` were taken, until the next boundary (see
   * `lateOnPool`): its own titles, and the basis's homed titles as guests.
   */
  lateOn(
    snapshot: RuleSnapshot,
    channel: CurationChannel,
    homes: Homes | null,
  ): LateOnPool {
    return lateOnPool(snapshot, channel, homes);
  },

  /** The curated pools of the switched-on channels `on`: homes over `on`, then guests, keeps and weights. */
  pools(
    snapshot: RuleSnapshot,
    on: readonly CurationChannel[],
  ): ReadonlyMap<ChannelId, CuratedPool> {
    return Curation.curate(snapshot, on).pools;
  },

  /**
   * `pools` and the `homes` over `on` they were made from, in one run: the day build reads both (a channel switched
   * on in the middle of a day airs what the basis channels do not home as its own and the rest as guests, `lateOn`).
   */
  curate(snapshot: RuleSnapshot, on: readonly CurationChannel[]): Curated {
    return runSync(Curation.curateSteps(snapshot, on));
  },

  /**
   * `curate`, as steps: the one algorithm behind it and the day build's curation. The lanes (the long part) yield every
   * `CURATION_CHUNK_ITEMS` items; what follows (the homes, the guests and the keeps) is one slice here.
   */
  *curateSteps(
    snapshot: RuleSnapshot,
    on: readonly CurationChannel[],
  ): Steps<Curated> {
    const run = new CurationRun(
      yield* LaneBuilder.steps(snapshot, sortedChannels(on)),
    );
    // The homes first: the guests and their cap, which pools() places, never move a home.
    const homes = run.homes();
    return { pools: run.pools(), homes };
  },
};

// A guest's packed sort key keeps its index in the low bits: far more than any channel's candidates.
// An anchor homes a title only where its channel holds at least 1 / ANCHOR_SHARE_DEN of the title's airable hours (#1153).
const ANCHOR_SHARE_DEN = 4n;
const GUEST_BITS = 24n;
const GUEST_MASK = (1n << GUEST_BITS) - 1n;

/** Channel number, then ID (the Kotlin `CHANNEL_ORDER`). */
export function CHANNEL_ORDER(a: CurationChannel, b: CurationChannel): number {
  if (a.number !== b.number) return a.number < b.number ? -1 : 1;
  if (a.id.value < b.id.value) return -1;
  if (a.id.value > b.id.value) return 1;
  return 0;
}

function sortedChannels(
  channels: readonly CurationChannel[],
): CurationChannel[] {
  const sorted = [...channels].sort(CHANNEL_ORDER);
  const seen = new Set<string>();
  for (const c of sorted) {
    if (seen.has(c.id.value)) throw new RangeError("A channel is curated once");
    seen.add(c.id.value);
  }
  return sorted;
}

/** One run of the curation over a fixed channel list: everything is worked out once, in plain loops. */
class CurationRun {
  private readonly built: LaneBuilder;

  private readonly lanes: readonly Lane[];

  private readonly titles: LaneBuilder["titles"];

  // The run's marks, parallel to each lane's candidates.
  private readonly home: boolean[][];

  private readonly guest: boolean[][];

  // Candidate channels by title: entries titleStart[t] until titleStart[t + 1] give (lane, candidate position), in
  // lane order, which is channel order.
  private readonly titleStart: Int32Array;

  private readonly entryLane: Int32Array;

  private readonly entryPos: Int32Array;

  private readonly entryScore: bigint[];

  private readonly homeLane: Int32Array;

  constructor(built: LaneBuilder, lanes: readonly Lane[] = built.lanes) {
    this.built = built;
    this.lanes = lanes;
    this.titles = built.titles;
    this.home = lanes.map((lane) =>
      new Array<boolean>(lane.cand.length).fill(false),
    );
    this.guest = lanes.map((lane) =>
      new Array<boolean>(lane.cand.length).fill(false),
    );
    this.titleStart = new Int32Array(this.titles.length + 1);
    this.homeLane = new Int32Array(this.titles.length);
    for (const lane of lanes)
      for (const t of lane.cand) this.titleStart[t + 1]++;
    for (let t = 0; t < this.titles.length; t++) {
      this.titleStart[t + 1] += this.titleStart[t];
    }
    const entries = this.titleStart[this.titles.length];
    this.entryLane = new Int32Array(entries);
    this.entryPos = new Int32Array(entries);
    this.entryScore = new Array<bigint>(entries).fill(0n);
    const fill = this.titleStart.slice();
    for (let l = 0; l < lanes.length; l++) {
      const cand = lanes[l].cand;
      for (let p = 0; p < cand.length; p++) {
        const e = fill[cand[p]]++;
        this.entryLane[e] = l;
        this.entryPos[e] = p;
        this.entryScore[e] = lanes[l].score[p];
      }
    }
    for (let t = 0; t < this.titles.length; t++) this.placeHome(t);
  }

  // The best fit among the title's candidate channels, guest-only ones left out while any other fits, and so are anchors that
  // cannot air a quarter of the title (#1153): they stay guest candidates. With no one left, the rule before #1153 stands. Ties
  // go to the lower number: lanes are in number order and only a strictly higher score replaces the best so far.
  private placeHome(t: number): void {
    let anyRegular = false;
    for (let e = this.titleStart[t]; e < this.titleStart[t + 1]; e++) {
      anyRegular = anyRegular || !this.lanes[this.entryLane[e]].guestOnly;
    }
    let best = this.bestHome(t, anyRegular, true);
    if (best < 0) best = this.bestHome(t, anyRegular, false);
    this.homeLane[t] = best < 0 ? -1 : this.entryLane[best];
    if (best >= 0) this.home[this.entryLane[best]][this.entryPos[best]] = true;
  }

  private bestHome(t: number, anyRegular: boolean, shareRule: boolean): number {
    let best = -1;
    for (let e = this.titleStart[t]; e < this.titleStart[t + 1]; e++) {
      const lane = this.lanes[this.entryLane[e]];
      const short =
        shareRule &&
        lane.anchor[this.entryPos[e]] &&
        wrapLong(lane.ms[this.entryPos[e]] * ANCHOR_SHARE_DEN) <
          this.built.titleMs[t];
      const eligible = (!anyRegular || !lane.guestOnly) && !short;
      if (
        eligible &&
        (best < 0 || this.entryScore[e] > this.entryScore[best])
      ) {
        best = e;
      }
    }
    return best;
  }

  // A member airs here: every candidate of a kid channel, the homes and guests of a grown-up one.
  private isMember(l: number, p: number): boolean {
    return this.lanes[l].kid || this.home[l][p] || this.guest[l][p];
  }

  homes(): Homes {
    const homeIds: (ChannelId | null)[] = new Array<ChannelId | null>(
      this.titles.length,
    ).fill(null);
    for (let t = 0; t < this.titles.length; t++) {
      if (this.homeLane[t] >= 0)
        homeIds[t] = this.lanes[this.homeLane[t]].channel.id;
    }
    const stats = new Map<string, ChannelStats>();
    const candidates = new Map<string, number>();
    for (let l = 0; l < this.lanes.length; l++) {
      const id = this.lanes[l].channel.id.value;
      stats.set(id, this.statsOf(l));
      candidates.set(id, this.lanes[l].cand.length);
    }
    return new Homes(this.built.titleIndex, homeIds, stats, candidates);
  }

  // members = the whole candidate list on a kid or guest-only channel (what it can air), the homes on any other.
  private statsOf(l: number): ChannelStats {
    const lane = this.lanes[l];
    const all = lane.kid || lane.guestOnly;
    let count = 0;
    let total = 0n;
    let anchors = 0;
    for (let p = 0; p < lane.cand.length; p++) {
      if (!all && !this.home[l][p]) continue;
      count++;
      total = wrapLong(total + lane.ms[p]);
      if (lane.anchor[p]) anchors++;
    }
    const cap = CurationDefaults.shareCapMs(total);
    let capped = 0n;
    for (let p = 0; p < lane.cand.length; p++) {
      if (all || this.home[l][p])
        capped = wrapLong(capped + minLong(lane.ms[p], cap));
    }
    const minTitles = lane.kid
      ? CurationDefaults.MIN_TITLES_KIDS
      : QUALIFYING_BAR[lane.bar].titles;
    const qualifies =
      capped >= QUALIFYING_BAR[lane.bar].usableMs && count >= minTitles;
    return {
      titles: count,
      totalMs: total,
      cappedMs: capped,
      anchors,
      qualifies,
    };
  }

  pools(): Map<ChannelId, CuratedPool> {
    this.placeGuests();
    for (let l = 0; l < this.lanes.length; l++) {
      if (!this.lanes[l].kid && !this.lanes[l].guestOnly) this.capGuests(l);
    }
    const out = new Map<ChannelId, CuratedPool>();
    for (let l = 0; l < this.lanes.length; l++) {
      out.set(this.lanes[l].channel.id, this.poolOf(l));
    }
    return out;
  }

  // Any title that is not made for kids (design §5) guests on at most MAX_GUESTS other grown-up channels where its
  // tone fits, best fit first, ties to the lower number; its home may be a kid channel. See `fitsTone`.
  private placeGuests(): void {
    const homeTone: bigint[][] = this.lanes.map(() =>
      new Array<bigint>(TONES).fill(0n),
    );
    const homeSum: bigint[] = this.lanes.map(() => 0n);
    for (let l = 0; l < this.lanes.length; l++) {
      const lane = this.lanes[l];
      for (let p = 0; p < lane.cand.length; p++) {
        if (!this.home[l][p]) continue;
        const tone = this.titles[lane.cand[p]].tone;
        homeTone[l][tone] = wrapLong(homeTone[l][tone] + lane.ms[p]);
        homeSum[l] = wrapLong(homeSum[l] + lane.ms[p]);
      }
    }
    const slots = new Int32Array(CurationDefaults.MAX_GUESTS);
    for (let t = 0; t < this.titles.length; t++) {
      if (this.homeLane[t] >= 0 && !this.titles[t].title.madeForKids) {
        this.placeGuestsOf(t, slots, homeTone, homeSum);
      }
    }
  }

  private placeGuestsOf(
    t: number,
    slots: Int32Array,
    homeTone: readonly (readonly bigint[])[],
    homeSum: readonly bigint[],
  ): void {
    const h = this.homeLane[t];
    const tone = this.titles[t].tone;
    slots.fill(-1);
    for (let e = this.titleStart[t]; e < this.titleStart[t + 1]; e++) {
      const l = this.entryLane[e];
      if (
        l !== h &&
        !this.lanes[l].kid &&
        this.fitsTone(l, tone, homeTone[l], homeSum[l])
      ) {
        offer(slots, e, this.entryScore);
      }
    }
    for (const e of slots) {
      if (e >= 0) this.guest[this.entryLane[e]][this.entryPos[e]] = true;
    }
  }

  // A guest-only channel is built from guests: the tone is a quarter or more of its candidate hours. Any other
  // grown-up channel needs homes, and the tone a quarter or more of its home hours; with no homes it takes no guest,
  // so it does not use up a title's guest spot.
  private fitsTone(
    l: number,
    tone: number,
    homeTone: readonly bigint[],
    homeSum: bigint,
  ): boolean {
    const lane = this.lanes[l];
    const divisor = BigInt(CurationDefaults.GUEST_TONE_DIVISOR);
    return lane.guestOnly
      ? wrapLong(divisor * lane.candTone[tone]) >= lane.candMs
      : homeSum > 0n && wrapLong(divisor * homeTone[tone]) >= homeSum;
  }

  // While guests take more than 3/7 of the home hours (over 30 % of the airtime), drop the weakest guest: the lowest
  // score, and among equal scores the later title ID. Guest-only channels are exempt.
  private capGuests(l: number): void {
    const lane = this.lanes[l];
    const den = BigInt(CurationDefaults.GUEST_DEN);
    const num = BigInt(CurationDefaults.GUEST_NUM);
    let homeMs = 0n;
    let guestMs = 0n;
    let guests = 0;
    for (let p = 0; p < lane.cand.length; p++) {
      if (this.home[l][p]) homeMs = wrapLong(homeMs + lane.ms[p]);
      if (this.guest[l][p]) {
        guestMs = wrapLong(guestMs + lane.ms[p]);
        guests++;
      }
    }
    if (wrapLong(guestMs * den) <= wrapLong(homeMs * num)) return;
    if (BigInt(guests) > GUEST_MASK)
      throw new Error("Too many guests to order");
    const positions = new Int32Array(guests);
    const keys: bigint[] = new Array<bigint>(guests).fill(0n);
    let g = 0;
    for (let p = 0; p < lane.cand.length; p++) {
      if (!this.guest[l][p]) continue;
      positions[g] = p;
      // Ascending keys: the lower score first; among equal scores a later position (a later title ID) first.
      keys[g] = wrapLong(
        wrapLong(lane.score[p] << GUEST_BITS) + (GUEST_MASK - BigInt(g)),
      );
      g++;
    }
    keys.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    let k = 0;
    while (wrapLong(guestMs * den) > wrapLong(homeMs * num)) {
      const p = positions[Number(GUEST_MASK - (keys[k++] & GUEST_MASK))];
      this.guest[l][p] = false;
      guestMs = wrapLong(guestMs - lane.ms[p]);
    }
  }

  // items = claimed = the members' airable items in canonical-ID order. keeps: every member series over the share
  // cap of the members' hours keeps the cap (films never). weights: anchor 3, home 2, otherwise 1 (left out).
  private poolOf(l: number): CuratedPool {
    const lane = this.lanes[l];
    const items: ScheduleItem[] = [];
    for (let i = 0; i < lane.pool.length; i++) {
      const pos = lane.itemPos[i];
      if (pos >= 0 && this.isMember(l, pos)) items.push(lane.pool[i]);
    }
    let total = 0n;
    for (let p = 0; p < lane.cand.length; p++) {
      if (this.isMember(l, p)) total = wrapLong(total + lane.ms[p]);
    }
    const cap = CurationDefaults.shareCapMs(total);
    const keeps = new Map<CanonicalId, bigint>();
    const weights = new Map<CanonicalId, number>();
    for (let p = 0; p < lane.cand.length; p++) {
      if (!this.isMember(l, p)) continue;
      const title = this.titles[lane.cand[p]].title;
      if (title.isSeries && lane.ms[p] > cap) keeps.set(title.id, cap);
      const weight = weightOf(lane.anchor[p], this.home[l][p]);
      if (weight !== CurationDefaults.WEIGHT_GUEST)
        weights.set(title.id, weight);
    }
    return {
      items,
      claimed: items,
      weights: titleWeightsOf(weights),
      keeps: titleKeepsOf(keeps),
    };
  }
}

// Puts entry `e` into the best-first `slots` when it beats one: strictly, so the earlier (lower number) keeps a tie.
function offer(
  slots: Int32Array,
  e: number,
  entryScore: readonly bigint[],
): void {
  let i = 0;
  while (
    i < slots.length &&
    slots[i] >= 0 &&
    entryScore[e] <= entryScore[slots[i]]
  ) {
    i++;
  }
  if (i === slots.length) return;
  for (let j = slots.length - 1; j >= i + 1; j--) slots[j] = slots[j - 1];
  slots[i] = e;
}

function weightOf(anchor: boolean, home: boolean): number {
  if (anchor) return CurationDefaults.WEIGHT_ANCHOR;
  if (home) return CurationDefaults.WEIGHT_HOME;
  return CurationDefaults.WEIGHT_GUEST;
}
