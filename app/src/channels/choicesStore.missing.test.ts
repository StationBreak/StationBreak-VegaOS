// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// A device whose OS lacks AsyncStorage's native library: the registry has no module, and the package (which throws as
// soon as it is loaded there) must never be loaded. Reads give no choices; writes and removals report not saved.
const mockLoaded = jest.fn();
jest.mock("@amazon-devices/keplerscript-turbomodule-api", () => ({
  TurboModuleRegistry: { get: () => null },
}));
jest.mock(
  "@react-native-async-storage/async-storage",
  () => {
    mockLoaded();
    throw new Error("[@RNC/AsyncStorage]: NativeModule: AsyncStorage is null.");
  },
  { virtual: true },
);

import { ChoicesStore } from "./choicesStore";

const SERVER = "0123456789abcdef0123456789abcdef";
const USER = "fedcba9876543210fedcba9876543210";

describe("ChoicesStore without the device library", () => {
  it("never loads the package; a read fails (it is not 'none'); writes and removals are not saved", async () => {
    const store = new ChoicesStore();
    await expect(store.read(SERVER, USER)).rejects.toThrow();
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
    expect(mockLoaded).not.toHaveBeenCalled();
  });
});
