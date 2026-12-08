// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// Fakes for the Kids Mode lock's tests: a key-value store with a fault switch per key and per call, a clock the test moves, and a
// PBKDF2 stand-in (NOT a real hash: it only has to differ with the PIN, the salt, the digest and the rounds). Test values only.

import type { KeyValuePort, LockClock, PbkdfPort } from "../kids/lock/ports";
import { PIN_ALGS, type PinAlg } from "../kids/lock/pinHash";

export type KvCall = "get" | "set" | "remove";

export class FakeKv implements KeyValuePort {
  readonly data = new Map<string, string>();
  /** Every call in order, as "get key", "set key", "remove key". */
  readonly calls: string[] = [];
  /** A call (and key) that rejects while the entry is there; "*" is any key. */
  readonly failing = new Set<string>();
  /** A key whose reads give this text whatever was stored (the marker read-back). */
  readonly readsAs = new Map<string, string | null>();

  private gate(call: KvCall, key: string): void {
    this.calls.push(`${call} ${key}`);
    if (this.failing.has(`${call} ${key}`) || this.failing.has(`${call} *`)) {
      throw new Error("fault");
    }
  }
  getItem(key: string): Promise<string | null> {
    return Promise.resolve().then(() => {
      this.gate("get", key);
      if (this.readsAs.has(key)) return this.readsAs.get(key) ?? null;
      return this.data.get(key) ?? null;
    });
  }
  setItem(key: string, value: string): Promise<void> {
    return Promise.resolve().then(() => {
      this.gate("set", key);
      this.data.set(key, value);
    });
  }
  removeItem(key: string): Promise<void> {
    return Promise.resolve().then(() => {
      this.gate("remove", key);
      this.data.delete(key);
    });
  }
}

export const SESSION_A = "a".repeat(32);
export const SESSION_B = "b".repeat(32);

export class FakeClock implements LockClock {
  wall = 1_700_000_000_000;
  mono = 5_000;
  sessionId = SESSION_A;
  wallMs(): number {
    return this.wall;
  }
  monotonicMs(): number {
    return this.mono;
  }
  /** Time passing: both clocks move. */
  advance(ms: number): void {
    this.wall += ms;
    this.mono += ms;
  }
  /** The wall clock being set by hand. */
  jump(ms: number): void {
    this.wall += ms;
  }
  /** The app started again: a new run, its monotonic clock from near 0. */
  restart(session: string): void {
    this.sessionId = session;
    this.mono = 100;
  }
}

export class FakePbkdf implements PbkdfPort {
  algs: readonly PinAlg[] = PIN_ALGS;
  failDerive = false;
  failRandom = false;
  derives: { alg: PinAlg; pin: string; iterations: number }[] = [];
  private static counter = 0;
  /** Overrides, to give a wrong length. */
  deriveLength: number | null = null;
  saltLength: number | null = null;

  supportedAlgs(): Promise<readonly PinAlg[]> {
    return Promise.resolve(this.algs);
  }
  derive(
    alg: PinAlg,
    pin: string,
    salt: Uint8Array,
    iterations: number,
    length: number,
  ): Promise<Uint8Array> {
    this.derives.push({ alg, pin, iterations });
    if (this.failDerive) return Promise.reject(new Error("derive"));
    let h = 2166136261;
    const feed = (n: number): void => {
      h = Math.imul(h ^ n, 16777619) >>> 0;
    };
    for (const c of pin) feed(c.charCodeAt(0));
    for (const b of salt) feed(b);
    feed(alg === "sha1" ? 1 : 2);
    feed(iterations);
    const out = new Uint8Array(this.deriveLength ?? length);
    for (let i = 0; i < out.length; i++) {
      feed(i);
      out[i] = h & 255;
    }
    return Promise.resolve(out);
  }
  randomBytes(length: number): Promise<Uint8Array> {
    if (this.failRandom) return Promise.reject(new Error("no random"));
    FakePbkdf.counter++;
    const out = new Uint8Array(this.saltLength ?? length);
    for (let i = 0; i < out.length; i++)
      out[i] = (FakePbkdf.counter * 37 + i * 11) & 255;
    return Promise.resolve(out);
  }
}
