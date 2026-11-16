// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type { ViewerChoices } from "./viewerChoices";

// The Channels screen's writes, one at a time. Each change starts only once the one before it has finished, so the last
// change is always the last one stored (crew:security on #118: two writes finishing out of order could bring back
// consent the viewer had just withdrawn). The keeper is fixed when the screen opens and never swapped for a later one.

/** Where the viewer's choices for one lineup are kept; the server and user IDs are bound in by the caller. */
export interface ChoicesKeeper {
  read(): Promise<ViewerChoices>;
  write(choices: ViewerChoices): Promise<boolean>;
  forget(): Promise<boolean>;
}

// Every writer's last change, across openings of the screen: a reopened screen reads only after it, and its first write
// waits for it, so a close and reopen faster than one write cannot reorder them either.
let lastQueue: Promise<void> = Promise.resolve();

/** How long one store call may take before it counts as failed, so a call that never returns cannot hold the queue. */
export const STORE_CALL_LIMIT_MS = 5000;

function limited(call: Promise<boolean>): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), STORE_CALL_LIMIT_MS);
  });
  return Promise.race([call, late]).finally(() => clearTimeout(timer));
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
    this.queue = this.queue
      .then(() => limited(call(keeper)))
      .catch(() => false)
      .then((ok) => {
        if (!ok) this.onFailed();
      });
    lastQueue = this.queue;
  }
}
