// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import {
  AccessToken,
  PinHasher,
  PinKidsLock,
  clientIdentity,
  keyValueKidsLockStore,
  serverAddress,
  serverId,
  userId,
  type Session,
} from "@stationbreak/core";
import {
  JellyfinMediaServer,
  PROBE_ENDPOINT,
  type QuickConnectClock,
  type RawRequest,
  type RawResponse,
  type RawTransport,
} from "@stationbreak/jellyfin";
import {
  FakeClock,
  FakeKv,
  FakePbkdf,
} from "@stationbreak/core/src/testing/kidsLockFakes";
import { recoverPin, type PinRecovery } from "./pinRecovery";

// The recovery of a forgotten PIN (Fire `KidsPinRecoveryTest`), end to end over a synthetic Jellyfin server: a stateful stand-in that answers
// the probe, Quick Connect and logout from memory, the real client and the real PIN lock. Synthetic ids and tokens only; no real server.

const BASE = "https://media.example";
const SERVER_ID = "0123456789abcdef0123456789abcdef";
const TV_TOKEN = "synthetic-tv-token";
const APPROVER_TOKEN = "synthetic-approver-token";

interface Behaviour {
  /** Quick Connect is on at the server. */
  enabled: boolean;
  /** The poll answers "approved" on this poll (1-based); never when 0. */
  approveOnPoll: number;
  /** What the poll says when it does not approve: 200 (waiting), or 404 (the code is gone), or 401 (refused). */
  pollStatus: number;
  /** The approving user is an administrator. */
  administrator: boolean;
  /** The server answers the approval with the TV's own token. */
  tvToken: boolean;
  /** The ID the server answering at the address gives. */
  serverId: string;
}

class SyntheticJellyfin implements RawTransport {
  refusesRedirects = true;
  readonly paths: string[] = [];
  readonly loggedOut: string[] = [];
  private polls = 0;
  constructor(readonly b: Behaviour) {}

  send(request: RawRequest): Promise<RawResponse> {
    return Promise.resolve(this.answer(request));
  }
  private answer(request: RawRequest): RawResponse {
    const path = request.url.slice(BASE.length + 1).split("?")[0];
    this.paths.push(path);
    const reply = (status: number, body = ""): RawResponse => ({
      kind: "response",
      status,
      location: null,
      body,
    });
    switch (path) {
      case PROBE_ENDPOINT:
        return reply(
          200,
          JSON.stringify({
            ServerName: "Synthetic",
            Version: "12.0.0",
            Id: this.b.serverId,
            ProductName: "Jellyfin Server",
            StartupWizardCompleted: true,
          }),
        );
      case "QuickConnect/Enabled":
        return reply(200, this.b.enabled ? "true" : "false");
      case "QuickConnect/Initiate":
        return reply(
          200,
          JSON.stringify({ Secret: "synthetic-secret", Code: "246810" }),
        );
      case "QuickConnect/Connect": {
        this.polls++;
        if (this.b.approveOnPoll > 0 && this.polls >= this.b.approveOnPoll)
          return reply(200, '{"Authenticated":true}');
        return this.b.pollStatus === 200
          ? reply(200, '{"Authenticated":false}')
          : reply(this.b.pollStatus);
      }
      case "Users/AuthenticateWithQuickConnect":
        return reply(
          200,
          JSON.stringify({
            User: {
              Id: "user0002",
              Policy: { IsAdministrator: this.b.administrator },
            },
            AccessToken: this.b.tvToken ? TV_TOKEN : APPROVER_TOKEN,
            ServerId: this.b.serverId,
          }),
        );
      case "Sessions/Logout":
        this.loggedOut.push(
          /Token="?([^",]+)/.exec(
            request.headers["Authorization"] ??
              request.headers["X-Emby-Authorization"] ??
              "",
          )?.[1] ?? "?",
        );
        return reply(204);
      default:
        return reply(404);
    }
  }
}

const noWait: QuickConnectClock = {
  now: () => 0,
  sleep: () => Promise.resolve(),
};

function rig(over: Partial<Behaviour> = {}, signedIn = true) {
  const behaviour: Behaviour = {
    enabled: true,
    approveOnPoll: 2,
    pollStatus: 200,
    administrator: true,
    tvToken: false,
    serverId: SERVER_ID,
    ...over,
  };
  const t = new SyntheticJellyfin(behaviour);
  const server = new JellyfinMediaServer(
    t,
    { deviceId: () => Promise.resolve("synthetic-device") },
    clientIdentity("StationBreak", "Synthetic TV", "1.0.0"),
    {
      timeoutMs: 1000,
      quickConnectLimits: { intervalMs: 1, totalMs: 20 },
      quickConnectClock: noWait,
    },
  );
  const tv = {
    userId: userId("user0001"),
    token: new AccessToken(TV_TOKEN),
    server: { id: serverId(SERVER_ID), name: "Synthetic", version: "12.0.0" },
    address: serverAddress("Https", "media.example", 443),
    acknowledgement: null,
    isAdministrator: false,
  } as unknown as Session;
  const kv = new FakeKv();
  const lock = new PinKidsLock(
    keyValueKidsLockStore(kv),
    new FakeClock(),
    new PinHasher(new FakePbkdf()),
  );
  return { t, lock, kv, server, tv, signedIn };
}

async function recover(r: ReturnType<typeof rig>): Promise<PinRecovery[]> {
  const steps: PinRecovery[] = [];
  const done = new Promise<void>((resolve) => {
    recoverPin(
      {
        current: () => (r.signedIn ? r.tv : null),
        server: r.server,
        resetPin: () => r.lock.resetPin(),
      },
      (step) => {
        steps.push(step);
        if (step.kind !== "Code") resolve();
      },
    );
  });
  await done;
  return steps;
}

async function lockedWithPin(r: ReturnType<typeof rig>) {
  await r.lock.setPin("1234");
  await r.lock.enable();
  await r.lock.setCap("teen", "1234");
}

describe("the recovery of a forgotten PIN", () => {
  it("an administrator's approval shows the code, clears the PIN and turns the lock off, keeping the cap", async () => {
    const r = rig();
    await lockedWithPin(r);
    expect(await recover(r)).toEqual([
      { kind: "Code", code: "246810" },
      { kind: "Done" },
    ]);
    expect(r.lock.status()).toEqual({
      kind: "known",
      state: { enabled: false, cap: "teen", pinSet: false },
    });
    // The approver's own session is signed out at once, and the TV's is never touched.
    expect(r.t.loggedOut).toEqual([APPROVER_TOKEN]);
    // A new first PIN can then be chosen.
    expect(await r.lock.setPin("4321")).toEqual({ kind: "ok" });
  });

  it("an approval by a user who is not an administrator changes nothing, and signs that session out", async () => {
    const r = rig({ administrator: false });
    await lockedWithPin(r);
    expect((await recover(r)).at(-1)).toEqual({ kind: "NotAdministrator" });
    expect(r.lock.status()).toEqual({
      kind: "known",
      state: { enabled: true, cap: "teen", pinSet: true },
    });
    expect(r.t.loggedOut).toEqual([APPROVER_TOKEN]);
  });

  it("an administrator of a different server at the same address changes nothing, and that session is signed out", async () => {
    const r = rig({ serverId: "fedcba9876543210fedcba9876543210" });
    await lockedWithPin(r);
    expect((await recover(r)).at(-1)).toEqual({ kind: "Unreachable" });
    expect(r.lock.status()).toEqual({
      kind: "known",
      state: { enabled: true, cap: "teen", pinSet: true },
    });
    expect(r.t.loggedOut).toEqual([APPROVER_TOKEN]);
  });

  it("an approval that comes back with the TV's own token does not sign the TV out", async () => {
    const r = rig({ tvToken: true });
    await lockedWithPin(r);
    expect((await recover(r)).at(-1)).toEqual({ kind: "Done" });
    expect(r.t.loggedOut).toEqual([]);
  });

  it("each way it can end says so, and the PIN stays", async () => {
    const cases: [Partial<Behaviour>, PinRecovery][] = [
      [{ approveOnPoll: 0, pollStatus: 404 }, { kind: "Expired" }],
      [{ approveOnPoll: 0, pollStatus: 401 }, { kind: "Denied" }],
      [{ enabled: false }, { kind: "Disabled" }],
    ];
    for (const [over, last] of cases) {
      const r = rig(over);
      await lockedWithPin(r);
      expect((await recover(r)).at(-1)).toEqual(last);
      expect(r.lock.status()).toMatchObject({
        state: { enabled: true, pinSet: true },
      });
    }
  });

  it("a TV that is not signed in has no administrator to ask, and sends nothing", async () => {
    const r = rig({}, false);
    expect(await recover(r)).toEqual([{ kind: "NoServer" }]);
    expect(r.t.paths).toEqual([]);
  });

  it("an approval whose reset could not be written is Unavailable, and the PIN stays", async () => {
    const r = rig();
    await lockedWithPin(r);
    r.kv.failing.add("set *");
    expect((await recover(r)).at(-1)).toEqual({ kind: "Unavailable" });
    r.kv.failing.clear();
    await r.lock.load();
    expect(r.lock.status()).toMatchObject({
      state: { enabled: true, pinSet: true },
    });
  });

  it("a cancelled recovery says nothing more and clears nothing, even if the approval lands", async () => {
    const r = rig({ approveOnPoll: 1 });
    await lockedWithPin(r);
    const steps: PinRecovery[] = [];
    const run = recoverPin(
      {
        current: () => r.tv,
        server: r.server,
        resetPin: () => r.lock.resetPin(),
      },
      (s) => steps.push(s),
    );
    run.cancel();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(steps.some((s) => s.kind === "Done")).toBe(false);
    expect(r.lock.status()).toMatchObject({
      state: { enabled: true, pinSet: true },
    });
  });
});
