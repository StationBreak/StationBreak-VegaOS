import { forgetViewerState } from "./deviceLineups";

const SERVER = "a".repeat(32);
const USER = "b".repeat(32);

describe("forgetViewerState (Reset channels)", () => {
  it("forgets the choices and the stored lineup", async () => {
    const calls: string[] = [];
    const ok = await forgetViewerState(
      async () => {
        calls.push("choices");
        return true;
      },
      {
        forget: async (s, u) => {
          calls.push(`lineup ${s} ${u}`);
          return true;
        },
      },
      SERVER,
      USER,
    );
    expect(ok).toBe(true);
    expect(calls).toEqual(["choices", `lineup ${SERVER} ${USER}`]);
  });

  it("tries both when the first fails, and says false", async () => {
    let lineup = false;
    const ok = await forgetViewerState(
      async () => false,
      {
        forget: async () => {
          lineup = true;
          return true;
        },
      },
      SERVER,
      USER,
    );
    expect(ok).toBe(false);
    expect(lineup).toBe(true);
  });

  it("a lineup that cannot be forgotten is a failed reset", async () => {
    expect(
      await forgetViewerState(
        async () => true,
        { forget: async () => false },
        SERVER,
        USER,
      ),
    ).toBe(false);
  });

  it("a device with no stored lineup forgets the choices alone", async () => {
    expect(await forgetViewerState(async () => true, null, SERVER, USER)).toBe(
      true,
    );
  });
});
