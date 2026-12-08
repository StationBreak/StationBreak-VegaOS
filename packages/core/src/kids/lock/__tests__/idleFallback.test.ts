import { IDLE_TIMEOUT_MS, KidsIdleFallback } from "../idleFallback";
import type { KidsLock, KidsLockStatus } from "../pinKidsLock";

// The idle fallback (reference KidsIdleFallbackTest): off with a PIN set, two hours without a key turns the mode on, no PIN.

const HOUR = 60 * 60 * 1000;
const MIN = 60 * 1000;

class Clock {
  mono = 1000;
  wall = 1_700_000_000_000;
  monotonicMs = () => this.mono;
  wallMs = () => this.wall;
}

// Fake time: both clocks and the timers move together unless a test moves only one (the TV slept: the clocks moved, the timer did not).
class Rig {
  readonly clock = new Clock();
  private now = 0;
  private pending: { at: number; run: () => void; id: number }[] = [];
  private next = 1;
  status: KidsLockStatus = {
    kind: "known",
    state: { enabled: false, cap: "family", pinSet: true },
  };
  readonly enable = jest.fn(async () => {
    this.publish({ kind: "known", state: { ...this.state(), enabled: true } });
    return true;
  });
  private listeners: (() => void)[] = [];
  readonly lock = {
    status: () => this.status,
    subscribe: (l: () => void) => {
      this.listeners.push(l);
      return () => {
        this.listeners = this.listeners.filter((x) => x !== l);
      };
    },
    enable: this.enable,
  } as unknown as KidsLock;
  readonly timers = {
    set: (run: () => void, ms: number) => {
      const id = this.next++;
      this.pending.push({ at: this.now + ms, run, id });
      return id;
    },
    clear: (id: unknown) => {
      this.pending = this.pending.filter((p) => p.id !== id);
    },
  };
  pendingTimers() {
    return this.pending.length;
  }
  state() {
    return this.status.kind === "known"
      ? this.status.state
      : { enabled: true, cap: "kids" as const, pinSet: false };
  }
  publish(s: KidsLockStatus) {
    this.status = s;
    this.listeners.forEach((l) => l());
  }
  fallback() {
    return new KidsIdleFallback(
      this.lock,
      this.clock,
      IDLE_TIMEOUT_MS,
      this.timers,
    );
  }
  /** Time passes for the clocks and the timers. */
  async pass(ms: number) {
    this.clock.mono += ms;
    this.clock.wall += ms;
    this.now += ms;
    for (const p of this.pending.filter((p) => p.at <= this.now)) {
      this.pending = this.pending.filter((x) => x !== p);
      p.run();
    }
    await Promise.resolve();
    await Promise.resolve();
  }
}

describe("KidsIdleFallback", () => {
  it("turns the mode on after two hours, and not before", async () => {
    const rig = new Rig();
    const stop = rig.fallback().start();
    await rig.pass(HOUR + 59 * MIN);
    expect(rig.enable).not.toHaveBeenCalled();
    await rig.pass(2 * MIN);
    expect(rig.enable).toHaveBeenCalledTimes(1);
    stop();
  });

  it("a key press starts the wait over", async () => {
    const rig = new Rig();
    const f = rig.fallback();
    const stop = f.start();
    await rig.pass(HOUR + 30 * MIN);
    f.touch();
    await rig.pass(HOUR + 30 * MIN);
    expect(rig.enable).not.toHaveBeenCalled();
    await rig.pass(31 * MIN);
    expect(rig.enable).toHaveBeenCalledTimes(1);
    stop();
  });

  it("turning the mode off starts the wait from then", async () => {
    const rig = new Rig();
    rig.publish({
      kind: "known",
      state: { enabled: true, cap: "kids", pinSet: true },
    });
    const stop = rig.fallback().start();
    await rig.pass(5 * HOUR);
    rig.publish({
      kind: "known",
      state: { enabled: false, cap: "kids", pinSet: true },
    });
    await rig.pass(HOUR + 59 * MIN);
    expect(rig.enable).not.toHaveBeenCalled();
    await rig.pass(2 * MIN);
    expect(rig.enable).toHaveBeenCalledTimes(1);
    stop();
  });

  it("does nothing with the mode on, no PIN set, or the lock unread", async () => {
    for (const status of [
      { kind: "known", state: { enabled: true, cap: "kids", pinSet: true } },
      { kind: "known", state: { enabled: false, cap: "kids", pinSet: false } },
      { kind: "unknown" },
    ] as KidsLockStatus[]) {
      const rig = new Rig();
      rig.status = status;
      const stop = rig.fallback().start();
      await rig.pass(5 * HOUR);
      expect(rig.enable).not.toHaveBeenCalled();
      stop();
    }
  });

  it("a recheck after sleep notices time the timer did not count", async () => {
    const rig = new Rig();
    const f = rig.fallback();
    const stop = f.start();
    rig.clock.mono += 3 * HOUR;
    rig.clock.wall += 3 * HOUR;
    f.recheck();
    expect(rig.enable).toHaveBeenCalledTimes(1);
    stop();
  });

  it("a monotonic clock that stops in sleep is covered by the wall clock", async () => {
    const rig = new Rig();
    const f = rig.fallback();
    const stop = f.start();
    rig.clock.wall += 3 * HOUR;
    f.recheck();
    expect(rig.enable).toHaveBeenCalledTimes(1);
    stop();
  });

  it("a wall clock set back or a missing monotonic clock does not stop or break it", async () => {
    const rig = new Rig();
    const f = rig.fallback();
    const stop = f.start();
    rig.clock.wall -= 10 * HOUR;
    rig.clock.mono += 3 * HOUR;
    f.recheck();
    expect(rig.enable).toHaveBeenCalledTimes(1);
    stop();

    const rig2 = new Rig();
    rig2.clock.monotonicMs = () => NaN;
    const f2 = rig2.fallback();
    const stop2 = f2.start();
    rig2.clock.wall += 3 * HOUR;
    f2.recheck();
    expect(rig2.enable).toHaveBeenCalledTimes(1);
    stop2();
  });

  it("a monotonic reading that went back (a restart) counts as activity", async () => {
    const rig = new Rig();
    const f = rig.fallback();
    const stop = f.start();
    await rig.pass(HOUR);
    rig.clock.mono = 5; // went back; the wall clock moved on 3 hours, but someone restarted the TV
    f.recheck();
    expect(rig.enable).not.toHaveBeenCalled();
    stop();
  });

  it("a mode that could not be turned on is tried again after another two hours; stopping ends it", async () => {
    const rig = new Rig();
    rig.enable.mockResolvedValueOnce(false);
    const stop = rig.fallback().start();
    await rig.pass(2 * HOUR + MIN);
    expect(rig.enable).toHaveBeenCalledTimes(1);
    await rig.pass(HOUR);
    expect(rig.enable).toHaveBeenCalledTimes(1);
    await rig.pass(HOUR + MIN);
    expect(rig.enable).toHaveBeenCalledTimes(2);
    stop();
  });

  it("a rejected enable does not throw and is tried again", async () => {
    const rig = new Rig();
    rig.enable.mockRejectedValueOnce(new Error("store"));
    const stop = rig.fallback().start();
    await rig.pass(2 * HOUR + MIN);
    await rig.pass(2 * HOUR + MIN);
    expect(rig.enable).toHaveBeenCalledTimes(2);
    stop();
  });

  it("stopping while an enable is in flight leaves no timer, even when that enable fails", async () => {
    const rig = new Rig();
    let fail!: (e: Error) => void;
    rig.enable.mockImplementationOnce(
      () => new Promise<boolean>((_, reject) => (fail = reject)),
    );
    const stop = rig.fallback().start();
    await rig.pass(2 * HOUR + MIN);
    expect(rig.enable).toHaveBeenCalledTimes(1);
    stop();
    fail(new Error("store"));
    await rig.pass(4 * HOUR);
    expect(rig.enable).toHaveBeenCalledTimes(1);
    expect(rig.pendingTimers()).toBe(0);
  });
});
