import React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { DebugMarker } from "./DebugMarker";

let renderer: ReactTestRenderer | null = null;

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  act(() => renderer?.unmount());
  renderer = null;
  jest.useRealTimers();
});

const text = () => JSON.stringify(renderer?.toJSON());

describe("DebugMarker (a debug-only corner text on the picture)", () => {
  it("says the decoded frames, the position in seconds and a count that moves, so a screenshot shows the UI is alive", () => {
    let frames = 100;
    act(() => {
      renderer = create(
        <DebugMarker read={() => ({ frames, positionMs: 12_340 })} />,
      );
    });
    expect(text()).toContain("fr=100");
    expect(text()).toContain("pos=12.3");
    expect(text()).toContain("n=0");
    frames = 130;
    act(() => {
      jest.advanceTimersByTime(500);
    });
    expect(text()).toContain("fr=130");
    expect(text()).toContain("n=1");
    act(() => {
      jest.advanceTimersByTime(1000);
    });
    expect(text()).toContain("n=3");
  });

  it("says -1 for what is not known, and nothing breaks when the read throws", () => {
    act(() => {
      renderer = create(
        <DebugMarker
          read={() => {
            throw new Error("boom");
          }}
        />,
      );
    });
    expect(text()).toContain("fr=-1");
    expect(text()).toContain("pos=-1");
  });

  it("takes no focus, no keys and no touches", () => {
    act(() => {
      renderer = create(<DebugMarker read={() => null} />);
    });
    const root = renderer?.root.findByProps({ pointerEvents: "none" });
    expect(root).toBeDefined();
    expect(text()).not.toContain('"focusable":true');
  });

  it("stops its timer with the screen", () => {
    act(() => {
      renderer = create(<DebugMarker read={() => null} />);
    });
    expect(jest.getTimerCount()).toBe(1);
    act(() => renderer?.unmount());
    renderer = null;
    expect(jest.getTimerCount()).toBe(0);
  });
});
