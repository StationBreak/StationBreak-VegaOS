// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The server step against Fire's `ServerScreen`: its copy, its focus order and the Stan cue of each phase. Synthetic values only.

import type { ServerPhase } from "./serverPhase";
import React from "react";
import { StyleSheet } from "react-native";
import { act, type ReactTestRenderer } from "react-test-renderer";
import { serverAddress } from "@stationbreak/core";
import type { ProbeOutcome } from "../session";
import { copyFor } from "./errorCopy";
import { ServerScreen, type ConnectedServer } from "./ServerScreen";
import {
  buttons,
  captureBack,
  drawn,
  fields,
  hintOf,
  mount,
  preferred,
  press,
  reachable,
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
const CLEARTEXT = {
  address: serverAddress("Http", "media.example", 8096),
  label: "http://media.example:8096",
};

function setup(
  options: {
    probe?: (typed: string) => Promise<ProbeOutcome>;
    initialAddress?: string | null;
    showStep?: boolean;
  } = {},
) {
  const onContinue = jest.fn<void, [ConnectedServer, ServerPhase]>();
  const probe = jest.fn(options.probe ?? (() => Promise.resolve(FOUND)));
  const tree = mount(
    <ServerScreen
      probe={probe}
      initialAddress={options.initialAddress ?? null}
      showStep={options.showStep ?? false}
      onContinue={onContinue}
    />,
  );
  return { tree, probe, onContinue };
}

/** Types an address, presses Test, and lets the answer arrive. */
async function test(tree: ReactTestRenderer, typed = "media.example") {
  typeInto(tree, "Server address", typed);
  await act(async () => {
    press(tree, "Test");
  });
}

describe("the server step", () => {
  it("shows Fire's headline, help, field and Test, with the field focused first", () => {
    const { tree } = setup();
    const shown = drawn(tree);
    expect(shown).toContain("Connect to your Jellyfin server");
    expect(shown).toContain(
      "Use the address you open Jellyfin with in a web browser.",
    );
    // Fire's `RemoteAppTip`, under the help line.
    expect(
      shown.indexOf(
        "Tip: you can type with your phone, using the keyboard in the Fire TV app.",
      ),
    ).toBeGreaterThan(shown.indexOf("in a web browser."));
    expect(fields(tree)).toEqual(["Server address"]);
    expect(buttons(tree)).toEqual(["Test"]);
    expect(preferred(tree)).toEqual(["Server address"]);
    expect(shown).toContain(
      "For example, 192.168.1.20:8096 or media.example.com",
    );
    expect(shown).toContain("WHAT'S ON TONIGHT?");
    act(() => tree.unmount());
  });

  it("shows 'Step 1 of 3' only in a flow that began at Welcome, spoken with the headline", () => {
    const plain = setup();
    expect(drawn(plain.tree)).not.toContain("Step 1 of 3");
    const first = setup({ showStep: true });
    expect(drawn(first.tree)).toContain("Step 1 of 3");
    expect(drawn(first.tree)).toContain(
      "Step 1 of 3, Connect to your Jellyfin server",
    );
    act(() => plain.tree.unmount());
    act(() => first.tree.unmount());
  });

  it("opens with the stored address in the field", () => {
    const { tree } = setup({ initialAddress: "https://media.example" });
    expect(valueOf(tree, "Server address")).toBe("https://media.example");
    act(() => tree.unmount());
  });

  it("a blank field sends nothing and says so in Fire's words", async () => {
    const { tree, probe } = setup();
    await act(async () => {
      press(tree, "Test");
    });
    expect(probe).not.toHaveBeenCalled();
    expect(drawn(tree)).toContain(
      "Type your server’s address, then choose Test.",
    );
    expect(drawn(tree)).toContain("CAN'T PICK IT UP");
    // The focused field says it too (Fire `error(it)`), until the address is edited.
    expect(hintOf(tree, "Server address")).toBe(
      "Type your server’s address, then choose Test. Select to type with the on-screen keyboard",
    );
    typeInto(tree, "Server address", "m");
    expect(hintOf(tree, "Server address")).toBe(
      "Select to type with the on-screen keyboard",
    );
    act(() => tree.unmount());
  });

  it("an address that cannot be used is said by the field too", async () => {
    const error = { kind: "InvalidAddress", causes: [] } as const;
    const { tree } = setup({
      probe: () => Promise.resolve({ ok: false, error }),
    });
    await test(tree, "not an address");
    expect(hintOf(tree, "Server address")).toBe(
      `${copyFor(error).message} Select to type with the on-screen keyboard`,
    );
    act(() => tree.unmount());
  });

  it("Test asks the typed address (trimmed), shows Testing… with Cancel focused, then Found <name>, the version and Continue focused", async () => {
    let answer: (o: ProbeOutcome) => void = () => undefined;
    const { tree, probe, onContinue } = setup({
      probe: () => new Promise((resolve) => (answer = resolve)),
    });
    typeInto(tree, "Server address", "  media.example ");
    act(() => press(tree, "Test"));
    expect(probe).toHaveBeenCalledWith("media.example");
    expect(drawn(tree)).toContain("Testing…");
    expect(drawn(tree)).toContain("FIDDLING WITH THE AERIAL");
    expect(buttons(tree)).toEqual(["Test", "Cancel"]);
    expect(preferred(tree)).toEqual(["Cancel"]);
    await act(async () => answer(FOUND));
    expect(drawn(tree)).toContain("Found Synthetic");
    expect(drawn(tree)).toContain("Jellyfin version 12.0.0");
    expect(drawn(tree)).toContain("THERE IT IS!");
    expect(drawn(tree)).not.toContain("Not encrypted");
    expect(buttons(tree)).toEqual(["Test", "Continue"]);
    expect(preferred(tree)).toEqual(["Continue"]);
    press(tree, "Continue");
    expect(onContinue).toHaveBeenCalledWith(
      {
        address: "media.example",
        name: "Synthetic",
        cleartext: undefined,
      },
      expect.objectContaining({ kind: "Connected" }),
    );
    act(() => tree.unmount());
  });

  it("Cancel stops the Test, drops its late answer, and puts the focus on Test", async () => {
    let answer: (o: ProbeOutcome) => void = () => undefined;
    const { tree } = setup({
      probe: () => new Promise((resolve) => (answer = resolve)),
    });
    typeInto(tree, "Server address", "media.example");
    act(() => press(tree, "Test"));
    act(() => press(tree, "Cancel"));
    expect(buttons(tree)).toEqual(["Test"]);
    expect(preferred(tree)).toEqual(["Test"]);
    expect(drawn(tree)).toContain("WHAT'S ON TONIGHT?");
    await act(async () => answer(FOUND));
    expect(drawn(tree)).not.toContain("Found Synthetic");
    act(() => tree.unmount());
  });

  it("editing the address after a result clears the result", async () => {
    const { tree } = setup();
    await test(tree);
    expect(drawn(tree)).toContain("Found Synthetic");
    typeInto(tree, "Server address", "other.example");
    expect(drawn(tree)).not.toContain("Found Synthetic");
    expect(buttons(tree)).toEqual(["Test"]);
    act(() => tree.unmount());
  });

  it("collapses whitespace in the server's name before showing it", async () => {
    const { tree, onContinue } = setup({
      probe: () =>
        Promise.resolve({ ...FOUND, name: "  My \n Server " } as ProbeOutcome),
    });
    await test(tree);
    expect(drawn(tree)).toContain("Found My Server");
    press(tree, "Continue");
    expect(onContinue.mock.calls[0][0].name).toBe("My Server");
    act(() => tree.unmount());
  });

  describe("plain http", () => {
    const asks = (byFallback: boolean): ProbeOutcome =>
      ({ ...FOUND, byFallback, cleartext: CLEARTEXT }) as ProbeOutcome;

    it("asks in a dialog with Fire's words: Cancel first and focused, then Connect anyway; Stan stands down", async () => {
      const { tree } = setup({ probe: () => Promise.resolve(asks(false)) });
      await test(tree, "http://media.example:8096");
      const shown = drawn(tree);
      expect(shown).toContain("Connect without encryption?");
      expect(shown).toContain(
        "This address uses http, so nothing sent to it is encrypted. Anyone on the network between this TV and the server could read your password.",
      );
      expect(reachable(tree)).toEqual(["Cancel", "Connect anyway"]);
      expect(preferred(tree)).toEqual(["Cancel"]);
      expect(shown).not.toContain("THERE IT IS!");
      act(() => tree.unmount());
    });

    it("draws the server screen behind the dialog, dimmed with black at 60% and out of the remote's reach", async () => {
      const { tree } = setup({ probe: () => Promise.resolve(asks(false)) });
      await test(tree, "http://media.example:8096");
      expect(drawn(tree)).toContain("Connect to your Jellyfin server");
      expect(valueOf(tree, "Server address")).toBe("http://media.example:8096");
      expect(buttons(tree)).toEqual(["Test", "Cancel", "Connect anyway"]);
      expect(reachable(tree)).toEqual(["Cancel", "Connect anyway"]);
      // And out of a screen reader's.
      const hidden = () => {
        const { props } = tree.root.findByProps({ testID: "server-behind" });
        return [props["aria-hidden"], props.importantForAccessibility];
      };
      expect(hidden()).toEqual([true, "no-hide-descendants"]);
      const dialog = tree.root.findByProps({ testID: "cleartext-dialog" });
      expect(StyleSheet.flatten(dialog.props.style)).toMatchObject({
        position: "absolute",
        backgroundColor: "rgba(0, 0, 0, 0.6)",
      });
      press(tree, "Cancel");
      expect(hidden()).toEqual([false, "auto"]);
      expect(reachable(tree)).toEqual(["Server address", "Test"]);
      act(() => tree.unmount());
    });

    it("has its own wording when http was reached by falling back", async () => {
      const { tree } = setup({ probe: () => Promise.resolve(asks(true)) });
      await test(tree);
      expect(drawn(tree)).toContain(
        "StationBreak couldn’t connect securely, so it tried http. If you continue, anyone on the network between this TV and the server could read your password.",
      );
      act(() => tree.unmount());
    });

    it("Cancel and Back go back to the field's screen with the text kept and the focus on Test", async () => {
      const back = captureBack();
      const { tree } = setup({ probe: () => Promise.resolve(asks(false)) });
      await test(tree, "http://media.example:8096");
      press(tree, "Cancel");
      expect(valueOf(tree, "Server address")).toBe("http://media.example:8096");
      expect(preferred(tree)).toEqual(["Test"]);
      await act(async () => {
        press(tree, "Test");
      });
      expect(reachable(tree)).toEqual(["Cancel", "Connect anyway"]);
      expect(back.pressBack()).toBe(true);
      expect(buttons(tree)).toEqual(["Test"]);
      expect(preferred(tree)).toEqual(["Test"]);
      act(() => tree.unmount());
      back.restore();
    });

    it("Connect anyway goes on to Found <name> with 'Not encrypted (http)', and hands the yes on for that address", async () => {
      const { tree, onContinue } = setup({
        probe: () => Promise.resolve(asks(false)),
      });
      await test(tree, "http://media.example:8096");
      press(tree, "Connect anyway");
      expect(drawn(tree)).toContain("Found Synthetic");
      expect(drawn(tree)).toContain("Not encrypted (http)");
      expect(preferred(tree)).toEqual(["Continue"]);
      press(tree, "Continue");
      expect(onContinue).toHaveBeenCalledWith(
        {
          address: "http://media.example:8096",
          name: "Synthetic",
          cleartext: CLEARTEXT,
        },
        expect.objectContaining({ kind: "Connected" }),
      );
      act(() => tree.unmount());
    });
  });

  describe("errors", () => {
    const fails = (
      kind: "Timeout" | "TlsUntrusted" | "InvalidAddress" | "NotJellyfin",
    ): ProbeOutcome => ({
      ok: false,
      error:
        kind === "TlsUntrusted"
          ? { kind, causes: [], certificate: null }
          : { kind, causes: [] },
    });

    it("a network error says what happened, with a details line, Retry (focused) then Edit address", async () => {
      const { tree, probe } = setup({
        probe: () => Promise.resolve(fails("Timeout")),
      });
      await test(tree);
      expect(drawn(tree)).toContain(
        "The server didn’t answer in time. Check that it is turned on and on the same network.",
      );
      expect(drawn(tree)).toContain("Timed out");
      expect(drawn(tree)).toContain("CAN'T PICK IT UP");
      expect(buttons(tree)).toEqual(["Test", "Retry", "Edit address"]);
      expect(preferred(tree)).toEqual(["Retry"]);
      await act(async () => {
        press(tree, "Retry");
      });
      expect(probe).toHaveBeenCalledTimes(2);
      act(() => tree.unmount());
    });

    it("stands on the slate with the headline held above what scrolls, and gives up the help and tip (Fire)", async () => {
      const { tree } = setup({
        probe: () =>
          Promise.resolve({
            ok: false,
            error: { kind: "Timeout", causes: [] },
          }),
      });
      const help = "Use the address you open Jellyfin with";
      const scrolled = () =>
        JSON.stringify(
          tree.root
            .findAll((n) => n.props.testID === "setup-content")[0]
            .findAll((n) => typeof n.props.children === "string")
            .map((n) => n.props.children as string),
        );
      expect(scrolled()).toContain(help);
      expect(scrolled()).not.toContain("Connect to your Jellyfin server");
      await test(tree);
      expect(drawn(tree)).not.toContain(help);
      expect(drawn(tree)).not.toContain("Tip:");
      expect(drawn(tree)).toContain("Connect to your Jellyfin server");
      act(() => tree.unmount());
    });

    it("Edit address puts the focus back on the field and keeps the text", async () => {
      const { tree } = setup({
        probe: () => Promise.resolve(fails("Timeout")),
      });
      await test(tree);
      press(tree, "Edit address");
      expect(preferred(tree)).toEqual(["Server address"]);
      expect(valueOf(tree, "Server address")).toBe("media.example");
      expect(buttons(tree)).toEqual(["Test"]);
      act(() => tree.unmount());
    });

    it("a certificate error is a dead end here: Edit address only (no trust screen on Vega)", async () => {
      const { tree } = setup({
        probe: () => Promise.resolve(fails("TlsUntrusted")),
      });
      await test(tree);
      expect(drawn(tree)).toContain(
        "This TV doesn’t trust the server’s security certificate.",
      );
      expect(drawn(tree)).toContain("Certificate not trusted");
      expect(buttons(tree)).toEqual(["Test", "Edit address"]);
      expect(preferred(tree)).toEqual(["Edit address"]);
      expect(drawn(tree)).not.toContain("Trust this certificate");
      act(() => tree.unmount());
    });

    it("an address that does not parse shows its line under the field and keeps the field focused", async () => {
      const { tree } = setup({
        probe: () => Promise.resolve(fails("InvalidAddress")),
      });
      await test(tree);
      expect(drawn(tree)).toContain(
        "That doesn’t look like a server address. Use a name or an IP address, with a port if the server needs one.",
      );
      expect(buttons(tree)).toEqual(["Test"]);
      expect(preferred(tree)).toEqual(["Server address"]);
      expect(drawn(tree)).toContain("CAN'T PICK IT UP");
      act(() => tree.unmount());
    });

    it("a probe that throws is the unknown error, not a hung screen", async () => {
      const { tree } = setup({
        probe: () => Promise.reject(new Error("synthetic")),
      });
      await test(tree);
      expect(drawn(tree)).toContain("Unknown error");
      expect(drawn(tree)).not.toContain("synthetic");
      act(() => tree.unmount());
    });
  });

  it("opens on a result that is already known (launch found the stored server needs its yes again)", () => {
    const tree = mount(
      <ServerScreen
        probe={() => Promise.resolve(FOUND)}
        initialAddress="http://media.example:8096"
        showStep={false}
        onContinue={() => undefined}
        initialPhase={{
          kind: "ConfirmCleartext",
          found: {
            name: "Synthetic",
            version: "12.0.0",
            byFallback: false,
            cleartext: CLEARTEXT,
          },
        }}
      />,
    );
    expect(reachable(tree)).toEqual(["Cancel", "Connect anyway"]);
    expect(preferred(tree)).toEqual(["Cancel"]);
    press(tree, "Connect anyway");
    expect(preferred(tree)).toEqual(["Continue"]);
    act(() => tree.unmount());
  });
});
