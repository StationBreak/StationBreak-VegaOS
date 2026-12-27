// The channel before the one being watched, for Menu (Fire's `Tuned`: `previous`, set when the channel changes, kept for
// this run only and never saved). Kept by channel id, as Fire,
// so a renumbering does not move it to another channel. No React or Vega imports.
import type { ChannelDay } from "@stationbreak/core";
import { flipEntries } from "./onAir";

export class ChannelHistory {
  private current: string | null = null;

  private before: string | null = null;

  /** The channel the viewer left for this one; null until the channel has changed once. */
  get previous(): string | null {
    return this.before;
  }

  /** `channel` is now the one watched. Moving to the channel already watched changes nothing. */
  moveTo(channel: string): void {
    if (this.current !== null && this.current !== channel) {
      this.before = this.current;
    }
    this.current = channel;
  }
}

/**
 * Where Menu goes: the previous channel's number in this lineup while it still has it, else null (Fire: "nothing happens when there is no
 * previous channel, or it is gone or off the air", `Flipper.previous`).
 */
export function recallTarget(
  history: ChannelHistory,
  days: readonly ChannelDay[],
): number | null {
  const wanted = history.previous;
  return flipEntries(days).find((e) => e.id === wanted)?.number ?? null;
}
