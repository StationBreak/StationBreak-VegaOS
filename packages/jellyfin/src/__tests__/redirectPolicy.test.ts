// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { serverAddress, type ServerAddress } from "@stationbreak/core";
import { MAX_REDIRECTS, decideRedirect } from "../redirectPolicy";

test("all cases", () => {
  const failures: string[] = [];
  const endpoint = "System/Info/Public";

  interface AdoptCase {
    readonly label: string;
    readonly original: ServerAddress;
    readonly current?: ServerAddress;
    readonly target: string;
    readonly scheme: "Http" | "Https";
    readonly port: number;
    readonly subpath: string;
    readonly viaFallback: boolean;
  }

  interface RejectCase {
    readonly label: string;
    readonly original: ServerAddress;
    readonly current?: ServerAddress;
    readonly target: string;
  }

  const plainHttp = serverAddress("Http", "media.example", 80);
  const plainHttps = serverAddress("Https", "media.example", 443);

  const adoptCases: readonly AdoptCase[] = [
    {
      label: "http to https on the default port",
      original: plainHttp,
      target: "https://media.example/System/Info/Public",
      scheme: "Https",
      port: 443,
      subpath: "",
      viaFallback: false,
    },
    {
      label: "http to https on the original port",
      original: serverAddress("Http", "media.example", 8096),
      target: "https://media.example:8096/System/Info/Public",
      scheme: "Https",
      port: 8096,
      subpath: "",
      viaFallback: false,
    },
    {
      label: "http to https under a subpath",
      original: serverAddress("Http", "media.example", 80, "/jellyfin"),
      target: "https://media.example/jellyfin/System/Info/Public",
      scheme: "Https",
      port: 443,
      subpath: "/jellyfin",
      viaFallback: false,
    },
    {
      label: "http staying on http",
      original: plainHttp,
      target: "http://media.example/System/Info/Public",
      scheme: "Http",
      port: 80,
      subpath: "",
      viaFallback: false,
    },
    {
      label: "http staying on http keeps the fallback flag",
      original: serverAddress("Http", "media.example", 80, "", true),
      target: "http://media.example/System/Info/Public",
      scheme: "Http",
      port: 80,
      subpath: "",
      viaFallback: true,
    },
    {
      label: "http to https drops the fallback flag",
      original: serverAddress("Http", "media.example", 80, "", true),
      target: "https://media.example/System/Info/Public",
      scheme: "Https",
      port: 443,
      subpath: "",
      viaFallback: false,
    },
    {
      label: "https staying on https",
      original: plainHttps,
      current: plainHttps,
      target: "https://media.example/System/Info/Public",
      scheme: "Https",
      port: 443,
      subpath: "",
      viaFallback: false,
    },
    {
      label: "https after an adopted upgrade",
      original: plainHttp,
      current: plainHttps,
      target: "https://media.example/System/Info/Public",
      scheme: "Https",
      port: 443,
      subpath: "",
      viaFallback: false,
    },
    {
      label: "host compare is case-insensitive",
      original: serverAddress("Http", "media.example", 8096),
      target: "https://MEDIA.example:8096/System/Info/Public",
      scheme: "Https",
      port: 8096,
      subpath: "",
      viaFallback: false,
    },
  ];

  const rejectCases: readonly RejectCase[] = [
    {
      label: "https to http",
      original: plainHttps,
      target: "http://media.example/System/Info/Public",
    },
    {
      label: "another host",
      original: plainHttp,
      target: "https://other.example/System/Info/Public",
    },
    {
      label: "another path",
      original: plainHttp,
      target: "https://media.example/Other/Info/Public",
    },
    {
      label: "subpath missing from the target",
      original: serverAddress("Http", "media.example", 80, "/jellyfin"),
      target: "https://media.example/System/Info/Public",
    },
    {
      label: "subpath differs from the original",
      original: serverAddress("Http", "media.example", 80, "/jellyfin"),
      target: "https://media.example/other/System/Info/Public",
    },
    {
      label: "a query",
      original: plainHttp,
      target: "https://media.example/System/Info/Public?x=1",
    },
    {
      label: "a fragment",
      original: plainHttp,
      target: "https://media.example/System/Info/Public#frag",
    },
    {
      label: "userinfo",
      original: plainHttp,
      target: "https://user:pw@media.example/System/Info/Public",
    },
    {
      label: "a different port",
      original: plainHttps,
      target: "https://media.example:8443/System/Info/Public",
    },
    {
      label: "https to http after an adopted upgrade",
      original: plainHttp,
      current: plainHttps,
      target: "http://media.example/System/Info/Public",
    },
    {
      label: "https on another port after an adopted upgrade",
      original: plainHttp,
      current: plainHttps,
      target: "https://media.example:8443/System/Info/Public",
    },
    {
      label: "an unparsable URL",
      original: plainHttp,
      target: "not a url",
    },
    {
      label: "an empty URL",
      original: plainHttp,
      target: "",
    },
    {
      label: "a relative URL",
      original: plainHttp,
      target: "/System/Info/Public",
    },
    {
      label: "another scheme",
      original: plainHttp,
      target: "ftp://media.example/System/Info/Public",
    },
    {
      label: "another endpoint",
      original: plainHttp,
      target: "https://media.example/System/Info",
    },
  ];

  if (MAX_REDIRECTS !== 5) failures.push(`MAX_REDIRECTS is ${MAX_REDIRECTS}`);

  for (const testCase of adoptCases) {
    const decision = decideRedirect(
      testCase.original,
      testCase.target,
      endpoint,
      testCase.current ?? testCase.original,
    );
    if (decision.kind !== "adopt") {
      failures.push(`${testCase.label}: rejected, expected adopt`);
      continue;
    }
    const address = decision.address;
    if (address.scheme !== testCase.scheme) {
      failures.push(`${testCase.label}: scheme is ${address.scheme}`);
    }
    if (address.port !== testCase.port) {
      failures.push(`${testCase.label}: port is ${address.port}`);
    }
    if (address.host !== testCase.original.host) {
      failures.push(`${testCase.label}: host is ${address.host}`);
    }
    if (address.subpath !== testCase.subpath) {
      failures.push(`${testCase.label}: subpath is ${address.subpath}`);
    }
    if (address.viaFallback !== testCase.viaFallback) {
      failures.push(`${testCase.label}: viaFallback is ${address.viaFallback}`);
    }
  }

  for (const testCase of rejectCases) {
    const decision = decideRedirect(
      testCase.original,
      testCase.target,
      endpoint,
      testCase.current ?? testCase.original,
    );
    if (decision.kind !== "reject") {
      failures.push(`${testCase.label}: adopted, expected reject`);
    }
  }

  expect(failures).toEqual([]);
});

test("a URL the global URL would misread is read as the host it really goes to, and never adopted for another", () => {
  const original = serverAddress("Https", "media.example", 443);
  // React Native's regex URL polyfill reads each of these as host media.example.
  for (const target of [
    "https://attacker.example/x@media.example/System/Info/Public",
    "https://attacker.example/a:443/media.example/System/Info/Public",
    "https://media.example@attacker.example/System/Info/Public",
    "https://media.example\\@attacker.example/System/Info/Public",
  ]) {
    expect(decideRedirect(original, target, "System/Info/Public").kind).toBe(
      "reject",
    );
  }
});

test("the global URL is never consulted", () => {
  const Real = globalThis.URL;
  class Broken {
    constructor() {
      throw new Error("must not be used");
    }
  }
  (globalThis as { URL: unknown }).URL = Broken;
  try {
    const d = decideRedirect(
      serverAddress("Http", "media.example", 80),
      "https://media.example/System/Info/Public",
      "System/Info/Public",
    );
    expect(d.kind).toBe("adopt");
  } finally {
    (globalThis as { URL: unknown }).URL = Real;
  }
});
