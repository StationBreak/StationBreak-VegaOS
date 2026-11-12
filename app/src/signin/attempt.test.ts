import { serverAddress } from "@stationbreak/core";
import type {
  CleartextPending,
  SignInOutcome,
} from "../session/sessionService";
import { confirmationToSend, settle } from "./attempt";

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
    expect(settled.clearPassword).toBe(true);
  });
});

describe("the password is dropped on every outcome but a pending yes", () => {
  const typed = "http://media.example:8096";
  it("success, refusal and a thrown call clear it", () => {
    expect(settle(typed, typed, { ok: true }).clearPassword).toBe(true);
    expect(settle(typed, typed, WRONG)).toMatchObject({
      clearPassword: true,
      pending: null,
    });
    const threw = settle(typed, typed, null);
    expect(threw).toMatchObject({ clearPassword: true, pending: null });
    expect(threw.error).toMatch(/^[A-Z].*\.$/);
  });

  it("a pending yes keeps it, so the next press can send it", () => {
    expect(settle(typed, typed, ASKS_YES)).toMatchObject({
      clearPassword: false,
      error: "Not encrypted.",
    });
  });

  it("a refusal after the yes drops the yes as well", () => {
    expect(settle(typed, typed, WRONG).pending).toBeNull();
  });
});
