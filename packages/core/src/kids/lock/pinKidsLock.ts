// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// THE PIN LOCK (reference `KidsLock` / `PinKidsLock`, KidsLock.kt and PinKidsLock.kt at 07fbfd66; docs/design/kids-lock-pin-storage.md): the
// one object the PIN pad and the cap row talk to. While the lock is on only the channels within its cap can be seen or tuned
// (`kidsLockAllows`, the one place that decides visibility); turning it on needs a PIN to be set but not entered; turning it off,
// changing the cap while it is on, and changing the PIN need the PIN. Wrong PINs are counted, and enough of them lock PIN entry out
// for a while; the count and the lockout survive a restart.
//
// It is a cabinet lock, not a security boundary. A forgotten PIN is cleared only by clearing the app's data (the reset is not in this version; the idle
// fallback is `idleFallback.ts`). THE PIN NEVER APPEARS in a record, a state, a result, an event or a log: the lock keeps none of
// it past a call, and reports event NAMES only.
//
// How it holds (each is a test):
//  - Calls take turns on one chain, so two PIN entries never race the count.
//  - A PIN attempt is COUNTED ON DISK BEFORE it is checked (with the lockout it starts), and the count cleared after a right one,
//    so stopping the app mid-check wins no free try (each step awaits its write).
//  - A PIN given while locked out is answered `lockedOut` WITHOUT running the hash and without touching the count (MUST 5).
//  - Fails closed: an unreadable record is "on, narrowest, no PIN", nothing can write over it, `setPin` is `alreadySet` on it; a store
//    that cannot be written checks nothing (`unavailable`); a clock reading that is not a whole non-negative number does too.
//  - The lockout is timed by the wall clock and by the monotonic clock, as the Fire does, but the monotonic reading is trusted only
//    when it was taken in THIS app run (the stored session id matches, MUST 7): a lockout found by another run restarts from now,
//    with its whole length left, and is saved so; the same when the wall clock went back before its start. So restarting the app
//    never shortens a lockout (it may lengthen it, at most to the longest, one hour). The Fire's boot clock is not available.

import { KIDS_CAPS, type KidsCap, type KidsLockState } from "../kidsLockState";
import {
  EMPTY_RECORD,
  UNREADABLE_STATE,
  stateOf,
  withoutLockout,
  type KidsLockRecord,
} from "./kidsLockRecord";
import type { KidsLockStore } from "./kidsLockStore";
import {
  DEFAULT_LOCKOUT_POLICY,
  lockoutAfter,
  triesLeft,
  type LockoutPolicy,
} from "./lockoutPolicy";
import type { LockClock } from "./ports";
import { isPin } from "./pinHash";
import type { PinHasher } from "./pinHasher";

/** What a PIN operation came to. Each operation answers with the narrow type of the cases it can have, so a `switch` over it is exhaustive. */
export type PinCheck =
  | { readonly kind: "ok" }
  | { readonly kind: "wrong"; readonly triesLeft: number }
  | { readonly kind: "lockedOut"; readonly remainingMs: number }
  | { readonly kind: "noPin" }
  | { readonly kind: "unavailable" };
export type PinChange = PinCheck | { readonly kind: "invalid" };
/**
 * What `setCap` came to: a `PinCheck`, or `needsPin`: the lock is on (or unreadable, which is on) and no PIN was given. That is the screen asking
 * for a cap with the mode off when the mode has since turned on (a key pressed while an enable was still queued): it is NOT a wrong PIN, nothing
 * is hashed, counted or written, and the screen asks for the PIN.
 */
export type CapResult = PinCheck | { readonly kind: "needsPin" };
export type PinSetup =
  | { readonly kind: "ok" }
  | { readonly kind: "invalid" }
  | { readonly kind: "alreadySet" }
  | { readonly kind: "unavailable" };

/**
 * What the lock is, as the screens and the playback entry points read it. `unknown` is a variant of its own, not a default
 * `{ enabled: false }`: until the stored lock has been read nothing may be shown or tuned (every reader treats it as on at the
 * narrowest cap; `kidsLockStateOf` gives that).
 */
export type KidsLockStatus =
  | { readonly kind: "unknown" }
  | { readonly kind: "known"; readonly state: KidsLockState };

/** The state to decide visibility by: the known one, or the narrowest lock while it is unknown. */
export function kidsLockStateOf(status: KidsLockStatus): KidsLockState {
  // Anything that is not a known status holding a real state object (an unknown one, a damaged one, a `known` with no state) is the narrowest
  // lock: a null state would be read by the screens as "no lock".
  return typeof status === "object" &&
    status !== null &&
    status.kind === "known" &&
    typeof status.state === "object" &&
    status.state !== null
    ? status.state
    : UNREADABLE_STATE;
}

/** What the lock tells its host, for the log: names only, never a PIN or anything made from one. */
export type KidsLockEvent =
  | "PinSet"
  | "PinChanged"
  | "Enabled"
  | "Disabled"
  | "CapChanged"
  | "PinReset"
  | "WrongPin"
  | "LockedOut"
  | "StoreFailed";

/** The Kids Mode lock the PIN pad and the settings talk to. */
export interface KidsLock {
  /** The lock as last read; `unknown` until `load` has finished once. */
  status(): KidsLockStatus;
  /** Reads the stored lock (inside the turn) and publishes it. */
  load(): Promise<KidsLockStatus>;
  /** Calls `listener` with each new status. Returns the way to stop. */
  subscribe(listener: (status: KidsLockStatus) => void): () => void;
  /** Sets the first PIN (four digits). `alreadySet` when one is set, and when the lock is on with no PIN it can read, so a new PIN can never be what turns it off. */
  setPin(newPin: string): Promise<PinSetup>;
  /** Replaces the PIN with `newPin` when `oldPin` is right. A wrong `oldPin` counts as a wrong PIN. */
  changePin(oldPin: string, newPin: string): Promise<PinChange>;
  /** Turns the lock on, with no PIN entered. False when no PIN is set (and the lock stays off) or it could not be saved. */
  enable(): Promise<boolean>;
  /** Turns the lock off when `pin` is right. `ok` at once, with nothing checked, when it is already off. */
  disable(pin: string): Promise<PinCheck>;
  /** Checks `pin` (for a screen gated by the PIN), counting a wrong one. */
  verify(pin: string): Promise<PinCheck>;
  /**
   * Forgets the PIN with none checked: the PIN is cleared, the lock is off and any lockout is gone; the cap is kept (Fire `resetPin`). The one
   * way past a lost PIN, so only the recovery calls it, after a server administrator approved. False when the lock's file could not be written.
   */
  resetPin(): Promise<boolean>;
  /** Stores `cap`. While the lock is on this needs the right `pin` (null is `needsPin`: not counted); while it is off `pin` is not looked at. */
  setCap(cap: KidsCap, pin: string | null): Promise<CapResult>;
}

const SESSION = /^[0-9a-f]{32}$/;

/** A clock reading, a store or a hasher that fails: the call checks nothing and answers `unavailable`. */
class Unusable extends Error {}

// Whether `now` still holds the lockout `then` held when the decision was made (the write sees the record as it is, not as it was read).
function sameLockout(now: KidsLockRecord, then: KidsLockRecord): boolean {
  return (
    now.lockedAtMs === then.lockedAtMs &&
    now.lockedUntilMs === then.lockedUntilMs &&
    now.lockedSession === then.lockedSession
  );
}

export class PinKidsLock implements KidsLock {
  private chain: Promise<unknown> = Promise.resolve();
  private current: KidsLockStatus = { kind: "unknown" };
  private readonly listeners = new Set<(status: KidsLockStatus) => void>();

  constructor(
    private readonly store: KidsLockStore,
    private readonly clock: LockClock,
    private readonly hasher: PinHasher,
    private readonly policy: LockoutPolicy = DEFAULT_LOCKOUT_POLICY,
    private readonly report: (event: KidsLockEvent) => void = () => undefined,
  ) {}

  status(): KidsLockStatus {
    return this.current;
  }

  subscribe(listener: (status: KidsLockStatus) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  load(): Promise<KidsLockStatus> {
    return this.turn(async () => {
      await this.read();
      return this.current;
    });
  }

  setPin(newPin: string): Promise<PinSetup> {
    return this.turn<PinSetup>(async () => {
      if (!isPin(newPin)) return { kind: "invalid" };
      const stored = await this.read();
      // A lock that is on with no PIN has one it cannot read (a damaged file): no new one may be set over it.
      if (stored === null || stored.pin !== null || stored.enabled)
        return { kind: "alreadySet" };
      return this.saving<PinSetup>({ kind: "unavailable" }, async () => {
        const made = await this.hasher.hash(newPin);
        await this.write((r) => ({ ...withoutLockout(r), pin: made }));
        this.report("PinSet");
        return { kind: "ok" };
      });
    });
  }

  changePin(oldPin: string, newPin: string): Promise<PinChange> {
    return this.turn<PinChange>(async () => {
      const stored = await this.read();
      if (stored !== null && stored.pin !== null && !isPin(newPin))
        return { kind: "invalid" };
      const checked = await this.check(oldPin);
      if (checked.kind !== "ok") return checked;
      return this.saving<PinChange>({ kind: "unavailable" }, async () => {
        const made = await this.hasher.hash(newPin);
        await this.write((r) => ({ ...r, pin: made }));
        this.report("PinChanged");
        return { kind: "ok" };
      });
    });
  }

  enable(): Promise<boolean> {
    return this.turn(async () => {
      const stored = await this.read();
      if (stored === null || stored.pin === null) return false;
      if (stored.enabled) return true;
      return this.saving(false, async () => {
        const next = await this.write((r) => ({
          ...r,
          enabled: r.pin !== null,
        }));
        if (next.enabled) this.report("Enabled");
        return next.enabled;
      });
    });
  }

  disable(pin: string): Promise<PinCheck> {
    return this.turn<PinCheck>(async () => {
      const stored = await this.read();
      // Unreadable reads as on: it goes through the check, which finds no PIN.
      if (stored !== null && !stored.enabled) return { kind: "ok" };
      return this.whenRight(pin, async () => {
        await this.write((r) => ({ ...r, enabled: false }));
        this.report("Disabled");
      });
    });
  }

  verify(pin: string): Promise<PinCheck> {
    return this.turn(() => this.check(pin));
  }

  resetPin(): Promise<boolean> {
    return this.turn(() =>
      this.saving(false, async () => {
        await this.write((r) => ({ ...EMPTY_RECORD, cap: r.cap }));
        this.report("PinReset");
        return true;
      }),
    );
  }

  setCap(cap: KidsCap, pin: string | null): Promise<CapResult> {
    return this.turn<CapResult>(async () => {
      // A cap that is none of the three changes nothing.
      if (!(KIDS_CAPS as readonly string[]).includes(cap))
        return { kind: "unavailable" };
      const change = async (): Promise<void> => {
        await this.write((r) => ({ ...r, cap }));
        this.report("CapChanged");
      };
      const stored = await this.read();
      if (stored !== null && !stored.enabled) {
        return this.saving<PinCheck>({ kind: "unavailable" }, async () => {
          await change();
          return { kind: "ok" };
        });
      }
      // No PIN while the lock is on (or cannot be read, which is on) is not a wrong one: the screen asked before the mode turned on. Nothing is
      // hashed, counted or written; the screen asks for the PIN.
      if (pin === null) return { kind: "needsPin" };
      return this.whenRight(pin, change);
    });
  }

  // --- the turns -----------------------------------------------------------------------------------------------------------

  private turn<T>(call: () => Promise<T>): Promise<T> {
    const run = this.chain.then(call, call);
    this.chain = run.catch(() => undefined);
    return run;
  }

  // The stored record, or null when it cannot be read; publishes the state it gives.
  private async read(): Promise<KidsLockRecord | null> {
    const stored = await this.store.read();
    this.publish(stored.readable ? stateOf(stored.record) : UNREADABLE_STATE);
    return stored.readable ? stored.record : null;
  }

  private async write(
    change: (record: KidsLockRecord) => KidsLockRecord,
  ): Promise<KidsLockRecord> {
    const next = await this.store.update(change);
    this.publish(stateOf(next));
    return next;
  }

  private publish(state: KidsLockState): void {
    const old = this.current;
    if (
      old.kind === "known" &&
      old.state.enabled === state.enabled &&
      old.state.cap === state.cap &&
      old.state.pinSet === state.pinSet
    ) {
      return;
    }
    this.current = { kind: "known", state };
    for (const listener of [...this.listeners]) {
      try {
        listener(this.current);
      } catch {
        // A listener's fault is its own: it never stops the lock.
      }
    }
  }

  // Runs `block`; a store, hasher or clock that fails gives `failed` instead, with nothing more done.
  private async saving<T>(failed: T, block: () => Promise<T>): Promise<T> {
    try {
      return await block();
    } catch {
      this.report("StoreFailed");
      return failed;
    }
  }

  // Checks `pin` and, when it is right, runs `then`; a failure of either is `unavailable`.
  private async whenRight(
    pin: string,
    then: () => Promise<void>,
  ): Promise<PinCheck> {
    const checked = await this.check(pin);
    if (checked.kind !== "ok") return checked;
    return this.saving<PinCheck>({ kind: "unavailable" }, async () => {
      await then();
      return { kind: "ok" };
    });
  }

  // Checks `pin` against the stored PIN under the lockout rules. Run only inside a turn. The attempt is counted on disk first (with
  // the lockout it starts), then the PIN is checked, then a right PIN clears the count.
  private check(pin: string): Promise<PinCheck> {
    return this.saving<PinCheck>({ kind: "unavailable" }, async () => {
      const record = await this.read();
      // A lock that cannot be read is not "no PIN set": nothing is checked and the answer says the lock is unavailable.
      if (record === null) return { kind: "unavailable" };
      const stored = record.pin;
      if (stored === null) return { kind: "noPin" };
      const { now, elapsed, session } = this.readClocks();
      const remaining = await this.lockedFor(record, now, elapsed, session);
      // Locked out: no hash is run and the count is not touched, right PIN or wrong.
      if (remaining > 0) return { kind: "lockedOut", remainingMs: remaining };
      // The count is worked out from the record the write sees, not from the one read above, so two callers cannot lose an attempt.
      const started = { lockout: null as number | null };
      const counted = await this.write((r) => {
        const failures = r.failures + 1;
        started.lockout = lockoutAfter(this.policy, failures);
        return started.lockout === null
          ? { ...r, failures }
          : {
              ...r,
              failures,
              lockedAtMs: now,
              lockedUntilMs: now + started.lockout,
              lockedAtElapsedMs: elapsed,
              lockedSession: session,
            };
      });
      const { failures } = counted;
      const { lockout } = started;
      const right = isPin(pin) && (await this.hasher.matches(pin, stored));
      if (right) {
        await this.write(withoutLockout);
        return { kind: "ok" };
      }
      if (lockout !== null) {
        this.report("LockedOut");
        return { kind: "lockedOut", remainingMs: lockout };
      }
      this.report("WrongPin");
      return { kind: "wrong", triesLeft: triesLeft(this.policy, failures) };
    });
  }

  // The clocks, each a whole non-negative number and the session id well formed; anything else is unusable (nothing is checked).
  private readClocks(): { now: number; elapsed: number; session: string } {
    const now = this.clock.wallMs();
    const elapsed = Math.floor(this.clock.monotonicMs());
    const session = this.clock.sessionId;
    if (!Number.isSafeInteger(now) || now <= 0) throw new Unusable();
    if (!Number.isSafeInteger(elapsed) || elapsed < 0) throw new Unusable();
    if (typeof session !== "string" || !SESSION.test(session))
      throw new Unusable();
    return { now, elapsed, session };
  }

  // How long `record`'s lockout has left; 0 when none runs. A clock set back before the lockout's start, or a lockout last read by
  // another app run, starts it again from now (saved, so a restart of THIS run keeps it) with its whole length left. Otherwise the
  // larger of the wall-clock remainder and the monotonic one (never more than its length).
  private async lockedFor(
    record: KidsLockRecord,
    now: number,
    elapsed: number,
    session: string,
  ): Promise<number> {
    const length = record.lockedUntilMs - record.lockedAtMs;
    if (record.lockedUntilMs <= 0 || length <= 0) return 0;
    const sameRun =
      record.lockedSession === session && elapsed >= record.lockedAtElapsedMs;
    if (now < record.lockedAtMs || !sameRun) {
      // Only the lockout that was decided on: a record that changed since (another writer) is left as it is, and the answer stays "locked".
      await this.write((r) =>
        sameLockout(r, record)
          ? {
              ...r,
              lockedAtMs: now,
              lockedUntilMs: now + length,
              lockedAtElapsedMs: elapsed,
              lockedSession: session,
            }
          : r,
      );
      return length;
    }
    const wall = Math.max(record.lockedUntilMs - now, 0);
    const mono = Math.min(
      Math.max(length - (elapsed - record.lockedAtElapsedMs), 0),
      length,
    );
    const left = Math.max(wall, mono);
    // Both clocks, in this run, say it has ended: the lockout fields go (the count stays), so a later run does not find a finished
    // lockout and start it again.
    if (left === 0) {
      await this.write((r) =>
        sameLockout(r, record)
          ? {
              ...r,
              lockedAtMs: 0,
              lockedUntilMs: 0,
              lockedAtElapsedMs: 0,
              lockedSession: "",
            }
          : r,
      );
    }
    return left;
  }
}
