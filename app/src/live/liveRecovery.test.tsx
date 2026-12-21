import React from "react";
import { act, create } from "react-test-renderer";
import { CRASH_BACKOFF_MS, LiveRecovery, useLiveCrash } from "./liveRecovery";

jest.mock("./StationCard", () => ({
  StationCard: (p: { spec: { status: string } }) => `card:${p.spec.status}`,
}));

let boom: (() => void) | null = null;
const Screen = () => {
  const crash = useLiveCrash();
  boom = () => crash(new RangeError("secret title"));
  return "live";
};
const Thrower = () => {
  throw new TypeError("secret title");
};

const mount = (child: React.ReactElement) => {
  let tree!: ReturnType<typeof create>;
  act(() => {
    tree = create(<LiveRecovery>{child}</LiveRecovery>);
  });
  return tree;
};
const text = (t: ReturnType<typeof create>) => JSON.stringify(t.toJSON());

describe("LiveRecovery", () => {
  let log: jest.SpyInstance;
  beforeEach(() => {
    jest.useFakeTimers();
    log = jest.spyOn(console, "log").mockImplementation(() => undefined);
    jest.spyOn(console, "error").mockImplementation(() => undefined);
  });
  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it("shows the stand-by card for a throwing child, logs the class once, and remounts after 5 s", () => {
    let throws = true;
    const Flaky = () => (throws ? <Thrower /> : <Screen />);
    const t = mount(<Flaky />);
    expect(text(t)).toContain("card:WARMING UP");
    const lines = log.mock.calls.map((c) => String(c[0]));
    expect(lines.filter((l) => l.includes("live:crash"))).toEqual([
      "[sb-debug] live:crash kind=typeerror",
    ]);
    expect(lines.join()).not.toContain("secret");
    throws = false;
    act(() => jest.advanceTimersByTime(CRASH_BACKOFF_MS - 1));
    expect(text(t)).toContain("card:");
    act(() => jest.advanceTimersByTime(1));
    expect(text(t)).toBe('"live"');
  });

  it("recovers an async error handed in by the screen the same way", () => {
    const t = mount(<Screen />);
    act(() => boom!());
    expect(text(t)).toContain("card:WARMING UP");
    act(() => boom?.());
    expect(
      log.mock.calls.filter((c) => String(c[0]).includes("live:crash")),
    ).toHaveLength(1);
    act(() => jest.advanceTimersByTime(CRASH_BACKOFF_MS));
    expect(text(t)).toBe('"live"');
  });

  it("backs off 5 s again on a second crash, with no limit", () => {
    const t = mount(<Screen />);
    for (let i = 0; i < 3; i++) {
      act(() => boom!());
      act(() => jest.advanceTimersByTime(CRASH_BACKOFF_MS - 1));
      expect(text(t)).toContain("card:");
      act(() => jest.advanceTimersByTime(1));
      expect(text(t)).toBe('"live"');
    }
    expect(
      log.mock.calls.filter((c) => String(c[0]).includes("live:crash")),
    ).toHaveLength(3);
  });

  it("takes a fatal global error while mounted, hands the rest on, and restores the handler", () => {
    const previous = jest.fn();
    let current: (e: unknown, fatal?: boolean) => void = previous;
    (globalThis as { ErrorUtils?: unknown }).ErrorUtils = {
      getGlobalHandler: () => current,
      setGlobalHandler: (h: typeof current) => {
        current = h;
      },
    };
    const t = mount(<Screen />);
    current(new Error("x"), false);
    expect(previous).toHaveBeenCalledTimes(1);
    act(() => current(new Error("x"), true));
    expect(previous).toHaveBeenCalledTimes(1);
    expect(text(t)).toContain("card:");
    act(() => t.unmount());
    expect(current).toBe(previous);
    delete (globalThis as { ErrorUtils?: unknown }).ErrorUtils;
  });
});
