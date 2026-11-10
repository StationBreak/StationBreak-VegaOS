// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  acknowledgementMatches,
  cleartextNeedsConfirmation,
  type CleartextAcknowledgement,
  type ServerAddress,
} from "./serverAddress";

/**
 * What the gate returns when cleartext to an address has not been confirmed: the translation of
 * `MediaServerError.CleartextNotConfirmed`, which is the domain error this gate hands back.
 */
export class CleartextNotConfirmed extends Error {
  constructor() {
    super("Cleartext to this server is not confirmed");
    this.name = "CleartextNotConfirmed";
  }
}

/**
 * The cleartext rule (ADR-0014, Angua (Security) R7) as one pure function, so every adapter applies the same test.
 * An address that needs confirmation is usable only with an acknowledgement built from that exact address; one
 * given for another host, port, scheme or subpath doesn't count.
 */
export function checkCleartext(
  address: ServerAddress,
  acknowledgement: CleartextAcknowledgement | null,
): CleartextNotConfirmed | null {
  const confirmed =
    acknowledgement !== null &&
    acknowledgementMatches(acknowledgement, address);
  return !cleartextNeedsConfirmation(address) || confirmed
    ? null
    : new CleartextNotConfirmed();
}

/** The error to return before sending anything to an address, or null when the call may go ahead. */
export const CleartextGate = {
  check: checkCleartext,
} as const;
