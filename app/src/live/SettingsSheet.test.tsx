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
      <SettingsSheet
        onClose={onClose}
        onRow={onRow}
        keys={keys}
        libraries
        {...over}
      />,
    );
  });
  return { tree, onClose, onRow };
}

describe("SettingsSheet", () => {
  it("says Settings, the Library group with the Libraries link (a chevron), the Account group and the Sign out row, with the hint row", () => {
    const { tree } = mount();
    const t = text(tree);
    expect(t).toContain("Settings");
    expect(t).toContain("LIBRARY");
    expect(t).toContain("Libraries");
    expect(t).toContain("›");
    expect(t).toContain("ACCOUNT");
    expect(t).toContain("Update library");
    expect(t).toContain("Sign out");
    expect(t).toContain("OK Choose");
    expect(t).toContain("Back Close");
  });

  it("Select on the first row (Libraries) asks for it; Down then Select asks for Update library, and once more for Sign out; the sheet stays open both times", () => {
    const { onRow, onClose } = mount();
    press("select");
    expect(onRow).toHaveBeenLastCalledWith("libraries");
    press("down");
    press("select");
    expect(onRow).toHaveBeenLastCalledWith("update");
    press("down");
    press("select");
    expect(onRow).toHaveBeenLastCalledWith("signOut");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("without a Libraries row (no server) it has the Account group alone, opened on Sign out, with no link", () => {
    const { tree, onRow } = mount({ libraries: false });
    const t = text(tree);
    expect(t).not.toContain("LIBRARY");
    expect(t).not.toContain("Libraries");
    expect(t).not.toContain("›");
    press("select");
    expect(onRow).toHaveBeenCalledWith("signOut");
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
