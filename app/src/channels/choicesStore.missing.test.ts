// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// A device whose OS lacks AsyncStorage's native library: the package throws as soon as it is loaded. Loading this file
// must not throw, reads give no choices, and writes and removals report that nothing was saved.
jest.mock(
  "@react-native-async-storage/async-storage",
  () => {
    throw new Error("[@RNC/AsyncStorage]: NativeModule: AsyncStorage is null.");
  },
  { virtual: true },
);

import { ChoicesStore } from "./choicesStore";

const SERVER = "0123456789abcdef0123456789abcdef";
const USER = "fedcba9876543210fedcba9876543210";

describe("ChoicesStore without the device library", () => {
  it("reads no choices and reports writes and removals as not saved", async () => {
    const store = new ChoicesStore();
    await expect(store.read(SERVER, USER)).resolves.toEqual([]);
    await expect(
      store.write(SERVER, USER, [
        {
          id: "starter:example-one",
          state: "userHidden",
          numberOverride: null,
          optInConfirmed: false,
        },
      ]),
    ).resolves.toBe(false);
    await expect(store.forget(SERVER, USER)).resolves.toBe(false);
  });
});
