// The channel before the one being watched, for Menu (Fire's `Tuned`: `previous`, set when the channel changes, kept for
// this run only and never saved). No React or Vega imports.
import type { ChannelDay } from "@stationbreak/core/src/engine/lineup/channelDays";
import { flipOrder } from "./onAir";

export class ChannelHistory {
  private current: number | null = null;

  private before: number | null = null;

  /** The channel the viewer left for this one; null until the channel has changed once. */
  get previous(): number | null {
    return this.before;
  }

  /** `channel` is now the one watched. Moving to the channel already watched changes nothing. */
  moveTo(channel: number): void {
    if (this.current !== null && this.current !== channel) {
      this.before = this.current;
    }
    this.current = channel;
  }
}

/**
 * Where Menu goes: the previous channel while the lineup still has it, else null (Fire: "nothing happens when there is no
 * previous channel, or it is gone or off the air", `Flipper.previous`).
 */
export function recallTarget(
  history: ChannelHistory,
  days: readonly ChannelDay[],
): number | null {
  const wanted = history.previous;
  return wanted !== null && flipOrder(days).includes(wanted) ? wanted : null;
}
