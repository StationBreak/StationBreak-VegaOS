// The pace of a held Up or Down (the reference's `HeldFlip`, #430): the press steps at once, then the key's auto-repeats step
// on a fixed grid from the press, the first `delayMs` after it and then every `everyMs`, whatever rate the remote repeats
// at. At most one step per repeat: a repeat that arrives after a gap steps once, not once for each step it missed, so the
// number never jumps further than the viewer could read. Times are the caller's, in ms from any one clock. No React or Vega
// imports.
export class HeldFlip {
  private pressedAtMs: number | null = null;

  private stepped = 0;

  constructor(
    private readonly delayMs: number,
    private readonly everyMs: number,
  ) {}

  /** A new press (not a repeat) at `atMs`: it steps, and the grid starts from it. */
  press(atMs: number): void {
    this.pressedAtMs = atMs;
    this.stepped = 0;
  }

  /** True when the repeat at `atMs` is due a step. A repeat with no press before it never steps. */
  repeatSteps(atMs: number): boolean {
    const since = this.pressedAtMs === null ? null : atMs - this.pressedAtMs;
    // How many grid points the hold has passed: the first at the delay, then one every period.
    const due =
      since === null || since < this.delayMs
        ? 0
        : 1 + Math.floor((since - this.delayMs) / Math.max(1, this.everyMs));
    const steps = due > this.stepped;
    if (steps) this.stepped = due;
    return steps;
  }
}
