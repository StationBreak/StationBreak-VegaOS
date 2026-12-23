import React from "react";
import * as ReactNative from "react-native";
import { act, create } from "react-test-renderer";
import { trace } from "../debugTrace";
import { DAY_START, MIN, dayOf } from "../live/liveFixtures";
import { Guide } from "./Guide";

// The debug-only way to ask for the next day on demand (#287), and the guide's ask across midnight. The trigger goes through
// the same `onNeedNextDay` the viewport crossing calls, so the live screen runs its real build; here that call is what is
// counted. The keys are ones the Vega docs list for useTVEventHandler (info, page_down, num_5) that the guide gives no
// meaning; the colour key "red" never reached the stick's handler (run 5).

type KeyEvent = { eventType: string; eventKeyAction: number };
let mockKeys: ((e: KeyEvent) => void) | null = null;
jest.mock(
  "@amazon-devices/react-native-kepler",
  () => ({
    useTVEventHandler: (h: (e: KeyEvent) => void) => {
      mockKeys = h;
    },
  }),
  { virtual: true },
);
jest.mock("../debugTrace", () => ({
  trace: jest.fn(),
  errorClass: () => "error",
}));

// A synthetic day whose minute 0 is 06:00 and whose minute 1440 is the next 06:00, the day's end. One channel: a long
// evening block, a block to 05:00, and a last one from 05:00 to 06:00, so a viewer who scrolls to the end reaches 06:00.
// `at(h, m)` is the wall-clock time h:m of the night: 23:50 is minute 1070, 00:10 is minute 1090.
const base = dayOf(1, [
  [0, 720, "a", 0],
  [720, 1380, "b", 0],
  [1380, 1440, "c", 0],
]);
// The fixture's channel has no source; the guide reads one for the channel box.
const DAYS = [
  {
    ...base,
    channel: {
      ...base.channel,
      source: { kind: "custom", rules: { maxRating: null } },
    },
  },
] as unknown as React.ComponentProps<typeof Guide>["days"];
const DAY_END = DAY_START + 1440 * MIN;
const at = (h: number, m: number) =>
  DAY_START + ((h < 6 ? h + 24 : h) * 60 + m - 6 * 60) * MIN;

const key = (eventType: string, eventKeyAction = 0) =>
  act(() => mockKeys?.({ eventType, eventKeyAction }));

function mount(
  nowMs: number,
  over: Partial<React.ComponentProps<typeof Guide>> = {},
) {
  const onNeedNextDay = jest.fn();
  act(() => {
    create(
      <Guide
        days={DAYS}
        nowMs={nowMs}
        describe={() => null}
        onTune={jest.fn()}
        onClose={jest.fn()}
        dayEndMs={DAY_END}
        onNeedNextDay={onNeedNextDay}
        {...over}
      />,
    );
  });
  return onNeedNextDay;
}
const traced = () => (trace as jest.Mock).mock.calls as unknown[][];
/** Presses Right until the viewport stops moving or the guide has asked: at most 40 steps. */
const scrollRight = (ask: jest.Mock) => {
  for (let i = 0; i < 40 && ask.mock.calls.length === 0; i++) key("right");
};

beforeEach(() => {
  traced().splice(0);
  // The stick's 1920-wide screen: a narrow test window would make most cells "narrow", which Right passes over.
  jest.spyOn(ReactNative, "useWindowDimensions").mockReturnValue({
    width: 1920,
    height: 1080,
    scale: 1,
    fontScale: 1,
  });
});
afterEach(() => jest.restoreAllMocks());

describe("the debug trigger for the next day", () => {
  it("the info key asks once through onNeedNextDay and says it was forced", () => {
    const ask = mount(at(20, 0));
    expect(ask).not.toHaveBeenCalled();
    key("info");
    expect(ask).toHaveBeenCalledTimes(1);
    expect(traced()).toContainEqual(["guide:nextday", "forced"]);
    key("info");
    key("info");
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it.each(["info", "page_down", "num_5"])(
    "%s is a trigger key and red is not (it never reached the stick's handler)",
    (name) => {
      const ask = mount(at(20, 0));
      key("red");
      expect(ask).not.toHaveBeenCalled();
      key(name);
      expect(ask).toHaveBeenCalledTimes(1);
    },
  );

  it("says which guard held when a trigger key is pressed and ignored", () => {
    const asked = mount(at(5, 15)); // asked at open
    expect(asked).toHaveBeenCalledTimes(1);
    key("info");
    expect(traced()).toContainEqual(["guide:nextday", "ignored-asked"]);
    traced().splice(0);
    mount(at(20, 0), { disabled: true });
    key("info");
    // Under an overlay it says nothing at all (the keys there may be a PIN's).
    expect(traced().filter((c) => c[0] === "guide:nextday")).toEqual([]);
    traced().splice(0);
    mount(at(20, 0), { onNeedNextDay: undefined });
    key("info");
    expect(traced()).toContainEqual(["guide:nextday", "ignored-unwired"]);
  });

  it("says how many minutes the day has left when the guide mounts", () => {
    mount(at(20, 0));
    expect(traced()).toContainEqual(["guide:dayend", undefined, 600]);
  });

  it("says nothing about the day's end when it does not know it", () => {
    mount(at(20, 0), { dayEndMs: undefined });
    expect(traced().some((c) => c[0] === "guide:dayend")).toBe(false);
  });

  it("is a no-op once the viewport crossing has asked", () => {
    const ask = mount(at(5, 15));
    expect(ask).toHaveBeenCalledTimes(1);
    key("info");
    expect(ask).toHaveBeenCalledTimes(1);
    expect(traced()).not.toContainEqual(["guide:nextday", "forced"]);
  });

  it("and the viewport crossing does not ask again after it", () => {
    const ask = mount(at(0, 40));
    key("info");
    expect(ask).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 20; i++) key("right");
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("ignores the key's release, and a guide with a question over it", () => {
    const ask = mount(at(20, 0));
    key("info", 1);
    expect(ask).not.toHaveBeenCalled();
    const covered = mount(at(20, 0), { disabled: true });
    key("info");
    expect(covered).not.toHaveBeenCalled();
  });

  it("does nothing in a release build (__DEV__ false)", () => {
    const g = globalThis as { __DEV__?: boolean };
    const before = g.__DEV__;
    g.__DEV__ = false;
    try {
      const ask = mount(at(20, 0));
      key("info");
      expect(ask).not.toHaveBeenCalled();
      expect(traced()).not.toContainEqual(["guide:nextday", "forced"]);
    } finally {
      g.__DEV__ = before;
    }
  });

  it("without an onNeedNextDay it does nothing and says nothing", () => {
    mount(at(20, 0), { onNeedNextDay: undefined });
    key("info");
    expect(traced()).not.toContainEqual(["guide:nextday", "forced"]);
  });
});

describe("the guide's ask for the next day across midnight (the day ends at 06:00; the 6 h window, #292)", () => {
  it("at 23:50 (the window ends 05:50) nothing is asked at open, and scrolling right asks once", () => {
    const ask = mount(at(23, 50));
    expect(ask).not.toHaveBeenCalled();
    scrollRight(ask);
    expect(ask).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 10; i++) key("right");
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["00:00", at(0, 0)],
    ["00:10", at(0, 10)],
    ["05:15", at(5, 15)],
  ])(
    "at %s the window already touches 06:00: it asks at open, once",
    (_l, now) => {
      const ask = mount(now);
      expect(ask).toHaveBeenCalledTimes(1);
      for (let i = 0; i < 10; i++) key("right");
      expect(ask).toHaveBeenCalledTimes(1);
    },
  );

  it("a last block from 03:40 to 06:00 leaves no dead zone: the ask comes with no focus on that block", () => {
    const early = dayOf(1, [
      [0, 720, "a", 0],
      [720, 1300, "b", 0],
      [1300, 1440, "c", 0],
    ]);
    const days = [
      {
        ...early,
        channel: {
          ...early.channel,
          source: { kind: "custom", rules: { maxRating: null } },
        },
      },
    ] as unknown as React.ComponentProps<typeof Guide>["days"];
    expect(mount(at(0, 10), { days })).toHaveBeenCalledTimes(1);
    const ask = mount(at(23, 50), { days });
    scrollRight(ask);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("a viewer back from the day before midnight (DST night, 25 h day) asks off the clock, not the span", () => {
    // The day ends 25 h after DAY_START on a fall-back night; "now" is 5 h 59 min short of it.
    const end = DAY_END + 60 * MIN;
    expect(mount(end - 361 * MIN, { dayEndMs: end })).not.toHaveBeenCalled();
    expect(mount(end - 360 * MIN, { dayEndMs: end })).toHaveBeenCalledTimes(1);
  });

  it.each(["info", "page_down", "num_5", "num_0", "up", "down", "select"])(
    "leaves no trace and asks for nothing while disabled under an overlay (%s)",
    (name) => {
      const ask = mount(at(20, 0), { disabled: true });
      traced().splice(0);
      key(name);
      expect(ask).not.toHaveBeenCalled();
      expect(traced()).toEqual([]);
    },
  );
});
