import React from "react";
import { Text } from "react-native";
import { act, create } from "react-test-renderer";
import { useGuideTheme } from "./GuideThemeContext";
import { useChannelChange } from "./ChannelChangeContext";
import { useScreenFit, useScreenPadding } from "./ScreenFitContext";
import { withPreferences } from "./testing";
import { PREFERENCE_READ_LIMIT_MS } from "./useStoredPreference";
import type { KeyValueStore } from "../storage/deviceStore";

// What the probe saw: every (fit, theme) it was drawn with (none while the host draws nothing), and the latest handles.
const seen: string[] = [];
const styles: string[] = [];
const probe: {
  setFit?: (f: "safe" | "edge") => void;
  setTheme?: (t: "dark" | "light") => void;
  pad?: { paddingLeft: number; paddingTop: number };
} = {};
const Probe = () => {
  const { fit, setFit } = useScreenFit();
  const { theme, setTheme } = useGuideTheme();
  const { style } = useChannelChange();
  seen.push(`${fit}/${theme}`);
  styles.push(style);
  probe.setFit = setFit;
  probe.setTheme = setTheme;
  probe.pad = useScreenPadding();
  return <Text>{`${fit}/${theme}`}</Text>;
};
beforeEach(() => {
  seen.length = 0;
  styles.length = 0;
  probe.setFit = undefined;
  probe.setTheme = undefined;
  probe.pad = undefined;
  jest.useFakeTimers();
});
afterEach(() => jest.useRealTimers());

const later = () => {
  let answer: (v: string | null) => void = () => undefined;
  const promise = new Promise<string | null>((resolve) => (answer = resolve));
  return { promise, answer: (v: string | null) => answer(v) };
};
const kvOf = (read: () => Promise<string | null>) => {
  const kv = {
    getItem: jest.fn(read),
    setItem: jest.fn(async () => undefined),
    removeItem: jest.fn(async () => undefined),
  };
  return kv as typeof kv & KeyValueStore;
};
const mount = async (stores: Parameters<typeof withPreferences>[1]) => {
  let tree!: ReturnType<typeof create>;
  await act(async () => {
    tree = create(withPreferences(<Probe />, stores));
  });
  return tree;
};

describe("the viewer preferences host", () => {
  it("without a host it is Safe and Dark and a change does nothing", () => {
    let tree!: ReturnType<typeof create>;
    act(() => {
      tree = create(<Probe />);
    });
    expect(seen).toEqual(["safe/dark"]);
    act(() => probe.setFit?.("edge"));
    act(() => probe.setTheme?.("light"));
    expect(seen.at(-1)).toBe("safe/dark");
    act(() => tree.unmount());
  });

  it("reads both preferences, draws only with them (never Safe or Dark first), and the margins follow the fit (750 x 1334 in the test window)", async () => {
    const fit = later();
    const theme = later();
    const kvFit = kvOf(() => fit.promise);
    const kvTheme = kvOf(() => theme.promise);
    const tree = await mount({ fit: kvFit, theme: kvTheme });
    expect(tree.toJSON()).toBeNull();
    // Both reads were asked for at once, before either answered.
    expect(kvFit.getItem).toHaveBeenCalledTimes(1);
    expect(kvTheme.getItem).toHaveBeenCalledTimes(1);
    await act(async () => fit.answer("edge"));
    // One has answered: still nothing drawn.
    expect(seen).toEqual([]);
    await act(async () => theme.answer("light"));
    expect(new Set(seen)).toEqual(new Set(["edge/light"]));
    expect(probe.pad?.paddingLeft).toBe(Math.round(750 * 0.015));
    act(() => tree.unmount());
  });

  it("the channel-change style that was read reaches the screens under the host", async () => {
    const tree = await mount({
      change: kvOf(() => Promise.resolve("snow")),
    });
    expect(new Set(styles)).toEqual(new Set(["snow"]));
    act(() => tree.unmount());
  });

  it("a channel-change store that does not answer also ends at one limit, with the style it falls back to", async () => {
    const tree = await mount({
      fit: kvOf(() => new Promise(() => undefined)),
      theme: kvOf(() => new Promise(() => undefined)),
      change: kvOf(() => new Promise(() => undefined)),
    });
    expect(seen).toEqual([]);
    await act(async () => {
      jest.advanceTimersByTime(PREFERENCE_READ_LIMIT_MS + 1);
    });
    expect(seen.at(-1)).toBe("safe/dark");
    expect(styles.at(-1)).toBe("stan");
    act(() => tree.unmount());
  });

  it("the channel-change style is read with the others: nothing is drawn until it has answered too", async () => {
    const change = later();
    const tree = await mount({ change: kvOf(() => change.promise) });
    expect(seen).toEqual([]);
    await act(async () => change.answer("snow"));
    expect(seen.at(-1)).toBe("safe/dark");
    act(() => tree.unmount());
  });

  it("two stores that do not answer cost one limit, not two: the first screen is drawn with Safe and Dark after PREFERENCE_READ_LIMIT_MS", async () => {
    const tree = await mount({
      fit: kvOf(() => new Promise(() => undefined)),
      theme: kvOf(() => new Promise(() => undefined)),
    });
    expect(seen).toEqual([]);
    await act(async () => {
      jest.advanceTimersByTime(PREFERENCE_READ_LIMIT_MS + 1);
    });
    expect(seen.at(-1)).toBe("safe/dark");
    act(() => tree.unmount());
  });

  it("a late answer applies after the limit, and a choice made first stands and is stored", async () => {
    const late = later();
    const kv = kvOf(() => late.promise);
    const tree = await mount({ fit: kv });
    await act(async () => {
      jest.advanceTimersByTime(PREFERENCE_READ_LIMIT_MS + 1);
    });
    await act(async () => probe.setFit?.("edge"));
    await act(async () => late.answer("safe"));
    expect(seen.at(-1)).toBe("edge/dark");
    expect(kv.setItem).toHaveBeenCalledWith(
      "stationbreak.screenfit.v1",
      "edge",
    );
    act(() => tree.unmount());
  });
});
