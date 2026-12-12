// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The sign-in screen's structure on Vega (#76): as on Fire, the typed form with Sign in first, then Quick Connect. Fire is the
// source of truth for labels and copy (docs/design/signin-vs-fire.md). Synthetic values only.

import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type {
  CleartextPending,
  QuickConnectRun,
  QuickConnectView,
  SignInAvailability,
  SignInInput,
  SignInOutcome,
} from "../session";
import type { DebugPreset } from "./debugPreset";
import { serverAddress } from "@stationbreak/core";
import { NOT_KEPT } from "./attempt";
import { monotonicMs, SignInScreen, yesGate, YES_ARM_MS } from "./SignInScreen";
import { FIT_CASES, flatStyle, marginsAt, withFit } from "../layout/testing";

const BOTH: SignInAvailability = {
  password: true,
  quickConnect: true,
  unavailableReason: null,
};

type Node = ReactTestRenderer["root"];

function labels(tree: ReactTestRenderer, role: "button" | "field"): string[] {
  const root: Node = tree.root;
  const found =
    role === "button"
      ? root.findAll(
          (n) =>
            n.props.role === "button" &&
            typeof n.props["aria-label"] === "string",
        )
      : root.findAll(
          (n) =>
            n.props.placeholder !== undefined &&
            n.props["aria-label"] !== undefined,
        );
  const out: string[] = [];
  for (const n of found) {
    const label = n.props["aria-label"] as string;
    if (!out.includes(label)) out.push(label);
  }
  return out;
}

function press(tree: ReactTestRenderer, label: string) {
  const target = tree.root.find(
    (n) => n.props.role === "button" && n.props["aria-label"] === label,
  );
  act(() => {
    (target.props.onPress as () => void)();
  });
}

/** Presses a button `times` times inside ONE act: a remote double-tap, or a key held down. */
function pressTimes(tree: ReactTestRenderer, label: string, times: number) {
  const target = tree.root.find(
    (n) => n.props.role === "button" && n.props["aria-label"] === label,
  );
  act(() => {
    for (let i = 0; i < times; i++) (target.props.onPress as () => void)();
  });
}

function mount(
  options: {
    initialAddress?: string | null;
    notice?: string | null;
    availability?: (typed: string) => SignInAvailability;
    onQuickConnect?: (
      input: { address: string; cleartextConfirmation?: CleartextPending },
      onView: (view: QuickConnectView) => void,
    ) => QuickConnectRun;
    onSignIn?: (input: SignInInput) => Promise<SignInOutcome>;
    preset?: DebugPreset | null;
    now?: () => number;
    /** A release build: App passes no demo handler. */
    release?: boolean;
  } = {},
) {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(
      <SignInScreen
        onSignIn={options.onSignIn ?? (() => Promise.resolve({ ok: true }))}
        preset={options.preset ?? null}
        now={options.now}
        onDemo={options.release === true ? undefined : () => undefined}
        availability={options.availability ?? (() => BOTH)}
        initialAddress={options.initialAddress}
        notice={options.notice}
        onQuickConnect={
          options.onQuickConnect ??
          (() => ({ cancel: () => undefined, finished: Promise.resolve() }))
        }
      />,
    );
  });
  return tree;
}

describe("the sign-in screen on Vega", () => {
  it("shows Username and Password at once, with Fire's labels, and Sign in before Quick Connect", () => {
    const tree = mount();
    expect(labels(tree, "field")).toEqual([
      "Server address",
      "Username",
      "Password",
    ]);
    expect(labels(tree, "button")).toEqual([
      "Sign in",
      "Quick Connect",
      "Use demo data",
    ]);
  });

  it("a release build (no demo handler) shows no 'Use demo data' button", () => {
    const tree = mount({ release: true });
    expect(labels(tree, "button")).toEqual(["Sign in", "Quick Connect"]);
  });

  it("with no Quick Connect for the address, the typed form is there at once and Sign in comes first", () => {
    const tree = mount({
      availability: () => ({ ...BOTH, quickConnect: false }),
    });
    expect(labels(tree, "field")).toEqual([
      "Server address",
      "Username",
      "Password",
    ]);
    expect(labels(tree, "button")).toEqual(["Sign in", "Use demo data"]);
  });

  it("a server with Quick Connect switched off keeps the typed form and shows Fire's text", () => {
    let emit: (view: QuickConnectView) => void = () => undefined;
    const tree = mount({
      onQuickConnect: (_input, onView) => {
        emit = onView;
        return { cancel: () => undefined, finished: Promise.resolve() };
      },
    });
    press(tree, "Quick Connect");
    act(() =>
      emit({
        kind: "Ended",
        message:
          "Quick Connect is turned off on this server. Sign in with your username and password instead.",
        needsCleartextConfirmation: false,
      }),
    );
    expect(labels(tree, "field")).toEqual([
      "Server address",
      "Username",
      "Password",
    ]);
    const text = JSON.stringify(tree.toJSON());
    expect(text).toContain("Quick Connect is turned off on this server");
  });

  it("while Quick Connect runs the button reads Cancel and the screen says what to do, with Fire's wording", () => {
    let emit: (view: QuickConnectView) => void = () => undefined;
    const tree = mount({
      onQuickConnect: (_input, onView) => {
        emit = onView;
        return { cancel: () => undefined, finished: Promise.resolve() };
      },
    });
    press(tree, "Quick Connect");
    expect(JSON.stringify(tree.toJSON())).toContain("Getting a code…");
    act(() => emit({ kind: "Code", code: "123456" }));
    const text = JSON.stringify(tree.toJSON());
    expect(text).toContain(
      "On another device signed in to this server, open Quick Connect in its settings and enter this code",
    );
    expect(text).toContain("123456");
    expect(text).toContain("Waiting for approval…");
    expect(labels(tree, "button")[1]).toBe("Cancel");
  });

  it("after a code expires the button is Quick Connect again, not Cancel, and the Fire text is shown", () => {
    let emit: (view: QuickConnectView) => void = () => undefined;
    const tree = mount({
      onQuickConnect: (_input, onView) => {
        emit = onView;
        return { cancel: () => undefined, finished: Promise.resolve() };
      },
    });
    press(tree, "Quick Connect");
    act(() => emit({ kind: "Code", code: "123456" }));
    act(() =>
      emit({
        kind: "Ended",
        message:
          "The code ran out of time before it was approved. Choose Quick Connect to get a new one.",
        needsCleartextConfirmation: false,
      }),
    );
    expect(labels(tree, "button")[1]).toBe("Quick Connect");
    expect(JSON.stringify(tree.toJSON())).toContain("ran out of time");
  });

  it("a plain-http yes relabels Quick Connect and never shows the code before it", () => {
    let emit: (view: QuickConnectView) => void = () => undefined;
    const tree = mount({
      onQuickConnect: (_input, onView) => {
        emit = onView;
        return { cancel: () => undefined, finished: Promise.resolve() };
      },
    });
    press(tree, "Quick Connect");
    act(() =>
      emit({
        kind: "Ended",
        message: "Not encrypted.",
        needsCleartextConfirmation: true,
        cleartext: { address: {} as never, label: "http://media.example:8096" },
      }),
    );
    expect(labels(tree, "button")[1]).toBe("Quick Connect without encryption");
  });

  // Together with the persistent login (#273): the address is remembered and the refusal is said once.
  it("opens after a launch with the remembered address, the refusal line, and Sign in first", () => {
    const tree = mount({
      initialAddress: "https://media.example",
      notice: "The server no longer accepts this sign-in.",
    });
    const field = tree.root.find(
      (n) =>
        n.props["aria-label"] === "Server address" &&
        n.props.value !== undefined,
    );
    expect(field.props.value).toBe("https://media.example");
    expect(JSON.stringify(tree.toJSON())).toContain(
      "The server no longer accepts this sign-in.",
    );
    expect(labels(tree, "button")).toEqual([
      "Sign in",
      "Quick Connect",
      "Use demo data",
    ]);
  });

  it("a remembered address with no Quick Connect for it still opens the typed form at once", () => {
    const tree = mount({
      initialAddress: "192.168.1.20:8096",
      availability: () => ({ ...BOTH, quickConnect: false }),
    });
    expect(labels(tree, "field")).toEqual([
      "Server address",
      "Username",
      "Password",
    ]);
  });

  // The "not encrypted" yes must be a deliberate press, not the second half of a double-tap.
  describe("the plain-http yes", () => {
    beforeEach(() => {
      jest.useFakeTimers();
      jest.setSystemTime(1_000_000);
    });
    afterEach(() => {
      jest.useRealTimers();
    });
    const PENDING: CleartextPending = {
      address: serverAddress("Http", "media.example", 8096),
      label: "http://media.example:8096",
    };

    it("the question says the sign-in is not kept, and the buttons stay after it", () => {
      let emit: (view: QuickConnectView) => void = () => undefined;
      const tree = mount({
        onQuickConnect: (_input, onView) => {
          emit = onView;
          return { cancel: () => undefined, finished: Promise.resolve() };
        },
      });
      press(tree, "Quick Connect");
      act(() =>
        emit({
          kind: "Ended",
          message: "Not encrypted.",
          needsCleartextConfirmation: true,
          cleartext: PENDING,
        }),
      );
      const text = JSON.stringify(tree.toJSON());
      expect(text).toContain(NOT_KEPT);
      // The line is part of the question, before the buttons, and the buttons are all still there.
      expect(text.indexOf(NOT_KEPT)).toBeLessThan(
        text.indexOf('"role":"button"'),
      );
      expect(labels(tree, "button")).toEqual([
        "Sign in without encryption",
        "Quick Connect without encryption",
        "Use demo data",
      ]);
    });

    // A guard test: the service never asks for a yes on a kept address today.
    it("no line when the address is one that is kept", () => {
      let emit: (view: QuickConnectView) => void = () => undefined;
      const tree = mount({
        onQuickConnect: (_input, onView) => {
          emit = onView;
          return { cancel: () => undefined, finished: Promise.resolve() };
        },
      });
      press(tree, "Quick Connect");
      act(() =>
        emit({
          kind: "Ended",
          message: "Not encrypted.",
          needsCleartextConfirmation: true,
          cleartext: {
            address: serverAddress("Http", "192.168.1.20", 8096),
            label: "http://192.168.1.20:8096",
          },
        }),
      );
      expect(JSON.stringify(tree.toJSON())).not.toContain(NOT_KEPT);
    });

    it("Quick Connect: only a press after 750 ms of QUIET counts: every ignored press (a held key) restarts the window", () => {
      const inputs: { cleartextConfirmation?: CleartextPending }[] = [];
      let emit: (view: QuickConnectView) => void = () => undefined;
      const tree = mount({
        onQuickConnect: (input, onView) => {
          inputs.push(input);
          emit = onView;
          return { cancel: () => undefined, finished: Promise.resolve() };
        },
      });
      press(tree, "Quick Connect");
      expect(inputs).toHaveLength(1);
      act(() =>
        emit({
          kind: "Ended",
          message: "Not encrypted.",
          needsCleartextConfirmation: true,
          cleartext: PENDING,
        }),
      );
      expect(labels(tree, "button")[1]).toBe(
        "Quick Connect without encryption",
      );
      const BTN = "Quick Connect without encryption";
      // A double-tap, then a key held down for longer than 750 ms in total: presses at 0, 300, 600 and 900 ms.
      pressTimes(tree, BTN, 2);
      for (const gap of [300, 300, 300]) {
        act(() => {
          jest.advanceTimersByTime(gap);
        });
        pressTimes(tree, BTN, 1);
      }
      expect(inputs).toHaveLength(1);
      // Not yet 750 ms after the LAST press (900): still nothing.
      act(() => {
        jest.advanceTimersByTime(700);
      });
      pressTimes(tree, BTN, 1);
      expect(inputs).toHaveLength(1);
      // That press restarted the window too: 760 ms of quiet after it, and the next press is the yes.
      act(() => {
        jest.advanceTimersByTime(760);
      });
      press(tree, BTN);
      expect(inputs).toHaveLength(2);
      expect(inputs[1].cleartextConfirmation).toBe(PENDING);
    });

    it("yesGate: no question is always arming (never open), a new question arms, and a yes counts once", () => {
      const q = { typed: "media.example:8096", cleartext: PENDING };
      const start = { forPending: null, at: 0 };
      // No question: arming, whatever the stamp and the clock say.
      expect(yesGate(start, null, 9_999_999).arming).toBe(true);
      // An unstamped question arms and takes its stamp.
      const first = yesGate(start, q, 9_999_999);
      expect(first.arming).toBe(true);
      expect(first.stamp.forPending).toBe(q);
      // Quiet for the whole window: it gets through, and the stamp is used up.
      const through = yesGate(first.stamp, q, first.stamp.at + YES_ARM_MS);
      expect(through.arming).toBe(false);
      expect(through.stamp.forPending).toBeNull();
      // A second press of the same question straight after (a key repeat before the state change) is arming again.
      expect(yesGate(through.stamp, q, through.stamp.at + 1).arming).toBe(true);
    });

    it("two presses in one tick after the window send exactly one yes (Quick Connect)", () => {
      const inputs: { cleartextConfirmation?: CleartextPending }[] = [];
      let emit: (view: QuickConnectView) => void = () => undefined;
      const tree = mount({
        onQuickConnect: (input, onView) => {
          inputs.push(input);
          emit = onView;
          return { cancel: () => undefined, finished: Promise.resolve() };
        },
      });
      press(tree, "Quick Connect");
      act(() =>
        emit({
          kind: "Ended",
          message: "Not encrypted.",
          needsCleartextConfirmation: true,
          cleartext: PENDING,
        }),
      );
      act(() => {
        jest.advanceTimersByTime(800);
      });
      pressTimes(tree, "Quick Connect without encryption", 2);
      expect(inputs).toHaveLength(2);
    });

    it("a second question after an earlier one arms afresh: the old stamp never opens it", () => {
      const inputs: { cleartextConfirmation?: CleartextPending }[] = [];
      let emit: (view: QuickConnectView) => void = () => undefined;
      const tree = mount({
        onQuickConnect: (input, onView) => {
          inputs.push(input);
          emit = onView;
          return { cancel: () => undefined, finished: Promise.resolve() };
        },
      });
      const BTN = "Quick Connect without encryption";
      const ask = (pending: CleartextPending) =>
        act(() =>
          emit({
            kind: "Ended",
            message: "Not encrypted.",
            needsCleartextConfirmation: true,
            cleartext: pending,
          }),
        );
      press(tree, "Quick Connect");
      ask(PENDING);
      act(() => {
        jest.advanceTimersByTime(800);
      });
      press(tree, BTN);
      expect(inputs).toHaveLength(2);
      // The next question (a new one), shown a long time after the first one's stamp: the very next press is not a yes.
      const second: CleartextPending = {
        ...PENDING,
        label: "http://media.example:8096/",
      };
      act(() => {
        jest.advanceTimersByTime(60_000);
      });
      ask(second);
      pressTimes(tree, BTN, 2);
      expect(inputs).toHaveLength(2);
      act(() => {
        jest.advanceTimersByTime(800);
      });
      press(tree, BTN);
      expect(inputs).toHaveLength(3);
      expect(inputs[2].cleartextConfirmation).toBe(second);
    });

    it("a press from a stale render (before the new question had a stamp of its own) is not a yes", () => {
      const inputs: { cleartextConfirmation?: CleartextPending }[] = [];
      let emit: (view: QuickConnectView) => void = () => undefined;
      const tree = mount({
        onQuickConnect: (input, onView) => {
          inputs.push(input);
          emit = onView;
          return { cancel: () => undefined, finished: Promise.resolve() };
        },
      });
      const BTN = "Quick Connect without encryption";
      press(tree, "Quick Connect");
      act(() =>
        emit({
          kind: "Ended",
          message: "Not encrypted.",
          needsCleartextConfirmation: true,
          cleartext: PENDING,
        }),
      );
      act(() => {
        jest.advanceTimersByTime(800);
      });
      // A handler from the render that showed the FIRST question, called after a second one replaced it.
      const stale = tree.root.find(
        (n) => n.props.role === "button" && n.props["aria-label"] === BTN,
      ).props.onPress as () => void;
      act(() => {
        press(tree, BTN);
      });
      expect(inputs).toHaveLength(2);
      act(() =>
        emit({
          kind: "Ended",
          message: "Not encrypted.",
          needsCleartextConfirmation: true,
          cleartext: { ...PENDING, label: "http://media.example:8096/x" },
        }),
      );
      act(() => {
        jest.advanceTimersByTime(60_000);
      });
      act(() => {
        stale();
      });
      expect(inputs).toHaveLength(2);
    });

    it("the window survives a clock that jumps: backwards is armed again, never open; the screen uses the clock it is given", () => {
      const inputs: { cleartextConfirmation?: CleartextPending }[] = [];
      let emit: (view: QuickConnectView) => void = () => undefined;
      let clock = 5_000_000;
      const tree = mount({
        now: () => clock,
        onQuickConnect: (input, onView) => {
          inputs.push(input);
          emit = onView;
          return { cancel: () => undefined, finished: Promise.resolve() };
        },
      });
      press(tree, "Quick Connect");
      act(() =>
        emit({
          kind: "Ended",
          message: "Not encrypted.",
          needsCleartextConfirmation: true,
          cleartext: PENDING,
        }),
      );
      const BTN = "Quick Connect without encryption";
      // The clock jumps back an hour (NTP, boot): the press is ignored, and the window starts again from there.
      clock -= 3_600_000;
      pressTimes(tree, BTN, 1);
      expect(inputs).toHaveLength(1);
      clock += 500;
      pressTimes(tree, BTN, 1);
      expect(inputs).toHaveLength(1);
      // 750 ms of quiet on the (new) clock after the last ignored press: now it counts.
      clock += 760;
      press(tree, BTN);
      expect(inputs).toHaveLength(2);
    });

    it("the default clock is monotonic where the platform has one", () => {
      const spy = jest.spyOn(performance, "now").mockReturnValue(123);
      try {
        expect(monotonicMs()).toBe(123);
      } finally {
        spy.mockRestore();
      }
    });

    it("the not-encrypted notice is an assertive live region", () => {
      let emit: (view: QuickConnectView) => void = () => undefined;
      const tree = mount({
        onQuickConnect: (_input, onView) => {
          emit = onView;
          return { cancel: () => undefined, finished: Promise.resolve() };
        },
      });
      press(tree, "Quick Connect");
      act(() =>
        emit({
          kind: "Ended",
          message: "Not encrypted.",
          needsCleartextConfirmation: true,
          cleartext: PENDING,
        }),
      );
      const notice = tree.root.find(
        (n) =>
          n.props["aria-live"] === "assertive" &&
          JSON.stringify(n.props.children).includes("Not encrypted"),
      );
      expect(notice).toBeDefined();
    });

    it("an ignored Quick Connect press leaves no typed password behind", () => {
      let emit: (view: QuickConnectView) => void = () => undefined;
      const tree = mount({
        onQuickConnect: (_input, onView) => {
          emit = onView;
          return { cancel: () => undefined, finished: Promise.resolve() };
        },
      });
      const password = () =>
        tree.root.find(
          (n) =>
            n.props["aria-label"] === "Password" && n.props.value !== undefined,
        );
      act(() => {
        (password().props.onChangeText as (t: string) => void)("typed-secret");
      });
      expect(password().props.value).toBe("typed-secret");
      press(tree, "Quick Connect");
      expect(password().props.value).toBe("");
      act(() =>
        emit({
          kind: "Ended",
          message: "Not encrypted.",
          needsCleartextConfirmation: true,
          cleartext: PENDING,
        }),
      );
      act(() => {
        (password().props.onChangeText as (t: string) => void)("typed-again");
      });
      // An ignored press (inside the window) still clears it.
      pressTimes(tree, "Quick Connect without encryption", 1);
      expect(password().props.value).toBe("");
    });

    it("Quick Connect: the yes does not outlive the run that used it", () => {
      const inputs: { cleartextConfirmation?: CleartextPending }[] = [];
      let emit: (view: QuickConnectView) => void = () => undefined;
      const tree = mount({
        onQuickConnect: (input, onView) => {
          inputs.push(input);
          emit = onView;
          return { cancel: () => undefined, finished: Promise.resolve() };
        },
      });
      press(tree, "Quick Connect");
      act(() =>
        emit({
          kind: "Ended",
          message: "Not encrypted.",
          needsCleartextConfirmation: true,
          cleartext: PENDING,
        }),
      );
      act(() => {
        jest.advanceTimersByTime(800);
      });
      press(tree, "Quick Connect without encryption");
      expect(inputs[1].cleartextConfirmation).toBe(PENDING);
      // The run ends (expired): the question is not asked again by itself, and the next press carries no yes.
      act(() =>
        emit({
          kind: "Ended",
          message: "The code ran out of time.",
          needsCleartextConfirmation: false,
        }),
      );
      expect(labels(tree, "button")[1]).toBe("Quick Connect");
      press(tree, "Quick Connect");
      expect(inputs[2].cleartextConfirmation).toBeUndefined();
    });

    it("password: presses on 'Sign in without encryption' right after the question appears send no yes (a debug preset refills the password)", async () => {
      const inputs: SignInInput[] = [];
      const asks: SignInOutcome = {
        ok: false,
        kind: "CleartextNotConfirmed",
        message: "Not encrypted.",
        needsCleartextConfirmation: true,
        cleartext: PENDING,
      };
      const tree = mount({
        preset: {
          address: "http://media.example:8096",
          username: "synthetic-user",
          password: "synthetic-pass",
        },
        onSignIn: (input) => {
          inputs.push(input);
          return Promise.resolve(asks);
        },
      });
      await act(async () => {
        (
          tree.root.find(
            (n) =>
              n.props.role === "button" && n.props["aria-label"] === "Sign in",
          ).props.onPress as () => void
        )();
      });
      expect(inputs).toHaveLength(1);
      expect(labels(tree, "button")).toContain("Sign in without encryption");
      await act(async () => {
        const b = tree.root.find(
          (n) =>
            n.props.role === "button" &&
            n.props["aria-label"] === "Sign in without encryption",
        );
        (b.props.onPress as () => void)();
        (b.props.onPress as () => void)();
      });
      expect(inputs).toHaveLength(1);
      act(() => {
        jest.advanceTimersByTime(800);
      });
      // Two presses in one tick after the window (a key repeat): exactly one yes, so one password, goes out.
      await act(async () => {
        const b = tree.root.find(
          (n) =>
            n.props.role === "button" &&
            n.props["aria-label"] === "Sign in without encryption",
        );
        (b.props.onPress as () => void)();
        (b.props.onPress as () => void)();
      });
      expect(inputs).toHaveLength(2);
      expect(inputs[1].cleartextConfirmation).toBe(PENDING);
    });
  });

  it("a Quick Connect run that was cancelled cannot touch the run that replaced it", () => {
    const runs: {
      emit: (view: QuickConnectView) => void;
      cancel: jest.Mock;
    }[] = [];
    const tree = mount({
      onQuickConnect: (_input, onView) => {
        const cancel = jest.fn();
        runs.push({ emit: onView, cancel });
        return { cancel, finished: Promise.resolve() };
      },
    });
    press(tree, "Quick Connect"); // run A
    press(tree, "Cancel"); // A is cancelled
    expect(runs[0].cancel).toHaveBeenCalledTimes(1);
    press(tree, "Quick Connect"); // run B
    expect(runs).toHaveLength(2);
    // A still emits an Ended view after the cancel: it is dropped, B keeps its handle and its Cancel.
    act(() =>
      runs[0].emit({
        kind: "Ended",
        message: "The code ran out of time.",
        needsCleartextConfirmation: false,
      }),
    );
    expect(labels(tree, "button")[1]).toBe("Cancel");
    press(tree, "Cancel");
    expect(runs[1].cancel).toHaveBeenCalledTimes(1);
    // And the next press starts a fresh run, not a third one beside a running B.
    press(tree, "Quick Connect");
    expect(runs).toHaveLength(3);
  });

  it("with no password sign-in for the address there is no typed form: no keyboard submit, no Sign in button", () => {
    const calls: SignInInput[] = [];
    const tree = mount({
      availability: () => ({ ...BOTH, password: false }),
      onSignIn: (input) => {
        calls.push(input);
        return Promise.resolve({ ok: true });
      },
    });
    expect(labels(tree, "button")).not.toContain("Sign in");
    expect(
      tree.root.findAll((n) => typeof n.props.onSubmitEditing === "function"),
    ).toEqual([]);
    expect(calls).toEqual([]);
  });

  it("with the 'not kept' line shown, the prompt and all three buttons stay inside the safe-area scroll content at each fit (jest has no layout: this checks the structure that keeps them reachable)", async () => {
    const PENDING_HTTP: CleartextPending = {
      address: serverAddress("Http", "media.example", 8096),
      label: "http://media.example:8096",
    };
    const within = (node: Node, ancestor: Node): boolean => {
      for (let n: Node | null = node; n !== null; n = n.parent) {
        if (n === ancestor) return true;
      }
      return false;
    };
    for (const [stored, share] of FIT_CASES) {
      let emit: (view: QuickConnectView) => void = () => undefined;
      let tree!: ReactTestRenderer;
      await act(async () => {
        tree = create(
          withFit(
            <SignInScreen
              onSignIn={() => Promise.resolve({ ok: true })}
              onDemo={() => undefined}
              availability={() => BOTH}
              onQuickConnect={(_input, onView) => {
                emit = onView;
                return { cancel: () => undefined, finished: Promise.resolve() };
              }}
            />,
            stored,
          ),
        );
      });
      press(tree, "Quick Connect");
      act(() =>
        emit({
          kind: "Ended",
          message: "Not encrypted.",
          needsCleartextConfirmation: true,
          cleartext: PENDING_HTTP,
        }),
      );
      // One scrolling content area (`find` fails on more than one), padded to the safe area.
      const scroll = tree.root.find(
        (n) => n.props.contentContainerStyle !== undefined,
      );
      const style = flatStyle(scroll.props.contentContainerStyle);
      const [side, edge] = marginsAt(share);
      expect([style.paddingLeft, style.paddingRight]).toEqual([side, side]);
      expect([style.paddingTop, style.paddingBottom]).toEqual([edge, edge]);
      // The prompt carries the line, is not cut to a number of lines, and has no fixed height.
      const prompt = tree.root.find(
        (n) =>
          n.props["aria-live"] === "assertive" &&
          [n.props.children].flat(Infinity).includes(` ${NOT_KEPT}`),
      );
      expect(prompt.props.numberOfLines).toBeUndefined();
      const promptStyle = flatStyle(prompt.props.style);
      expect(promptStyle.height).toBeUndefined();
      expect(promptStyle.maxHeight).toBeUndefined();
      expect(within(prompt, scroll)).toBe(true);
      // All three buttons are in the same scrolling content, so they are reachable by scrolling.
      for (const label of [
        "Sign in without encryption",
        "Quick Connect without encryption",
        "Use demo data",
      ]) {
        const button = tree.root.find(
          (n) => n.props.role === "button" && n.props["aria-label"] === label,
        );
        expect(within(button, scroll)).toBe(true);
      }
      act(() => tree.unmount());
    }
  });

  it("keeps its content to the safe area of the viewer's screen fit (5% by default, 1.5% on Edge)", async () => {
    for (const [stored, share] of FIT_CASES) {
      let tree!: ReactTestRenderer;
      await act(async () => {
        tree = create(
          withFit(
            <SignInScreen
              onSignIn={() => Promise.resolve({ ok: true })}
              onDemo={() => undefined}
              availability={() => BOTH}
              onQuickConnect={() => ({
                cancel: () => undefined,
                finished: Promise.resolve(),
              })}
            />,
            stored,
          ),
        );
      });
      const scroll = tree.root.find(
        (n) => n.props.contentContainerStyle !== undefined,
      );
      const style = flatStyle(scroll.props.contentContainerStyle);
      const [side, edge] = marginsAt(share);
      expect([style.paddingLeft, style.paddingRight]).toEqual([side, side]);
      expect([style.paddingTop, style.paddingBottom]).toEqual([edge, edge]);
      act(() => tree.unmount());
    }
  });

  it("Stan follows the step: feet up, a Quick Connect wait, and a failed sign-in", async () => {
    const tree = mount();
    expect(JSON.stringify(tree.toJSON())).toContain("PUT YOUR FEET UP");
    let emit: (view: QuickConnectView) => void = () => undefined;
    const quick = mount({
      onQuickConnect: (_input, onView) => {
        emit = onView;
        return { cancel: () => undefined, finished: Promise.resolve() };
      },
    });
    press(quick, "Quick Connect");
    act(() => emit({ kind: "Code", code: "123456" }));
    expect(JSON.stringify(quick.toJSON())).toContain("TAKE YOUR TIME");
    const failing = mount({
      onSignIn: () =>
        Promise.resolve({
          ok: false,
          kind: "HttpUnauthorized",
          message: "Wrong name or password.",
          needsCleartextConfirmation: false,
        }),
    });
    await act(async () => {
      press(failing, "Sign in");
    });
    expect(JSON.stringify(failing.toJSON())).toContain("DIDN'T TAKE. AGAIN?");
  });
});
