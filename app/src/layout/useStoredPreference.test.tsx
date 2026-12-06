import React from "react";
import { Text } from "react-native";
import { act, create } from "react-test-renderer";
import {
  PREFERENCE_READ_LIMIT_MS,
  useStoredPreference,
  type PreferenceSetting,
} from "./useStoredPreference";

// The generic hook behind the screen fit and the appearance.

const seen: { value: string; ready: boolean }[] = [];
let set: ((v: string) => void) | undefined;
const Probe = ({ setting }: { setting: PreferenceSetting<string> }) => {
  const p = useStoredPreference(setting, "default");
  seen.push({ value: p.value, ready: p.ready });
  set = p.set;
  return <Text>{p.value}</Text>;
};
beforeEach(() => {
  seen.length = 0;
  set = undefined;
  jest.useFakeTimers();
});
afterEach(() => jest.useRealTimers());

const settingOf = (load: () => Promise<string>) => ({
  load: jest.fn(load),
  save: jest.fn(async () => true),
});
const mount = async (setting: PreferenceSetting<string>) => {
  let tree!: ReturnType<typeof create>;
  await act(async () => {
    tree = create(<Probe setting={setting} />);
  });
  return tree;
};

describe("useStoredPreference", () => {
  it("is not ready until the stored value is read, then is ready with it", async () => {
    let answer: (v: string) => void = () => undefined;
    const tree = await mount(
      settingOf(() => new Promise<string>((r) => (answer = r))),
    );
    expect(seen.at(-1)).toEqual({ value: "default", ready: false });
    await act(async () => answer("stored"));
    expect(seen.at(-1)).toEqual({ value: "stored", ready: true });
    act(() => tree.unmount());
  });

  it("a store that does not answer is given up on after the limit (ready, the default), and a late answer then applies", async () => {
    let answer: (v: string) => void = () => undefined;
    const tree = await mount(
      settingOf(() => new Promise<string>((r) => (answer = r))),
    );
    await act(async () => {
      jest.advanceTimersByTime(PREFERENCE_READ_LIMIT_MS + 1);
    });
    expect(seen.at(-1)).toEqual({ value: "default", ready: true });
    await act(async () => answer("late"));
    expect(seen.at(-1)).toEqual({ value: "late", ready: true });
    act(() => tree.unmount());
  });

  it("a load that rejects reads as the default and is ready (it never leaves the app blank)", async () => {
    const tree = await mount(settingOf(() => Promise.reject(new Error("x"))));
    expect(seen.at(-1)).toEqual({ value: "default", ready: true });
    act(() => tree.unmount());
  });

  it("a choice made before the read lands stands over it, and is saved", async () => {
    let answer: (v: string) => void = () => undefined;
    const setting = settingOf(() => new Promise<string>((r) => (answer = r)));
    const tree = await mount(setting);
    await act(async () => set?.("chosen"));
    await act(async () => answer("stored"));
    expect(seen.at(-1)?.value).toBe("chosen");
    expect(setting.save).toHaveBeenCalledWith("chosen");
    act(() => tree.unmount());
  });

  it("a read that lands after the unmount, or the limit timer after it, changes nothing and logs nothing", async () => {
    let answer: (v: string) => void = () => undefined;
    const tree = await mount(
      settingOf(() => new Promise<string>((r) => (answer = r))),
    );
    const before = seen.length;
    act(() => tree.unmount());
    await act(async () => {
      answer("stored");
      jest.advanceTimersByTime(PREFERENCE_READ_LIMIT_MS + 1);
    });
    expect(seen.length).toBe(before);
  });
});
