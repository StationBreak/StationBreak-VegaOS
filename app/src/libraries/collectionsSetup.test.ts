import { canonicalId } from "@stationbreak/core/src/model/types";
import { createLineup } from "@stationbreak/core/src/engine/lineup/lineup";
import { refreshMeta } from "@stationbreak/core/src/engine/lineup/refreshMeta";
import type { LineupStart } from "../lineup/lineupKeeper";
import { COLLECTIONS_DEFAULT, collectionsStartOf } from "./collectionsSetup";

// The switch starts from the stored setting (Fire LibrariesViewModelTest: theSwitchStartsFromTheStoredSettingAndAnUnchangedOneWritesNothing,
// aReturningAccountWithTheSettingOffStartsOff...). Synthetic ids only.

const SERVER = "5e".padStart(32, "0");
const USER = "5f".padStart(32, "0");
const lineupWith = (useMyCollections: boolean, finalised: boolean) =>
  createLineup({
    serverId: canonicalId(SERVER),
    userId: canonicalId(USER),
    catalogVersion: 1,
    utcOffsetMinutes: 0,
    finalised,
    channels: [],
    useMyCollections,
  });
const keeperOf = (start: LineupStart | Error) => ({
  start: jest.fn((_s: string, _u: string) =>
    start instanceof Error ? Promise.reject(start) : Promise.resolve(start),
  ),
});
const startOf = (
  lineup: ReturnType<typeof lineupWith> | null,
): LineupStart => ({
  lineup,
  meta: refreshMeta(),
  writable: true,
  revision: 0,
  moveMarkerMs: null,
  reason: lineup === null ? "new" : "loaded",
});

describe("where the Use my collections switch starts", () => {
  it("is on, not finalised, for an account with no lineup", async () => {
    expect(
      await collectionsStartOf(keeperOf(startOf(null)), SERVER, USER),
    ).toEqual({ on: true, finalised: false });
  });

  it("is the stored lineup's flag and finalised state", async () => {
    expect(
      await collectionsStartOf(
        keeperOf(startOf(lineupWith(false, true))),
        SERVER,
        USER,
      ),
    ).toEqual({ on: false, finalised: true });
    expect(
      await collectionsStartOf(
        keeperOf(startOf(lineupWith(true, false))),
        SERVER,
        USER,
      ),
    ).toEqual({ on: true, finalised: false });
  });

  it("asks the keeper for the planner ids of the account", async () => {
    const keeper = keeperOf(startOf(null));
    await collectionsStartOf(keeper, SERVER.toUpperCase(), USER);
    expect(keeper.start).toHaveBeenCalledWith(SERVER, USER);
  });

  it("is the default with no store, with ids the store does not take, and when the read fails", async () => {
    expect(await collectionsStartOf(null, SERVER, USER)).toBe(
      COLLECTIONS_DEFAULT,
    );
    expect(
      await collectionsStartOf(keeperOf(startOf(null)), "not-an-id", USER),
    ).toBe(COLLECTIONS_DEFAULT);
    expect(
      await collectionsStartOf(keeperOf(new Error("io")), SERVER, USER),
    ).toBe(COLLECTIONS_DEFAULT);
  });
});
