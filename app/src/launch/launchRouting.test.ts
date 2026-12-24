// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The launch routing's pure part: every event from every kind of screen. Synthetic data only.

import type { MediaServerError } from "@stationbreak/core";
import type { LineupResult } from "../data";
import type { RestoreResult } from "../session/sessionService";
import { refusalText, sessionLost } from "../session/errorText";
import {
  routeLaunch,
  RESTORING,
  type LaunchEvent,
  type Screen,
} from "./launchRouting";

const expired: MediaServerError = { kind: "SessionExpired", causes: [] };
const mismatch: MediaServerError = { kind: "ServerMismatch", causes: [] };
const timeout: MediaServerError = { kind: "Timeout", causes: [] };
const run = { source: "server" } as unknown as LineupResult;

// One screen of every kind (and the views of the channels screen).
const SCREENS: readonly (readonly [string, Screen])[] = [
  ["restoring", RESTORING],
  ["signin", { kind: "signin" }],
  ["libraries", { kind: "libraries" }],
  ["signedIn", { kind: "signedIn" }],
  ["selectionGone", { kind: "selectionGone", noneListed: false }],
  ["selectionGone, none listed", { kind: "selectionGone", noneListed: true }],
  ["selectionUnreadable", { kind: "selectionUnreadable" }],
  ["unavailable", { kind: "unavailable", error: timeout }],
  ["loading", { kind: "loading", progress: null }],
  ["cheer", { kind: "cheer", then: { kind: "signin" } }],
  ["live", { kind: "channels", run, view: "live" }],
  ["manage", { kind: "channels", run, view: "manage" }],
  ["results", { kind: "channels", run, view: "results" }],
  ["libraries panel", { kind: "channels", run, view: "libraries" }],
  ["failed", { kind: "failed", message: "x", source: "server" }],
];
const NOT_RESTORING = SCREENS.filter(([, screen]) => screen !== RESTORING);

const restored = (
  result: Exclude<RestoreResult, { kind: "held" }>,
): LaunchEvent => ({ kind: "restored", result });

describe("a restore that settled", () => {
  it("signed out: sign-in, with no notice", () => {
    expect(
      routeLaunch(RESTORING, restored({ kind: "signedOut", address: null })),
    ).toEqual({ screen: { kind: "signin" } });
  });

  it.each([expired, mismatch])(
    "refused (%j): sign-in, with the one line why",
    (error) => {
      expect(
        routeLaunch(
          RESTORING,
          restored({ kind: "refused", error, address: "a" }),
        ),
      ).toEqual({
        screen: { kind: "signin" },
        notice: refusalText(error),
      });
    },
  );

  it("unavailable: the unavailable screen, with the error", () => {
    expect(
      routeLaunch(RESTORING, restored({ kind: "unavailable", error: timeout })),
    ).toEqual({ screen: { kind: "unavailable", error: timeout } });
  });

  it.each(NOT_RESTORING)(
    "changes nothing when the screen has moved on (%s)",
    (_name, screen) => {
      for (const result of [
        { kind: "signedOut", address: null },
        { kind: "refused", error: expired, address: null },
        { kind: "unavailable", error: timeout },
      ] as const) {
        expect(routeLaunch(screen, restored(result))).toEqual({});
      }
    },
  );

  it("a restore that rejected: sign-in, but only from the checking screen", () => {
    expect(routeLaunch(RESTORING, { kind: "restoreFailed" })).toEqual({
      screen: { kind: "signin" },
    });
    for (const [, screen] of NOT_RESTORING) {
      expect(routeLaunch(screen, { kind: "restoreFailed" })).toEqual({});
    }
  });
});

describe("the stored library choice of the held session", () => {
  const ids = new Set(["a".repeat(32)]);

  it("chosen: the lineup is built from the ids, the screen is left alone", () => {
    const step = routeLaunch(RESTORING, {
      kind: "selectionRead",
      stored: { kind: "chosen", ids },
    });
    expect(step).toEqual({ begin: ids });
    expect(step.begin).toBe(ids);
  });

  it("unreadable: the card that reads it again, never the picker", () => {
    expect(
      routeLaunch(RESTORING, {
        kind: "selectionRead",
        stored: { kind: "unreadable" },
      }),
    ).toEqual({ screen: { kind: "selectionUnreadable" } });
  });

  it.each(["none", "noStore"] as const)("%s: the picker", (kind) => {
    expect(
      routeLaunch(RESTORING, { kind: "selectionRead", stored: { kind } }),
    ).toEqual({ screen: { kind: "libraries" } });
  });

  it.each(SCREENS)(
    "is read the same from every screen (%s)",
    (_name, screen) => {
      expect(
        routeLaunch(screen, {
          kind: "selectionRead",
          stored: { kind: "none" },
        }),
      ).toEqual({ screen: { kind: "libraries" } });
    },
  );
});

describe("a refused session", () => {
  it.each(SCREENS)(
    "signs out to sign-in with the line, from %s",
    (_name, screen) => {
      for (const error of [expired, mismatch]) {
        expect(routeLaunch(screen, { kind: "sessionLost", error })).toEqual({
          screen: { kind: "signin" },
          notice: refusalText(error),
        });
      }
    },
  );

  it("is only a session or server error", () => {
    expect(sessionLost(expired)).toBe(true);
    expect(sessionLost(mismatch)).toBe(true);
    expect(sessionLost(timeout)).toBe(false);
    expect(sessionLost({ kind: "HttpUnauthorized", causes: [] })).toBe(false);
  });
});

describe("the holder cleared, and Change server", () => {
  // Fire: a session ending under its live route goes to the launch route (sign-in), elsewhere the server step.
  it.each(SCREENS)("a cleared holder, from %s", (_name, screen) => {
    expect(routeLaunch(screen, { kind: "cleared" })).toEqual({
      screen: {
        kind: "signin",
        start: screen.kind === "channels" ? "launch" : "serverScreen",
      },
    });
  });

  it.each(SCREENS)(
    "Change server opens the server step and clears the notice, from %s",
    (_name, screen) => {
      expect(routeLaunch(screen, { kind: "changeServer" })).toEqual({
        screen: { kind: "signin", start: "serverScreen" },
        notice: null,
      });
    },
  );
});
