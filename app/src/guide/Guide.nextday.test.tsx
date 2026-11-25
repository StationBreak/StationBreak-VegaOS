import React from "react";
import { act, create } from "react-test-renderer";
import { Guide } from "./Guide";
import { runEngine } from "../runEngine";

// The guide asks for the next day, once, when its viewport reaches past the end of today's day, and not before (#287).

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
  it("does not ask while the viewport stays inside the day", () => {
    expect(mount(NOW + 10 * HOUR)).not.toHaveBeenCalled();
  });

  it("does not ask when it does not know where the day ends", () => {
    expect(mount(undefined)).not.toHaveBeenCalled();
  });

  it("asks once, at once, when the opening viewport already reaches past the day's end", () => {
    const ask = mount(NOW + 30 * 60 * 1000);
    expect(ask).toHaveBeenCalledTimes(1);
    act(() => mockKeys?.({ eventType: "right", eventKeyAction: 0 }));
    act(() => mockKeys?.({ eventType: "right", eventKeyAction: 0 }));
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("asks when scrolling right brings the viewport to the day's end, and not before", () => {
    const ask = mount(NOW + 3 * HOUR);
    expect(ask).not.toHaveBeenCalled();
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
    // One row down, then left to that row's channel column, where Select tunes whatever the cell.
    act(() => mockKeys?.({ eventType: "down", eventKeyAction: 0 }));
    for (let i = 0; i < 40; i++) {
      act(() => mockKeys?.({ eventType: "left", eventKeyAction: 0 }));
    }
    act(() => mockKeys?.({ eventType: "select", eventKeyAction: 0 }));
    const moved = onTune.mock.calls.at(-1)?.[0];
    expect(moved).toBeDefined();
    expect(moved).not.toBe(RUN.channels[0].number);
    onTune.mockClear();
    // The next day lands (a new array makes a new model), then the viewer selects again.
    act(() => tree.update(<Guide {...base} nextDays={[...RUN.days]} />));
    act(() => mockKeys?.({ eventType: "select", eventKeyAction: 0 }));
    expect(onTune).toHaveBeenCalledWith(moved);
  });
});
