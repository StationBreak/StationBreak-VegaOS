import { serverAddress } from "@stationbreak/core";
import type {
  CleartextPending,
  SignInOutcome,
} from "../session/sessionService";
import {
  confirmationToSend,
  needsPasswordAgain,
  NOT_KEPT,
  notKeptLine,
  passwordFormShown,
  settle,
} from "./attempt";

const PENDING: CleartextPending = {
  address: serverAddress("Http", "media.example", 8096),
  label: "http://media.example:8096",
};
const ASKS_YES: SignInOutcome = {
  ok: false,
  kind: "CleartextNotConfirmed",
  message: "Not encrypted.",
  needsCleartextConfirmation: true,
  cleartext: PENDING,
};
const WRONG: SignInOutcome = {
  ok: false,
  kind: "HttpUnauthorized",
  message: "The user name or password was not accepted.",
  needsCleartextConfirmation: false,
};

describe("a plain-http yes is bound to the address text it was asked about", () => {
  it("is sent only when the address is exactly the one asked about", () => {
    const pending = settle(
      "http://media.example:8096",
      "http://media.example:8096",
      ASKS_YES,
    ).pending;
    expect(confirmationToSend("http://media.example:8096", pending)).toBe(
      PENDING,
    );
    expect(
      confirmationToSend("http://media.example:8097", pending),
    ).toBeUndefined();
    expect(
      confirmationToSend("http://media.example:8096 ", pending),
    ).toBeUndefined();
    expect(confirmationToSend("", pending)).toBeUndefined();
    expect(
      confirmationToSend("http://media.example:8096", null),
    ).toBeUndefined();
  });

  it("a late reply for text that was edited since arms nothing", () => {
    const settled = settle(
      "http://media.example:8096",
      "http://other.example:8096",
      ASKS_YES,
    );
    expect(settled.pending).toBeNull();
  });
});

describe("the password is never kept in what the screen holds after an attempt", () => {
  const typed = "http://media.example:8096";
  it("no outcome carries one, so the screen has nothing to keep", () => {
    for (const outcome of [{ ok: true } as const, WRONG, ASKS_YES, null]) {
      expect(Object.keys(settle(typed, typed, outcome)).sort()).toEqual([
        "error",
        "pending",
      ]);
    }
  });

  it("a pending yes is armed with the question, and the password has to be typed again", () => {
    const settled = settle(typed, typed, ASKS_YES);
    expect(settled).toMatchObject({ error: "Not encrypted." });
    const yes = confirmationToSend(typed, settled.pending);
    expect(yes).toBe(PENDING);
    expect(needsPasswordAgain(yes, "")).toBe(true);
    expect(needsPasswordAgain(yes, "typed again")).toBe(false);
  });

  it("with no yes pending an empty password is the server's to refuse, not ours", () => {
    expect(needsPasswordAgain(undefined, "")).toBe(false);
  });

  it("success, refusal and a thrown call arm nothing, and a refusal after the yes drops the yes", () => {
    expect(settle(typed, typed, { ok: true }).pending).toBeNull();
    expect(settle(typed, typed, WRONG).pending).toBeNull();
    const threw = settle(typed, typed, null);
    expect(threw.pending).toBeNull();
    expect(threw.error).toMatch(/^[A-Z].*\.$/);
  });
});

describe("passwordFormShown: Quick Connect is primary, the typed form is the fallback", () => {
  const base = {
    passwordAvailable: true,
    quickConnectAvailable: true,
    asked: false,
    quickConnectDisabled: false,
  };

  it("is folded away while Quick Connect is offered and nothing asked for it", () => {
    expect(passwordFormShown(base)).toBe(false);
  });

  it("opens when the viewer asks", () => {
    expect(passwordFormShown({ ...base, asked: true })).toBe(true);
  });

  it("opens by itself when Quick Connect is not offered for the address, or the server has it switched off", () => {
    expect(passwordFormShown({ ...base, quickConnectAvailable: false })).toBe(
      true,
    );
    expect(passwordFormShown({ ...base, quickConnectDisabled: true })).toBe(
      true,
    );
  });

  it("is never shown when the client does not allow a password sign-in, whatever else is true", () => {
    for (const asked of [false, true]) {
      for (const quickConnectAvailable of [false, true]) {
        for (const quickConnectDisabled of [false, true]) {
          expect(
            passwordFormShown({
              passwordAvailable: false,
              quickConnectAvailable,
              asked,
              quickConnectDisabled,
            }),
          ).toBe(false);
        }
      }
    }
  });
});

describe("notKeptLine", () => {
  const at = (
    host: string,
    viaFallback = false,
    scheme: "Http" | "Https" = "Http",
  ) => {
    const address = serverAddress(scheme, host, 8096, "", viaFallback);
    return { address, label: `x://${host}` } as CleartextPending;
  };

  it("is on the question for a public http host and for a bare host tried over http (the sign-in is not stored)", () => {
    expect(notKeptLine(at("media.example"))).toBe(NOT_KEPT);
    expect(notKeptLine(at("192.168.1.20", true))).toBe(NOT_KEPT);
    expect(notKeptLine(at("nas", true))).toBe(NOT_KEPT);
  });

  it("is absent where there is no question, and where the address is stored", () => {
    // No pending yes: https, or a private http address typed with its scheme, never asks.
    expect(notKeptLine(undefined)).toBeNull();
    // Guard tests: the service never asks for a yes on a kept address today. Were one ever asked, the line must not appear.
    expect(notKeptLine(at("192.168.1.20"))).toBeNull();
    expect(notKeptLine(at("media.example", false, "Https"))).toBeNull();
  });

  it("is short enough for one line of the prompt", () => {
    expect(NOT_KEPT.length).toBeLessThan(80);
  });
});
