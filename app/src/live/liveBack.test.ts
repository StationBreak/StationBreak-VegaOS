import { backFromLive, leaveSignsOutSession } from "./liveBack";

// Back never ends the session (reference spec 17, owner decision P1: show -> guide -> exit). Only an explicit sign-out
// and a SessionExpired do.
describe("Back on the live screen", () => {
  it("opens the guide from the full picture", () => {
    expect(backFromLive({ guideOpen: false })).toEqual({ kind: "openGuide" });
  });

  it("leaves live TV from the guide, without signing out", () => {
    const action = backFromLive({ guideOpen: true });
    expect(action).toEqual({ kind: "exit" });
    expect(leaveSignsOutSession(action)).toBe(false);
  });

  it("does not sign out when it only opens the guide", () => {
    expect(leaveSignsOutSession(backFromLive({ guideOpen: false }))).toBe(
      false,
    );
  });

  it("still signs out for an explicit sign-out", () => {
    expect(leaveSignsOutSession({ kind: "signOut" })).toBe(true);
  });
});
