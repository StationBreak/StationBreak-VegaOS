// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The steps before the library picker, in the order the Fire app's navigation graph has them. Synthetic values only.

import React from "react";
import { act } from "react-test-renderer";
import { serverAddress } from "@stationbreak/core";
import type { ProbeOutcome } from "../session";
import { SetupFlow, type SetupStart } from "./SetupFlow";
import {
  buttons,
  captureBack,
  drawn,
  fields,
  mount,
  preferred,
  reachable,
  press,
  type as typeInto,
  valueOf,
} from "./testing";

// The package is interface-only under Jest.
jest.mock("@amazon-devices/react-native-kepler", () => ({
  TVFocusGuideView: "TVFocusGuideView",
  useTVEventHandler: () => undefined,
}));

const FOUND: ProbeOutcome = {
  ok: true,
  name: "Synthetic",
  version: "12.0.0",
  byFallback: false,
};
const BOTH = { password: true, quickConnect: true, unavailableReason: null };

function flow(
  o: {
    initialAddress?: string | null;
    start?: SetupStart;
    probe?: (typed: string) => Promise<ProbeOutcome>;
    notice?: string | null;
    accepted?: ReturnType<typeof serverAddress>;
  } = {},
) {
  const probe = jest.fn(o.probe ?? (() => Promise.resolve(FOUND)));
  const onSignIn = jest.fn(() => Promise.resolve({ ok: true } as const));
  const onFirstRun = jest.fn();
  const remember = jest.fn();
  const tree = mount(
    <SetupFlow
      probe={probe}
      remember={remember}
      onFirstRun={onFirstRun}
      onSignIn={onSignIn}
      onLeave={() => undefined}
      availability={() => BOTH}
      onQuickConnect={() => ({
        cancel: () => undefined,
        finished: Promise.resolve(),
      })}
      initialAddress={o.initialAddress ?? null}
      start={o.start}
      notice={o.notice}
      accepted={o.accepted}
    />,
  );
  return { tree, probe, onSignIn, onFirstRun, remember };
}

/** Lets the launch check's answer arrive. */
const settle = () => act(async () => undefined);

describe("the setup flow", () => {
  it("opens on Welcome when no server is stored, then the server step (Step 1 of 3), then sign-in (Step 2 of 3)", async () => {
    const { tree, onSignIn } = flow();
    expect(buttons(tree)).toEqual(["Get started"]);
    expect(drawn(tree)).not.toContain("Step ");
    press(tree, "Get started");
    expect(drawn(tree)).toContain("Step 1 of 3");
    expect(preferred(tree)).toEqual(["Server address"]);
    typeInto(tree, "Server address", "media.example");
    await act(async () => {
      press(tree, "Test");
    });
    press(tree, "Continue");
    expect(drawn(tree)).toContain("Step 2 of 3");
    expect(drawn(tree)).toContain("Sign in to Synthetic");
    typeInto(tree, "Username", "tester");
    typeInto(tree, "Password", "synthetic-pw");
    await act(async () => {
      press(tree, "Sign in");
    });
    expect(onSignIn).toHaveBeenCalledWith({
      address: "media.example",
      username: "tester",
      password: "synthetic-pw",
      cleartextConfirmation: undefined,
    });
    act(() => tree.unmount());
  });

  it("tells the App whether this flow began at Welcome, for the picker's step line", async () => {
    const first = flow();
    press(first.tree, "Get started");
    typeInto(first.tree, "Server address", "media.example");
    await act(async () => {
      press(first.tree, "Test");
    });
    press(first.tree, "Continue");
    expect(first.onFirstRun).toHaveBeenLastCalledWith(true);
    act(() => first.tree.unmount());

    const later = flow({ initialAddress: "media.example" });
    await settle();
    expect(drawn(later.tree)).toContain("Sign in to Synthetic");
    expect(later.onFirstRun).toHaveBeenLastCalledWith(false);
    act(() => later.tree.unmount());
  });

  it("Back from the server step returns to Welcome, and Welcome leaves the app (Back is not taken)", () => {
    const back = captureBack();
    const { tree } = flow();
    press(tree, "Get started");
    expect(back.pressBack()).toBe(true);
    expect(buttons(tree)).toEqual(["Get started"]);
    expect(back.pressBack()).toBe(false);
    act(() => tree.unmount());
    back.restore();
  });

  it("Back from sign-in is the server step, with the address kept (Edit address)", async () => {
    const back = captureBack();
    const { tree, remember } = flow();
    press(tree, "Get started");
    typeInto(tree, "Server address", "media.example");
    await act(async () => {
      press(tree, "Test");
    });
    press(tree, "Continue");
    expect(remember).toHaveBeenCalledWith("media.example");
    expect(back.pressBack()).toBe(true);
    expect(drawn(tree)).toContain("Connect to your Jellyfin server");
    expect(drawn(tree)).toContain("Step 1 of 3");
    expect(valueOf(tree, "Server address")).toBe("media.example");
    // As Fire's screen popped back to: the answer is still there, with Continue focused.
    expect(drawn(tree)).toContain("Found Synthetic");
    expect(preferred(tree)).toEqual(["Continue"]);
    press(tree, "Continue");
    expect(drawn(tree)).toContain("Sign in to Synthetic");
    act(() => tree.unmount());
    back.restore();
  });

  it("an accepted unencrypted connection reaches sign-in as the yes for that address", async () => {
    const cleartext = {
      address: serverAddress("Http", "media.example", 8096),
      label: "http://media.example:8096",
    };
    const { tree, onSignIn } = flow({
      probe: () => Promise.resolve({ ...FOUND, cleartext } as ProbeOutcome),
    });
    press(tree, "Get started");
    typeInto(tree, "Server address", "http://media.example:8096");
    await act(async () => {
      press(tree, "Test");
    });
    press(tree, "Connect anyway");
    press(tree, "Continue");
    expect(drawn(tree)).toContain("Not encrypted (http)");
    typeInto(tree, "Username", "tester");
    await act(async () => {
      press(tree, "Sign in");
    });
    expect((onSignIn.mock.calls[0] as unknown[])[0]).toMatchObject({
      cleartextConfirmation: cleartext,
    });
    act(() => tree.unmount());
  });

  describe("with a stored server", () => {
    it("asks it once at launch, then opens sign-in for it with no step marker and the refusal line", async () => {
      const { tree, probe } = flow({
        initialAddress: "https://media.example",
        notice: "The server no longer accepts this sign-in.",
      });
      expect(drawn(tree)).toContain("Checking your server…");
      await settle();
      expect(probe).toHaveBeenCalledTimes(1);
      expect(probe).toHaveBeenCalledWith("https://media.example");
      expect(drawn(tree)).toContain("Sign in to Synthetic");
      expect(drawn(tree)).not.toContain("Step ");
      expect(drawn(tree)).toContain(
        "The server no longer accepts this sign-in.",
      );
      expect(fields(tree)).toEqual(["Username", "Password"]);
      act(() => tree.unmount());
    });

    const unreachable: ProbeOutcome = {
      ok: false,
      error: { kind: "Timeout", causes: [] },
    };

    it("a server that cannot be asked shows Can't connect, with Retry focused; Retry asks again", async () => {
      const back = captureBack();
      const answers = [unreachable, unreachable, FOUND];
      const { tree, probe } = flow({
        initialAddress: "https://media.example",
        probe: () => Promise.resolve(answers.shift()!),
      });
      await settle();
      expect(drawn(tree)).toContain("Can’t connect to your server");
      expect(buttons(tree)).toEqual(["Retry", "Change server"]);
      expect(preferred(tree)).toEqual(["Retry"]);
      // Nothing is beneath it: Back leaves the app.
      expect(back.pressBack()).toBe(false);
      press(tree, "Retry");
      expect(drawn(tree)).toContain("Checking your server…");
      await settle();
      expect(preferred(tree)).toEqual(["Retry"]);
      press(tree, "Retry");
      await settle();
      expect(drawn(tree)).toContain("Sign in to Synthetic");
      expect(probe).toHaveBeenCalledTimes(3);
      act(() => tree.unmount());
      back.restore();
    });

    it("a launch check that throws shows Can't connect, not a check that never ends, and Retry asks again", async () => {
      let asked = 0;
      const { tree, probe } = flow({
        initialAddress: "https://media.example",
        probe: () =>
          asked++ === 0
            ? Promise.reject(new Error("synthetic"))
            : Promise.resolve(FOUND),
      });
      await settle();
      expect(drawn(tree)).toContain("Can’t connect to your server");
      expect(drawn(tree)).not.toContain("synthetic");
      expect(preferred(tree)).toEqual(["Retry"]);
      press(tree, "Retry");
      await settle();
      expect(drawn(tree)).toContain("Sign in to Synthetic");
      expect(probe).toHaveBeenCalledTimes(2);
      act(() => tree.unmount());
    });

    it("Change server there opens the server step with the address, and drops the refusal line", async () => {
      const back = captureBack();
      const answers = [unreachable, FOUND];
      const { tree } = flow({
        initialAddress: "https://media.example",
        notice: "The server no longer accepts this sign-in.",
        probe: () => Promise.resolve(answers.shift()!),
      });
      await settle();
      press(tree, "Change server");
      expect(drawn(tree)).toContain("Connect to your Jellyfin server");
      expect(drawn(tree)).not.toContain("Step ");
      expect(valueOf(tree, "Server address")).toBe("https://media.example");
      expect(back.pressBack()).toBe(false);
      await act(async () => {
        press(tree, "Test");
      });
      press(tree, "Continue");
      expect(drawn(tree)).toContain("Sign in to Synthetic");
      expect(drawn(tree)).not.toContain(
        "The server no longer accepts this sign-in.",
      );
      act(() => tree.unmount());
      back.restore();
    });

    it("a stored http address asks for its yes again, on the server step", async () => {
      const cleartext = {
        address: serverAddress("Http", "media.example", 8096),
        label: "http://media.example:8096",
      };
      const { tree } = flow({
        initialAddress: "http://media.example:8096",
        probe: () => Promise.resolve({ ...FOUND, cleartext } as ProbeOutcome),
      });
      await settle();
      expect(reachable(tree)).toEqual(["Cancel", "Connect anyway"]);
      expect(preferred(tree)).toEqual(["Cancel"]);
      act(() => tree.unmount());
    });

    it.each([
      ["the accepted address goes to sign-in", "media.example", 8096, true],
      ["another host still asks", "other.example", 8096, false],
      ["another port still asks", "media.example", 8097, false],
    ])("after Switch user, %s", async (_name, host, port, skips) => {
      const cleartext = {
        address: serverAddress("Http", "media.example", 8096),
        label: "http://media.example:8096",
      };
      const { tree, onSignIn } = flow({
        initialAddress: "http://media.example:8096",
        accepted: serverAddress("Http", host, port),
        probe: () => Promise.resolve({ ...FOUND, cleartext } as ProbeOutcome),
      });
      await settle();
      if (!skips) {
        expect(reachable(tree)).toEqual(["Cancel", "Connect anyway"]);
      } else {
        expect(drawn(tree)).toContain("Not encrypted (http)");
        typeInto(tree, "Username", "tester");
        await act(async () => {
          press(tree, "Sign in");
        });
        expect((onSignIn.mock.calls[0] as unknown[])[0]).toMatchObject({
          cleartextConfirmation: cleartext,
        });
      }
      act(() => tree.unmount());
    });

    it("after a sign-out (or Change server) opens the server step with the stored address, and asks nothing", () => {
      const { tree, probe } = flow({
        initialAddress: "https://media.example",
        start: "serverScreen",
      });
      expect(drawn(tree)).toContain("Connect to your Jellyfin server");
      expect(valueOf(tree, "Server address")).toBe("https://media.example");
      expect(drawn(tree)).not.toContain("Step ");
      expect(probe).not.toHaveBeenCalled();
      act(() => tree.unmount());
    });

    // The app passes a new `probe` on every draw, and it draws while the answer is on its way (a sign-out does).
    it("a redraw during the launch check neither drops the answer nor asks again", async () => {
      let answer: (o: ProbeOutcome) => void = () => undefined;
      const probe = jest.fn(
        (_typed: string) =>
          new Promise<ProbeOutcome>((resolve) => (answer = resolve)),
      );
      const element = () => (
        <SetupFlow
          probe={(typed: string) => probe(typed)}
          remember={() => undefined}
          onSignIn={() => Promise.resolve({ ok: true })}
          onLeave={() => undefined}
          availability={() => BOTH}
          onQuickConnect={() => ({
            cancel: () => undefined,
            finished: Promise.resolve(),
          })}
          initialAddress="https://media.example"
        />
      );
      const tree = mount(element());
      act(() => tree.update(element()));
      await act(async () => answer(FOUND));
      expect(drawn(tree)).toContain("Sign in to Synthetic");
      expect(probe).toHaveBeenCalledTimes(1);
      act(() => tree.unmount());
    });

    it("leaving during the launch check changes nothing when the answer comes", async () => {
      let answer: (o: ProbeOutcome) => void = () => undefined;
      const { tree } = flow({
        initialAddress: "https://media.example",
        probe: () => new Promise((resolve) => (answer = resolve)),
      });
      act(() => tree.unmount());
      await act(async () => answer(FOUND));
    });
  });
});

// Fire's `SessionEnded` line: "typing clears it, like any message about an attempt", and a new server step drops it.
describe("the sign-in screen's notice", () => {
  const LINE = "The server no longer accepts this sign-in.";
  const open = async () => {
    const { tree } = flow({ initialAddress: "media.example", notice: LINE });
    await settle();
    expect(drawn(tree)).toContain(LINE);
    return tree;
  };

  it.each(["Username", "Password"])(
    "goes when %s is typed in",
    async (field) => {
      const tree = await open();
      typeInto(tree, field, "a");
      expect(drawn(tree)).not.toContain(LINE);
      act(() => tree.unmount());
    },
  );

  it.each(["Username", "Password"])(
    "stays on a %s change event that changes nothing",
    async (field) => {
      const tree = await open();
      typeInto(tree, field, "");
      expect(drawn(tree)).toContain(LINE);
      act(() => tree.unmount());
    },
  );

  it("goes on Sign in", async () => {
    const tree = await open();
    await act(async () => {
      press(tree, "Sign in");
    });
    expect(drawn(tree)).not.toContain(LINE);
    act(() => tree.unmount());
  });

  it("goes on Quick Connect, and is still gone once it is cancelled", async () => {
    const tree = await open();
    press(tree, "Quick Connect");
    press(tree, "Cancel");
    expect(drawn(tree)).toContain("Sign in to Synthetic");
    expect(drawn(tree)).not.toContain(LINE);
    act(() => tree.unmount());
  });

  it("stays through Show, and does not come back after Edit address", async () => {
    const back = captureBack();
    const tree = await open();
    press(tree, "Show password");
    expect(drawn(tree)).toContain(LINE);
    act(() => {
      back.pressBack();
    });
    await act(async () => {
      press(tree, "Test");
    });
    press(tree, "Continue");
    expect(drawn(tree)).toContain("Sign in to Synthetic");
    expect(drawn(tree)).not.toContain(LINE);
    act(() => tree.unmount());
    back.restore();
  });
});
