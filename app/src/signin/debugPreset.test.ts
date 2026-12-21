import {
  debugPresetOf,
  isPresetAddress,
  isPrivateIpv4Literal,
} from "./debugPreset";

// Synthetic values only.
const good = {
  address: "http://192.168.0.20",
  username: "viewer",
  password: "synthetic-pw-1",
};

describe("debugPresetOf", () => {
  it("gives the preset in a debug build", () => {
    expect(debugPresetOf(good, true)).toEqual(good);
  });

  it("gives nothing outside a debug build", () => {
    expect(debugPresetOf(good, false)).toBeNull();
  });

  it("gives nothing for an empty or malformed value", () => {
    for (const raw of [
      null,
      undefined,
      1,
      "x",
      [],
      {},
      { ...good, password: 5 },
      { address: good.address, username: "u" },
    ]) {
      expect(debugPresetOf(raw, true)).toBeNull();
    }
  });

  it("refuses an address that is not plain http to a private IPv4 literal", () => {
    for (const address of [
      "https://192.168.0.20",
      "http://8.8.8.8",
      "http://127.0.0.1",
      "http://localhost",
      "http://server.lan",
      "http://192.168.0.20/jellyfin",
      "http://192.168.0.20:0",
      "http://192.168.0.20:65536",
      "http://192.168.0.20:080",
      "http://192.168.000.20",
      "http://user@192.168.0.20",
      "http://192.168.0.20\n",
      " http://192.168.0.20",
    ]) {
      expect(debugPresetOf({ ...good, address }, true)).toBeNull();
    }
  });

  it("accepts the private ranges, a port and a trailing slash", () => {
    for (const address of [
      "http://10.0.0.5",
      "http://172.16.1.1:8096",
      "http://172.31.255.254/",
      "http://192.168.1.2:80/",
    ]) {
      expect(isPresetAddress(address)).toBe(true);
    }
    expect(isPresetAddress("http://172.32.0.1")).toBe(false);
  });

  it("refuses an empty, overlong or non-printable user or password", () => {
    for (const bad of ["", "a\nb", "a\u0000", "é", "x".repeat(300)]) {
      expect(debugPresetOf({ ...good, password: bad }, true)).toBeNull();
      expect(debugPresetOf({ ...good, username: bad }, true)).toBeNull();
    }
  });
});

describe("the preset file", () => {
  interface Dirent {
    readonly name: string;
    isDirectory(): boolean;
  }
  const fs = jest.requireActual("fs") as {
    readFileSync(file: string, encoding: "utf8"): string;
    readdirSync(dir: string, options: { withFileTypes: true }): Dirent[];
  };
  const path = jest.requireActual("path") as {
    join(...parts: string[]): string;
    dirname(file: string): string;
  };
  const app = path.join(
    path.dirname(expect.getState().testPath ?? ""),
    "..",
    "..",
  );

  it("is git-ignored", () => {
    const ignore = fs
      .readFileSync(path.join(app, ".gitignore"), "utf8")
      .split("\n");
    expect(ignore).toContain("src/signin/debugPreset.local.ts");
  });

  it("is emptied before every release build", () => {
    const scripts = JSON.parse(
      fs.readFileSync(path.join(app, "package.json"), "utf8"),
    ).scripts as Record<string, string>;
    expect(scripts["prebuild:release"]).toBe(
      "node scripts/debug-preset.js --clear",
    );
    expect(scripts.build).toBe("npm run build:release");
  });

  it("is required only by App.tsx, only under the literal __DEV__, and used only through debugPresetOf", () => {
    const appText = fs.readFileSync(path.join(app, "src", "App.tsx"), "utf8");
    // The literal __DEV__ lets a Release bundle fold the require away, so the file is not bundled there at all.
    expect(appText).toMatch(
      /const DEBUG_PRESET_RAW: unknown = __DEV__\s*\?[^:]*require\("\.\/signin\/debugPreset\.local"\)\.DEBUG_PRESET_RAW\s*:\s*null;/,
    );
    expect(appText).toContain(
      "preset={debugPresetOf(DEBUG_PRESET_RAW, DEBUG_BUILD)}",
    );
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (
          /\.(ts|tsx|js)$/.test(entry.name) &&
          !/\.test\.(ts|tsx)$/.test(entry.name) &&
          entry.name !== "App.tsx" &&
          /(from|require\()\s*["'][^"']*debugPreset\.local/.test(
            fs.readFileSync(full, "utf8"),
          )
        ) {
          offenders.push(entry.name);
        }
      }
    };
    walk(path.join(app, "src"));
    expect(offenders).toEqual([]);
  });
});

describe("isPrivateIpv4Literal", () => {
  it("accepts canonical dotted-quad private literals and never loopback", () => {
    for (const host of [
      "10.0.0.0",
      "10.255.255.255",
      "172.16.0.0",
      "172.31.0.1",
      "192.168.0.1",
    ]) {
      expect(isPrivateIpv4Literal(host)).toBe(true);
    }
    for (const host of [
      "010.0.0.1",
      "10.0.0.01",
      "10.0.0",
      "10.0.0.0.0",
      "256.1.1.1",
      "10.0.0.256",
      "0xa.0.0.1",
      "192.168.1.1 ",
      "+10.0.0.1",
      "172.15.255.255",
      "127.0.0.1",
      "127.1.2.3",
      "172.32.0.0",
      "",
    ]) {
      expect(isPrivateIpv4Literal(host)).toBe(false);
    }
  });
});

describe("scripts/debug-preset.js gate", () => {
  // The script loads the app's check through scripts/presetGate.js; this fails if that load ever diverges from the source.
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const gate = require("../../scripts/presetGate") as {
    isPresetAddress: (a: string) => boolean;
  };
  it("agrees with isPresetAddress on every address", () => {
    for (const a of [
      "http://10.0.0.1",
      "http://10.255.255.255:8096/",
      "http://172.15.0.1",
      "http://172.16.0.1",
      "http://172.31.0.1:1",
      "http://172.32.0.1",
      "http://192.168.0.20:65535",
      "http://192.168.0.20:65536",
      "http://192.168.0.20:0",
      "http://192.168.0.20:08096",
      "http://127.0.0.1",
      "http://010.0.0.1",
      "http://[::1]",
      "http://fd00::1",
      "http://jellyfin.local",
      "https://192.168.0.20",
      "",
    ]) {
      expect(gate.isPresetAddress(a)).toBe(isPresetAddress(a));
    }
    expect(gate.isPresetAddress("http://10.0.0.1")).toBe(true);
  });
});
