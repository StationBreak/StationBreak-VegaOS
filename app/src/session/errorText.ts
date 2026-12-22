import type {
  MediaServerError,
  MediaServerErrorKind,
} from "@stationbreak/core";

// What the user reads for each kind of `MediaServerError` (the closed set the package's error mapper produces). Fixed
// text only: the error carries no server text, address or token, and neither does this. The table is a `Record` over
// every kind, so a new kind is a compile error here rather than a blank line on the TV.

const TEXT: Record<MediaServerErrorKind, string> = {
  DnsFailure: "That server name was not found. Check the address.",
  ConnectionRefused:
    "The server did not answer. Check the address and the port, and that the server is running.",
  NetworkUnreachable: "The server could not be reached from this network.",
  Timeout: "The server took too long to answer.",
  TlsUntrusted: "The server's security certificate is not trusted.",
  TlsHostnameMismatch:
    "The server's security certificate is for a different name.",
  TlsCertificateExpired: "The server's security certificate has expired.",
  TlsCertificateNotYetValid:
    "The server's security certificate is not valid yet. Check this TV's date and time.",
  TlsCertificateChanged: "The server's security certificate has changed.",
  TlsHandshakeFailed: "A secure connection to the server could not be made.",
  NotTls: "That port does not use a secure connection.",
  HttpUnauthorized: "The user name or password was not accepted.",
  HttpForbidden: "This user is not allowed to do that.",
  NotJellyfin: "That does not look like a Jellyfin server.",
  UnsupportedVersion: "This app needs Jellyfin 12 or newer.",
  ServerNotSetUp: "That server has not finished its setup.",
  Redirected:
    "The server sent this app somewhere else, so it stopped. Enter the server's final address.",
  TransportUnsafe:
    "This device cannot sign in to this address safely. Nothing was sent.",
  CleartextNotConfirmed:
    "This server does not use encryption, so what you send would travel unprotected. Choose the button without encryption to go on, or enter an https address.",
  SessionExpired: "Your session has ended. Sign in again.",
  ServerMismatch: "That is not the server this session was made for.",
  QuickConnectDisabled:
    "Quick Connect is turned off on this server. Sign in with your username and password instead.",
  ServerError: "The server had a problem. Try again in a moment.",
  InvalidAddress: "That is not a valid server address.",
  NotFound: "The server does not have what was asked for.",
  Unknown: "Something went wrong. Try again.",
};

export function errorText(error: MediaServerError): string {
  return TEXT[error.kind];
}

/**
 * The one line shown on the sign-in screen when the stored session was refused at launch. The Fire app's words
 * (`error_session_expired_message`, `error_server_mismatch_message`); any other error uses the table above.
 */
export function refusalText(error: MediaServerError): string {
  switch (error.kind) {
    case "SessionExpired":
      return "The server no longer accepts this sign-in.";
    case "ServerMismatch":
      return "The server at this address is not the one you signed in to before.";
    default:
      return errorText(error);
  }
}

/**
 * A listing or load error that means the held session is no good any more (the Fire app's `sessions.onServerError`): the caller
 * signs out, and `refusalText` says why on the sign-in screen. The one rule for the first-run picker, Settings, Libraries and loads.
 */
export function sessionLost(error: MediaServerError): boolean {
  return error.kind === "SessionExpired" || error.kind === "ServerMismatch";
}
