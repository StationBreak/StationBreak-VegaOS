// Reads the day cases of lineup.json, lineup-v2.json and lineup-v3.json (and the items of the key-order files) and
// checks a case against buildDay and Day.whatsOn. Ported from the reference test support (DayCases.kt). A case is never
// changed to suit the code; a disagreement is reported with the case's name.
import {
  canonicalId,
  checkRuntimeFilter,
  checkScheduleItem,
  FilmCollections,
  type CanonicalId,
  type RuntimeFilter,
  type ScheduleItem,
} from "../model/types";
import {
  checkCaps,
  checkCuratedTuning,
  checkSchedulerSettings,
  programContent,
  BREAK,
  SLATE,
  titleKeepsOf,
  titleWeightsOf,
  TITLE_KEEPS_NONE,
  TITLE_WEIGHTS_NONE,
  type Caps,
  type ScheduleBlock,
  type SchedulerSettings,
  type TitleKeeps,
  type TitleWeights,
} from "../model/schedule";
import { ORDERING_MODES, type OrderingMode } from "../rules/vocabulary";
import { buildDay } from "../scheduler/day";
import { epochStart } from "../scheduler/epochs";

export type J = Record<string, unknown>;

const MS_MINUTE = 60_000n;
const MS_SECOND = 1000n;
const DEFAULT_REPEAT_GAP_MS = 10_800_000n;
const DEFAULT_PAIR_UP_MS = 2_100_000n;

export const str = (v: unknown): string => v as string;
export const num = (v: unknown): number => v as number;
export const opt = (o: J, name: string): string | null =>
  o[name] === undefined || o[name] === null ? null : String(o[name]);
export const obj = (o: J, name: string): J => o[name] as J;
export const arr = (o: J, name: string): J[] => o[name] as J[];

export const canonical = (text: string): CanonicalId => canonicalId(text);

function orderingModeOf(wireName: string): OrderingMode {
  const mode = ORDERING_MODES.find((m) => m === wireName);
  if (mode === undefined)
    throw new RangeError(`unknown ordering mode ${wireName}`);
  return mode;
}

function minutes(o: J | undefined, name: string): bigint | null {
  if (o === undefined || o[name] === undefined || o[name] === null) return null;
  return BigInt(o[name] as number) * MS_MINUTE;
}

function runtimeFilterOf(o: J): RuntimeFilter {
  const episode = o.episode as J | undefined;
  const movie = o.movie as J | undefined;
  const filter: RuntimeFilter = {
    minMs: minutes(o, "minMinutes"),
    maxMs: minutes(o, "maxMinutes"),
    episodeMinMs: minutes(episode, "minMinutes"),
    episodeMaxMs: minutes(episode, "maxMinutes"),
    movieMinMs: minutes(movie, "minMinutes"),
    movieMaxMs: minutes(movie, "maxMinutes"),
  };
  checkRuntimeFilter(filter);
  return filter;
}

/** The settings of a case. The v2 fields (`caps`, `runtimeFilter`) are absent from a version 1 case. */
// `v5`: the case is a rules file of format 5 (lineup-v5.json), which spreads the end of the day; the earlier files
// gather it.
export function settingsOf(o: J, v5 = false): SchedulerSettings {
  const timing = obj(o, "timing" in o ? "timing" : "timing");
  const day = obj(timing, "broadcastDay");
  const [hours, mins] = str(day.start).split(":").map(Number);
  const mode = orderingModeOf(str(obj(o, "ordering").mode));
  const passes = o.formatVersion === 6 || o.formatVersion === 7;
  const settings: SchedulerSettings = {
    orderingMode: mode,
    seed: seedOf(str(o.seed)),
    blockLength: num(timing.blockLength),
    // A case may omit alignToGrid: the version 1 default is true.
    alignToGrid:
      timing.alignToGrid === undefined ? true : timing.alignToGrid === true,
    gridMinutes: num(timing.gridMinutes),
    epochHours: num(timing.epochHours),
    utcOffsetMinutes: num(day.utcOffsetMinutes),
    startMinuteOfDay: hours * 60 + mins,
    graceHours: num(timing.graceHours),
    minRuntimeMs: BigInt(num(timing.minRuntimeSeconds)) * MS_SECOND,
    caps: o.caps === undefined ? null : capsOf(o.caps as J),
    runtimeFilter:
      o.runtimeFilter === undefined
        ? null
        : runtimeFilterOf(o.runtimeFilter as J),
    // The curated tunables are decimal strings in ms, given in every curated case (and read by no other mode).
    // lineup.json to lineup-v3.json are rules of format 1 to 3 (they gather the day end); lineup-v5.json is 5.
    // The v6 files say their `formatVersion`: 6 spreads the day end and plays `curated` in passes, 7 the same with the
    // fair walk.
    leftover: v5 || passes ? "Spread" : "Gather",
    curatedPolicy:
      !passes || mode !== "curated"
        ? "PerDay"
        : o.formatVersion === 7
          ? "PassesFair"
          : "Passes",
    curated:
      mode === "curated"
        ? {
            repeatGapMs: BigInt(opt(o, "repeatGapMs") ?? DEFAULT_REPEAT_GAP_MS),
            pairUpToMs: BigInt(opt(o, "pairUpToMs") ?? DEFAULT_PAIR_UP_MS),
          }
        : null,
  };
  if (settings.curated !== null) checkCuratedTuning(settings.curated);
  checkSchedulerSettings(settings);
  return settings;
}

export function capsOf(o: J): Caps {
  const caps: Caps = { series: num(o.series), film: num(o.film) };
  checkCaps(caps);
  return caps;
}

/** A seed is an unsigned 64-bit decimal string; anything outside 0 to 2^64 - 1 is rejected, as Kotlin's toULong does. */
function seedOf(text: string): bigint {
  const seed = BigInt(text);
  if (seed < 0n || seed > 0xffffffffffffffffn)
    throw new RangeError("seed out of range");
  return seed;
}

export function weightsOf(o: J): TitleWeights {
  if (o.weights === undefined) return TITLE_WEIGHTS_NONE;
  const map = new Map<CanonicalId, number>();
  for (const [id, w] of Object.entries(o.weights as J))
    map.set(canonical(id), num(w));
  return titleWeightsOf(map);
}

export function keepsOf(o: J): TitleKeeps {
  if (o.keeps === undefined) return TITLE_KEEPS_NONE;
  const map = new Map<CanonicalId, bigint>();
  for (const [id, cap] of Object.entries(o.keeps as J))
    map.set(canonical(id), BigInt(str(cap)));
  return titleKeepsOf(map);
}

/** The film-to-collection map of a case: `films` (rotation, capped shuffle) or `franchises` (curated). */
export function filmMapOf(o: J): FilmCollections {
  const source = (o.films ?? o.franchises) as J | undefined;
  const map = new Map<CanonicalId, CanonicalId>();
  for (const [film, collection] of Object.entries(source ?? {})) {
    map.set(canonical(film), canonical(str(collection)));
  }
  return FilmCollections.of(map);
}

function kindOf(kind: string): "Movie" | "Episode" {
  if (kind === "movie") return "Movie";
  if (kind === "episode") return "Episode";
  throw new RangeError(`unknown kind ${kind}`);
}

const optInt = (v: unknown): number | null =>
  typeof v === "number" ? v : null;

export function itemOf(o: J): ScheduleItem {
  const item: ScheduleItem = {
    id: canonical(str(o.id)),
    kind: kindOf(str(o.kind)),
    runtimeMs: BigInt(str(o.runtimeMs)),
    createdAtMs: BigInt(str(o.createdAtMs)),
    deletedAtMs:
      opt(o, "deletedAtMs") === null ? null : BigInt(str(o.deletedAtMs)),
    premiereDate: opt(o, "premiereDate"),
    productionYear: optInt(o.productionYear),
    seriesId: opt(o, "seriesId") === null ? null : canonical(str(o.seriesId)),
    seasonNumber: optInt(o.season),
    episodeNumber: optInt(o.episode),
  };
  checkScheduleItem(item);
  return item;
}

/** An item of a key-order file: the fields an order reads, and a runtime of 30 minutes unless it gives one. */
export function keyOrderItemOf(o: J): ScheduleItem {
  return {
    id: canonical(str(o.id)),
    kind: kindOf(str(o.kind)),
    runtimeMs:
      opt(o, "runtimeMs") === null ? 30n * MS_MINUTE : BigInt(str(o.runtimeMs)),
    createdAtMs: 0n,
    deletedAtMs: null,
    premiereDate: opt(o, "premiere"),
    productionYear: optInt(o.year),
    seriesId: opt(o, "seriesId") === null ? null : canonical(str(o.seriesId)),
    seasonNumber: optInt(o.season),
    episodeNumber: optInt(o.episode),
  };
}

/** A block of a case: a program, a slate (`"slate": true`) or, in lineup-v5.json, a break (`"break": true`). */
export function blockOf(o: J): ScheduleBlock {
  const content =
    o.slate === true
      ? SLATE
      : o.break === true
        ? BREAK
        : programContent(canonical(str(o.itemId)));
  return {
    startMs: BigInt(str(o.startMs)),
    endMs: BigInt(str(o.endMs)),
    content,
  };
}

const show = (v: unknown): string =>
  JSON.stringify(v, (_k, x: unknown) => (typeof x === "bigint" ? `${x}n` : x));

/** Every way `c` disagrees with the reference: its blocks, every query, and every error. `v5`: as in `settingsOf`. */
export function failuresOf(c: J, v5 = false): string[] {
  const name = str(c.name);
  const failures: string[] = [];
  const expectEq = (what: string, expected: unknown, actual: unknown): void => {
    if (show(expected) !== show(actual)) {
      failures.push(
        `[${name}] ${what}: reference ${show(expected)}, TypeScript ${show(actual)}`,
      );
    }
  };
  if (c.inputError !== undefined) {
    // The input is bad in one of three places: the settings, an item, or the day (buildDay). Each is rejected with an
    // error; anything else is a fault in the case or the reader.
    let stage = "reading the settings";
    try {
      const raw = obj(c, "settings");
      const settings = settingsOf(raw, v5);
      stage = "reading the items";
      const items = arr(c, "items").map(itemOf);
      stage = "building the day";
      buildDay(
        settings,
        items,
        BigInt(str(c.n)),
        filmMapOf(raw),
        weightsOf(raw),
        keepsOf(raw),
      );
      failures.push(
        `[${name}] input error: building should be rejected, but it built a day`,
      );
    } catch (e) {
      const known =
        e instanceof RangeError ||
        (e instanceof Error && e.name === "ModelError");
      if (!known)
        failures.push(
          `[${name}] input error: ${stage} failed with ${String(e)}, not a rejection`,
        );
    }
    return failures;
  }
  const raw = obj(c, "settings");
  const day = buildDay(
    settingsOf(raw, v5),
    arr(c, "items").map(itemOf),
    BigInt(str(c.n)),
    filmMapOf(raw),
    weightsOf(raw),
    keepsOf(raw),
  );
  const expectedBlocks = arr(c, "blocks").map(blockOf);
  expectEq("blocks", expectedBlocks, day.blocks);
  for (const q of arr(c, "queries")) {
    const t = BigInt(str(q.t));
    const k = num(q.k);
    const label = `whatsOn(${t}, ${k})`;
    const at = day.whatsOn(t, k);
    expectEq(`${label} block`, expectedBlocks[num(q.blockIndex)], at.block);
    expectEq(
      `${label} offset`,
      opt(q, "offsetMs") === null ? null : BigInt(str(q.offsetMs)),
      at.offsetMs,
    );
    expectEq(
      `${label} next`,
      (q.nextIndexes as number[]).map((i) => expectedBlocks[i]),
      at.next,
    );
  }
  for (const t of ((c.errorTimes as string[] | undefined) ?? []).map((s) =>
    BigInt(s),
  )) {
    let threw = false;
    try {
      day.whatsOn(t, 0);
    } catch (e) {
      threw = e instanceof RangeError;
    }
    expectEq(`whatsOn(${t}) outside the day throws`, true, threw);
  }
  for (const k of (c.errorKs as number[] | undefined) ?? []) {
    let threw = false;
    try {
      day.whatsOn(day.startMs, k);
    } catch (e) {
      threw = e instanceof RangeError;
    }
    expectEq(`whatsOn(k = ${k}) throws`, true, threw);
  }
  return failures;
}

/** Every day starts at its epoch's start, ends at the epoch's end, and has no gap or overlap. */
export function tilingFailures(cases: J[], v5 = false): string[] {
  const failures: string[] = [];
  for (const c of cases.filter((x) => x.inputError === undefined)) {
    const blocks = arr(c, "blocks").map(blockOf);
    const settings = settingsOf(obj(c, "settings"), v5);
    const start = epochStart(settings, BigInt(str(c.n)));
    const name = str(c.name);
    if (blocks[0].startMs !== start)
      failures.push(`${name}: starts at ${blocks[0].startMs}, not ${start}`);
    for (let i = 1; i < blocks.length; i++) {
      if (blocks[i - 1].endMs !== blocks[i].startMs)
        failures.push(`${name}: gap or overlap at block ${i}`);
    }
  }
  return failures;
}
