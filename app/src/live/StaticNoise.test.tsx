import React from "react";
import { Image } from "react-native";
import { act, create } from "react-test-renderer";
import { STATIC_SWAPS_PER_SECOND, StaticNoise } from "./StaticNoise";
import { TILE_COUNT, tileUris } from "./staticNoise";

// The static never flashes faster than the Fire's (14 tile swaps a second), and stops when it goes.

const FIRE_SWAPS_PER_SECOND = 14;

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

const shown = (tree: ReturnType<typeof create>) =>
  (tree.root.findByType(Image).props.source as { uri: string }).uri;

describe("the static", () => {
  it("swaps its tiles at most as fast as Fire's static, in turn, round the six", () => {
    expect(STATIC_SWAPS_PER_SECOND).toBeLessThanOrEqual(FIRE_SWAPS_PER_SECOND);
    let tree!: ReturnType<typeof create>;
    act(() => {
      tree = create(<StaticNoise />);
    });
    const seen = [shown(tree)];
    for (let i = 0; i < STATIC_SWAPS_PER_SECOND; i++) {
      act(() => {
        jest.advanceTimersByTime(Math.round(1000 / STATIC_SWAPS_PER_SECOND));
      });
      seen.push(shown(tree));
    }
    // A second of it: one swap per step and none in between, and the tiles come round in order.
    const uris = tileUris();
    expect(seen).toEqual(
      Array.from(
        { length: STATIC_SWAPS_PER_SECOND + 1 },
        (_, i) => uris[i % TILE_COUNT],
      ),
    );
    act(() => tree.unmount());
  });

  it("changes nothing between swaps, and its timer is gone when it is", () => {
    let tree!: ReturnType<typeof create>;
    act(() => {
      tree = create(<StaticNoise />);
    });
    const first = shown(tree);
    act(() => {
      jest.advanceTimersByTime(40);
    });
    expect(shown(tree)).toBe(first);
    act(() => tree.unmount());
    expect(jest.getTimerCount()).toBe(0);
  });

  it("is one stretched image over a black ground that takes no key, with a label for a screen reader", () => {
    let tree!: ReturnType<typeof create>;
    act(() => {
      tree = create(<StaticNoise />);
    });
    expect(tree.root.findByType(Image).props.resizeMode).toBe("stretch");
    const json = JSON.stringify(tree.toJSON());
    expect(json).toContain('"pointerEvents":"none"');
    expect(json).toContain("Tuning");
    act(() => tree.unmount());
  });
});
