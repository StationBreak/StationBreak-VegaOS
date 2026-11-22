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
  read(): Promise<ViewerChoices>;
  write(choices: ViewerChoices): Promise<boolean>;
  forget(): Promise<boolean>;
}

// Every writer's last change, across openings of the screen: a reopened screen reads only after it, and its first write
// waits for it, so a close and reopen faster than one write cannot reorder them either.
let lastQueue: Promise<void> = Promise.resolve();

/** How long one store call may take before it counts as failed, so a call that never returns cannot hold the queue. */
export const STORE_CALL_LIMIT_MS = 5000;

/** One change handed in, as it can be run again: the keeper it goes to and what it does. */
interface Change {
  readonly keeper: ChoicesKeeper;
  readonly call: (keeper: ChoicesKeeper) => Promise<boolean>;
}

// The latest change handed in for each record (#119). A call that timed out counts as failed, but the device may still
// complete it later, over a newer change; when it does, the latest change is stored again. Only the fact that the stalled
// call settled is used, never its outcome.
const latestChange = new Map<unknown, Change>();

const recordOf = (keeper: ChoicesKeeper): unknown => keeper.scope ?? keeper;

function limited(call: Promise<boolean>, onLate: () => void): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;
  const late = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => {
      timedOut = true;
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

/** The keeper's stored choices, or none when the read takes longer than a store call may (or fails). Never throws. */
export function readLimited(keeper: ChoicesKeeper): Promise<ViewerChoices> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<ViewerChoices>((resolve) => {
    timer = setTimeout(() => resolve([]), STORE_CALL_LIMIT_MS);
  });
  let read: Promise<ViewerChoices>;
  try {
    read = keeper.read();
  } catch {
    read = Promise.resolve([]);
  }
  return Promise.race([read.catch(() => [] as ViewerChoices), late]).finally(
    () => clearTimeout(timer),
  );
}

// Stores `change` once everything handed in before it has finished; its late completion repairs the record. The result
// is the change's own, for the writer that handed it in.
function runChange(change: Change): Promise<boolean> {
  const next = lastQueue.then(() =>
    limited(change.call(change.keeper), () => {
      const latest = latestChange.get(recordOf(change.keeper));
      if (latest === undefined || latest === change) return;
      // The stalled call landed over a newer change: the record is stale. Store the latest again, in order, and without
      // telling the viewer again (they were told when it timed out).
      runChange(latest).catch(() => undefined);
    }).catch(() => false),
  );
  lastQueue = next.then(() => undefined);
  return next;
}

/** Resolves once every change any Channels screen has handed in so far has been stored or has failed. */
export function choicesSettled(): Promise<void> {
  return lastQueue;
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
    this.run((keeper) => keeper.write(choices));
  }

  reset(): void {
    this.run((keeper) => keeper.forget());
  }

  /** Resolves once every change handed in so far has been stored or has failed. */
  settled(): Promise<void> {
    return this.queue;
  }

  private run(call: (keeper: ChoicesKeeper) => Promise<boolean>): void {
    const keeper = this.keeper;
    if (keeper === null) {
      if (this.mustStore) this.onFailed();
      return;
    }
    const change: Change = { keeper, call };
    latestChange.set(recordOf(keeper), change);
    this.queue = runChange(change).then((ok) => {
      if (!ok) this.onFailed();
    });
  }
}
