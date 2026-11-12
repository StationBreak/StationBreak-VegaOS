// What the platform's Back does on the live screen, apart from React so it can be tested without a renderer. No React or
// Vega imports.
//
// Reference (spec 17, owner decision P1, "show -> guide -> exit"): Back from the full picture opens the guide; Back in
// the guide leaves live TV. Leaving live TV is not signing out: the reference keeps the stored session, and here the
// session is simply dropped with the process when the app exits. Only an explicit sign-out or a SessionExpired ends it.

export type BackAction =
  | { readonly kind: "openGuide" }
  /** Leave live TV (exit the app). The session is not touched. */
  | { readonly kind: "exit" }
  /** The "Sign out" button, not a Back key. */
  | { readonly kind: "signOut" };

export function backFromLive(state: { guideOpen: boolean }): BackAction {
  return state.guideOpen ? { kind: "exit" } : { kind: "openGuide" };
}

export function leaveSignsOutSession(action: BackAction): boolean {
  return action.kind === "signOut";
}
