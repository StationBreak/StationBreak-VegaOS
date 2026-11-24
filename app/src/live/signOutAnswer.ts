// The sign-out question's logic, apart from React so it can be tested without a renderer. No React or Vega imports.
//
// The Fire's question (SignOutViewModel, feature/settings): two answers, "Stay signed in" first and focused on open; Up is
// Stay, Down is Sign out, Select chooses, Back stays. Its protection is that default focus: a press (or a run of them) of
// Select straight after opening stays signed in. It has no timing gate. This one adds the sign-in "yes" window
// (`YES_ARM_MS`, signin/SignInScreen.tsx): Select on Sign out counts only after that much quiet since the last key, and an
// ignored Select restarts the window, so a held or repeated key never signs out, whatever the focus.

import { YES_ARM_MS } from "../signin/SignInScreen";

export type QuestionKey = "up" | "down" | "select" | "back";
export type QuestionChoice = "stay" | "signOut";

export interface QuestionState {
  readonly focus: QuestionChoice;
  /** When the question opened or a key last arrived (the monotonic clock of the sign-in yes). */
  readonly lastKeyAt: number;
  /** An answer was given: nothing after it answers again. */
  readonly done: boolean;
}

export function openQuestion(at: number): QuestionState {
  return { focus: "stay", lastKeyAt: at, done: false };
}

/** The new state, and the answer when this key gave one ("stay" closes the question; "signOut" starts the sign-out). */
export function pressQuestion(
  state: QuestionState,
  key: QuestionKey,
  at: number,
): { state: QuestionState; answer: QuestionChoice | null } {
  if (state.done) return { state, answer: null };
  const stamped = { ...state, lastKeyAt: at };
  switch (key) {
    case "up":
      return { state: { ...stamped, focus: "stay" }, answer: null };
    case "down":
      return { state: { ...stamped, focus: "signOut" }, answer: null };
    case "back":
      return { state: { ...stamped, done: true }, answer: "stay" };
    case "select": {
      if (state.focus === "stay") {
        return { state: { ...stamped, done: true }, answer: "stay" };
      }
      const quiet = at - state.lastKeyAt;
      // A clock that went backwards is never quiet.
      if (quiet < 0 || quiet < YES_ARM_MS)
        return { state: stamped, answer: null };
      return { state: { ...stamped, done: true }, answer: "signOut" };
    }
  }
}
