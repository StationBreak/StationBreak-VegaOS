/* global TextEncoder */
import { trace } from "../debugTrace";
import {
  checkCleartext,
  cleartextAcknowledgement,
  serverAddressBaseUrl,
  serverAddressesEqual,
  signInRequest,
  type MediaServer,
  type MediaServerErrorKind,
  type ServerAddress,
  type Session,
} from "@stationbreak/core";
import {
  candidateAt,
  parseAddress,
  type SignInKind,
} from "@stationbreak/jellyfin";
import { errorText } from "./errorText";
import type { SessionHolder } from "./sessionHolder";

export interface SignInInput {
  /** What the user typed: a host, `host:port` or a full address. */
  readonly address: string;
  readonly username: string;
  readonly password: string;
  /**
   * The user's yes to a plain-http connection, as the outcome of an earlier attempt handed it over (`cleartext`). It is
   * for that address only: if this attempt resolves to a different one that also needs a yes, nothing is sent and the
   * user is asked again, about the new address. Never remembered.
   */
  readonly cleartextConfirmation?: CleartextPending;
}

/**
 * The address an attempt stopped at because it is plain http, kept so the user's yes can only ever apply to it. `label`
 * is the scheme and host:port (and path) to show next to the question: the user's own input, for the screen only. It
 * is never logged.
 */
export interface CleartextPending {
  readonly address: ServerAddress;
  readonly label: string;
}

function pendingFor(address: ServerAddress): CleartextPending {
  return { address, label: serverAddressBaseUrl(address) };
}

export type SignInOutcome =
  | { readonly ok: true }
  | {
      readonly ok: false;
      /** Fixed text for the screen: never server text, an address or a secret. */
      readonly message: string;
      readonly kind: MediaServerErrorKind | "MissingInput" | "Superseded";
      /** True when going on needs the user's yes to an unencrypted connection (`cleartext`). */
      readonly needsCleartextConfirmation: boolean;
      /** Present when `needsCleartextConfirmation`: what the yes would be for. Hand it back in `cleartextConfirmation`. */
      readonly cleartext?: CleartextPending;
    };

function failed(
  kind: MediaServerErrorKind | "MissingInput" | "Superseded",
  message: string,
  cleartextAddress?: ServerAddress,
): SignInOutcome {
  const pending =
    kind === "CleartextNotConfirmed" && cleartextAddress !== undefined
      ? pendingFor(cleartextAddress)
      : undefined;
  return {
    ok: false,
    kind,
    message,
    needsCleartextConfirmation: pending !== undefined,
    ...(pending === undefined ? {} : { cleartext: pending }),
  };
}

/** What the client can say about a sign-in before it is tried: the Jellyfin package's `signInAllowed`. */
export interface SignInPolicy {
  signInAllowed(address: ServerAddress, kind: SignInKind): boolean;
}

/** What the sign-in screen may offer for the address typed so far. */
export interface SignInAvailability {
  readonly password: boolean;
  readonly quickConnect: boolean;
  /** One plain line for when neither is available, else null. Fixed text: it never repeats the typed address. */
  readonly unavailableReason: string | null;
}

/** What the screen shows of a Quick Connect attempt. The secret and the token are in none of these. */
export type QuickConnectView =
  | { readonly kind: "Code"; readonly code: string }
  | { readonly kind: "SignedIn" }
  | {
      readonly kind: "Ended";
      readonly message: string;
      readonly needsCleartextConfirmation: boolean;
    };

/** A running Quick Connect attempt: `cancel` stops it at once; `finished` settles when it has ended. */
export interface QuickConnectRun {
  cancel(): void;
  readonly finished: Promise<void>;
}

const ENTER_ADDRESS = "Enter the server address.";
const ENTER_ADDRESS_FIRST =
  "Enter the server address to see how you can sign in.";
const SUPERSEDED = "That sign-in was replaced by a newer one.";
const NONE_AVAILABLE =
  "Signing in is not available for this address yet: it waits for measurements on a real Vega stick (issue #46).";

/**
 * Sign-in and sign-out over the package's `MediaServer`, holding the result in a `SessionHolder` (in memory only, see
 * there and issue #60). Quick Connect runs through the package's `quickConnect` flow; whether a sign-in is allowed at
 * all is the client's answer (`signInAllowed`), so the screen offers only what the client will carry.
 */
export class SessionService {
  // Which sign-in attempt may still store its session. Starting an attempt, abandoning them or closing the service moves
  // it on, so an attempt that answers late holds nothing: its session is revoked and the holder, and with it the screen
  // and any load, are left alone.
  private attempt = 0;
  private closed = false;

  constructor(
    readonly server: MediaServer & SignInPolicy,
    readonly holder: SessionHolder,
  ) {}

  /**
   * Ends interest in every sign-in still in flight (the user took the demo data, or went back): one that answers
   * afterwards has its session revoked and never reaches the holder. The next attempt starts as normal.
   */
  abandonAttempts(): void {
    this.attempt++;
  }

  /**
   * The app is going away. Signs out (the held session, if any, is dropped and revoked, once) and, until `reopen`, holds
   * no session: one obtained afterwards is revoked on the server and reported as not stored.
   */
  close(): void {
    this.closed = true;
    this.attempt++;
    this.signOut();
  }

  /**
   * Takes sign-ins again after a `close` that was not the end: a component's cleanup followed by a mount (Fast Refresh,
   * StrictMode) with the same service. Attempts that began before stay ended.
   */
  reopen(): void {
    this.closed = false;
  }

  /**
   * Which sign-ins the client allows for what was typed, asked of the client and nothing sent. An address with no
   * scheme could end at `https` or at `http`, so a sign-in counts only if the client allows it at both.
   */
  availability(typed: string): SignInAvailability {
    const parsed = parseAddress(typed);
    if (parsed.kind !== "ok") {
      return {
        password: false,
        quickConnect: false,
        unavailableReason: ENTER_ADDRESS_FIRST,
      };
    }
    const candidate = parsed.value;
    const addresses = (
      candidate.scheme === null
        ? (["Https", "Http"] as const)
        : ([candidate.scheme] as const)
    ).map((scheme) => candidateAt(candidate, scheme));
    const allowed = (kind: SignInKind) =>
      addresses.every((address) => this.server.signInAllowed(address, kind));
    const password = allowed("password");
    const quickConnect = allowed("quickConnect");
    return {
      password,
      quickConnect,
      unavailableReason: password || quickConnect ? null : NONE_AVAILABLE,
    };
  }

  /**
   * Starts a Quick Connect sign-in: reaches the server, then shows the code, waits for approval and holds the session.
   * `onView` is called in order and never after `cancel`; a sign-in that lands after a cancel is revoked by the package.
   */
  quickConnect(
    input: { readonly address: string },
    onView: (view: QuickConnectView) => void,
  ): QuickConnectRun {
    const attempt = ++this.attempt;
    let cancelled = false;
    let iterator: AsyncIterator<unknown> | null = null;
    const emit = (view: QuickConnectView) => {
      if (!cancelled) onView(view);
    };
    const ended = (
      message: string,
      needsCleartextConfirmation = false,
    ): QuickConnectView => ({
      kind: "Ended",
      message,
      needsCleartextConfirmation,
    });
    const run = async (): Promise<void> => {
      // Never call `onView` before the caller has the run in hand.
      await Promise.resolve();
      if (cancelled) return;
      if (input.address.trim() === "") {
        emit(ended(ENTER_ADDRESS));
        return;
      }
      const reached = await this.server.discover(input.address);
      if (cancelled) return;
      if (reached.kind === "failure") {
        emit(ended(errorText(reached.error)));
        return;
      }
      const { address } = reached.value;
      // Quick Connect never asks for a plain-http yes: the client allows it over https only.
      const states = this.server.quickConnect(address, null);
      const flow = states[Symbol.asyncIterator]();
      iterator = flow;
      for (;;) {
        const step = await flow.next();
        if (step.done === true) return;
        const state = step.value;
        if (cancelled) {
          // The package handed a session over after the user stopped: do not drop it, sign it out.
          if (state.kind === "SignedIn") this.revokeQuietly(state.session);
          return;
        }
        switch (state.kind) {
          case "CodeIssued":
            emit({ kind: "Code", code: state.code });
            break;
          case "Waiting":
            break;
          case "SignedIn":
            if (!this.store(state.session, attempt)) {
              emit(
                ended(
                  this.isCurrent(attempt)
                    ? errorText({ kind: "Unknown", causes: [] })
                    : SUPERSEDED,
                ),
              );
              return;
            }
            emit({ kind: "SignedIn" });
            return;
          case "Expired":
            emit(ended("That code expired. Start Quick Connect again."));
            return;
          case "Denied":
            emit(ended("The server did not approve that code."));
            return;
          case "Failed":
            emit(
              ended(
                errorText(state.error),
                state.error.kind === "CleartextNotConfirmed",
              ),
            );
            return;
        }
      }
    };
    const finished = run().catch(() => {
      // No detail: a thrown value could hold something that must not be shown.
      emit(ended(errorText({ kind: "Unknown", causes: [] })));
    });
    return {
      cancel: () => {
        cancelled = true;
        Promise.resolve(iterator?.return?.(undefined)).catch(() => undefined);
      },
      finished,
    };
  }

  async signIn(input: SignInInput): Promise<SignInOutcome> {
    if (input.address.trim() === "" || input.username.trim() === "") {
      return failed(
        "MissingInput",
        "Enter the server address and the user name.",
      );
    }
    const attempt = ++this.attempt;
    // The password is a byte array the client zero-fills when the call ends, whatever the outcome.
    const password = new TextEncoder().encode(input.password);
    try {
      const reached = await this.server.discover(input.address);
      trace(
        "signin:discover",
        reached.kind === "failure" ? reached.error.kind.toLowerCase() : "ok",
      );
      if (reached.kind === "failure") {
        return failed(reached.error.kind, errorText(reached.error));
      }
      const { address } = reached.value;
      // The yes counts only for the address it was given for. A different address that needs a yes is asked about anew.
      const given = input.cleartextConfirmation;
      const needsYes = checkCleartext(address, null) !== null;
      trace(
        "signin:cleartext",
        needsYes ? (given !== undefined ? "yes-given" : "yes-needed") : "none",
      );
      if (
        needsYes &&
        given !== undefined &&
        !serverAddressesEqual(given.address, address)
      ) {
        return failed(
          "CleartextNotConfirmed",
          errorText({ kind: "CleartextNotConfirmed", causes: [] }),
          address,
        );
      }
      const signedIn = await this.server.signIn(
        signInRequest(
          address,
          input.username,
          password,
          needsYes && given !== undefined
            ? cleartextAcknowledgement(given.address)
            : null,
        ),
      );
      trace(
        "signin:call",
        signedIn.kind === "failure" ? signedIn.error.kind.toLowerCase() : "ok",
      );
      if (signedIn.kind === "failure") {
        return failed(signedIn.error.kind, errorText(signedIn.error), address);
      }
      if (!this.store(signedIn.value, attempt)) {
        trace("signin:store", "refused");
        return this.isCurrent(attempt)
          ? failed("Unknown", errorText({ kind: "Unknown", causes: [] }))
          : failed("Superseded", SUPERSEDED);
      }
      return { ok: true };
    } catch (thrown) {
      // The package does not throw for server problems; if something does, say nothing about it. A debug trace names
      // only the error's class (a fixed word such as "typeerror"), never its message.
      trace(
        "signin:thrown",
        thrown instanceof Error ? thrown.name.toLowerCase() : typeof thrown,
      );
      return failed("Unknown", errorText({ kind: "Unknown", causes: [] }));
    } finally {
      password.fill(0);
    }
  }

  private isCurrent(attempt: number): boolean {
    return !this.closed && attempt === this.attempt;
  }

  private revokeQuietly(session: Session): void {
    // A throw from the call itself (not only a rejected answer) is swallowed too: it must not escape a sign-out, nor
    // lead a caller to revoke twice.
    Promise.resolve()
      .then(() => this.server.revoke(session))
      .catch(() => undefined);
  }

  /**
   * Holds `session` for `attempt`. If that attempt is no longer the current one (abandoned, replaced, or the service is
   * closed), or the holder cannot hold it, the token just issued is revoked on the server, once and without waiting,
   * and dropped, with the holder untouched: nothing may be left signed in that the app does not hold.
   */
  private store(session: Session, attempt: number): boolean {
    if (!this.isCurrent(attempt)) {
      this.revokeQuietly(session);
      return false;
    }
    try {
      this.holder.set(session);
      return true;
    } catch {
      this.revokeQuietly(session);
      return false;
    }
  }

  /**
   * Drops the session now, then asks the server to forget the token, once and without waiting. The answer is ignored:
   * the app no longer holds the token either way.
   */
  signOut(): void {
    const session = this.holder.current();
    this.holder.clear();
    if (session !== null) {
      this.revokeQuietly(session);
    }
  }
}
