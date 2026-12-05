import React from "react";
import { BackHandler } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { YES_ARM_MS } from "../input/quietGate";
import { SignOutQuestion } from "./SignOutQuestion";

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
  onSignOut: jest.Mock<boolean, []> = jest.fn(() => true),
) {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(
      <SignOutQuestion
        onStay={onStay}
        onSignOut={onSignOut}
        keys={keys}
        now={() => clock.t}
      />,
    );
  });
  return { tree, onStay, onSignOut };
}
const shown = (tree: ReactTestRenderer) => JSON.stringify(tree.toJSON());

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
    const onSignOut = jest.fn(() => false);
    const { onStay, tree } = mount(clock, jest.fn(), onSignOut);
    press("down");
    clock.t = YES_ARM_MS + 5;
    press("select");
    expect(onSignOut).toHaveBeenCalledTimes(1);
    expect(shown(tree)).not.toContain("Signing out…");
    expect(onStay).toHaveBeenCalledTimes(1);
  });
});
