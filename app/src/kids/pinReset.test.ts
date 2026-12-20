// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { PinRecovery } from "./pinRecovery";
import {
  isFinished,
  resetHint,
  resetKey,
  spokenReset,
  statusText,
} from "./pinReset";

// What the reset says and what its keys do (Fire `GuideKidsPinReset.kt`, KidsPinResetTest). Synthetic code only.

const FAILURES: PinRecovery[] = [
  { kind: "NoServer" },
  { kind: "NotAdministrator" },
  { kind: "Expired" },
  { kind: "Denied" },
  { kind: "Disabled" },
  { kind: "Unreachable" },
  { kind: "Unavailable" },
];
const CODE: PinRecovery = { kind: "Code", code: "123456" };

describe("the reset's words", () => {
  it("every state has a line of its own, in Fire's words", () => {
    expect(statusText(null)).toBe("Getting a code…");
    expect(statusText(CODE)).toBe("Waiting for an administrator to approve.");
    expect(statusText({ kind: "Done" })).toBe(
      "Done. The PIN is cleared and Family Mode is off.",
    );
    expect(statusText({ kind: "Expired" })).toBe(
      "The code ran out. Press OK for a new one.",
    );
    const lines = new Set(
      [null, CODE, { kind: "Done" } as PinRecovery, ...FAILURES].map(
        statusText,
      ),
    );
    expect(lines.size).toBe(2 + 1 + FAILURES.length);
  });

  it("the code is said digit by digit with the status, once; no other state says a code", () => {
    expect(spokenReset(CODE)).toBe(
      "Code 1 2 3 4 5 6. Waiting for an administrator to approve.",
    );
    expect(spokenReset(null)).toBe("Getting a code…");
  });
});

describe("the reset's keys", () => {
  it("Back cancels while the request runs and closes once it is done; OK appears after an end", () => {
    const pairs = (s: PinRecovery | null) =>
      resetHint(s).map((p) => `${p.key} ${p.action}`);
    expect(pairs(null)).toEqual(["Back Cancel"]);
    expect(pairs(CODE)).toEqual(["Back Cancel"]);
    expect(pairs({ kind: "Done" })).toEqual(["OK Close", "Back Close"]);
    expect(pairs({ kind: "Expired" })).toEqual(["OK New code", "Back Cancel"]);
  });

  it("Back closes at every step", () => {
    for (const s of [null, CODE, { kind: "Done" } as PinRecovery, ...FAILURES])
      expect(resetKey(s, "back")).toBe("close");
  });

  it("OK does nothing while the request is waiting, asks again after a failure, and closes after done", () => {
    expect(resetKey(null, "select")).toBe("none");
    expect(resetKey(CODE, "select")).toBe("none");
    for (const f of FAILURES) {
      expect(isFinished(f)).toBe(true);
      expect(resetKey(f, "select")).toBe("again");
    }
    expect(resetKey({ kind: "Done" }, "select")).toBe("close");
  });
});
