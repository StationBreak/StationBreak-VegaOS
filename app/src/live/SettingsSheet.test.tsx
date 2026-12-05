import React from "react";
import { BackHandler } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { SettingsSheet } from "./SettingsSheet";

let back: () => boolean = () => false;
const remove = jest.fn();
beforeEach(() => {
  remove.mockClear();
  jest.spyOn(BackHandler, "addEventListener").mockImplementation((_e, h) => {
    back = h as () => boolean;
    return { remove } as unknown as ReturnType<
      typeof BackHandler.addEventListener
    >;
  });
});
afterEach(() => jest.restoreAllMocks());

const keys: { current: ((eventType: string) => void) | null } = {
  current: null,
};
beforeEach(() => {
  keys.current = null;
});
const press = (eventType: string) =>
  act(() => {
    keys.current?.(eventType);
  });
const text = (tree: ReactTestRenderer) =>
  tree.root
    .findAll((n) => (n.type as unknown) === "Text")
    .map((n) => n.children.join(""))
    .join("|");

function mount(over: Partial<React.ComponentProps<typeof SettingsSheet>> = {}) {
  const onClose = jest.fn();
  const onRow = jest.fn();
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(
      <SettingsSheet onClose={onClose} onRow={onRow} keys={keys} {...over} />,
    );
  });
  return { tree, onClose, onRow };
}

describe("SettingsSheet", () => {
  it("says Settings, the Account group and the Sign out row, with the hint row", () => {
    const { tree } = mount();
    const t = text(tree);
    expect(t).toContain("Settings");
    expect(t).toContain("ACCOUNT");
    expect(t).toContain("Sign out");
    expect(t).toContain("OK Choose");
    expect(t).toContain("Back Close");
  });

  it("Select on Sign out asks for it, and the sheet stays open (the question comes over it)", () => {
    const { onRow, onClose } = mount();
    press("select");
    expect(onRow).toHaveBeenCalledWith("signOut");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("Back (the key and the platform's) closes, and the platform's Back is consumed", () => {
    const { onClose } = mount();
    expect(back()).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("a key that is not Up, Down or Select asks for nothing", () => {
    const { onRow, onClose } = mount();
    press("left");
    press("menu");
    expect(onRow).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("while something is over it (covered) it takes no key and leaves Back to what is over it", () => {
    const { onRow, onClose } = mount({ covered: true });
    press("select");
    expect(onRow).not.toHaveBeenCalled();
    expect(back()).toBe(false);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("gives its Back handler and its key door back when it goes", () => {
    const { tree } = mount();
    expect(keys.current).not.toBeNull();
    act(() => tree.unmount());
    expect(remove).toHaveBeenCalled();
    expect(keys.current).toBeNull();
  });
});
