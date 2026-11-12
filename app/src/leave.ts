// What leaving a results or failure screen has to undo, apart from React so it can be tested without a renderer.

/** Where a lineup came from: the signed-in server, or the made-up demo data. */
export type LineupKind = "server" | "synthetic";

/**
 * Whether going back to the sign-in screen must also sign out. A server load holds a session token, and a failed load
 * holds it just as a finished one does; leaving without signing out would keep the token and make the next sign-in
 * fail as "already held". Demo data holds none.
 */
export function leavingSignsOut(kind: LineupKind): boolean {
  return kind === "server";
}
