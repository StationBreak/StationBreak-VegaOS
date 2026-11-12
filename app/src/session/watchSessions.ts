import type { Session } from "@stationbreak/core";
import type { SessionHolder } from "./sessionHolder";
import type { SessionService } from "./sessionService";

/**
 * Follows the holder. A session that appears while `wanted()` is true goes to `onSession`; one that appears while it is
 * false (the user left the sign-in screen, chose demo data, or the app went away before the answer came back) is signed
 * out at once, token dropped and revoked, and `onSession` never sees it. A cleared holder goes to `onCleared`.
 * Returns the way to stop. React-free, so it can be tested without a renderer.
 */
export function watchSessions(
  holder: SessionHolder,
  service: SessionService,
  handlers: {
    readonly wanted: () => boolean;
    readonly onSession: (session: Session) => void;
    readonly onCleared: () => void;
  },
): () => void {
  return holder.subscribe((session) => {
    if (session === null) {
      handlers.onCleared();
    } else if (handlers.wanted()) {
      handlers.onSession(session);
    } else {
      service.signOut();
    }
  });
}
