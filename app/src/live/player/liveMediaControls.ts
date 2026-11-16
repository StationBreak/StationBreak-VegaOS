// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { KeplerMediaControlHandler } from "@amazon-devices/react-native-w3cmedia";
import type {
  ICommandContext,
  IMediaSessionId,
  ITimeValue,
} from "@amazon-devices/kepler-media-controls";

/** A transport action the live player understands. */
export type LiveCommand = "toggle" | "play" | "pause" | "ahead" | "back";

/**
 * How long a remote key owns its command. A media control command that arrives
 * inside this window after the app has already handled the same key is the player
 * echoing our own action back at us, so it is ignored.
 */
export const ECHO_WINDOW_MS = 1000;

/**
 * The group a command belongs to. To a viewer, play, pause and toggle are the same
 * key, so they are one kind here; skipping forward and back stay apart.
 */
type CommandKind = "playback" | "ahead" | "back";

function kindOf(command: LiveCommand): CommandKind {
  if (command === "ahead" || command === "back") return command;
  return "playback";
}

/**
 * Decides whether a media control command should reach the live transport.
 *
 * Vega's W3C player ships its own media controls, and it reports back the transport
 * commands it receives. When the app has already acted on a remote key, that report
 * is a duplicate, and acting on it would toggle the channel twice.
 */
export class CommandGate {
  /** When each command kind was last handled from a remote key. */
  private readonly handledAtMs = new Map<CommandKind, number>();

  /** Records that the app itself handled [command] from a remote key at [nowMs]. */
  keyHandled(command: LiveCommand, nowMs: number): void {
    this.handledAtMs.set(kindOf(command), nowMs);
  }

  /**
   * True when [command] from the media controls should be applied. A command that
   * echoes a key handled within the last [ECHO_WINDOW_MS] is refused, and the record
   * of that key is consumed, so a genuine second command still gets through.
   */
  accept(command: LiveCommand, nowMs: number): boolean {
    const kind = kindOf(command);
    const handledAtMs = this.handledAtMs.get(kind);
    if (handledAtMs === undefined) return true;
    const ageMs = nowMs - handledAtMs;
    if (ageMs < 0 || ageMs > ECHO_WINDOW_MS) return true;
    this.handledAtMs.delete(kind);
    return false;
  }
}

/**
 * Routes Vega's media control commands into the app's live transport.
 *
 * The base class would drive the W3C player's own pipeline, which has nothing to
 * play on a live channel, so every command the app cares about is forwarded to
 * [onCommand] instead and the base behaviour is skipped.
 */
export class LiveMediaControlHandler extends KeplerMediaControlHandler {
  constructor(private readonly onCommand: (command: LiveCommand) => void) {
    super();
  }

  async handlePlay(_sessionId?: IMediaSessionId): Promise<void> {
    this.report("play");
  }

  async handlePause(
    _sessionId?: IMediaSessionId,
    _context?: ICommandContext,
  ): Promise<void> {
    this.report("pause");
  }

  async handleTogglePlayPause(_sessionId?: IMediaSessionId): Promise<void> {
    this.report("toggle");
  }

  /** A forward skip is a jump towards the live edge. */
  async handleFastForward(_sessionId?: IMediaSessionId): Promise<void> {
    this.report("ahead");
  }

  async handleSkipForward(
    _delta: ITimeValue,
    _sessionId?: IMediaSessionId,
  ): Promise<void> {
    this.report("ahead");
  }

  /** A backward skip is a jump back within the live buffer. */
  async handleRewind(_sessionId?: IMediaSessionId): Promise<void> {
    this.report("back");
  }

  async handleSkipBackward(
    _delta: ITimeValue,
    _sessionId?: IMediaSessionId,
  ): Promise<void> {
    this.report("back");
  }

  /** Seeking is meaningless: a live channel always sits at the schedule's edge. */
  async handleSeek(
    _position: ITimeValue,
    _sessionId?: IMediaSessionId,
  ): Promise<void> {
    // Deliberately ignored.
  }

  /** Playback speed cannot be changed on a live stream. */
  async handleSetPlaybackSpeed(
    _speed: number,
    _sessionId?: IMediaSessionId,
  ): Promise<void> {
    // Deliberately ignored.
  }

  /** Starting over would fall behind the live edge, so it is ignored. */
  async handleStartOver(_sessionId?: IMediaSessionId): Promise<void> {
    // Deliberately ignored.
  }

  /** Moving to the next item belongs to a queue, not to a live channel. */
  async handleNext(_sessionId?: IMediaSessionId): Promise<void> {
    // Deliberately ignored.
  }

  async handlePrevious(): Promise<void> {
    // Deliberately ignored.
  }

  /** Stopping would take the channel off air; the transport owns that decision. */
  async handleStop(_sessionId?: IMediaSessionId): Promise<void> {
    // Deliberately ignored.
  }

  /** Hands [command] to the app; a failing listener must not break the session. */
  private report(command: LiveCommand): void {
    try {
      this.onCommand(command);
    } catch {
      // The echo is dropped: nothing here can recover a listener that failed.
    }
  }
}
