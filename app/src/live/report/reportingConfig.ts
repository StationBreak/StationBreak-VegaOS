// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

/**
 * The playback reporting tunables (ADR-0018, spec 16): safe defaults in one place, no user-facing setting yet.
 *
 * @property startAfter how long the viewer must stay on a channel before the TV is reported as playing (the dwell). A
 *   sitting older than this reports each later item at once.
 * @property progressEvery the check-in interval once reporting; also the retry interval for a failed call.
 * @property playedThreshold the share of an item's runtime that must be watched for the app to mark it played.
 * @property callTimeout the longest one server call may take before it is abandoned, so a hung call cannot hold up
 *   the calls queued behind it for long.
 * @property userDataAttempts how many times one visit may try to read the item's user data before it gives up.
 * @property markAttempts how many times marking one airing played may be tried before it gives up.
 * @property pauseReportMax how long a pause is reported as paused before check-ins go silent (spec 20).
 *   `LiveChannel` overrides it from [LiveTimings.pauseReportMax].
 */
export interface ReportingConfig {
  readonly startAfter: number;
  readonly progressEvery: number;
  readonly playedThreshold: number;
  readonly callTimeout: number;
  readonly userDataAttempts: number;
  readonly markAttempts: number;
  readonly pauseReportMax: number;
}

/** How many call timeouts a closing reporter may take to drain its queue. */
export const DRAIN_CALLS = 3;

/**
 * How long a pause may be reported before the check-ins go silent: `LiveTimings.DEFAULT_PAUSE_REPORT_MAX`.
 */
export const DEFAULT_PAUSE_REPORT_MAX_MS = 5 * 60_000;

/**
 * The reporting tunables with the Kotlin defaults, checked as the Kotlin `init` block does; [over] replaces any of
 * them. Throws a [RangeError] when a check fails.
 */
export function reportingConfig(
  over: Partial<ReportingConfig> = {},
): ReportingConfig {
  const config: ReportingConfig = {
    startAfter: over.startAfter ?? 30_000,
    progressEvery: over.progressEvery ?? 30_000,
    playedThreshold: over.playedThreshold ?? 0.9,
    callTimeout: over.callTimeout ?? 5_000,
    userDataAttempts: over.userDataAttempts ?? 3,
    markAttempts: over.markAttempts ?? 3,
    pauseReportMax: over.pauseReportMax ?? DEFAULT_PAUSE_REPORT_MAX_MS,
  };
  if (!(config.startAfter >= 0)) {
    throw new RangeError("startAfter must not be negative");
  }
  if (!(config.progressEvery > 0)) {
    throw new RangeError("progressEvery must be positive");
  }
  if (!(config.playedThreshold > 0 && config.playedThreshold <= 1)) {
    throw new RangeError("playedThreshold must be in (0, 1]");
  }
  if (!(config.callTimeout > 0)) {
    throw new RangeError("callTimeout must be positive");
  }
  // An old run's last Stopped drains for up to three call timeouts after the run ends; a new run's first Playing
  // must not come before it, or the server could see Playing(B) then Stopped(A).
  if (!(config.startAfter > config.callTimeout * DRAIN_CALLS)) {
    throw new RangeError("startAfter must be longer than three call timeouts");
  }
  if (!(config.userDataAttempts >= 1)) {
    throw new RangeError("At least one user-data read must be tried");
  }
  if (!(config.markAttempts >= 1)) {
    throw new RangeError("At least one mark-played must be tried");
  }
  if (!(config.pauseReportMax >= 0)) {
    throw new RangeError("pauseReportMax must not be negative");
  }
  return config;
}
