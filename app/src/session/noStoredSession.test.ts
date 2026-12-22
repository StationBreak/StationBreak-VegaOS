// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { createAppServices } from "../composition";
import type { KeyValueStore } from "../storage/deviceStore";
import { FakeJellyfin } from "../data/testing/fakeJellyfin";
import { FakeNative } from "../keystore/testing";

// At launch the logos go when the store CONFIRMS no session is stored, and stay when it cannot say.

const mockClear = jest.fn(() => Promise.resolve());
jest.mock("../lineup/deviceLineups", () => ({
  deviceLibraryCache: () => null,
  deviceLogos: () => ({ clear: mockClear }),
}));

async function launch(getItem: KeyValueStore["getItem"]) {
  const { service } = createAppServices({
    kv: {
      getItem,
      setItem: async () => undefined,
      removeItem: async () => undefined,
    },
    native: new FakeNative(),
    transport: new FakeJellyfin(),
  });
  return service.restore();
}

beforeEach(() => mockClear.mockClear());

it("clears the logos at a launch with no stored session", async () => {
  expect((await launch(async () => null)).kind).toBe("signedOut");
  expect(mockClear).toHaveBeenCalled();
});

it("keeps them when the stored session cannot be read", async () => {
  await launch(() => Promise.reject(new Error("io")));
  expect(mockClear).not.toHaveBeenCalled();
});
