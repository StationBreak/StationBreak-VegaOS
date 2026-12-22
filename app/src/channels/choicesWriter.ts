// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { ViewerChoices } from "./viewerChoices";

// The Channels screen's writes, one at a time. Each change starts only once the one before it has finished, so the last
// change is always the last one stored (crew:security on #118: two writes finishing out of order could bring back
// consent the viewer had just withdrawn). The keeper is fixed when the screen opens and never swapped for a later one.

/** Where the viewer's choices for one lineup are kept; the server and user IDs are bound in by the caller. */
export interface ChoicesKeeper {
  /**
   * Names the stored record (the same for every keeper of one account), so a later screen's change and an earlier screen's
   * stalled call are known to be about the same record. Without it the keeper object itself is the record.
   */
  readonly scope?: string;
  /** True when the device has no store at all: a failed read is then not an unreadable record (nothing was ever saved). */
  storeMissing?(): boolean;
  read(): Promise<ViewerChoices>;
  write(choices: ViewerChoices): Promise<boolean>;
  forget(): Promise<boolean>;
}

// Every writer's last change, across openings of the screen: a reopened screen reads only after it, and its first write
// waits for it, so a close and reopen faster than one write cannot reorder them either.
let lastQueue: Promise<void> = Promise.resolve();

/** How long one store call may take before it counts as failed, so a call that never returns cannot hold the queue. */
export const STORE_CALL_LIMIT_MS = 5000;

/**
 * One change handed in, as it can be run again: the keeper it goes to, what it does, and who hears if it is not stored. A
 * reset that was not made takes over the `call` and `after` of the change before it, so no repair ever replays it.
 */
interface Change {
  readonly keeper: ChoicesKeeper;
  call: (keeper: ChoicesKeeper) => Promise<boolean>;
  readonly onFailed: () => void;
  /** The store is not called, nor its time limit started, before this settles; the change keeps its place in the queue. */
  readonly ready?: Promise<unknown>;
  /** Told each call's result while the change still holds its place (a repair's too): never after a later change. */
  after?: (change: Change, ok: boolean) => void;
}

// What is known of one stored record (#119). A call that timed out counts as failed, but the device may still complete it
// later, over a newer change; when it does, the latest change is stored again. `latest` is the newest change handed in;
// `stalled` counts the timed-out calls that have not settled yet. Only the fact that a stalled call settled is used,
// never its outcome. A call that never settles but lands on the device later cannot be seen, so it cannot be repaired,
// and `choicesSettled` cannot wait for a call that has not settled: both are residual windows of the platform's store.
interface RecordState {
  latest: Change;
  stalled: number;
}
const records = new Map<unknown, RecordState>();

const recordOf = (keeper: ChoicesKeeper): unknown => keeper.scope ?? keeper;

// The latest change handed in for each account, kept only on a device with NO store (#121): nothing can be saved there, but
// a change must last as long as the app runs (a TV app can stay resident for days), so a reopened Channels screen and the
// next plan read it instead of the store. The choices are the ones the viewer made (not secret, see choicesStore.ts); they
// are never written anywhere. Keyed by the account's scope only: a keeper with no scope is a key nobody can read back, so it
// remembers nothing. Every read of it is gated by the keeper's own `storeMissing()`, so an entry can never beat a real record.
// Two limits, both safe: `storeMissing()` latches at the first use of the device store (deviceStore.ts), and a registry error
// thrown then would read as "missing" for the whole run (the store is then simply unused: no corruption); and consent given
// stays in effect across a sign-out in memory exactly as a stored record does on disk.
const remembered = new Map<string, ViewerChoices>();

const memoryKey = (keeper: ChoicesKeeper): string | null =>
  keeper.storeMissing?.() === true ? (keeper.scope ?? null) : null;

/** What the running app remembers for this keeper's account on a device with no store, or null (nothing, or a store exists). */
export function rememberedChoices(keeper: ChoicesKeeper): ViewerChoices | null {
  const key = memoryKey(keeper);
  return key === null ? null : (remembered.get(key) ?? null);
}

function remember(keeper: ChoicesKeeper, choices: ViewerChoices): void {
  const key = memoryKey(keeper);
  if (key !== null) remembered.set(key, choices);
}

/**
 * The same by the account's scope, for a plan read that has no keeper; `storeMissing` is the same guard a keeper has.
 * Null when the store exists or nothing is remembered.
 */
export function rememberedByScope(
  scope: string,
  storeMissing: () => boolean,
): ViewerChoices | null {
  return storeMissing() ? (remembered.get(scope) ?? null) : null;
}

// `p`'s result, or `onTimeout` when it takes longer than a store call may. Never rejects; a failure is the timeout's value.
function timeLimited<T>(
  p: Promise<T>,
  onTimeout: T,
  timedOut?: () => void,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<T>((resolve) => {
    timer = setTimeout(() => {
      timedOut?.();
      resolve(onTimeout);
    }, STORE_CALL_LIMIT_MS);
  });
  return Promise.race([p.catch(() => onTimeout), late]).finally(() =>
    clearTimeout(timer),
  );
}

function limited(
  call: Promise<boolean>,
  onTimeout: () => void,
  onLate: () => void,
): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;
  const late = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => {
      timedOut = true;
      onTimeout();
      resolve(false);
    }, STORE_CALL_LIMIT_MS);
  });
  call
    .then(
      () => undefined,
      () => undefined,
    )
    .then(() => {
      if (timedOut) onLate();
    })
    .catch(() => undefined);
  return Promise.race([call, late]).finally(() => clearTimeout(timer));
}

/**
 * The keeper's stored choices, or null when the read takes longer than a store call may, rejects or throws. Only a read
 * that succeeded is a list (an empty one is "nothing stored"). A null read is not "nothing stored": the record may be
 * intact but unreadable or slow, so it must never be the base of a save that overwrites it (see `refuseToStore`).
 * `onTimeout` tells a read that took too long from one that failed.
 */
export function readLimited(
  keeper: ChoicesKeeper,
  onTimeout?: () => void,
): Promise<ViewerChoices | null> {
  const kept = rememberedChoices(keeper);
  if (kept !== null) return Promise.resolve(kept);
  return timeLimited(
    Promise.resolve().then(() => keeper.read()),
    null,
    onTimeout,
  );
}

/**
 * A read for the plan: after every change handed in so far, and with the store call's time limit. A read that takes
 * longer or fails gives no choices, which is the planner's own lineup (no consent given), the safe direction.
 */
export function readForPlan(
  read: () => Promise<ViewerChoices>,
): Promise<ViewerChoices> {
  return choicesSettled().then(() =>
    timeLimited(Promise.resolve().then(read), [] as ViewerChoices),
  );
}

// Stores `change` once everything handed in before it has finished. The result is the change's own, for the writer that
// handed it in; a stalled call's late settle repairs the record. A call that throws at once counts as a failed one, and
// never leaves the queue rejected (every later change would be skipped). A repair that finds its record gone (the latest
// change is stored and nothing is outstanding) or taken over by a newer change does nothing: storing it would put an
// older change over a newer one.
function runChange(change: Change, isRepair = false): Promise<boolean> {
  const key = recordOf(change.keeper);
  const store = () => {
    const state = records.get(key);
    if (isRepair && state?.latest !== change) return true;
    return (
      limited(
        Promise.resolve().then(() => change.call(change.keeper)),
        () => {
          if (state !== undefined) state.stalled += 1;
        },
        () => {
          if (state === undefined) return;
          state.stalled -= 1;
          if (state.latest !== change) repair(state.latest);
        },
      )
        // A call that rejects failed, and `after` still hears of it (a reset's takeover).
        .catch(() => false)
        .then((ok) => {
          change.after?.(change, ok);
          return ok;
        })
        .catch(() => false)
    );
  };
  // No `ready` means no extra turn: the store is called as soon as the change before has finished.
  const { ready } = change;
  const next = lastQueue.then(
    ready === undefined ? store : () => ready.then(store),
  );
  lastQueue = next.then(() => undefined);
  return next.then((ok) => {
    const state = records.get(key);
    // Nothing more is known about a record whose latest change is stored and which has no stalled call outstanding.
    if (ok && state?.latest === change && state.stalled === 0) {
      records.delete(key);
    }
    return ok;
  });
}

// The stalled call landed over a newer change: store the latest again, in order. A failed repair is told to the viewer
// (the screen's state and the store now differ), after one more try; a newer change that has taken over reports for
// itself, so a repair of an older one stops.
function repair(latest: Change): void {
  const key = recordOf(latest.keeper);
  const attempt = (retries: number): void => {
    runChange(latest, true)
      .then((ok) => {
        if (ok || records.get(key)?.latest !== latest) return;
        if (retries > 0) attempt(retries - 1);
        else latest.onFailed();
      })
      .catch(() => undefined);
  };
  attempt(1);
}

/**
 * Resolves once every change any Channels screen has handed in so far has been stored or has failed, and every repair
 * queued so far. It cannot wait for a timed-out call that has not settled yet (it may never): a late settle after this
 * resolves queues its repair behind whatever is asked next.
 */
export function choicesSettled(): Promise<void> {
  return lastQueue;
}

/** @internal How many records the writer is tracking, for tests. */
export function trackedRecords(): number {
  return records.size;
}

export class ChoicesWriter {
  private queue: Promise<void> = lastQueue;

  /**
   * `keeper` is null when there is nowhere to store (demo data, or a server lineup whose session has gone);
   * `mustStore` says the second case is a failure. `onFailed` hears of every change that was not stored.
   */
  constructor(
    private readonly keeper: ChoicesKeeper | null,
    private readonly mustStore: boolean,
    private readonly onFailed: () => void,
  ) {}

  save(choices: ViewerChoices): void {
    const keeper = this.keeper;
    // Remembered even if this writer refuses to store: the memory is not the record, and a change the viewer made on a device
    // with no store must not be dropped silently (the viewer is told by `onFailed`).
    if (keeper !== null) remember(keeper, choices);
    this.run((to) => to.write(choices));
  }

  /**
   * Reset channels, as Fire's: nothing is forgotten until the new lineup is planned. `plan` answers with what stores it, run
   * only once the old one is forgotten; a rejected plan changes nothing. The place in the queue is taken now, so a later
   * change, and a reopened screen's read, come after it. Answers whether the reset was made.
   */
  reset(plan: Promise<() => void>): Promise<boolean> {
    const before =
      this.keeper === null
        ? undefined
        : records.get(recordOf(this.keeper))?.latest;
    const accepted = plan.catch(() => null);
    let keep: (() => void) | null = null;
    // With nowhere to store (demo data) there is nothing to forget: the reset is made.
    let made = this.keeper === null && !this.mustStore;
    return this.run(
      async (keeper) => {
        keep = await accepted;
        return keep === null ? true : keeper.forget();
      },
      accepted,
      (change, ok) => {
        // With no store on the device, the running app's memory is the record.
        if (keep !== null && (ok || memoryKey(change.keeper) !== null)) {
          remember(change.keeper, []);
          // shortcut: a repair keeps this lineup again, also over one a switch-only replan stored since (it has no
          // change here); give `keep` the lineup's revision if a stalled store call is ever seen on a device.
          keep();
          made = true;
        } else if (!made) {
          // Read here, not at the press: the change before has had its turn, and may itself have been taken over.
          change.call = before?.call ?? (() => Promise.resolve(true));
          change.after = before?.after;
        }
      },
    ).then(() => made);
  }

  /** Resolves once every change handed in so far has been stored or has failed. */
  settled(): Promise<void> {
    return this.queue;
  }

  private run(
    call: (keeper: ChoicesKeeper) => Promise<boolean>,
    ready?: Promise<unknown>,
    after?: Change["after"],
  ): Promise<void> {
    const keeper = this.keeper;
    if (keeper === null) {
      if (this.mustStore) this.onFailed();
      return Promise.resolve();
    }
    if (this.refused) {
      this.onFailed();
      return Promise.resolve();
    }
    const change: Change = {
      keeper,
      call,
      onFailed: this.onFailed,
      ready,
      after,
    };
    const key = recordOf(keeper);
    const state = records.get(key);
    if (state === undefined) records.set(key, { latest: change, stalled: 0 });
    else state.latest = change;
    this.queue = runChange(change).then((ok) => {
      if (!ok) this.onFailed();
    });
    return this.queue;
  }

  private refused = false;

  /**
   * The opening read took too long, so what is stored is unknown: nothing this writer is given may be stored, since a
   * save writes the whole record and would overwrite what is there. Each change is told as not stored.
   */
  refuseToStore(): void {
    this.refused = true;
  }
}
