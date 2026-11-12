import type { Session } from "@stationbreak/core";

// THE TOKEN LIVES HERE, IN MEMORY, AND NOWHERE ELSE.
//
// Where a session token is kept between launches is undecided (issue #60: the Vega keystore through an IDL turbo
// module, or something else). Until that is settled the session (server, user id, token) is held in this one field for
// the life of the process: no AsyncStorage, no file, no global that outlives sign-out, no copy in a React state or
// context, and never in a log, an error message, a report or on screen. `clear` drops it. A restart signs out.
//
// `Session` conceals its token from `toString`, `toJSON` and spreading; keep it that way: pass the `Session` itself, and
// never read `session.token.reveal()` outside the package's request code.

export type SessionListener = (session: Session | null) => void;

export class SessionHolder {
  private held: Session | null = null;
  private readonly listeners = new Set<SessionListener>();

  /** The signed-in session, or null. */
  current(): Session | null {
    return this.held;
  }

  /** Holds `session`, replacing any earlier one, and tells the subscribers. */
  set(session: Session): void {
    this.held = session;
    this.notify();
  }

  /** Drops the session (sign-out) and tells the subscribers. A no-op, silently, when there is none. */
  clear(): void {
    if (this.held === null) return;
    this.held = null;
    this.notify();
  }

  /** Calls `listener` with the new session (or null) on every change; returns the way to stop. */
  subscribe(listener: SessionListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    for (const listener of [...this.listeners]) listener(this.held);
  }
}
