// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// A device that has AsyncStorage's native module: the package is loaded on first use and the store goes through it.
const mockStore = new Map<string, string>();
jest.mock("@amazon-devices/keplerscript-turbomodule-api", () => ({
  TurboModuleRegistry: {
    get: (name: string) => (name === "RNCAsyncStorage" ? {} : null),
  },
}));
jest.mock(
  "@react-native-async-storage/async-storage",
  () => ({
    __esModule: true,
    default: {
      getItem: (k: string) => Promise.resolve(mockStore.get(k) ?? null),
      setItem: (k: string, v: string) => {
        mockStore.set(k, v);
        return Promise.resolve();
      },
      removeItem: (k: string) => {
        mockStore.delete(k);
        return Promise.resolve();
      },
    },
  }),
  { virtual: true },
);

import { ChoicesStore } from "./choicesStore";

const SERVER = "0123456789abcdef0123456789abcdef";
const USER = "fedcba9876543210fedcba9876543210";
const CHOICE = {
  id: "starter:example-one",
  state: "userHidden",
  numberOverride: null,
  optInConfirmed: false,
} as const;

describe("ChoicesStore with the device library", () => {
  it("writes, reads back and forgets through the package", async () => {
    const store = new ChoicesStore();
    await expect(store.write(SERVER, USER, [CHOICE])).resolves.toBe(true);
    await expect(store.read(SERVER, USER)).resolves.toEqual([CHOICE]);
    await expect(store.forget(SERVER, USER)).resolves.toBe(true);
    await expect(store.read(SERVER, USER)).resolves.toEqual([]);
  });
});
