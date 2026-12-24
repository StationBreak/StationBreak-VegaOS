// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { AudioFocusPolicy } from "./audioFocus";

function setup() {
  let tune = 1;
  const calls: string[] = [];
  const policy = new AudioFocusPolicy({
    tune: () => tune,
    stop: () => calls.push("stop"),
    retune: () => calls.push("retune"),
  });
  return {
    policy,
    calls,
    newTune: () => {
      tune += 1;
    },
  };
}

describe("the audio focus policy (#199)", () => {
  it("lost stops playback", () => {
    const t = setup();
    t.policy.handle("lost");
    expect(t.calls).toEqual(["stop"]);
  });

  it("paused changes nothing yet; granted on the same tune tunes live again", () => {
    const t = setup();
    t.policy.handle("paused");
    expect(t.calls).toEqual([]);
    t.policy.handle("granted");
    expect(t.calls).toEqual(["retune"]);
  });

  it("granted that was not preceded by a pause (the player's own first grant) does nothing", () => {
    const t = setup();
    t.policy.handle("granted");
    expect(t.calls).toEqual([]);
  });

  it("a second granted after one retune does nothing", () => {
    const t = setup();
    t.policy.handle("paused");
    t.policy.handle("granted");
    t.policy.handle("granted");
    expect(t.calls).toEqual(["retune"]);
  });

  it("granted after another tune took over does not retune it", () => {
    const t = setup();
    t.policy.handle("paused");
    t.newTune();
    t.policy.handle("granted");
    expect(t.calls).toEqual([]);
  });

  it("lost after a pause stops, and a later granted does not retune", () => {
    const t = setup();
    t.policy.handle("paused");
    t.policy.handle("lost");
    t.policy.handle("granted");
    expect(t.calls).toEqual(["stop"]);
  });

  it("is waiting only from a pause of the current tune to its grant or loss", () => {
    const t = setup();
    expect(t.policy.waiting).toBe(false);
    t.policy.handle("paused");
    expect(t.policy.waiting).toBe(true);
    t.newTune();
    expect(t.policy.waiting).toBe(false);
    t.policy.handle("paused");
    t.policy.handle("granted");
    expect(t.policy.waiting).toBe(false);
  });
});
