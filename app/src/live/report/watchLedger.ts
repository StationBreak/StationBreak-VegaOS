// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { ChannelId } from "@stationbreak/core/src/model/channelId";
import type { ItemId } from "@stationbreak/core/src/model/ids";
import type { ReportingConfig } from "./reportingConfig";

/**
 * One airing of one item: the block of [channelId] that started at [blockStartMs]. A retry of the same block is the
 * same airing; a back-to-back repeat of the item is a new block, so a new airing.
 */
export interface AiringKey {
  readonly channelId: ChannelId;
  readonly blockStartMs: number;
  readonly itemId: ItemId;
}

/** A stretch of media that was played: [startMs] up to, not including, [endMs]. */
export interface MediaSpan {
  readonly startMs: number;
  readonly endMs: number;
}

/**
 * One airing's played media spans ([MediaSpan], half-open, sorted and disjoint) and whether the app marked it played,
 * carried across a screen stop with a kept place (spec 20). Public plain data; held in memory only.
 */
export interface WatchSnapshot {
  readonly key: AiringKey;
  readonly spans: readonly MediaSpan[];
  readonly marked: boolean;
}

/**
 * The open airing as the ledger last had it: its closed [spans] and mark, and the interval running from [fromMs] since
 * [since] (null while stopped). [at] closes that interval at a later time without the ledger.
 */
export class OpenAiring {
  readonly key: AiringKey;
  readonly spans: readonly MediaSpan[];
  readonly marked: boolean;
  readonly fromMs: number;
  readonly since: number | null;

  constructor(
    key: AiringKey,
    spans: readonly MediaSpan[],
    marked: boolean,
    fromMs: number,
    since: number | null,
  ) {
    this.key = key;
    this.spans = spans;
    this.marked = marked;
    this.fromMs = fromMs;
    this.since = since;
  }

  /**
   * The spans with the running interval closed at [now], and never past [atMostMs] when given (never over-count). By
   * design this may under-count: a seek back and a pause still queued for the worker end the interval at the cap,
   * though some of what played after the seek's landing was watched.
   */
  at(now: number, atMostMs: number | null = null): WatchSnapshot {
    const from = this.since;
    if (from === null) {
      return { key: this.key, spans: this.spans, marked: this.marked };
    }
    const derived = this.fromMs + Math.max(0, now - from);
    const end = atMostMs === null ? derived : Math.min(atMostMs, derived);
    return {
      key: this.key,
      spans: WatchLedger.merge(this.spans, {
        startMs: this.fromMs,
        endMs: end,
      }),
      marked: this.marked,
    };
  }
}

/**
 * One airing's remembered state: its spans, its mark, and how many mark attempts failed. The key is kept as well, so
 * the string-keyed map can still tell one airing from another.
 */
class Entry {
  readonly key: AiringKey;
  spans: readonly MediaSpan[] = [];
  marked = false;
  markFailures = 0;

  constructor(key: AiringKey) {
    this.key = key;
  }
}

/** The string an [AiringKey] is held under: a model object is not a value key, so its three fields are joined. */
function keyId(key: AiringKey): string {
  return `${key.channelId.value}|${key.blockStartMs}|${key.itemId.value}`;
}

/**
 * What the viewer actually watched, per airing, for the life of one `LiveChannel.run` (spec 16, R3/R4/R5/R7; spec 20).
 * Pure: every method is told the time, so virtual time drives it. Not thread-safe; the reporter uses it from one
 * coroutine.
 *
 * Watched time is the length of the union of the media spans played, so a rewatch counts once and a skip counts
 * nothing; it adds up across flips away and back. The open airing runs only while it is not stalled, not paused and
 * not seeking; its media position then advances at 1x from [fromMs].
 */
export class WatchLedger {
  private readonly config: ReportingConfig;

  private readonly entries = new Map<string, Entry>();

  /** How many airings are remembered. */
  get size(): number {
    return this.entries.size;
  }

  private sittingId: number | null = null;
  private sittingStart: number | null = null;
  private open: AiringKey | null = null;

  /** The open airing's media position when it last stopped or was positioned. */
  private fromMs = 0;

  /** When the open airing began running from [fromMs]; null while it does not run or none is open. */
  private since: number | null = null;

  private stalled = false;
  private paused = false;
  private isSeeking = false;

  constructor(config: ReportingConfig) {
    this.config = config;
  }

  sittingStarted(id: number, at: number): void {
    this.sittingId = id;
    this.sittingStart = at;
  }

  /**
   * How long to wait before reporting an item that just began in sitting [id] (R4): what is left of `startAfter`
   * since the sitting began, so none once the sitting is that old; the full `startAfter` for any other sitting.
   */
  dwell(id: number, at: number): number {
    const start = this.sittingStart;
    const age =
      this.sittingId === id && start !== null ? Math.max(0, at - start) : 0;
    return Math.max(0, this.config.startAfter - age);
  }

  /**
   * Starts counting [key] from media position [fromMs]; any airing still open is closed first. Earlier blocks of
   * the same channel are over, so their entries are dropped; the map is also capped, oldest first, so a long run
   * cannot grow it without bound.
   */
  enter(key: AiringKey, at: number, fromMs: number): void {
    this.leave(at);
    for (const held of this.entries.values()) {
      if (
        held.key.channelId.value === key.channelId.value &&
        held.key.blockStartMs < key.blockStartMs
      ) {
        this.entries.delete(keyId(held.key));
      }
    }
    this.entry(key);
    const id = keyId(key);
    while (this.entries.size > WatchLedger.MAX_ENTRIES) {
      const victim = [...this.entries.keys()].find(
        (candidate) => candidate !== id,
      );
      if (victim === undefined) break;
      this.entries.delete(victim);
    }
    this.open = key;
    this.fromMs = fromMs;
    this.stalled = false;
    this.paused = false;
    this.isSeeking = false;
    this.since = at;
  }

  /** Media stops (a stall or a failed play) at [positionMs] when known, else at the derived position. */
  stall(at: number, positionMs: number | null = null): void {
    if (this.open === null) return;
    this.stop(at, positionMs);
    this.stalled = true;
  }

  /** Media runs again from where it stopped, or from [fromMs] (a retry at the place). */
  resumed(at: number, fromMs: number | null = null): void {
    if (this.open === null || !this.stalled) return;
    this.stalled = false;
    if (fromMs !== null) this.fromMs = fromMs;
    this.runIfClear(at);
  }

  pause(at: number, positionMs: number | null = null): void {
    if (this.open === null) return;
    this.stop(at, positionMs);
    this.paused = true;
  }

  unpause(at: number): void {
    if (this.open === null || !this.paused) return;
    this.paused = false;
    this.runIfClear(at);
  }

  /**
   * A seek began from [positionMs], the player's exact position just before it when known (else the derived one):
   * counting stops there until [seeked], so both ends of the seek are in the player's coordinates.
   */
  seeking(at: number, positionMs: number | null = null): void {
    if (this.open === null) return;
    this.stop(at, positionMs);
    this.isSeeking = true;
  }

  /** The seek is done at [toMs] (the player's `SeekDone.positionMs`): counting may run again from there. */
  seeked(at: number, toMs: number): void {
    if (this.open === null || !this.isSeeking) return;
    this.isSeeking = false;
    this.fromMs = toMs;
    this.runIfClear(at);
  }

  /** Closes the open airing; time while it was stopped is simply not counted. */
  leave(at: number): void {
    if (this.open === null) return;
    this.stop(at, null);
    this.open = null;
    this.since = null;
    this.stalled = false;
    this.paused = false;
    this.isSeeking = false;
  }

  /** The total length of the union of what was played, the open interval included. */
  watched(key: AiringKey, at: number): number {
    const held = this.snapshot(key, at);
    if (held === null) return 0;
    let total = 0;
    for (const span of held.spans) total += span.endMs - span.startMs;
    return total;
  }

  /** True when [key] was watched for at least the threshold of [runtime] and is not yet marked (R5, R6). */
  markDue(key: AiringKey, runtime: number | null, at: number): boolean {
    const entry = this.entries.get(keyId(key));
    const eligible =
      entry !== undefined &&
      !entry.marked &&
      entry.markFailures < this.config.markAttempts;
    return (
      eligible &&
      runtime !== null &&
      runtime > 0 &&
      this.watched(key, at) >= runtime * this.config.playedThreshold
    );
  }

  /** Records how marking [key] played went: done for good, or one more failure. */
  markResult(key: AiringKey, succeeded: boolean): void {
    const entry = this.entry(key);
    if (succeeded) entry.marked = true;
    else entry.markFailures++;
  }

  /** [key]'s played spans and mark, the open interval closed at [at]; null when [key] is not remembered. */
  snapshot(key: AiringKey, at: number): WatchSnapshot | null {
    const held = this.entries.get(keyId(key));
    if (held === undefined) return null;
    const isOpen = this.open !== null && keyId(this.open) === keyId(key);
    const since = isOpen ? this.since : null;
    const airing = new OpenAiring(
      key,
      held.spans,
      held.marked,
      this.fromMs,
      since,
    );
    return airing.at(at);
  }

  /** Unites [snapshot] (watched time from before a screen stop) into the entry for its key, and keeps its mark. */
  seed(snapshot: WatchSnapshot): void {
    const entry = this.entry(snapshot.key);
    let spans = entry.spans;
    for (const span of snapshot.spans) {
      spans = WatchLedger.merge(spans, span);
    }
    entry.spans = spans;
    if (snapshot.marked) entry.marked = true;
  }

  /** The open airing as it stands, for the reporter to publish off its worker; null when none is open. */
  openAiring(): OpenAiring | null {
    const key = this.open;
    if (key === null) return null;
    const held = this.entries.get(keyId(key));
    if (held === undefined) return null;
    const { spans, marked } = held;
    return new OpenAiring(key, spans, marked, this.fromMs, this.since);
  }

  isMarked(key: AiringKey): boolean {
    return this.entries.get(keyId(key))?.marked === true;
  }

  private entry(key: AiringKey): Entry {
    const id = keyId(key);
    const held = this.entries.get(id);
    if (held !== undefined) return held;
    const created = new Entry(key);
    this.entries.set(id, created);
    return created;
  }

  /** While the open airing runs, closes its span at [positionMs] (never past the derived position) and stops it. */
  private stop(at: number, positionMs: number | null): void {
    const key = this.open;
    if (key === null) return;
    const from = this.since;
    if (from === null) return;
    const derived = this.fromMs + Math.max(0, at - from);
    // An exact position may only shorten the span: the player can land ahead of where it was asked, and keeps
    // playing before the span's clock is stamped, so it could read ahead of the wall time. Never over-count.
    const end = positionMs === null ? derived : Math.min(positionMs, derived);
    const held = this.entry(key);
    const span: MediaSpan = { startMs: this.fromMs, endMs: end };
    held.spans = WatchLedger.merge(held.spans, span);
    this.fromMs = end;
    this.since = null;
  }

  private runIfClear(at: number): void {
    if (!this.stalled && !this.paused && !this.isSeeking) this.since = at;
  }

  /** The most airings remembered: far more than a viewer can flip through, small enough to stay tiny. */
  static readonly MAX_ENTRIES = 256;

  /** [spans] plus [add] (clipped at 0), joined where they overlap or touch. */
  static merge(
    spans: readonly MediaSpan[],
    add: MediaSpan,
  ): readonly MediaSpan[] {
    const start = Math.max(add.startMs, 0);
    if (add.endMs <= start) return spans;
    let from = start;
    let to = add.endMs;
    const result: MediaSpan[] = [];
    for (const span of spans) {
      if (span.endMs < from) {
        result.push(span);
      } else if (span.startMs > to) {
        result.push(span);
      } else {
        from = Math.min(from, span.startMs);
        to = Math.max(to, span.endMs);
      }
    }
    result.push({ startMs: from, endMs: to });
    return result.sort((left, right) => left.startMs - right.startMs);
  }
}
