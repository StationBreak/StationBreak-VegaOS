import React from "react";
import { Text } from "react-native";
import { act, create } from "react-test-renderer";
import {
  ScreenFitHost,
  useScreenFit,
  useScreenPadding,
} from "./ScreenFitContext";
import { ScreenFitSetting } from "./screenFit";
import { PREFERENCE_READ_LIMIT_MS } from "./useStoredPreference";

// What the probe saw: every fit it was drawn with (none while the host draws nothing), and the latest handles.
const seen: string[] = [];
const probe: {
  setFit?: (f: "safe" | "edge") => void;
  pad?: { paddingLeft: number; paddingTop: number };
} = {};
const Probe = () => {
  const { fit, setFit } = useScreenFit();
  seen.push(fit);
  probe.setFit = setFit;
  probe.pad = useScreenPadding();
  return <Text>{fit}</Text>;
};
beforeEach(() => {
  seen.length = 0;
  probe.setFit = undefined;
  probe.pad = undefined;
  jest.useFakeTimers();
});
afterEach(() => jest.useRealTimers());

const kvOf = (answer: () => Promise<string | null>) => ({
  getItem: jest.fn(answer),
  setItem: jest.fn(async () => undefined),
  removeItem: jest.fn(async () => undefined),
});
const host = (kv: ReturnType<typeof kvOf>) => (
  <ScreenFitHost setting={new ScreenFitSetting(kv)}>
    <Probe />
  </ScreenFitHost>
);
const later = () => {
  let answer: (v: string | null) => void = () => undefined;
  const promise = new Promise<string | null>((resolve) => (answer = resolve));
  return { promise, answer: (v: string | null) => answer(v) };
};

describe("the screen fit host", () => {
  it("without a host it is Safe and a change does nothing", () => {
    let tree!: ReturnType<typeof create>;
    act(() => {
      tree = create(<Probe />);
    });
    expect(seen).toEqual(["safe"]);
    act(() => probe.setFit?.("edge"));
    expect(seen.at(-1)).toBe("safe");
    act(() => tree.unmount());
  });

  it("draws nothing until the stored fit is read, then only ever with it (Edge is never drawn as Safe first); margins follow it (750 x 1334 in the test window)", async () => {
    const slow = later();
    let tree!: ReturnType<typeof create>;
    await act(async () => {
      tree = create(host(kvOf(() => slow.promise)));
    });
    expect(seen).toEqual([]);
    expect(tree.toJSON()).toBeNull();
    await act(async () => slow.answer("edge"));
    expect(new Set(seen)).toEqual(new Set(["edge"]));
    expect(probe.pad?.paddingLeft).toBe(Math.round(750 * 0.015));
    expect(probe.pad?.paddingTop).toBe(Math.round(1334 * 0.015));
    act(() => tree.unmount());
  });

  it("a store that does not answer is given up on after the limit: Safe is drawn, and a late answer then applies", async () => {
    const slow = later();
    let tree!: ReturnType<typeof create>;
    await act(async () => {
      tree = create(host(kvOf(() => slow.promise)));
    });
    await act(async () => {
      jest.advanceTimersByTime(PREFERENCE_READ_LIMIT_MS + 1);
    });
    expect(seen.at(-1)).toBe("safe");
    await act(async () => slow.answer("edge"));
    expect(seen.at(-1)).toBe("edge");
    act(() => tree.unmount());
  });

  it("a choice made after the limit but before the late answer stands, and is stored", async () => {
    const slow = later();
    const kv = kvOf(() => slow.promise);
    let tree!: ReturnType<typeof create>;
    await act(async () => {
      tree = create(host(kv));
    });
    await act(async () => {
      jest.advanceTimersByTime(PREFERENCE_READ_LIMIT_MS + 1);
    });
    await act(async () => probe.setFit?.("edge"));
    await act(async () => slow.answer("safe"));
    expect(seen.at(-1)).toBe("edge");
    expect(kv.setItem).toHaveBeenCalledWith(
      "stationbreak.screenfit.v1",
      "edge",
    );
    act(() => tree.unmount());
  });
});
