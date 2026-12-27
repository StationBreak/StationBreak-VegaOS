// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React from "react";
import { act, create } from "react-test-renderer";
import { DAY_START, MIN, dayOf } from "../live/liveFixtures";
import { Guide } from "./Guide";
import * as quietGate from "../input/quietGate";
import { WrapHold } from "./wrapHold";

// A held Up or Down waits at the end of the rows before it goes round (Fire `moveOnGrid`).

type KeyEvent = { eventType: string; eventKeyAction: number };
let mockKeys: ((e: KeyEvent) => void) | null = null;
jest.mock("@amazon-devices/react-native-kepler", () => ({
  useTVEventHandler: (h: (e: KeyEvent) => void) => {
    mockKeys = h;
  },
}));
jest.mock("../debugTrace", () => ({
  trace: jest.fn(),
  errorClass: () => "error",
}));

const DAYS = [1, 2].map((n) => {
  const day = dayOf(n, [[0, 60, "a", 0]]);
  const source = { kind: "custom", rules: { maxRating: null } };
  return { ...day, channel: { ...day.channel, source } };
}) as unknown as React.ComponentProps<typeof Guide>["days"];

const key = (eventType: string, eventKeyAction = 0) =>
  act(() => mockKeys?.({ eventType, eventKeyAction }));

afterEach(() => jest.restoreAllMocks());

it("goes round at once on a press, and not on a held key's first repeat", () => {
  let now = 0;
  jest.spyOn(quietGate, "monotonicMs").mockImplementation(() => now);
  const allows = jest.spyOn(WrapHold.prototype, "allows");
  act(() => {
    create(
      <Guide
        days={DAYS}
        nowMs={DAY_START + 10 * MIN}
        describe={() => null}
        onTune={jest.fn()}
        onClose={jest.fn()}
        dayEndMs={DAY_START + 1440 * MIN}
      />,
    );
  });
  key("down"); // to the last row
  key("down"); // no release between: a repeat, at the end
  key("down", 1);
  key("down"); // a new press goes round
  expect(allows.mock.calls.map(([wraps, repeat]) => [wraps, repeat])).toEqual([
    [false, false],
    [true, true],
    [true, false],
  ]);
  expect(allows.mock.results.map((r) => r.value)).toEqual([true, false, true]);
  // Up held: round to the last row, a step to the top, then the repeats wait there 400 ms before going round.
  allows.mockClear();
  key("down", 1);
  key("up");
  for (now = 100; now <= 600; now += 100) key("up");
  expect(allows.mock.results.map((r) => r.value)).toEqual([
    true,
    true,
    false,
    false,
    false,
    false,
    true,
  ]);
});
