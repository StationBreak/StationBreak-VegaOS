// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { KotlinRandom, shuffled } from "./kotlinRandom";

// A port of SyntheticLibrary.kt (core:testing in the reference): a generated library of video items, the same every
// time for the same size and seed. Only what the engine's tests read is here: `items`, `item` and `page`. The
// reference's `savedAt` (the time a fake server last saved an item) is not, since nothing in the engine reads it.
// The item is a plain record of the fields the engine reads; the reference's `MediaItem` model is not ported.

const HEX = 16;
const ID_LENGTH = 32;
const ITEM_PREFIX = "0";
const SERIES_PREFIX = "5";
const SEED_MIX = 1_000_003;
const PERCENT = 100;
const MOVIES = 45;
const EPISODES = 85;
const VIDEOS = 95;
const NO_RUNTIME = 2;
const ZERO_RUNTIME = 4;
const MAX_RUNTIME_MINUTES = 180;
const SECONDS_PER_MINUTE = 60;
const CREATED_SPREAD_SECONDS = 6n * 365n * 24n * 3600n;
const YEAR_FIRST = 1950;
const YEAR_COUNT = 76;
const MAX_GENRES = 2;
const MAX_TAGS = 1;
const EPISODES_PER_SERIES = 20;
const EPISODES_PER_SEASON = 10;
const SEASONS = 2;
// 2020-01-01T00:00:00Z.
const BASE_DATE_MS = 1_577_836_800_000n;
const MS_PER_SECOND = 1_000n;
const MS_PER_MINUTE = 60_000n;
const RATINGS = ["G", "PG", "PG-13", "R", "TV-G", "TV-14", "TV-MA"] as const;
const GENRES = [
  "Action",
  "Comedy",
  "Drama",
  "Documentary",
  "Horror",
  "Music",
  "Sci-Fi",
] as const;
const TAGS = ["weekend", "late-night", "classic"] as const;

export const SYNTHETIC_LIBRARY_ID = "11111111111111111111111111111111";

export type SyntheticKind = "Movie" | "Episode" | "Video" | "MusicVideo";

/** One generated item: the fields of the reference's `MediaItem` that the engine reads. */
export interface SyntheticItem {
  readonly id: string;
  readonly name: string;
  readonly kind: SyntheticKind;
  /** Null for about one item in fifty, zero for another. */
  readonly runtimeMs: bigint | null;
  readonly parentId: string;
  readonly createdAtMs: bigint;
  readonly productionYear: number;
  readonly officialRating: string;
  readonly genres: readonly string[];
  readonly tags: readonly string[];
  readonly seriesId: string | null;
  readonly seasonNumber: number | null;
  readonly episodeNumber: number | null;
}

// Kotlin's `Random.nextLong()`: two 32-bit draws, the first the high word.
function nextLong(random: KotlinRandom): bigint {
  const high = BigInt(random.nextInt());
  const low = BigInt(random.nextInt());
  return BigInt.asIntN(64, (high << 32n) + low);
}

// Kotlin's `Random.nextLong(until)` for a bound that is not a power of two (the only case the library draws).
function nextLongBelow(random: KotlinRandom, until: bigint): bigint {
  if ((until & -until) === until) {
    throw new RangeError("a power-of-two bound is not needed here");
  }
  let bits: bigint;
  let v: bigint;
  do {
    bits = BigInt.asUintN(64, nextLong(random)) >> 1n;
    v = bits % until;
  } while (BigInt.asIntN(64, bits - v + (until - 1n)) < 0n);
  return v;
}

function hexId(n: number, prefix: string): string {
  return prefix + n.toString(HEX).padStart(ID_LENGTH - 1, "0");
}

function runtimeOf(random: KotlinRandom): bigint | null {
  const roll = random.nextInt(PERCENT);
  if (roll < NO_RUNTIME) return null;
  if (roll < ZERO_RUNTIME) return 0n;
  const minutes = BigInt(random.nextInt(MAX_RUNTIME_MINUTES));
  const seconds = BigInt(random.nextInt(SECONDS_PER_MINUTE));
  return minutes * MS_PER_MINUTE + seconds * MS_PER_SECOND + MS_PER_MINUTE;
}

function pick(
  random: KotlinRandom,
  from: readonly string[],
  count: number,
): string[] {
  return shuffled(from, random)
    .slice(0, count)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/**
 * A generated library of `size` video items, the same every time for the same `size` and `seed` (F0.6). Items are made
 * on demand. Names are placeholders ("Item 17"), never real titles. Items come in ascending ID order. About one in fifty
 * has no running time and one in fifty a zero one.
 */
export class SyntheticLibrary {
  readonly size: number;

  readonly seed: number;

  readonly libraryId: string;

  /** Throws `RangeError` where the Kotlin `init` fails its `require`. */
  constructor(size: number, seed = 0, libraryId = SYNTHETIC_LIBRARY_ID) {
    if (size < 0) throw new RangeError("size can't be negative");
    this.size = size;
    this.seed = seed;
    this.libraryId = libraryId;
  }

  /** Every item, in ascending ID order. */
  *items(): Generator<SyntheticItem> {
    for (let index = 0; index < this.size; index++) yield this.item(index);
  }

  /** The item at `index` (0 until `size`), the same whether read alone or as part of `items`. */
  item(index: number): SyntheticItem {
    if (!(index >= 0 && index < this.size)) {
      throw new RangeError(`index ${index} is outside 0 until ${this.size}`);
    }
    const random = new KotlinRandom(this.seed * SEED_MIX + index);
    const roll = random.nextInt(PERCENT);
    let kind: SyntheticKind;
    if (roll < MOVIES) kind = "Movie";
    else if (roll < EPISODES) kind = "Episode";
    else if (roll < VIDEOS) kind = "Video";
    else kind = "MusicVideo";
    const created =
      BASE_DATE_MS +
      nextLongBelow(random, CREATED_SPREAD_SECONDS) * MS_PER_SECOND;
    const episode = kind === "Episode";
    // The reference's constructor arguments are drawn in this order.
    const runtimeMs = runtimeOf(random);
    const productionYear = YEAR_FIRST + random.nextInt(YEAR_COUNT);
    const officialRating = RATINGS[random.nextInt(RATINGS.length)] as string;
    const genres = pick(random, GENRES, random.nextInt(MAX_GENRES + 1));
    const tags = pick(random, TAGS, random.nextInt(MAX_TAGS + 1));
    return {
      id: hexId(index, ITEM_PREFIX),
      name: `Item ${index}`,
      kind,
      runtimeMs,
      parentId: this.libraryId,
      createdAtMs: created,
      productionYear,
      officialRating,
      genres,
      tags,
      seriesId: episode
        ? hexId(Math.floor(index / EPISODES_PER_SERIES), SERIES_PREFIX)
        : null,
      seasonNumber: episode
        ? 1 + (Math.floor(index / EPISODES_PER_SEASON) % SEASONS)
        : null,
      episodeNumber: episode ? 1 + (index % EPISODES_PER_SEASON) : null,
    };
  }

  /** Up to `limit` items from `startIndex` on, as a server page would give them. Empty past the end. */
  page(startIndex: number, limit: number): SyntheticItem[] {
    if (startIndex < 0 || limit < 0) {
      throw new RangeError("startIndex and limit can't be negative");
    }
    const end = Math.min(this.size, startIndex + limit);
    const out: SyntheticItem[] = [];
    for (let i = startIndex; i < end; i++) out.push(this.item(i));
    return out;
  }
}
