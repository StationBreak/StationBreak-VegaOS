import { inMemoryRepo } from "./testing";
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
  options: { debug: boolean; quickConnectIntervalMs?: number },
) {
  const server = new JellyfinMediaServer(transport, IDS, CLIENT_IDENTITY, {
    timeoutMs: 1000,
    allowBodySecretOverHttpsOnly: options.debug,
    debugPasswordSignInToEmulatorHost: options.debug,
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
  it("release: nothing can sign in, for any address, and one plain line says so", () => {
    const { service } = serviceFor(vegaFetch(), { debug: false });
    for (const typed of [
      "https://media.example",
      "http://10.0.2.2:8096",
      "10.0.2.2",
      "192.0.2.20:8096",
    ]) {
      const a = service.availability(typed);
      expect(a.password).toBe(false);
      expect(a.quickConnect).toBe(false);
      expect(a.unavailableReason).toMatch(/^[A-Z][^\n]*\.$/);
      expect(a.unavailableReason).toContain("stick");
      expect(a.unavailableReason).toContain("#46");
    }
  });

  it("debug: password only for http to 10.0.2.2, Quick Connect only for https", () => {
    const { service } = serviceFor(vegaFetch(), { debug: true });
    expect(service.availability("http://10.0.2.2:8096")).toMatchObject({
      password: true,
      quickConnect: false,
      unavailableReason: null,
    });
    expect(service.availability("http://10.0.2.2")).toMatchObject({
      password: true,
    });
    expect(service.availability("https://media.example")).toMatchObject({
      password: false,
      quickConnect: true,
      unavailableReason: null,
    });
    for (const typed of [
      "http://10.0.2.20:8096",
      "http://10.0.2.2.example:8096",
      "https://10.0.2.2:8096",
      "http://media.example:8096",
      "http://192.0.2.20:8096",
      "http://localhost:8096",
    ]) {
      expect(service.availability(typed).password).toBe(false);
    }
    expect(service.availability("http://media.example:8096")).toMatchObject({
      quickConnect: false,
    });
    expect(
      service.availability("http://media.example:8096").unavailableReason,
    ).toMatch(/\.$/);
  });

  it("debug: an address with no scheme could end at https or http, so needs both to be allowed", () => {
    const { service } = serviceFor(vegaFetch(), { debug: true });
    expect(service.availability("10.0.2.2:8096").password).toBe(false);
    expect(service.availability("media.example").quickConnect).toBe(false);
  });

  it("a blank or malformed address offers nothing yet, with a line that asks for the address", () => {
    const { service } = serviceFor(vegaFetch(), { debug: true });
    for (const typed of ["", "   ", "http://user:pass@10.0.2.2", "ftp://x"]) {
      const a = service.availability(typed);
      expect(a).toMatchObject({ password: false, quickConnect: false });
      expect(a.unavailableReason).toContain("address");
    }
  });

  it("the line never repeats the typed address", () => {
    const { service } = serviceFor(vegaFetch(), { debug: false });
    expect(
      service.availability("https://secret-host.example").unavailableReason,
    ).not.toContain("secret-host");
  });
});

describe("password sign-in to the emulator host (debug)", () => {
  it("signs in over http to 10.0.2.2 and nowhere else", async () => {
    const fake = vegaFetch();
    const { holder, service } = serviceFor(fake, { debug: true });
    const outcome = await service.signIn({
      address: "http://10.0.2.2:8096",
      username: SYNTHETIC_USER,
      password: SYNTHETIC_PASSWORD,
    });
    expect(outcome).toEqual({ ok: true });
    expect(holder.current()).not.toBeNull();
    expect(new Set(fake.requests.map((r) => new URL(r.url).host))).toEqual(
      new Set(["10.0.2.2:8096"]),
    );
  });
});

/** A server that has Quick Connect on and approves on the first poll; records every request. */
class QuickConnectFake implements RawTransport {
  readonly refusesRedirects = false;
  readonly redirectsStripAuthorizationAndAreReported = true;
  readonly requests: RawRequest[] = [];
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
  it("debug: shows the code, then signs in and holds the session", async () => {
    const fake = new QuickConnectFake();
    const { holder, service } = serviceFor(fake, { debug: true });
    const views = await runQuickConnect(service, "https://media.example");
    expect(views[0]).toEqual({ kind: "Code", code: "123456" });
    expect(views[views.length - 1]).toEqual({ kind: "SignedIn" });
    expect(holder.current()).not.toBeNull();
    // The secret went only where the client sends it, and is in no view.
    expect(JSON.stringify(views)).not.toContain("synthetic-qc-secret");
    expect(JSON.stringify(views)).not.toContain(SYNTHETIC_TOKEN);
  });

  it("release: refused before anything is sent", async () => {
    const fake = new QuickConnectFake();
    const { holder, service } = serviceFor(fake, { debug: false });
    const views = await runQuickConnect(service, "https://media.example");
    const last = views[views.length - 1];
    expect(last).toMatchObject({
      kind: "Ended",
      message: expect.stringMatching(/\.$/),
    });
    expect(fake.requests.every((r) => r.body === null)).toBe(true);
    expect(fake.requests.map((r) => new URL(r.url).pathname)).not.toContain(
      "/QuickConnect/Initiate",
    );
    expect(holder.current()).toBeNull();
  });

  it("debug: over http it is refused, nothing but the probe is sent", async () => {
    const fake = new QuickConnectFake();
    const { holder, service } = serviceFor(fake, { debug: true });
    const views = await runQuickConnect(service, "http://10.0.2.2:8096");
    expect(views[views.length - 1]).toMatchObject({ kind: "Ended" });
    expect(fake.requests.map((r) => new URL(r.url).pathname)).not.toContain(
      "/QuickConnect/Initiate",
    );
    expect(holder.current()).toBeNull();
  });

  it("a server with Quick Connect off ends with fixed text", async () => {
    const fake = new QuickConnectFake();
    fake.enabled = "false";
    const { service } = serviceFor(fake, { debug: true });
    const views = await runQuickConnect(service, "https://media.example");
    expect(views[views.length - 1]).toEqual({
      kind: "Ended",
      message: "Quick Connect is switched off on this server.",
      needsCleartextConfirmation: false,
    });
  });

  it("a code nobody approves in time ends as expired, with a line that says to start again", async () => {
    const fake = new QuickConnectFake();
    fake.approve = false;
    const { holder, service } = serviceFor(fake, { debug: true });
    const views = await runQuickConnect(service, "https://media.example");
    const last = views[views.length - 1];
    expect(last.kind).toBe("Ended");
    expect(last.kind === "Ended" && last.message).toContain("expired");
    expect(holder.current()).toBeNull();
  });

  it("cancel stops the flow: nothing more is shown or sent, and no session is held", async () => {
    const fake = new QuickConnectFake();
    fake.approve = false;
    const { holder, service } = serviceFor(fake, {
      debug: true,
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
    const { holder, service } = serviceFor(fake, { debug: true });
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
    const { service } = serviceFor(fake, { debug: true });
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
