const mockRegistryGet = jest.fn((_name: string): unknown => null);
jest.mock("@amazon-devices/keplerscript-turbomodule-api", () => ({
  TurboModuleRegistry: { get: (name: string) => mockRegistryGet(name) },
}));
const mockFiles = new Map<string, string>();
let mockHasFs = true;
let mockLoadThrows = false;
jest.mock(
  "@react-native-async-storage/async-storage",
  () => {
    if (mockLoadThrows) throw new Error("no native library");
    return { __esModule: true, default: undefined };
  },
  { virtual: true },
);
jest.mock("@amazon-devices/kepler-file-system", () => ({
  get KeplerFileSystem() {
    return mockHasFs
      ? {
          exists: async (p: string) => mockFiles.has(p),
          readFileAsString: async (p: string) => mockFiles.get(p) ?? "",
          writeStringToFile: async (p: string, c: string) => {
            mockFiles.set(p, c);
            return c.length;
          },
          removeFile: async (p: string) => {
            mockFiles.delete(p);
          },
        }
      : undefined;
  },
}));

import type { KeyValueStore } from "./deviceStore";

function fresh(): {
  DEVICE_STORE: KeyValueStore;
  hasDeviceStore: () => boolean;
} {
  let mod: typeof import("./deviceStore") | undefined;
  jest.isolateModules(() => {
    mod = require("./deviceStore");
  });
  return mod as typeof import("./deviceStore");
}

beforeEach(() => {
  mockRegistryGet.mockReset().mockReturnValue(null);
  mockFiles.clear();
  mockHasFs = true;
  mockLoadThrows = false;
});

describe("the device store without AsyncStorage's native library (the stick)", () => {
  it("keeps values in files, so they survive a relaunch", async () => {
    const first = fresh();
    expect(first.hasDeviceStore()).toBe(true);
    await first.DEVICE_STORE.setItem("stationbreak.libraries.v1", "kept");
    // A relaunch is a new module instance over the same files.
    expect(
      await fresh().DEVICE_STORE.getItem("stationbreak.libraries.v1"),
    ).toBe("kept");
  });

  it("has no store, and every call fails, when the file system is missing too", async () => {
    mockHasFs = false;
    const store = fresh();
    expect(store.hasDeviceStore()).toBe(false);
    await expect(store.DEVICE_STORE.getItem("a.b")).rejects.toThrow();
  });

  it("falls back to files when the native library is there but its package cannot be loaded", async () => {
    mockRegistryGet.mockReturnValue({});
    mockLoadThrows = true;
    const store = fresh();
    expect(store.hasDeviceStore()).toBe(true);
    await store.DEVICE_STORE.setItem("a.b", "kept");
    expect(await fresh().DEVICE_STORE.getItem("a.b")).toBe("kept");
  });
});
