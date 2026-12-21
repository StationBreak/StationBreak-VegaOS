// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { StepsCancelled } from "@stationbreak/core/src/engine/stepping";
import { SyntheticLineupSource } from "../data/syntheticSource";
import type { LineupResult } from "../data/lineupSource";
import { numberOfChannel, replanned } from "./replanned";

// Closing the Channels screen: the loaded lineup planned again with the viewer's choices. Synthetic data only.

const NOW_MS = 1_794_427_200_000n;

async function load(): Promise<LineupResult> {
  const result = await new SyntheticLineupSource(1000).load({
    nowMs: NOW_MS,
    offsetMinutes: 0,
    clock: () => 0,
  });
  if (result.kind !== "ok") throw new Error("The synthetic load failed.");
  return result.value;
}

describe("replanned", () => {
  it("hides a channel the viewer switched off and keeps the rest of the load", async () => {
    const run = await load();
    const first = run.lineup.channels.find((c) => c.state === "on");
    if (first === undefined) throw new Error("No channel is on.");
    const later = NOW_MS + 60_000n;
    const next = await replanned(
      run,
      [
        {
          id: first.id.value,
          state: "userHidden",
          numberOverride: null,
          optInConfirmed: false,
        },
      ],
      later,
    );
    expect(next.nowMs).toBe(later);
    // A replanned run can build the next day ahead, like a loaded one.
    expect(typeof next.prepareDays).toBe("function");
    expect(next.source).toBe(run.source);
    expect(next.counts).toBe(run.counts);
    const after = next.lineup.channels.find(
      (c) => c.id.value === first.id.value,
    );
    expect(after?.state).not.toBe("on");
    expect(next.days.some((d) => d.channel.id.value === first.id.value)).toBe(
      false,
    );
    // The run handed in is not changed.
    expect(
      run.lineup.channels.find((c) => c.id.value === first.id.value)?.state,
    ).toBe("on");
  });

  it("carries the Use my collections switch the viewer turned on the screen", async () => {
    const run = await load();
    expect(run.lineup.useMyCollections).toBe(true);
    const off = await replanned(run, [], NOW_MS, false);
    expect(off.lineup.useMyCollections).toBe(false);
    // The next replan of that run keeps it.
    expect((await replanned(off, [], NOW_MS)).lineup.useMyCollections).toBe(
      false,
    );
  });

  it("gives the number a channel ends up at, or null for one it does not hold", async () => {
    const run = await load();
    const first = run.lineup.channels.find((c) => c.state === "on");
    if (first === undefined) throw new Error("No channel is on.");
    const next = await replanned(
      run,
      [
        {
          id: first.id.value,
          state: "on",
          numberOverride: 777,
          optInConfirmed: false,
        },
      ],
      NOW_MS,
    );
    expect(numberOfChannel(next, first.id.value)).toBe(777);
    expect(numberOfChannel(next, "starter:not-a-channel")).toBeNull();
  });

  it("a second close during a replan supersedes the first: only the last gives a lineup", async () => {
    const run = await load();
    const first = run.lineup.channels.find((c) => c.state === "on");
    if (first === undefined) throw new Error("No channel is on.");
    const hide = [
      {
        id: first.id.value,
        state: "userHidden" as const,
        numberOverride: null,
        optInConfirmed: false,
      },
    ];
    const one = replanned(run, hide, NOW_MS);
    const two = replanned(run, [], NOW_MS);
    await expect(one).rejects.toBeInstanceOf(StepsCancelled);
    const kept = await two;
    expect(
      kept.lineup.channels.find((c) => c.id.value === first.id.value)?.state,
    ).toBe("on");
  });
});
