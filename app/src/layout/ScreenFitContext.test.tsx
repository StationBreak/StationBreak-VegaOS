import React from "react";
import { Text } from "react-native";
import { act, create } from "react-test-renderer";
import {
  ScreenFitHost,
  useScreenFit,
  useScreenPadding,
} from "./ScreenFitContext";
import { ScreenFitSetting } from "./screenFit";

const probe: {
  fit?: string;
  setFit?: (f: "safe" | "edge") => void;
  pad?: { paddingLeft: number; paddingTop: number };
} = {};
const Probe = () => {
  const { fit, setFit } = useScreenFit();
  probe.fit = fit;
  probe.setFit = setFit;
  probe.pad = useScreenPadding();
  return <Text>{fit}</Text>;
};

const kvOf = (initial: string | null, load?: Promise<string | null>) => {
  const kv = {
    getItem: jest.fn(() => load ?? Promise.resolve(initial)),
    setItem: jest.fn(async () => undefined),
    removeItem: jest.fn(async () => undefined),
  };
  return kv;
};

describe("the screen fit host", () => {
  it("without a host it is Safe and a change does nothing", () => {
    let tree!: ReturnType<typeof create>;
    act(() => {
      tree = create(<Probe />);
    });
    expect(probe.fit).toBe("safe");
    act(() => probe.setFit?.("edge"));
    expect(probe.fit).toBe("safe");
    act(() => tree.unmount());
  });

  it("loads the stored fit, and the margins follow it (750 x 1334 in the test window)", async () => {
    let tree!: ReturnType<typeof create>;
    await act(async () => {
      tree = create(
        <ScreenFitHost setting={new ScreenFitSetting(kvOf("edge"))}>
          <Probe />
        </ScreenFitHost>,
      );
    });
    expect(probe.fit).toBe("edge");
    expect(probe.pad?.paddingLeft).toBe(Math.round(750 * 0.015));
    expect(probe.pad?.paddingTop).toBe(Math.round(1334 * 0.015));
    act(() => tree.unmount());
  });

  it("a choice made before the stored one has been read stands", async () => {
    let answer: (v: string | null) => void = () => undefined;
    const slow = new Promise<string | null>((resolve) => (answer = resolve));
    const kv = kvOf(null, slow);
    let tree!: ReturnType<typeof create>;
    await act(async () => {
      tree = create(
        <ScreenFitHost setting={new ScreenFitSetting(kv)}>
          <Probe />
        </ScreenFitHost>,
      );
    });
    await act(async () => probe.setFit?.("edge"));
    await act(async () => answer("safe"));
    expect(probe.fit).toBe("edge");
    expect(kv.setItem).toHaveBeenCalledWith(
      "stationbreak.screenfit.v1",
      "edge",
    );
    act(() => tree.unmount());
  });

  it("a load that lands after the host is gone sets nothing", async () => {
    let answer: (v: string | null) => void = () => undefined;
    const slow = new Promise<string | null>((resolve) => (answer = resolve));
    let tree!: ReturnType<typeof create>;
    await act(async () => {
      tree = create(
        <ScreenFitHost setting={new ScreenFitSetting(kvOf(null, slow))}>
          <Probe />
        </ScreenFitHost>,
      );
    });
    act(() => tree.unmount());
    await act(async () => answer("edge"));
    expect(probe.fit).toBe("safe");
  });
});
