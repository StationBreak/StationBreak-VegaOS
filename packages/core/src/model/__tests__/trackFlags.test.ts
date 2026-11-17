// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { MediaStreamInfo } from "../playback";
import { mediaStreamInfo } from "../playback";
import { flagsOf, trackFlags } from "../trackFlags";

function track(
  title: string | null = null,
  displayTitle: string | null = null,
  forced = false,
  hearingImpaired = false,
): MediaStreamInfo {
  return mediaStreamInfo(
    1,
    "AUDIO",
    "ac3",
    "eng",
    6,
    null,
    null,
    false,
    false,
    forced,
    null,
    null,
    null,
    null,
    null,
    title,
    displayTitle,
    hearingImpaired,
  );
}

test("a plain track has no flags", () => {
  expect(flagsOf(track("English", "English - AC3 - 5.1")).neverCarries).toBe(
    false,
  );
  expect(flagsOf(track()).neverCarries).toBe(false);
});

test("commentary is read from either title", () => {
  expect(flagsOf(track("Director's Commentary")).commentary).toBe(true);
  expect(flagsOf(track(null, "English - Commentary - AC3")).commentary).toBe(
    true,
  );
});

test("sdh is read from its abbreviation or its words", () => {
  expect(flagsOf(track("English SDH")).sdh).toBe(true);
  expect(flagsOf(track("English (Hearing Impaired)")).sdh).toBe(true);
  // A word that merely contains the letters.
  expect(flagsOf(track("Sdhuvan")).sdh).toBe(false);
});

test("the server's hearing impaired flag makes a track sdh whatever its title", () => {
  expect(flagsOf(track("English", null, false, true)).sdh).toBe(true);
});

test("forced comes from the server's flag or the title", () => {
  expect(flagsOf(track(null, null, true)).forced).toBe(true);
  expect(flagsOf(track("English [Forced]")).forced).toBe(true);
});

test("audio description is a flag too", () => {
  expect(flagsOf(track("English Audio Description")).description).toBe(true);
  expect(flagsOf(track(null, "Descriptive Video Service")).description).toBe(
    true,
  );
});

test("neverCarries is true for commentary, forced and description but not sdh", () => {
  expect(trackFlags(true).neverCarries).toBe(true);
  expect(trackFlags(false, false, true).neverCarries).toBe(true);
  expect(trackFlags(false, false, false, true).neverCarries).toBe(true);
  expect(trackFlags(false, true).neverCarries).toBe(false);
  expect(trackFlags().neverCarries).toBe(false);
});

// Not in the Kotlin test: Java's regex `\s` is ASCII whitespace only, and the port keeps that, so a no-break space
// between the words is not a match there either.
test("only ASCII whitespace joins the words of a pattern, as in Java", () => {
  expect(flagsOf(track("hearing impaired")).sdh).toBe(true);
  expect(flagsOf(track("hearing impaired")).sdh).toBe(false);
});
