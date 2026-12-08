// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React from "react";
import { act, create } from "react-test-renderer";
import type { KidsLock, KidsLockStatus } from "@stationbreak/core";
import { useKidsLockStatus } from "./useKidsLockStatus";

const off: KidsLockStatus = {
  kind: "known",
  state: { enabled: false, cap: "kids", pinSet: true },
};
const on: KidsLockStatus = {
  kind: "known",
  state: { enabled: true, cap: "teen", pinSet: true },
};

function setup(load: () => Promise<KidsLockStatus>) {
  let current: KidsLockStatus = { kind: "unknown" };
  const listeners = new Set<(s: KidsLockStatus) => void>();
  const lock = {
    status: () => current,
    load,
    subscribe: (l: (s: KidsLockStatus) => void) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  } as unknown as KidsLock;
  let seen: KidsLockStatus = current;
  const Probe = () => {
    seen = useKidsLockStatus(lock);
    return null;
  };
  let tree!: ReturnType<typeof create>;
  act(() => {
    tree = create(<Probe />);
  });
  return {
    seen: () => seen,
    publish: (next: KidsLockStatus) => {
      current = next;
      for (const l of listeners) l(next);
    },
    tree,
  };
}

describe("useKidsLockStatus", () => {
  it("starts unknown and follows the lock", async () => {
    let resolve: (s: KidsLockStatus) => void = () => undefined;
    const s = setup(() => new Promise((r) => (resolve = r)));
    expect(s.seen().kind).toBe("unknown");
    await act(async () => {
      s.publish(off);
      resolve(off);
    });
    expect(s.seen()).toBe(off);
  });

  it("a change published after the read began is never overwritten by the older value the read resolved with", async () => {
    let resolve: (s: KidsLockStatus) => void = () => undefined;
    const s = setup(() => new Promise((r) => (resolve = r)));
    await act(async () => {
      // The lock turns on (published), and only then does the read resolve, with the value it read before.
      s.publish(on);
      resolve(off);
    });
    expect(s.seen()).toBe(on);
  });

  it("a read that fails leaves the status unknown (the narrowest lock to every reader)", async () => {
    const s = setup(() => Promise.reject(new Error("synthetic")));
    await act(async () => undefined);
    expect(s.seen().kind).toBe("unknown");
  });
});
