// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// What sign-in opens with after a launch (the Fire app opens it with its stored server, and a line why a session was
// refused). Synthetic values only.

import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { SignInScreen } from "./SignInScreen";

function mount(props: {
  initialAddress?: string | null;
  notice?: string | null;
}) {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(
      <SignInScreen
        onSignIn={() => Promise.resolve({ ok: true })}
        onDemo={() => undefined}
        availability={() => ({
          password: true,
          quickConnect: true,
          unavailableReason: null,
        })}
        onQuickConnect={() => ({
          cancel: () => undefined,
          finished: Promise.resolve(),
        })}
        {...props}
      />,
    );
  });
  return tree;
}

const addressField = (tree: ReactTestRenderer) =>
  tree.root.find(
    (n) =>
      n.props["aria-label"] === "Server address" && n.props.value !== undefined,
  );

describe("sign-in after a launch", () => {
  it("opens with the remembered address in the field", () => {
    expect(
      addressField(mount({ initialAddress: "https://media.example" })).props
        .value,
    ).toBe("https://media.example");
  });

  it("opens with an empty field when nothing is remembered", () => {
    expect(addressField(mount({ initialAddress: null })).props.value).toBe("");
    expect(addressField(mount({})).props.value).toBe("");
  });

  it("shows the one line why a stored session was refused, and no line otherwise", () => {
    const line = "The server no longer accepts this sign-in.";
    expect(JSON.stringify(mount({ notice: line }).toJSON())).toContain(line);
    expect(JSON.stringify(mount({ notice: null }).toJSON())).not.toContain(
      "no longer accepts",
    );
  });
});
