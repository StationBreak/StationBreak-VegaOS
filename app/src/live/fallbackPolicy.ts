// The one place that decides whether a failed attempt gets the tune's fallback (Fire's TuneController: a failed first
// attempt that was not a transcode is described again, once, as a forced transcode of the same version at the same place).
// Pure: no React, no player, no source. The screen executes what `decide` returns. A failure of the player and a landing
// miss (the picture plays but not where it was asked to start) are the two triggers, and they share the one flag.
import type { PlayerErrorKind } from "./player/playerController";
import type { DescribeOptions, TargetRoute } from "./playbackSource";

/**
 * What happened to the attempt. A 401 or 403 is the session's business, and a timeout would only cost another wait. A landing
 * miss is a picture that plays, so it has neither.
 */
export type FallbackTrigger =
  | {
      readonly kind: "error";
      readonly failure: PlayerErrorKind;
      readonly httpStatus?: number;
    }
  | { readonly kind: "landingMiss" };

/** The attempt the tune's current stream was: its token and how it reached the screen. */
export interface FallbackAttempt {
  readonly token: number;
  readonly route: TargetRoute;
}

/** The fallback's describe: always a forced transcode, pinned to the version that failed. */
export type FallbackDecision = Required<DescribeOptions>;

// With the route constant on (FORCE_TRANSCODE, serverPlayback.ts) every target is a transcode and `decide` returns null: nothing to fall back to.
export class FallbackPolicy {
  private takenFor: number | null = null;

  /** Null: no fallback (not the current tune, already transcoding, already taken for this tune, or not this trigger's). */
  decide(
    attempt: FallbackAttempt | null,
    trigger: FallbackTrigger,
    tuneToken: number,
  ): FallbackDecision | null {
    if (
      attempt === null ||
      attempt.route.route !== "stream" ||
      attempt.token !== tuneToken ||
      this.takenFor === attempt.token ||
      (trigger.kind === "error" &&
        (trigger.failure === "timeout" ||
          trigger.httpStatus === 401 ||
          trigger.httpStatus === 403))
    ) {
      return null;
    }
    return { forceTranscode: true, sourceId: attempt.route.pin };
  }

  /** The tune `token` has used its one fallback. */
  take(token: number): void {
    this.takenFor = token;
  }
}
