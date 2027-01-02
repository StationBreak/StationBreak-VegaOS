// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The sign-in step against Fire's `SignInScreen`: its copy, step marker, focus order and Stan cues. The address was found on the server
// step, so there is no address field here (docs/design/signin-vs-fire.md). Synthetic values only.

import React from "react";
import { Dimensions } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { serverAddress } from "@stationbreak/core";
import type {
  CleartextPending,
  QuickConnectRun,
  QuickConnectView,
  SignInAvailability,
  SignInInput,
  SignInOutcome,
} from "../session";
import { QUICK_CONNECT_OFF } from "../session/sessionService";
import { QUICK_CONNECT_TEXT } from "../setup/setupText";
import { copyFor } from "../setup/errorCopy";
import { DESIGN_WIDTH, dpFor } from "../layout/designScale";
import { SET_COLORS } from "../layout/setTheme";
import { FIT_CASES, flatStyle, withFit, withTheme } from "../layout/testing";
import { TUBES, tubeBounds } from "../set/tubeGeometry";
import type { ConnectedServer } from "../setup/ServerScreen";
import {
  buttons,
  captureBack,
  drawn,
  hintOf,
  type,
  fields,
  mount,
  preferred,
  press,
  slateRoom,
  type as typeInto,
  valueOf,
} from "../setup/testing";
import { NOT_KEPT } from "./attempt";
import type { DebugPreset } from "./debugPreset";
import { SignInScreen } from "./SignInScreen";

const BOTH: SignInAvailability = {
  password: true,
  quickConnect: true,
  unavailableReason: null,
};
const SERVER: ConnectedServer = { address: "media.example", name: "Synthetic" };
const YES: CleartextPending = {
  address: serverAddress("Http", "media.example", 8096),
  label: "http://media.example:8096",
};
const wrong: SignInOutcome = {
  ok: false,
  kind: "HttpUnauthorized",
  message: "The user name or password was not accepted.",
  needsCleartextConfirmation: false,
};

function element(
  o: {
    server?: ConnectedServer;
    availability?: SignInAvailability;
    onSignIn?: (input: SignInInput) => Promise<SignInOutcome>;
    onQuickConnect?: (
      input: { address: string; cleartextConfirmation?: CleartextPending },
      onView: (view: QuickConnectView) => void,
    ) => QuickConnectRun;
    onEditAddress?: () => void;
    showStep?: boolean;
    notice?: string | null;
    preset?: DebugPreset | null;
    demo?: boolean;
  } = {},
) {
  return (
    <SignInScreen
      server={o.server ?? SERVER}
      showStep={o.showStep ?? false}
      availability={() => o.availability ?? BOTH}
      onSignIn={o.onSignIn ?? (() => Promise.resolve({ ok: true }))}
      onQuickConnect={
        o.onQuickConnect ??
        (() => ({ cancel: () => undefined, finished: Promise.resolve() }))
      }
      onEditAddress={o.onEditAddress ?? (() => undefined)}
      onLeave={() => undefined}
      onDemo={o.demo === false ? undefined : () => undefined}
      notice={o.notice}
      preset={o.preset}
    />
  );
}

const signIn = async (tree: ReactTestRenderer) => {
  await act(async () => {
    press(tree, "Sign in");
  });
};

describe("the sign-in step", () => {
  it("the keyboard's action key says Next on Username and Done on Password, as Fire", () => {
    const tree = mount(element());
    const keyOf = (id: string) =>
      tree.root
        .findAll((n) => n.props.testID === id && n.props.returnKeyType)
        .map((n) => n.props.returnKeyType)[0];
    expect(keyOf("signin-username")).toBe("next");
    expect(keyOf("signin-password")).toBe("done");
    press(tree, "Show password");
    expect(keyOf("signin-password")).toBe("done");
    act(() => tree.unmount());
  });

  it("shows Fire's headline with the server's name, the help line and the two fields", () => {
    const tree = mount(element());
    expect(drawn(tree)).toContain("Sign in to Synthetic");
    expect(drawn(tree)).toContain(
      "Sign in with the account you watch with. Your channels are built from what this account can see.",
    );
    expect(fields(tree)).toEqual(["Username", "Password"]);
    expect(drawn(tree)).toContain("Your username");
    expect(drawn(tree)).toContain("Your password");
    expect(drawn(tree)).not.toContain("Server address");
    // Fire's `RemoteAppTip`, under the help line.
    expect(
      drawn(tree).indexOf(
        "Tip: you can type with your phone, using the keyboard in the Fire TV app.",
      ),
    ).toBeGreaterThan(drawn(tree).indexOf("what this account can see."));
    act(() => tree.unmount());
  });

  it("orders the buttons Show, Sign in, Quick Connect (then the debug demo), with Username focused first", () => {
    const tree = mount(element());
    expect(buttons(tree)).toEqual([
      "Show password",
      "Sign in",
      "Quick Connect",
      "Use demo data",
    ]);
    expect(preferred(tree)).toEqual(["Username"]);
    const release = mount(element({ demo: false }));
    expect(buttons(release)).toEqual([
      "Show password",
      "Sign in",
      "Quick Connect",
    ]);
    act(() => tree.unmount());
    act(() => release.unmount());
  });

  it("shows 'Step 2 of 3' only in a flow that began at Welcome", () => {
    const first = mount(element({ showStep: true }));
    expect(drawn(first)).toContain("Step 2 of 3");
    const later = mount(element());
    expect(drawn(later)).not.toContain("Step 2 of 3");
    act(() => first.unmount());
    act(() => later.unmount());
  });

  it("Show and Hide toggle the password's masking", () => {
    const tree = mount(element());
    const masked = () =>
      tree.root.find(
        (n) =>
          n.props["aria-label"] === "Password" &&
          n.props.placeholder !== undefined,
      ).props.secureTextEntry;
    expect(masked()).toBe(true);
    press(tree, "Show password");
    expect(masked()).toBe(false);
    expect(buttons(tree)).toContain("Hide password");
    press(tree, "Hide password");
    expect(masked()).toBe(true);
    act(() => tree.unmount());
  });

  it("opens with Stan's feet up, and with the one line why a stored session was refused", () => {
    const line = "The server no longer accepts this sign-in.";
    const tree = mount(element({ notice: line }));
    expect(drawn(tree)).toContain("PUT YOUR FEET UP");
    expect(drawn(tree)).toContain(line);
    const none = mount(element());
    expect(drawn(none)).not.toContain("no longer accepts");
    act(() => tree.unmount());
    act(() => none.unmount());
  });

  it("fills the fields from the debug preset only for the preset's own address", () => {
    const preset: DebugPreset = {
      address: "http://192.168.1.20:8096",
      username: "tester",
      password: "synthetic-pw",
    };
    const same = mount(
      element({
        server: { address: preset.address, name: "Synthetic" },
        preset,
      }),
    );
    expect(valueOf(same, "Username")).toBe("tester");
    expect(valueOf(same, "Password")).toBe("synthetic-pw");
    const other = mount(element({ preset }));
    expect(valueOf(other, "Username")).toBe("");
    expect(valueOf(other, "Password")).toBe("");
    act(() => same.unmount());
    act(() => other.unmount());
  });

  describe("signing in", () => {
    it("a blank username sends nothing and says so in Fire's words, with the username focused again", async () => {
      const onSignIn = jest.fn();
      const tree = mount(element({ onSignIn }));
      await signIn(tree);
      expect(onSignIn).not.toHaveBeenCalled();
      expect(drawn(tree)).toContain("Type your username, then choose Sign in.");
      // The sentence alone, under the field, as Fire's.
      expect(drawn(tree)).not.toContain("Username is empty");
      expect(drawn(tree)).toContain("DIDN'T TAKE. AGAIN?");
      expect(preferred(tree)).toEqual(["Username"]);
      // The focused field says it too (Fire `error(it)`), until the name is typed.
      expect(hintOf(tree, "Username")).toBe(
        "Type your username, then choose Sign in. Select to type with the on-screen keyboard",
      );
      expect(hintOf(tree, "Password")).toBe(
        "Select to type with the on-screen keyboard",
      );
      type(tree, "Username", "u");
      expect(hintOf(tree, "Username")).toBe(
        "Select to type with the on-screen keyboard",
      );
      act(() => tree.unmount());
    });

    it("sends the address text, the user and the password, and shows Signing in… with Stan busy while it waits", async () => {
      let answer: (o: SignInOutcome) => void = () => undefined;
      const onSignIn = jest.fn(
        () => new Promise<SignInOutcome>((resolve) => (answer = resolve)),
      );
      const tree = mount(element({ onSignIn }));
      typeInto(tree, "Username", " tester ");
      typeInto(tree, "Password", "synthetic-pw");
      act(() => press(tree, "Sign in"));
      expect(onSignIn).toHaveBeenCalledWith({
        address: "media.example",
        username: "tester",
        password: "synthetic-pw",
        cleartextConfirmation: undefined,
      });
      // Fire keeps the button as it is and says it below the form.
      expect(buttons(tree)).toContain("Sign in");
      // The password is gone already, and another press asks nothing more (Fire `onSignIn`).
      expect(valueOf(tree, "Password")).toBe("");
      act(() => press(tree, "Sign in"));
      expect(onSignIn).toHaveBeenCalledTimes(1);
      expect(drawn(tree)).toContain("Signing in…");
      expect(drawn(tree)).toContain("ONE SEC…");
      await act(async () => answer({ ok: true }));
      expect(drawn(tree)).toContain("Signed in.");
      // And said, as Fire's live region.
      expect(
        tree.root.findAll((n) => n.props["aria-label"] === "Signed in.").length,
      ).toBeGreaterThan(0);
      expect(drawn(tree)).not.toContain("type with your phone");
      act(() => tree.unmount());
    });

    it("a wrong password shows Fire's line, keeps the user, drops the password and puts the focus on it; no Edit address", async () => {
      const tree = mount(element({ onSignIn: () => Promise.resolve(wrong) }));
      typeInto(tree, "Username", "tester");
      typeInto(tree, "Password", "synthetic-pw");
      await signIn(tree);
      expect(drawn(tree)).toContain(
        "Wrong username or password. Check both, then sign in.",
      );
      expect(drawn(tree)).toContain("Unauthorized");
      expect(drawn(tree)).toContain("DIDN'T TAKE. AGAIN?");
      expect(valueOf(tree, "Username")).toBe("tester");
      expect(valueOf(tree, "Password")).toBe("");
      expect(preferred(tree)).toEqual(["Password"]);
      expect(buttons(tree)).not.toContain("Edit address");
      act(() => tree.unmount());
    });

    it("a failure about the address offers Edit address, focused, which goes back to the server step", async () => {
      const onEditAddress = jest.fn();
      const tree = mount(
        element({
          onEditAddress,
          onSignIn: () =>
            Promise.resolve({
              ok: false,
              kind: "DnsFailure",
              message: "x",
              needsCleartextConfirmation: false,
            }),
        }),
      );
      typeInto(tree, "Username", "tester");
      await signIn(tree);
      expect(drawn(tree)).toContain(
        copyFor({ kind: "DnsFailure", causes: [] }).message,
      );
      expect(preferred(tree)).toEqual(["Edit address"]);
      press(tree, "Edit address");
      expect(onEditAddress).toHaveBeenCalledTimes(1);
      act(() => tree.unmount());
    });

    // Fire `focusesPassword` and `retypePassword`: a failure likely to pass is tried again from Password.
    it.each([
      ["Timeout", true],
      ["NetworkUnreachable", true],
      ["ServerError", true],
      ["Unknown", true],
      ["HttpForbidden", false],
    ] as const)(
      "a %s failure puts the focus on Password (Edit address: %s)",
      async (kind, offered) => {
        const tree = mount(
          element({
            onSignIn: () =>
              Promise.resolve({
                ok: false,
                kind,
                message: "x",
                needsCleartextConfirmation: false,
              }),
          }),
        );
        typeInto(tree, "Username", "tester");
        await signIn(tree);
        expect(preferred(tree)).toEqual(["Password"]);
        expect(buttons(tree).includes("Edit address")).toBe(offered);
        act(() => tree.unmount());
      },
    );

    it("typing clears what the last attempt said, as on Fire", async () => {
      const tree = mount(element({ onSignIn: () => Promise.resolve(wrong) }));
      typeInto(tree, "Username", "tester");
      await signIn(tree);
      expect(drawn(tree)).toContain("Wrong username or password.");
      typeInto(tree, "Password", "s");
      expect(drawn(tree)).not.toContain("Wrong username or password.");
      expect(drawn(tree)).toContain("PUT YOUR FEET UP");
      act(() => tree.unmount());
    });

    it("a failure is said above the fields, in the help's place, so it is on screen with the focus on Password", async () => {
      const tree = mount(element({ onSignIn: () => Promise.resolve(wrong) }));
      typeInto(tree, "Username", "tester");
      await signIn(tree);
      const shown = drawn(tree);
      expect(shown.indexOf("Wrong username or password.")).toBeLessThan(
        shown.indexOf("Username"),
      );
      expect(shown).not.toContain("type with your phone");
      act(() => tree.unmount());
    });

    it("a sign-in that throws is the unknown error and shows nothing of what was thrown", async () => {
      const tree = mount(
        element({
          onSignIn: () => Promise.reject(new Error("synthetic-detail")),
        }),
      );
      typeInto(tree, "Username", "tester");
      await signIn(tree);
      expect(drawn(tree)).toContain("Unknown error");
      expect(drawn(tree)).not.toContain("synthetic-detail");
      act(() => tree.unmount());
    });

    it("an answer that arrives after the screen is gone changes nothing", async () => {
      let answer: (o: SignInOutcome) => void = () => undefined;
      const tree = mount(
        element({
          onSignIn: () =>
            new Promise<SignInOutcome>((resolve) => (answer = resolve)),
        }),
      );
      typeInto(tree, "Username", "tester");
      act(() => press(tree, "Sign in"));
      act(() => tree.unmount());
      await act(async () => answer(wrong));
    });
  });

  describe("an unencrypted connection the viewer accepted", () => {
    it("shows 'Not encrypted (http)' where the password is typed, and sends the yes with the sign-in", async () => {
      const onSignIn = jest.fn((_input: SignInInput) =>
        Promise.resolve<SignInOutcome>({ ok: true }),
      );
      const tree = mount(
        element({ server: { ...SERVER, cleartext: YES }, onSignIn }),
      );
      expect(drawn(tree)).toContain("Not encrypted (http)");
      typeInto(tree, "Username", "tester");
      await signIn(tree);
      expect(onSignIn.mock.calls[0][0].cleartextConfirmation).toBe(YES);
      act(() => tree.unmount());
    });

    it("says the sign-in is not kept where the session store would refuse it", () => {
      const tree = mount(element({ server: { ...SERVER, cleartext: YES } }));
      expect(drawn(tree)).toContain(NOT_KEPT);
      const secure = mount(element());
      expect(drawn(secure)).not.toContain("Not encrypted");
      act(() => tree.unmount());
      act(() => secure.unmount());
    });
  });

  describe("what the client allows", () => {
    it("with no password sign-in there is no typed form, and the one reason shows", () => {
      const tree = mount(
        element({
          availability: {
            password: false,
            quickConnect: true,
            unavailableReason: "Nothing here.",
          },
        }),
      );
      expect(fields(tree)).toEqual([]);
      expect(buttons(tree)).toEqual(["Quick Connect", "Use demo data"]);
      expect(drawn(tree)).toContain("Nothing here.");
      act(() => tree.unmount());
    });

    it("with no Quick Connect the button is not offered", () => {
      const tree = mount(
        element({ availability: { ...BOTH, quickConnect: false } }),
      );
      expect(buttons(tree)).toEqual([
        "Show password",
        "Sign in",
        "Use demo data",
      ]);
      act(() => tree.unmount());
    });
  });

  describe("Quick Connect", () => {
    function quick() {
      let emit: (view: QuickConnectView) => void = () => undefined;
      const cancel = jest.fn();
      const onQuickConnect = jest.fn(
        (
          _input: { address: string; cleartextConfirmation?: CleartextPending },
          onView: (v: QuickConnectView) => void,
        ) => {
          emit = onView;
          return { cancel, finished: Promise.resolve() };
        },
      );
      return {
        onQuickConnect,
        cancel,
        emit: (v: QuickConnectView) => act(() => emit(v)),
      };
    }

    it("its own panel, in Fire's words: the code in large type, 'Waiting for approval…' and Cancel focused; Stan takes his time", () => {
      const q = quick();
      const tree = mount(element({ onQuickConnect: q.onQuickConnect }));
      press(tree, "Quick Connect");
      expect(drawn(tree)).toContain("Sign in with Quick Connect");
      expect(drawn(tree)).not.toContain("type with your phone");
      expect(drawn(tree)).toContain("Getting a code…");
      q.emit({ kind: "Code", code: "123456" });
      expect(drawn(tree)).toContain("123456");
      expect(drawn(tree)).toContain(
        "On another device signed in to this server, open Quick Connect in its settings and enter this code.",
      );
      expect(drawn(tree)).toContain("Waiting for approval…");
      expect(drawn(tree)).toContain("TAKE YOUR TIME");
      expect(buttons(tree)).toEqual(["Cancel"]);
      expect(preferred(tree)).toEqual(["Cancel"]);
      expect(fields(tree)).toEqual([]);
      act(() => tree.unmount());
    });

    it("sends the address text and the yes, and the typed password is dropped", () => {
      const q = quick();
      const tree = mount(
        element({
          server: { ...SERVER, cleartext: YES },
          onQuickConnect: q.onQuickConnect,
        }),
      );
      typeInto(tree, "Password", "synthetic-pw");
      press(tree, "Quick Connect");
      expect(q.onQuickConnect.mock.calls[0][0]).toEqual({
        address: "media.example",
        cleartextConfirmation: YES,
      });
      act(() => tree.unmount());
    });

    it("both buttons are inert while a sign-in runs: a press on Quick Connect or a second Sign in sends nothing (#268)", async () => {
      let answer: (o: SignInOutcome) => void = () => undefined;
      const onSignIn = jest.fn(
        () => new Promise<SignInOutcome>((resolve) => (answer = resolve)),
      );
      const q = quick();
      const tree = mount(
        element({
          server: { ...SERVER, cleartext: YES },
          onSignIn,
          onQuickConnect: q.onQuickConnect,
        }),
      );
      typeInto(tree, "Username", "tester");
      act(() => press(tree, "Sign in"));
      act(() => press(tree, "Quick Connect"));
      act(() => press(tree, "Sign in"));
      expect(q.onQuickConnect).not.toHaveBeenCalled();
      expect(onSignIn).toHaveBeenCalledTimes(1);
      await act(async () => answer(wrong));
      // After it ends, a deliberate press works, and carries only the yes the server step recorded.
      press(tree, "Quick Connect");
      expect(q.onQuickConnect).toHaveBeenCalledTimes(1);
      expect(q.onQuickConnect.mock.calls[0][0].cleartextConfirmation).toBe(YES);
      act(() => tree.unmount());
    });

    it("a second press on Quick Connect while it starts does not start another, and no press gives a yes the server step did not", () => {
      const q = quick();
      const tree = mount(element({ onQuickConnect: q.onQuickConnect }));
      press(tree, "Quick Connect");
      expect(buttons(tree)).toEqual(["Cancel"]);
      expect(q.onQuickConnect).toHaveBeenCalledTimes(1);
      expect(q.onQuickConnect.mock.calls[0][0].cleartextConfirmation).toBe(
        undefined,
      );
      act(() => tree.unmount());
    });

    it("Cancel and Back stop it and return to the form with the focus on Quick Connect's place; Back is not Edit address", () => {
      const back = captureBack();
      const q = quick();
      const onEditAddress = jest.fn();
      const tree = mount(
        element({ onQuickConnect: q.onQuickConnect, onEditAddress }),
      );
      press(tree, "Quick Connect");
      press(tree, "Cancel");
      expect(q.cancel).toHaveBeenCalledTimes(1);
      expect(fields(tree)).toEqual(["Username", "Password"]);
      expect(preferred(tree)).toEqual(["Quick Connect"]);
      press(tree, "Quick Connect");
      expect(back.pressBack()).toBe(true);
      expect(q.cancel).toHaveBeenCalledTimes(2);
      expect(onEditAddress).not.toHaveBeenCalled();
      act(() => tree.unmount());
      back.restore();
    });

    it.each([
      [
        "The code ran out of time before it was approved. Choose Quick Connect to get a new one.",
        "Quick Connect code expired",
      ],
      [
        "The sign-in was declined on the other device. Choose Quick Connect to get a new code.",
        "Quick Connect declined",
      ],
    ])(
      "an ended code returns to the form with Fire's line %#",
      (message, details) => {
        const q = quick();
        const tree = mount(element({ onQuickConnect: q.onQuickConnect }));
        press(tree, "Quick Connect");
        q.emit({ kind: "Ended", message, needsCleartextConfirmation: false });
        expect(drawn(tree)).toContain(message);
        expect(drawn(tree)).toContain(details);
        expect(drawn(tree)).toContain("DIDN'T TAKE. AGAIN?");
        expect(fields(tree)).toEqual(["Username", "Password"]);
        expect(preferred(tree)).toEqual(["Quick Connect"]);
        act(() => tree.unmount());
      },
    );

    it.each([
      [{ kind: "Timeout", causes: [] }],
      [{ kind: "DnsFailure", causes: [] }],
      [{ kind: "NotJellyfin", causes: [] }],
      [{ kind: "ServerError", causes: [] }],
      [{ kind: "Unknown", causes: [] }],
    ] as const)(
      "a server error ends with Fire's error table text and details line %#",
      (error) => {
        const q = quick();
        const tree = mount(element({ onQuickConnect: q.onQuickConnect }));
        press(tree, "Quick Connect");
        q.emit({
          kind: "Ended",
          message: "older wording",
          error,
          needsCleartextConfirmation: false,
        });
        const copy = copyFor(error);
        expect(drawn(tree)).toContain(copy.message);
        expect(drawn(tree)).toContain(copy.details);
        expect(drawn(tree)).not.toContain("older wording");
        act(() => tree.unmount());
      },
    );

    it("a Quick Connect the server failed offers Edit address, as a sign-in does, and typing clears it", () => {
      const q = quick();
      const tree = mount(element({ onQuickConnect: q.onQuickConnect }));
      press(tree, "Quick Connect");
      q.emit({
        kind: "Ended",
        message: "x",
        error: { kind: "DnsFailure", causes: [] },
        needsCleartextConfirmation: false,
      });
      expect(preferred(tree)).toEqual(["Edit address"]);
      typeInto(tree, "Username", "t");
      expect(buttons(tree)).not.toContain("Edit address");
      act(() => tree.unmount());
    });

    it("a Quick Connect that timed out leaves the focus on Password, with Edit address offered", () => {
      const q = quick();
      const tree = mount(element({ onQuickConnect: q.onQuickConnect }));
      press(tree, "Quick Connect");
      q.emit({
        kind: "Ended",
        message: "x",
        error: { kind: "Timeout", causes: [] },
        needsCleartextConfirmation: false,
      });
      expect(preferred(tree)).toEqual(["Password"]);
      expect(buttons(tree)).toContain("Edit address");
      act(() => tree.unmount());
    });

    it("typing clears an expired Quick Connect's line", () => {
      const q = quick();
      const tree = mount(element({ onQuickConnect: q.onQuickConnect }));
      press(tree, "Quick Connect");
      q.emit({
        kind: "Ended",
        message: QUICK_CONNECT_TEXT.expired,
        needsCleartextConfirmation: false,
      });
      typeInto(tree, "Username", "t");
      expect(drawn(tree)).not.toContain(QUICK_CONNECT_TEXT.expired);
      act(() => tree.unmount());
    });

    it("a blank username clears what a Quick Connect ended with", async () => {
      const q = quick();
      const tree = mount(element({ onQuickConnect: q.onQuickConnect }));
      press(tree, "Quick Connect");
      q.emit({
        kind: "Ended",
        message: QUICK_CONNECT_TEXT.expired,
        needsCleartextConfirmation: false,
      });
      await signIn(tree);
      expect(drawn(tree)).not.toContain(QUICK_CONNECT_TEXT.expired);
      expect(drawn(tree)).toContain("Type your username, then choose Sign in.");
      act(() => tree.unmount());
    });

    it("Quick Connect off over plain http keeps the line that does not point to a password", () => {
      const q = quick();
      const tree = mount(element({ onQuickConnect: q.onQuickConnect }));
      press(tree, "Quick Connect");
      q.emit({
        kind: "Ended",
        message: QUICK_CONNECT_OFF,
        error: { kind: "QuickConnectDisabled", causes: [] },
        needsCleartextConfirmation: false,
      });
      expect(drawn(tree)).toContain(QUICK_CONNECT_OFF);
      expect(drawn(tree)).not.toContain("username and password instead");
      expect(drawn(tree)).toContain("Quick Connect disabled");
      act(() => tree.unmount());
    });

    it("a server with Quick Connect off says so with Fire's details line, and the focus goes to the password", () => {
      const q = quick();
      const tree = mount(element({ onQuickConnect: q.onQuickConnect }));
      press(tree, "Quick Connect");
      q.emit({
        kind: "Ended",
        message:
          "Quick Connect is turned off on this server. Sign in with your username and password instead.",
        needsCleartextConfirmation: false,
      });
      expect(drawn(tree)).toContain("Quick Connect disabled");
      expect(drawn(tree)).not.toContain("AGAIN?");
      // Above the fields, on screen with the focus on Password.
      expect(drawn(tree).indexOf("Quick Connect disabled")).toBeLessThan(
        drawn(tree).indexOf("Username"),
      );
      expect(preferred(tree)).toEqual(["Password"]);
      act(() => tree.unmount());
    });

    it("leaving the screen stops a code that is still waiting", () => {
      const q = quick();
      const tree = mount(element({ onQuickConnect: q.onQuickConnect }));
      press(tree, "Quick Connect");
      act(() => tree.unmount());
      expect(q.cancel).toHaveBeenCalled();
    });
  });

  it("Next on the username moves to the password", () => {
    const tree = mount(element());
    const password = tree.root.find(
      (n) =>
        n.props["aria-label"] === "Password" &&
        n.props.placeholder !== undefined,
    );
    const focus = jest.spyOn(password.instance as { focus(): void }, "focus");
    const username = tree.root.find(
      (n) =>
        n.props["aria-label"] === "Username" &&
        typeof n.props.onSubmitEditing === "function",
    );
    act(() => username.props.onSubmitEditing());
    expect(focus).toHaveBeenCalledTimes(1);
    act(() => tree.unmount());
  });

  it.each([
    ["The server no longer accepts this sign-in.", "Session expired"],
    [
      "The server at this address is not the one you signed in to before.",
      "Server changed",
    ],
  ])(
    "the launch's refusal line has Fire's details line: %s",
    (notice, details) => {
      const tree = mount(element({ notice }));
      expect(drawn(tree)).toContain(notice);
      expect(drawn(tree)).toContain(details);
      act(() => tree.unmount());
    },
  );

  it("Back is the step before (Edit address)", () => {
    const back = captureBack();
    const onEditAddress = jest.fn();
    const tree = mount(element({ onEditAddress }));
    expect(back.pressBack()).toBe(true);
    expect(onEditAddress).toHaveBeenCalledTimes(1);
    act(() => tree.unmount());
    back.restore();
  });

  it("keeps its content to the safe area of the slate's opening, with Stan's column kept clear (5% by default, 1.5% on Edge)", async () => {
    const { width } = Dimensions.get("window");
    const bounds = tubeBounds(TUBES.slate);
    const k = width / DESIGN_WIDTH;
    const dp = dpFor(width);
    for (const [stored, share] of FIT_CASES) {
      let tree!: ReactTestRenderer;
      await act(async () => {
        tree = create(withFit(element(), stored));
      });
      const side = Math.round(bounds.width * k * share);
      const edge = Math.round(bounds.height * k * share);
      expect(slateRoom(tree)).toMatchObject({
        paddingLeft: side,
        // Stan's host (320 dp) and a 24 dp gap, in the window's scale, beyond the safe area on the right.
        paddingRight: side + dp(344),
        paddingTop: edge,
        paddingBottom: Math.max(edge, dp(24)),
      });
      act(() => tree.unmount());
    }
  });

  it("stands on the slate, the headline held above what scrolls, in the set's night look whatever the appearance (Fire)", async () => {
    let tree!: ReactTestRenderer;
    await act(async () => {
      tree = create(withTheme(element(), "light"));
    });
    const scrolled = tree.root.findAll(
      (n) => n.props.testID === "setup-content",
    )[0];
    expect(scrolled.findAll((n) => n.props.role === "heading")).toHaveLength(0);
    expect(tree.root.findAll((n) => n.props.role === "heading")).not.toEqual(
      [],
    );
    const field = tree.root.find(
      (n) =>
        (n.type as unknown) === "TextInput" &&
        n.props["aria-label"] === "Username",
    );
    expect(flatStyle(field.props.style)).toMatchObject({
      color: SET_COLORS.dark.textPrimary,
      backgroundColor: SET_COLORS.dark.fieldFill,
      borderColor: SET_COLORS.dark.fieldBorder,
    });
    act(() => tree.unmount());
  });

  it("draws the Quick Connect code in the set's cream", () => {
    let emit: (view: QuickConnectView) => void = () => undefined;
    const tree = mount(
      element({
        onQuickConnect: (_, onView) => {
          emit = onView;
          return { cancel: () => undefined, finished: Promise.resolve() };
        },
      }),
    );
    press(tree, "Quick Connect");
    act(() => emit({ kind: "Code", code: "123456" }));
    const code = tree.root.findAll(
      (n) => n.props.testID === "quick-connect-code",
    )[0];
    expect(flatStyle(code.props.style).color).toBe(SET_COLORS.dark.textPrimary);
    act(() => tree.unmount());
  });
});
