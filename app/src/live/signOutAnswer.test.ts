import { YES_ARM_MS } from "../signin/SignInScreen";
import {
  openQuestion,
  pressQuestion,
  type QuestionKey,
  type QuestionState,
} from "./signOutAnswer";

// The sign-out question (Fire: SignOutViewModel). The safe answer has the focus on open; Up is Stay, Down is Sign out; Back
// stays. On top of Fire's: Select on Sign out counts only after YES_ARM_MS of quiet since the last key, so a held or
// repeated Select (or Down then Select in one burst) cannot sign out.

function run(
  from: QuestionState,
  steps: ReadonlyArray<readonly [QuestionKey, number]>,
) {
  let state = from;
  let last: ReturnType<typeof pressQuestion>["answer"] = null;
  for (const [key, at] of steps) {
    const r = pressQuestion(state, key, at);
    state = r.state;
    last = r.answer;
  }
  return { state, last };
}

describe("the sign-out question", () => {
  const open = openQuestion(1000);

  it("opens on Stay signed in", () => {
    expect(open.focus).toBe("stay");
  });

  it("Select right after opening, or held, stays signed in and never signs out", () => {
    expect(run(open, [["select", 1010]]).last).toBe("stay");
    let state = open;
    const answers: unknown[] = [];
    for (const at of [1000, 1050, 1100]) {
      const r = pressQuestion(state, "select", at);
      state = r.state;
      answers.push(r.answer);
    }
    expect(answers).toEqual(["stay", null, null]);
  });

  it("Back stays signed in, at any time", () => {
    expect(run(open, [["back", 1001]]).last).toBe("stay");
    expect(
      run(open, [
        ["down", 1100],
        ["back", 1200],
      ]).last,
    ).toBe("stay");
  });

  it("Down moves to Sign out, Up back to Stay", () => {
    expect(run(open, [["down", 1100]]).state.focus).toBe("signOut");
    expect(
      run(open, [
        ["down", 1100],
        ["up", 1200],
      ]).state.focus,
    ).toBe("stay");
  });

  it("Select on Sign out right after Down is ignored", () => {
    expect(
      run(open, [
        ["down", 1100],
        ["select", 1110],
      ]).last,
    ).toBeNull();
  });

  it("Select on Sign out signs out only after the quiet window since the last key", () => {
    const down = run(open, [["down", 1100]]).state;
    expect(
      pressQuestion(down, "select", 1100 + YES_ARM_MS - 1).answer,
    ).toBeNull();
    expect(pressQuestion(down, "select", 1100 + YES_ARM_MS).answer).toBe(
      "signOut",
    );
  });

  it("a Select that was ignored restarts the window, so a held Select never gets through", () => {
    let state = run(open, [["down", 1100]]).state;
    let t = 1100;
    for (let i = 0; i < 40; i++) {
      t += 100; // a key repeat every 100 ms, four seconds in all
      const r = pressQuestion(state, "select", t);
      expect(r.answer).toBeNull();
      state = r.state;
    }
  });

  it("a clock that goes backwards is never read as quiet", () => {
    const down = run(open, [["down", 5000]]).state;
    expect(pressQuestion(down, "select", 4000).answer).toBeNull();
  });

  it("Select on Stay (after Up) stays", () => {
    expect(
      run(open, [
        ["down", 1100],
        ["up", 3000],
        ["select", 4000],
      ]).last,
    ).toBe("stay");
  });

  it("the Sign out answer ends the question: nothing after it answers again", () => {
    const down = run(open, [["down", 1100]]).state;
    const done = pressQuestion(down, "select", 3000);
    expect(done.answer).toBe("signOut");
    expect(pressQuestion(done.state, "select", 6000).answer).toBeNull();
    expect(pressQuestion(done.state, "back", 6000).answer).toBeNull();
  });
});
