import React from "react";
import { BackHandler } from "react-native";
import { act, create } from "react-test-renderer";
import { Guide } from "../guide/Guide";
import { runEngine } from "../runEngine";
import { SignOutQuestion } from "./SignOutQuestion";

// The question gets Back whichever of the two handlers was registered last: the guide re-registers its own whenever its
// callbacks change, and it returns false while disabled. A registry like the platform's: the last added is asked first, and
// the first to return true ends it.

jest.mock(
  "@amazon-devices/react-native-kepler",
  () => ({ useTVEventHandler: () => undefined }),
  { virtual: true },
);

const NOW = Date.UTC(2026, 10, 12, 20, 0, 0);
const RUN = runEngine({
  librarySize: 400,
  nowMs: BigInt(NOW),
  offsetMinutes: 0,
  clock: () => 0,
});

const registry: (() => boolean)[] = [];
beforeEach(() => {
  registry.length = 0;
  jest.spyOn(BackHandler, "addEventListener").mockImplementation((_e, h) => {
    const handler = h as () => boolean;
    registry.push(handler);
    return {
      remove: () => {
        registry.splice(registry.indexOf(handler), 1);
      },
    } as unknown as ReturnType<typeof BackHandler.addEventListener>;
  });
});
afterEach(() => jest.restoreAllMocks());

const pressBack = () => {
  for (let i = registry.length - 1; i >= 0; i--) if (registry[i]()) return true;
  return false;
};

describe("Back with the sign-out question over the guide", () => {
  it("reaches the question even when the guide re-registers its handler after it", () => {
    const onStay = jest.fn();
    const first = jest.fn();
    const second = jest.fn();
    const tree = (onClose: () => void) => (
      <>
        <Guide
          days={RUN.days}
          nowMs={NOW}
          describe={() => null}
          onTune={jest.fn()}
          onClose={onClose}
          disabled
        />
        <SignOutQuestion
          onStay={onStay}
          onSignOut={() => "started"}
          keys={{ current: null }}
        />
      </>
    );
    let root!: ReturnType<typeof create>;
    act(() => {
      root = create(tree(first));
    });
    // A new onClose changes the guide's press callback, so its effect removes and adds its handler: now registered last.
    act(() => root.update(tree(second)));
    expect(registry.length).toBe(2);
    act(() => {
      pressBack();
    });
    expect(onStay).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
    expect(second).not.toHaveBeenCalled();
  });
});
