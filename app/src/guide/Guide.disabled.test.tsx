import React from "react";
import { BackHandler } from "react-native";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { Guide } from "./Guide";
import { runEngine } from "../runEngine";

// A question over the guide (the sign-out question) leaves the guide inert: no key moves or chooses, and Back is not
// consumed here, so the question's own Back handler is the one that gets it. Synthetic days.

let mockKeys:
  ((e: { eventType: string; eventKeyAction: number }) => void) | null = null;
jest.mock(
  "@amazon-devices/react-native-kepler",
  () => ({
    useTVEventHandler: (
      h: (e: { eventType: string; eventKeyAction: number }) => void,
    ) => {
      mockKeys = h;
    },
  }),
  { virtual: true },
);

const NOW = Date.UTC(2026, 10, 12, 20, 0, 0);
const RUN = runEngine({
  librarySize: 400,
  nowMs: BigInt(NOW),
  offsetMinutes: 0,
  clock: () => 0,
});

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

function mount(disabled: boolean) {
  const onTune = jest.fn();
  const onClose = jest.fn();
  const onMenu = jest.fn();
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(
      <Guide
        days={RUN.days}
        nowMs={NOW}
        describe={() => null}
        onTune={onTune}
        onClose={onClose}
        onMenu={onMenu}
        disabled={disabled}
      />,
    );
  });
  return { tree, onTune, onClose, onMenu };
}

const key = (eventType: string) =>
  act(() => {
    mockKeys?.({ eventType, eventKeyAction: 0 });
  });

describe("Guide with a question over it", () => {
  it("takes keys and Back normally when not disabled", () => {
    const { onMenu, onClose } = mount(false);
    key("menu");
    key("down");
    key("select");
    expect(onMenu).toHaveBeenCalledWith("channels");
    let consumed = false;
    act(() => {
      consumed = back();
    });
    expect(consumed).toBe(true);
    // A menu row the Menu key opened is closed by that Back (the reference); the Back ladder then reaches the menu row, and
    // the Back after that is its last step: out of the guide.
    expect(onClose).not.toHaveBeenCalled();
    act(() => {
      back();
    });
    expect(onClose).not.toHaveBeenCalled();
    act(() => {
      back();
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("takes no key while disabled, and does not consume Back", () => {
    const { onMenu, onTune, onClose } = mount(true);
    key("menu");
    key("select");
    expect(onMenu).not.toHaveBeenCalled();
    expect(onTune).not.toHaveBeenCalled();
    let consumed = true;
    act(() => {
      consumed = back();
    });
    expect(consumed).toBe(false);
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("Select on the menu row's Exit leaves the guide, however the row was opened (the reference)", () => {
  it("on a row the Menu key opened", () => {
    const { onClose, onMenu } = mount(false);
    key("menu");
    key("down");
    key("down");
    key("down");
    key("select");
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onMenu).not.toHaveBeenCalled();
  });

  it("on a row the Back ladder opened", () => {
    const { onClose } = mount(false);
    act(() => {
      back();
    });
    key("select");
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
