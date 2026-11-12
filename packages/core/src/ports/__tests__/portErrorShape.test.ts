// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { CertificateEvidence, SpkiPin } from "../../model/certificates";
import { ServerVersion, serverVersion } from "../../model/serverInfo";
import {
  MEDIA_SERVER_ERROR_KINDS,
  mediaServerErrorToString,
  type MediaServerError,
} from "../mediaServerError";
import {
  errorOrNull,
  failure,
  flatMap,
  getOrNull,
  map,
  ok,
  type ServerResult,
} from "../serverResult";

const expectedVariants = [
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
  "HttpUnauthorized",
  "HttpForbidden",
  "NotJellyfin",
  "UnsupportedVersion",
  "ServerNotSetUp",
  "Redirected",
  "TransportUnsafe",
  "CleartextNotConfirmed",
  "SessionExpired",
  "ServerMismatch",
  "QuickConnectDisabled",
  "ServerError",
  "InvalidAddress",
  "Unknown",
  "NotFound",
] as const;

function everyError(): readonly MediaServerError[] {
  return [
    { kind: "DnsFailure", causes: [] },
    { kind: "ConnectionRefused", causes: [] },
    { kind: "NetworkUnreachable", causes: [] },
    { kind: "Timeout", causes: [] },
    { kind: "TlsUntrusted", causes: [], certificate: null },
    { kind: "TlsHostnameMismatch", causes: [], certificate: null },
    { kind: "TlsCertificateExpired", causes: [], certificate: null },
    { kind: "TlsCertificateNotYetValid", causes: [], certificate: null },
    { kind: "TlsCertificateChanged", causes: [], certificate: null },
    { kind: "TlsHandshakeFailed", causes: [] },
    { kind: "NotTls", causes: [] },
    { kind: "HttpUnauthorized", causes: [] },
    { kind: "HttpForbidden", causes: [] },
    { kind: "NotJellyfin", causes: [] },
    { kind: "UnsupportedVersion", found: serverVersion(11, 0, 0), causes: [] },
    { kind: "ServerNotSetUp", causes: [] },
    { kind: "Redirected", causes: [] },
    { kind: "TransportUnsafe", causes: [] },
    { kind: "CleartextNotConfirmed", causes: [] },
    { kind: "SessionExpired", causes: [] },
    { kind: "ServerMismatch", causes: [] },
    { kind: "QuickConnectDisabled", causes: [] },
    { kind: "ServerError", causes: [] },
    { kind: "InvalidAddress", causes: [] },
    { kind: "Unknown", causes: [] },
    { kind: "NotFound", causes: [] },
  ];
}

function containsThrowable(value: unknown): boolean {
  if (value instanceof Error) return true;
  if (Array.isArray(value)) return value.some(containsThrowable);
  if (typeof value === "object" && value !== null) {
    const record = value as Record<string, unknown>;
    return Object.values(record).some(containsThrowable);
  }
  return false;
}

describe("MediaServerError", () => {
  test("every variant in the spec exists and nothing else", () => {
    expect(new Set(MEDIA_SERVER_ERROR_KINDS)).toEqual(
      new Set(expectedVariants),
    );
  });

  test("no variant holds a throwable in any field", () => {
    const failures: string[] = [];
    for (const error of everyError()) {
      if (containsThrowable(error)) failures.push(error.kind);
    }
    expect(failures).toEqual([]);
  });

  test("the only cause data is a list of class-name strings", () => {
    const failures: string[] = [];
    const allowedFields = new Set(["kind", "causes", "certificate", "found"]);
    for (const error of everyError()) {
      for (const cause of error.causes) {
        if (typeof cause !== "string") failures.push(error.kind);
      }
      for (const key of Object.keys(error)) {
        if (!allowedFields.has(key)) failures.push(`${error.kind}.${key}`);
      }
      if (
        error.kind === "UnsupportedVersion" &&
        !(error.found instanceof ServerVersion)
      ) {
        failures.push(`${error.kind}.found`);
      }
    }
    expect(failures).toEqual([]);
  });

  test("toString names the variant and no host, URL or header", () => {
    const failures: string[] = [];
    const forbidden = [
      "http",
      "://",
      "Authorization",
      "Bearer",
      "MediaBrowser",
      "Token",
      "@",
    ];
    for (const error of everyError()) {
      const text = mediaServerErrorToString(error);
      if (!text.includes(error.kind)) failures.push(`${error.kind} text`);
      const rest = text.replace(error.kind, "");
      for (const word of forbidden) {
        if (rest.toLowerCase().includes(word.toLowerCase())) {
          failures.push(`${error.kind}:${word}`);
        }
      }
    }
    expect(failures).toEqual([]);
  });

  test("a cause chain is kept as class names only", () => {
    const error: MediaServerError = {
      kind: "DnsFailure",
      causes: ["java.net.UnknownHostException"],
    };
    expect(error.causes).toEqual(["java.net.UnknownHostException"]);
    expect(mediaServerErrorToString(error)).toBe(
      "DnsFailure(causes=[java.net.UnknownHostException])",
    );
  });

  test("an unsupported version reports the version found", () => {
    const found = serverVersion(11, 0, 3);
    const error: MediaServerError = {
      kind: "UnsupportedVersion",
      found,
      causes: [],
    };
    expect(error.kind === "UnsupportedVersion" ? error.found : null).toBe(
      found,
    );
    expect(mediaServerErrorToString(error).includes("11.0.3")).toBe(true);
  });

  test("results are success or an error", () => {
    const successful: ServerResult<number> = ok(3);
    const failed: ServerResult<number> = failure({
      kind: "Timeout",
      causes: [],
    });

    expect(getOrNull(successful)).toBe(3);
    expect(getOrNull(failed)).toBeNull();
    expect(errorOrNull(failed)).toEqual({ kind: "Timeout", causes: [] });
    expect(errorOrNull(successful)).toBeNull();
    expect(map(successful, (value) => value * 2)).toEqual(ok(6));
    expect(map(failed, (value) => value * 2)).toEqual(failed);
    expect(flatMap(successful, (value) => ok(value + 1))).toEqual(ok(4));
    expect(flatMap(failed, (value) => ok(value + 1))).toEqual(failed);
  });

  test("an error that carries a certificate shows none of it in toString", () => {
    const bytes = new Uint8Array(SpkiPin.SIZE);
    bytes.fill(0x5a);
    const pin = new SpkiPin(bytes);
    const evidence = new CertificateEvidence(
      pin,
      true,
      111_222_333n,
      444_555_666n,
    );

    const errors: readonly MediaServerError[] = [
      {
        kind: "TlsUntrusted",
        causes: ["javax.net.ssl.SSLHandshakeException"],
        certificate: evidence,
      },
      {
        kind: "TlsHostnameMismatch",
        causes: [],
        certificate: evidence,
      },
      {
        kind: "TlsCertificateExpired",
        causes: [],
        certificate: evidence,
      },
      {
        kind: "TlsCertificateNotYetValid",
        causes: [],
        certificate: evidence,
      },
      {
        kind: "TlsCertificateChanged",
        causes: [],
        certificate: evidence,
      },
    ];

    const secrets = [
      pin.hex,
      pin.hex.toLowerCase(),
      "5A5A",
      "5a5a",
      "111222333",
      "444555666",
    ];
    const failures: string[] = [];
    for (const error of errors) {
      const text = mediaServerErrorToString(error);
      for (const secret of secrets) {
        if (text.includes(secret)) failures.push(`${error.kind}:${secret}`);
      }
    }
    expect(failures).toEqual([]);
  });
});
