import { InMemorySecretStore, serverAddress } from "@stationbreak/core";
import { ServerSetting } from "./serverSetting";
import { inMemoryRepo, kindOf } from "./testing";
import {
  JellyfinMediaServer,
  type RawRequest,
  type RawResponse,
  type RawTransport,
} from "@stationbreak/jellyfin";
import { CLIENT_IDENTITY } from "./client";
import { SessionHolder } from "./sessionHolder";
import { SessionService, type QuickConnectView } from "./sessionService";
import {
  FakeJellyfin,
  SERVER_ID,
  SYNTHETIC_PASSWORD,
  SYNTHETIC_TOKEN,
  SYNTHETIC_USER,
  USER_ID,
} from "../data/testing/fakeJellyfin";

// What the sign-in screen is told it may offer (`SessionService.availability`) and the Quick Connect flow it drives
// (`SessionService.quickConnect`), over a transport like Vega's: it follows redirects, and strips Authorization.

const IDS = { deviceId: () => Promise.resolve("synthetic-device") };

function serviceFor(
  transport: RawTransport,
  options: { quickConnectIntervalMs?: number } = {},
) {
  const server = new JellyfinMediaServer(transport, IDS, CLIENT_IDENTITY, {
    timeoutMs: 1000,
    allowSignInOverFollowingTransport: true,
    quickConnectLimits: {
      intervalMs: options.quickConnectIntervalMs ?? 1,
      totalMs: 50,
    },
  });
  const holder = new SessionHolder();
  return {
    holder,
    service: new SessionService(server, holder, inMemoryRepo(server)),
  };
}

const vegaFetch = () =>
  new FakeJellyfin({ refusesRedirects: false, stripsAuthorization: true });

describe("availability of each sign-in for the typed address", () => {
  it("both are offered for https and for http", () => {
    const { service } = serviceFor(vegaFetch());
    for (const typed of [
      "https://media.example",
      "http://10.0.2.2:8096",
      "http://media.example:8096",
      "10.0.2.2",
      "192.0.2.20:8096",
    ]) {
      expect(service.availability(typed)).toMatchObject({
        password: true,
        quickConnect: true,
        unavailableReason: null,
      });
    }
  });

  it("a transport that is not shown to strip Authorization offers neither, with one plain line", () => {
    const { service } = serviceFor(
      new FakeJellyfin({ refusesRedirects: false }),
    );
    const a = service.availability("https://media.example");
    expect(a.password).toBe(false);
    expect(a.quickConnect).toBe(false);
    expect(a.unavailableReason).toMatch(/^[A-Z][^\n]*\.$/);
  });

  it("a blank or malformed address offers nothing yet, with a line that asks for the address", () => {
    const { service } = serviceFor(vegaFetch());
    for (const typed of ["", "   ", "http://user:pass@10.0.2.2", "ftp://x"]) {
      const a = service.availability(typed);
      expect(a).toMatchObject({ password: false, quickConnect: false });
      expect(a.unavailableReason).toContain("address");
    }
  });

  it("the line never repeats the typed address", () => {
    const { service } = serviceFor(
      new FakeJellyfin({ refusesRedirects: false }),
    );
    expect(
      service.availability("https://secret-host.example").unavailableReason,
    ).not.toContain("secret-host");
  });
});

/** A server that has Quick Connect on and approves on the first poll; records every request. */
class QuickConnectFake implements RawTransport {
  readonly refusesRedirects = false;
  readonly redirectsStripAuthorizationAndAreReported = true;
  readonly requests: RawRequest[] = [];
  /** Where answers say they ended: the URL asked for (an honest following transport). */
  endsAt: string | null | undefined;
  enabled = "true";
  approve = true;
  send(request: RawRequest): Promise<RawResponse> {
    this.requests.push(request);
    const { pathname } = new URL(request.url);
    const reply = (status: number, body: unknown): RawResponse => ({
      kind: "response",
      status,
      location: null,
      body: typeof body === "string" ? body : JSON.stringify(body),
      finalUrl: this.endsAt === undefined ? request.url : this.endsAt,
    });
    switch (pathname) {
      case "/System/Info/Public":
        return Promise.resolve(
          reply(200, {
            ServerName: "Synthetic",
            Version: "12.0.0",
            Id: SERVER_ID,
            ProductName: "Jellyfin Server",
            StartupWizardCompleted: true,
          }),
        );
      case "/QuickConnect/Enabled":
        return Promise.resolve(reply(200, this.enabled));
      case "/QuickConnect/Initiate":
        return Promise.resolve(
          reply(200, { Secret: "synthetic-qc-secret", Code: "123456" }),
        );
      case "/QuickConnect/Connect":
        return Promise.resolve(reply(200, { Authenticated: this.approve }));
      case "/Users/AuthenticateWithQuickConnect":
        return Promise.resolve(
          reply(200, {
            User: { Id: USER_ID, Policy: { IsAdministrator: false } },
            AccessToken: SYNTHETIC_TOKEN,
            ServerId: SERVER_ID,
          }),
        );
      default:
        return Promise.resolve(reply(404, ""));
    }
  }
}

async function runQuickConnect(service: SessionService, address: string) {
  const views: QuickConnectView[] = [];
  const run = service.quickConnect({ address }, (v) => views.push(v));
  await run.finished;
  return views;
}

describe("Quick Connect from the screen", () => {
  it("shows the code, then signs in and holds the session", async () => {
    const fake = new QuickConnectFake();
    const { holder, service } = serviceFor(fake);
    const views = await runQuickConnect(service, "https://media.example");
    expect(views[0]).toEqual({ kind: "Code", code: "123456" });
    expect(views[views.length - 1]).toEqual({ kind: "SignedIn" });
    expect(holder.current()).not.toBeNull();
    // The secret went only where the client sends it, and is in no view.
    expect(JSON.stringify(views)).not.toContain("synthetic-qc-secret");
    expect(JSON.stringify(views)).not.toContain(SYNTHETIC_TOKEN);
  });

  it("over http it asks for the yes before anything but the probe is sent, then goes through with it", async () => {
    const fake = new QuickConnectFake();
    const { holder, service } = serviceFor(fake);
    const views = await runQuickConnect(service, "http://media.example:8096");
    const last = views[views.length - 1];
    if (last.kind !== "Ended" || last.cleartext === undefined) {
      throw new Error("no yes asked");
    }
    expect(last.needsCleartextConfirmation).toBe(true);
    expect(fake.requests.map((r) => new URL(r.url).pathname)).not.toContain(
      "/QuickConnect/Initiate",
    );
    expect(holder.current()).toBeNull();

    const again: QuickConnectView[] = [];
    const run = service.quickConnect(
      {
        address: "http://media.example:8096",
        cleartextConfirmation: last.cleartext,
      },
      (v) => again.push(v),
    );
    await run.finished;
    expect(again[0]).toEqual({ kind: "Code", code: "123456" });
    expect(again[again.length - 1]).toEqual({ kind: "SignedIn" });
    expect(holder.current()).not.toBeNull();
  });

  it("a Quick Connect session over http, yes given, is held but never stored: nothing is written and a restart restores nothing", async () => {
    const fake = new QuickConnectFake();
    const server = new JellyfinMediaServer(fake, IDS, CLIENT_IDENTITY, {
      timeoutMs: 1000,
      allowSignInOverFollowingTransport: true,
      quickConnectLimits: { intervalMs: 1, totalMs: 50 },
    });
    const store = new InMemorySecretStore();
    const holder = new SessionHolder();
    const service = new SessionService(
      server,
      holder,
      inMemoryRepo(server, store),
    );
    const first = await runQuickConnect(service, "http://media.example:8096");
    const asked = first[first.length - 1];
    if (asked.kind !== "Ended" || asked.cleartext === undefined) {
      throw new Error("no yes asked");
    }
    await service.quickConnect(
      {
        address: "http://media.example:8096",
        cleartextConfirmation: asked.cleartext,
      },
      () => undefined,
    ).finished;
    expect(holder.current()).not.toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(store.writtenKeys).toEqual([]);
    // A restart: a fresh holder and service over the same store find nothing to restore.
    const restarted = new SessionService(
      server,
      new SessionHolder(),
      inMemoryRepo(server, store),
    );
    expect(kindOf(await restarted.restore())).toBe("signedOut");
  });

  it("a Quick Connect cancelled while the server address is being written is not held, emits no SignedIn, and its session is signed out", async () => {
    const fake = new QuickConnectFake();
    const server = new JellyfinMediaServer(fake, IDS, CLIENT_IDENTITY, {
      timeoutMs: 1000,
      allowSignInOverFollowingTransport: true,
      quickConnectLimits: { intervalMs: 1, totalMs: 50 },
    });
    let release: () => void = () => undefined;
    let entered: () => void = () => undefined;
    const enteredWrite = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const values = new Map<string, string>();
    const kv = {
      getItem: async (key: string) => values.get(key) ?? null,
      setItem: async (key: string, value: string) => {
        entered();
        await new Promise<void>((resolve) => {
          release = resolve;
        });
        values.set(key, value);
      },
      removeItem: async (key: string) => {
        values.delete(key);
      },
    };
    const holder = new SessionHolder();
    const service = new SessionService(server, holder, inMemoryRepo(server), {
      serverSetting: new ServerSetting(kv),
    });
    const views: string[] = [];
    const run = service.quickConnect(
      { address: "https://media.example" },
      (v) => views.push(v.kind),
    );
    await enteredWrite;
    run.cancel();
    release();
    await run.finished;
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(views).not.toContain("SignedIn");
    expect(holder.current()).toBeNull();
    expect(fake.requests.map((r) => new URL(r.url).pathname)).toContain(
      "/Sessions/Logout",
    );
  });

  // The order of a Quick Connect over plain http (security review of #276): nothing but the credential-free probe goes out
  // before the viewer's yes, and a "turned off" answer over http does not carry the yes on to the password.
  it("over http, before the yes, nothing but the credential-free probe is sent: no Quick Connect call at all", async () => {
    const fake = new QuickConnectFake();
    const { service } = serviceFor(fake);
    const views = await runQuickConnect(service, "http://media.example:8096");
    expect(views[views.length - 1]).toMatchObject({
      kind: "Ended",
      needsCleartextConfirmation: true,
    });
    expect(fake.requests.map((r) => new URL(r.url).pathname)).toEqual([
      "/System/Info/Public",
    ]);
    expect(fake.requests.every((r) => r.body === null)).toBe(true);
  });

  it("a 'turned off' answer received over http after the yes does not carry the yes to the password: the typed sign-in asks for its own", async () => {
    const fake = new QuickConnectFake();
    fake.enabled = "false";
    const { service, holder } = serviceFor(fake);
    const asked = await runQuickConnect(service, "http://media.example:8096");
    const yes = asked[asked.length - 1];
    if (yes.kind !== "Ended" || yes.cleartext === undefined) {
      throw new Error("no yes asked");
    }
    const views: QuickConnectView[] = [];
    await service.quickConnect(
      {
        address: "http://media.example:8096",
        cleartextConfirmation: yes.cleartext,
      },
      (v) => views.push(v),
    ).finished;
    expect(views[views.length - 1]).toMatchObject({
      kind: "Ended",
      message: "Quick Connect is turned off on this server.",
    });
    // The viewer now types a password: the earlier yes was for Quick Connect, and is gone.
    const outcome = await service.signIn({
      address: "http://media.example:8096",
      username: SYNTHETIC_USER,
      password: SYNTHETIC_PASSWORD,
    });
    expect(outcome.ok).toBe(false);
    if (outcome.ok) throw new Error("signed in without a yes");
    expect(outcome.needsCleartextConfirmation).toBe(true);
    expect(
      fake.requests.filter(
        (r) => new URL(r.url).pathname === "/Users/AuthenticateByName",
      ),
    ).toEqual([]);
    expect(holder.current()).toBeNull();
  });

  it("the yes is for one exact address, the http fallback flag included: a yes for a typed http address is not honoured for the same host reached by fallback", async () => {
    class HttpOnly extends QuickConnectFake {
      override send(request: RawRequest): Promise<RawResponse> {
        if (request.url.startsWith("https:")) {
          this.requests.push(request);
          return Promise.resolve({ kind: "failure", why: "refused" });
        }
        return super.send(request);
      }
    }
    const fake = new HttpOnly();
    const { service } = serviceFor(fake);
    const views: QuickConnectView[] = [];
    await service.quickConnect(
      {
        address: "media.example:8096",
        cleartextConfirmation: {
          address: serverAddress("Http", "media.example", 8096, "", false),
          label: "http://media.example:8096",
        },
      },
      (v) => views.push(v),
    ).finished;
    const last = views[views.length - 1];
    expect(last).toMatchObject({
      kind: "Ended",
      needsCleartextConfirmation: true,
    });
    expect(fake.requests.map((r) => new URL(r.url).pathname)).not.toContain(
      "/QuickConnect/Initiate",
    );
  });

  it("over plain http the 'turned off' answer never points to a password form (it is unauthenticated: a downgrade lure)", async () => {
    const fake = new QuickConnectFake();
    fake.enabled = "false";
    const { service } = serviceFor(fake);
    const asked = await runQuickConnect(service, "http://media.example:8096");
    const yes = asked[asked.length - 1];
    if (yes.kind !== "Ended" || yes.cleartext === undefined) {
      throw new Error("no yes asked");
    }
    const views: QuickConnectView[] = [];
    await service.quickConnect(
      {
        address: "http://media.example:8096",
        cleartextConfirmation: yes.cleartext,
      },
      (v) => views.push(v),
    ).finished;
    expect(views[views.length - 1]).toMatchObject({
      message: "Quick Connect is turned off on this server.",
    });
  });

  it("an http address reached by the bare-host fallback gets the short 'turned off' text too", async () => {
    class HttpOnly extends QuickConnectFake {
      override send(request: RawRequest): Promise<RawResponse> {
        if (request.url.startsWith("https:")) {
          this.requests.push(request);
          return Promise.resolve({ kind: "failure", why: "refused" });
        }
        return super.send(request);
      }
    }
    const fake = new HttpOnly();
    fake.enabled = "false";
    const { service } = serviceFor(fake);
    const views: QuickConnectView[] = [];
    await service.quickConnect(
      {
        address: "media.example:8096",
        cleartextConfirmation: {
          address: serverAddress("Http", "media.example", 8096, "", true),
          label: "media.example:8096",
        },
      },
      (v) => views.push(v),
    ).finished;
    expect(views[views.length - 1]).toMatchObject({
      message: "Quick Connect is turned off on this server.",
    });
  });

  it("the 'turned off' text points to username and password only when a typed sign-in is offered", async () => {
    const fake = new QuickConnectFake();
    fake.enabled = "false";
    const offered = serviceFor(fake);
    const withForm = await runQuickConnect(
      offered.service,
      "https://media.example",
    );
    expect(withForm[withForm.length - 1]).toMatchObject({
      message:
        "Quick Connect is turned off on this server. Sign in with your username and password instead.",
    });
    const none = serviceFor(fake);
    jest
      .spyOn(none.service.server, "signInAllowed")
      .mockImplementation((_address, kind) => kind !== "password");
    const without = await runQuickConnect(
      none.service,
      "https://media.example",
    );
    expect(without[without.length - 1]).toMatchObject({
      message: "Quick Connect is turned off on this server.",
    });
  });

  it("a yes for another address is not honoured: it is asked again, about the new one", async () => {
    const fake = new QuickConnectFake();
    const { service } = serviceFor(fake);
    const first = await runQuickConnect(service, "http://media.example:8096");
    const given = first[first.length - 1];
    if (given.kind !== "Ended" || given.cleartext === undefined) {
      throw new Error("no yes asked");
    }
    const views: QuickConnectView[] = [];
    await service.quickConnect(
      {
        address: "http://other.example:8096",
        cleartextConfirmation: given.cleartext,
      },
      (v) => views.push(v),
    ).finished;
    const last = views[views.length - 1];
    expect(last).toMatchObject({
      kind: "Ended",
      needsCleartextConfirmation: true,
    });
    expect(fake.requests.map((r) => new URL(r.url).pathname)).not.toContain(
      "/QuickConnect/Initiate",
    );
  });

  it("an answer that ended on another origin ends the flow with nothing held", async () => {
    const fake = new QuickConnectFake();
    fake.endsAt = "https://other.example/x";
    const { holder, service } = serviceFor(fake);
    const views = await runQuickConnect(service, "https://media.example");
    expect(views[views.length - 1].kind).toBe("Ended");
    expect(JSON.stringify(views)).not.toContain("other.example");
    expect(holder.current()).toBeNull();
  });

  it("a server with Quick Connect off ends with the Fire app's text, and says so for the screen to open the typed form", async () => {
    const fake = new QuickConnectFake();
    fake.enabled = "false";
    const { service } = serviceFor(fake);
    const views = await runQuickConnect(service, "https://media.example");
    expect(views[views.length - 1]).toEqual({
      kind: "Ended",
      message:
        "Quick Connect is turned off on this server. Sign in with your username and password instead.",
      error: { kind: "QuickConnectDisabled", causes: [] },
      needsCleartextConfirmation: false,
    });
  });

  it("a code nobody approves in time ends with the Fire app's expired text", async () => {
    const fake = new QuickConnectFake();
    fake.approve = false;
    const { holder, service } = serviceFor(fake);
    const views = await runQuickConnect(service, "https://media.example");
    const last = views[views.length - 1];
    expect(last.kind).toBe("Ended");
    expect(last.kind === "Ended" && last.message).toBe(
      "The code ran out of time before it was approved. Choose Quick Connect to get a new one.",
    );
    expect(holder.current()).toBeNull();
  });

  it("cancel stops the flow: nothing more is shown or sent, and no session is held", async () => {
    const fake = new QuickConnectFake();
    fake.approve = false;
    const { holder, service } = serviceFor(fake, {
      quickConnectIntervalMs: 5,
    });
    const views: QuickConnectView[] = [];
    const run = service.quickConnect(
      { address: "https://media.example" },
      (v) => views.push(v),
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
    run.cancel();
    const shown = views.length;
    const sent = fake.requests.length;
    fake.approve = true;
    await run.finished;
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(views.length).toBe(shown);
    expect(fake.requests.length).toBeLessThanOrEqual(sent + 1);
    expect(holder.current()).toBeNull();
  });

  it("a session that cannot be held is revoked on the server, and no session is held", async () => {
    const fake = new QuickConnectFake();
    const { holder, service } = serviceFor(fake);
    holder.set = () => {
      throw new Error("could not hold it");
    };
    const views = await runQuickConnect(service, "https://media.example");
    expect(views[views.length - 1]).toMatchObject({ kind: "Ended" });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fake.requests.map((r) => new URL(r.url).pathname)).toContain(
      "/Sessions/Logout",
    );
    expect(holder.current()).toBeNull();
  });

  it("wants an address first", async () => {
    const fake = new QuickConnectFake();
    const { service } = serviceFor(fake);
    const views = await runQuickConnect(service, " ");
    expect(views).toEqual([
      {
        kind: "Ended",
        message: "Enter the server address.",
        needsCleartextConfirmation: false,
      },
    ]);
    expect(fake.requests).toEqual([]);
  });
});
