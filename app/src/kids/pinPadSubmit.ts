// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import type {
  CapResult,
  KidsLock,
  PinChange,
  PinCheck,
  PinSetup,
} from "@stationbreak/core";
import type { PadAnswer, PinSubmit } from "./pinPad";

// What the PIN pad's request comes to at the lock (the Fire's `GuideViewModel.submitPin`): one call, or two for the first PIN (set it, then
// turn the lock on with it). Every result of the PIN core goes through an exhaustive `switch` with a `never` default, so a new result is a
// compile error and none is ever read as success: only `ok` is. Nothing is logged; a PIN is revealed only to the lock call.

const FAILED: PadAnswer = { kind: "failed" };
const SAVED_NOT_ON: PadAnswer = { kind: "savedNotOn" };

// Turns the lock on with the PIN that is saved. `ok` only for a real true; false or a throw is "saved but not on" (never a success).
async function turnOn(lock: KidsLock): Promise<PadAnswer> {
  try {
    return (await lock.enable()) ? { kind: "ok" } : SAVED_NOT_ON;
  } catch {
    return SAVED_NOT_ON;
  }
}

function ofCheck(result: PinCheck): PadAnswer {
  switch (result.kind) {
    case "ok":
      return { kind: "ok" };
    case "wrong":
      return { kind: "wrong", triesLeft: result.triesLeft };
    case "lockedOut":
      return { kind: "lockedOut", remainingMs: result.remainingMs };
    case "noPin":
    case "unavailable":
      return FAILED;
    default: {
      const exhaustive: never = result;
      void exhaustive;
      return FAILED;
    }
  }
}

function ofCap(result: CapResult): PadAnswer {
  // Every cap asked from the pad carries a PIN, so `needsPin` cannot come back; if it ever does it is a failure, never a success.
  return result.kind === "needsPin" ? FAILED : ofCheck(result);
}

function ofChange(result: PinChange): PadAnswer {
  switch (result.kind) {
    case "invalid":
      return FAILED;
    case "ok":
    case "wrong":
    case "lockedOut":
    case "noPin":
    case "unavailable":
      return ofCheck(result);
    default: {
      const exhaustive: never = result;
      void exhaustive;
      return FAILED;
    }
  }
}

function ofSetup(result: PinSetup): PadAnswer {
  switch (result.kind) {
    case "ok":
      return { kind: "ok" };
    case "invalid":
    case "alreadySet":
    case "unavailable":
      return FAILED;
    default: {
      const exhaustive: never = result;
      void exhaustive;
      return FAILED;
    }
  }
}

/** Asks the lock for what the pad asked, and says what came of it. Never rejects: a throw is a failure. */
export async function submitPin(
  lock: KidsLock,
  submit: PinSubmit,
): Promise<PadAnswer> {
  try {
    switch (submit.kind) {
      case "setFirst": {
        const set = ofSetup(await lock.setPin(submit.pin.forLock()));
        if (set.kind !== "ok") return set;
        // The PIN is saved now: whatever happens to turning the lock on, the pad never asks for another PIN.
        return turnOn(lock);
      }
      case "enableOnly":
        return turnOn(lock);
      case "turnOff":
        return ofCheck(await lock.disable(submit.pin.forLock()));
      case "checkOld":
        return ofCheck(await lock.verify(submit.pin.forLock()));
      case "changeTo":
        return ofChange(
          await lock.changePin(submit.old.forLock(), submit.next.forLock()),
        );
      case "setCap":
        return ofCap(await lock.setCap(submit.cap, submit.pin.forLock()));
      default: {
        const exhaustive: never = submit;
        void exhaustive;
        return FAILED;
      }
    }
  } catch {
    return FAILED;
  }
}
