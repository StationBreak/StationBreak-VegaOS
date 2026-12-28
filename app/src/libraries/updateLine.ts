import type { MediaServerError } from "@stationbreak/core";
import { formatClock } from "../guide/guideDetails";

// What the Settings sheet's Update library row says how it stands (Fire: feature/guide strings `guide_sync_*` at 94c4c413). Fixed words and one
// time only: nothing from the server, no address, no cause. Vega's update is a rebuild of the lineup from the server for the stored choice,
// so a failure always leaves the lineup that was playing, which is the Fire's "Nothing changed.".

/** Why an update did not finish: the listing's or the build's error, what `nothingBuilt` says, or a throw. */
type UpdateWhy = MediaServerError | "noneListed" | "selectionGone" | null;

// Fire's classification (`MediaServerError.toSyncFailure`, data/library FirstSyncEngine.kt at 94c4c413): a refused sign-in, the network kinds, and
// everything else (forbidden, not found, an unsupported version, ...) as "the server had a problem".
const SESSION = new Set<string>([
  "SessionExpired",
  "ServerMismatch",
  "HttpUnauthorized",
]);
const NETWORK = new Set<string>([
  "DnsFailure",
  "ConnectionRefused",
  "NetworkUnreachable",
  "Timeout",
  "TlsUntrusted",
  "TlsHostnameMismatch",
  "TlsCertificateExpired",
  "TlsCertificateNotYetValid",
  "TlsCertificateChanged",
  "TlsHandshakeFailed",
  "NotTls",
]);

/** An error about the session or the connection, not about the one thing asked for (Fire `toSyncFailure`). */
export function stopsSync(kind: string): boolean {
  return SESSION.has(kind) || NETWORK.has(kind);
}

export function updateFailedLine(why: UpdateWhy): string {
  // An empty listing is not believed (Fire `SyncFailure.Suspect`).
  if (why === "noneListed") {
    return "The server sent something StationBreak couldn’t read. Nothing changed.";
  }
  if (why === "selectionGone") {
    return "This TV’s libraries are gone from the server. Choose them in Libraries. Nothing changed.";
  }
  if (why !== null && SESSION.has(why.kind)) {
    return "Sign-in expired. Nothing changed.";
  }
  if (why !== null && NETWORK.has(why.kind)) {
    return "Couldn’t reach the server. Nothing changed.";
  }
  return "The server had a problem. Nothing changed.";
}

/** The line while an update runs (Fire `guide_sync_running`). */
export const UPDATING_LINE = "Updating…";

/** The line after a finished update (Fire `guide_sync_done`). */
export const updatedLine = (atMs: number): string =>
  `Updated at ${formatClock(atMs)}`;
