// A handle a platform view makes for the player (the video surface, the captions view), and which player holds it.
// The view may appear or go at any time, and players come and go with every tune: the current player is given the
// view's handle once it has finished initialising, at most once per handle, and gives it back before it is released
// or when the view goes (#124). Platform failures are swallowed: their messages are not kept.

export class ViewHandle<P> {
  // The handle the view holds, if it has one, and the handle the current player was last given.
  private view: string | null = null;

  private given: string | null = null;

  // While true the view's handle is not given to the current player (`created` waits): a player kept across tunes has had the handle
  // taken back and gets it again once its new load is ready (`ready` ends the hold).
  private held = false;

  constructor(
    private readonly give: (player: P, handle: string) => void,
    private readonly take: (player: P, handle: string) => void,
  ) {}

  /** The view made `handle`. `player` (the current one, if any) is given it now when it has finished initialising. */
  created(handle: string, player: P | null, initialised: boolean): void {
    this.view = handle;
    if (player !== null && initialised && !this.held && this.given !== handle) {
      this.giveTo(player, handle);
    }
  }

  /** The view's `handle` went: the current player gives it back if it holds it, and it is forgotten. */
  destroyed(handle: string, player: P | null): void {
    if (this.given === handle && player !== null) this.takeFrom(player);
    if (this.view === handle) this.view = null;
  }

  /** Holds the handle back from the current player until `ready` (a kept player's new load is under way). */
  holdBack(): void {
    this.held = true;
  }

  /** `player` finished initialising (or its new load is ready): it is given the view's handle, if there is one and it has not got it. */
  ready(player: P): void {
    this.held = false;
    if (this.view !== null && this.given !== this.view) {
      this.giveTo(player, this.view);
    }
  }

  /** Whether the current player holds the view's handle now (debug traces). */
  get isGiven(): boolean {
    return this.given !== null;
  }

  /** Ends a hold without giving anything: the player it was for is gone, so a hold never outlives it. */
  reset(): void {
    this.held = false;
  }

  /** `player` is being released: it gives back the handle it holds, if any. */
  release(player: P): void {
    if (this.given !== null) this.takeFrom(player);
  }

  private giveTo(player: P, handle: string): void {
    // Recorded first: the platform may keep the handle even when the call then throws, and it is taken back on release.
    if (this.given !== null && this.given !== handle) this.takeFrom(player);
    this.given = handle;
    try {
      this.give(player, handle);
    } catch {
      // The platform's message is not kept.
    }
  }

  private takeFrom(player: P): void {
    const handle = this.given;
    if (handle === null) return;
    try {
      this.take(player, handle);
    } catch {
      // The platform's message is not kept.
    }
    this.given = null;
  }
}
