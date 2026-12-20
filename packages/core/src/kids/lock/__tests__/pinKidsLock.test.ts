// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { EMPTY_RECORD, decodeRecord } from "../kidsLockRecord";
import {
  ARMED_KEY,
  RECORD_KEY,
  keyValueKidsLockStore,
  type KidsLockStore,
} from "../kidsLockStore";
import { PinHasher } from "../pinHasher";
import {
  PinKidsLock,
  kidsLockStateOf,
  type KidsLockEvent,
  type KidsLockStatus,
  type PinCheck,
  type PinChange,
  type PinSetup,
} from "../pinKidsLock";
import {
  FakeClock,
  FakeKv,
  FakePbkdf,
  SESSION_A,
  SESSION_B,
} from "../../../testing/kidsLockFakes";

// Ported from the Fire's PinKidsLockTest.kt (07fbfd66), over the key-value store, a fake clock and a fake PBKDF2; plus the binding
// MUSTs of docs/design/kids-lock-pin-storage.md (5: no hash while locked out, 7: the session id, 6/4a: unknown and unavailable).
// The PINs here are obvious test values.

interface Rig {
  kv: FakeKv;
  clock: FakeClock;
  pbkdf: FakePbkdf;
  events: KidsLockEvent[];
  lock: PinKidsLock;
  relaunch(session?: string): PinKidsLock;
}

function rig(wrap?: (store: KidsLockStore) => KidsLockStore): Rig {
  const kv = new FakeKv();
  const clock = new FakeClock();
  const pbkdf = new FakePbkdf();
  const events: KidsLockEvent[] = [];
  const make = (): PinKidsLock => {
    const store = keyValueKidsLockStore(kv);
    return new PinKidsLock(
      wrap === undefined ? store : wrap(store),
      clock,
      new PinHasher(pbkdf),
      undefined,
      (e) => events.push(e),
    );
  };
  return {
    kv,
    clock,
    pbkdf,
    events,
    lock: make(),
    relaunch: (session) => {
      if (session !== undefined) clock.restart(session);
      return make();
    },
  };
}

const known = async (lock: PinKidsLock) => kidsLockStateOf(await lock.load());
const wrong = async (lock: PinKidsLock, times: number): Promise<PinCheck> => {
  let last: PinCheck = { kind: "ok" };
  for (let i = 0; i < times; i++) last = await lock.verify("0000");
  return last;
};
const ok = { kind: "ok" } as const;
const storedRecord = (kv: FakeKv) => decodeRecord(kv.data.get(RECORD_KEY));

describe("a new lock", () => {
  it("is off at the Kids cap with no PIN", async () => {
    expect(await known((await rigged()).lock)).toEqual({
      enabled: false,
      cap: "kids",
      pinSet: false,
    });
  });
  it("is UNKNOWN, not off, until the stored lock has been read, and every reader then treats it as on", async () => {
    const { lock } = rig();
    expect(lock.status()).toEqual({ kind: "unknown" });
    expect(kidsLockStateOf(lock.status())).toEqual({
      enabled: true,
      cap: "kids",
      pinSet: false,
    });
    await lock.load();
    expect(lock.status().kind).toBe("known");
  });
});
async function rigged(): Promise<Rig> {
  return rig();
}

describe("setting the first PIN", () => {
  it("is four digits and nothing else", async () => {
    const { lock } = rig();
    for (const bad of [
      "",
      "123",
      "12345",
      "12a4",
      "١٢٣٤",
      " 1234",
      "12 4",
      "1234\n",
    ]) {
      expect(await lock.setPin(bad)).toEqual({ kind: "invalid" });
    }
    expect((await known(lock)).pinSet).toBe(false);
    expect(await lock.setPin("0042")).toEqual(ok);
    expect((await known(lock)).pinSet).toBe(true);
  });
  it("is never set over", async () => {
    const { lock } = rig();
    await lock.setPin("1234");
    expect(await lock.setPin("5678")).toEqual({ kind: "alreadySet" });
    expect(await lock.verify("1234")).toEqual(ok);
  });
  it("is kept only as a salted hash, and the marker is written first", async () => {
    const { lock, kv } = rig();
    await lock.setPin("1234");
    const kept = storedRecord(kv)?.pin;
    expect(kept?.salt.length).toBe(16);
    expect(kept?.hash.length).toBe(20);
    for (const text of kv.data.values()) expect(text).not.toContain("1234");
    expect(kv.calls.indexOf(`set ${ARMED_KEY}`)).toBeLessThan(
      kv.calls.indexOf(`set ${RECORD_KEY}`),
    );
    const other = rig();
    await other.lock.setPin("1234");
    expect(storedRecord(other.kv)?.pin?.salt).not.toEqual(kept?.salt);
    expect(storedRecord(other.kv)?.pin?.hash).not.toEqual(kept?.hash);
  });
  it("is unavailable, and changes nothing, when there is no secure random or no digest, or the store fails", async () => {
    for (const fault of [
      "random",
      "derive",
      "digest",
      "marker",
      "record",
    ] as const) {
      const { lock, kv, pbkdf } = rig();
      if (fault === "random") pbkdf.failRandom = true;
      if (fault === "derive") pbkdf.failDerive = true;
      if (fault === "digest") pbkdf.algs = [];
      if (fault === "marker") kv.failing.add(`set ${ARMED_KEY}`);
      if (fault === "record") kv.failing.add(`set ${RECORD_KEY}`);
      expect(await lock.setPin("1234")).toEqual({ kind: "unavailable" });
      kv.failing.clear();
      expect((await known(lock)).pinSet).toBe(false);
      expect(kv.data.size).toBe(0);
    }
  });
});

describe("turning the lock on and off", () => {
  it("turning on needs a PIN set but not entered", async () => {
    const { lock } = rig();
    expect(await lock.enable()).toBe(false);
    expect((await known(lock)).enabled).toBe(false);
    await lock.setPin("1234");
    expect(await lock.enable()).toBe(true);
    expect((await known(lock)).enabled).toBe(true);
    expect(await lock.enable()).toBe(true);
  });
  it("turning off needs the right PIN", async () => {
    const { lock } = rig();
    await lock.setPin("1234");
    await lock.enable();
    expect(await lock.disable("4321")).toEqual({ kind: "wrong", triesLeft: 4 });
    expect((await known(lock)).enabled).toBe(true);
    expect(await lock.disable("1234")).toEqual(ok);
    expect((await known(lock)).enabled).toBe(false);
    expect(await lock.disable("9999")).toEqual(ok);
  });
  it("turning off while already off checks nothing and counts nothing", async () => {
    const { lock, kv } = rig();
    await lock.setPin("1234");
    kv.calls.length = 0;
    expect(await lock.disable("9999")).toEqual(ok);
    expect(kv.calls.filter((c) => c.startsWith("set "))).toEqual([]);
  });
});

describe("forgetting the PIN (the recovery's reset)", () => {
  it("clears the PIN, turns the lock off and keeps the cap, checking no PIN", async () => {
    const r = rig();
    const { lock, kv, events } = r;
    await lock.setPin("1234");
    await lock.enable();
    await lock.setCap("teen", "1234");
    expect(await lock.resetPin()).toBe(true);
    expect(await known(lock)).toEqual({
      enabled: false,
      cap: "teen",
      pinSet: false,
    });
    expect(storedRecord(kv)?.pin).toBeNull();
    expect(events).toContain("PinReset");
    // A new first PIN can be set again.
    expect(await lock.setPin("4321")).toEqual(ok);
    // The marker went with the PIN and came back with the new one: a fresh run reads the lock, it is not unreadable.
    expect(await lock.enable()).toBe(true);
    expect(await known(r.relaunch())).toEqual({
      enabled: true,
      cap: "teen",
      pinSet: true,
    });
  });
  it("ends a lockout and the count, so the new PIN starts clean", async () => {
    const { lock, kv } = rig();
    await lock.setPin("1234");
    await lock.enable();
    await wrong(lock, 5);
    expect((await lock.verify("1234")).kind).toBe("lockedOut");
    expect(await lock.resetPin()).toBe(true);
    const stored = storedRecord(kv);
    expect(stored?.failures).toBe(0);
    expect(stored?.lockedUntilMs).toBe(0);
  });
  it("is false, and reports the failure, when the file cannot be written", async () => {
    const { lock, kv, events } = rig();
    await lock.setPin("1234");
    kv.failing.add("set *");
    expect(await lock.resetPin()).toBe(false);
    expect(events).toContain("StoreFailed");
  });
});

describe("checking a PIN", () => {
  it("with no PIN set (a readable lock) says so and counts nothing", async () => {
    const { lock, kv } = rig();
    expect(await lock.verify("1234")).toEqual({ kind: "noPin" });
    expect(kv.data.size).toBe(0);
  });
  it("a PIN that is not four digits is a wrong PIN and is counted (the Fire counts before isPin), with no hash run", async () => {
    const { lock, kv, pbkdf } = rig();
    await lock.setPin("1234");
    pbkdf.derives.length = 0;
    for (const bad of ["", "123", "12345", "12a4", "١٢٣٤", "1234\n"]) {
      const before = storedRecord(kv)?.failures ?? 0;
      const result = await lock.verify(bad);
      expect(result.kind).toBe(before + 1 === 5 ? "lockedOut" : "wrong");
      expect(storedRecord(kv)?.failures).toBe(before + 1);
      await lock.verify("1234");
    }
    expect(pbkdf.derives.every((d) => d.pin === "1234")).toBe(true);
  });
  it("a right PIN clears the count", async () => {
    const { lock } = rig();
    await lock.setPin("1234");
    await wrong(lock, 4);
    expect(await lock.verify("1234")).toEqual(ok);
    expect(await lock.verify("0000")).toEqual({ kind: "wrong", triesLeft: 4 });
  });
  it("changing the PIN needs the old one", async () => {
    const { lock } = rig();
    expect(await lock.changePin("1234", "5678")).toEqual({ kind: "noPin" });
    await lock.setPin("1234");
    expect(await lock.changePin("1111", "5678")).toEqual({
      kind: "wrong",
      triesLeft: 4,
    });
    expect(await lock.changePin("1234", "56789")).toEqual({ kind: "invalid" });
    expect(await lock.changePin("1234", "5678")).toEqual(ok);
    expect(await lock.verify("5678")).toEqual(ok);
    expect(await lock.verify("1234")).toEqual({ kind: "wrong", triesLeft: 4 });
  });
  it("an invalid new PIN is refused before anything is counted", async () => {
    const { lock, kv } = rig();
    await lock.setPin("1234");
    await lock.changePin("0000", "12");
    expect(storedRecord(kv)?.failures).toBe(0);
  });
});

describe("the cap", () => {
  it("changes freely while off and only with the PIN while on", async () => {
    const { lock } = rig();
    expect(await lock.setCap("teen", null)).toEqual(ok);
    expect((await known(lock)).cap).toBe("teen");
    await lock.setPin("1234");
    await lock.enable();
    expect(await lock.setCap("family", null)).toEqual({ kind: "needsPin" });
    expect(await lock.setCap("family", "9999")).toEqual({
      kind: "wrong",
      triesLeft: 4,
    });
    expect((await known(lock)).cap).toBe("teen");
    expect(await lock.setCap("family", "1234")).toEqual(ok);
    expect((await known(lock)).cap).toBe("family");
  });
  it("a cap that is none of the three changes nothing", async () => {
    const { lock, kv } = rig();
    for (const cap of ["adult", "KIDS", "", "__proto__", 0, null]) {
      expect(await lock.setCap(cap as never, null)).toEqual({
        kind: "unavailable",
      });
    }
    expect(kv.data.size).toBe(0);
  });
});

describe("the lockout", () => {
  it("five wrong PINs lock out for 30 seconds, the right one too", async () => {
    const { lock, clock } = rig();
    await lock.setPin("1234");
    expect(await wrong(lock, 4)).toEqual({ kind: "wrong", triesLeft: 1 });
    expect(await lock.verify("0000")).toEqual({
      kind: "lockedOut",
      remainingMs: 30_000,
    });
    clock.advance(10_000);
    expect(await lock.verify("1234")).toEqual({
      kind: "lockedOut",
      remainingMs: 20_000,
    });
    clock.advance(20_000);
    expect(await lock.verify("1234")).toEqual(ok);
  });
  it("MUST 5: a right PIN during a lockout is lockedOut with NO hash run and the count untouched", async () => {
    const { lock, kv, pbkdf } = rig();
    await lock.setPin("1234");
    await wrong(lock, 5);
    const before = kv.data.get(RECORD_KEY);
    pbkdf.derives.length = 0;
    pbkdf.failDerive = true;
    kv.calls.length = 0;
    for (let i = 0; i < 20; i++)
      expect((await lock.verify(i % 2 === 0 ? "1234" : "0000")).kind).toBe(
        "lockedOut",
      );
    expect(pbkdf.derives).toEqual([]);
    expect(kv.data.get(RECORD_KEY)).toBe(before);
    expect(kv.calls.filter((c) => !c.startsWith("get "))).toEqual([]);
    expect(storedRecord(kv)?.failures).toBe(5);
  });
  it("doubles for each five more wrong PINs, up to an hour", async () => {
    const { lock, clock } = rig();
    await lock.setPin("1234");
    const seen: number[] = [];
    for (let i = 0; i < 10; i++) {
      const locked = await wrong(lock, 5);
      if (locked.kind !== "lockedOut") throw new Error("not locked out");
      seen.push(locked.remainingMs);
      clock.advance(locked.remainingMs);
    }
    expect(seen).toEqual(
      [30, 60, 120, 240, 480, 960, 1920, 3600, 3600, 3600].map((s) => s * 1000),
    );
  });
  it("the count and the lockout are kept by the store, not the lock object (a new lock object, the same run)", async () => {
    const r = rig();
    await r.lock.setPin("1234");
    await wrong(r.lock, 3);
    const again = r.relaunch();
    expect(await again.verify("0000")).toEqual({ kind: "wrong", triesLeft: 1 });
    expect(await again.verify("0000")).toEqual({
      kind: "lockedOut",
      remainingMs: 30_000,
    });
    r.clock.advance(5_000);
    expect(await r.relaunch().verify("1234")).toEqual({
      kind: "lockedOut",
      remainingMs: 25_000,
    });
  });
  it("a clock set back starts the lockout again rather than ending it", async () => {
    const { lock, clock } = rig();
    await lock.setPin("1234");
    await wrong(lock, 5);
    clock.jump(-3_600_000);
    expect(await lock.verify("1234")).toEqual({
      kind: "lockedOut",
      remainingMs: 30_000,
    });
    clock.advance(29_000);
    expect(await lock.verify("1234")).toEqual({
      kind: "lockedOut",
      remainingMs: 1_000,
    });
    clock.advance(1_000);
    expect(await lock.verify("1234")).toEqual(ok);
  });
  it("a clock set forward does not end a lockout within the same run", async () => {
    const { lock, clock } = rig();
    await lock.setPin("1234");
    await wrong(lock, 5);
    clock.jump(3_600_000);
    expect(await lock.verify("1234")).toEqual({
      kind: "lockedOut",
      remainingMs: 30_000,
    });
    clock.advance(10_000);
    expect(await lock.verify("1234")).toEqual({
      kind: "lockedOut",
      remainingMs: 20_000,
    });
    clock.advance(20_000);
    expect(await lock.verify("1234")).toEqual(ok);
  });
  it("MUST 7: a lockout read by another app run restarts from now with its whole length, and is saved so", async () => {
    const r = rig();
    await r.lock.setPin("1234");
    await wrong(r.lock, 5);
    r.clock.advance(10_000);
    const next = r.relaunch(SESSION_B);
    expect(await next.verify("1234")).toEqual({
      kind: "lockedOut",
      remainingMs: 30_000,
    });
    expect(storedRecord(r.kv)?.lockedSession).toBe(SESSION_B);
    r.clock.advance(12_000);
    expect(await next.verify("1234")).toEqual({
      kind: "lockedOut",
      remainingMs: 18_000,
    });
    r.clock.advance(18_000);
    expect(await next.verify("1234")).toEqual(ok);
  });
  it("MUST 7: restarting the app never shortens a lockout, even with the clock set forward past its end", async () => {
    const r = rig();
    await r.lock.setPin("1234");
    await wrong(r.lock, 5);
    r.clock.jump(86_400_000);
    expect(await r.relaunch(SESSION_B).verify("1234")).toEqual({
      kind: "lockedOut",
      remainingMs: 30_000,
    });
  });
  it("MUST 7: a monotonic reading that went back inside one run is read as another run", async () => {
    const { lock, clock } = rig();
    await lock.setPin("1234");
    await wrong(lock, 5);
    clock.mono = 10;
    expect(await lock.verify("1234")).toEqual({
      kind: "lockedOut",
      remainingMs: 30_000,
    });
  });
  it("the wall clock is an epoch reading, so a time-zone change cannot matter (the lock reads no zone)", async () => {
    const { lock, clock } = rig();
    await lock.setPin("1234");
    await wrong(lock, 5);
    const zone = process.env.TZ;
    process.env.TZ = "Pacific/Kiritimati";
    try {
      clock.advance(10_000);
      expect(await lock.verify("1234")).toEqual({
        kind: "lockedOut",
        remainingMs: 20_000,
      });
    } finally {
      if (zone === undefined) delete process.env.TZ;
      else process.env.TZ = zone;
    }
  });
  it("a lockout restarted from now is saved before the answer", async () => {
    const r = rig();
    await r.lock.setPin("1234");
    await wrong(r.lock, 5);
    r.clock.jump(-1_000);
    r.kv.failing.add(`set ${RECORD_KEY}`);
    expect(await r.lock.verify("1234")).toEqual({ kind: "unavailable" });
  });
  it("a clock reading that is not a whole non-negative number checks nothing", async () => {
    const { lock, clock, pbkdf, kv } = rig();
    await lock.setPin("1234");
    const before = kv.data.get(RECORD_KEY);
    pbkdf.derives.length = 0;
    for (const set of [
      () => (clock.wall = NaN),
      () => (clock.wall = -5),
      () => (clock.wall = 1.5),
      () => (clock.wall = 0),
    ]) {
      const saved = clock.wall;
      set();
      expect(await lock.verify("1234")).toEqual({ kind: "unavailable" });
      clock.wall = saved;
    }
    clock.mono = NaN;
    expect(await lock.verify("1234")).toEqual({ kind: "unavailable" });
    clock.mono = 5_000;
    clock.sessionId = "not a session";
    expect(await lock.verify("1234")).toEqual({ kind: "unavailable" });
    clock.sessionId = SESSION_A;
    expect(pbkdf.derives).toEqual([]);
    expect(kv.data.get(RECORD_KEY)).toBe(before);
  });
});

describe("an ended lockout and a shared count", () => {
  it("an ended lockout is cleared in the run that sees it end (the count stays), so a later run does not restart it", async () => {
    const r = rig();
    await r.lock.setPin("1234");
    await wrong(r.lock, 5);
    r.clock.advance(30_000);
    expect(await r.lock.verify("0000")).toEqual({
      kind: "wrong",
      triesLeft: 4,
    });
    const kept = storedRecord(r.kv);
    expect(kept).toMatchObject({
      failures: 6,
      lockedAtMs: 0,
      lockedUntilMs: 0,
      lockedAtElapsedMs: 0,
      lockedSession: "",
    });
    expect(await r.relaunch(SESSION_B).verify("1234")).toEqual(ok);
  });
  it("an unfinished lockout is not cleared, and one a later run finds is still restarted (MUST 7)", async () => {
    const r = rig();
    await r.lock.setPin("1234");
    await wrong(r.lock, 5);
    r.clock.advance(10_000);
    await r.lock.verify("1234");
    expect(storedRecord(r.kv)?.lockedUntilMs).toBeGreaterThan(0);
    expect(await r.relaunch(SESSION_B).verify("1234")).toEqual({
      kind: "lockedOut",
      remainingMs: 30_000,
    });
  });
  it("two lock objects over one store lose no attempt: the count is worked out from the record the write sees", async () => {
    const kv = new FakeKv();
    const clock = new FakeClock();
    const pbkdf = new FakePbkdf();
    const store = keyValueKidsLockStore(kv);
    const a = new PinKidsLock(store, clock, new PinHasher(pbkdf));
    const b = new PinKidsLock(store, clock, new PinHasher(pbkdf));
    await a.setPin("1234");
    await Promise.all([
      a.verify("0000"),
      b.verify("0000"),
      a.verify("0000"),
      b.verify("0000"),
    ]);
    expect(storedRecord(kv)?.failures).toBe(4);
  });
});

describe("a decision is applied only to the lockout it was made about", () => {
  // A store that lets another writer change the lockout between the lock's read and its write.
  const racing = (): { r: Rig; arm: () => void } => {
    let inject = false;
    const r = rig((store) => ({
      read: () => store.read(),
      update: async (change) => {
        if (inject) {
          inject = false;
          await store.update((x) => ({
            ...x,
            lockedUntilMs: x.lockedUntilMs + 1_000,
          }));
        }
        return store.update(change);
      },
    }));
    return { r, arm: () => (inject = true) };
  };
  it("an ended lockout is not zeroed when the record changed under the decision", async () => {
    const { r, arm } = racing();
    await r.lock.setPin("1234");
    await wrong(r.lock, 5);
    r.clock.advance(30_000);
    arm();
    expect(await r.lock.verify("0000")).toEqual({
      kind: "wrong",
      triesLeft: 4,
    });
    expect(storedRecord(r.kv)).toMatchObject({
      failures: 6,
      lockedSession: SESSION_A,
    });
    expect(storedRecord(r.kv)?.lockedUntilMs).toBeGreaterThan(
      r.clock.wall - 30_000,
    );
  });
  it("a restart from now is not written over a record that changed under the decision", async () => {
    const { r, arm } = racing();
    await r.lock.setPin("1234");
    await wrong(r.lock, 5);
    const until = storedRecord(r.kv)?.lockedUntilMs ?? 0;
    const next = r.relaunch(SESSION_B);
    arm();
    expect(await next.verify("1234")).toEqual({
      kind: "lockedOut",
      remainingMs: 30_000,
    });
    expect(storedRecord(r.kv)).toMatchObject({
      lockedSession: SESSION_A,
      lockedUntilMs: until + 1_000,
    });
  });
});

describe("count before check", () => {
  it("an attempt is counted on disk before the PIN is checked, then cleared by a right one", async () => {
    const counted: number[] = [];
    const r = rig((store) => ({
      read: () => store.read(),
      update: async (change) => {
        const next = await store.update(change);
        counted.push(next.failures);
        return next;
      },
    }));
    await r.lock.setPin("1234");
    counted.length = 0;
    await r.lock.verify("1234");
    expect(counted).toEqual([1, 0]);
  });
  it("the count is on disk when the hash runs (stopping the app mid-check wins no free try)", async () => {
    const r = rig();
    await r.lock.setPin("1234");
    let seen = -1;
    const derive = r.pbkdf.derive.bind(r.pbkdf);
    r.pbkdf.derive = (...args) => {
      seen = storedRecord(r.kv)?.failures ?? -1;
      return derive(...args);
    };
    await r.lock.verify("0000");
    expect(seen).toBe(1);
  });
  it("a platform that fails during the check leaves the attempt counted and answers unavailable", async () => {
    const r = rig();
    await r.lock.setPin("1234");
    r.pbkdf.failDerive = true;
    expect(await r.lock.verify("1234")).toEqual({ kind: "unavailable" });
    expect(storedRecord(r.kv)?.failures).toBe(1);
  });
  it("a store that cannot be written checks nothing", async () => {
    const r = rig();
    await r.lock.setPin("1234");
    await r.lock.enable();
    r.pbkdf.derives.length = 0;
    r.kv.failing.add(`set ${RECORD_KEY}`);
    expect(await r.lock.disable("1234")).toEqual({ kind: "unavailable" });
    expect(await r.lock.verify("1234")).toEqual({ kind: "unavailable" });
    expect(await r.lock.changePin("1234", "5678")).toEqual({
      kind: "unavailable",
    });
    expect(r.pbkdf.derives).toEqual([]);
    r.kv.failing.clear();
    expect((await known(r.lock)).enabled).toBe(true);
    expect(storedRecord(r.kv)?.failures).toBe(0);
  });
});

describe("a lock that cannot be read fails closed", () => {
  const damaged: [string, (kv: FakeKv) => void][] = [
    ["a marker and no record", (kv) => kv.data.set(ARMED_KEY, "1")],
    ["a record that does not decode", (kv) => kv.data.set(RECORD_KEY, "{")],
    ["a read error on the record", (kv) => kv.failing.add(`get ${RECORD_KEY}`)],
    ["a read error on the marker", (kv) => kv.failing.add(`get ${ARMED_KEY}`)],
  ];
  for (const [label, damage] of damaged) {
    it(`${label}: on, narrowest, no PIN, nothing can turn it off or be set over it`, async () => {
      const r = rig();
      damage(r.kv);
      expect(await known(r.lock)).toEqual({
        enabled: true,
        cap: "kids",
        pinSet: false,
      });
      expect(await r.lock.disable("1234")).toEqual({ kind: "unavailable" });
      expect(await r.lock.setPin("1234")).toEqual({ kind: "alreadySet" });
      expect(await r.lock.disable("1234")).toEqual({ kind: "unavailable" });
      expect(await r.lock.verify("1234")).toEqual({ kind: "unavailable" });
      expect(await r.lock.changePin("1234", "5678")).toEqual({
        kind: "unavailable",
      });
      expect(await r.lock.setCap("teen", "1234")).toEqual({
        kind: "unavailable",
      });
      expect(await r.lock.enable()).toBe(false);
      expect(kidsLockStateOf(r.lock.status())).toEqual({
        enabled: true,
        cap: "kids",
        pinSet: false,
      });
      expect(r.pbkdf.derives).toEqual([]);
      expect(r.kv.calls.filter((c) => !c.startsWith("get "))).toEqual([]);
    });
  }
  it("an inconsistent record with the marker present is unreadable too", async () => {
    const r = rig();
    await r.lock.setPin("1234");
    await r.lock.enable();
    const record = JSON.parse(r.kv.data.get(RECORD_KEY) ?? "{}") as Record<
      string,
      unknown
    >;
    r.kv.data.set(RECORD_KEY, JSON.stringify({ ...record, pin: null }));
    expect(await known(r.relaunch())).toEqual({
      enabled: true,
      cap: "kids",
      pinSet: false,
    });
  });
});

describe("the state, the results and the events never show the PIN", () => {
  it("shows no digit of it anywhere", async () => {
    const r = rig();
    await r.lock.setPin("8642");
    await r.lock.enable();
    const seen: unknown[] = [];
    r.lock.subscribe((s) => seen.push(s));
    seen.push(
      await r.lock.verify("8641"),
      await r.lock.verify("8642"),
      await r.lock.changePin("8642", "8643"),
      r.events,
      [...r.kv.data.values()],
      r.lock.status(),
    );
    for (const shown of seen) expect(JSON.stringify(shown)).not.toMatch(/864/);
    expect(r.events).toEqual(
      expect.arrayContaining(["PinSet", "Enabled", "WrongPin", "PinChanged"]),
    );
    expect(r.events.every((e) => /^[A-Za-z]+$/.test(e))).toBe(true);
  });
  it("keeps the PIN in no field of the lock object", async () => {
    const r = rig();
    await r.lock.setPin("8642");
    await r.lock.verify("8642");
    r.pbkdf.derives.length = 0; // the fake platform logs what it is asked; the lock must not
    expect(
      JSON.stringify(
        Object.values(r.lock as unknown as Record<string, unknown>),
        (_k, v: unknown) => (typeof v === "function" ? undefined : v),
      ),
    ).not.toMatch(/8642/);
  });
});

describe("turns and subscribers", () => {
  it("two PIN entries at once take turns: the count never races", async () => {
    const r = rig();
    await r.lock.setPin("1234");
    const results = await Promise.all([
      r.lock.verify("0000"),
      r.lock.verify("0000"),
      r.lock.verify("0000"),
      r.lock.verify("0000"),
      r.lock.verify("0000"),
    ]);
    expect(
      results.map((x) => (x.kind === "wrong" ? x.triesLeft : x.kind)),
    ).toEqual([4, 3, 2, 1, "lockedOut"]);
    expect(storedRecord(r.kv)?.failures).toBe(5);
  });
  it("a call that fails does not stop the ones queued behind it", async () => {
    const r = rig();
    await r.lock.setPin("1234");
    r.pbkdf.failDerive = true;
    expect(await r.lock.verify("1234")).toEqual({ kind: "unavailable" });
    r.pbkdf.failDerive = false;
    expect(await r.lock.verify("1234")).toEqual(ok);
  });
  it("tells a subscriber each change of the state once, and a subscriber that throws stops nothing", async () => {
    const r = rig();
    const seen: KidsLockStatus[] = [];
    const stop = r.lock.subscribe((s) => seen.push(s));
    r.lock.subscribe(() => {
      throw new Error("listener fault");
    });
    await r.lock.load();
    await r.lock.setPin("1234");
    await r.lock.verify("0000");
    await r.lock.enable();
    expect(
      seen.map((s) =>
        s.kind === "known" ? `${s.state.enabled}/${s.state.pinSet}` : s.kind,
      ),
    ).toEqual(
      ["known", "known", "known"].map(
        (_, i) => ["false/false", "false/true", "true/true"][i]!,
      ),
    );
    stop();
    await r.lock.disable("1234");
    expect(seen.length).toBe(3);
    expect(EMPTY_RECORD.pin).toBeNull();
  });
});

// The compiler is the test for exhaustive handling (MUST 4a.4): a result added later breaks these switches.
describe("every result is handled by an exhaustive switch", () => {
  const never = (value: never): never => {
    throw new Error(`unhandled ${JSON.stringify(value)}`);
  };
  it("compiles with a never default for each narrow type, and unavailable is not ok", () => {
    const check = (r: PinCheck): boolean => {
      switch (r.kind) {
        case "ok":
          return true;
        case "wrong":
        case "lockedOut":
        case "noPin":
        case "unavailable":
          return false;
        default:
          return never(r);
      }
    };
    const change = (r: PinChange): string =>
      r.kind === "invalid" ? "invalid" : String(check(r));
    const setup = (r: PinSetup): boolean => {
      switch (r.kind) {
        case "ok":
          return true;
        case "invalid":
        case "alreadySet":
        case "unavailable":
          return false;
        default:
          return never(r);
      }
    };
    expect(check({ kind: "unavailable" })).toBe(false);
    expect(change({ kind: "invalid" })).toBe("invalid");
    expect(setup({ kind: "unavailable" })).toBe(false);
  });
});

describe("kidsLockStateOf", () => {
  it("is the narrowest lock for anything but a known status holding a state: unknown, a known with no state, a damaged status", () => {
    const narrowest = { enabled: true, cap: "kids", pinSet: false };
    expect(kidsLockStateOf({ kind: "unknown" })).toEqual(narrowest);
    for (const damaged of [
      { kind: "known", state: null },
      { kind: "known" },
      { kind: "known", state: "on" },
      null,
      undefined,
      "known",
    ]) {
      const state = kidsLockStateOf(damaged as never);
      expect(state).not.toBeNull();
      expect(state).toEqual(narrowest);
    }
  });

  it("is the known state itself", () => {
    const state = { enabled: false, cap: "teen", pinSet: true } as const;
    expect(kidsLockStateOf({ kind: "known", state })).toBe(state);
  });
});

describe("a cap asked with no PIN while the lock is on", () => {
  it("is needsPin: not counted, no hash, no write, and no lockout however many times", async () => {
    const r = rig();
    await r.lock.setPin("1234");
    await r.lock.enable();
    const hashes = r.pbkdf.derives.length;
    const kvCalls = r.kv.calls.length;
    for (let i = 0; i < 20; i++) {
      expect(await r.lock.setCap("teen", null)).toEqual({ kind: "needsPin" });
    }
    expect(r.pbkdf.derives.length).toBe(hashes);
    expect(r.kv.calls.slice(kvCalls).every((c) => c.startsWith("get"))).toBe(
      true,
    );
    // No count was made: the first wrong PIN has all its tries but one.
    expect(await r.lock.verify("0000")).toEqual({
      kind: "wrong",
      triesLeft: 4,
    });
    expect((await known(r.lock)).cap).toBe("kids");
  });

  it("is needsPin for a lock that cannot be read too (it is on), and still changes nothing", async () => {
    const r = rig();
    await r.lock.setPin("1234");
    const hashes = r.pbkdf.derives.length;
    const sets = () => r.kv.calls.filter((c) => c.startsWith("set ")).length;
    const written = sets();
    r.kv.failing.add("get *");
    expect(await r.lock.setCap("teen", null)).toEqual({ kind: "needsPin" });
    expect(r.pbkdf.derives.length).toBe(hashes);
    expect(sets()).toBe(written);
  });

  it("a PIN-less cap while the mode is off still changes at once", async () => {
    const r = rig();
    expect(await r.lock.setCap("teen", null)).toEqual(ok);
  });

  it("the sequence from the bug: enable queued, then a cap key with no PIN, runs in order and the cap key is not counted", async () => {
    const r = rig();
    await r.lock.setPin("1234");
    const enabling = r.lock.enable();
    const cap = r.lock.setCap("teen", null);
    expect(await enabling).toBe(true);
    expect(await cap).toEqual({ kind: "needsPin" });
    expect(await r.lock.verify("0000")).toEqual({
      kind: "wrong",
      triesLeft: 4,
    });
  });
});
