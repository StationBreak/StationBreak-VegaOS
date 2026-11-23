// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The sign-in screen's structure on Vega (#76): Quick Connect first, the typed form folded away until asked for. Fire is the
// source of truth for labels and copy (docs/design/signin-vs-fire.md). Synthetic values only.

import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type {
  QuickConnectRun,
  QuickConnectView,
  SignInAvailability,
} from "../session";
import { SignInScreen } from "./SignInScreen";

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

function mount(
  options: {
    initialAddress?: string | null;
    notice?: string | null;
    availability?: (typed: string) => SignInAvailability;
    onQuickConnect?: (
      input: { address: string },
      onView: (view: QuickConnectView) => void,
    ) => QuickConnectRun;
  } = {},
) {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(
      <SignInScreen
        onSignIn={() => Promise.resolve({ ok: true })}
        onDemo={() => undefined}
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
  it("offers Quick Connect first, then the way to the typed form, then the demo data; no username or password field yet", () => {
    const tree = mount();
    expect(labels(tree, "button")).toEqual([
      "Quick Connect",
      "Use username and password",
      "Use demo data",
    ]);
    expect(labels(tree, "field")).toEqual(["Server address"]);
  });

  it("asking for the typed form shows Username, Password and Sign in, with Fire's labels", () => {
    const tree = mount();
    press(tree, "Use username and password");
    expect(labels(tree, "field")).toEqual([
      "Server address",
      "Username",
      "Password",
    ]);
    expect(labels(tree, "button")).toEqual([
      "Quick Connect",
      "Sign in",
      "Use demo data",
    ]);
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

  it("a server with Quick Connect switched off opens the typed form and shows Fire's text", () => {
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
        disabled: true,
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
    expect(labels(tree, "button")[0]).toBe("Cancel");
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
    expect(labels(tree, "button")[0]).toBe("Quick Connect");
    expect(JSON.stringify(tree.toJSON())).toContain("ran out of time");
    // The typed form stays folded away: the code expiring does not take Quick Connect off the primary place.
    expect(labels(tree, "field")).toEqual(["Server address"]);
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
    expect(labels(tree, "button")[0]).toBe("Quick Connect without encryption");
  });

  // Together with the persistent login (#273): the address is remembered, the refusal is said once, and Quick Connect is
  // still the first way in.
  it("opens after a launch with the remembered address, the refusal line, and Quick Connect first", () => {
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
      "Quick Connect",
      "Use username and password",
      "Use demo data",
    ]);
    expect(labels(tree, "field")).toEqual(["Server address"]);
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
});
