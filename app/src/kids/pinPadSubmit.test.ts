// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type {
  KidsLock,
  PinChange,
  PinCheck,
  PinSetup,
} from "@stationbreak/core";
import { SecretPin, type PinSubmit } from "./pinPad";
import { submitPin } from "./pinPadSubmit";

// What each request comes to at the lock, and that nothing but `ok` is success. A fake lock; synthetic PINs.

function fakeLock(over: Partial<Record<keyof KidsLock, unknown>> = {}) {
  const calls: unknown[][] = [];
  const mk =
    (name: string, result: unknown) =>
    (...args: unknown[]) => {
      calls.push([name, ...args]);
      return typeof result === "function"
        ? (result as () => unknown)()
        : Promise.resolve(result);
    };
  const lock = {
    setPin: mk("setPin", over.setPin ?? ({ kind: "ok" } as PinSetup)),
    changePin: mk("changePin", over.changePin ?? ({ kind: "ok" } as PinChange)),
    enable: mk("enable", over.enable ?? true),
    disable: mk("disable", over.disable ?? ({ kind: "ok" } as PinCheck)),
    verify: mk("verify", over.verify ?? ({ kind: "ok" } as PinCheck)),
    setCap: mk("setCap", over.setCap ?? ({ kind: "ok" } as PinCheck)),
  } as unknown as KidsLock;
  return { lock, calls };
}
const pin = (d: string) => new SecretPin(d);
const turnOff: PinSubmit = { kind: "turnOff", pin: pin("1234") };

describe("what the pad's requests come to", () => {
  it("each request is its one call, with the PIN revealed to it", async () => {
    const f = fakeLock();
    await submitPin(f.lock, turnOff);
    await submitPin(f.lock, { kind: "checkOld", pin: pin("2222") });
    await submitPin(f.lock, { kind: "setCap", cap: "teen", pin: pin("3333") });
    await submitPin(f.lock, {
      kind: "changeTo",
      old: pin("4444"),
      next: pin("5555"),
    });
    expect(f.calls).toEqual([
      ["disable", "1234"],
      ["verify", "2222"],
      ["setCap", "teen", "3333"],
      ["changePin", "4444", "5555"],
    ]);
  });

  it("a first PIN is set, then the lock is turned on with it", async () => {
    const f = fakeLock();
    expect(
      await submitPin(f.lock, { kind: "setFirst", pin: pin("1357") }),
    ).toEqual({ kind: "ok" });
    expect(f.calls).toEqual([["setPin", "1357"], ["enable"]]);
  });

  it("a first PIN that was not set does not turn the lock on and is a failure", async () => {
    for (const kind of ["invalid", "alreadySet", "unavailable"] as const) {
      const f = fakeLock({ setPin: { kind } });
      expect(
        await submitPin(f.lock, { kind: "setFirst", pin: pin("1357") }),
      ).toEqual({ kind: "failed" });
      expect(f.calls.map((c) => c[0])).toEqual(["setPin"]);
    }
  });

  it("a first PIN that was SAVED but would not turn on (false or a throw) is saved-not-on, never a success and never a plain failure", async () => {
    for (const enable of [
      false,
      () => {
        throw new Error("synthetic");
      },
      () => Promise.reject(new Error("synthetic")),
    ]) {
      const f = fakeLock({ enable });
      expect(
        await submitPin(f.lock, { kind: "setFirst", pin: pin("1357") }),
      ).toEqual({ kind: "savedNotOn" });
      // The PIN is never set a second time.
      expect(f.calls.map((c) => c[0])).toEqual(["setPin", "enable"]);
    }
  });

  it("turning on alone calls enable and nothing else; false or a throw is saved-not-on, true is ok", async () => {
    const f = fakeLock();
    expect(await submitPin(f.lock, { kind: "enableOnly" })).toEqual({
      kind: "ok",
    });
    expect(f.calls).toEqual([["enable"]]);
    expect(
      await submitPin(fakeLock({ enable: false }).lock, { kind: "enableOnly" }),
    ).toEqual({ kind: "savedNotOn" });
    expect(
      await submitPin(
        fakeLock({ enable: () => Promise.reject(new Error("x")) }).lock,
        { kind: "enableOnly" },
      ),
    ).toEqual({ kind: "savedNotOn" });
  });

  it("a cap request that comes back needsPin is a failure here, never a success", async () => {
    expect(
      await submitPin(fakeLock({ setCap: { kind: "needsPin" } }).lock, {
        kind: "setCap",
        cap: "teen",
        pin: pin("1234"),
      }),
    ).toEqual({ kind: "failed" });
  });

  it("wrong and locked out carry their numbers; no PIN and unavailable are failures", async () => {
    const cases: [PinCheck, unknown][] = [
      [{ kind: "ok" }, { kind: "ok" }],
      [
        { kind: "wrong", triesLeft: 2 },
        { kind: "wrong", triesLeft: 2 },
      ],
      [
        { kind: "lockedOut", remainingMs: 30_000 },
        { kind: "lockedOut", remainingMs: 30_000 },
      ],
      [{ kind: "noPin" }, { kind: "failed" }],
      [{ kind: "unavailable" }, { kind: "failed" }],
    ];
    for (const [result, answer] of cases) {
      expect(
        await submitPin(fakeLock({ disable: result }).lock, turnOff),
      ).toEqual(answer);
    }
  });

  it("a change that is invalid, and every check result of a change, is handled", async () => {
    const change: PinSubmit = {
      kind: "changeTo",
      old: pin("1111"),
      next: pin("2222"),
    };
    expect(
      await submitPin(
        fakeLock({ changePin: { kind: "invalid" } }).lock,
        change,
      ),
    ).toEqual({ kind: "failed" });
    expect(
      await submitPin(
        fakeLock({ changePin: { kind: "wrong", triesLeft: 4 } }).lock,
        change,
      ),
    ).toEqual({ kind: "wrong", triesLeft: 4 });
  });

  it("a call that throws or rejects is a failure; an unknown result is never success", async () => {
    const throws = (): never => {
      throw new Error("synthetic");
    };
    expect(
      await submitPin(fakeLock({ disable: throws }).lock, turnOff),
    ).toEqual({ kind: "failed" });
    expect(
      await submitPin(
        fakeLock({ disable: () => Promise.reject(new Error("synthetic")) })
          .lock,
        turnOff,
      ),
    ).toEqual({ kind: "failed" });
    expect(
      await submitPin(
        fakeLock({ disable: { kind: "somethingNew" } }).lock,
        turnOff,
      ),
    ).toEqual({ kind: "failed" });
  });
});
