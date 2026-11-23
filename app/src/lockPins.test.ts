// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The lockfile entries behind the session store's second backend (issue #60, docs/spikes/tscodegen-types-supply-chain.md).
// If one of these versions or hashes changes, the supply-chain note must be redone, so this fails until it is.

export {};
declare const __dirname: string;
const fs = jest.requireActual<{ readFileSync(f: string, e: "utf8"): string }>(
  "fs",
);
const path = jest.requireActual<{ join(...p: string[]): string }>("path");

interface LockEntry {
  version?: string;
  integrity?: string;
  dependencies?: Record<string, string>;
}
const lock = JSON.parse(
  fs.readFileSync(path.join(__dirname, "..", "package-lock.json"), "utf8"),
) as { packages: Record<string, LockEntry> };
const entry = (name: string): LockEntry | undefined =>
  lock.packages[`node_modules/${name}`];

describe("the lockfile pins of the crypto-file backend's packages", () => {
  it("react-native-tscodegen-types stays at the version and tarball hash that were inspected", () => {
    expect(entry("react-native-tscodegen-types")).toMatchObject({
      version: "0.66.0",
      integrity:
        "sha512-4eIrg1iVZWRSBWx3WpmMSIPA/d83hrDc6fOLuu+H1g/1bjNsH6PhV4hZd2Jv4iujEkyp1uHgPcoG/XFme37a/w==",
      dependencies: { "react-native": "^0.60.6" },
    });
  });

  it("there is one copy of it, and it brings no nested React Native", () => {
    const copies = Object.keys(lock.packages).filter((k) =>
      k.endsWith("react-native-tscodegen-types"),
    );
    expect(copies).toEqual(["node_modules/react-native-tscodegen-types"]);
    expect(
      Object.keys(lock.packages).filter((k) =>
        k.startsWith("node_modules/react-native-tscodegen-types/node_modules/"),
      ),
    ).toEqual([]);
  });

  it("keplercrypto and the file system package stay at the reviewed versions and hashes", () => {
    expect(entry("@amazon-devices/keplercrypto")).toMatchObject({
      version: "2.1.4",
      integrity:
        "sha512-ZS3pNmBdef2d4wQudUBs2Z31DaVHH2LaFXII4Jl6/SYNnJqlJx31U5dUHUSMNUwYetbCi1a/aOA3JAScK+lbIw==",
    });
    expect(entry("@amazon-devices/kepler-file-system")).toMatchObject({
      version: "0.0.9",
      integrity:
        "sha512-uvd1TbXKellYqCd3EEtDEkVkLNEC2Tbyuv2d1vMYNXoqFLmbTqyRjA0HBMMAZtRpdWfJVAs82NRrTBaGz19QcA==",
    });
  });
});
