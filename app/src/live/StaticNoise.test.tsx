import React from "react";
import { AccessibilityInfo, Image } from "react-native";
import { act, create } from "react-test-renderer";
import {
  STATIC_OPACITY,
  STATIC_SWAPS_PER_SECOND,
  StaticNoise,
} from "./StaticNoise";
import { TILE_COUNT, tileUris } from "./staticNoiseTiles";
import { flatStyle } from "../layout/testing";

// The static never flashes faster than the Fire's (one frame every 80 ms), swaps without ever loading an image, and stops when it goes.

const FIRE_SWAPS_PER_SECOND = 1000 / 80;

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

const mount = (onError = jest.fn()) => {
  let tree!: ReturnType<typeof create>;
  act(() => {
    tree = create(<StaticNoise onError={onError} />);
  });
  return { tree, onError };
};
/** The tiles in view: those at Fire's noise opacity. */
const visible = (tree: ReturnType<typeof create>) =>
  tree.root
    .findAllByType(Image)
    .filter((i) => flatStyle(i.props.style).opacity === STATIC_OPACITY)
    .map((i) => (i.props.source as { uri: string }).uri);

describe("the static", () => {
  it("has all six tiles mounted at once and exactly one in view, so a swap loads nothing", () => {
    const { tree } = mount();
    const images = tree.root.findAllByType(Image);
    expect(images).toHaveLength(TILE_COUNT);
    expect(images.map((i) => (i.props.source as { uri: string }).uri)).toEqual([
      ...tileUris(),
    ]);
    expect(visible(tree)).toEqual([tileUris()[0]]);
    act(() => tree.unmount());
  });

  it("swaps its tiles at most as fast as Fire's static, in turn, round the six", () => {
    expect(STATIC_SWAPS_PER_SECOND).toBeLessThanOrEqual(FIRE_SWAPS_PER_SECOND);
    const { tree } = mount();
    const seen = [visible(tree)[0]];
    for (let i = 0; i < Math.round(STATIC_SWAPS_PER_SECOND); i++) {
      act(() => {
        jest.advanceTimersByTime(Math.round(1000 / STATIC_SWAPS_PER_SECOND));
      });
      expect(visible(tree)).toHaveLength(1);
      seen.push(visible(tree)[0]);
    }
    // A second of it: one swap per step, and the tiles come round in order.
    const uris = tileUris();
    expect(seen).toEqual(
      Array.from(
        { length: Math.round(STATIC_SWAPS_PER_SECOND) + 1 },
        (_, i) => uris[i % TILE_COUNT],
      ),
    );
    act(() => tree.unmount());
  });

  it("changes nothing between swaps, and its timer is gone when it is", () => {
    const { tree } = mount();
    const first = visible(tree);
    act(() => {
      jest.advanceTimersByTime(40);
    });
    expect(visible(tree)).toEqual(first);
    act(() => tree.unmount());
    expect(jest.getTimerCount()).toBe(0);
  });

  it("draws dim noise over Fire's ink ground: Fire's 0.28 opacity, and no tile has a ground of its own", () => {
    const { tree } = mount();
    expect(STATIC_OPACITY).toBe(0.28);
    expect(JSON.stringify(tree.toJSON())).toContain("#1C1B19");
    for (const image of tree.root.findAllByType(Image)) {
      expect(flatStyle(image.props.style).backgroundColor).toBeUndefined();
    }
    act(() => tree.unmount());
  });

  it("is stretched images over a ground that takes no key, with a label for a screen reader", () => {
    const { tree } = mount();
    for (const image of tree.root.findAllByType(Image)) {
      expect(image.props.resizeMode).toBe("stretch");
    }
    const json = JSON.stringify(tree.toJSON());
    expect(json).toContain('"pointerEvents":"none"');
    expect(json).toContain("Tuning");
    act(() => tree.unmount());
  });

  it("has Fire's vignette over the tiles: clear at 0.4, black at 0.7 alpha at the edge", () => {
    const { tree } = mount();
    const json = JSON.stringify(tree.toJSON());
    expect(json).toContain("vignette");
    expect(json).toContain('"offset":0.4');
    expect(json).toContain('"stopOpacity":0.7');
    act(() => tree.unmount());
  });

  it("with reduce motion on holds the first tile, with no timer", async () => {
    let change: (on: boolean) => void = () => undefined;
    jest
      .spyOn(AccessibilityInfo, "isReduceMotionEnabled")
      .mockResolvedValueOnce(false);
    jest
      .spyOn(AccessibilityInfo, "addEventListener")
      .mockImplementationOnce((_, handler) => {
        change = handler as unknown as (on: boolean) => void;
        return { remove: () => undefined } as ReturnType<
          typeof AccessibilityInfo.addEventListener
        >;
      });
    const { tree } = mount();
    await act(async () => undefined);
    act(() => {
      jest.advanceTimersByTime(80);
    });
    expect(visible(tree)).toEqual([tileUris()[1]]);
    act(() => change(true));
    expect(visible(tree)).toEqual([tileUris()[0]]);
    expect(jest.getTimerCount()).toBe(0);
    act(() => tree.unmount());
  });

  it("with reduce motion on from the first read, never leaves the first tile", async () => {
    jest
      .spyOn(AccessibilityInfo, "isReduceMotionEnabled")
      .mockResolvedValueOnce(true);
    const { tree } = mount();
    await act(async () => undefined);
    // Lets a one-shot timer from mounting run out; an interval would still be counted.
    act(() => {
      jest.advanceTimersByTime(80);
    });
    expect(jest.getTimerCount()).toBe(0);
    expect(visible(tree)).toEqual([tileUris()[0]]);
    act(() => tree.unmount());
  });

  it("swaps again when reduce motion is switched off", async () => {
    let change: (on: boolean) => void = () => undefined;
    jest
      .spyOn(AccessibilityInfo, "isReduceMotionEnabled")
      .mockResolvedValueOnce(true);
    jest
      .spyOn(AccessibilityInfo, "addEventListener")
      .mockImplementationOnce((_, handler) => {
        change = handler as unknown as (on: boolean) => void;
        return { remove: () => undefined } as ReturnType<
          typeof AccessibilityInfo.addEventListener
        >;
      });
    const { tree } = mount();
    await act(async () => undefined);
    act(() => change(false));
    act(() => {
      jest.advanceTimersByTime(80);
    });
    expect(visible(tree)).toEqual([tileUris()[1]]);
    act(() => tree.unmount());
  });

  it("tells its caller when a tile cannot be decoded", () => {
    const { tree, onError } = mount();
    act(() => tree.root.findAllByType(Image)[3].props.onError());
    expect(onError).toHaveBeenCalledTimes(1);
    act(() => tree.unmount());
  });
});
