// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  acknowledgementMatches,
  checkServerAddress,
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
  // An address that is not one the parser could have built (a wrong scheme, a fallback flag that is not a boolean) is
  // never let through: fail closed.
  try {
    checkServerAddress(address);
  } catch {
    return new CleartextNotConfirmed();
  }
  // TypeScript erases types at runtime: a caller outside the type system can pass anything. Only an object that holds
  // an address can be an acknowledgement; everything else counts as no acknowledgement, so the gate fails closed.
  const confirmed =
    isAcknowledgementShaped(acknowledgement) &&
    acknowledgementMatches(acknowledgement, address);
  return !cleartextNeedsConfirmation(address) || confirmed
    ? null
    : new CleartextNotConfirmed();
}

function isAcknowledgementShaped(
  value: unknown,
): value is CleartextAcknowledgement {
  if (typeof value !== "object" || value === null) return false;
  const address = (value as { address?: unknown }).address;
  return typeof address === "object" && address !== null;
}

/** The error to return before sending anything to an address, or null when the call may go ahead. */
export const CleartextGate = {
  check: checkCleartext,
} as const;
