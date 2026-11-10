// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

/**
 * Masks credentials in free text before it reaches a log (F0.4, S0.4.1). One function over a string, pure, with no
 * dependency, matching by name, case-insensitively, in these forms:
 *  - a query parameter or pair: `?api_key=VALUE&`, `Token='VALUE'`, `Token="VALUE"`, `Token=\"VALUE\"`
 *  - a header line: `Authorization: VALUE` (the whole rest of the line goes)
 *  - a JSON pair, plain or escaped, with a string or a bare value; a string with no closing quote is masked to the
 *    end of the input. The JSON key may contain a name anywhere (`NewPw`, `access_token`)
 *  - `Bearer VALUE`, wherever it appears
 *  - a certificate fingerprint (spec 05, Unit 3): OkHttp's `sha256/BASE64`, 64 hex digits, and the same grouped in
 *    fours or twos with spaces, dashes or colons. A fingerprint is not a credential, but nothing logs one.
 * The name `api_key` also matches `api%5Fkey`, and the `=` separator also matches `%3D`.
 *
 * The `=` form of `Authorization` and `X-Emby-Authorization` masks to the next `,`, `}`, `&`, quote or line end,
 * because its value has spaces (`Bearer x`). Any other unquoted value is masked to the next space.
 *
 * It errs towards over-masking, the safe failure: a name directly followed by `=` or `:` is masked wherever it
 * appears (`Upw=1` is masked), while a name inside a longer word that is not followed by a separator (`secretary: x`,
 * `MaxTokenCount: 5`) is left alone. Every pattern is linear in the input, and redacting twice gives the same text.
 */
export const MASK = "<redacted>";

// Names, longest first so `X-Emby-Authorization` wins over `Authorization` and `AccessToken` over `Token`.
const AUTH = "x-emby-authorization|authorization";
const NAMES = `${AUTH}|x-emby-token|accesstoken|api(?:_|%5F)key|apikey|password|secret|token|pw`;

const END = "$";
// Single-character alternatives only: `(?:[^"\\]+|...)*` would be exponential on an unterminated value.
const PLAIN = String.raw`"(?:[^"\\]|\\[^])*(?:"|${END})`;
const ESCAPED = String.raw`\\"(?:[^"\\]|\\(?!"))*(?:\\"|${END})`;
const SINGLE = String.raw`'[^']*(?:'|${END})`;
const BARE = String.raw`[^,}\]\s"\\][^,}\]\s]*`;

const QUOTED_SEP = String.raw`(?:\s*=\s*|%3D)`;
const SEP = String.raw`(?:=|%3D)`;
const NOT_QUOTE = String.raw`(?!["'\\\s])`;

const JSON_PAIR = new RegExp(
  String.raw`(\\?\"[^\"\\]{0,128}(?:${NAMES})[^\"\\]{0,128}\\?\"\s*:\s*)(?:(${PLAIN})|(${ESCAPED})|(${BARE}))`,
  "gi",
);

const QUOTED_PAIR = new RegExp(
  String.raw`((?:${NAMES})${QUOTED_SEP})(?:(${PLAIN})|(${ESCAPED})|(${SINGLE}))`,
  "gi",
);

const AUTHORIZATION_PAIR = new RegExp(
  String.raw`((?:${AUTH})${SEP})${NOT_QUOTE}[^,}&\"\r\n]*`,
  "gi",
);

const QUERY = new RegExp(
  String.raw`((?:${NAMES})${SEP})${NOT_QUOTE}[^&\s\"',;#}\\]+`,
  "gi",
);

// `token = abc123` and `password= hunter2`: a bare value after a name and an `=` with spaces around it.
const SPACED = new RegExp(
  String.raw`((?:${NAMES})[ \t]*=[ \t]*)(?!["'\\])[^\s,}&"']+`,
  "gi",
);

// URL userinfo (`https://user:pass@host`): a bounded length, so it stays linear.
const USERINFO = new RegExp(
  String.raw`(\b[a-z][a-z0-9+.-]{0,20}://)[^\s/@?#]{1,200}@`,
  "gi",
);

// A URL names a server and a playback path: mask the whole thing, bounded so it stays linear.
const URL_TEXT = new RegExp(
  String.raw`\b[a-z][a-z0-9+.-]{0,20}://[^\s"'<>]{0,2048}`,
  "gi",
);

// `Unable to resolve host "jf.example"`: a host named after the word "host".
const HOST_NAME = new RegExp(String.raw`(\bhost[ \t]+")[^"\r\n]{0,255}"`, "gi");

// The longest text the redactor works on: it runs over server-supplied text, so it caps its own work.
const MAX_REDACT_CHARS = 16_384;

const HEADER_LINE = new RegExp(
  String.raw`((?:${NAMES})[ \t]*:[ \t]*)[^\r\n]*`,
  "gi",
);

const BEARER = new RegExp(String.raw`\bBearer\s+\S+`, "gi");

// Fixed repeat counts only, so each is linear in the input.
const SHA256_PIN = new RegExp(
  String.raw`\bsha256/[A-Za-z0-9+/_-]+={0,2}`,
  "gi",
);
const HEX_FINGERPRINT = new RegExp(String.raw`\b[0-9A-Fa-f]{64}\b`, "g");
const GROUPED_FINGERPRINT = new RegExp(
  String.raw`\b(?:[0-9A-Fa-f]{4}[ :-]){15}[0-9A-Fa-f]{4}\b|\b(?:[0-9A-Fa-f]{2}[ :-]){31}[0-9A-Fa-f]{2}\b`,
  "g",
);

const ESCAPED_QUOTE = '\\"';

/** The mask in the same quoting as the value it replaces. An unmatched group reads as empty, as Kotlin's does. */
function maskQuoted(
  plain: string | undefined,
  escaped: string | undefined,
  singleOrBare: string | undefined,
): string {
  if (plain !== undefined && plain.length > 0) return `"${MASK}"`;
  if (escaped !== undefined && escaped.length > 0) {
    return `${ESCAPED_QUOTE}${MASK}${ESCAPED_QUOTE}`;
  }
  if (singleOrBare !== undefined && singleOrBare.startsWith("'")) {
    return `'${MASK}'`;
  }
  return MASK;
}

function maskPair(
  prefix: string | undefined,
  plain: string | undefined,
  escaped: string | undefined,
  singleOrBare: string | undefined,
): string {
  return (prefix ?? "") + maskQuoted(plain, escaped, singleOrBare);
}

export function redact(text: string): string {
  if (text.length === 0) return text;
  // URLs go first, whole: they carry the server's address and any playback path, and a masked URL leaves nothing for
  // the other patterns to find inside it.
  let out =
    text.length > MAX_REDACT_CHARS
      ? `${text.slice(0, MAX_REDACT_CHARS)}<truncated>`
      : text;
  out = out.replace(USERINFO, `$1${MASK}@`);
  out = out.replace(URL_TEXT, "<url>");
  out = out.replace(HOST_NAME, `$1${MASK}"`);
  out = out.replace(
    JSON_PAIR,
    (
      _match: string,
      prefix: string | undefined,
      plain: string | undefined,
      escaped: string | undefined,
      last: string | undefined,
    ): string => maskPair(prefix, plain, escaped, last),
  );
  out = out.replace(
    QUOTED_PAIR,
    (
      _match: string,
      prefix: string | undefined,
      plain: string | undefined,
      escaped: string | undefined,
      last: string | undefined,
    ): string => maskPair(prefix, plain, escaped, last),
  );
  out = out.replace(
    AUTHORIZATION_PAIR,
    (_match: string, prefix: string | undefined): string =>
      (prefix ?? "") + MASK,
  );
  out = out.replace(
    QUERY,
    (_match: string, prefix: string | undefined): string =>
      (prefix ?? "") + MASK,
  );
  out = out.replace(
    SPACED,
    (_match: string, prefix: string | undefined): string =>
      (prefix ?? "") + MASK,
  );
  out = out.replace(USERINFO, `$1${MASK}@`);
  out = out.replace(
    HEADER_LINE,
    (_match: string, prefix: string | undefined): string =>
      (prefix ?? "") + MASK,
  );
  out = out.replace(BEARER, `Bearer ${MASK}`);
  out = out.replace(SHA256_PIN, `sha256/${MASK}`);
  out = out.replace(HEX_FINGERPRINT, MASK);
  out = out.replace(GROUPED_FINGERPRINT, MASK);
  return out;
}

export const Redactor = {
  MASK,
  redact,
} as const;
