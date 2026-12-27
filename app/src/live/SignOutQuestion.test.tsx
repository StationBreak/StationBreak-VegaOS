import React from "react";
import { AccessibilityInfo, BackHandler } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { YES_ARM_MS } from "../input/quietGate";
import { FIT_CASES, flatStyle, marginsAt, withFit } from "../layout/testing";
import { SignOutQuestion, type SignOutStart } from "./SignOutQuestion";

// The live screen's door for the remote's presses: the question sets it while it is up (the screen passes presses only).
const keys: { current: ((eventType: string) => void) | null } = {
  current: null,
};

let back: () => boolean = () => false;
beforeEach(() => {
  jest.spyOn(BackHandler, "addEventListener").mockImplementation((_e, h) => {
    back = h as () => boolean;
    return { remove: jest.fn() } as unknown as ReturnType<
      typeof BackHandler.addEventListener
    >;
  });
});
afterEach(() => jest.restoreAllMocks());

const press = (eventType: string) =>
  act(() => {
    keys.current?.(eventType);
  });

function mount(
  clock: { t: number },
  onStay = jest.fn(),
  onSignOut: jest.Mock<SignOutStart, []> = jest.fn(() => "started"),
  serverName?: string | null,
  step: { notTold?: boolean; onGoOn?: () => void } = {},
) {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(
      <SignOutQuestion
        onStay={onStay}
        onSignOut={onSignOut}
        keys={keys}
        serverName={serverName}
        {...step}
        now={() => clock.t}
      />,
    );
  });
  return { tree, onStay, onSignOut };
}
const shown = (tree: ReactTestRenderer) => JSON.stringify(tree.toJSON());

describe("SignOutQuestion, the server could not be told (Fire NotRevoked)", () => {
  const notTold = () => {
    const onGoOn = jest.fn();
    const m = mount({ t: 0 }, jest.fn(), jest.fn(), "Home", {
      notTold: true,
      onGoOn,
    });
    return { ...m, onGoOn };
  };

  it("says so, with Fire's words, and drops the note and the answers; the hint row is Go on for OK and Back", () => {
    const { tree } = notTold();
    const text = shown(tree);
    expect(text).toContain(
      "Signed out on this TV, but the server couldn't be told. Remove this TV in the server's dashboard. Press Select to go on.",
    );
    expect(text).toContain("Go on");
    for (const gone of [
      "You'll need to sign in again",
      "Stay signed in",
      "Choose",
    ]) {
      expect(text).not.toContain(gone);
    }
    expect(text.split('key-hint"').length - 1).toBe(2); // its two pairs
  });

  it("Select goes on, once", () => {
    const { onGoOn, onStay, onSignOut } = notTold();
    press("select");
    press("select");
    expect(onGoOn).toHaveBeenCalledTimes(1);
    expect(onStay).not.toHaveBeenCalled();
    expect(onSignOut).not.toHaveBeenCalled();
  });

  it("Back goes on, once, and the handler consumes the key", () => {
    const { onGoOn } = notTold();
    let consumed = false;
    act(() => {
      consumed = back();
    });
    act(() => {
      back();
    });
    expect(consumed).toBe(true);
    expect(onGoOn).toHaveBeenCalledTimes(1);
  });

  it("Up and Down do nothing", () => {
    const { onGoOn, onStay } = notTold();
    press("up");
    press("down");
    expect(onGoOn).not.toHaveBeenCalled();
    expect(onStay).not.toHaveBeenCalled();
  });
});

describe("SignOutQuestion", () => {
  it("shows the Fire's words, and no others", () => {
    const { tree } = mount({ t: 0 });
    const text = shown(tree);
    for (const s of [
      "Sign out?",
      "You'll need to sign in again on this TV.",
      "Stay signed in",
      "Sign out",
      "OK",
      "Choose",
      "Back",
    ]) {
      expect(text).toContain(s);
    }
  });

  it("Select on the opening answer stays; it does not sign out", () => {
    const { onStay, onSignOut } = mount({ t: 0 });
    press("select");
    expect(onStay).toHaveBeenCalledTimes(1);
    expect(onSignOut).not.toHaveBeenCalled();
  });

  it("Back stays signed in, and the handler consumes the key", () => {
    const { onStay } = mount({ t: 0 });
    let consumed = false;
    act(() => {
      consumed = back();
    });
    expect(consumed).toBe(true);
    expect(onStay).toHaveBeenCalledTimes(1);
  });

  it("Down then a quiet Select signs out once, and a held Select cannot repeat it", () => {
    const clock = { t: 0 };
    const { onSignOut, onStay, tree } = mount(clock);
    clock.t = 10;
    press("down");
    clock.t = 10 + 100;
    press("select");
    expect(onSignOut).not.toHaveBeenCalled();
    clock.t = 10 + 100 + YES_ARM_MS + 1;
    press("select");
    expect(onSignOut).toHaveBeenCalledTimes(1);
    press("select");
    press("select");
    expect(onSignOut).toHaveBeenCalledTimes(1);
    expect(onStay).not.toHaveBeenCalled();
    expect(shown(tree)).toContain("Signing out…");
  });

  it("keeps both answers on screen while signing out, and says which one has the focus (the Fire's Busy step)", () => {
    const clock = { t: 0 };
    const { tree } = mount(clock);
    clock.t = 10;
    press("down");
    clock.t = 10 + YES_ARM_MS + 1;
    press("select");
    const text = shown(tree);
    expect(text).toContain("Signing out…");
    expect(text).toContain("Stay signed in");
    const buttons = tree.root.findAll(
      (n) => typeof n.type === "string" && n.props.role === "button",
    );
    expect(buttons.map((b) => b.props["aria-selected"])).toEqual([false, true]);
    expect(
      tree.root.findAll(
        (n) => typeof n.type === "string" && n.props.role === "heading",
      ),
    ).toHaveLength(1);
  });

  it("announces the question, the note and the focused answer on open, and again when a failed sign-out asks again; the answers keep their roles", () => {
    const announce = jest
      .spyOn(AccessibilityInfo, "announceForAccessibility")
      .mockImplementation(() => undefined);
    // The RN jest setup's own mock keeps the calls of the tests before this one.
    announce.mockClear();
    const clock = { t: 0 };
    const onSignOut: jest.Mock<SignOutStart, []> = jest.fn(() => "threw");
    const { tree } = mount(clock, jest.fn(), onSignOut);
    const said =
      "Sign out? You'll need to sign in again on this TV. Stay signed in";
    expect(announce.mock.calls).toEqual([[said]]);
    // Each move says the answer it lands on, as Fire's focused button does.
    const voice = () =>
      tree.root.find(
        (n) => typeof n.type === "string" && n.props["aria-live"] === "polite",
      ).props["aria-label"];
    expect(voice()).toBe("Stay signed in");
    press("down");
    expect(voice()).toBe("Sign out");
    clock.t = YES_ARM_MS + 1;
    press("select");
    expect(announce.mock.calls).toEqual([[said], [said]]);
    // Only the hint row is a group (one spoken line, as Fire's is); the panel is not, so the answers keep their roles.
    expect(
      tree.root.findAll(
        (n) =>
          typeof n.type === "string" &&
          n.props.accessible === true &&
          n.props.testID !== "key-hint-row" &&
          n.props["aria-live"] !== "polite",
      ),
    ).toHaveLength(0);
    expect(
      tree.root
        .findAll((n) => typeof n.type === "string" && n.props.role === "button")
        .map((b) => b.props["aria-selected"]),
    ).toEqual([true, false]);
  });

  it("keys that are not Up, Down or Select do nothing (releases never arrive: the screen passes presses only)", () => {
    const { onStay, onSignOut } = mount({ t: 0 });
    press("left");
    press("menu");
    expect(onStay).not.toHaveBeenCalled();
    expect(onSignOut).not.toHaveBeenCalled();
  });

  it("gives its key door back when it goes", () => {
    const { tree } = mount({ t: 0 });
    expect(keys.current).not.toBeNull();
    act(() => tree.unmount());
    expect(keys.current).toBeNull();
  });

  it("while signing out, Back is consumed and does nothing", () => {
    const clock = { t: 0 };
    const { onStay } = mount(clock);
    press("down");
    clock.t = YES_ARM_MS + 5;
    press("select");
    let consumed = false;
    act(() => {
      consumed = back();
    });
    expect(consumed).toBe(true);
    expect(onStay).not.toHaveBeenCalled();
  });

  it("falls back to Stay, never stuck on Signing out…, when the sign-out did not start", () => {
    const clock = { t: 0 };
    const onSignOut = jest.fn((): SignOutStart => "none");
    const { onStay, tree } = mount(clock, jest.fn(), onSignOut);
    press("down");
    clock.t = YES_ARM_MS + 5;
    press("select");
    expect(onSignOut).toHaveBeenCalledTimes(1);
    expect(shown(tree)).not.toContain("Signing out…");
    expect(onStay).toHaveBeenCalledTimes(1);
  });

  it("says who is signed in, the server's name (never an address), under the title, and nothing when there is no name", () => {
    const named = mount({ t: 0 }, jest.fn(), undefined, "Synthetic Home");
    expect(shown(named.tree)).toContain("Signed in to Synthetic Home");
    const none = mount({ t: 0 }, jest.fn(), undefined, null);
    expect(shown(none.tree)).not.toContain("Signed in to");
    const blank = mount({ t: 0 }, jest.fn(), undefined, "  ");
    expect(shown(blank.tree)).not.toContain("Signed in to");
  });

  it("a sign-out that threw asks again on Stay signed in and says something went wrong, until the next key", () => {
    const clock = { t: 0 };
    const onSignOut = jest
      .fn<SignOutStart, []>()
      .mockReturnValueOnce("threw")
      .mockReturnValue("started");
    const { onStay, tree } = mount(clock, jest.fn(), onSignOut);
    press("down");
    clock.t = YES_ARM_MS + 5;
    press("select");
    expect(onSignOut).toHaveBeenCalledTimes(1);
    expect(onStay).not.toHaveBeenCalled();
    expect(shown(tree)).toContain("Something went wrong. Try again.");
    expect(shown(tree)).not.toContain("Signing out…");
    // Asking again: the focus is back on Stay signed in, so OK stays, and a move clears the note.
    press("down");
    expect(shown(tree)).not.toContain("Something went wrong");
    clock.t += YES_ARM_MS + 5;
    press("select");
    expect(onSignOut).toHaveBeenCalledTimes(2);
    expect(shown(tree)).toContain("Signing out…");
  });

  it("after a throw the focus is on Stay signed in: OK straight after stays signed in", () => {
    const clock = { t: 0 };
    const { onStay } = mount(
      clock,
      jest.fn(),
      jest.fn((): SignOutStart => "threw"),
    );
    press("down");
    clock.t = YES_ARM_MS + 5;
    press("select");
    press("select");
    expect(onStay).toHaveBeenCalledTimes(1);
  });

  it("collapses whitespace in the server's name and shows at most two lines, ellipsized (it is untrusted text)", () => {
    const { tree } = mount(
      { t: 0 },
      jest.fn(),
      undefined,
      "  My\n\n  Home\t Server  ",
    );
    expect(shown(tree)).toContain("Signed in to My Home Server");
    const line = tree.root
      .findAll((n) => (n.type as unknown) === "Text")
      .find((n) => String(n.children.join("")).startsWith("Signed in to"));
    expect(line?.props.numberOfLines).toBe(2);
    expect(line?.props.ellipsizeMode).toBe("tail");
  });

  it("keeps what is on its panel to the safe area of the viewer's screen fit (5% by default, 1.5% on Edge)", async () => {
    for (const [stored, share] of FIT_CASES) {
      let tree!: ReactTestRenderer;
      await act(async () => {
        tree = create(
          withFit(
            <SignOutQuestion
              onStay={jest.fn()}
              onSignOut={() => "started"}
              keys={keys}
              now={() => 0}
            />,
            stored,
          ),
        );
      });
      const panel = tree.root.find(
        (n) =>
          (n.type as unknown) === "View" &&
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
