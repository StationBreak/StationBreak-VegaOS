// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  failure,
  ok,
  type MediaServer,
  type Session,
} from "@stationbreak/core";
import { loadDetailsFor } from "./loadDetails";

// The guide's way to ask the server about a programme: the signed-in session, and null for anything that is not details. Synthetic ids.

const ID = "0123456789abcdef0123456789abcdef";
const SESSION = {} as unknown as Session;
const DETAILS = {
  overview: "About it",
  productionYear: 2001,
  genres: ["Drama"],
  runtime: null,
  officialRating: null,
  criticRating: null,
  communityRating: null,
  media: null,
  logo: null,
};

describe("loadDetailsFor", () => {
  it("asks for the item with the held session and gives the details", async () => {
    const itemDetails = jest.fn(() => Promise.resolve(ok(DETAILS)));
    const load = loadDetailsFor(
      { itemDetails } as unknown as Pick<MediaServer, "itemDetails">,
      { current: () => SESSION },
    );
    expect(await load(ID)).toEqual(DETAILS);
    expect(itemDetails).toHaveBeenCalledWith(SESSION, expect.anything());
  });

  it("is null with no session, a refusal, a throw or an id that is not one", async () => {
    const refused = {
      itemDetails: () =>
        Promise.resolve(failure({ kind: "HttpUnauthorized", causes: [] })),
    } as unknown as Pick<MediaServer, "itemDetails">;
    const thrown = {
      itemDetails: () => Promise.reject(new Error("synthetic")),
    } as unknown as Pick<MediaServer, "itemDetails">;
    const never = { itemDetails: jest.fn() } as unknown as Pick<
      MediaServer,
      "itemDetails"
    >;
    expect(await loadDetailsFor(never, { current: () => null })(ID)).toBeNull();
    expect(never.itemDetails).not.toHaveBeenCalled();
    expect(
      await loadDetailsFor(refused, { current: () => SESSION })(ID),
    ).toBeNull();
    expect(
      await loadDetailsFor(thrown, { current: () => SESSION })(ID),
    ).toBeNull();
    expect(
      await loadDetailsFor(never, { current: () => SESSION })("not an id"),
    ).toBeNull();
  });
});
