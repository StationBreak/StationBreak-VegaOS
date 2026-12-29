// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { ChannelId } from "@stationbreak/core";
import {
  itemId as toItemId,
  type ItemId,
  type MediaSourceId,
  type PlaySessionId,
} from "@stationbreak/core";
import type { PlayMethod } from "@stationbreak/core";
import type { PlaybackReporter } from "./playbackReporter";
import { Visiting } from "./visiting";
import type { AiringKey, WatchSnapshot } from "./watchLedger";

/** What a server stream tells the reporter about itself (the reference's ReportFacts): its source, play session and method. */
export interface ReportFacts {
  readonly sourceId: MediaSourceId;
  readonly playSessionId: PlaySessionId | null;
  readonly playMethod: PlayMethod;
  /** The item's runtime in ms, for mark-played; null when unknown. */
  readonly runtime: number | null;
}

interface Block {
  readonly key: AiringKey;
  readonly item: ItemId;
  offsetMs: number;
  tunedAt: number;
  facts: ReportFacts | null;
}

/**
 * The live screen's side of playback reporting (the reference's Sitting.holdReporting, simplified to this port's live
 * screen): a new sitting per viewer's tune, one visit per block played from the server. A block's visit opens when its
 * picture first plays, goes on across a failed play and its retry (Visiting), and is left when the screen moves to
 * another block, a slate or off air, or goes. Slates, off-air and the synthetic stream report nothing: they never call
 * `described` with facts. Every method only queues work on the reporter; none waits on the network.
 */
export class LiveReporting {
  private visiting: Visiting;

  private block: Block | null = null;

  constructor(
    private readonly reporter: PlaybackReporter | null,
    private readonly now: () => number = () => Date.now(),
    private sittingId = 0,
  ) {
    this.visiting = new Visiting(reporter);
  }

  /**
   * A viewer's tune (the opening one, a flip, a guide pick, a number, a return): the block before it is left and a new
   * sitting starts, so the channel landed on waits its own 30 s before the server hears of it (Fire `newSitting`). A
   * block following on, a retry or a seek stays in its sitting.
   */
  newSitting(): void {
    this.leave();
    this.sittingId += 1;
    this.reporter?.sittingStarted(this.sittingId);
  }

  /** A block of `channel` is being tuned, `offsetMs` into item `id`: the block before it is left. */
  tuned(
    channel: number,
    blockStartMs: number,
    id: string,
    offsetMs: number,
  ): void {
    this.leave();
    let item: ItemId;
    try {
      item = toItemId(id);
    } catch {
      return;
    }
    const channelId: ChannelId = {
      idKind: "ChannelId",
      value: String(channel),
    };
    this.block = {
      key: { channelId, blockStartMs, itemId: item },
      item,
      offsetMs: Math.max(0, offsetMs),
      tunedAt: this.now(),
      facts: null,
    };
  }

  /** The stream for the block being tuned was described; `facts` is absent for a stream that is not reported. */
  described(facts: ReportFacts | undefined): void {
    if (this.block !== null) this.block.facts = facts ?? null;
  }

  /**
   * The picture plays (first play, or a retry after a failure): the visit opens or goes on. `positionMs` is where the player
   * really is at that picture (#208): the watched-time ledger counts from it, so a pause or a seek before the first picture
   * no longer shifts the counted span ahead of the player. It goes to the ledger only, never to a server call (ADR-0018:
   * the server is told the safe position). When the player cannot say, or says something that is not a usable position,
   * the schedule's estimate is used, as before.
   */
  playing(positionMs: number | null = null): void {
    const block = this.block;
    if (block === null || block.facts === null) return;
    const facts = block.facts;
    const estimate = block.offsetMs + Math.max(0, this.now() - block.tunedAt);
    const fromMs =
      positionMs !== null && Number.isFinite(positionMs) && positionMs >= 0
        ? positionMs
        : estimate;
    this.visiting.playing(fromMs, (r) =>
      r.visit(
        this.sittingId,
        block.key,
        {
          itemId: block.item,
          sourceId: facts.sourceId,
          playSessionId: facts.playSessionId,
          playMethod: facts.playMethod,
          runtime: facts.runtime,
        },
        fromMs,
      ),
    );
  }

  /**
   * The viewer paused (#87, ADR-0021). Check-ins say so for `pauseReportMax`, then go silent; the time is not watched
   * time. `positionMs` is the player's position, for the watched-time ledger only: the server is only ever told the safe
   * position (ADR-0018).
   */
  paused(positionMs: number | null): void {
    this.visiting.paused(positionMs);
  }

  /** The viewer played on after a pause: after the silence a fresh Playing goes out. */
  unpaused(): void {
    this.visiting.unpaused();
  }

  /**
   * A seek aimed at `toMs` began from `positionMs` (the player's, when known): the time until `seeked` is not watched
   * time. Before the first picture has played there is no visit to act on, so the seek moves where the block counts from
   * instead: the picture then plays from `toMs`, not from the schedule's position.
   */
  seeking(positionMs: number | null, toMs: number): void {
    if (!this.visiting.isOpen) {
      if (this.block !== null) {
        this.block.offsetMs = Math.max(0, toMs);
        this.block.tunedAt = this.now();
      }
      return;
    }
    this.visiting.seeking(positionMs);
  }

  /** The seek landed at media position `toMs`: watched time runs on from there. */
  seeked(toMs: number): void {
    this.visiting.seeked(toMs);
  }

  /** The open block's watched time, to keep with a paused place; null when no visit is open on it. */
  kept(atMostMs: number): WatchSnapshot | null {
    const snapshot = this.reporter?.snapshot(atMostMs) ?? null;
    return snapshot?.key.blockStartMs === this.block?.key.blockStartMs &&
      snapshot?.key.itemId.value === this.block?.item.value
      ? snapshot
      : null;
  }

  /** Watched time kept with a paused place; before the block is tuned again. */
  seed(snapshot: WatchSnapshot): void {
    this.reporter?.seed(snapshot);
  }

  /** The play failed: the time until it plays again is not watched time. */
  failed(): void {
    this.visiting.failedPlay();
  }

  /** The block is left (a slate, off air, or before the next block). */
  leave(): void {
    this.visiting.leave();
    this.visiting = new Visiting(this.reporter);
    this.block = null;
  }

  /**
   * A sign-out from the live screen: the visit is left and the final Stopped sent while the session is still the
   * signed-in one, waiting at most `limitMs`. Then the reporter is cut off: what has not gone by then is dropped and no
   * further call starts, so nothing new goes out with the token once it has been signed out.
   */
  async closeAndJoin(limitMs: number): Promise<void> {
    this.leave();
    try {
      await this.reporter?.closeAndJoin(limitMs);
    } finally {
      this.reporter?.abort();
    }
  }

  /** The live screen goes: the visit is left and the reporter drains its last calls on its own. */
  close(): void {
    this.leave();
    this.reporter?.close();
  }
}
