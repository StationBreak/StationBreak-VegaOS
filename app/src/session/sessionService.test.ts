import { JellyfinMediaServer } from "@stationbreak/jellyfin";
import { CLIENT_IDENTITY } from "./client";
import { SessionHolder } from "./sessionHolder";
import { SessionService, type SignInInput } from "./sessionService";
import {
  FakeJellyfin,
  SYNTHETIC_PASSWORD,
  SYNTHETIC_TOKEN,
  SYNTHETIC_USER,
  type FakeOptions,
} from "../data/testing/fakeJellyfin";

function setup(options: FakeOptions = {}) {
  const fake = new FakeJellyfin(options);
  const server = new JellyfinMediaServer(
    fake,
    { deviceId: () => Promise.resolve("synthetic-device") },
    CLIENT_IDENTITY,
    { timeoutMs: 1000 },
  );
  const holder = new SessionHolder();
  return { fake, holder, service: new SessionService(server, holder) };
}

const good: SignInInput = {
  address: "https://media.example",
  username: SYNTHETIC_USER,
  password: SYNTHETIC_PASSWORD,
};

const passwordSent = (fake: FakeJellyfin) =>
  fake.requests.some((r) => (r.body ?? "").includes(SYNTHETIC_PASSWORD));

describe("sign-in", () => {
  it("signs in, holds the session, and tells the subscribers", async () => {
    const { holder, service } = setup();
    const seen: (boolean | null)[] = [];
    holder.subscribe((s) => seen.push(s === null ? null : true));
    const outcome = await service.signIn(good);
    expect(outcome).toEqual({ ok: true });
    expect(holder.current()).not.toBeNull();
    expect(seen).toEqual([true]);
    // Nothing a screen or a log could print holds the token or the password.
    const shown = JSON.stringify([
      outcome,
      holder.current(),
      `${holder.current()}`,
    ]);
    expect(shown).not.toContain(SYNTHETIC_TOKEN);
    expect(shown).not.toContain(SYNTHETIC_PASSWORD);
  });

  it("a wrong password gives the fixed text and no session", async () => {
    const { holder, service } = setup();
    const outcome = await service.signIn({ ...good, password: "wrong" });
    expect(outcome).toEqual({
      ok: false,
      kind: "HttpUnauthorized",
      message: "The user name or password was not accepted.",
      needsCleartextConfirmation: false,
    });
    expect(holder.current()).toBeNull();
  });

  it("an unreachable server gives the fixed text and no session", async () => {
    const { holder, service } = setup({ mode: "unreachable" });
    const outcome = await service.signIn(good);
    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.kind).not.toBe("HttpUnauthorized");
    expect(outcome.message).toMatch(/^[A-Z]/);
    expect(outcome.message).not.toContain("media.example");
    expect(holder.current()).toBeNull();
  });

  it("refuses to send a password through a transport that follows redirects (Vega's fetch)", async () => {
    const { fake, holder, service } = setup({
      refusesRedirects: false,
      stripsAuthorization: true,
    });
    const outcome = await service.signIn(good);
    expect(outcome).toMatchObject({ ok: false, kind: "TransportUnsafe" });
    expect(passwordSent(fake)).toBe(false);
    // Only the credential-free probe went out: no body, and no Authorization header at all.
    expect(fake.paths).toEqual(["/System/Info/Public"]);
    expect(fake.requests.every((r) => r.body === null)).toBe(true);
    expect(fake.requests.every((r) => !("Authorization" in r.headers))).toBe(
      true,
    );
    expect(holder.current()).toBeNull();
  });

  it("a server that redirects the sign-in is refused, and the session stays empty", async () => {
    const { holder, service } = setup({ mode: "redirect-sign-in" });
    const outcome = await service.signIn(good);
    expect(outcome).toMatchObject({ ok: false, kind: "Redirected" });
    expect(holder.current()).toBeNull();
  });

  it("a server that redirects everything is refused", async () => {
    const { fake, holder, service } = setup({ mode: "redirect" });
    const outcome = await service.signIn(good);
    expect(outcome.ok).toBe(false);
    expect(passwordSent(fake)).toBe(false);
    expect(holder.current()).toBeNull();
  });

  it("asks before sending a password over unencrypted http to a public host", async () => {
    const { fake, holder, service } = setup();
    const http = { ...good, address: "http://media.example:8096" };
    const first = await service.signIn(http);
    expect(first).toMatchObject({
      ok: false,
      kind: "CleartextNotConfirmed",
      needsCleartextConfirmation: true,
    });
    expect(passwordSent(fake)).toBe(false);
    expect(holder.current()).toBeNull();
    const second = await service.signIn({ ...http, confirmCleartext: true });
    expect(second).toEqual({ ok: true });
  });

  it("wants an address and a user name before it sends anything", async () => {
    const { fake, service } = setup();
    expect(await service.signIn({ ...good, address: " " })).toMatchObject({
      ok: false,
      kind: "MissingInput",
    });
    expect(await service.signIn({ ...good, username: "" })).toMatchObject({
      ok: false,
      kind: "MissingInput",
    });
    expect(fake.requests).toEqual([]);
  });
});

describe("sign-out", () => {
  it("drops the session at once, tells the subscribers, and asks the server to forget the token", async () => {
    const { fake, holder, service } = setup();
    await service.signIn(good);
    const seen: (boolean | null)[] = [];
    holder.subscribe((s) => seen.push(s === null ? null : true));
    service.signOut();
    expect(holder.current()).toBeNull();
    expect(seen).toEqual([null]);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fake.paths).toContain("/Sessions/Logout");
  });

  it("is harmless when nobody is signed in", () => {
    const { fake, holder, service } = setup();
    service.signOut();
    expect(holder.current()).toBeNull();
    expect(fake.requests).toEqual([]);
  });
});

describe("SessionHolder", () => {
  it("stops telling a subscriber that unsubscribed", async () => {
    const { holder, service } = setup();
    const seen: unknown[] = [];
    const stop = holder.subscribe((s) => seen.push(s));
    stop();
    await service.signIn(good);
    expect(seen).toEqual([]);
  });
});
