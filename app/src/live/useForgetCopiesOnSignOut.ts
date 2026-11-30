import { useEffect } from "react";
import type { SessionHolder } from "../session/sessionHolder";
import type { PlaybackSource } from "./playbackSource";

/**
 * A sign-out ends what the playback source remembers of failed copies: the holder's notice with no session calls the source's
 * `forgetFailedCopies` (a source with none has no such hook). Set, that is a sign-in, does nothing. Unsubscribed on unmount or when
 * the holder or the source changes.
 */
export function useForgetCopiesOnSignOut(
  holder: Pick<SessionHolder, "subscribe">,
  playback: PlaybackSource,
): void {
  useEffect(
    () =>
      holder.subscribe((session) => {
        if (session === null) playback.forgetFailedCopies?.();
      }),
    [holder, playback],
  );
}
