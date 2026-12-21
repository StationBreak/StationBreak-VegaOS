import { trimEndWhitespace, trimWhitespace } from "./kotlinText";

/**
 * The server-text sanitizer of issue #8: makes free text that came from the Jellyfin server safe to draw on a TV.
 * Ported from the Kotlin object `ServerText` (`data/jellyfin/.../ServerText.kt`); the cases in `ServerTextTest.kt`
 * are the spec.
 *
 * The input is untrusted: markup, entities, control and direction characters must never survive. The input is first
 * cut to a multiple of the cap (`bound`), so no later step does unbounded work. Then markup is removed (`<br>`,
 * `</p>`, `</div>`, `</li>` and `<li>` become a new line, or a space in a genre; every other tag is dropped;
 * entities are decoded once, so an entity can't smuggle a tag or a character in), line and paragraph separators
 * become new lines (or go, in a genre), tab and a lone carriage return become a space, and a CRLF is one new line.
 * Control characters and Unicode format characters (bidi controls, marks, the byte order mark...) other than the
 * joiners ZWJ and ZWNJ are removed, as is any half of a surrogate pair, a run of combining marks is capped, three
 * or more new lines in a row become two, and the result is trimmed and capped. Text is walked by code point, not
 * UTF-16 unit.
 *
 * Weakness of the caps and no regex that can backtrack badly: every regex either cannot match '<' inside its
 * repetition, or has no repetition at all, and the text has already been cut to `max * 8` units before any of them
 * runs. The tags are removed BEFORE entities are decoded, so `&lt;script&gt;` comes out as the literal text
 * `<script>` and never as a tag; and every decoded character then goes through the same per-character pass as the
 * rest, so an entity can't smuggle a control or direction character in. The output is PLAIN TEXT: it must never reach
 * an HTML, WebView or Markdown renderer. Anything that is not a string is
 * a caller bug; every string is accepted, and nothing ever throws.
 *
 * A named entity is looked up in a `Map`, never in an object indexed by server text: a name such as `__proto__` is
 * an ordinary lookup that finds nothing.
 */

/** How many characters an overview may carry, after cleaning. */
export const OVERVIEW_MAX = 1500;

/** How many genres are kept from a server list. */
export const GENRES_MAX = 5;

/** How many characters one genre may carry, after cleaning. */
export const GENRE_MAX = 40;

/** How many characters a track's title may carry, after cleaning (not in the Kotlin, which keeps track titles raw). */
export const TRACK_TITLE_MAX = 128;

/** How many non-spacing marks may sit in a row, so a stack of them can't grow a line without bound. */
export const MARKS_MAX = 4;

/** How much raw text is looked at before the cap: room for markup and entities, but bounded. */
const INPUT_FACTOR = 8;

// A line break, or the edge of a block (end of a paragraph, division or list item, or the start of a list item).
// Nothing but whitespace or '>' can follow `<br`, and a tag never holds '<', so every scan stays linear.
const LINE_BREAK =
  /<br[ \t\n\f\r\v]*\/?>|<\/(?:p|div|li)[ \t\n\f\r\v]*>|<li\b[^<>]*>/gi;

// No '<' inside, so a run of them is matched in one pass and the scan stays linear.
const TAG = /<[^<>]*>/g;
const ENTITY = /&(#[xX][0-9a-fA-F]{1,6}|#[0-9]{1,7}|[a-zA-Z]{2,8});/g;
const CRLF = /\r\n/g;
const BLANK_RUNS = /\n{3,}/g;
const SPACE_RUNS = / {2,}/g;

/** Line and page breaks other than LF, CR, U+2028 and U+2029: VT, FF, the separators U+001C-U+001E and NEL. */
const OTHER_BREAKS: ReadonlySet<number> = new Set([
  0x0b, 0x0c, 0x1c, 0x1d, 0x1e, 0x85,
]);

/**
 * A Unicode format character, or one the runtime cannot vouch for: unassigned (Cn), private use (Co) or a surrogate
 * (Cs). The Kotlin drops only Cf, by the JVM's Unicode tables; this runtime's tables may be older, so a character
 * added since (the Unicode 15 hieroglyph format controls, say) would be unassigned here and slip through as visible.
 * Dropping what it cannot classify fails closed, as `wire.ts` does for server names.
 */
const FORMAT = /^[\p{Cf}\p{Cn}\p{Co}\p{Cs}]$/u;

/**
 * A Unicode non-spacing or enclosing mark; a run of these is capped. (The Kotlin counts only non-spacing marks, which
 * leaves a stack of enclosing marks such as U+0489 uncapped.)
 */
const MARK = /^[\p{Mn}\p{Me}]$/u;

/** The named entities that are decoded. `nbsp` is a plain space, not a no-break space. */
const NAMED: ReadonlyMap<string, string> = new Map<string, string>([
  ["amp", "&"],
  ["lt", "<"],
  ["gt", ">"],
  ["quot", '"'],
  ["apos", "'"],
  ["nbsp", " "],
]);

/** The overview as safe text, or null when nothing readable is left. A null input is null. */
export function overview(raw: string | null): string | null {
  if (raw === null) return null;
  return clean(bound(raw, OVERVIEW_MAX), true, OVERVIEW_MAX);
}

/** The longest parental rating kept, in characters (Fire `RATING_MAX`). */
export const RATING_MAX = 12;

/**
 * A parental rating ("PG-13", "TV-MA"): safe, single-line, and no more than [RATING_MAX] characters. A longer one is not a rating and is
 * dropped, not cut: half a rating would read as another.
 */
export function rating(raw: string | null): string | null {
  if (raw === null) return null;
  const cleaned = clean(bound(raw, RATING_MAX), false, RATING_MAX + 1);
  return cleaned !== null && cleaned.length <= RATING_MAX ? cleaned : null;
}

/** At most [GENRES_MAX] genres, each safe, single-line and at most [GENRE_MAX] characters; blanks dropped. */
export function genres(raw: readonly string[] | null): readonly string[] {
  const kept: string[] = [];
  if (raw === null) return kept;
  for (const entry of raw) {
    if (kept.length >= GENRES_MAX) break;
    const cleaned = clean(bound(entry, GENRE_MAX), false, GENRE_MAX);
    if (cleaned !== null) kept.push(cleaned);
  }
  return kept;
}

/**
 * A track's title (`Title` or `DisplayTitle` of a media stream) as safe single-line text of at most [TRACK_TITLE_MAX]
 * characters, or null when nothing readable is left. A picker shows it, so it is cleaned like a genre.
 */
export function trackTitle(raw: string | null): string | null {
  if (raw === null) return null;
  // A line break between words, raw or from an entity, is a space here, so two words never run together (and hide a
  // flag word such as "hearing impaired").
  const cleaned = clean(
    bound(raw, TRACK_TITLE_MAX),
    false,
    TRACK_TITLE_MAX,
    true,
  );
  // Breaks in a row are one gap, not several spaces.
  return cleaned === null ? null : cleaned.replace(SPACE_RUNS, " ");
}

/** The raw text cut to room for markup around [max] characters; run before any regex, so their work is bounded. */
export function bound(raw: string, max: number): string {
  return raw.slice(0, max * INPUT_FACTOR);
}

/**
 * Markup out, entities decoded once, then every code point mapped, the mark run capped, and the caps applied. On one
 * line, a line break is dropped (a genre) or, with [breakIsSpace], becomes a space (a track title).
 */
function clean(
  raw: string,
  multiline: boolean,
  max: number,
  breakIsSpace = false,
): string | null {
  const unmarked = raw
    .replace(LINE_BREAK, multiline ? "\n" : " ")
    .replace(TAG, "");
  const text = decode(unmarked).replace(CRLF, "\n");

  const parts: string[] = [];
  let run = 0;
  for (const ch of text) {
    const point = ch.codePointAt(0);
    // A lone surrogate comes through as a single unit; it is half of a pair, not a character.
    if (point === undefined || (point >= 0xd800 && point <= 0xdfff)) continue;
    // A dropped character does not touch the mark run: the Kotlin caps runs over the text that is left, so a stack
    // of marks with invisible characters between them is still one run (and can't dodge the cap).
    if (point === 0x0a || point === 0x2028 || point === 0x2029) {
      if (multiline || breakIsSpace) {
        run = 0;
        parts.push(multiline ? "\n" : " ");
      }
      continue;
    }
    if (point === 0x09 || point === 0x0d) {
      run = 0;
      parts.push(" ");
      continue;
    }
    // On a track title's single line, the other line and page breaks (vertical tab, form feed, next line, and the
    // file, group and record separators) are a space too, so no break of any kind can glue two words.
    if (breakIsSpace && OTHER_BREAKS.has(point)) {
      run = 0;
      parts.push(" ");
      continue;
    }
    if (isInvisible(point, ch)) continue;
    if (MARK.test(ch)) {
      run += 1;
      if (run > MARKS_MAX) continue;
    } else {
      run = 0;
    }
    parts.push(ch);
  }

  const collapsed = trimWhitespace(parts.join("").replace(BLANK_RUNS, "\n\n"));
  const result = trimEndWhitespace(capped(collapsed, max));
  return result.length === 0 ? null : result;
}

/** Decodes entities once: numeric ones through [codePoint], the named ones through [NAMED], unknown names as sent. */
function decode(text: string): string {
  return text.replace(ENTITY, (match: string, body: string): string => {
    if (body.startsWith("#x") || body.startsWith("#X")) {
      return codePoint(Number.parseInt(body.slice(2), 16));
    }
    if (body.startsWith("#")) {
      return codePoint(Number.parseInt(body.slice(1), 10));
    }
    const named = NAMED.get(body.toLowerCase());
    return named === undefined ? match : named;
  });
}

/** The character for a numeric entity, or an empty string when the value is not a code point or is half of a pair. */
function codePoint(value: number): string {
  if (!Number.isInteger(value)) return "";
  if (value < 0 || value > 0x10ffff) return "";
  if (value >= 0xd800 && value <= 0xdfff) return "";
  return String.fromCodePoint(value);
}

/**
 * True for a code point that is never kept in text from the server: a C0 or C1 control, a bidi control, or a format
 * character other than the joiners ZWJ and ZWNJ. (A surrogate is handled by the caller: it is a half, not a
 * character, and so is already gone.)
 */
function isInvisible(point: number, ch: string): boolean {
  if (point >= 0x20 && point <= 0x7e) return false;
  if (point < 0x20) return true;
  // C1 controls.
  if (point >= 0x7f && point <= 0x9f) return true;
  // Embeddings and overrides (U+202A to U+202E) and isolates (U+2066 to U+2069).
  if (point >= 0x202a && point <= 0x202e) return true;
  if (point >= 0x2066 && point <= 0x2069) return true;
  if (point === 0x200c || point === 0x200d) return false;
  return FORMAT.test(ch);
}

/** The first [max] UTF-16 units, never ending in half of a surrogate pair. */
function capped(text: string, max: number): string {
  if (text.length <= max) return text;
  const last = text.charCodeAt(max - 1);
  const cut = last >= 0xd800 && last <= 0xdbff ? max - 1 : max;
  return text.slice(0, cut);
}
