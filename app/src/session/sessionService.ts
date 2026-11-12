/* global TextEncoder */
import {
  cleartextAcknowledgement,
  signInRequest,
  type MediaServer,
  type MediaServerErrorKind,
} from "@stationbreak/core";
import { errorText } from "./errorText";
import type { SessionHolder } from "./sessionHolder";

export interface SignInInput {
  /** What the user typed: a host, `host:port` or a full address. */
  readonly address: string;
  readonly username: string;
  readonly password: string;
  /**
   * The user has been told the server is reached without encryption and chose to go on. It applies to the one address
   * this attempt resolves to, and is never remembered.
   */
  readonly confirmCleartext?: boolean;
}

export type SignInOutcome =
  | { readonly ok: true }
  | {
      readonly ok: false;
      /** Fixed text for the screen: never server text, an address or a secret. */
      readonly message: string;
      readonly kind: MediaServerErrorKind | "MissingInput";
      /** True when going on needs the user's yes to an unencrypted connection (`confirmCleartext`). */
      readonly needsCleartextConfirmation: boolean;
    };

function failed(
  kind: MediaServerErrorKind | "MissingInput",
  message: string,
): SignInOutcome {
  return {
    ok: false,
    kind,
    message,
    needsCleartextConfirmation: kind === "CleartextNotConfirmed",
  };
}

/**
 * Sign-in and sign-out over the package's `MediaServer`, holding the result in a `SessionHolder` (in memory only, see
 * there and issue #60).
 *
 * TODO(#8): Quick Connect. The package has `MediaServer.quickConnect(address)` (an async iterable of code, waiting and
 * signed-in states); it is left out of this slice because the sign-in screen has no code display yet, and because on
 * Vega its body-secret call is refused until `allowBodySecretOverHttpsOnly` is turned on for a transport shown to
 * strip `Authorization` on a stick (issue #46).
 */
export class SessionService {
  constructor(
    readonly server: MediaServer,
    readonly holder: SessionHolder,
  ) {}

  async signIn(input: SignInInput): Promise<SignInOutcome> {
    if (input.address.trim() === "" || input.username.trim() === "") {
      return failed(
        "MissingInput",
        "Enter the server address and the user name.",
      );
    }
    // The password is a byte array the client zero-fills when the call ends, whatever the outcome.
    const password = new TextEncoder().encode(input.password);
    try {
      const reached = await this.server.discover(input.address);
      if (reached.kind === "failure") {
        return failed(reached.error.kind, errorText(reached.error));
      }
      const { address } = reached.value;
      const signedIn = await this.server.signIn(
        signInRequest(
          address,
          input.username,
          password,
          input.confirmCleartext === true
            ? cleartextAcknowledgement(address)
            : null,
        ),
      );
      if (signedIn.kind === "failure") {
        return failed(signedIn.error.kind, errorText(signedIn.error));
      }
      this.holder.set(signedIn.value);
      return { ok: true };
    } catch {
      // The package does not throw for server problems; if something does, say nothing about it.
      return failed("Unknown", errorText({ kind: "Unknown", causes: [] }));
    } finally {
      password.fill(0);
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
      this.server.revoke(session).catch(() => undefined);
    }
  }
}
