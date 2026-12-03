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
        <DebugMarker
          read={() => ({ frames, positionMs: 12_340 })}
          keyAgeMs={() => 1230}
        />,
      );
    });
    expect(text()).toContain("fr=100");
    expect(text()).toContain("pos=12.3");
    expect(text()).toContain("n=0");
    expect(text()).toContain("k=1230");
    frames = 130;
    act(() => {
      jest.advanceTimersByTime(100);
    });
    expect(text()).toContain("fr=130");
    expect(text()).toContain("n=1");
    act(() => {
      jest.advanceTimersByTime(200);
    });
    expect(text()).toContain("n=3");
  });

  it("says -1 for what is not known, and nothing breaks when a read throws", () => {
    act(() => {
      renderer = create(
        <DebugMarker
          read={() => {
            throw new Error("boom");
          }}
          keyAgeMs={() => {
            throw new Error("boom");
          }}
        />,
      );
    });
    expect(text()).toContain("fr=-1");
    expect(text()).toContain("pos=-1");
    expect(text()).toContain("k=-1");
  });

  it("k moves with the clock between redraws of the key's age", () => {
    let age = 0;
    act(() => {
      renderer = create(<DebugMarker read={() => null} keyAgeMs={() => age} />);
    });
    expect(text()).toContain("k=0");
    age = 300;
    act(() => {
      jest.advanceTimersByTime(100);
    });
    expect(text()).toContain("k=300");
  });

  it("takes no focus, no keys and no touches", () => {
    act(() => {
      renderer = create(<DebugMarker read={() => null} keyAgeMs={() => -1} />);
    });
    const root = renderer?.root.findByProps({ pointerEvents: "none" });
    expect(root).toBeDefined();
    expect(text()).not.toContain('"focusable":true');
  });

  it("stops its timer with the screen", () => {
    act(() => {
      renderer = create(<DebugMarker read={() => null} keyAgeMs={() => -1} />);
    });
    expect(jest.getTimerCount()).toBe(1);
    act(() => renderer?.unmount());
    renderer = null;
    expect(jest.getTimerCount()).toBe(0);
  });
});
