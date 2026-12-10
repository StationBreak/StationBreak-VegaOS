// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// Ported from the reference `core/domain/src/test/kotlin/tv/stationbreak/core/domain/SessionRepositoryTest.kt`
// (ea9c698), without what Vega does not have (a configured address, the saved library, `onServerError`, `signOut`, the
// device ID in the same store: docs/design/secret-store.md §3), plus the guards and `previous` of issue #60.

import { serverId, userId } from "../../model/ids";
import { AccessToken } from "../../model/secrets";
import {
  cleartextAcknowledgement,
  serverAddress,
  serverAddressesEqual,
  type ServerAddress,
} from "../../model/serverAddress";
import { serverInfo, serverVersion } from "../../model/serverInfo";
import { session, type Session, type StoredSession } from "../../model/session";
import type { MediaServerError } from "../mediaServerError";
import { InMemorySecretStore } from "../secretStore";
import { failure, ok, type ServerResult } from "../serverResult";
import { isStorableAddress, SessionRepository } from "../sessionRepository";

// Synthetic values only.
const ADDRESS = serverAddress("Https", "media.example", 443);
const INFO = serverInfo(
  "Synthetic",
  serverId("0123456789abcdef0123456789abcdef"),
  serverVersion(12, 0, 0),
);
const USER = userId("a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0a0");
const TOKEN = "synthetic-token-0001";

function makeSession(
  token = TOKEN,
  address: ServerAddress = ADDRESS,
  user = USER,
): Session {
  return session(user, new AccessToken(token), INFO, address, null, false);
}

const error = (kind: MediaServerError["kind"]): MediaServerError =>
  ({ kind, causes: [] }) as unknown as MediaServerError;

class FakeServer {
  resumeCalls: StoredSession[] = [];
  resumeResult: ServerResult<Session> = ok(makeSession());
  gate: Promise<void> | null = null;
  async resume(stored: StoredSession): Promise<ServerResult<Session>> {
    this.resumeCalls.push(stored);
    if (this.gate !== null) await this.gate;
    return this.resumeResult;
  }
}

const KEY = SessionRepository.SESSION_KEY;
const yes = () => true;
const no = () => false;

describe("SessionRepository", () => {
  let store: InMemorySecretStore;
  let server: FakeServer;
  let repository: SessionRepository;

  beforeEach(() => {
    store = new InMemorySecretStore();
    server = new FakeServer();
    repository = new SessionRepository(store, server);
  });

  const blob = (): string => {
    const value = store.snapshot().get(KEY);
    if (value === undefined) throw new Error("no blob");
    return value;
  };

  test("persists one versioned JSON string under one key, without the device ID", async () => {
    expect((await repository.save(makeSession(), yes)).outcome).toBe("saved");
    expect([...store.snapshot().keys()]).toEqual([KEY]);
    const json = JSON.parse(blob()) as Record<string, unknown>;
    expect(json.version).toBe(1);
    expect(Object.keys(json).some((k) => /device/i.test(k))).toBe(false);
    expect(blob()).toContain(TOKEN);
  });

  test("restores what it saved after the server confirms it", async () => {
    await repository.save(makeSession(), yes);
    const outcome = await repository.restore(yes);
    expect(outcome.kind).toBe("Restored");
    const stored = server.resumeCalls[0];
    expect(server.resumeCalls).toHaveLength(1);
    expect(stored.userId.value).toBe(USER.value);
    expect(stored.serverId.value).toBe(INFO.id.value);
    expect(serverAddressesEqual(stored.address, ADDRESS)).toBe(true);
    expect(stored.token.equals(new AccessToken(TOKEN))).toBe(true);
  });

  test("nothing stored is signed out and asks no server", async () => {
    expect(await repository.restore(yes)).toEqual({ kind: "SignedOut" });
    expect(server.resumeCalls).toEqual([]);
  });

  test("clears on a deserialisation failure (a blob fault)", async () => {
    await store.save(KEY, "{ not json");
    expect(await repository.restore(yes)).toEqual({ kind: "SignedOut" });
    expect(store.snapshot().has(KEY)).toBe(false);
  });

  test("clears on an unknown format version", async () => {
    await repository.save(makeSession(), yes);
    await store.save(KEY, blob().replace('"version":1', '"version":99'));
    expect(await repository.restore(yes)).toEqual({ kind: "SignedOut" });
    expect(store.snapshot().has(KEY)).toBe(false);
  });

  test.each(["ServerMismatch", "SessionExpired"] as const)(
    "clears on %s",
    async (kind) => {
      await repository.save(makeSession(), yes);
      server.resumeResult = failure(error(kind));
      const outcome = await repository.restore(yes);
      expect(outcome.kind).toBe("Rejected");
      expect(store.snapshot().has(KEY)).toBe(false);
    },
  );

  test("a failed load does not clear", async () => {
    await repository.save(makeSession(), yes);
    store.failLoad = true;
    expect(await repository.restore(yes)).toEqual({ kind: "SignedOut" });
    store.failLoad = false;
    expect(store.snapshot().has(KEY)).toBe(true);
  });

  test.each(["Timeout", "CleartextNotConfirmed", "TransportUnsafe"] as const)(
    "%s from the server does not clear",
    async (kind) => {
      await repository.save(makeSession(), yes);
      server.resumeResult = failure(error(kind));
      const outcome = await repository.restore(yes);
      expect(outcome.kind).toBe("Unavailable");
      expect(store.snapshot().has(KEY)).toBe(true);
    },
  );

  test("a failed save is reported and writes nowhere else", async () => {
    store.failSave = true;
    expect((await repository.save(makeSession(), yes)).outcome).toBe(
      "notSaved",
    );
    expect(store.writtenKeys).toEqual([]);
    expect(store.snapshot().size).toBe(0);
  });

  test("an adopted https upgrade rewrites the stored address and keeps the session", async () => {
    const http = serverAddress("Http", "media.example", 8096);
    // An http session is never saved (design §3), so the blob is put in place as an older build might have.
    await repository.save(makeSession(), yes);
    await store.save(
      KEY,
      blob().replace(
        /"address":\{[^}]*\}/,
        '"address":{"scheme":"Http","host":"media.example","port":8096,"subpath":"","viaFallback":false}',
      ),
    );
    server.resumeResult = ok(makeSession(TOKEN, ADDRESS));
    expect((await repository.restore(yes)).kind).toBe("Restored");
    expect(serverAddressesEqual(server.resumeCalls[0].address, http)).toBe(
      true,
    );
    expect(blob()).toContain('"scheme":"Https"');
    expect(blob()).not.toContain("8096");
  });

  describe("guards (issue #60)", () => {
    test("a save whose guard is false at write time writes nothing", async () => {
      expect((await repository.save(makeSession(), no)).outcome).toBe(
        "skipped",
      );
      expect(store.snapshot().size).toBe(0);
    });

    test("the guard is asked inside the chain, after earlier calls finished", async () => {
      let wanted = true;
      const first = repository.save(makeSession(), () => wanted);
      wanted = false; // e.g. a sign-out happened before the save reached the store
      expect((await first).outcome).toBe("skipped");
      expect(store.snapshot().size).toBe(0);
    });

    test("a restore whose guard is false never writes back or clears", async () => {
      await store.save(KEY, "{ not json");
      await repository.restore(no);
      expect(store.snapshot().get(KEY)).toBe("{ not json");

      await repository.save(makeSession(), yes);
      server.resumeResult = failure(error("SessionExpired"));
      await repository.restore(no);
      expect(store.snapshot().has(KEY)).toBe(true);

      const before = blob();
      server.resumeResult = ok(
        makeSession(TOKEN, serverAddress("Https", "other.example", 443)),
      );
      await repository.restore(no);
      expect(blob()).toBe(before);
    });

    test("a session with a cleartext acknowledgement is skipped", async () => {
      const http = serverAddress("Http", "media.example", 8096);
      const acknowledged = session(
        USER,
        new AccessToken(TOKEN),
        INFO,
        http,
        cleartextAcknowledgement(http),
        false,
      );
      expect((await repository.save(acknowledged, yes)).outcome).toBe(
        "skipped",
      );
      expect(store.snapshot().size).toBe(0);
    });

    test("a session whose address needs a cleartext yes is skipped even without one", async () => {
      const http = serverAddress("Http", "media.example", 8096);
      expect(
        (await repository.save(makeSession(TOKEN, http), yes)).outcome,
      ).toBe("skipped");
      expect(store.snapshot().size).toBe(0);
    });

    test("isStorableAddress is the rule the store uses: https and a typed private http address, not a public host or a fallback", () => {
      expect(
        isStorableAddress(serverAddress("Https", "media.example", 443)),
      ).toBe(true);
      expect(
        isStorableAddress(serverAddress("Http", "192.168.1.20", 8096)),
      ).toBe(true);
      expect(
        isStorableAddress(serverAddress("Http", "media.example", 8096)),
      ).toBe(false);
      expect(
        isStorableAddress(
          serverAddress("Http", "192.168.1.20", 8096, "", true),
        ),
      ).toBe(false);
    });

    test("a wanted session that may not be stored removes the stored one and returns it", async () => {
      await repository.save(makeSession("synthetic-token-old"), yes);
      const http = serverAddress("Http", "media.example", 8096);
      const result = await repository.save(makeSession(TOKEN, http), yes);
      expect(result.outcome).toBe("skipped");
      expect(
        result.previous?.token.equals(new AccessToken("synthetic-token-old")),
      ).toBe(true);
      expect(store.snapshot().has(KEY)).toBe(false);
    });

    test("an unwanted session that may not be stored touches nothing", async () => {
      await repository.save(makeSession("synthetic-token-old"), yes);
      const http = serverAddress("Http", "media.example", 8096);
      const result = await repository.save(makeSession(TOKEN, http), no);
      expect(result).toEqual({
        outcome: "skipped",
        previous: null,
        removalFailed: false,
      });
      expect(blob()).toContain("synthetic-token-old");
    });

    test("the chain is not held while the server is asked", async () => {
      await repository.save(makeSession(), yes);
      let release = () => undefined as void;
      server.gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const restoring = repository.restore(yes);
      await new Promise((resolve) => setTimeout(resolve, 0));
      const cleared = await repository.clear();
      expect(cleared.cleared).toBe(true);
      expect(store.snapshot().has(KEY)).toBe(false);
      release();
      await restoring;
    });

    test("a clear queued after a save runs after it", async () => {
      const saving = repository.save(makeSession(), yes);
      const clearing = repository.clear();
      await Promise.all([saving, clearing]);
      expect(store.snapshot().has(KEY)).toBe(false);
    });
  });

  describe("a rejected restore whose blob cannot be removed", () => {
    test("SessionExpired is still Rejected, and the blob stays for the next launch", async () => {
      await repository.save(makeSession(), yes);
      const stuck = new SessionRepository(
        {
          load: (k) => store.load(k),
          save: (k, v) => store.save(k, v),
          clear: async () => ({ kind: "failure" }),
        },
        server,
      );
      server.resumeResult = failure(error("SessionExpired"));
      const outcome = await stuck.restore(yes);
      expect(outcome.kind).toBe("Rejected");
      expect(store.snapshot().has(KEY)).toBe(true);
    });
  });

  describe("previous (issue #60)", () => {
    test("a save over another token returns the replaced session", async () => {
      await repository.save(makeSession("synthetic-token-old"), yes);
      const { previous } = await repository.save(makeSession(), yes);
      expect(
        previous?.token.equals(new AccessToken("synthetic-token-old")),
      ).toBe(true);
    });

    test("a save over the same token returns none", async () => {
      await repository.save(makeSession(), yes);
      expect((await repository.save(makeSession(), yes)).previous).toBeNull();
    });

    test("a skipped save returns none and keeps the old blob", async () => {
      await repository.save(makeSession("synthetic-token-old"), yes);
      const result = await repository.save(makeSession(), no);
      expect(result.previous).toBeNull();
      expect(blob()).toContain("synthetic-token-old");
    });

    test("clear returns what it removed", async () => {
      await repository.save(makeSession(), yes);
      const { previous, cleared } = await repository.clear();
      expect(cleared).toBe(true);
      expect(previous?.token.equals(new AccessToken(TOKEN))).toBe(true);
      expect(await repository.clear()).toEqual({
        previous: null,
        cleared: true,
      });
    });

    test("a failed save still returns the replaced session: the old blob may be gone", async () => {
      await repository.save(makeSession("synthetic-token-old"), yes);
      // A store that removes the old blob and then fails the write: a store that keeps nothing, a key fault on seal,
      // or a new key whose write failed after the leftover was removed.
      const removingThenFailing = new SessionRepository(
        {
          load: (k) => store.load(k),
          save: async (k) => {
            await store.clear(k);
            return { kind: "failure" };
          },
          clear: (k) => store.clear(k),
        },
        server,
      );
      const result = await removingThenFailing.save(makeSession(), yes);
      expect(result.outcome).toBe("notSaved");
      expect(
        result.previous?.token.equals(new AccessToken("synthetic-token-old")),
      ).toBe(true);
    });

    test("a failed save over the same token returns none", async () => {
      await repository.save(makeSession(), yes);
      store.failSave = true;
      const result = await repository.save(makeSession(), yes);
      expect(result).toEqual({
        outcome: "notSaved",
        previous: null,
        removalFailed: false,
      });
    });

    test("a failed save over another token's blob removes that blob and returns it", async () => {
      await repository.save(makeSession("synthetic-token-old"), yes);
      store.failSave = true;
      const result = await repository.save(makeSession(), yes);
      expect(result.outcome).toBe("notSaved");
      expect(
        result.previous?.token.equals(new AccessToken("synthetic-token-old")),
      ).toBe(true);
      expect(result.removalFailed).toBe(false);
      expect(store.snapshot().has(KEY)).toBe(false);
    });

    test("a failed save after a failed read, with nothing known, removes the unknown blob", async () => {
      await repository.save(makeSession("synthetic-token-old"), yes);
      const fresh = new SessionRepository(store, server);
      store.failLoad = true;
      store.failSave = true;
      const result = await fresh.save(makeSession(), yes);
      expect(result.outcome).toBe("notSaved");
      expect(result.previous).toBeNull();
      expect(result.removalFailed).toBe(false);
      expect(store.snapshot().has(KEY)).toBe(false);
    });

    test("a failed save over the same token leaves the blob: it is this session", async () => {
      await repository.save(makeSession(), yes);
      store.failSave = true;
      await repository.save(makeSession(), yes);
      expect(store.snapshot().has(KEY)).toBe(true);
    });

    test("a failed save after a failed read keeps a blob of the same token when the session is known", async () => {
      await repository.save(makeSession(), yes);
      store.failLoad = true;
      store.failSave = true;
      const result = await repository.save(makeSession(), yes);
      expect(result.outcome).toBe("notSaved");
      expect(result.previous).toBeNull();
      expect(result.removalFailed).toBe(false);
      expect(store.snapshot().has(KEY)).toBe(true);
    });

    test("a removal that fails is reported, and the replaced session still returned", async () => {
      await repository.save(makeSession("synthetic-token-old"), yes);
      const stuck = new SessionRepository(
        {
          load: (k) => store.load(k),
          save: async () => ({ kind: "failure" }),
          clear: async () => ({ kind: "failure" }),
        },
        server,
      );
      const notSaved = await stuck.save(makeSession(), yes);
      expect(notSaved.removalFailed).toBe(true);
      expect(notSaved.previous).not.toBeNull();
      const http = serverAddress("Http", "media.example", 8096);
      const skipped = await stuck.save(makeSession(TOKEN, http), yes);
      expect(skipped.removalFailed).toBe(true);
      expect(skipped.previous).not.toBeNull();
    });

    test("a clear whose read fails (a key fault already removed the blob) returns the last session it wrote", async () => {
      await repository.save(makeSession(), yes);
      store.failLoad = true;
      const { previous, cleared } = await repository.clear();
      expect(cleared).toBe(true);
      expect(previous?.token.equals(new AccessToken(TOKEN))).toBe(true);
    });

    test("a clear whose read fails and that knows nothing wipes the record but reports itself incomplete, once", async () => {
      await repository.save(makeSession(), yes);
      const fresh = new SessionRepository(store, server);
      // Never read here, and the store cannot open what it holds: the record is wiped, and nothing could be revoked.
      store.failLoad = true;
      const first = await fresh.clear();
      expect(first.previous).toBeNull();
      expect(first.cleared).toBe(false);
      expect(store.snapshot().has(KEY)).toBe(false);
      store.failLoad = false;
      expect(await fresh.clear()).toEqual({ previous: null, cleared: true });
    });

    test("a clear whose read fails but that knows the session is complete: it is revoked from what is known", async () => {
      await repository.save(makeSession(), yes);
      store.failLoad = true;
      const result = await repository.clear();
      expect(result.cleared).toBe(true);
      expect(result.previous).not.toBeNull();
    });

    test("a clear whose read fails returns the session the restore loaded", async () => {
      await repository.save(makeSession(), yes);
      const fresh = new SessionRepository(store, server);
      server.resumeResult = failure(error("Timeout"));
      await fresh.restore(yes);
      store.failLoad = true;
      const { previous } = await fresh.clear();
      expect(previous?.token.equals(new AccessToken(TOKEN))).toBe(true);
    });

    test("after a clear nothing is known any more", async () => {
      await repository.save(makeSession(), yes);
      await repository.clear();
      store.failLoad = true;
      expect((await repository.clear()).previous).toBeNull();
    });

    test("a clear whose store fails says so", async () => {
      await repository.save(makeSession(), yes);
      const failing = new SessionRepository(
        {
          load: (k) => store.load(k),
          save: (k, v) => store.save(k, v),
          clear: async () => ({ kind: "failure" }),
        },
        server,
      );
      expect((await failing.clear()).cleared).toBe(false);
    });
  });
});
