// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { Redactor, redact } from "../redactor";

// F0.4 / S0.4.1: no secret survives Redactor.redact, in any of the four forms, in any case. Dummy values only.

const dummy = "dummy-token-0001";

const names = [
  "api_key",
  "ApiKey",
  "Token",
  "X-Emby-Token",
  "X-Emby-Authorization",
  "Authorization",
  "AccessToken",
  "Secret",
  "Pw",
  "Password",
];

function mixed(name: string): string[] {
  return [name, name.toLowerCase(), name.toUpperCase()];
}

function chunk(text: string, size: number): string[] {
  const out: string[] = [];
  for (let index = 0; index < text.length; index += size) {
    out.push(text.slice(index, index + size));
  }
  return out;
}

test("query parameters are masked in every case", () => {
  const failures: string[] = [];
  for (const name of names.flatMap(mixed)) {
    const first = Redactor.redact(`GET /Items?${name}=${dummy}&limit=5`);
    if (first !== `GET /Items?${name}=<redacted>&limit=5`) {
      failures.push(`query param ${name}: ${first}`);
    }
    const second = Redactor.redact(`/x?a=1&${name}=${dummy}`);
    if (second !== `/x?a=1&${name}=<redacted>`) {
      failures.push(`trailing ${name}: ${second}`);
    }
  }
  expect(failures).toEqual([]);
});

test("header lines are masked in every case", () => {
  const failures: string[] = [];
  for (const name of names.flatMap(mixed)) {
    const plain = Redactor.redact(`${name}: ${dummy}`);
    if (plain !== `${name}: <redacted>`)
      failures.push(`header ${name}: ${plain}`);
    const spaced = Redactor.redact(`${name} : ${dummy}`);
    if (spaced !== `${name} : <redacted>`) {
      failures.push(`spaced header ${name}: ${spaced}`);
    }
  }
  expect(failures).toEqual([]);
  expect(
    Redactor.redact(
      `Host: example.test\nAuthorization: Bearer ${dummy}\nAccept: */*`,
    ),
  ).toBe("Host: example.test\nAuthorization: <redacted>\nAccept: */*");
});

test("the whole of an authorization header value is masked", () => {
  const line =
    `X-Emby-Authorization: MediaBrowser Client="StationBreak", ` +
    `Token="${dummy}", Version="1"`;
  expect(Redactor.redact(line)).toBe("X-Emby-Authorization: <redacted>");
});

test("key value pairs inside a header value are masked", () => {
  const failures: string[] = [];
  for (const name of names.flatMap(mixed)) {
    const input = `MediaBrowser Client="StationBreak", ${name}="${dummy}", Version="1"`;
    const want = `MediaBrowser Client="StationBreak", ${name}="<redacted>", Version="1"`;
    const out = Redactor.redact(input);
    if (out !== want) failures.push(`pair ${name}: ${out}`);
  }
  expect(failures).toEqual([]);
});

test("json pairs are masked with or without whitespace", () => {
  const failures: string[] = [];
  for (const name of names.flatMap(mixed)) {
    const compact = Redactor.redact(`{"${name}":"${dummy}"}`);
    if (compact !== `{"${name}":"<redacted>"}`) {
      failures.push(`compact ${name}: ${compact}`);
    }
    const spacedInput = `{"a": 1, "${name}" :  "${dummy}" , "b": 2}`;
    const spacedWant = `{"a": 1, "${name}" :  "<redacted>" , "b": 2}`;
    const spaced = Redactor.redact(spacedInput);
    if (spaced !== spacedWant) failures.push(`spaced ${name}: ${spaced}`);
  }
  expect(failures).toEqual([]);
  expect(Redactor.redact(`{"Pw":"a\\"b-${dummy}"}`)).toBe(
    '{"Pw":"<redacted>"}',
  );
});

test("json values that are not strings are masked", () => {
  expect(Redactor.redact('{"Pw": 123456, "ok": true}')).toBe(
    '{"Pw": <redacted>, "ok": true}',
  );
});

test("an exception message carrying a url is masked", () => {
  const message =
    `Unable to resolve http://jf.example.test:8096/Videos/abc/stream` +
    `?static=true&ApiKey=${dummy}`;
  const out = Redactor.redact(message);
  expect(out.includes(dummy)).toBe(false);
  // The server's address and the playback path are gone, not just the key.
  expect(out).toBe("Unable to resolve <url>");
  expect(out.includes("jf.example")).toBe(false);
  expect(out.includes("Videos")).toBe(false);
});

test("a host named in an error message is masked", () => {
  const out = Redactor.redact(
    'Unable to resolve host "jf.example.test": No address associated with hostname',
  );
  expect(out.includes("jf.example")).toBe(false);
});

test("text over the cap is cut and never leaks past it", () => {
  const out = Redactor.redact("x".repeat(20000) + " token=abc123");
  expect(out.length).toBeLessThan(17000);
  expect(out.endsWith("<truncated>")).toBe(true);
});

test("several secrets in one string are all masked", () => {
  const out = Redactor.redact(
    `?api_key=${dummy}&Token=${dummy} {"Password":"${dummy}"} Authorization: ${dummy}`,
  );
  expect(out.includes(dummy)).toBe(false);
});

// A certificate fingerprint is not a credential, but nothing logs one (spec 05, Unit 3): the form OkHttp prints in
// a hostname failure, a bare run of hex, and the grouped form the trust screen shows.
const fingerprintHex =
  "00112233445566778899AABBCCDDEEFF00112233445566778899AABBCCDDEEFF";

test("certificate fingerprints are masked in the forms they appear in", () => {
  const grouped = chunk(fingerprintHex, 4).join(" ");
  const colons = chunk(fingerprintHex, 2).join(":");
  const base64 = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=";
  const messages = [
    `Hostname nas.example not verified: certificate: sha256/${base64} DN: CN=x`,
    `pin ${fingerprintHex} seen`,
    `pin ${fingerprintHex.toLowerCase()} seen`,
    `pin ${grouped} seen`,
    `pin ${grouped.toLowerCase()} seen`,
    `pin ${colons} seen`,
  ];
  const failures: string[] = [];
  for (const message of messages) {
    const out = Redactor.redact(message);
    const upper = out.toUpperCase();
    if (out.includes(base64)) failures.push(`base64 survived: ${out}`);
    if (upper.includes(fingerprintHex.slice(0, 16))) {
      failures.push(`hex survived: ${out}`);
    }
    if (upper.includes(grouped.slice(0, 19))) {
      failures.push(`grouped survived: ${out}`);
    }
    if (upper.includes(colons.slice(0, 23))) {
      failures.push(`colons survived: ${out}`);
    }
    if (Redactor.redact(out) !== out) failures.push(`not idempotent: ${out}`);
  }
  expect(failures).toEqual([]);
});

test("short hex and ordinary numbers are not mistaken for a fingerprint", () => {
  const messages = [
    "device 0123abcd",
    "id 0123456789abcdef0123456789abcdef",
    "GET /Items 200 in 1234 ms",
  ];
  const failures: string[] = [];
  for (const message of messages) {
    const out = Redactor.redact(message);
    if (out !== message) failures.push(`${message} -> ${out}`);
  }
  expect(failures).toEqual([]);
});

test("redaction is idempotent", () => {
  const once = Redactor.redact(
    `?api_key=${dummy} {"Pw":"${dummy}"} Token="${dummy}" Authorization: ${dummy}`,
  );
  expect(Redactor.redact(once)).toBe(once);
});

test("an ordinary message passes through unchanged", () => {
  const messages = [
    "",
    "revoke ok",
    "revoke failed: Timeout",
    "sign-in failed: InvalidCredentials",
    "GET /Items?limit=5&startIndex=10 returned 200",
    '{"name":"Movies","count":3}',
    "Content-Type: application/json",
  ];
  const failures: string[] = [];
  for (const message of messages) {
    const out = Redactor.redact(message);
    if (out !== message) failures.push(`${message} -> ${out}`);
  }
  expect(failures).toEqual([]);
});

test("json keys that contain a name anywhere are masked", () => {
  const failures: string[] = [];
  for (const key of [
    "NewPw",
    "access_token",
    "CurrentPassword",
    "my-api_key-v2",
    "REFRESHTOKEN",
  ]) {
    const out = Redactor.redact(`{"id":1,"${key}":"${dummy}","ok":true}`);
    if (out.includes(dummy)) failures.push(`key ${key}: ${out}`);
    const want = `{"id":1,"${key}":"<redacted>","ok":true}`;
    if (out !== want) failures.push(`key ${key}: ${out} != ${want}`);
  }
  expect(failures).toEqual([]);
});

test("escaped json is masked", () => {
  const out = Redactor.redact(
    `body={\\"AccessToken\\":\\"${dummy}\\",\\"n\\":1}`,
  );
  expect(out.includes(dummy)).toBe(false);
  expect(out).toBe('body={\\"AccessToken\\":\\"<redacted>\\",\\"n\\":1}');
});

test("a json string with no closing quote is masked to the end", () => {
  const out = Redactor.redact(`{"AccessToken":"${dummy}`);
  expect(out.includes(dummy)).toBe(false);
});

test("authorization values with spaces are masked", () => {
  const out = Redactor.redact(`{Authorization=Bearer ${dummy} more, Other=1}`);
  expect(out.includes(dummy)).toBe(false);
  expect(out.includes("more")).toBe(false);
  expect(out).toBe("{Authorization=<redacted>, Other=1}");
  const encoded = Redactor.redact(
    `{X-Emby-Authorization=MediaBrowser Token ${dummy}}`,
  );
  expect(encoded).toBe("{X-Emby-Authorization=<redacted>}");
  expect(Redactor.redact(`sent bearer ${dummy} ok`)).toBe(
    "sent Bearer <redacted> ok",
  );
});

test("quoted values are masked through the matching quote", () => {
  expect(Redactor.redact(`Token='${dummy} a b' x=1`)).toBe(
    "Token='<redacted>' x=1",
  );
  expect(Redactor.redact(`Token="${dummy} a b" x=1`)).toBe(
    'Token="<redacted>" x=1',
  );
  expect(Redactor.redact(`Token=\\"${dummy} a b\\" x=1`)).toBe(
    'Token=\\"<redacted>\\" x=1',
  );
});

test("url encoded names and separators are masked", () => {
  const failures: string[] = [];
  for (const text of [
    `api%5Fkey=${dummy}`,
    `API%5fKEY=${dummy}`,
    `ApiKey%3D${dummy}`,
    `?Token%3d${dummy}&a=1`,
  ]) {
    const out = Redactor.redact(text);
    if (out.includes(dummy)) failures.push(`${text} -> ${out}`);
  }
  expect(failures).toEqual([]);
});

test("near misses are kept and over masking is the safe failure", () => {
  expect(Redactor.redact("secretary: x")).toBe("secretary: x");
  expect(Redactor.redact("MaxTokenCount: 5")).toBe("MaxTokenCount: 5");
  expect(Redactor.redact("Upw=1")).toBe("Upw=<redacted>");
});

test("a huge input with no closing quote finishes quickly", () => {
  const filler = 'a"b '.repeat(25_000);
  const inputs = [
    '{"AccessToken":"' + "x".repeat(100_000),
    '{"' + "k".repeat(100_000),
    'Token="' + "y".repeat(100_000),
    filler,
    '\\"' + "z".repeat(100_000),
  ];
  const start = Date.now();
  for (const input of inputs) Redactor.redact(input);
  // Linear in the input: a backtracking blow-up would take minutes.
  expect(Date.now() - start).toBeLessThan(30_000);
});

// The guardian's findings: no input may make the redactor slow, a bare value after `name = ` is masked, and URL
// userinfo is masked.

describe("redactor under hostile input", () => {
  const SLOW_MS = 400;
  const hostile: [string, string][] = [
    [
      "a lone backslash after a long value",
      'Token="' + "a".repeat(5000) + "\\",
    ],
    ["a backslash then a newline", 'Token="' + "a".repeat(5000) + "\\\n"],
    [
      "an escaped quote with a trailing x",
      'Token=\\"' + "a".repeat(5000) + '"x',
    ],
    ["a long key with no closing quote", '"' + "pw".repeat(50000)],
    ["many backslashes", 'password="' + "\\".repeat(20000)],
    ["many escaped quotes", 'secret=\\"' + '\\"'.repeat(20000)],
  ];

  test("each hostile input finishes quickly", () => {
    const failures: string[] = [];
    for (const [label, text] of hostile) {
      const started = Date.now();
      redact(text);
      const elapsed = Date.now() - started;
      if (elapsed > SLOW_MS) failures.push(`${label}: ${elapsed} ms`);
    }
    expect(failures).toEqual([]);
  });

  test("a bare value after a name and an equals sign with spaces is masked", () => {
    const failures: string[] = [];
    for (const text of [
      "token = abc123",
      "password= hunter2",
      "Secret =xyz",
      "apikey\t=\tvalue99",
    ]) {
      const out = redact(text);
      if (/abc123|hunter2|xyz|value99/.test(out))
        failures.push(`${text} -> ${out}`);
    }
    expect(failures).toEqual([]);
  });

  test("url userinfo is masked", () => {
    const out = redact(
      "failed to reach http://alice:s3cret@host.example:8096/x",
    );
    expect(out).not.toContain("alice");
    expect(out).not.toContain("s3cret");
  });

  test("redacting twice gives the same text", () => {
    const text = 'token = abc123 and http://u:p@h/x and password="q"';
    expect(redact(redact(text))).toBe(redact(text));
  });
});
