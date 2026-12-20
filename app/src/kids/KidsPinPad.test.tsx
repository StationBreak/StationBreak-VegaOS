// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React from "react";
import { BackHandler } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import {
  FIT_CASES,
  flatStyle,
  hintLine,
  marginsAt,
  withFit,
} from "../layout/testing";
import { KidsPinPad, type KidsPinPadProps } from "./KidsPinPad";
import type { PadAnswer, PinSubmit } from "./pinPad";
import type { PinRecovery, PinRecoveryRun } from "./pinRecovery";

// The PIN pad as drawn: Fire's words, dots never digits, keys through the live screen's door, Back always cancels. Synthetic PINs.

let back: () => boolean = () => false;
beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(BackHandler, "addEventListener").mockImplementation((_e, h) => {
    back = h as () => boolean;
    return { remove: jest.fn() } as unknown as ReturnType<
      typeof BackHandler.addEventListener
    >;
  });
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const keys: { current: ((eventType: string) => void) | null } = {
  current: null,
};
const press = (name: string) =>
  act(() => {
    keys.current?.(name);
  });
const typeAll = (digits: string) => {
  for (const d of digits) press(d);
};
const text = (tree: ReactTestRenderer) => JSON.stringify(tree.toJSON());
/** What a screen reader hears for the whole pad: the root's description. */
const spoken = (tree: ReactTestRenderer): string =>
  tree.root.find(
    (n) =>
      n.props.accessible === true && typeof n.props["aria-label"] === "string",
  ).props["aria-label"];

function mount(
  over: Partial<KidsPinPadProps> = {},
  submit?: (r: PinSubmit) => Promise<PadAnswer>,
) {
  const onClose = jest.fn();
  const asked: PinSubmit[] = [];
  const answers: ((a: PadAnswer) => void)[] = [];
  const submitFn =
    submit ??
    ((r: PinSubmit) => {
      asked.push(r);
      return new Promise<PadAnswer>((resolve) => answers.push(resolve));
    });
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(
      <KidsPinPad
        purpose="turnOff"
        cap={null}
        submit={submitFn}
        onClose={onClose}
        keys={keys}
        {...over}
      />,
    );
  });
  return { tree, onClose, asked, answers };
}
const answer = (answers: ((a: PadAnswer) => void)[], a: PadAnswer) =>
  act(async () => {
    answers[answers.length - 1](a);
  });

describe("the PIN pad", () => {
  it("says the title and what it asks for, in Fire's words, with the hint row", () => {
    const { tree } = mount();
    const t = text(tree);
    expect(t).toContain("Turn off Family Mode");
    expect(t).toContain("Enter your PIN");
    expect(hintLine(tree)).toBe("OK Type   Back Cancel");
    const set = text(mount({ purpose: "set" }).tree);
    expect(set).toContain("Set a PIN");
    expect(set).toContain("Choose a 4-digit PIN");
  });

  it("a cap pad says which channels the cap reaches", () => {
    const t = text(mount({ purpose: "cap", cap: "family" }).tree);
    expect(t).toContain("Change the Family Mode cap");
    expect(t).toContain("Channels 1 to 66: Tots and Kids.");
  });

  it("shows a dot for each digit typed, never the digit, and says how many in words", () => {
    const { tree } = mount();
    typeAll("12");
    expect(spoken(tree)).toContain("2 of 4 digits");
    // The digits are only on the pad's keys (one each), never in a dot, a notice or the prompt.
    const texts = tree.root
      .findAll((n) => (n.type as unknown) === "Text")
      .map((n) => n.children.join(""));
    expect(texts.filter((t) => t === "1")).toHaveLength(1);
    expect(texts.join("|")).not.toContain("12");
  });

  it("four digits ask the lock; the pad takes no more while it waits, and Back still cancels", async () => {
    const { onClose, asked, answers } = mount();
    typeAll("1234");
    expect(asked).toHaveLength(1);
    expect(asked[0].kind).toBe("turnOff");
    typeAll("5");
    expect(asked).toHaveLength(1);
    expect(answers).toHaveLength(1);
    let consumed = false;
    act(() => {
      consumed = back();
    });
    expect(consumed).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("an ok closes the pad", async () => {
    const { onClose, answers } = mount();
    typeAll("1234");
    await answer(answers, { kind: "ok" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("wrong, locked out and failed keep the pad open with Fire's words and the digits cleared", async () => {
    const { tree, onClose, answers } = mount();
    typeAll("1234");
    await answer(answers, { kind: "wrong", triesLeft: 2 });
    expect(onClose).not.toHaveBeenCalled();
    expect(text(tree)).toContain("Wrong PIN. 2 tries left.");
    expect(spoken(tree)).toContain("0 of 4 digits");
    typeAll("1234");
    await answer(answers, { kind: "failed" });
    expect(text(tree)).toContain("Could not check the PIN. Try again.");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("a lockout takes no digits, says how long, and the pad takes PINs again when it has passed", async () => {
    const { tree, asked, answers } = mount();
    typeAll("1234");
    await answer(answers, { kind: "lockedOut", remainingMs: 30_000 });
    expect(text(tree)).toContain(
      "Too many wrong PINs. Try again in 30 seconds.",
    );
    typeAll("1234");
    expect(asked).toHaveLength(1);
    act(() => {
      jest.advanceTimersByTime(30_000);
    });
    expect(text(tree)).not.toContain("Too many wrong PINs");
    typeAll("1234");
    expect(asked).toHaveLength(2);
  });

  it("an answer that comes after Back is dropped (the pad is gone)", async () => {
    const { onClose, answers } = mount();
    typeAll("1234");
    act(() => {
      back();
    });
    await answer(answers, { kind: "ok" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("a first PIN is typed twice, a mismatch starts over, and the second entry asks the lock to set it", async () => {
    const { tree, asked } = mount({ purpose: "set" });
    typeAll("1357");
    expect(text(tree)).toContain("Enter it again to confirm");
    typeAll("1358");
    expect(text(tree)).toContain("The PINs did not match. Try again.");
    expect(text(tree)).toContain("Choose a 4-digit PIN");
    typeAll("1357");
    typeAll("1357");
    expect(asked.map((a) => a.kind)).toEqual(["setFirst"]);
  });

  it("a first PIN that was saved but would not turn on: the pad says so, never asks for another PIN, and OK tries to turn it on", async () => {
    const { tree, onClose, asked, answers } = mount({ purpose: "set" });
    typeAll("1357");
    typeAll("1357");
    expect(asked.map((a) => a.kind)).toEqual(["setFirst"]);
    await answer(answers, { kind: "savedNotOn" });
    const t = text(tree);
    expect(t).toContain("Your PIN is saved.");
    expect(t).toContain(
      "Could not turn on Family Mode. Press OK to try again.",
    );
    expect(t).toContain("OK Try again");
    expect(t).not.toContain("Choose a 4-digit PIN");
    typeAll("1234");
    expect(asked).toHaveLength(1);
    press("select");
    expect(asked.map((a) => a.kind)).toEqual(["setFirst", "enableOnly"]);
    await answer(answers, { kind: "ok" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("is one polite live region on the root that says what is asked, the key under the D-pad and how many digits; the prompt and the dots are hidden from the reader", () => {
    const { tree } = mount();
    const root = tree.root.find(
      (n) => n.props.accessible === true && n.props["aria-live"] === "polite",
    );
    expect(root.props["aria-label"]).toBe(
      "Turn off Family Mode. Enter your PIN. 5. 0 of 4 digits",
    );
    const hidden = tree.root.findAll(
      (n) => typeof n.type === "string" && n.props["aria-hidden"] === true,
    );
    expect(hidden).toHaveLength(2);
    press("left");
    expect(spoken(tree)).toBe(
      "Turn off Family Mode. Enter your PIN. 4. 0 of 4 digits",
    );
    typeAll("12");
    // Right after a digit is typed the key under the D-pad is not read out.
    expect(spoken(tree)).toBe("2 of 4 digits");
    press("right");
    expect(spoken(tree)).toBe("5. 2 of 4 digits");
  });

  it("typing a PIN with the number keys: after each digit the description is only the count, and holds no digit of the PIN", () => {
    const { tree } = mount();
    // 7, 9 and 8 are in none of the count words ("1 of 4", "2 of 4", "3 of 4") nor the key under the D-pad (5).
    const said: string[] = [];
    for (const d of "798") {
      press(d);
      said.push(spoken(tree));
    }
    expect(said).toEqual(["1 of 4 digits", "2 of 4 digits", "3 of 4 digits"]);
    for (const line of said)
      for (const d of "798") expect(line).not.toContain(d);
  });

  it("typing a PIN with the D-pad and OK: the key under the D-pad is read on every move and never right after OK", () => {
    const { tree } = mount();
    press("left");
    expect(spoken(tree)).toBe(
      "Turn off Family Mode. Enter your PIN. 4. 0 of 4 digits",
    );
    press("select");
    expect(spoken(tree)).toBe("1 of 4 digits");
    press("down");
    expect(spoken(tree)).toBe("9. 1 of 4 digits");
    press("select");
    expect(spoken(tree)).toBe("2 of 4 digits");
    // Delete is not a digit: its name is read, and Delete itself reads nothing of the PIN.
    press("down");
    expect(spoken(tree)).toBe("Delete. 2 of 4 digits");
    press("select");
    expect(spoken(tree)).toBe("Delete. 1 of 4 digits");
  });

  it("a D-pad press that does not move the focus (an edge) leaves the key out: OK on 5, then Up, is still only the count", () => {
    const { tree } = mount();
    press("select");
    expect(spoken(tree)).toBe("1 of 4 digits");
    // 5 is on the top row: Up goes nowhere.
    press("up");
    expect(spoken(tree)).toBe("1 of 4 digits");
    // The same at the other edges: Right on 5 (the end of its row).
    press("right");
    expect(spoken(tree)).toBe("1 of 4 digits");
    // A press that moves reads the key again.
    press("left");
    expect(spoken(tree)).toBe("4. 1 of 4 digits");
  });

  it("the remote's own Delete key leaves the focus where it was, so it leaves the key out too: OK on 4, then Delete", () => {
    const { tree } = mount();
    press("left");
    press("select");
    expect(spoken(tree)).toBe("1 of 4 digits");
    press("Backspace");
    expect(spoken(tree)).toBe(
      "Turn off Family Mode. Enter your PIN. 0 of 4 digits",
    );
  });

  it("the answer to the last digit (a wrong PIN) is said first, with no key and no digit", async () => {
    const { tree, answers } = mount();
    typeAll("7981");
    await answer(answers, { kind: "wrong", triesLeft: 2 });
    expect(spoken(tree)).toBe(
      "Wrong PIN. 2 tries left. Enter your PIN. 0 of 4 digits",
    );
  });

  it("only the root is a live region: the notice and the rest are inside its one description", async () => {
    const { tree, answers } = mount();
    typeAll("7981");
    await answer(answers, { kind: "lockedOut", remainingMs: 30_000 });
    const live = tree.root.findAll(
      (n) => typeof n.type === "string" && n.props["aria-live"] !== undefined,
    );
    expect(live).toHaveLength(1);
    expect(spoken(tree)).toContain(
      "Too many wrong PINs. Try again in 30 seconds.",
    );
  });

  it("says what the pad is for when it opens (the title, first), not once a digit is typed or an answer is up", async () => {
    const set = mount({ purpose: "set" });
    expect(spoken(set.tree)).toBe(
      "Set a PIN. Choose a 4-digit PIN. 5. 0 of 4 digits",
    );
    press("7");
    expect(spoken(set.tree)).toBe("1 of 4 digits");
    act(() => set.tree.unmount());
    const { tree, answers } = mount();
    expect(spoken(tree)).toBe(
      "Turn off Family Mode. Enter your PIN. 5. 0 of 4 digits",
    );
    typeAll("7981");
    await answer(answers, { kind: "wrong", triesLeft: 2 });
    expect(spoken(tree)).toBe(
      "Wrong PIN. 2 tries left. Enter your PIN. 0 of 4 digits",
    );
  });

  it("the D-pad moves the ring and OK types the key under it; Delete takes one back", () => {
    const { tree, asked } = mount();
    press("left");
    press("select");
    press("select");
    press("down");
    press("down");
    press("select");
    expect(asked).toHaveLength(0);
    expect(spoken(tree)).toContain("1 of 4 digits");
  });

  it("number keys under the platform's other names and Backspace work", () => {
    const { tree } = mount();
    press("numpad7");
    press("digit_9");
    press("Backspace");
    expect(spoken(tree)).toContain("1 of 4 digits");
  });

  it("leaves the door when it goes", () => {
    const { tree } = mount();
    expect(keys.current).not.toBeNull();
    act(() => tree.unmount());
    expect(keys.current).toBeNull();
  });

  it("keeps its content to the safe area of the viewer's screen fit", async () => {
    for (const [stored, share] of FIT_CASES) {
      let tree!: ReactTestRenderer;
      await act(async () => {
        tree = create(
          withFit(
            <KidsPinPad
              purpose="turnOff"
              cap={null}
              submit={() => Promise.resolve({ kind: "ok" })}
              onClose={() => undefined}
              keys={keys}
            />,
            stored,
          ),
        );
      });
      const panel = tree.root.find(
        (n) =>
          typeof n.type === "string" &&
          n.props.style !== undefined &&
          flatStyle(n.props.style).position === "absolute",
      );
      const style = flatStyle(panel.props.style);
      const [side, edge] = marginsAt(share);
      expect(style.paddingLeft).toBe(side);
      expect([style.paddingTop, style.paddingBottom]).toEqual([edge, edge]);
      act(() => tree.unmount());
    }
  });
});

describe("Forgot PIN? and the reset it opens", () => {
  // A recovery the test steps by hand: each start gets its own `say`, and `cancel` is counted.
  function recoverer() {
    const starts: ((step: PinRecovery) => void)[] = [];
    const cancel = jest.fn();
    const recover = (onStep: (step: PinRecovery) => void): PinRecoveryRun => {
      starts.push(onStep);
      return { cancel };
    };
    const say = (step: PinRecovery) =>
      act(() => {
        starts[starts.length - 1](step);
      });
    return { recover, starts, cancel, say };
  }
  const toForgot = () => {
    press("down");
    press("down");
    press("down");
  };

  it("is the last row, in Fire's words, while the PIN as it is is asked for, and not on the first-PIN pad", () => {
    const r = recoverer();
    expect(text(mount({ recover: r.recover }).tree)).toContain("Forgot PIN?");
    expect(
      text(mount({ recover: r.recover, purpose: "set" }).tree),
    ).not.toContain("Forgot PIN?");
    // The app gives the pad no recovery when it has none: no key either.
    expect(text(mount().tree)).not.toContain("Forgot PIN?");
  });

  it("OK on it replaces the pad with the reset, which asks for a code and shows it as it arrives", () => {
    const r = recoverer();
    const { tree } = mount({ recover: r.recover });
    toForgot();
    press("select");
    expect(r.starts).toHaveLength(1);
    let t = text(tree);
    expect(t).toContain("Reset the PIN");
    expect(t).toContain("Getting a code…");
    expect(t).not.toContain("Delete");
    expect(hintLine(tree)).toBe("Back Cancel");
    r.say({ kind: "Code", code: "246810" });
    t = text(tree);
    expect(t).toContain("246810");
    expect(t).toContain("Waiting for an administrator to approve.");
    expect(spoken(tree)).toContain("Code 2 4 6 8 1 0.");
  });

  it("OK does nothing while the code waits; Back cancels the request and closes the pad", () => {
    const r = recoverer();
    const { onClose } = mount({ recover: r.recover });
    toForgot();
    press("select");
    r.say({ kind: "Code", code: "246810" });
    press("select");
    expect(r.starts).toHaveLength(1);
    expect(onClose).not.toHaveBeenCalled();
    let consumed = false;
    act(() => {
      consumed = back();
    });
    expect(consumed).toBe(true);
    expect(r.cancel).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("OK after a failure asks for a new code, and the old request is stopped", () => {
    const r = recoverer();
    const { tree, onClose } = mount({ recover: r.recover });
    toForgot();
    press("select");
    r.say({ kind: "Expired" });
    expect(text(tree)).toContain("The code ran out. Press OK for a new one.");
    expect(hintLine(tree)).toBe("OK New code   Back Cancel");
    press("select");
    expect(r.starts).toHaveLength(2);
    expect(r.cancel).toHaveBeenCalledTimes(1);
    expect(text(tree)).toContain("Getting a code…");
    // A late step of the first request is dropped.
    act(() => r.starts[0]({ kind: "Denied" }));
    expect(text(tree)).toContain("Getting a code…");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("when it is done, OK closes the pad", () => {
    const r = recoverer();
    const { tree, onClose } = mount({ recover: r.recover });
    toForgot();
    press("select");
    r.say({ kind: "Done" });
    expect(text(tree)).toContain(
      "Done. The PIN is cleared and Family Mode is off.",
    );
    expect(hintLine(tree)).toBe("OK Close   Back Close");
    press("select");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("the other keys do nothing on the reset", () => {
    const r = recoverer();
    const { tree, asked } = mount({ recover: r.recover });
    toForgot();
    press("select");
    for (const k of ["up", "down", "left", "right", "1", "2"]) press(k);
    expect(asked).toHaveLength(0);
    expect(text(tree)).toContain("Reset the PIN");
  });
});
