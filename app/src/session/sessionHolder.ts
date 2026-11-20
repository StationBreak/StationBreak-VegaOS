import type { Session } from "@stationbreak/core";

// THE ONE IN-MEMORY HOLDER OF THE SESSION.
//
// The signed-in session (server, user id, token) is held in this one field for the life of the process: no copy in a
// React state or context, no global that outlives sign-out, and never in a log, an error message, a report or on
// screen. Between launches it is kept only sealed, by the session store (keystore/, issue #60, docs/design/secret-store.md),
// through `SessionService`; when the keystore is unavailable nothing is kept and a restart signs out. `clear` drops it.
//
// `Session` conceals its token from `toString`, `toJSON` and spreading; keep it that way: pass the `Session` itself, and
// never read `session.token.reveal()` outside the package's request code and core's `encodeStoredSession`.

export type SessionListener = (session: Session | null) => void;

/** Thrown by `SessionHolder.set` when a session is already held. A fixed message: it never names a token. */
export class SessionAlreadyHeld extends Error {
  constructor() {
    super("A session is already held.");
    this.name = "SessionAlreadyHeld";
  }
}

export class SessionHolder {
  private held: Session | null = null;
  private readonly listeners = new Set<SessionListener>();

  /** The signed-in session, or null. */
  current(): Session | null {
    return this.held;
  }

  /**
   * Holds `session` and tells the subscribers. Refuses (throws `SessionAlreadyHeld`, the held session untouched) when
   * one is already held: a second sign-in must not silently take the place of the first. Sign out first.
   */
  set(session: Session): void {
    if (this.held !== null) throw new SessionAlreadyHeld();
    this.held = session;
    this.notify();
  }

  /**
   * Drops the session (sign-out) and tells the subscribers; returns the session it dropped, so the caller can revoke
   * that one. A no-op, silently, returning null, when there is none.
   */
  clear(): Session | null {
    const dropped = this.held;
    if (dropped === null) return null;
    this.held = null;
    this.notify();
    return dropped;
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
