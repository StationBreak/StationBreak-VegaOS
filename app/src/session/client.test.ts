import {
  CLIENT_OPTIONS,
  createAppTransport,
  createMediaServer,
  DEBUG_BUILD,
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
  it("says what the Vega measurements showed: redirects are not refused, Authorization is stripped, in every build", () => {
    const transport = createAppTransport(jest.fn() as unknown as typeof fetch);
    expect(transport.refusesRedirects).toBe(false);
    expect(transport.redirectsStripAuthorizationAndAreReported).toBe(true);
  });

  it("the client is told both sign-ins may go through it, in every build", () => {
    expect(CLIENT_OPTIONS).toEqual({ allowSignInOverFollowingTransport: true });
  });

  it("the one debug constant is the platform's __DEV__", () => {
    expect(DEBUG_BUILD).toBe(__DEV__);
  });
});

describe("sign-in through the app's client (issue #46)", () => {
  // The transport as Vega's `fetch` is: follows redirects, strips Authorization, reports the final URL.
  const vega = (endsAt?: string | null) =>
    new FakeJellyfin({
      refusesRedirects: false,
      stripsAuthorization: true,
      ...(endsAt === undefined ? {} : { endsAt }),
    });
  const passwordSent = (fake: FakeJellyfin) =>
    fake.requests.some((r) => (r.body ?? "").includes(SYNTHETIC_PASSWORD));
  const serviceOver = (fake: FakeJellyfin) => {
    const server = createMediaServer(fake, memoryDeviceIds());
    const holder = new SessionHolder();
    return {
      holder,
      service: new SessionService(server, holder, inMemoryRepo(server)),
    };
  };
  const input = (address: string) => ({
    address,
    username: SYNTHETIC_USER,
    password: SYNTHETIC_PASSWORD,
  });

  it("a password sign-in over https goes through, with no yes asked", async () => {
    const fake = vega();
    const { holder, service } = serviceOver(fake);
    expect(await service.signIn(input("https://media.example"))).toEqual({
      ok: true,
    });
    expect(holder.current()).not.toBeNull();
    expect(passwordSent(fake)).toBe(true);
  });

  it("a password sign-in over http asks for the yes first, sends no password before it, and goes through with it", async () => {
    const fake = vega();
    const { holder, service } = serviceOver(fake);
    const first = await service.signIn(input("http://media.example:8096"));
    expect(first.ok).toBe(false);
    if (first.ok || first.cleartext === undefined)
      throw new Error("no yes asked");
    expect(first.needsCleartextConfirmation).toBe(true);
    expect(passwordSent(fake)).toBe(false);
    const second = await service.signIn({
      ...input("http://media.example:8096"),
      cleartextConfirmation: first.cleartext,
    });
    expect(second).toEqual({ ok: true });
    expect(holder.current()).not.toBeNull();
  });

  it("a sign-in whose answer ended on another origin is discarded: no session, a fixed message", async () => {
    for (const ended of [
      "https://other.example/Users/AuthenticateByName",
      "https://media.example:8920/Users/AuthenticateByName",
      "http://media.example/Users/AuthenticateByName",
      null,
    ]) {
      const { holder, service } = serviceOver(vega(ended));
      const outcome = await service.signIn(input("https://media.example"));
      expect(outcome.ok).toBe(false);
      expect(holder.current()).toBeNull();
      expect(JSON.stringify(outcome)).not.toContain("other.example");
    }
  });

  it("availability offers both sign-ins for https and for http, and for an address with no scheme", () => {
    const { service } = serviceOver(vega());
    for (const typed of [
      "https://media.example",
      "http://media.example:8096",
      "media.example",
      "192.0.2.20:8096",
    ]) {
      expect(service.availability(typed)).toMatchObject({
        password: true,
        quickConnect: true,
        unavailableReason: null,
      });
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

  it("only client.ts names the option: nothing else in the app can switch it", () => {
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
          fs
            .readFileSync(full, "utf8")
            .includes("allowSignInOverFollowingTransport")
        ) {
          offenders.push(path.relative(srcRoot, full));
        }
      }
    };
    walk(srcRoot);
    expect(offenders).toEqual([]);
  });
});

describe("a bare address typed on the stick (issues #270 and #98)", () => {
  // A plain-http server as the stick sees it: an https request fails with the runtime's one generic failure, an http request is answered.
  class HttpOnly extends FakeJellyfin {
    readonly attempted: string[] = [];
    send(request: Parameters<FakeJellyfin["send"]>[0]) {
      this.attempted.push(request.url.split("/")[0]);
      return request.url.startsWith("https://")
        ? Promise.resolve({ kind: "failure" as const, why: "unnamed" as const })
        : super.send(request);
    }
  }
  const input = (address: string) => ({
    address,
    username: SYNTHETIC_USER,
    password: SYNTHETIC_PASSWORD,
  });
  const make = () => {
    const fake = new HttpOnly({
      refusesRedirects: false,
      stripsAuthorization: true,
    });
    const server = createMediaServer(fake, memoryDeviceIds());
    const holder = new SessionHolder();
    return {
      fake,
      holder,
      service: new SessionService(server, holder, inMemoryRepo(server)),
    };
  };
  const passwordSent = (fake: FakeJellyfin) =>
    fake.requests.some((r) => (r.body ?? "").includes(SYNTHETIC_PASSWORD));

  // Before the yes, an http request may only be the probe: no auth header, no sign-in, token or Quick Connect route.
  const secretReachedHttp = (fake: FakeJellyfin) =>
    fake.requests.filter(
      (r) =>
        r.url.startsWith("http://") &&
        (Object.keys(r.headers).some((h) =>
          /^(x-emby-)?authorization$/i.test(h),
        ) ||
          /authenticate|quickconnect|\/sessions\//i.test(r.url)),
    );

  it("a host and port reaches the cleartext yes (naming the host) after one https try and one http probe, and no password is sent before the yes", async () => {
    const { fake, holder, service } = make();
    const first = await service.signIn(input("media.example:8096"));
    expect(first.ok).toBe(false);
    if (first.ok || first.cleartext === undefined)
      throw new Error("no yes asked");
    expect(first.needsCleartextConfirmation).toBe(true);
    expect(JSON.stringify(first.cleartext)).toContain("media.example");
    expect(passwordSent(fake)).toBe(false);
    expect(secretReachedHttp(fake)).toEqual([]);
    expect(holder.current()).toBeNull();
    expect(fake.attempted[0]).toBe("https:");
    expect(fake.attempted).toContain("http:");
  });

  it("with the user's yes the sign-in goes through, and it is the http address that was confirmed", async () => {
    const { holder, service } = make();
    const first = await service.signIn(input("media.example:8096"));
    if (first.ok || first.cleartext === undefined)
      throw new Error("no yes asked");
    const second = await service.signIn({
      ...input("media.example:8096"),
      cleartextConfirmation: first.cleartext,
    });
    expect(second).toEqual({ ok: true });
    expect(holder.current()).not.toBeNull();
  });

  it("typed as https it does not fall back at all, and nothing but https is attempted", async () => {
    const { fake, service } = make();
    const secure = await service.signIn(input("https://media.example:8096"));
    expect(secure.ok).toBe(false);
    expect(fake.attempted.every((a) => a === "https:")).toBe(true);
    expect(passwordSent(fake)).toBe(false);
  });

  it("typed as http it asks the same yes, and before it only the probe reaches http", async () => {
    const { fake, holder, service } = make();
    const plain = await service.signIn(input("http://media.example:8096"));
    expect(plain.ok).toBe(false);
    if (plain.ok || plain.cleartext === undefined)
      throw new Error("no yes asked");
    expect(JSON.stringify(plain.cleartext)).toContain("media.example");
    expect(passwordSent(fake)).toBe(false);
    expect(secretReachedHttp(fake)).toEqual([]);
    expect(holder.current()).toBeNull();
  });
});
