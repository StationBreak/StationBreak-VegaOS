// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { FilePort } from "../platform/filePort";
import { deviceLibraryCache, deviceLogos } from "./deviceLineups";

// The device's wiring of the logo store: a sign-out's clear reaches it, and takes the logos an index has lost.

const mockFiles = new Map<string, string>();
jest.mock("../platform/filePort", () => ({
  DATA_DIR: "/data",
  findFilePort: (): FilePort => ({
    exists: async (path) => mockFiles.has(path),
    read: async (path) => mockFiles.get(path)!,
    write: async (path, text) => {
      mockFiles.set(path, text);
    },
    remove: async (path) => {
      mockFiles.delete(path);
    },
    list: async () => [...mockFiles.keys()],
  }),
}));

it("a sign-out's clear removes the logos, one the index never named among them, and nothing else", async () => {
  await deviceLogos()!.put("account", "a", Uint8Array.from([1]));
  mockFiles.set("/data/stationbreak.logo.v1.00000000000000ff.ks0", "1:1:x");
  mockFiles.set("/data/stationbreak.kidslock.v1.ks0", "1:1:x");
  await deviceLibraryCache()!.clear();
  expect([...mockFiles.keys()].filter((p) => !p.includes("snapshot"))).toEqual([
    "/data/stationbreak.kidslock.v1.ks0",
  ]);
});
