import type { MediaServerError } from "@stationbreak/core";
import { formatClock } from "../guide/guideDetails";

// What the Settings sheet's Update library row says how it stands (Fire: feature/guide strings `guide_sync_*` at 94c4c413). Fixed words and one
// time only: nothing from the server, no address, no cause. Vega's update is a rebuild of the lineup from the server for the stored choice,
// so a failure always leaves the lineup that was playing, which is the Fire's "Nothing changed.".

/** Why an update did not finish: the listing's or the build's error, "gone" (none of the chosen libraries is on the server any more), or a throw. */
export type UpdateWhy = MediaServerError | "gone" | null;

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
  "Redirected",
  "TransportUnsafe",
]);

export function updateFailedLine(why: UpdateWhy): string {
  if (why === "gone") {
    return "This TV’s libraries are gone from the server. Choose them in Libraries. Nothing changed.";
  }
  if (why !== null && NETWORK.has(why.kind)) {
    return "Couldn’t reach the server. Nothing changed.";
  }
  return "The server had a problem. Nothing changed.";
}

/** The line after a finished update (Fire `guide_sync_done`). */
export const updatedLine = (atMs: number): string =>
  `Updated at ${formatClock(atMs)}`;
