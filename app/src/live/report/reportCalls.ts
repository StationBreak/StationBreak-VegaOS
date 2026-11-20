// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { MediaServer } from "@stationbreak/core/src/ports/mediaServer";
import type { ServerResult } from "@stationbreak/core/src/ports/serverResult";
import type { ReportingConfig } from "./reportingConfig";

/**
 * The slice of the media server the reporter talks to: the five calls one airing's reporting needs. Depending on the
 * pick, and not on the whole server, keeps the reporter's surface small and testable.
 */
export type ReportServer = Pick<
  MediaServer,
  "reportStart" | "reportProgress" | "reportStopped" | "userData" | "markPlayed"
>;

/**
 * Runs the reporter's server calls: each under `callTimeout`, none throwing but cancellation, every failure logged as a
 * label. A 401 sets [halted]: no further call is worth making this run (R9).
 */
export class ReportCalls {
  private readonly config: ReportingConfig;

  private readonly log: (message: string) => void;

  /** Set once a 401 was seen: the rest of the run makes no more calls. */
  halted = false;

  constructor(config: ReportingConfig, log: (message: string) => void) {
    this.config = config;
    this.log = log;
  }

  /**
   * The value of [block], or null after logging why not (a timeout, an error result, an exception). [block] is given a
   * signal that is aborted, before this answers null, when the timeout wins: pass it to the server call so the request is
   * cut and does not run on. The race stays the guarantee: a block that ignores the signal still ends at the timeout.
   */
  async call<T>(
    block: (signal: AbortSignal) => Promise<ServerResult<T>>,
  ): Promise<T | null> {
    // Halted (a 401, or the reporter cut off for a sign-out): no request starts, even mid-event.
    if (this.halted) return null;
    const cancel = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => {
        // No reason is given: the request is cut, and only that it was cut is used.
        cancel.abort();
        resolve(null);
      }, this.config.callTimeout);
    });
    let result: ServerResult<T> | null;
    try {
      result = await Promise.race([block(cancel.signal), timeout]);
    } catch {
      // Reporting is best-effort: a call that throws is logged and swallowed, never left to end the run.
      clearTimeout(timer);
      this.log("report error kind=exception");
      return null;
    }
    clearTimeout(timer);
    if (result === null) {
      this.log("report error kind=timeout");
      return null;
    }
    if (result.kind === "ok") return result.value;
    const error = result.error;
    if (error.kind === "HttpUnauthorized" || error.kind === "SessionExpired") {
      this.halted = true;
    }
    this.log(`report error kind=${error.kind.toLowerCase()}`);
    return null;
  }
}
