import React from "react";
import { act } from "react-test-renderer";
import { SetupFlow } from "../setup/SetupFlow";
import {
  captureBack,
  drawn,
  mount,
  press,
  type as typeInto,
} from "../setup/testing";
import { inMemoryRepo } from "./testing";
import { InMemorySecretStore } from "@stationbreak/core";
import {
  ok,
  serverAddress,
  type MediaServer,
  type Session,
} from "@stationbreak/core";
import {
  JellyfinMediaServer,
  type RawRequest,
  type RawResponse,
  type RawTransport,
} from "@stationbreak/jellyfin";
import { CLIENT_IDENTITY } from "./client";
import { SessionHolder } from "./sessionHolder";
import {
  SessionService,
  type SessionBindings,
  type SignInPolicy,
} from "./sessionService";
import { watchSessions } from "./watchSessions";
import {
  FakeJellyfin,
  SYNTHETIC_PASSWORD,
  SYNTHETIC_USER,
} from "../data/testing/fakeJellyfin";

// Which sign-in attempt may put a session in the holder, and what happens to one that may not: it is revoked, and the
// holder, the screen and any load are left alone.

/** The fake server, but the answer to the password sign-in is held back until `release`. */
class Gated implements RawTransport {
  readonly refusesRedirects = true;
  readonly redirectsStripAuthorizationAndAreReported = false;
  readonly inner = new FakeJellyfin();
  private readonly held: (() => void)[] = [];

  send(request: RawRequest): Promise<RawResponse> {
    const answer = this.inner.send(request);
    if (new URL(request.url).pathname !== "/Users/AuthenticateByName") {
      return answer;
    }
    return new Promise((resolve) => {
      this.held.push(() => {
        answer.then(resolve, () => undefined);
      });
    });
  }

  /** Waits until a password sign-in is being held: its request has gone out. */
  async sent(): Promise<void> {
    while (this.held.length === 0) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  /** Waits until a password sign-in is being held, then lets it answer. */
  async release(): Promise<void> {
    await this.sent();
    this.held.splice(0).forEach((go) => go());
  }
}

function setup(store: InMemorySecretStore = new InMemorySecretStore()) {
  const transport = new Gated();
  const server = new JellyfinMediaServer(
    transport,
    { deviceId: () => Promise.resolve("synthetic-device") },
    CLIENT_IDENTITY,
    { timeoutMs: 1000 },
  );
  const holder = new SessionHolder();
  const service = new SessionService(
    server,
    holder,
    inMemoryRepo(server, store),
  );
  const events = { sessions: 0, cleared: 0 };
  const stop = watchSessions(holder, service, {
    wanted: () => true,
    onSession: () => events.sessions++,
    onCleared: () => events.cleared++,
  });
  return { transport, holder, service, events, stop, store };
}

const input = {
  address: "https://media.example",
  username: SYNTHETIC_USER,
  password: SYNTHETIC_PASSWORD,
};
const settleRevoke = () => new Promise((resolve) => setTimeout(resolve, 0));
const requests = (t: Gated, path: string) =>
  t.inner.paths.filter((p) => p === path).length;
const logouts = (t: Gated) => requests(t, "/Sessions/Logout");
const passwords = (t: Gated) => requests(t, "/Users/AuthenticateByName");

describe("the current attempt stores its session", () => {
  it("holds it and tells the listener once", async () => {
    const { transport, holder, service, events } = setup();
    const pending = service.signIn(input);
    await transport.release();
    expect(await pending).toEqual({ ok: true });
    expect(holder.current()).not.toBeNull();
    expect(events).toEqual({ sessions: 1, cleared: 0 });
    expect(logouts(transport)).toBe(0);
  });
});

describe("an abandoned password sign-in that answers late", () => {
  it("during a later Quick Connect: its session is revoked, never held or loaded", async () => {
    const { transport, holder, service, events } = setup();
    const password = service.signIn(input);
    // The user starts Quick Connect instead (the password answer is still on its way).
    await transport.sent();
    const run = service.quickConnect({ address: input.address }, () => {});
    await transport.release();
    expect(await password).toMatchObject({ ok: false, kind: "Superseded" });
    await settleRevoke();
    expect(holder.current()).toBeNull();
    expect(events).toEqual({ sessions: 0, cleared: 0 });
    expect(logouts(transport)).toBe(1);
    run.cancel();
    await run.finished;
  });

  it("after the user chose demo data: revoked, and the demo screen is not signed out from under", async () => {
    const { transport, holder, service, events } = setup();
    const password = service.signIn(input);
    await transport.sent();
    // What App does for "Use demo data" and for leaving the sign-in screen.
    service.abandonAttempts();
    await transport.release();
    expect(await password).toMatchObject({ ok: false, kind: "Superseded" });
    await settleRevoke();
    expect(holder.current()).toBeNull();
    // No session reached the listener, so nothing started a load and nothing cleared one.
    expect(events).toEqual({ sessions: 0, cleared: 0 });
    expect(logouts(transport)).toBe(1);
  });

  it("a sign-in begun after the abandon is the current one and is held", async () => {
    const { transport, holder, service } = setup();
    service.abandonAttempts();
    const pending = service.signIn(input);
    await transport.release();
    expect(await pending).toEqual({ ok: true });
    expect(holder.current()).not.toBeNull();
  });
});

describe("an attempt abandoned before the password is sent", () => {
  it("never sends it", async () => {
    const { transport, holder, service } = setup();
    const pending = service.signIn(input);
    service.abandonAttempts();
    expect(await pending).toMatchObject({ ok: false, kind: "Superseded" });
    expect(passwords(transport)).toBe(0);
    expect(holder.current()).toBeNull();
  });
});

describe("an abandoned answer that carries the held session's token", () => {
  it("does not revoke the TV's own session", async () => {
    const { transport, holder, service } = setup();
    const first = service.signIn(input);
    await transport.release();
    await first;
    const held = holder.current();
    // The fake server gives every sign-in the same token.
    const late = service.signIn(input);
    await transport.sent();
    service.abandonAttempts();
    await transport.release();
    expect((await late).ok).toBe(false);
    await settleRevoke();
    expect(holder.current()).toBe(held);
    expect(logouts(transport)).toBe(0);
  });
});

describe("leaving the sign-in screen", () => {
  let back: ReturnType<typeof captureBack>;
  beforeEach(() => {
    back = captureBack();
  });
  afterEach(() => back.restore());

  const settle = () =>
    act(async () => {
      await settleRevoke();
    });

  /** The setup flow over the real service, wired as App wires it, on the sign-in step with the form filled in. */
  async function open() {
    const parts = setup();
    const { service } = parts;
    const tree = mount(
      React.createElement(SetupFlow, {
        initialAddress: input.address,
        probe: (typed) => service.probe(typed),
        remember: () => undefined,
        onSignIn: (given) => service.signIn(given),
        onLeave: () => service.abandonAttempts(),
        availability: (typed) => service.availability(typed),
        onQuickConnect: (given, onView) => service.quickConnect(given, onView),
      }),
    );
    await settle();
    const signIn = async () => {
      typeInto(tree, "Username", input.username);
      typeInto(tree, "Password", input.password);
      await act(async () => {
        press(tree, "Sign in");
        await parts.transport.sent();
      });
    };
    const answer = async () => {
      await act(() => parts.transport.release());
      await settle();
    };
    return { ...parts, tree, signIn, answer };
  }

  it("by Back during a sign-in: the answer is revoked, never held or stored", async () => {
    const o = await open();
    await o.signIn();
    expect(back.pressBack()).toBe(true);
    await o.answer();
    expect(o.holder.current()).toBeNull();
    expect(o.store.writtenKeys).toEqual([]);
    expect(o.events).toEqual({ sessions: 0, cleared: 0 });
    expect(logouts(o.transport)).toBe(1);
    expect(drawn(o.tree)).not.toContain("replaced by a newer one");
    act(() => o.tree.unmount());
  });

  it("then signing in again works", async () => {
    const o = await open();
    await o.signIn();
    back.pressBack();
    await o.answer();
    await act(async () => {
      press(o.tree, "Test");
    });
    await settle();
    press(o.tree, "Continue");
    await o.signIn();
    await o.answer();
    expect(o.holder.current()).not.toBeNull();
    expect(o.store.writtenKeys).not.toEqual([]);
    act(() => o.tree.unmount());
  });

  it("after a sign-in that succeeded keeps the session", async () => {
    const o = await open();
    await o.signIn();
    await o.answer();
    act(() => o.tree.unmount());
    await settle();
    expect(o.holder.current()).not.toBeNull();
    expect(o.store.writtenKeys).not.toEqual([]);
    expect(logouts(o.transport)).toBe(0);
  });
});

describe("close", () => {
  it("revokes a password sign-in that answers after the app went away", async () => {
    const { transport, holder, service, events, stop } = setup();
    const pending = service.signIn(input);
    await transport.sent();
    // What App's cleanup does: the subscription goes, then the service closes.
    stop();
    service.close();
    await transport.release();
    const outcome = await pending;
    expect(outcome.ok).toBe(false);
    await settleRevoke();
    expect(holder.current()).toBeNull();
    expect(events).toEqual({ sessions: 0, cleared: 0 });
    expect(logouts(transport)).toBe(1);
  });

  it("holds nothing from a sign-in begun after it", async () => {
    const { transport, holder, service } = setup();
    service.close();
    expect((await service.signIn(input)).ok).toBe(false);
    await settleRevoke();
    expect(holder.current()).toBeNull();
    expect(passwords(transport)).toBe(0);
  });
});

describe("close drops the session and can be undone", () => {
  it("revokes and drops a held session that is not stored, once", async () => {
    const store = new InMemorySecretStore();
    store.failSave = true;
    const { transport, holder, service } = setup(store);
    const pending = service.signIn(input);
    await transport.release();
    await pending;
    expect(holder.current()).not.toBeNull();
    service.close();
    await settleRevoke();
    expect(holder.current()).toBeNull();
    expect(logouts(transport)).toBe(1);
  });

  it("drops a stored session without revoking it: the next launch restores it (issue #60)", async () => {
    const { transport, holder, service } = setup();
    const pending = service.signIn(input);
    await transport.release();
    await pending;
    await settleRevoke();
    service.close();
    await settleRevoke();
    expect(holder.current()).toBeNull();
    expect(logouts(transport)).toBe(0);
  });

  it("after reopen takes sign-ins again (a cleanup followed by a mount)", async () => {
    const { transport, holder, service } = setup();
    service.close();
    service.reopen();
    const pending = service.signIn(input);
    await transport.release();
    expect(await pending).toEqual({ ok: true });
    expect(holder.current()).not.toBeNull();
    expect(logouts(transport)).toBe(0);
  });

  it("reopen does not revive an attempt that began before the close", async () => {
    const { transport, holder, service } = setup();
    const pending = service.signIn(input);
    await transport.sent();
    service.close();
    service.reopen();
    await transport.release();
    expect((await pending).ok).toBe(false);
    await settleRevoke();
    expect(holder.current()).toBeNull();
    expect(logouts(transport)).toBe(1);
  });
});

describe("a revoke that throws", () => {
  it("does not escape sign-out, and is tried once", async () => {
    const donor = setup();
    const signedIn = donor.service.signIn(input);
    await donor.transport.release();
    await signedIn;
    const session = donor.holder.current() as Session;
    let calls = 0;
    const stub = {
      signInAllowed: () => true,
      revoke: () => {
        calls++;
        throw new Error("synchronous failure");
      },
    } as unknown as MediaServer & SignInPolicy & SessionBindings;
    const holder = new SessionHolder();
    const service = new SessionService(stub, holder, inMemoryRepo(stub));
    holder.set(session);
    expect(() => service.signOut()).not.toThrow();
    await settleRevoke();
    expect(holder.current()).toBeNull();
    expect(calls).toBe(1);
  });

  it("when a session cannot be held, is also tried once", async () => {
    const donor = setup();
    const signedIn = donor.service.signIn(input);
    await donor.transport.release();
    await signedIn;
    const session = donor.holder.current() as Session;
    let calls = 0;
    const stub = {
      signInAllowed: () => true,
      discover: () =>
        Promise.resolve(
          ok({ address: serverAddress("Https", "media.example", 443) }),
        ),
      signIn: () => Promise.resolve(ok(session)),
      revoke: () => {
        calls++;
        throw new Error("synchronous failure");
      },
    } as unknown as MediaServer & SignInPolicy & SessionBindings;
    const holder = new SessionHolder();
    holder.set = () => {
      throw new Error("cannot hold");
    };
    const service = new SessionService(stub, holder, inMemoryRepo(stub));
    expect((await service.signIn(input)).ok).toBe(false);
    await settleRevoke();
    expect(calls).toBe(1);
  });
});

describe("a Quick Connect that was cancelled after the package handed over a session", () => {
  it("revokes that session instead of dropping it", async () => {
    // A real session to hand over, from a plain sign-in on another service.
    const donor = setup();
    const signedIn = donor.service.signIn(input);
    await donor.transport.release();
    await signedIn;
    const session = donor.holder.current() as Session;

    const revoked: Session[] = [];
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const stub = {
      signInAllowed: () => true,
      discover: () =>
        Promise.resolve(
          ok({
            address: serverAddress("Https", "media.example", 443),
          }),
        ),
      quickConnect: () =>
        (async function* () {
          await gate;
          yield { kind: "SignedIn", session };
        })(),
      revoke: (s: Session) => {
        revoked.push(s);
        return Promise.resolve(ok(undefined));
      },
    } as unknown as MediaServer & SignInPolicy & SessionBindings;
    const holder = new SessionHolder();
    const service = new SessionService(stub, holder, inMemoryRepo(stub));
    const run = service.quickConnect({ address: input.address }, () => {});
    // Let it reach the wait for the package's answer.
    await settleRevoke();
    await settleRevoke();
    run.cancel();
    release();
    await run.finished;
    await settleRevoke();
    expect(revoked).toContain(session);
    expect(holder.current()).toBeNull();
  });
});
