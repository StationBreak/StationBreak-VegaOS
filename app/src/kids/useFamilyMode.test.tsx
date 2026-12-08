// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React from "react";
import { act, create } from "react-test-renderer";
import {
  PinHasher,
  PinKidsLock,
  keyValueKidsLockStore,
  type KidsLock,
  type KidsLockStatus,
} from "@stationbreak/core";
import {
  FakeClock,
  FakeKv,
  FakePbkdf,
} from "@stationbreak/core/src/testing/kidsLockFakes";
import {
  CAP_FAILED,
  TURN_ON_FAILED,
  familyViewOf,
  useFamilyMode,
  type FamilyMode,
} from "./useFamilyMode";

// Family Mode's rows and pad wired to the lock: the view is never absent, and the handler reads the lock again when it answers.

const known = (
  over: Partial<{
    enabled: boolean;
    pinSet: boolean;
    cap: "kids" | "family" | "teen";
    offAir: boolean;
  }> = {},
): KidsLockStatus => ({
  kind: "known",
  state: { enabled: false, pinSet: true, cap: "kids", ...over },
});

function setup(initial: KidsLockStatus) {
  let current = initial;
  const lock = {
    status: () => current,
    enable: jest.fn(() => Promise.resolve(true)),
    setCap: jest.fn(() => Promise.resolve({ kind: "ok" })),
  } as unknown as KidsLock & {
    enable: jest.Mock;
    setCap: jest.Mock;
  };
  let mode!: FamilyMode;
  const Probe = ({ status }: { status: KidsLockStatus }) => {
    mode = useFamilyMode(lock, status);
    return null;
  };
  let tree!: ReturnType<typeof create>;
  act(() => {
    tree = create(<Probe status={current} />);
  });
  return {
    lock,
    mode: () => mode,
    // The lock changes under the screen WITHOUT the hook being re-rendered: the handler must read it as it is when it answers.
    changeSilently: (next: KidsLockStatus) => {
      current = next;
    },
    rerender: (next: KidsLockStatus) => {
      current = next;
      act(() => tree.update(<Probe status={next} />));
    },
  };
}

describe("the view", () => {
  it("is never absent: unread is a view of the narrowest lock, known is the stored state", () => {
    expect(familyViewOf({ kind: "unknown" })).toEqual({
      known: false,
      enabled: true,
      pinSet: false,
      cap: "kids",
    });
    expect(familyViewOf(known({ enabled: true, cap: "teen" }))).toMatchObject({
      known: true,
      enabled: true,
      pinSet: true,
      cap: "teen",
    });
    expect(familyViewOf(known({ offAir: true })).offAir).toBe(true);
  });

  it("the hook always hands the sheet a view", () => {
    const s = setup({ kind: "unknown" });
    expect(s.mode().family).toBeDefined();
    expect(s.mode().family.known).toBe(false);
    s.rerender(known());
    expect(s.mode().family.known).toBe(true);
  });
});

describe("what the sheet's keys ask", () => {
  it("turn on enables the lock", () => {
    const s = setup(known());
    act(() => s.mode().onFamily({ kind: "turnOn" }));
    expect(s.lock.enable).toHaveBeenCalledTimes(1);
  });

  it("a PIN job opens the pad for it, and one pad at a time", () => {
    const s = setup(known());
    act(() => s.mode().onFamily({ kind: "pin", purpose: "turnOff" }));
    expect(s.mode().pinPad.request).toEqual({ purpose: "turnOff", cap: null });
    act(() => s.mode().onFamily({ kind: "pin", purpose: "change" }));
    expect(s.mode().pinPad.request?.purpose).toBe("turnOff");
    act(() => s.mode().pinPad.onClose());
    expect(s.mode().pinPad.request).toBeNull();
  });

  it("a cap with the mode off changes at once with no PIN", () => {
    const s = setup(known());
    act(() => s.mode().onFamily({ kind: "cap", cap: "family" }));
    expect(s.lock.setCap).toHaveBeenCalledWith("family", null);
    expect(s.mode().pinPad.request).toBeNull();
  });

  it("a cap asked with the mode off, when the mode has turned on by the time it is answered, goes to the PIN pad and never to the lock with no PIN", () => {
    const s = setup(known());
    // The hook's own status is still the old one (nothing re-rendered): the handler reads the lock itself.
    s.changeSilently(known({ enabled: true }));
    act(() => s.mode().onFamily({ kind: "cap", cap: "teen" }));
    expect(s.lock.setCap).not.toHaveBeenCalled();
    expect(s.mode().pinPad.request).toEqual({ purpose: "cap", cap: "teen" });
  });

  it("a cap asked while the lock is unread goes to the PIN pad", () => {
    const s = setup(known());
    s.changeSilently({ kind: "unknown" });
    act(() => s.mode().onFamily({ kind: "cap", cap: "teen" }));
    expect(s.lock.setCap).not.toHaveBeenCalled();
    expect(s.mode().pinPad.request?.purpose).toBe("cap");
  });

  it("a cap with the mode on opens the cap pad for the cap asked", () => {
    const s = setup(known({ enabled: true }));
    act(() => s.mode().onFamily({ kind: "capWithPin", cap: "family" }));
    expect(s.mode().pinPad.request).toEqual({ purpose: "cap", cap: "family" });
    expect(s.lock.setCap).not.toHaveBeenCalled();
  });
});

// The real lock over the core's fakes, so `enable` really is a queued turn that lands LATER than the key press that asked for it.
describe("the sequence turn on, then a cap key before it lands", () => {
  const realLock = () => {
    const kv = new FakeKv();
    const pbkdf = new FakePbkdf();
    const lock = new PinKidsLock(
      keyValueKidsLockStore(kv),
      new FakeClock(),
      new PinHasher(pbkdf),
    );
    return { lock, kv, pbkdf };
  };
  const probe = (lock: KidsLock, notify: (t: string) => void) => {
    let mode!: FamilyMode;
    const Probe = ({ status }: { status: KidsLockStatus }) => {
      mode = useFamilyMode(lock, status, notify);
      return null;
    };
    let tree!: ReturnType<typeof create>;
    act(() => {
      tree = create(<Probe status={lock.status()} />);
    });
    return {
      mode: () => mode,
      refresh: () => act(() => tree.update(<Probe status={lock.status()} />)),
    };
  };

  it("the cap key is not counted as a wrong PIN, opens the cap pad, and the first wrong PIN still has all its tries but one", async () => {
    const { lock, pbkdf } = realLock();
    await lock.load();
    await lock.setPin("1234");
    const notify = jest.fn();
    const p = probe(lock, notify);
    // Still off as far as the published status goes: the enable below has not landed.
    expect(lock.status()).toMatchObject({
      kind: "known",
      state: { enabled: false },
    });
    const hashes = pbkdf.derives.length;
    await act(async () => {
      p.mode().onFamily({ kind: "turnOn" });
      p.mode().onFamily({ kind: "cap", cap: "teen" });
      // Let the queued turns run.
      await new Promise((r) => setTimeout(r, 0));
      await new Promise((r) => setTimeout(r, 0));
    });
    p.refresh();
    expect(lock.status()).toMatchObject({
      kind: "known",
      state: { enabled: true, cap: "kids" },
    });
    expect(p.mode().pinPad.request).toEqual({ purpose: "cap", cap: "teen" });
    // Nothing was hashed for the cap key, and nothing was counted.
    expect(pbkdf.derives.length).toBe(hashes);
    expect(await lock.verify("0000")).toEqual({ kind: "wrong", triesLeft: 4 });
    expect(notify).not.toHaveBeenCalled();
  });

  it("a turn on that does not take is said, not taken for success", async () => {
    const { lock } = realLock();
    await lock.load();
    // No PIN set: enable answers false.
    const notify = jest.fn();
    const p = probe(lock, notify);
    await act(async () => {
      p.mode().onFamily({ kind: "turnOn" });
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(notify).toHaveBeenCalledWith(TURN_ON_FAILED);
  });

  it("a cap key that fails (a lock that cannot save) is said", async () => {
    const { lock, kv } = realLock();
    await lock.load();
    kv.failing.add("set *");
    const notify = jest.fn();
    const p = probe(lock, notify);
    await act(async () => {
      p.mode().onFamily({ kind: "cap", cap: "teen" });
      await new Promise((r) => setTimeout(r, 0));
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(notify).toHaveBeenCalledWith(CAP_FAILED);
  });
});
