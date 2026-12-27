// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// Session persistence in SessionService (issue #60, docs/design/secret-store.md §3): save after sign-in, restore at
// launch, the sign-out order, close, and every race the design names. The store is core's in-memory one with gates; the
// server is the package client over the fake Jellyfin, with `resume`, `revoke` and `forget` spied on.

declare const __dirname: string;
const fs = jest.requireActual<{
  readFileSync(file: string, encoding: "utf8"): string;
}>("fs");
const path = jest.requireActual<{ join(...parts: string[]): string }>("path");

import { kindOf } from "./testing";
import {
  AccessToken,
  failure,
  InMemorySecretStore,
  ok,
  serverAddress,
  SessionRepository,
  session as makeSession,
  userId,
  type MediaServerError,
  type SecretStoreResult,
  type Session,
  type StoredSession,
} from "@stationbreak/core";
import { JellyfinMediaServer } from "@stationbreak/jellyfin";
import { CLIENT_IDENTITY } from "./client";
import { SessionHolder } from "./sessionHolder";
import { SessionService } from "./sessionService";
import { SERVER_SETTING_KEY, ServerSetting } from "../storage/serverSetting";
import type { RawRequest, RawResponse } from "@stationbreak/jellyfin";
import type { KeyValueStore } from "../storage/deviceStore";
import {
  FakeJellyfin,
  SYNTHETIC_PASSWORD,
  SYNTHETIC_TOKEN,
  SYNTHETIC_USER,
} from "../data/testing/fakeJellyfin";

const KEY = SessionRepository.SESSION_KEY;
const OLD_TOKEN = "synthetic-token-0000";

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

const settle = async () => {
  for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
};

/** The in-memory store, with a gate in front of each kind of call. */
class GatedStore extends InMemorySecretStore {
  loadGate: Promise<void> | null = null;
  saveGate: Promise<void> | null = null;
  clearGate: Promise<void> | null = null;
  failClear = false;

  async load(key: string): Promise<SecretStoreResult<string | null>> {
    if (this.loadGate !== null) await this.loadGate;
    return super.load(key);
  }

  async save(key: string, value: string): Promise<SecretStoreResult<void>> {
    if (this.saveGate !== null) await this.saveGate;
    return super.save(key, value);
  }

  async clear(key: string): Promise<SecretStoreResult<void>> {
    if (this.clearGate !== null) await this.clearGate;
    if (this.failClear) return { kind: "failure" };
    return super.clear(key);
  }
}

function launch(
  store = new GatedStore(),
  options: {
    restoreDeadlineMs?: number;
    cookieJar?: { clear(): Promise<void> };
    serverSetting?: ServerSetting;
    rememberTimeoutMs?: number;
    fake?: FakeJellyfin;
  } = {},
) {
  const fake = options.fake ?? new FakeJellyfin();
  const server = new JellyfinMediaServer(
    fake,
    { deviceId: () => Promise.resolve("synthetic-device") },
    CLIENT_IDENTITY,
    { timeoutMs: 1000 },
  );
  const revoke = jest.spyOn(server, "revoke");
  const forget = jest.spyOn(server, "forget");
  const resume = jest.spyOn(server, "resume");
  const holder = new SessionHolder();
  const repository = new SessionRepository(store, server);
  const service = new SessionService(server, holder, repository, options);
  return {
    fake,
    server,
    store,
    holder,
    repository,
    service,
    revoke,
    forget,
    resume,
  };
}

const input = {
  address: "https://media.example",
  username: SYNTHETIC_USER,
  password: SYNTHETIC_PASSWORD,
};

/** A session like the fake's, with another token: what an earlier launch (or another user) left in the store. */
/** Another user on the same server, as a kept blob from an earlier launch would hold. Synthetic. */
const OTHER_USER = userId("b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0");

function olderSession(
  like: Session,
  token = OLD_TOKEN,
  user = like.userId,
): Session {
  return makeSession(
    user,
    new AccessToken(token),
    like.server,
    like.address,
    null,
    false,
  );
}

const timeout = { kind: "Timeout", causes: [] } as unknown as MediaServerError;
const expired = {
  kind: "SessionExpired",
  causes: [],
} as unknown as MediaServerError;

/** Signs in on a first launch and returns the store it saved into. */
async function storedByEarlierLaunch(): Promise<{
  store: GatedStore;
  session: Session;
}> {
  const first = launch();
  expect(await first.service.signIn(input)).toEqual({ ok: true });
  await settle();
  const session = first.holder.current();
  if (session === null) throw new Error("setup");
  expect(first.store.snapshot().has(KEY)).toBe(true);
  return { store: first.store, session };
}

describe("save after sign-in", () => {
  it("stores the session once the sign-in is held", async () => {
    const { service, store } = launch();
    expect(await service.signIn(input)).toEqual({ ok: true });
    await settle();
    expect(store.snapshot().get(KEY)).toContain(SYNTHETIC_TOKEN);
  });

  it("a save that started, then a sign-out before it reached the store, leaves no blob", async () => {
    const { service, store } = launch();
    const gate = deferred();
    store.loadGate = gate.promise; // the save reads the previous session first: held here
    await service.signIn(input);
    const out = service.signOut();
    store.loadGate = null;
    gate.resolve();
    await out;
    await settle();
    expect(store.snapshot().has(KEY)).toBe(false);
  });

  it("sign-out then an immediate new sign-in stores only the new session", async () => {
    const { service, store, holder } = launch();
    await service.signIn(input);
    const out = service.signOut();
    expect(await service.signIn(input)).toEqual({ ok: true });
    await out;
    await settle();
    expect(holder.current()).not.toBeNull();
    expect(store.snapshot().get(KEY)).toContain(SYNTHETIC_TOKEN);
  });

  it("a different user signing in over a blob kept from an offline restore revokes the old token once", async () => {
    const { store, session } = await storedByEarlierLaunch();
    const repository = new SessionRepository(store, {
      resume: () => Promise.resolve(failure(timeout)),
    });
    await repository.clear();
    await repository.save(
      olderSession(session, OLD_TOKEN, OTHER_USER),
      () => true,
    );

    const next = launch(store);
    next.resume.mockResolvedValueOnce(failure(timeout));
    expect(kindOf(await next.service.restore())).toBe("unavailable");
    expect(store.snapshot().get(KEY)).toContain(OLD_TOKEN);

    // revokeStored: resume the replaced session, then revoke it.
    next.resume.mockImplementation(async (stored: StoredSession) =>
      ok(olderSession(session, stored.token.reveal(), stored.userId)),
    );
    next.revoke.mockResolvedValue(ok(undefined));
    expect(await next.service.signIn(input)).toEqual({ ok: true });
    await settle();
    expect(store.snapshot().get(KEY)).toContain(SYNTHETIC_TOKEN);
    expect(next.revoke.mock.calls[0]?.[0].userId.value).toBe(OTHER_USER.value);
    expect(next.revoke).toHaveBeenCalledTimes(1);
    expect(
      next.revoke.mock.calls[0][0].token.equals(new AccessToken(OLD_TOKEN)),
    ).toBe(true);
  });

  it("a sign-in whose save fails after the old blob is gone still revokes the old token", async () => {
    const { store, session } = await storedByEarlierLaunch();
    const repository = new SessionRepository(store, {
      resume: () => Promise.resolve(failure(timeout)),
    });
    await repository.clear();
    await repository.save(olderSession(session), () => true);

    const next = launch(store);
    // A store that removes the old blob and then fails the write (a key fault, a store that keeps nothing).
    store.save = async (key: string) => {
      await InMemorySecretStore.prototype.clear.call(store, key);
      return { kind: "failure" };
    };
    next.resume.mockImplementation(async (stored: StoredSession) =>
      ok(olderSession(session, stored.token.reveal())),
    );
    next.revoke.mockResolvedValue(ok(undefined));
    expect(await next.service.signIn(input)).toEqual({ ok: true });
    await settle();
    expect(store.snapshot().has(KEY)).toBe(false);
    expect(next.revoke).toHaveBeenCalledTimes(1);
    expect(
      next.revoke.mock.calls[0][0].token.equals(new AccessToken(OLD_TOKEN)),
    ).toBe(true);
  });

  it("a sign-in that needs a cleartext yes (never stored) over a kept blob removes it and revokes it once", async () => {
    const { store, session } = await storedByEarlierLaunch();
    const repository = new SessionRepository(store, {
      resume: () => Promise.resolve(failure(timeout)),
    });
    await repository.clear();
    await repository.save(
      olderSession(session, OLD_TOKEN, OTHER_USER),
      () => true,
    );

    const next = launch(store);
    next.resume.mockResolvedValueOnce(failure(timeout));
    expect(kindOf(await next.service.restore())).toBe("unavailable");
    next.resume.mockImplementation(async (stored: StoredSession) =>
      ok(olderSession(session, stored.token.reveal(), stored.userId)),
    );
    next.revoke.mockResolvedValue(ok(undefined));
    const http = { ...input, address: "http://media.example:8096" };
    const first = await next.service.signIn(http);
    if (first.ok) throw new Error("setup: a yes is needed");
    const second = await next.service.signIn({
      ...http,
      cleartextConfirmation: first.cleartext,
    });
    expect(second).toEqual({ ok: true });
    await settle();
    expect(next.holder.current()).not.toBeNull();
    expect(store.snapshot().has(KEY)).toBe(false);
    expect(next.revoke).toHaveBeenCalledTimes(1);
    expect(
      next.revoke.mock.calls[0][0].token.equals(new AccessToken(OLD_TOKEN)),
    ).toBe(true);
  });

  it("a failed save whose removal of another token's blob also fails: replace:incomplete, one resume and revoke of the old token", async () => {
    const { store, session } = await storedByEarlierLaunch();
    const repository = new SessionRepository(store, {
      resume: () => Promise.resolve(failure(timeout)),
    });
    await repository.clear();
    await repository.save(
      olderSession(session, OLD_TOKEN, OTHER_USER),
      () => true,
    );

    const next = launch(store);
    next.resume.mockResolvedValueOnce(failure(timeout));
    expect(kindOf(await next.service.restore())).toBe("unavailable");
    next.resume.mockClear();
    next.resume.mockImplementation(async (stored: StoredSession) =>
      ok(olderSession(session, stored.token.reveal(), stored.userId)),
    );
    next.revoke.mockResolvedValue(ok(undefined));
    store.failSave = true;
    store.failClear = true;
    const log = jest.spyOn(console, "log").mockImplementation(() => undefined);
    try {
      expect(await next.service.signIn(input)).toEqual({ ok: true });
      await settle();
      expect(log).toHaveBeenCalledWith("[sb-debug] replace:incomplete");
    } finally {
      log.mockRestore();
    }
    expect(store.snapshot().get(KEY)).toContain(OLD_TOKEN);
    const oldToken = new AccessToken(OLD_TOKEN);
    expect(
      next.resume.mock.calls.filter(([s]) => s.token.equals(oldToken)),
    ).toHaveLength(1);
    expect(next.revoke).toHaveBeenCalledTimes(1);
    expect(next.revoke.mock.calls[0][0].token.equals(oldToken)).toBe(true);
  });

  it("the same user with the same token causes no revoke", async () => {
    const { store } = await storedByEarlierLaunch();
    const next = launch(store);
    next.resume.mockResolvedValueOnce(failure(timeout));
    await next.service.restore();
    await next.service.signIn(input);
    await settle();
    expect(next.revoke).not.toHaveBeenCalled();
  });
});

describe("sign-out", () => {
  it("clears the holder synchronously, then the store, and revokes the dropped token", async () => {
    const { service, holder, store, fake } = launch();
    await service.signIn(input);
    await settle();
    const out = service.signOut();
    expect(holder.current()).toBeNull();
    await out;
    await settle();
    expect(store.snapshot().has(KEY)).toBe(false);
    expect(fake.paths.filter((p) => p === "/Sessions/Logout")).toHaveLength(1);
  });

  it("the revoke does not wait for the clear", async () => {
    const { service, store, revoke } = launch();
    await service.signIn(input);
    await settle();
    store.clearGate = new Promise(() => undefined); // never settles
    service.signOut();
    await settle();
    expect(revoke).toHaveBeenCalledTimes(1);
  });

  it("the revoke still runs when the clear fails", async () => {
    const { service, store, revoke } = launch();
    await service.signIn(input);
    await settle();
    store.failClear = true;
    await service.signOut();
    expect(revoke).toHaveBeenCalledTimes(1);
  });

  it("a failed clear and a failed revoke are traced as incomplete, and nothing is retried", async () => {
    const { service, store, revoke } = launch();
    await service.signIn(input);
    await settle();
    store.failClear = true;
    revoke.mockResolvedValue(failure(timeout));
    const log = jest.spyOn(console, "log").mockImplementation(() => undefined);
    try {
      await service.signOut();
      await settle();
      expect(log).toHaveBeenCalledWith("[sb-debug] signout:incomplete");
      expect(revoke).toHaveBeenCalledTimes(1);
    } finally {
      log.mockRestore();
    }
  });

  // Decision (#262): a failed or unanswered revoke still deletes the local token, and the sign-out always says incomplete.
  it.each([
    [
      "a revoke the server refused",
      () =>
        failure({
          kind: "ServerError",
          causes: [],
        } as unknown as MediaServerError),
    ],
    ["a revoke that timed out", () => failure(timeout)],
  ])(
    "%s: the local token is gone, and the sign-out is incomplete (traced and returned), with one revoke",
    async (_name, answer) => {
      const { service, store, revoke, holder } = launch();
      await service.signIn(input);
      await settle();
      revoke.mockResolvedValue(answer());
      const log = jest
        .spyOn(console, "log")
        .mockImplementation(() => undefined);
      try {
        expect(await service.signOut()).toBe("incomplete");
        await settle();
        expect(holder.current()).toBeNull();
        expect(await store.load(KEY)).toEqual({ kind: "success", value: null });
        expect(log).toHaveBeenCalledWith("[sb-debug] signout:incomplete");
        expect(revoke).toHaveBeenCalledTimes(1);
      } finally {
        log.mockRestore();
      }
    },
  );

  it("a revoke that throws does not keep the token: the store is cleared and the sign-out is incomplete", async () => {
    const { service, revoke, holder } = launch();
    await service.signIn(input);
    await settle();
    revoke.mockRejectedValue(new Error("synthetic"));
    expect(await service.signOut()).toBe("incomplete");
    expect(holder.current()).toBeNull();
  });

  it("nothing held, nothing stored: signing out is complete", async () => {
    const { service, revoke } = launch();
    expect(await service.signOut()).toBe("complete");
    expect(revoke).not.toHaveBeenCalled();
  });

  it("a held session revoked and cleared is complete", async () => {
    const { service } = launch();
    await service.signIn(input);
    await settle();
    expect(await service.signOut()).toBe("complete");
  });

  it("never rejects, even when the store throws", async () => {
    const { service, store } = launch();
    await service.signIn(input);
    await settle();
    store.clear = () => Promise.reject(new Error("synthetic"));
    await expect(service.signOut()).resolves.toBe("incomplete");
  });

  it("during a restore: the restore holds and writes nothing, the blob is cleared, and its token revoked once", async () => {
    const { store, session } = await storedByEarlierLaunch();
    const next = launch(store);
    const gate = deferred<void>();
    next.resume.mockImplementationOnce(async () => {
      await gate.promise;
      return ok(session);
    });
    next.resume.mockImplementation(async () => ok(session));
    next.revoke.mockResolvedValue(ok(undefined));
    const restoring = next.service.restore();
    await settle();
    const out = next.service.signOut();
    gate.resolve();
    expect(kindOf(await restoring)).toBe("signedOut");
    await out;
    await settle();
    expect(next.holder.current()).toBeNull();
    expect(store.snapshot().has(KEY)).toBe(false);
    expect(next.revoke).toHaveBeenCalledTimes(1);
  });

  // The stored session was not the held one (a sign-out during a restore): its token is deleted too, and its revoke counts.
  it.each([
    ["confirmed", () => ok(undefined), "complete"],
    ["refused", () => failure(timeout), "incomplete"],
  ] as const)(
    "a sign-out that removes a stored session it did not hold says %s when that session's revoke was %s",
    async (_name, answer, expected) => {
      const { store, session } = await storedByEarlierLaunch();
      const next = launch(store);
      next.resume.mockImplementation(async () => ok(session));
      next.revoke.mockResolvedValue(answer());
      // Nothing held (the restore has not run): the stored session is "previous", revoked by the sign-out itself.
      expect(await next.service.signOut()).toBe(expected);
      expect(store.snapshot().has(KEY)).toBe(false);
      expect(next.revoke).toHaveBeenCalledTimes(1);
    },
  );

  /** The `[sb-debug] signout:step ...` lines printed while `run` runs. */
  async function stepLines(run: () => Promise<unknown>): Promise<string[]> {
    const printed: string[] = [];
    const spy = jest.spyOn(console, "log").mockImplementation((...args) => {
      printed.push(args.map(String).join(" "));
    });
    try {
      await run();
    } finally {
      spy.mockRestore();
    }
    return printed.filter((l) => l.includes("signout:step"));
  }

  it("a stored session revoked by the sign-out itself says so in the step trace, after its revoke", async () => {
    const { store, session } = await storedByEarlierLaunch();
    const next = launch(store);
    next.resume.mockImplementation(async () => ok(session));
    next.revoke.mockResolvedValue(ok(undefined));
    const steps = await stepLines(() => next.service.signOut());
    expect(steps).toContain("[sb-debug] signout:step kind=other");
    expect(steps.indexOf("[sb-debug] signout:step kind=stored")).toBeLessThan(
      steps.indexOf("[sb-debug] signout:step kind=other"),
    );
  });

  it("a revoke that is refused and one that rejects look different in the step trace", async () => {
    const refused = launch();
    await refused.service.signIn(input);
    await settle();
    refused.revoke.mockResolvedValue(failure(timeout));
    expect(await stepLines(() => refused.service.signOut())).toContain(
      "[sb-debug] signout:step kind=revoke-settled",
    );
    const rejected = launch();
    await rejected.service.signIn(input);
    await settle();
    rejected.revoke.mockRejectedValue(new Error("synthetic"));
    const steps = await stepLines(() => rejected.service.signOut());
    expect(steps).toContain("[sb-debug] signout:step kind=revoke-failed");
    expect(steps).not.toContain("[sb-debug] signout:step kind=revoke-settled");
  });

  it("a stored session whose server cannot be resumed is an incomplete sign-out", async () => {
    const { store } = await storedByEarlierLaunch();
    const next = launch(store);
    next.resume.mockResolvedValue(failure(timeout));
    expect(await next.service.signOut()).toBe("incomplete");
    expect(store.snapshot().has(KEY)).toBe(false);
  });
});

describe("restore", () => {
  it("holds a confirmed stored session", async () => {
    const { store } = await storedByEarlierLaunch();
    const next = launch(store);
    expect(kindOf(await next.service.restore())).toBe("held");
    expect(next.holder.current()).not.toBeNull();
  });

  it("an offline restore keeps the blob and holds nothing", async () => {
    const { store } = await storedByEarlierLaunch();
    const next = launch(store);
    next.resume.mockResolvedValueOnce(failure(timeout));
    expect(kindOf(await next.service.restore())).toBe("unavailable");
    expect(next.holder.current()).toBeNull();
    expect(store.snapshot().has(KEY)).toBe(true);
  });

  describe("the cookie jar (#52)", () => {
    const jarOf = () => ({ clear: jest.fn(() => Promise.resolve()) });

    it("a stored session the server refuses empties the jar once: its proxy cookie goes with it", async () => {
      const { store } = await storedByEarlierLaunch();
      const cookieJar = jarOf();
      const next = launch(store, { cookieJar });
      next.resume.mockResolvedValueOnce(failure(expired));
      expect(kindOf(await next.service.restore())).toBe("refused");
      expect(cookieJar.clear).toHaveBeenCalledTimes(1);
    });

    it("a restore that holds, finds nothing or cannot reach the server leaves the jar alone", async () => {
      const { store } = await storedByEarlierLaunch();
      const cookieJar = jarOf();
      const held = launch(store, { cookieJar });
      expect(kindOf(await held.service.restore())).toBe("held");
      const offline = launch(store, { cookieJar });
      offline.resume.mockResolvedValueOnce(failure(timeout));
      expect(kindOf(await offline.service.restore())).toBe("unavailable");
      const empty = launch(new GatedStore(), { cookieJar });
      expect(kindOf(await empty.service.restore())).toBe("signedOut");
      expect(cookieJar.clear).not.toHaveBeenCalled();
    });

    it("a refusal that arrives after a newer sign-in or sign-out took over does not touch the jar", async () => {
      const { store } = await storedByEarlierLaunch();
      const cookieJar = jarOf();
      const next = launch(store, { cookieJar });
      let refuse: (
        r: Awaited<ReturnType<typeof next.server.resume>>,
      ) => void = () => undefined;
      next.resume.mockReturnValueOnce(
        new Promise((resolve) => {
          refuse = resolve;
        }),
      );
      const restoring = next.service.restore();
      next.service.abandonAttempts();
      refuse(failure(expired));
      await restoring;
      expect(cookieJar.clear).not.toHaveBeenCalled();
    });
  });

  it("an expired stored session is cleared", async () => {
    const { store } = await storedByEarlierLaunch();
    const next = launch(store);
    next.resume.mockResolvedValueOnce(failure(expired));
    expect(kindOf(await next.service.restore())).toBe("refused");
    expect(store.snapshot().has(KEY)).toBe(false);
  });

  describe("superseded", () => {
    async function superseded(
      act: (next: ReturnType<typeof launch>) => void,
      answer: (session: Session) => ReturnType<JellyfinMediaServer["resume"]>,
      expected: "refused" | "signedOut",
      seed?: (store: GatedStore) => Promise<void>,
    ) {
      const { store, session } = await storedByEarlierLaunch();
      if (seed !== undefined) await seed(store);
      const next = launch(store);
      const before = new Map(store.snapshot());
      const gate = deferred<void>();
      next.resume.mockImplementationOnce(async () => {
        await gate.promise;
        return answer(session);
      });
      const restoring = next.service.restore();
      await settle();
      act(next);
      gate.resolve();
      expect(kindOf(await restoring)).toBe(expected);
      await settle();
      return { next, store, before, session };
    }

    const acts: [string, (n: ReturnType<typeof launch>) => void][] = [
      ["demo data", (n) => n.service.abandonAttempts()],
      ["close", (n) => n.service.close()],
      [
        "a sign-in",
        (n) => {
          n.service.signIn(input);
        },
      ],
    ];

    it.each(acts)(
      "by %s: an expired answer clears nothing",
      async (_label, act) => {
        const { next, store } = await superseded(
          act,
          async () => failure(expired),
          "refused",
        );
        expect(store.snapshot().has(KEY)).toBe(true);
        expect(next.revoke).not.toHaveBeenCalled();
      },
    );

    it.each(acts.slice(0, 2))(
      "by %s: a confirmed answer is dropped, forgotten, never held or revoked, and writes nothing",
      async (_label, act) => {
        const { next, store, before, session } = await superseded(
          act,
          async (s) => ok(s),
          "signedOut",
        );
        expect(next.holder.current()).toBeNull();
        expect(next.revoke).not.toHaveBeenCalled();
        expect(next.forget).toHaveBeenCalledWith(session);
        expect(store.snapshot()).toEqual(before);
      },
    );

    it("by a sign-in: a confirmed answer is forgotten and not revoked; the sign-in's session is held", async () => {
      const { next, session } = await superseded(
        (n) => {
          n.service.signIn(input);
        },
        async (s) => ok(s),
        "signedOut",
      );
      await settle();
      expect(next.forget).toHaveBeenCalledWith(session);
      expect(next.revoke).not.toHaveBeenCalledWith(session);
      expect(next.holder.current()).not.toBe(session);
      expect(next.holder.current()).not.toBeNull();
    });

    it.each(acts.slice(0, 2))(
      "by %s: an answer with an upgraded address writes nothing back",
      async (_label, act) => {
        const { store, before } = await superseded(
          act,
          async (s) =>
            ok(
              makeSession(
                s.userId,
                s.token,
                s.server,
                serverAddress("Https", "upgraded.example", 443),
                null,
                false,
              ),
            ),
          "signedOut",
        );
        expect(store.snapshot()).toEqual(before);
      },
    );

    it("by demo data: an unreadable blob is not cleared", async () => {
      const store = new GatedStore();
      await store.save(KEY, "{ not json");
      const next = launch(store);
      const gate = deferred();
      store.loadGate = gate.promise;
      const restoring = next.service.restore();
      next.service.abandonAttempts();
      store.loadGate = null;
      gate.resolve();
      expect(kindOf(await restoring)).toBe("signedOut");
      expect(store.snapshot().get(KEY)).toBe("{ not json");
    });

    it("after resume answered but before it is held: dropped and forgotten, not revoked", async () => {
      const { store, session } = await storedByEarlierLaunch();
      const next = launch(store);
      next.resume.mockImplementationOnce(async () => {
        next.service.abandonAttempts();
        return ok(session);
      });
      expect(kindOf(await next.service.restore())).toBe("signedOut");
      expect(next.holder.current()).toBeNull();
      expect(next.revoke).not.toHaveBeenCalled();
      expect(next.forget).toHaveBeenCalledWith(session);
    });
  });

  it("a session already held: the restored one is dropped and forgotten, not revoked", async () => {
    const { store, session } = await storedByEarlierLaunch();
    const next = launch(store);
    const held = olderSession(session, "synthetic-token-0002");
    next.holder.set(held);
    next.resume.mockResolvedValueOnce(ok(session));
    expect(kindOf(await next.service.restore())).toBe("signedOut");
    expect(next.holder.current()).toBe(held);
    expect(next.revoke).not.toHaveBeenCalled();
    expect(next.forget).toHaveBeenCalledWith(session);
  });

  it("past its deadline: no session, and a late answer is forgotten, not held", async () => {
    const { store, session } = await storedByEarlierLaunch();
    const next = launch(store, { restoreDeadlineMs: 5 });
    const gate = deferred<void>();
    next.resume.mockImplementationOnce(async () => {
      await gate.promise;
      return ok(session);
    });
    expect(kindOf(await next.service.restore())).toBe("unavailable");
    gate.resolve();
    await settle();
    expect(next.holder.current()).toBeNull();
    expect(next.forget).toHaveBeenCalledWith(session);
    expect(next.revoke).not.toHaveBeenCalled();
    expect(store.snapshot().has(KEY)).toBe(true);
  });

  it("a stale restore that finishes after the winning one holds the same token does not unbind it", async () => {
    const { store } = await storedByEarlierLaunch();
    const next = launch(store);
    const gate = deferred<void>();
    const real = JellyfinMediaServer.prototype.resume;
    next.resume.mockImplementationOnce(async function (
      this: JellyfinMediaServer,
      stored: StoredSession,
    ) {
      await gate.promise;
      return real.call(next.server, stored);
    });
    const first = next.service.restore();
    next.service.close();
    next.service.reopen();
    expect(kindOf(await next.service.restore())).toBe("held");
    const held = next.holder.current();
    gate.resolve();
    expect(kindOf(await first)).toBe("signedOut");
    expect(next.holder.current()).toBe(held);
    expect(next.forget).not.toHaveBeenCalled();
    // The held session is still bound: its token call goes straight out, with no fresh server check first.
    const probesBefore = next.fake.paths.filter(
      (p) => p === "/System/Info/Public",
    ).length;
    if (held === null) throw new Error("setup");
    await next.server.libraries(held);
    expect(
      next.fake.paths.filter((p) => p === "/System/Info/Public").length,
    ).toBe(probesBefore);
  });

  it("a session already held with the same token: the restored one is dropped without unbinding it", async () => {
    const { store, session } = await storedByEarlierLaunch();
    const next = launch(store);
    const held = olderSession(session, SYNTHETIC_TOKEN);
    next.holder.set(held);
    next.resume.mockResolvedValueOnce(ok(session));
    expect(kindOf(await next.service.restore())).toBe("signedOut");
    expect(next.holder.current()).toBe(held);
    expect(next.forget).not.toHaveBeenCalled();
    expect(next.revoke).not.toHaveBeenCalled();
  });

  it("a subscriber that closes the service inside the restore's hold notification: no revoke, blob kept", async () => {
    const { store } = await storedByEarlierLaunch();
    const next = launch(store);
    next.holder.subscribe((s) => {
      if (s !== null) next.service.close();
    });
    await next.service.restore();
    await settle();
    expect(next.holder.current()).toBeNull();
    expect(next.revoke).not.toHaveBeenCalled();
    expect(store.snapshot().has(KEY)).toBe(true);
  });

  it("a double mount (close, reopen): only the second restore holds", async () => {
    const { store } = await storedByEarlierLaunch();
    const next = launch(store);
    const first = next.service.restore();
    next.service.close();
    next.service.reopen();
    const second = next.service.restore();
    expect(kindOf(await first)).toBe("signedOut");
    expect(kindOf(await second)).toBe("held");
    expect(next.holder.current()).not.toBeNull();
    expect(next.revoke).not.toHaveBeenCalled();
  });
});

describe("close", () => {
  it("revokes an unsaved held session, once", async () => {
    const { service, store, revoke } = launch();
    store.failSave = true;
    await service.signIn(input);
    await settle();
    service.close();
    await settle();
    expect(revoke).toHaveBeenCalledTimes(1);
  });

  it("keeps a saved session: no revoke, blob kept", async () => {
    const { service, store, revoke } = launch();
    await service.signIn(input);
    await settle();
    service.close();
    await settle();
    expect(revoke).not.toHaveBeenCalled();
    expect(store.snapshot().has(KEY)).toBe(true);
  });

  it("keeps a restored session: no revoke", async () => {
    const { store } = await storedByEarlierLaunch();
    const next = launch(store);
    await next.service.restore();
    next.service.close();
    await settle();
    expect(next.revoke).not.toHaveBeenCalled();
  });

  it("during a save that already passed its guard: the save lands and nothing is revoked", async () => {
    const { service, store, revoke } = launch();
    const gate = deferred();
    store.saveGate = gate.promise;
    await service.signIn(input);
    await settle();
    service.close();
    store.saveGate = null;
    gate.resolve();
    await settle();
    expect(store.snapshot().has(KEY)).toBe(true);
    expect(revoke).not.toHaveBeenCalled();
  });

  it("during a save that has not reached its guard: the save is skipped and the session revoked", async () => {
    const { service, store, revoke } = launch();
    const gate = deferred();
    store.loadGate = gate.promise;
    await service.signIn(input);
    service.close();
    store.loadGate = null;
    gate.resolve();
    await settle();
    expect(store.snapshot().has(KEY)).toBe(false);
    expect(revoke).toHaveBeenCalledTimes(1);
  });
});

it("there is exactly one holder.set call in SessionService", () => {
  const text = fs.readFileSync(
    path.join(__dirname, "sessionService.ts"),
    "utf8",
  );
  expect(text.match(/holder\.set\(/g)).toHaveLength(1);
});

class SettingKv implements KeyValueStore {
  readonly values = new Map<string, string>();
  async getItem(key: string) {
    return this.values.get(key) ?? null;
  }
  async setItem(key: string, value: string) {
    this.values.set(key, value);
  }
  async removeItem(key: string) {
    this.values.delete(key);
  }
}

// Launch routing as the Fire app does it (LaunchRouter): what a restore found, and what is kept for the next launch.
describe("what a launch's restore reports", () => {
  it("held: the stored session is confirmed and held", async () => {
    const { store } = await storedByEarlierLaunch();
    const next = launch(store);
    expect(await next.service.restore()).toEqual({ kind: "held" });
    expect(next.holder.current()).not.toBeNull();
  });

  it("signedOut: nothing stored", async () => {
    const next = launch();
    expect(await next.service.restore()).toEqual({
      kind: "signedOut",
      address: null,
    });
  });

  it.each([
    ["SessionExpired", expired],
    [
      "ServerMismatch",
      { kind: "ServerMismatch", causes: [] } satisfies MediaServerError,
    ],
  ])(
    "refused (%s): the record is cleared, and the error is handed back",
    async (_name, error) => {
      const { store } = await storedByEarlierLaunch();
      const next = launch(store);
      next.resume.mockResolvedValueOnce(failure(error));
      expect(await next.service.restore()).toEqual({
        kind: "refused",
        error,
        address: null,
      });
      expect(store.snapshot().has(KEY)).toBe(false);
    },
  );

  it.each([
    ["a timeout", timeout],
    [
      "a server that cannot be reached",
      { kind: "ConnectionRefused", causes: [] } satisfies MediaServerError,
    ],
    [
      "a redirect",
      { kind: "Redirected", causes: [] } satisfies MediaServerError,
    ],
  ])(
    "unavailable (%s): the record is KEPT, and nothing is held",
    async (_name, error) => {
      const { store } = await storedByEarlierLaunch();
      const next = launch(store);
      next.resume.mockResolvedValueOnce(failure(error));
      expect(await next.service.restore()).toEqual({
        kind: "unavailable",
        error,
      });
      expect(store.snapshot().has(KEY)).toBe(true);
      expect(next.holder.current()).toBeNull();
    },
  );

  it("unavailable: the deadline passing, with the record kept and a late answer forgotten", async () => {
    const { store, session } = await storedByEarlierLaunch();
    const next = launch(store, { restoreDeadlineMs: 20 });
    const late = deferred<void>();
    next.resume.mockImplementationOnce(async () => {
      await late.promise;
      return ok(session);
    });
    const result = await next.service.restore();
    expect(result).toEqual({
      kind: "unavailable",
      error: { kind: "Timeout", causes: [] },
    });
    late.resolve();
    await settle();
    expect(next.holder.current()).toBeNull();
    expect(store.snapshot().has(KEY)).toBe(true);
  });

  it("unavailable: a restore that throws, with the record kept", async () => {
    const { store } = await storedByEarlierLaunch();
    const next = launch(store);
    jest
      .spyOn(next.repository, "restore")
      .mockRejectedValue(new Error("synthetic"));
    expect(await next.service.restore()).toEqual({
      kind: "unavailable",
      error: { kind: "Unknown", causes: [] },
    });
    expect(store.snapshot().has(KEY)).toBe(true);
  });

  it("Retry is another restore: an unavailable launch that then reaches the server is held", async () => {
    const { store } = await storedByEarlierLaunch();
    const next = launch(store);
    next.resume.mockResolvedValueOnce(failure(timeout));
    expect(kindOf(await next.service.restore())).toBe("unavailable");
    expect(await next.service.restore()).toEqual({ kind: "held" });
    expect(next.holder.current()).not.toBeNull();
  });

  it("the stored session's token goes only to the origin it was stored for: a probe that lands elsewhere sends none, and is unavailable", async () => {
    const { store } = await storedByEarlierLaunch();
    const fake = new FakeJellyfin({
      refusesRedirects: false,
      stripsAuthorization: true,
      endsAt: "https://other.example/System/Info/Public",
    });
    const next = launch(store, { fake });
    const result = await next.service.restore();
    expect(result.kind).toBe("unavailable");
    expect(
      fake.requests.filter((r) =>
        (r.headers.Authorization ?? "").includes(SYNTHETIC_TOKEN),
      ),
    ).toEqual([]);
    expect(store.snapshot().has(KEY)).toBe(true);
  });
});

describe("the remembered server address", () => {
  const withSetting = (store?: GatedStore) => {
    const kv = new SettingKv();
    const serverSetting = new ServerSetting(kv);
    return { kv, ...launch(store, { serverSetting }) };
  };

  it("is empty before any sign-in", async () => {
    expect(await withSetting().service.storedAddress()).toBeNull();
  });

  it("is kept at the server step's Continue, before any sign-in (Fire onContinue)", async () => {
    const { service, kv } = withSetting();
    await service.rememberProbed("media.example");
    expect(kv.values.size).toBe(0);
    expect((await service.probe("media.example")).ok).toBe(true);
    await service.rememberProbed("other.example");
    expect(kv.values.size).toBe(0);
    await service.rememberProbed("media.example");
    expect(await service.storedAddress()).toContain("media.example");
  });

  it("keeps a stored session at Continue for the same server, and drops and revokes it for another", async () => {
    const kv = new SettingKv();
    const serverSetting = new ServerSetting(kv);
    const signer = launch(undefined, { serverSetting });
    expect(await signer.service.signIn(input)).toEqual({ ok: true });
    await settle();
    const next = launch(signer.store, { serverSetting });
    await next.service.probe(input.address);
    await next.service.rememberProbed(input.address);
    expect(signer.store.snapshot().has(KEY)).toBe(true);
    await next.service.probe("other.example");
    await next.service.rememberProbed("other.example");
    await settle();
    expect(signer.store.snapshot().has(KEY)).toBe(false);
    expect(next.revoke).toHaveBeenCalledTimes(1);
    expect(await next.service.storedAddress()).toContain("other.example");
  });

  it("is kept after a sign-in, through a sign-out", async () => {
    const { service } = withSetting();
    expect(await service.signIn(input)).toEqual({ ok: true });
    await settle();
    expect(await service.storedAddress()).toContain("media.example");
    await service.signOut();
    expect(await service.storedAddress()).toContain("media.example");
  });

  it("is not written by a sign-in that failed", async () => {
    const { service, kv } = withSetting();
    const outcome = await service.signIn({ ...input, password: "wrong" });
    expect(outcome.ok).toBe(false);
    await settle();
    expect(kv.values.size).toBe(0);
  });

  it("is kept through a refused session, and holds no token or password", async () => {
    const kv = new SettingKv();
    const signer = launch(undefined, { serverSetting: new ServerSetting(kv) });
    expect(await signer.service.signIn(input)).toEqual({ ok: true });
    await settle();
    const next = launch(signer.store, { serverSetting: new ServerSetting(kv) });
    next.resume.mockResolvedValueOnce(failure(expired));
    expect(kindOf(await next.service.restore())).toBe("refused");
    expect(await next.service.storedAddress()).toContain("media.example");
    for (const value of kv.values.values()) {
      expect(value).not.toContain(SYNTHETIC_TOKEN);
      expect(value).not.toContain(SYNTHETIC_PASSWORD);
    }
  });

  it("is handed back by a restore that ends at sign-in: signed out, or refused (not by one that is held or unavailable)", async () => {
    const kv = new SettingKv();
    const signer = launch(undefined, { serverSetting: new ServerSetting(kv) });
    expect(await signer.service.signIn(input)).toEqual({ ok: true });
    await settle();
    const refused = launch(signer.store, {
      serverSetting: new ServerSetting(kv),
    });
    refused.resume.mockResolvedValueOnce(failure(expired));
    const first = await refused.service.restore();
    expect(first).toMatchObject({ kind: "refused" });
    expect((first as { address: string | null }).address).toContain(
      "media.example",
    );
    // The record is gone now: nothing is restored, and the address is still there for the field.
    const second = launch(signer.store, {
      serverSetting: new ServerSetting(kv),
    });
    const out = await second.service.restore();
    expect(out.kind).toBe("signedOut");
    expect((out as { address: string | null }).address).toContain(
      "media.example",
    );
  });

  it("is a text for the field only: an unparseable setting reads as no address", async () => {
    const { service, kv } = withSetting();
    kv.values.set(
      SERVER_SETTING_KEY,
      '{"v":1,"address":{"scheme":"Https","host":"a@b","port":443,"subpath":"","viaFallback":false}}',
    );
    expect(await service.storedAddress()).toBeNull();
  });

  it("an http server is remembered, and a sign-in to it still asks for the yes first (the address is only text)", async () => {
    const { service, kv, store } = withSetting();
    const typed = { ...input, address: "http://media.example:8096" };
    const first = await service.signIn(typed);
    expect(first.ok).toBe(false);
    if (first.ok || first.cleartext === undefined)
      throw new Error("no yes asked");
    expect(
      await service.signIn({
        ...typed,
        cleartextConfirmation: first.cleartext,
      }),
    ).toEqual({ ok: true });
    await settle();
    expect(kv.values.size).toBe(1);
    expect(await service.storedAddress()).toContain("http://");
    // The session over http is never stored; only the address is.
    expect(store.snapshot().has(KEY)).toBe(false);
  });
});

// The cleartext yes must survive the prefill: an address reached by the http FALLBACK of a bare host needs the yes even on a
// private host, and "http://host" typed out would drop that (a private host typed with its scheme needs none).
describe("the remembered address and the cleartext yes", () => {
  /** A server that refuses https (so a bare host falls back to http) and answers http like the fake. */
  class HttpOnly extends FakeJellyfin {
    override send(request: RawRequest): Promise<RawResponse> {
      if (request.url.startsWith("https:")) {
        return Promise.resolve({ kind: "failure", why: "refused" });
      }
      return super.send(request);
    }
  }
  const PRIVATE = "192.168.1.20:8096";

  it.each([
    [
      "a fallback to http on a PRIVATE host is given without its scheme",
      serverAddress("Http", "192.168.1.20", 8096, "", true),
      PRIVATE,
    ],
    [
      "a fallback to http on a public host is given without its scheme",
      serverAddress("Http", "media.example", 8096, "", true),
      "media.example:8096",
    ],
    [
      "an http address typed with its scheme keeps it",
      serverAddress("Http", "192.168.1.20", 8096, "", false),
      "http://192.168.1.20:8096",
    ],
    [
      "an https address keeps its scheme",
      serverAddress("Https", "media.example", 443, "/jf", false),
      "https://media.example/jf",
    ],
  ])("%s", async (_name, address, text) => {
    const kv = new SettingKv();
    const setting = new ServerSetting(kv);
    await setting.save(address);
    expect(
      await launch(undefined, {
        serverSetting: setting,
      }).service.storedAddress(),
    ).toBe(text);
  });

  it("after a fallback sign-in on a private host, the prefilled text still asks for the yes before any password is sent", async () => {
    const kv = new SettingKv();
    const setting = new ServerSetting(kv);
    // Signed in once, through the fallback, with the yes given.
    const first = launch(undefined, {
      serverSetting: setting,
      fake: new HttpOnly(),
    });
    const asked = await first.service.signIn({
      ...input,
      address: "192.168.1.20:8096",
    });
    if (asked.ok || asked.cleartext === undefined)
      throw new Error("no yes asked the first time");
    expect(
      await first.service.signIn({
        ...input,
        address: "192.168.1.20:8096",
        cleartextConfirmation: asked.cleartext,
      }),
    ).toEqual({ ok: true });
    await settle();
    // The next launch: the field is filled from the setting, and signing in with that text asks again.
    const fake = new HttpOnly();
    const next = launch(undefined, { serverSetting: setting, fake });
    const prefill = await next.service.storedAddress();
    expect(prefill).toBe(PRIVATE);
    const again = await next.service.signIn({
      ...input,
      address: prefill ?? "",
    });
    expect(again.ok).toBe(false);
    if (again.ok) throw new Error("signed in without the yes");
    expect(again.needsCleartextConfirmation).toBe(true);
    expect(
      fake.requests.filter((r) => (r.body ?? "").includes(SYNTHETIC_PASSWORD)),
    ).toEqual([]);
  });

  it("the address is already stored when the holder tells its subscribers (so the sign-in screen after a sign-out reads it)", async () => {
    const setting = new ServerSetting(new SettingKv());
    const { service, holder } = launch(undefined, { serverSetting: setting });
    const seen: (string | null)[] = [];
    holder.subscribe((session) => {
      if (session !== null) {
        service.storedAddress().then(
          (text) => seen.push(text),
          () => undefined,
        );
      }
    });
    expect(await service.signIn(input)).toEqual({ ok: true });
    await settle();
    expect(seen).toHaveLength(1);
    expect(seen[0]).toContain("media.example");
  });

  it("a held restore is read-only: it writes no address, with or without one stored", async () => {
    const { store } = await storedByEarlierLaunch();
    const kv = new SettingKv();
    const set = jest.spyOn(kv, "setItem");
    const first = launch(store, { serverSetting: new ServerSetting(kv) });
    expect(kindOf(await first.service.restore())).toBe("held");
    await settle();
    expect(set).not.toHaveBeenCalled();
    expect(kv.values.size).toBe(0);
  });
});

// The address write is a convenience: it must never decide whether an accepted sign-in is held.
describe("the address write during a sign-in", () => {
  /** A key-value store whose `setItem` waits until the test lets it go. */
  class HeldKv extends SettingKv {
    release: () => void = () => undefined;
    entered: Promise<void>;
    private enter: () => void = () => undefined;
    constructor(private readonly forever = false) {
      super();
      this.entered = new Promise((resolve) => {
        this.enter = resolve;
      });
    }
    override async setItem(key: string, value: string) {
      this.enter();
      if (this.forever) return new Promise<void>(() => undefined);
      await new Promise<void>((resolve) => {
        this.release = resolve;
      });
      return super.setItem(key, value);
    }
  }

  it("a password sign-in whose attempt is superseded while the write is pending is not held, and its session is signed out", async () => {
    const kv = new HeldKv();
    const { service, holder, revoke } = launch(undefined, {
      serverSetting: new ServerSetting(kv),
    });
    const signing = service.signIn(input);
    await kv.entered;
    service.abandonAttempts();
    kv.release();
    const outcome = await signing;
    expect(outcome.ok).toBe(false);
    await settle();
    expect(holder.current()).toBeNull();
    expect(revoke).toHaveBeenCalledTimes(1);
  });

  it("a sign-in abandoned before the server answered writes no address", async () => {
    const kv = new SettingKv();
    const { service, holder } = launch(undefined, {
      serverSetting: new ServerSetting(kv),
    });
    const signing = service.signIn(input);
    service.abandonAttempts();
    expect((await signing).ok).toBe(false);
    await settle();
    expect(kv.values.size).toBe(0);
    expect(holder.current()).toBeNull();
  });

  it("a write that never settles does not keep an accepted sign-in from being held", async () => {
    const kv = new HeldKv(true);
    const { service, holder } = launch(undefined, {
      serverSetting: new ServerSetting(kv),
      rememberTimeoutMs: 20,
    });
    expect(await service.signIn(input)).toEqual({ ok: true });
    expect(holder.current()).not.toBeNull();
  });
});
