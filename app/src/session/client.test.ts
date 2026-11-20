import {
  createAppTransport,
  createMediaServer,
  DEBUG_BUILD,
  debugClientOptions,
} from "./client";
import { inMemoryRepo, memoryDeviceIds } from "./testing";
import {
  FakeJellyfin,
  SYNTHETIC_PASSWORD,
  SYNTHETIC_USER,
} from "../data/testing/fakeJellyfin";
import { SessionHolder } from "./sessionHolder";
import { SessionService } from "./sessionService";

describe("the app's transport wiring", () => {
  it("says what the Vega spike showed: redirects are not refused, Authorization is stripped", () => {
    const transport = createAppTransport(jest.fn() as unknown as typeof fetch);
    expect(transport.refusesRedirects).toBe(false);
    expect(transport.redirectsStripAuthorizationAndAreReported).toBe(true);
  });

  it("so a password sign-in over the platform fetch is refused before any password is sent", async () => {
    const fetchImpl = jest.fn(() =>
      Promise.reject(new TypeError("no network in tests")),
    );
    const server = createMediaServer(
      createAppTransport(fetchImpl as unknown as typeof fetch),
      memoryDeviceIds(),
    );
    const service = new SessionService(
      server,
      new SessionHolder(),
      inMemoryRepo(server),
    );
    const outcome = await service.signIn({
      address: "https://media.example",
      username: "synthetic-user",
      password: "synthetic-password",
    });
    // Whatever the probe saw (nothing, here), no call carried a body.
    for (const call of fetchImpl.mock.calls as unknown as [
      string,
      { body: string | null },
    ][]) {
      expect(call[1].body).toBeNull();
    }
    expect(outcome.ok).toBe(false);
  });
});

describe("the debug-only sign-in allowances (issue #46)", () => {
  // The transport as Vega's `fetch` is: follows redirects, and strips Authorization (the virtual-device spike).
  const vega = () =>
    new FakeJellyfin({ refusesRedirects: false, stripsAuthorization: true });
  const passwordSent = (fake: FakeJellyfin) =>
    fake.requests.some((r) => (r.body ?? "").includes(SYNTHETIC_PASSWORD));
  const ADDRESSES = [
    "http://10.0.2.2:8096",
    "http://10.0.2.2",
    "https://10.0.2.2:8096",
    "https://media.example",
    "http://media.example:8096",
    "http://192.0.2.20:8096",
    "http://localhost:8096",
    "http://127.0.0.1:8096",
    "http://192.168.1.20:8096",
    "http://[::1]:8096",
    "10.0.2.2:8096",
  ];

  it("the one constant is the platform's __DEV__", () => {
    expect(DEBUG_BUILD).toBe(__DEV__);
  });

  it("the strip flag is true only in a debug build; the refuse flag is false in both", () => {
    const fetchImpl = jest.fn() as unknown as typeof fetch;
    const debug = createAppTransport(fetchImpl, true);
    const release = createAppTransport(fetchImpl, false);
    expect(debug.refusesRedirects).toBe(false);
    expect(debug.redirectsStripAuthorizationAndAreReported).toBe(true);
    expect(release.refusesRedirects).toBe(false);
    expect(release.redirectsStripAuthorizationAndAreReported).toBe(false);
  });

  it("with the constant false neither allowance is set", () => {
    const options = debugClientOptions(false);
    expect(options.allowBodySecretOverHttpsOnly).not.toBe(true);
    expect(options.debugPasswordSignInToEmulatorHost).not.toBe(true);
    expect(options.debugPasswordSignInToPrivateIpv4).not.toBe(true);
    expect(Object.values(options).some((v) => v === true)).toBe(false);
  });

  it("with the constant true both are set, and nothing else is", () => {
    expect(debugClientOptions(true)).toEqual({
      allowBodySecretOverHttpsOnly: true,
      debugPasswordSignInToEmulatorHost: true,
      debugPasswordSignInToPrivateIpv4: true,
    });
  });

  /** Signs in, saying yes once if the outcome asks for one, as the screen would. */
  async function signInSayingYes(service: SessionService, address: string) {
    const input = {
      address,
      username: SYNTHETIC_USER,
      password: SYNTHETIC_PASSWORD,
    };
    const first = await service.signIn(input);
    if (first.ok || first.cleartext === undefined) return first;
    return service.signIn({ ...input, cleartextConfirmation: first.cleartext });
  }

  it("a release configuration cannot sign in with a password to any address, and sends no password", async () => {
    for (const address of ADDRESSES) {
      const fake = vega();
      const server = createMediaServer(fake, memoryDeviceIds(), false);
      const service = new SessionService(
        server,
        new SessionHolder(),
        inMemoryRepo(server),
      );
      const outcome = await signInSayingYes(service, address);
      expect(outcome.ok).toBe(false);
      expect(passwordSent(fake)).toBe(false);
      expect(service.availability(address).password).toBe(false);
      expect(service.availability(address).quickConnect).toBe(false);
    }
  });

  it("a debug configuration signs in with a password over http to private IPv4 literals only", async () => {
    for (const address of ADDRESSES) {
      const fake = vega();
      const server = createMediaServer(fake, memoryDeviceIds(), true);
      const holder = new SessionHolder();
      const service = new SessionService(server, holder, inMemoryRepo(server));
      const outcome = await signInSayingYes(service, address);
      const allowed = /^http:\/\/(10\.0\.2\.2|192\.168\.1\.20)(:|$)/.test(
        address,
      );
      expect(outcome.ok).toBe(allowed);
      expect(passwordSent(fake)).toBe(allowed);
    }
  });

  // The test runs under Node, but the app's types do not include Node's: reach `fs` and `path` without them.
  interface Dirent {
    readonly name: string;
    isDirectory(): boolean;
  }
  const fs = jest.requireActual("fs") as {
    readdirSync(dir: string, options: { withFileTypes: true }): Dirent[];
    readFileSync(file: string, encoding: "utf8"): string;
  };
  const path = jest.requireActual("path") as {
    join(...parts: string[]): string;
    dirname(file: string): string;
    relative(from: string, to: string): string;
  };

  it("only client.ts names the allowances: nothing else in the app can switch one on", () => {
    const names = [
      "allowBodySecretOverHttpsOnly",
      "debugPasswordSignInToEmulatorHost",
      "debugPasswordSignInToPrivateIpv4",
    ];
    const offenders: string[] = [];
    const srcRoot = path.dirname(
      path.dirname(expect.getState().testPath ?? ""),
    );
    expect(srcRoot).toMatch(/src$/);
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (
          /\.(ts|tsx)$/.test(entry.name) &&
          !/\.test\.(ts|tsx)$/.test(entry.name) &&
          entry.name !== "client.ts" &&
          names.some((n) => fs.readFileSync(full, "utf8").includes(n))
        ) {
          offenders.push(path.relative(srcRoot, full));
        }
      }
    };
    walk(srcRoot);
    expect(offenders).toEqual([]);
  });
});
