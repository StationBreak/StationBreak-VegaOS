import React from "react";
import { act, create } from "react-test-renderer";
import { Guide } from "./Guide";
import { runEngine } from "../runEngine";

// The guide asks for the next day, once, when its 6 h window reaches the end of today's day, and not before (#287, #292).

let mockKeys:
  ((e: { eventType: string; eventKeyAction: number }) => void) | null = null;
jest.mock(
  "@amazon-devices/react-native-kepler",
  () => ({
    useTVEventHandler: (
      h: (e: { eventType: string; eventKeyAction: number }) => void,
    ) => {
      mockKeys = h;
    },
  }),
  { virtual: true },
);
jest.mock("../debugTrace", () => ({
  trace: jest.fn(),
  errorClass: () => "error",
}));

const NOW = Date.UTC(2026, 10, 12, 20, 0, 0);
const RUN = runEngine({
  librarySize: 400,
  nowMs: BigInt(NOW),
  offsetMinutes: 0,
  clock: () => 0,
});
const HOUR = 60 * 60 * 1000;

function mount(dayEndMs: number | undefined) {
  const onNeedNextDay = jest.fn();
  act(() => {
    create(
      <Guide
        days={RUN.days}
        nowMs={NOW}
        describe={() => null}
        onTune={jest.fn()}
        onClose={jest.fn()}
        dayEndMs={dayEndMs}
        onNeedNextDay={onNeedNextDay}
      />,
    );
  });
  return onNeedNextDay;
}

describe("the guide's ask for the next day", () => {
  it("does not ask while the 6 h window stays short of the day's end", () => {
    expect(mount(NOW + 7 * HOUR)).not.toHaveBeenCalled();
  });

  it("does not ask when it does not know where the day ends", () => {
    expect(mount(undefined)).not.toHaveBeenCalled();
  });

  it("asks once, at open, when the window already touches the day's end (a viewer on a 03:40 to 06:00 last block, #292)", () => {
    const ask = mount(NOW + 6 * HOUR);
    expect(ask).toHaveBeenCalledTimes(1);
    act(() => mockKeys?.({ eventType: "right", eventKeyAction: 0 }));
    act(() => mockKeys?.({ eventType: "right", eventKeyAction: 0 }));
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("asks once when the window reaches the day's end across midnight, with no key pressed", () => {
    // 23:00 local with the day ending 06:00: the window (23:00 to 05:00) falls an hour short, so no ask at open.
    const ask = mount(NOW + 7 * HOUR);
    expect(ask).not.toHaveBeenCalled();
    // Scrolling right moves the viewport start; one hour on, the window touches the end.
    for (let i = 0; i < 60 && ask.mock.calls.length === 0; i++) {
      act(() => mockKeys?.({ eventType: "right", eventKeyAction: 0 }));
    }
    expect(ask).toHaveBeenCalledTimes(1);
  });
});

describe("the next day arriving", () => {
  it("keeps a viewer who already moved where they are, instead of reopening on the playing cell", () => {
    const onTune = jest.fn();
    const base = {
      days: RUN.days,
      nowMs: NOW,
      describe: () => null,
      onTune,
      onClose: jest.fn(),
      currentChannel: RUN.channels[0].number,
    };
    let tree!: ReturnType<typeof create>;
    act(() => {
      tree = create(<Guide {...base} />);
    });
    // One row down, then left to the row's start and its channel column, and right back to its cell, where Select tunes.
    act(() => mockKeys?.({ eventType: "down", eventKeyAction: 0 }));
    for (let i = 0; i < 40; i++) {
      act(() => mockKeys?.({ eventType: "left", eventKeyAction: 0 }));
    }
    act(() => mockKeys?.({ eventType: "right", eventKeyAction: 0 }));
    act(() => mockKeys?.({ eventType: "select", eventKeyAction: 0 }));
    const moved = onTune.mock.calls.at(-1)?.[0];
    expect(moved).toBeDefined();
    expect(moved).not.toBe(RUN.channels[0].number);
    onTune.mockClear();
    act(() => mockKeys?.({ eventType: "select", eventKeyAction: 1 }));
    // The next day lands (a new array makes a new model), then the viewer selects again.
    act(() => tree.update(<Guide {...base} nextDays={[...RUN.days]} />));
    act(() => mockKeys?.({ eventType: "select", eventKeyAction: 0 }));
    expect(onTune).toHaveBeenCalledWith(moved);
  });
});
