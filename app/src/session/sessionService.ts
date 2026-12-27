/* global TextEncoder */
import { trace } from "../debugTrace";
import {
  checkCleartext,
  cleartextAcknowledgement,
  serverAddressBaseUrl,
  serverAddressDisplayText,
  serverAddressesEqual,
  signInRequest,
  type MediaServer,
  type MediaServerError,
  type MediaServerErrorKind,
  type ServerAddress,
  type Session,
  type SessionRepository,
  type StoredSession,
  bindsTo,
} from "@stationbreak/core";
import {
  candidateAt,
  parseAddress,
  type SignInKind,
} from "@stationbreak/jellyfin";
import type { CookieJar } from "./cookieJar";
import { errorText } from "./errorText";
import type { ServerSetting } from "../storage/serverSetting";
import { revokeStoredSession } from "./revokeStored";
import type { SessionHolder } from "./sessionHolder";

/**
 * How a sign-out ended. The local token is always deleted if the store can; `incomplete` means the store could not clear,
 * the held session's server revoke failed or went unanswered, or a leftover could not be read. It never means the token
 * is still held here.
 */
export type SignOutResult = "complete" | "incomplete";

/**
 * What a launch's restore found (the Fire app's `RestoreOutcome`, `LaunchRouter`): the stored session is `held`; there was
 * none (`signedOut`); the server `refused` it (the record is gone, the sign-in screen says why); or the server could not be
 * asked (`unavailable`: the record is KEPT, the launch screen offers Retry). The restore deadline is `unavailable`.
 * `signedOut` also means "superseded or closed": a sign-in, demo data, sign-out or close came first, or the held session
 * could not be held. The two results that lead to sign-in carry `address`, the stored server address for its field
 * (`storedAddress`; null when none).
 */
export type RestoreResult =
  | { readonly kind: "held" }
  | { readonly kind: "signedOut"; readonly address: string | null }
  | {
      readonly kind: "refused";
      readonly error: MediaServerError;
      readonly address: string | null;
    }
  | { readonly kind: "unavailable"; readonly error: MediaServerError };

type WithoutAddress<T> = T extends { readonly address: string | null }
  ? Omit<T, "address">
  : T;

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

/** The client's `forget`: drop a token's binding without telling the server (a restore the app did not hold). */
export interface SessionBindings {
  forget(session: Session): void;
}

/**
 * The longest a launch waits for a stored session to be confirmed before it shows sign-in. A placeholder until the
 * device check measures the probe and `Users/Me` on the floor stick (docs/design/secret-store.md §7, check 9).
 */
export const RESTORE_DEADLINE_MS = 20_000;

/** What happens to a session that reached a holder too late: a fresh sign-in's is revoked, a restored one forgotten. */
type OnStale = "revoke" | "forget";

/** What the sign-in screen may offer for the address typed so far. */
export interface SignInAvailability {
  readonly password: boolean;
  readonly quickConnect: boolean;
  /** One plain line for when neither is available, else null. Fixed text: it never repeats the typed address. */
  readonly unavailableReason: string | null;
}

/** What a Test of the typed address found (`probe`). The server's own name and version only: no address, token or secret. */
export type ProbeOutcome =
  | {
      readonly ok: true;
      /** The server's own name: untrusted text for the screen only, never logged. */
      readonly name: string;
      readonly version: string;
      /** True when plain http was reached by falling back from https (the dialog has its own wording for it). */
      readonly byFallback: boolean;
      /** Present when going on needs the viewer's yes to an unencrypted connection: what the yes would be for. */
      readonly cleartext?: CleartextPending;
    }
  | { readonly ok: false; readonly error: MediaServerError };

/** What the screen shows of a Quick Connect attempt. The secret and the token are in none of these. */
export type QuickConnectView =
  | { readonly kind: "Code"; readonly code: string }
  | { readonly kind: "SignedIn" }
  | {
      readonly kind: "Ended";
      readonly message: string;
      /** Present when the attempt ended on a server error: the screen shows the Fire error table's text for it, not `message`. */
      readonly error?: MediaServerError;
      readonly needsCleartextConfirmation: boolean;
      /** Present when `needsCleartextConfirmation`: what the yes would be for. Hand it back as `cleartextConfirmation`. */
      readonly cleartext?: CleartextPending;
    };

/** A running Quick Connect attempt: `cancel` stops it at once; `finished` settles when it has ended. */
export interface QuickConnectRun {
  cancel(): void;
  readonly finished: Promise<void>;
}

/** How long a sign-in waits for the server address to be written (a convenience) before holding its session regardless. */
const REMEMBER_TIMEOUT_MS = 2_000;
/** The Fire app's Quick Connect outcome copy (`quick_connect_expired`, `quick_connect_denied`). */
const QUICK_CONNECT_EXPIRED =
  "The code ran out of time before it was approved. Choose Quick Connect to get a new one.";
const QUICK_CONNECT_DENIED =
  "The sign-in was declined on the other device. Choose Quick Connect to get a new code.";
/** Quick Connect is off and no typed sign-in is offered, or the answer came over plain http (so the text must not point to one). */
export const QUICK_CONNECT_OFF = "Quick Connect is turned off on this server.";
const ENTER_ADDRESS = "Enter the server address.";
const ENTER_ADDRESS_FIRST =
  "Enter the server address to see how you can sign in.";
const SUPERSEDED = "That sign-in was replaced by a newer one.";
const NONE_AVAILABLE =
  "This device cannot sign in to this address safely, so nothing will be sent.";

/**
 * Sign-in, restore and sign-out over the package's `MediaServer`, holding the result in a `SessionHolder` and keeping it
 * between launches through a `SessionRepository` (sealed, or not at all: issue #60, docs/design/secret-store.md §3).
 * Quick Connect runs through the package's `quickConnect` flow; whether a sign-in is allowed at all is the client's
 * answer (`signInAllowed`), so the screen offers only what the client will carry.
 */
export class SessionService {
  // Which sign-in attempt may still store its session. Starting an attempt, abandoning them or closing the service moves
  // it on, so an attempt that answers late holds nothing: its session is revoked and the holder, and with it the screen
  // and any load, are left alone.
  private attempt = 0;
  private closed = false;
  // The last Test that reached a server: what was typed, and where it landed (`rememberProbed`).
  private probed: { typed: string; address: ServerAddress } | null = null;
  // State sketch of `persisted` (the held session and whether it is stored):
  //   null                         nothing held
  //   { session, stored: pending } held; its save (or the restore's) has not settled yet
  //   { session, stored: true }    the save landed, or it came from storage: `close` keeps it for the next launch
  //   { session, stored: false }   the save failed or was skipped: `close` revokes it
  // `holdRecorded` sets it before `holder.set` and puts the prior value back when the hold fails; `signOut` and
  // `close` reset it to null.
  // The held session and whether it is stored: settled true once its save landed (or it came from storage), false when
  // the save failed or was skipped. `close` keeps a stored session for the next launch and revokes one that is not.
  private persisted: { session: Session; stored: Promise<boolean> } | null =
    null;
  private readonly restoreDeadlineMs: number;
  private readonly cookieJar: CookieJar | null;
  private readonly serverSetting: ServerSetting | null;
  private readonly libraryCache: { clear(): Promise<unknown> } | null;
  private readonly rememberTimeoutMs: number;

  constructor(
    readonly server: MediaServer & SignInPolicy & SessionBindings,
    readonly holder: SessionHolder,
    private readonly repository: SessionRepository,
    options: {
      readonly restoreDeadlineMs?: number;
      /** Emptied on every sign-out (#52): a proxy's login cookie may sit in the platform's jar. */
      readonly cookieJar?: CookieJar;
      /** Where the last signed-in server's address is kept (no secret), so sign-in opens with it filled in. */
      readonly serverSetting?: ServerSetting;
      /** The kept library snapshot, deleted on every sign-out as Fire's `AccountCache.forget` deletes the signed-out library. */
      readonly libraryCache?: { clear(): Promise<unknown> };
      /** The longest a sign-in waits for that address to be written before holding its session anyway (default 2 s). */
      readonly rememberTimeoutMs?: number;
    } = {},
  ) {
    this.serverSetting = options.serverSetting ?? null;
    this.rememberTimeoutMs = options.rememberTimeoutMs ?? REMEMBER_TIMEOUT_MS;
    this.restoreDeadlineMs = options.restoreDeadlineMs ?? RESTORE_DEADLINE_MS;
    this.cookieJar = options.cookieJar ?? null;
    this.libraryCache = options.libraryCache ?? null;
  }

  /**
   * Ends interest in every sign-in still in flight (the user took the demo data, or went back): one that answers
   * afterwards has its session revoked and never reaches the holder. The next attempt starts as normal.
   */
  abandonAttempts(): void {
    this.attempt++;
  }

  /**
   * The app is going away. Drops the held session from memory and, until `reopen`, holds no session: one obtained
   * afterwards is revoked on the server and reported as not stored. A dropped session that is stored stays, for the
   * next launch; one that is not stored (its save failed or was skipped) is revoked, once. If its save is still
   * pending, that save's outcome decides: the save's guard is false from here on, so it either landed already or is
   * skipped.
   */
  close(): void {
    this.closed = true;
    this.attempt++;
    const dropped = this.holder.clear();
    const persisted = this.persisted;
    this.persisted = null;
    if (dropped === null) return;
    const stored =
      persisted !== null && persisted.session === dropped
        ? persisted.stored
        : Promise.resolve(false);
    stored.then(
      (isStored) => {
        if (!isStored) this.revokeQuietly(dropped);
      },
      () => this.revokeQuietly(dropped),
    );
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
   * The server step's Test (the Fire app's `ServerViewModel.onTest`): asks what the typed text reaches and sends nothing but the
   * credential-free probe. It holds no session and stores nothing. Over plain http that needs the viewer's yes, the answer carries
   * the `cleartext` the yes is for; the yes itself is given back with the sign-in, bound to that address (`signIn`).
   */
  async probe(typed: string): Promise<ProbeOutcome> {
    this.probed = null;
    try {
      await this.clearJarBeforeBareProbe(typed);
      const reached = await this.server.discover(typed);
      if (reached.kind === "failure") {
        return { ok: false, error: reached.error };
      }
      const { address, server, resolvedByFallback } = reached.value;
      this.probed = { typed, address };
      return {
        ok: true,
        name: server.name,
        version: server.version.toString(),
        byFallback: resolvedByFallback,
        ...(checkCleartext(address, null) !== null
          ? { cleartext: pendingFor(address) }
          : {}),
      };
    } catch {
      // No detail: a thrown value could hold something that must not be shown.
      return { ok: false, error: { kind: "Unknown", causes: [] } };
    }
  }

  /**
   * Starts a Quick Connect sign-in: reaches the server, then shows the code, waits for approval and holds the session.
   * `onView` is called in order and never after `cancel`; a sign-in that lands after a cancel is revoked by the package.
   */
  quickConnect(
    input: {
      readonly address: string;
      /** The user's yes to a plain-http connection, as for `SignInInput.cleartextConfirmation`. Never remembered. */
      readonly cleartextConfirmation?: CleartextPending;
    },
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
      cleartext?: CleartextPending,
      error?: MediaServerError,
    ): QuickConnectView => ({
      kind: "Ended",
      message,
      ...(error === undefined ? {} : { error }),
      needsCleartextConfirmation: cleartext !== undefined,
      ...(cleartext === undefined ? {} : { cleartext }),
    });
    const run = async (): Promise<void> => {
      // Never call `onView` before the caller has the run in hand.
      await Promise.resolve();
      if (cancelled) return;
      if (input.address.trim() === "") {
        emit(ended(ENTER_ADDRESS));
        return;
      }
      await this.clearJarBeforeBareProbe(input.address);
      if (cancelled) return;
      const reached = await this.server.discover(input.address);
      if (cancelled) return;
      if (reached.kind === "failure") {
        emit(ended(errorText(reached.error), undefined, reached.error));
        return;
      }
      const { address } = reached.value;
      // Over plain http the yes counts only for the address it was given for, as for a password.
      const given = input.cleartextConfirmation;
      const needsYes = checkCleartext(address, null) !== null;
      if (
        needsYes &&
        given !== undefined &&
        !serverAddressesEqual(given.address, address)
      ) {
        const error: MediaServerError = {
          kind: "CleartextNotConfirmed",
          causes: [],
        };
        emit(ended(errorText(error), pendingFor(address), error));
        return;
      }
      const states = this.server.quickConnect(
        address,
        needsYes && given !== undefined
          ? cleartextAcknowledgement(given.address)
          : null,
      );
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
            // Before the session is held: the sign-in screen's address is read when the holder tells its subscribers.
            if (this.isCurrent(attempt))
              await this.rememberServer(state.session);
            // A cancel (or leaving the screen) during that write: the session is not held, it is signed out.
            if (cancelled) {
              this.revokeQuietly(state.session);
              return;
            }
            if (!this.store(state.session, attempt)) {
              const error: MediaServerError = { kind: "Unknown", causes: [] };
              emit(
                this.isCurrent(attempt)
                  ? ended(errorText(error), undefined, error)
                  : ended(SUPERSEDED),
              );
              return;
            }
            emit({ kind: "SignedIn" });
            return;
          case "Expired":
            emit(ended(QUICK_CONNECT_EXPIRED));
            return;
          case "Denied":
            emit(ended(QUICK_CONNECT_DENIED));
            return;
          case "Failed":
            emit(
              ended(
                // Over plain http that answer is unauthenticated: it must not steer the viewer to a password form.
                state.error.kind === "QuickConnectDisabled" &&
                  (address.scheme === "Http" ||
                    !this.server.signInAllowed(address, "password"))
                  ? QUICK_CONNECT_OFF
                  : errorText(state.error),
                state.error.kind === "CleartextNotConfirmed"
                  ? pendingFor(address)
                  : undefined,
                state.error,
              ),
            );
            return;
        }
      }
    };
    const finished = run().catch(() => {
      // No detail: a thrown value could hold something that must not be shown.
      const error: MediaServerError = { kind: "Unknown", causes: [] };
      emit(ended(errorText(error), undefined, error));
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
      await this.clearJarBeforeBareProbe(input.address);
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
      // Abandoned while the server was being reached: the password is not sent.
      if (!this.isCurrent(attempt)) return failed("Superseded", SUPERSEDED);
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
      // Before the session is held: the address is read when the holder tells its subscribers (the sign-in screen after a
      // sign-out), so it must already be there.
      if (this.isCurrent(attempt)) await this.rememberServer(signedIn.value);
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
    // Never the token the app is holding: an abandoned answer may carry the same one.
    if (this.holder.current()?.token.equals(session.token) === true) return;
    // A throw from the call itself (not only a rejected answer) is swallowed too: it must not escape a sign-out, nor
    // lead a caller to revoke twice.
    Promise.resolve()
      .then(() => this.server.revoke(session))
      .catch(() => undefined);
  }

  /**
   * Holds `session` for `attempt`: the ONE place a session reaches the holder. If that attempt is no longer the current
   * one (abandoned, replaced, signed out, or the service is closed), or the holder cannot take it, the session is
   * dropped with the holder untouched. A fresh sign-in's token is revoked then (`onStale` "revoke"): nothing may be left
   * signed in that the app does not hold. A restored one is only forgotten by the client ("forget"): its token is the
   * stored one, which stays for the next launch.
   */
  private hold(session: Session, attempt: number, onStale: OnStale): boolean {
    const stale = () => {
      if (onStale === "revoke") this.revokeQuietly(session);
      else this.forgetUnheld(session);
    };
    if (!this.isCurrent(attempt)) {
      stale();
      return false;
    }
    try {
      this.holder.set(session);
    } catch {
      stale();
      return false;
    }
    return true;
  }

  /**
   * Drops the client's binding of a restored session the app did not hold. The client binds by token, so when the held
   * session carries the same token (a second restore of the same blob that won, after a double mount) nothing is
   * dropped: that would unbind the live session. The narrow case left, a stale forget landing between the winning
   * restore's `resume` and its hold, costs one extra server check on the next token call, never a failed call.
   */
  private forgetUnheld(session: Session): void {
    const held = this.holder.current();
    if (held !== null && held.token.equals(session.token)) return;
    this.server.forget(session);
  }

  /**
   * Records whether `session` is stored BEFORE it reaches the holder, since `holder.set` tells its subscribers at once
   * and one of them may close the service; restores the previous record when the hold fails.
   */
  private holdRecorded(
    session: Session,
    attempt: number,
    onStale: OnStale,
    stored: Promise<boolean>,
  ): boolean {
    const prior = this.persisted;
    this.persisted = { session, stored };
    if (this.hold(session, attempt, onStale)) return true;
    this.persisted = prior;
    return false;
  }

  /** Holds a fresh sign-in's session for `attempt` and starts storing it. */
  private store(session: Session, attempt: number): boolean {
    let settle: (stored: boolean) => void = () => undefined;
    const stored = new Promise<boolean>((resolve) => {
      settle = resolve;
    });
    if (!this.holdRecorded(session, attempt, "revoke", stored)) return false;
    this.repository
      .save(session, () => this.holder.current() === session)
      .then(
        ({ outcome, previous, removalFailed }) => {
          trace("session:persist", outcome.toLowerCase());
          // The older blob could not be removed. Its session is revoked if its server can be reached; otherwise the
          // next launch may restore it (accepted residual, design §3).
          if (removalFailed) trace("replace:incomplete");
          // The session this one may have replaced in the store, when it had another token (another user, or a blob
          // kept from a restore that could not reach the server): nothing will restore it now, so it is signed out.
          if (previous !== null) this.revokeStored(previous);
          return outcome === "saved";
        },
        () => false,
      )
      .then(settle);
    return true;
  }

  /**
   * Restores the stored session at launch, if the server confirms it within the deadline (the Fire app's launch routing, see
   * [RestoreResult]): `held` when it is held (the holder's subscribers then start the load); `signedOut` when nothing was
   * stored, or a sign-in, demo data, sign-out or close came first; `refused` when the server refused the stored session (it
   * is cleared, and so is its proxy cookie); `unavailable` when the server could not be asked, the deadline passed, or
   * something threw (the stored session is KEPT for the next launch, and the caller offers Retry). The session's token goes
   * only where the stored session's own address and server ID say (the client's binding): never to another origin. Never
   * throws.
   */
  async restore(): Promise<RestoreResult> {
    const result = await this.restoreStored();
    if (result.kind === "held" || result.kind === "unavailable") return result;
    return { ...result, address: await this.storedAddress() };
  }

  private async restoreStored(): Promise<WithoutAddress<RestoreResult>> {
    const attempt = ++this.attempt;
    const current = () => this.isCurrent(attempt);
    const restoring = this.repository.restore(current);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<"deadline">((resolve) => {
      timer = setTimeout(() => resolve("deadline"), this.restoreDeadlineMs);
    });
    let outcome: Awaited<typeof restoring> | "deadline" | "thrown";
    try {
      outcome = await Promise.race([restoring, deadline]);
    } catch {
      outcome = "thrown";
    } finally {
      clearTimeout(timer);
    }
    if (outcome === "deadline") {
      // Too late from here on: a late answer may neither write, clear nor be held.
      if (this.attempt === attempt) this.attempt++;
      restoring.then(
        (late) => {
          if (late.kind === "Restored") this.forgetUnheld(late.session);
        },
        () => undefined,
      );
      trace("restore", "deadline");
      return { kind: "unavailable", error: { kind: "Timeout", causes: [] } };
    }
    if (outcome === "thrown") {
      trace("restore", "thrown");
      return { kind: "unavailable", error: { kind: "Unknown", causes: [] } };
    }
    trace("restore", outcome.kind.toLowerCase());
    // The server refused the stored session, so it has ended without a sign-out: its proxy cookie goes too, unless a
    // newer sign-in or sign-out already took over (its cookies are not this session's). Not waited for: the launch goes on.
    if (outcome.kind === "Rejected" && this.isCurrent(attempt)) {
      this.clearCookies().catch(() => undefined);
    }
    switch (outcome.kind) {
      case "Rejected":
        return { kind: "refused", error: outcome.error };
      case "Unavailable":
        return { kind: "unavailable", error: outcome.error };
      case "SignedOut":
        return { kind: "signedOut" };
      case "Restored": {
        // A restored session is stored: it came from the store.
        const held = this.holdRecorded(
          outcome.session,
          attempt,
          "forget",
          Promise.resolve(true),
        );
        if (!held) return { kind: "signedOut" };
        return { kind: "held" };
      }
    }
  }

  /**
   * The last signed-in server's address as text for the address field, or null. Never throws, never logged. An address that
   * was reached by the http FALLBACK of a bare host is given WITHOUT its scheme, so the fallback (and with it the cleartext
   * yes, even on a private host) is derived again when the text is probed: `http://host` typed out would drop it.
   */
  async storedAddress(): Promise<string | null> {
    const address = (await this.serverSetting?.load()) ?? null;
    if (address === null) return null;
    return serverAddressDisplayText(address);
  }

  /**
   * The server step's Continue (Fire `onContinue`): keeps the address the Test of `typed` reached, so a launch before any
   * sign-in opens on it. A stored session for another server goes too, and is signed out: the viewer has chosen the new
   * one. No sign-in attempt is superseded. Never rejects.
   */
  async rememberProbed(typed: string): Promise<void> {
    const setting = this.serverSetting;
    const found = this.probed;
    if (setting === null || found === null || found.typed !== typed) return;
    try {
      const old = await setting.load();
      await setting.save(found.address);
      if (old === null || this.holder.current() !== null) return;
      if (bindsTo(found.address, old) || bindsTo(old, found.address)) return;
      const { previous } = await this.repository.clear();
      if (previous !== null) this.revokeStored(previous);
    } catch {
      // No detail. The address is a convenience, and a refused session is refused again at the next restore.
    }
  }

  /**
   * Keeps the address `session` is for (what a probe landed on) so sign-in can open with it: no secret. Waits for the write,
   * but at most `rememberTimeoutMs`: a stalled store never keeps an accepted sign-in from being held. Never rejects.
   */
  private async rememberServer(session: Session): Promise<void> {
    const setting = this.serverSetting;
    if (setting === null) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const waited = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, this.rememberTimeoutMs);
    });
    try {
      await Promise.race([setting.save(session.address), waited]);
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Signs out a stored session the app does not hold (one a save replaced or a clear removed): the client must confirm
   * it with the server before it can send its token anywhere, then asks the server to forget it. Without waiting; if
   * the server cannot be reached the token stays valid there (the accepted residual, design §3).
   */
  private revokeStored(stored: StoredSession): void {
    revokeStoredSession(this.server, stored).catch(() => undefined);
  }

  /**
   * A bare address (no scheme typed) is probed over https and then http, and the platform's jar is sent to every port of a host whatever
   * `credentials` says (#52). So with no session held the jar is emptied first: the probe that may go out in cleartext then carries no stored
   * cookie (a proxy login). With a session held (or a typed scheme) nothing is cleared: that is not a bare-address probe of a new server.
   */
  private async clearJarBeforeBareProbe(address: string): Promise<void> {
    const parsed = parseAddress(address);
    if (parsed.kind !== "ok" || parsed.value.scheme !== null) return;
    // A held session is refused at the hold (SessionAlreadyHeld), so it never signs in; its jar is not emptied here.
    if (this.holder.current() !== null) return;
    await this.clearCookies();
  }

  /** Empties the platform's cookie jar, if one is wired. A synchronous throw becomes a rejection. */
  private clearCookies(): Promise<void> {
    return Promise.resolve().then(() => this.cookieJar?.clear());
  }

  /**
   * Signs out (design §3): moves past every attempt in flight (a restore among them), drops the held session at once,
   * then clears the stored one and revokes the dropped token side by side: the revoke does not wait for the clear, and
   * runs even if it fails. A stored session the clear removed that is not the dropped one (a restore still in flight, a
   * kept blob) is revoked too. The platform's cookie jar is emptied once the revoke has settled, held or not (a proxy
   * cookie outlives a session, and this is also what a change of server goes through). Never rejects, so a caller may leave it
   * unawaited; it resolves to how complete the sign-out was ([SignOutResult]).
   */
  signOut(): Promise<SignOutResult> {
    this.attempt++;
    const dropped = this.holder.clear();
    this.persisted = null;
    // Debug builds only: the sign-out's steps, one line each, to show where a hang stops (fixed words).
    trace("signout:step", "cleared");
    const clearing = Promise.resolve()
      .then(() => this.repository.clear())
      .then(async ({ previous, cleared }) => {
        trace("signout:step", "stored");
        // A stored session that is not the held one (a restore still in flight, a kept blob) is revoked too, and its
        // outcome counts: a token deleted with no confirmed revoke is an incomplete sign-out (decision, #262).
        const other =
          previous !== null &&
          (dropped === null || !previous.token.equals(dropped.token));
        const otherRevoked = other
          ? await revokeStoredSession(this.server, previous)
          : true;
        // Debug builds only: the stored session's own revoke has answered, so a hang there shows as the line missing.
        if (other) trace("signout:step", "other");
        return cleared && otherRevoked;
      });
    const revoking =
      dropped === null
        ? Promise.resolve(false)
        : Promise.resolve()
            .then(() => this.server.revoke(dropped))
            .then(
              (result) => {
                // Debug builds only: the revoke answered (whatever the answer was: this line does not say it worked).
                trace("signout:step", "revoke-settled");
                return result.kind === "ok";
              },
              (e: unknown) => {
                // Debug builds only: the revoke threw, so a failed revoke and one that never answered look different.
                trace("signout:step", "revoke-failed");
                throw e;
              },
            );
    // After the revoke has settled: behind a login-cookie proxy the revoke may need that cookie to get through.
    const clearCookies = (): Promise<void> =>
      this.clearCookies().finally(() => {
        trace("signout:step", "cookies");
      });
    const cookies = revoking.then(clearCookies, clearCookies);
    // Best effort and never part of the result: Fire's sign-out does not fail for a library that could not be tidied.
    const library = Promise.resolve()
      .then(() => this.libraryCache?.clear())
      .catch(() => undefined);
    return Promise.allSettled([clearing, revoking, cookies, library]).then(
      ([clear, revoke]) => {
        const cleared = clear.status === "fulfilled" && clear.value;
        // Nothing held means nothing to revoke. A held session whose revoke failed or went unanswered is incomplete even
        // though its local token is gone (decision, #262): the server may still honour the token. Best effort, not retried.
        const revoked =
          dropped === null || (revoke.status === "fulfilled" && revoke.value);
        if (cleared && revoked) return "complete";
        trace("signout:incomplete");
        return "incomplete";
      },
    );
  }
}
