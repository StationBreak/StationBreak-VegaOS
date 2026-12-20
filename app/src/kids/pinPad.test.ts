// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  PAD_ROWS,
  PIN_LENGTH,
  PIN_TITLES,
  SecretPin,
  answered,
  deleteDigit,
  isForgettable,
  isLocked,
  movedFocus,
  noticeText,
  padKey,
  padRows,
  spokenOf,
  startPin,
  typeDigit,
  unlocked,
  type PinEntry,
  type PinStep,
} from "./pinPad";

// The pad's state and keys, as the Fire's KidsPin.kt and KidsPinAnswer.kt have them. Synthetic PINs only.

const type = (entry: PinEntry, digits: string): PinStep => {
  let step: PinStep = { entry };
  for (const d of digits) step = typeDigit(step.entry as PinEntry, Number(d));
  return step;
};
const reveal = (p: SecretPin | undefined) => p?.forLock();

describe("the pad's start", () => {
  it("a first PIN starts at the new step; the others at the PIN as it is; the focus is on 5", () => {
    expect(startPin("set", null).stage).toBe("new");
    for (const purpose of ["turnOff", "change", "cap"] as const) {
      expect(startPin(purpose, "teen").stage).toBe("current");
    }
    expect(startPin("set", null).focus).toBe("5");
  });
  it("only a cap pad holds a cap", () => {
    expect(startPin("cap", "family").cap).toBe("family");
    expect(startPin("turnOff", "family").cap).toBeNull();
  });
});

describe("the pad's keys", () => {
  it("is two rows of five digits and Delete across the foot, and the D-pad moves with no wrap", () => {
    expect(PAD_ROWS.map((r) => r.length)).toEqual([5, 5, 1]);
    expect(movedFocus("5", "left")).toBe("4");
    expect(movedFocus("1", "left")).toBe("1");
    expect(movedFocus("0", "right")).toBe("0");
    expect(movedFocus("3", "up")).toBe("3");
    expect(movedFocus("3", "down")).toBe("8");
    expect(movedFocus("8", "down")).toBe("delete");
    expect(movedFocus("delete", "down")).toBe("delete");
    // Up from Delete goes to the middle of the row above.
    expect(movedFocus("delete", "up")).toBe("8");
  });

  it("OK types the key under the D-pad, or deletes", () => {
    let entry = startPin("turnOff", null);
    entry = padKey(entry, "left").entry as PinEntry;
    expect(entry.focus).toBe("4");
    entry = padKey(entry, "select").entry as PinEntry;
    expect(entry.digits).toBe("4");
    entry = padKey(entry, "down").entry as PinEntry;
    expect(entry.focus).toBe("9");
    entry = padKey(entry, "select").entry as PinEntry;
    expect(entry.digits).toBe("49");
    entry = { ...entry, focus: "delete" };
    expect(padKey(entry, "select").entry?.digits).toBe("4");
  });

  it("takes no digit while an answer is awaited or the lock refuses PINs, and no more than four", () => {
    const busy = { ...startPin("turnOff", null), busy: true };
    expect(typeDigit(busy, 1).entry).toBe(busy);
    expect(deleteDigit(busy).entry).toBe(busy);
    const locked = {
      ...startPin("turnOff", null),
      notice: { kind: "lockedOut", remainingMs: 5000 } as const,
    };
    expect(isLocked(locked)).toBe(true);
    expect(typeDigit(locked, 1).entry).toBe(locked);
    expect(deleteDigit(locked).entry).toBe(locked);
    const full = { ...startPin("set", null), digits: "1234" };
    expect(typeDigit(full, 5).entry).toBe(full);
    expect(typeDigit(startPin("set", null), 10).entry?.digits).toBe("");
    expect(typeDigit(startPin("set", null), -1).entry?.digits).toBe("");
  });

  it("a digit clears the last notice", () => {
    const wrong = {
      ...startPin("turnOff", null),
      notice: { kind: "wrong", triesLeft: 2 } as const,
    };
    expect(typeDigit(wrong, 1).entry?.notice).toBeNull();
  });
});

describe("what the last digit asks of the lock", () => {
  it("turn off: the PIN as it is, after four digits", () => {
    const step = type(startPin("turnOff", null), "1234");
    expect(step.submit?.kind).toBe("turnOff");
    expect(step.entry?.busy).toBe(true);
    if (step.submit?.kind === "turnOff") {
      expect(reveal(step.submit.pin)).toBe("1234");
    }
  });

  it("a cap pad asks for the cap with the PIN; a change pad checks the old PIN first", () => {
    const cap = type(startPin("cap", "teen"), "4321");
    expect(cap.submit?.kind).toBe("setCap");
    if (cap.submit?.kind === "setCap") {
      expect(cap.submit.cap).toBe("teen");
      expect(reveal(cap.submit.pin)).toBe("4321");
    }
    expect(type(startPin("change", null), "1111").submit?.kind).toBe(
      "checkOld",
    );
  });

  it("a first PIN is typed twice: the second entry asks for it; a mismatch starts it over", () => {
    const first = type(startPin("set", null), "1357");
    expect(first.entry?.stage).toBe("confirm");
    expect(first.entry?.candidate).toBe("1357");
    expect(first.submit).toBeUndefined();
    const ok = type(first.entry as PinEntry, "1357");
    expect(ok.submit?.kind).toBe("setFirst");
    const bad = type(first.entry as PinEntry, "1358");
    expect(bad.submit).toBeUndefined();
    expect(bad.entry).toMatchObject({
      stage: "new",
      digits: "",
      candidate: "",
      notice: { kind: "mismatch" },
    });
  });

  it("a change goes on to a new PIN once the old one is right, then asks to change", () => {
    const checked = type(startPin("change", null), "2468");
    const next = answered(checked.entry as PinEntry, { kind: "ok" });
    expect(next).toMatchObject({ stage: "new", old: "2468", digits: "" });
    const confirm = type(next as PinEntry, "1357");
    const done = type(confirm.entry as PinEntry, "1357");
    expect(done.submit?.kind).toBe("changeTo");
    if (done.submit?.kind === "changeTo") {
      expect(reveal(done.submit.old)).toBe("2468");
      expect(reveal(done.submit.next)).toBe("1357");
    }
  });
});

describe("the answers", () => {
  const busy = (purpose: "turnOff" | "set" | "change" | "cap") =>
    ({
      ...startPin(purpose, purpose === "cap" ? "teen" : null),
      busy: true,
      digits: "1234",
    }) as PinEntry;

  it("ok closes the pad (the lock's own state shows the rest)", () => {
    expect(answered(busy("turnOff"), { kind: "ok" })).toBeNull();
    expect(answered(busy("cap"), { kind: "ok" })).toBeNull();
  });

  it("wrong, locked out and failed keep the pad with the digits cleared and say so; none is read as success", () => {
    for (const answer of [
      { kind: "wrong", triesLeft: 3 },
      { kind: "lockedOut", remainingMs: 30_000 },
      { kind: "failed" },
    ] as const) {
      const entry = answered(busy("turnOff"), answer);
      expect(entry).not.toBeNull();
      expect(entry?.digits).toBe("");
      expect(entry?.busy).toBe(false);
      expect(entry?.notice?.kind).toBe(answer.kind);
    }
  });

  it("a failed new PIN starts over: a first PIN at the new step, a change at the PIN as it is", () => {
    const set = {
      ...busy("set"),
      stage: "confirm" as const,
      candidate: "1234",
    };
    expect(answered(set, { kind: "failed" })).toMatchObject({
      stage: "new",
      candidate: "",
      old: "",
    });
    const change = {
      ...busy("change"),
      stage: "confirm" as const,
      old: "9999",
      candidate: "1234",
    };
    expect(answered(change, { kind: "wrong", triesLeft: 1 })).toMatchObject({
      stage: "current",
      old: "",
      candidate: "",
    });
  });

  it("an answer when none is awaited is ignored", () => {
    const idle = startPin("turnOff", null);
    expect(answered(idle, { kind: "ok" })).toBe(idle);
    expect(answered(idle, { kind: "failed" })).toBe(idle);
  });

  it("a lockout that has passed lets the pad take PINs again", () => {
    const locked = answered(busy("turnOff"), {
      kind: "lockedOut",
      remainingMs: 1000,
    }) as PinEntry;
    expect(isLocked(locked)).toBe(true);
    expect(isLocked(unlocked(locked))).toBe(false);
    expect(unlocked(startPin("set", null)).notice).toBeNull();
  });
});

describe("the words (Fire's)", () => {
  it("says tries left, a lockout in seconds under a minute and minutes above", () => {
    expect(noticeText({ kind: "wrong", triesLeft: 1 })).toBe(
      "Wrong PIN. 1 try left.",
    );
    expect(noticeText({ kind: "wrong", triesLeft: 3 })).toBe(
      "Wrong PIN. 3 tries left.",
    );
    expect(noticeText({ kind: "lockedOut", remainingMs: 30_000 })).toBe(
      "Too many wrong PINs. Try again in 30 seconds.",
    );
    expect(noticeText({ kind: "lockedOut", remainingMs: 500 })).toBe(
      "Too many wrong PINs. Try again in 1 second.",
    );
    expect(noticeText({ kind: "lockedOut", remainingMs: 60_000 })).toBe(
      "Too many wrong PINs. Try again in 1 minute.",
    );
    expect(noticeText({ kind: "lockedOut", remainingMs: 61_000 })).toBe(
      "Too many wrong PINs. Try again in 2 minutes.",
    );
    expect(noticeText({ kind: "mismatch" })).toBe(
      "The PINs did not match. Try again.",
    );
    expect(noticeText({ kind: "failed" })).toBe(
      "Could not check the PIN. Try again.",
    );
  });
  it("a PIN is four digits", () => {
    expect(PIN_LENGTH).toBe(4);
  });
});

describe("a PIN never prints", () => {
  it("a secret PIN prints and serialises as a word", () => {
    const pin = new SecretPin("1234");
    expect(String(pin)).toBe("PIN");
    expect(`${pin}`).toBe("PIN");
    expect(JSON.stringify({ pin })).toBe('{"pin":"PIN"}');
    const step = type(startPin("turnOff", null), "1234");
    expect(JSON.stringify(step.submit)).not.toContain("1234");
    expect(JSON.stringify(step.submit)).toContain("PIN");
  });
});

describe("a first PIN that was saved but would not turn the mode on", () => {
  const busySet = () =>
    ({
      ...startPin("set", null),
      stage: "confirm",
      candidate: "1357",
      digits: "1357",
      busy: true,
    }) as PinEntry;

  it("never goes back to asking for a PIN: the pad waits for OK to try turning it on", () => {
    const after = answered(busySet(), { kind: "savedNotOn" }) as PinEntry;
    expect(after).toMatchObject({
      stage: "turnOn",
      digits: "",
      candidate: "",
      busy: false,
      notice: { kind: "savedNotOn" },
    });
    expect(noticeText(after.notice!)).toBe(
      "Could not turn on Family Mode. Press OK to try again.",
    );
  });

  it("takes no digit and no delete, and OK asks to turn on alone, once", () => {
    const waiting = answered(busySet(), { kind: "savedNotOn" }) as PinEntry;
    expect(typeDigit(waiting, 1).entry).toBe(waiting);
    expect(deleteDigit(waiting).entry).toBe(waiting);
    const step = padKey(waiting, "select");
    expect(step.submit).toEqual({ kind: "enableOnly" });
    expect(step.entry?.busy).toBe(true);
    expect(padKey(step.entry as PinEntry, "select").submit).toBeUndefined();
  });

  it("another saved-not-on stays on the turn-on step; ok closes the pad", () => {
    const waiting = answered(busySet(), { kind: "savedNotOn" }) as PinEntry;
    const retry = padKey(waiting, "select").entry as PinEntry;
    expect(answered(retry, { kind: "savedNotOn" })).toMatchObject({
      stage: "turnOn",
      busy: false,
    });
    expect(answered(retry, { kind: "ok" })).toBeNull();
  });

  it("for any job but a first PIN the same answer is a plain failure, never the turn-on step", () => {
    for (const purpose of ["turnOff", "change", "cap"] as const) {
      const entry = {
        ...startPin(purpose, purpose === "cap" ? "teen" : null),
        busy: true,
        digits: "1234",
      } as PinEntry;
      expect(answered(entry, { kind: "savedNotOn" })).toMatchObject({
        stage: "current",
        busy: false,
        notice: { kind: "failed" },
      });
    }
  });
});

describe("what a screen reader hears (Fire's GuideKidsPin: one live region on the root)", () => {
  it("says what is asked while no digit is typed, then the key under the D-pad, then how many digits", () => {
    expect(spokenOf(startPin("turnOff", null), null)).toBe(
      "Turn off Family Mode. Enter your PIN. 5. 0 of 4 digits",
    );
    expect(spokenOf(startPin("set", null), null)).toBe(
      "Set a PIN. Choose a 4-digit PIN. 5. 0 of 4 digits",
    );
    expect(
      spokenOf(startPin("cap", "family"), "Channels 1 to 66: Tots and Kids."),
    ).toBe(
      "Change the Family Mode cap. Channels 1 to 66: Tots and Kids. Enter your PIN. 5. 0 of 4 digits",
    );
  });

  it("once a digit is typed the question is not asked again, and never which digits", () => {
    let step: PinStep = { entry: startPin("turnOff", null) };
    for (const d of [4, 2]) step = typeDigit(step.entry as PinEntry, d);
    const entry = { ...(step.entry as PinEntry), focus: "delete" as const };
    expect(spokenOf(entry, null)).toBe("Delete. 2 of 4 digits");
    expect(spokenOf(entry, null)).not.toContain("42");
    expect(spokenOf(entry, null)).not.toContain("Enter your PIN");
  });

  it("the turn-on step asks nothing of a PIN: it says the PIN is saved", () => {
    const waiting = answered(
      {
        ...startPin("set", null),
        stage: "confirm",
        candidate: "1357",
        digits: "1357",
        busy: true,
      } as PinEntry,
      { kind: "savedNotOn" },
    ) as PinEntry;
    expect(spokenOf(waiting, null)).toBe(
      "Could not turn on Family Mode. Press OK to try again. Your PIN is saved.",
    );
  });

  it("never contains the digits of a PIN typed so far, at any step", () => {
    // Digits chosen not to be in the count words ("1 of 4", "2 of 4", "3 of 4") or the key under the D-pad (5).
    for (const digits of ["7", "79", "798"]) {
      const entry = { ...startPin("set", null), digits };
      const said = spokenOf(entry, null);
      expect(said).toContain(`${digits.length} of 4 digits`);
      for (const d of digits) expect(said).not.toContain(d);
    }
  });

  it("says the last answer first (it holds no digit): wrong with its tries, a lockout with its time", () => {
    const wrong = {
      ...startPin("turnOff", null),
      notice: { kind: "wrong", triesLeft: 3 },
    } as PinEntry;
    expect(spokenOf(wrong, null)).toBe(
      "Wrong PIN. 3 tries left. Enter your PIN. 5. 0 of 4 digits",
    );
    const locked = {
      ...startPin("turnOff", null),
      notice: { kind: "lockedOut", remainingMs: 30_000 },
    } as PinEntry;
    expect(spokenOf(locked, null)).toBe(
      "Too many wrong PINs. Try again in 30 seconds. Enter your PIN. 5. 0 of 4 digits",
    );
    const mismatch = {
      ...startPin("set", null),
      notice: { kind: "mismatch" },
    } as PinEntry;
    expect(spokenOf(mismatch, null)).toBe(
      "The PINs did not match. Try again. Choose a 4-digit PIN. 5. 0 of 4 digits",
    );
  });

  it("leaves the key out right after a digit is typed (with the D-pad the key IS that digit), and keeps the count", () => {
    const entry = {
      ...startPin("turnOff", null),
      digits: "7",
      focus: "7" as const,
    };
    expect(spokenOf(entry, null, false)).toBe("1 of 4 digits");
    expect(spokenOf(entry, null, true)).toBe("7. 1 of 4 digits");
    expect(spokenOf(startPin("turnOff", null), null, false)).toBe(
      "Turn off Family Mode. Enter your PIN. 0 of 4 digits",
    );
  });
});

describe("turning on alone fails again", () => {
  const waiting = () =>
    answered(
      {
        ...startPin("set", null),
        stage: "confirm",
        candidate: "1357",
        digits: "1357",
        busy: true,
      } as PinEntry,
      { kind: "savedNotOn" },
    ) as PinEntry;

  it("stays on the turn-on step with its own notice, whatever word the failure came in, never 'could not check the PIN'", () => {
    for (const answer of [
      { kind: "savedNotOn" },
      { kind: "failed" },
      { kind: "wrong", triesLeft: 2 },
      { kind: "lockedOut", remainingMs: 30_000 },
    ] as const) {
      const retry = padKey(waiting(), "select").entry as PinEntry;
      const after = answered(retry, answer) as PinEntry;
      expect(after).toMatchObject({
        stage: "turnOn",
        busy: false,
        notice: { kind: "savedNotOn" },
      });
      expect(spokenOf(after, null)).toBe(
        "Could not turn on Family Mode. Press OK to try again. Your PIN is saved.",
      );
    }
  });

  it("an ok closes the pad", () => {
    const retry = padKey(waiting(), "select").entry as PinEntry;
    expect(answered(retry, { kind: "ok" })).toBeNull();
  });
});

describe("saying what the pad is for (a Vega improvement: the Fire's description has no title)", () => {
  it("each job's title (the visible one, no new words) comes first while no digit is typed and no notice is up", () => {
    expect(spokenOf(startPin("set", null), null)).toBe(
      "Set a PIN. Choose a 4-digit PIN. 5. 0 of 4 digits",
    );
    expect(spokenOf(startPin("turnOff", null), null)).toBe(
      "Turn off Family Mode. Enter your PIN. 5. 0 of 4 digits",
    );
    expect(spokenOf(startPin("change", null), null)).toBe(
      "Change PIN. Enter your PIN. 5. 0 of 4 digits",
    );
    expect(
      spokenOf(startPin("cap", "family"), "Channels 1 to 66: Tots and Kids."),
    ).toBe(
      "Change the Family Mode cap. Channels 1 to 66: Tots and Kids. Enter your PIN. 5. 0 of 4 digits",
    );
  });

  it("the title is the pad's own: it is the one the screen shows", () => {
    for (const purpose of ["set", "turnOff", "change", "cap"] as const) {
      expect(spokenOf(startPin(purpose, "kids"), null)).toContain(
        PIN_TITLES[purpose],
      );
    }
  });

  it("is left out once a digit is typed, while a notice is up, and on the turn-on step", () => {
    for (const purpose of ["set", "turnOff", "change", "cap"] as const) {
      const typed = { ...startPin(purpose, "kids"), digits: "7" };
      expect(spokenOf(typed, null)).not.toContain(PIN_TITLES[purpose]);
      for (const notice of [
        { kind: "wrong", triesLeft: 2 },
        { kind: "lockedOut", remainingMs: 30_000 },
        { kind: "mismatch" },
        { kind: "failed" },
      ] as const) {
        const withNotice = { ...startPin(purpose, "kids"), notice };
        expect(spokenOf(withNotice, null)).not.toContain(PIN_TITLES[purpose]);
      }
    }
    const waiting = answered(
      {
        ...startPin("set", null),
        stage: "confirm",
        candidate: "1357",
        digits: "1357",
        busy: true,
      } as PinEntry,
      { kind: "savedNotOn" },
    ) as PinEntry;
    expect(spokenOf(waiting, null)).not.toContain("Set a PIN");
  });

  it("holds no digit of a PIN (a title is words)", () => {
    for (const purpose of ["set", "turnOff", "change", "cap"] as const) {
      expect(PIN_TITLES[purpose]).not.toMatch(/\d/);
    }
  });
});

describe("Forgot PIN? (Fire KidsPinResetTest)", () => {
  const focusForgot = (purpose: "turnOff" | "change" | "cap" | "set") => {
    let entry = startPin(purpose, purpose === "cap" ? "teen" : null);
    for (let i = 0; i < 3; i++) entry = padKey(entry, "down").entry as PinEntry;
    return entry;
  };

  it("is the last row of the pads that ask for the PIN as it is", () => {
    for (const purpose of ["turnOff", "change", "cap"] as const) {
      const entry = focusForgot(purpose);
      expect(entry.focus).toBe("forgot");
      expect(padKey(entry, "down").entry?.focus).toBe("forgot");
      expect(padKey(entry, "up").entry?.focus).toBe("delete");
    }
    expect(padRows(true).flat().at(-1)).toBe("forgot");
  });

  it("is not on the first-PIN pad, or after the PIN as it is was right", () => {
    expect(focusForgot("set").focus).toBe("delete");
    const next = {
      ...startPin("change", null),
      stage: "new" as const,
      focus: "delete" as const,
    };
    expect(padKey(next, "down").entry?.focus).toBe("delete");
    expect(isForgettable(next)).toBe(false);
    expect(padRows(false).flat()).not.toContain("forgot");
    expect(isForgettable(startPin("turnOff", null))).toBe(true);
  });

  it("OK on it asks for the reset, with no digit typed; also while the lock refuses PINs, but not while an answer is awaited", () => {
    const entry = focusForgot("turnOff");
    expect(padKey(entry, "select")).toEqual({ entry, forgot: true });
    const refusing = {
      ...entry,
      notice: { kind: "lockedOut", remainingMs: 60_000 },
    } as PinEntry;
    expect(padKey(refusing, "select").forgot).toBe(true);
    const busy = { ...entry, busy: true };
    expect(padKey(busy, "select")).toEqual({ entry: busy });
  });

  it("the focus goes to the middle of the pad when the current PIN was right", () => {
    const change = {
      ...startPin("change", null),
      digits: "1234",
      busy: true,
      focus: "forgot" as const,
    };
    const next = answered(change, { kind: "ok" });
    expect(next?.stage).toBe("new");
    expect(next?.focus).toBe("5");
  });

  it("is read out by its words", () => {
    const entry = focusForgot("turnOff");
    expect(spokenOf(entry, null)).toContain("Forgot PIN?");
  });
});
