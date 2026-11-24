import React from "react";
import { act, create } from "react-test-renderer";
import { trace } from "../debugTrace";
import { runEngine } from "../runEngine";
import { Guide } from "./Guide";

// Debug builds only: the guide says when it mounted and when its root was laid out (drawn), so a stick run can tell
// "the handler ran but nothing was drawn" from "drawn but not captured". Fixed words.

jest.mock("../debugTrace", () => ({
  trace: jest.fn(),
  errorClass: () => "error",
}));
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

describe("the guide's debug traces", () => {
  it("says it mounted, and says it was laid out once", () => {
    const calls = (trace as jest.Mock).mock.calls;
    calls.length = 0;
    let tree!: ReturnType<typeof create>;
    act(() => {
      tree = create(
        <Guide
          days={RUN.days}
          nowMs={NOW}
          describe={() => null}
          onTune={jest.fn()}
          onClose={jest.fn()}
        />,
      );
    });
    expect(calls).toContainEqual(["guide:open", "mounted"]);
    const root = tree.root.findAll(
      (n) => typeof n.props.onLayout === "function",
    )[0];
    act(() =>
      root.props.onLayout({ nativeEvent: { layout: { width: 1, height: 1 } } }),
    );
    act(() =>
      root.props.onLayout({ nativeEvent: { layout: { width: 1, height: 1 } } }),
    );
    expect(calls.filter((c) => c[0] === "guide:shown")).toEqual([
      ["guide:shown", "layout"],
    ]);
  });
});
