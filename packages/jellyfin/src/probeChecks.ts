// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  failure,
  ok,
  parseServerVersion,
  serverId,
  serverInfo,
  type ServerInfo,
  type ServerResult,
} from "@stationbreak/core";

/**
 * What `GET /System/Info/Public` must say for the server to be a usable Jellyfin, ported from the reference's
 * `ProbeChecks.kt`: the expected shape, the product name of a Jellyfin server, version 12.0 or later (ADR-0006; a
 * later major is allowed and reported) and a finished startup wizard.
 */

/** Public system info is a few hundred bytes. Anything past this isn't one, and the caller must not read it. */
export const PROBE_MAX_BODY_BYTES = 64 * 1024;

const PRODUCT_NAME = "Jellyfin Server";
const MIN_MAJOR = 12;

interface PublicInfo {
  readonly serverName: string;
  readonly version: string;
  readonly id: string;
  readonly productName: string;
  readonly wizardCompleted: boolean;
}

const MAX_NAME_CHARS = 128;
const FALLBACK_NAME = "Jellyfin server";

/** The server's name as untrusted text: control, bidi and format characters dropped, length capped, never empty. */
function cleanServerName(name: string): string {
  const kept = Array.from(name)
    .filter((c) => !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(c))
    .slice(0, MAX_NAME_CHARS)
    .join("")
    .trim();
  return kept === "" ? FALLBACK_NAME : kept;
}

function notJellyfin(): ServerResult<never> {
  return failure({ kind: "NotJellyfin", causes: [] });
}

function isPlainObject(
  value: unknown,
): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The five fields the check reads, or null when any is missing or of the wrong type (unknown keys are ignored). */
function decode(body: string): PublicInfo | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    // Not JSON. The text isn't kept: a body can hold anything.
    return null;
  }
  if (!isPlainObject(parsed)) return null;
  const serverName = parsed["ServerName"];
  const version = parsed["Version"];
  const id = parsed["Id"];
  const productName = parsed["ProductName"];
  const wizardCompleted = parsed["StartupWizardCompleted"];
  if (
    typeof serverName !== "string" ||
    typeof version !== "string" ||
    typeof id !== "string" ||
    typeof productName !== "string" ||
    typeof wizardCompleted !== "boolean"
  ) {
    return null;
  }
  return { serverName, version, id, productName, wizardCompleted };
}

/** Checks a public system info body. The caller caps its size at [PROBE_MAX_BODY_BYTES] before calling. */
export function checkProbeBody(body: string): ServerResult<ServerInfo> {
  // The cap is also checked here: a caller that read the whole body has already paid for it, but nothing past it is parsed.
  if (body.length > PROBE_MAX_BODY_BYTES) return notJellyfin();
  const info = decode(body);
  if (info === null) return notJellyfin();

  const version = parseServerVersion(info.version);
  if (version === null) return notJellyfin();

  // A blank or unusable ID is not an ID: the model's check is the same rule the reference's `ServerId` holds.
  let id;
  try {
    id = serverId(info.id);
  } catch {
    return notJellyfin();
  }

  if (info.productName !== PRODUCT_NAME) return notJellyfin();
  if (version.major < MIN_MAJOR) {
    return failure({ kind: "UnsupportedVersion", causes: [], found: version });
  }
  if (!info.wizardCompleted) {
    return failure({ kind: "ServerNotSetUp", causes: [] });
  }
  return ok(serverInfo(cleanServerName(info.serverName), id, version));
}
