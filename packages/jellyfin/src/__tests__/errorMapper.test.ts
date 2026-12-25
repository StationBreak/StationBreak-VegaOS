// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  fromStatus,
  isUnnamedFailure,
  mapTransportFailure,
  type TransportFailure,
} from "../errorMapper";

test("all cases", () => {
  const failures: string[] = [];

  interface StatusCase {
    readonly code: number;
    readonly tokenBearing: boolean;
    readonly kind: string;
  }

  const statusCases: readonly StatusCase[] = [
    { code: 200, tokenBearing: false, kind: "Unknown" },
    { code: 302, tokenBearing: false, kind: "Unknown" },
    { code: 400, tokenBearing: false, kind: "Unknown" },
    { code: 401, tokenBearing: false, kind: "HttpUnauthorized" },
    { code: 401, tokenBearing: true, kind: "SessionExpired" },
    { code: 403, tokenBearing: false, kind: "HttpForbidden" },
    { code: 403, tokenBearing: true, kind: "HttpForbidden" },
    { code: 404, tokenBearing: false, kind: "NotFound" },
    { code: 418, tokenBearing: false, kind: "Unknown" },
    { code: 500, tokenBearing: false, kind: "ServerError" },
    { code: 502, tokenBearing: false, kind: "ServerError" },
    { code: 599, tokenBearing: false, kind: "ServerError" },
    { code: 600, tokenBearing: false, kind: "Unknown" },
  ];

  for (const testCase of statusCases) {
    const error = fromStatus(testCase.code, testCase.tokenBearing);
    const label = `status ${testCase.code} (tokenBearing=${testCase.tokenBearing})`;
    if (error.kind !== testCase.kind) {
      failures.push(
        `${label}: kind is ${error.kind}, expected ${testCase.kind}`,
      );
    }
    if (error.causes.length !== 0) {
      failures.push(`${label}: causes are ${error.causes.join(",")}`);
    }
    if (JSON.stringify(error).includes("example")) {
      failures.push(`${label}: the error holds a host`);
    }
  }

  interface TransportCase {
    readonly failure: TransportFailure;
    readonly kind: string;
  }

  const transportCases: readonly TransportCase[] = [
    { failure: "dns", kind: "DnsFailure" },
    { failure: "refused", kind: "ConnectionRefused" },
    { failure: "unreachable", kind: "NetworkUnreachable" },
    { failure: "timeout", kind: "Timeout" },
    { failure: "tls-untrusted", kind: "TlsUntrusted" },
    { failure: "tls-hostname", kind: "TlsHostnameMismatch" },
    { failure: "tls-expired", kind: "TlsCertificateExpired" },
    { failure: "tls-not-yet-valid", kind: "TlsCertificateNotYetValid" },
    { failure: "tls-handshake", kind: "TlsHandshakeFailed" },
    { failure: "not-tls", kind: "NotTls" },
    { failure: "unnamed", kind: "Unknown" },
    { failure: "other", kind: "Unknown" },
  ];

  for (const testCase of transportCases) {
    const error = mapTransportFailure(testCase.failure);
    if (error.kind !== testCase.kind) {
      failures.push(
        `transport ${testCase.failure}: kind is ${error.kind}, expected ${testCase.kind}`,
      );
    }
    const causes = error.causes.join(",");
    if (causes !== testCase.failure) {
      failures.push(`transport ${testCase.failure}: causes are ${causes}`);
    }
    const serialised = JSON.stringify(error);
    if (serialised.includes("example")) {
      failures.push(`transport ${testCase.failure}: the error holds a host`);
    }
    if (serialised.includes("http://")) {
      failures.push(`transport ${testCase.failure}: the error holds a URL`);
    }
  }

  for (const testCase of transportCases) {
    const error = mapTransportFailure(testCase.failure);
    const hasCertificate = "certificate" in error;
    const wantsCertificate =
      testCase.kind === "TlsUntrusted" ||
      testCase.kind === "TlsHostnameMismatch" ||
      testCase.kind === "TlsCertificateExpired" ||
      testCase.kind === "TlsCertificateNotYetValid";
    if (hasCertificate !== wantsCertificate) {
      failures.push(
        `transport ${testCase.failure}: certificate field is ${hasCertificate}, expected ${wantsCertificate}`,
      );
    }
  }

  const hostile = mapTransportFailure(
    "https://media.example/x?tok=1" as unknown as TransportFailure,
  );
  if (JSON.stringify(hostile).includes("example")) {
    failures.push("an unexpected failure name was copied into the error");
  }
  if (hostile.kind !== "Unknown") failures.push("unexpected name not Unknown");

  expect(failures).toEqual([]);
});

test("only the code-less failure is the unnamed one", () => {
  expect(isUnnamedFailure(mapTransportFailure("unnamed"))).toBe(true);
  expect(isUnnamedFailure(mapTransportFailure("other"))).toBe(false);
  expect(isUnnamedFailure(mapTransportFailure("refused"))).toBe(false);
});
