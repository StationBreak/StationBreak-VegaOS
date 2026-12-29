// Node's `fs` and `path` are used through `requireActual`, so the app's type-check does not pull in Node's globals.
declare const __dirname: string;
interface Dirent {
  name: string;
  isDirectory(): boolean;
}
const fs = jest.requireActual<{
  readdirSync(dir: string, o: { withFileTypes: true }): Dirent[];
  readFileSync(file: string, encoding: "utf8"): string;
}>("fs");
const path = jest.requireActual<{
  join(...parts: string[]): string;
  relative(from: string, to: string): string;
}>("path");

// The log line guard (issue #97). The app logs nothing that could name a server, a person or a title: no URL, host,
// token, user or account name, title, file name, path or real item ID (CONVENTIONS.md; the reference's ADR-0016 logging
// rule), so a device log from a real-server run can be relayed as is. That is enforced at the source, as the reference
// does: the only console call is `trace` in debugTrace.ts (debug builds only; a stage and a kind must be short
// lower-case words, a number a safe integer), and every `trace` call below was reviewed. A new call, or a changed one,
// fails here until it is reviewed and added with the reason it is safe.

// Every `trace(...)` argument list in the app, whitespace collapsed, with why it is safe.
const REVIEWED: Record<string, string> = {
  '"idle:nolisten", source':
    "a fixed word: which of two fixed app-state sources (change, focus) could not be listened to",
  '"hours:nolisten", event':
    "a fixed word: which of two fixed app-state events (change, focus) could not be listened to",
  '"idle:recheck", source':
    "a fixed word: which of two fixed app-state sources (change, focus) brought the app back",
  '"settings:lay", { row: rows.indexOf(row), inner: n(measured.inner), title: n(measured.title), foot: n(measured.foot), rows: n(rowsHeight), off: n(offset), view: n(rowsHeight), ch: n(contentHeight), gy: n(g?.y), ry: n(r?.y), rh: n(r?.h)}':
    "fixed field names; every value is a whole number of layout pixels the sheet measured (-1 when not measured) or the focused row's index",
  '"libraries:state", { loading: state.phase === "Loading" ? 1 : 0, unavailable: state.phase === "Unavailable" ? 1 : 0, rows: state.rows.length, focus: state.focus, panelw: Math.round(panel.width), panelh: Math.round(panel.height)}':
    "fixed field names; a 0 or 1 for the phase, the row count, the focused row's index and the panel's size in whole layout pixels",
  '"libraries:list", { listw: Math.round(e.nativeEvent.layout.width), listh: Math.round(e.nativeEvent.layout.height)}':
    "fixed field names; the list's measured width and height in whole layout pixels",
  '"play:create"': "a fixed word",
  '"play:reuse"': "a fixed word",
  '"tune:release"': "a fixed word",
  '"feed:warm", "kept", answer.value.byteLength':
    "a fixed word and a whole number of bytes",
  '"feed:warm", "hit"': "a fixed word",
  '"warm:mem", point, keptBytes':
    "a fixed word (keep, drop or take) and whole bytes",
  '"warm:targets", point, targets': "a fixed word and a whole number",
  '"warm:rt", word, bytes':
    "a fixed word (jsalloc, jsheap, jsmalloc, jsused or jstotal) and whole bytes",
  '"warm:abort", why, p.flying':
    "a fixed word (drop or expiry) and a whole number",
  '"warm:abort", "take", hit.flying': "a fixed word and a whole number",
  '"warm:abort", "limit", entry.flying': "a fixed word and a whole number",
  '"app:state", state === "active" || state === "background" || state === "inactive" ? state : "other"':
    "a fixed word (active, background, inactive or other)",
  '"app:focus", state === "active" || state === "background" || state === "inactive" ? state : "other"':
    "a fixed word (active, background, inactive or other)",
  '"warm:piece", piece': "a fixed word (master, media, init or segment)",
  '"warm:settled", "threw", Math.round(this.now() - sentAt)':
    "a fixed word and whole milliseconds",
  '"warm:settled", entry.abort.signal.aborted ? "aborted" : answer.kind === "ok" ? "done" : answer.error.kind === "Timeout" ? "timeout" : "failed", Math.round(this.now() - sentAt)':
    "fixed words and whole milliseconds",
  '"digit:entry", result.kind':
    "one of three fixed words (typing, tune, unknown)",
  '"tune:prepared", ahead === null ? "miss" : "hit"': "one of two fixed words",
  '"describe:timeout"': "a fixed word",
  '"tune:ms", "info", Math.round(this.now() - askedAt)':
    "fixed words and a whole number of ms (the server's answer to the playback request)",
  '"tune:ms", "describe", Math.round(this.now() - began)':
    "fixed words and a whole number of ms (the whole describe)",
  '"feed:ms", mark, Math.round(this.now() - askedAt)':
    "a fixed word (master, media, seg1 to seg3) and a whole number of ms",
  '"play:summary", "offset", Math.round(target.startOffsetMs)':
    "a fixed word and the start offset in whole ms",
  '"play:reuserefused", refusal': "one of four fixed words",
  '"play:initfailed", errorClass(e)': "an error's class name",
  '"app:crash", errorClass(error)': "an error's class name",
  '"play:initialized"': "a fixed word",
  '"play:releasednow"': "a fixed word",
  '"play:error", undefined, typeof code === "number" ? code : undefined':
    "the player's numeric error code",
  '"play:route", route':
    "one of two fixed words (stream, transcode) from routeOf",
  '"play:limits", word, n':
    "one of six fixed words from limitsOf (maxbitrate, videobitrate, width, height, level, bitdepth) and a whole number read from a named query parameter",
  '"play:failstatus", undefined, failure.httpStatus':
    "an HTTP status, a whole number from 100 to 599 (shakaEngine.readHttpStatus)",
  '"play:enginefailed", failure.kind, failure.code ?? undefined':
    "an engine failure kind (enum) and Shaka's numeric error code",
  '"play:sessioncheck", word':
    "one of three fixed words (expired, valid, unknown), from a closed union",
  '"play:landing", verdict.kind, verdict.errorMs':
    "a verdict word (landed or missed, from checkSeek) and the error in whole milliseconds",
  '"play:none", target.reason.toLowerCase()':
    "one of three fixed words (notavailableinrelease, nosession, nostream), from a closed union",
  '"play:summary", target.route, Date.now() - playCalledAt':
    "one of two fixed words (stream, transcode) and the milliseconds since play() was called",
  '"play:summary", "playing", playing ? 1 : 0': "a fixed word and 0 or 1",
  '"play:summary", "timer", this.playTimeout !== null ? 1 : 0':
    "a fixed word and 0 or 1",
  '"recall:press", wanted === null ? "none" : "tune", wanted ?? undefined':
    "one of two fixed words (none, tune) and the app's own channel number",
  '"lastchannel:save", ok ? "ok" : "failed", number':
    "one of two fixed words (ok, failed) and the app's own channel number",
  '"lastchannel:open", saved === null ? "none" : "saved", number ?? undefined':
    "one of two fixed words (none, saved) and the app's own channel number",
  '"key:hold", "downs", hold.current.downs': "a fixed word and a count",
  '"key:hold", "steps", hold.current.steps': "a fixed word and a count",
  '"key:hold", "others", hold.current.otherReleases':
    "a fixed word and a count",
  '"load:dropped", isStepsCancelled(e) ? "cancelled" : errorClass(e)':
    "the word cancelled, or a thrown error's class name lower-cased (never its message)",
  '"days:at", held === null ? "built" : "prepared"':
    "one of two fixed words (built, prepared)",
  '"lineup:start", start.reason':
    "one of seven fixed words (StartReason in lineup/lineupKeeper.ts: new, loaded, newerVersion, readFailed, setAside, leftAlone, noAccount)",
  '"lineup:save", "rejected"': "a fixed word",
  '"lineup:save", "backup-failed"': "two fixed words",
  '"lineup:marker", "future"': "two fixed words",
  '"lineup:formats", { v1: formats.v1, v2: formats.v2, v3: formats.v3, v4: formats.v4, v5: formats.v5, v6: formats.v6, v7: formats.v7, upgraded: decoded.upgradedRules}':
    "fixed field names; counts of rules files per format, no names",
  '"lineup:save", "changed"': "a fixed word",
  '"lineup:save", saved ? "saved" : "failed"':
    "one of two fixed words (saved, failed)",
  '"launch:stored", "days"': "a fixed word",
  '"days:disk", "hit", event.ms': "fixed words and whole milliseconds",
  '"days:disk", event.reason.toLowerCase()':
    "one of thirteen fixed words (DaySnapshotMiss in core/engine/lineup/persistedDays.ts, lower-cased: absent, unreadable, format, app, holds, account, libraries, snapshot, catalog, offset, lineup, cutoffs, channels)",
  '"days:disk", "saved", event.ms': "fixed words and whole milliseconds",
  '"days:disk", "savefailed"': "a fixed word",
  '"snapshot:read", w':
    "one of seven fixed words (failed, absent, invalid, other, selection, present, from SnapshotRead's kinds in lineup/snapshotKeeper.ts)",
  '"snapshot:read", "present"': "a fixed word",
  '"snapshot:save", kept === true ? "saved" : "failed"':
    "one of two fixed words (saved, failed)",
  '"days:prepare", "start"': "a fixed word",
  '"choices:forget", "failed"': "two fixed words",
  '"days:prepare", "done"': "a fixed word",
  '"days:prepare", isStepsCancelled(e) ? "cancelled" : "failed"':
    "one of two fixed words (cancelled, failed)",
  '"play:landing", read.kind, landingReads':
    "a fixed word (hidden or unreadable) and the number of reads made",
  '"play:load", undefined, Math.round(target.startOffsetMs)':
    "a start offset in milliseconds",
  '"play:loadfailed", failure.kind, failure.code ?? undefined':
    "an engine failure kind (enum) and Shaka's numeric error code",
  '"play:threw", errorClass(e)': "an error's class name",
  '"play:seek", undefined, Math.round(toMs)':
    "a seek's target in whole milliseconds",
  '"play:seekthrew", errorClass(e)': "an error's class name",
  '"play:audiofocus", event':
    "one of three fixed words (paused, granted, lost), from a typed union",
  '"fullydrawn"': "a fixed word",
  "probeStage, probeWord, probeMs":
    'the lock\'s PBKDF2 probe (kids/debugPbkdfProbe.ts): literal stages, a digest name as a lower-case word or "other", a result word from a closed table, and a whole number of milliseconds or a count; never a byte, the test input or a message',
  "probeStage, probeWord":
    "the debug probe's stage and result word (keystore/debugProbe.ts): stages are literals there, result words come from closed lists (fixed words, an explicit table for native error codes), never a byte, a message or an id",
  '"kv", "native"': "a fixed word",
  '"kv", loaded === null ? "none" : native ? "file-native-load-failed" : "file"':
    "fixed words",
  '"selection", stored.kind': "one of four fixed words",
  '"play:waiting"': "a fixed word",
  '"play:timeout"': "a fixed word",
  '"play:ended"': "a fixed word",
  '"play:timeupdate", undefined, Math.round(player.currentTime)':
    "a position in seconds",
  '"play:stalled", p.paused === true ? "paused" : "not-paused", typeof p.readyState === "number" ? p.readyState : undefined':
    "fixed words and the media element's ready state",
  '"play:buffered", undefined, player.buffered.length':
    "a count of buffered ranges",
  '"play:playing"': "a fixed word",
  '"play:playthrew", errorClass(e)': "an error's class name",
  '"play:seekedto", undefined, atMs':
    "the element's position after the start jump, in milliseconds",
  '"play:bufferend", undefined, endMs':
    "where the buffered media ends, in milliseconds",
  '"transport", action.kind.toLowerCase(), action.kind === "seek" ? Math.round(action.toMs / 1000) : undefined':
    "a transport action kind (enum) and a seek target in seconds",
  '"key:up", key.toLowerCase()':
    "a fixed key word (flipup or flipdown, from pictureKeyOf)",
  'event.eventKeyAction === 1 ? "key:up" : "key:down", key.toLowerCase()':
    "fixed words and a picture key (enum)",
  '"flip:settle", undefined, number': "a channel number the app assigns",
  '"tune:skipped", signingOut.current ? "signingout" : "unmounted"':
    "fixed words",
  '"tune:skipped", "background"': "fixed words",
  '"tune:skipped", "kidslock"': "fixed words",
  '"start:skipped", "kidslock"': "fixed words",
  '"start:skipped", "kidslock-late"': "fixed words",
  '"play:stopped", "kidslock"': "fixed words",
  '"tune:same", undefined, number': "a channel number the app assigns",
  '"tune:block", "start", Math.floor(air.blockStartMs / 1000) % 60':
    "a fixed word and a second of the minute (0 to 59)",
  '"tune:block", "end", Math.floor(air.blockEndMs / 1000) % 60':
    "a fixed word and a second of the minute (0 to 59)",
  '"tune:block", "length", Math.round((air.blockEndMs - air.blockStartMs) / 1000)':
    "a fixed word and a whole number of seconds",
  '"play:prescan", undefined, Date.now() - began':
    "a fixed word and a duration in whole milliseconds",
  '"play:shakaload", undefined, Date.now() - began':
    "a fixed word and a duration in whole milliseconds",
  '"reuse:reset", undefined, Date.now() - began':
    "whole ms of the reset between tunes",
  '"reuse:tune", undefined, this.tunes': "a whole count of tunes on the player",
  '"flip:first-frame", { ms: best < 0 ? -1 : (kk >= 0 ? kk : 0) + best, kk, pl: after(signals.playCalledAt), pg, tu, fr, fq: signals.counter ? 1 : 0, tn: tuneToken.current, ch: latest.current.channel ?? -1}':
    "fixed field names; every value is whole milliseconds from stamps, a flag, a tune count or the app's own channel number",
  '"live:tick", { rs: read(() => typeof player.readyState === "number" ? player.readyState : -1), pa: read(() => typeof player.paused === "boolean" ? (player.paused ? 1 : 0) : -1), pos: position, bf: read(() => { const ranges = player.buffered; if (position < 0 || ranges.length === 0) return -1; return Math.max(0, ranges.end(ranges.length - 1) * 1000 - position); }), fr: read(() => player.getVideoPlaybackQuality?.().totalVideoFrames ?? -1), dr: read(() => player.getVideoPlaybackQuality?.().droppedVideoFrames ?? -1), vw: read(() => player.videoWidth ?? -1), vh: read(() => player.videoHeight ?? -1), su: this.surface.isGiven ? 1 : 0, st: extras.st, tn: extras.tn, gd: extras.gd}':
    "fixed field names; every value is a whole number read from the player (-1 when it cannot say), a 0/1 flag, or the screen's status, tune count and guide flag",
  '"live:crash", errorClass(error)':
    "an error's class name (never its message), from the live screen's recovery",
  '"play:endedhold"': "a fixed word",
  '"play:view", "created"': "a fixed word",
  '"play:view", "destroyed"': "a fixed word",
  '"play:surface", "given"': "a fixed word",
  '"play:surface", "taken"': "a fixed word",
  '"play:alive", undefined, Math.round(player.currentTime * 1000)':
    "whole ms of the playhead",
  '"play:ready", undefined, ready':
    "the element's ready state, checked to be a whole number from 0 to 4",
  '"play:frames", "total", Math.round(quality.totalVideoFrames)':
    "a fixed word and a whole frame count",
  '"play:frames", "dropped", Math.round(quality.droppedVideoFrames)':
    "a fixed word and a whole frame count",
  '"play:drift", seconds === 0 ? "ontime" : drift > 0 ? "behind" : "ahead", seconds':
    "a fixed word (ontime, behind or ahead) and a whole number of seconds",
  '"tune:block", "wait", Math.round(wait / 1000)':
    "a fixed word and a whole number of seconds",
  '"tune:retry"': "a fixed word",
  '"block:end", behind ? "behind" : "go", Math.max(0, Math.round((now - (nowTune + wait)) / 1000))':
    "a fixed word (go or behind) and a whole number of seconds",
  '"play:fallback"': "a fixed word",
  '"flip:guide"': "a fixed word",
  '"flip:press", keep ? "held" : "notuned"': "fixed words",
  '"flip:early", undefined, presses.length': "a whole number",
  '"flip:press", shown === null || shown === undefined ? "none" : "shown", shown ?? undefined':
    "fixed words and a channel number the app assigns",
  '"tv:key", seen === null ? eventWordOf(event.eventType) : seen.toLowerCase(), event.eventKeyAction':
    "a picture key (enum) or one of four fixed key names (eventWordOf), else other; and the key action (0 or 1)",
  '"back:press", "ignored"': "fixed words",
  '"back:press", "openguide"': "fixed words",
  '"back:handler", "registered"': "fixed words",
  '"back:handler", "removed"': "fixed words",
  '"guide:open", "requested"': "fixed words",
  '"step:slow", label, Math.round(ms)':
    "fixed words (a step label) and a whole number of ms",
  '"step:max", maxLabel, Math.round(maxMs)':
    "fixed words (a step label) and a whole number of ms",
  '"step:work", undefined, Math.round(workMs)': "a whole number of ms",
  '"step:wall", undefined, Date.now() - began': "a whole number of ms",
  '"guide:nextday", "start"': "fixed words",
  '"guide:nextday", "forced"': "fixed words",
  '"guide:nextday", "ignored-asked"': "fixed words",
  '"guide:nextday", "ignored-unwired"': "fixed words",
  '"guide:dayend", undefined, Math.round((dayEndMs - nowMs) / 60000)':
    "whole minutes from now to the day's end",
  '"tv:raw", String(event.eventType).toLowerCase(), event.eventKeyAction':
    "the key's name, lower-cased and held to the trace's word rules by traceLine (anything else prints as invalid), and the key action (0 or 1)",
  '"guide:nextday", "built", Date.now() - started':
    "fixed words and the build's duration in whole milliseconds",
  '"guide:open", "mounted"': "fixed words",
  '"guide:shown", "layout"': "fixed words",
  '"tv:threw", errorClass(e)': "an error's class name",
  '"play:positionthrew", errorClass(e)': "an error's class name",
  '"caps:display", "width", Math.round(width)':
    "a fixed word and the screen width in whole pixels",
  '"caps:display", "height", Math.round(height)':
    "a fixed word and the screen height in whole pixels",
  '"caps:rung", codec, index':
    "a codec name from the probe's own ladder (h264, hevc, av1) and the kept rung's index",
  '"caps:probe", outcome, capabilities.videoCodecs.length':
    "a probe outcome (enum) and a codec count",
  '"play:subtitlefailed", undefined, failureOf(e).code ?? undefined':
    "Shaka's numeric error code",
  '"play:subtitleskipped"': "a fixed word",
  '"kmc", "echo"': "fixed words",
  '"kmc", "ignored"': "fixed words",
  '"kmc", command': "a media control command (enum)",
  '"screen", screen.kind': "a screen kind (enum)",
  '"load:start", source.kind': "a lineup source kind (enum)",
  '"load:progress", progress.phase, progress.items':
    "a load phase (enum) and an item count",
  '"load:failed", result.error.kind.toLowerCase()': "an error kind (enum)",
  '"load:done", undefined, result.value.channels.length': "a channel count",
  '"load:skipped", undefined, skips.count':
    "a count of items that did not decode",
  '"load:failed", "thrown"': "a fixed word",
  '"load:failed", "timeout"': "a fixed word",
  '"launch", "stored", run.channels.length': "a fixed word and a channel count",
  '"refresh:failed", result.error.kind.toLowerCase()': "an error kind (enum)",
  '"refresh:failed", "empty"': "a fixed word",
  '"refresh:failed", "thrown"': "a fixed word",
  '"refresh:swapped", undefined, fresh.channels.length': "a channel count",
  '"refresh:kept"': "a fixed word",
  '"launch:stored", isStepsCancelled(e) ? "cancelled" : "failed"':
    "fixed words",
  '"launch:stored", "libraries"': "a fixed word",
  '"launch:stored", "used"': "a fixed word",
  '"demo:start", undefined, LIBRARY_SIZE': "a constant",
  '"feed:threw", e instanceof Error ? e.name.toLowerCase() : typeof e':
    "an error's class name or a JavaScript type name",
  '`feed:${what}`, answer.kind === "failure" ? answer.error.causes.includes(TOO_LARGE_CAUSE) ? "toolarge" : answer.error.kind.toLowerCase() : "ok", answer.kind === "ok" ? answer.value.byteLength : undefined':
    "an internal stage word, an error kind (enum) and a byte count",
  '"quickconnect:start"': "a fixed word",
  '"signin:start"': "a fixed word",
  '"signin:thrown-screen", thrown instanceof Error ? thrown.name.toLowerCase() : typeof thrown':
    "an error's class name or a JavaScript type name",
  '"signin:outcome", outcome === null ? "none" : outcome.ok ? "ok" : outcome.kind.toLowerCase()':
    "fixed words or an outcome kind (enum)",
  '"server:test"': "a fixed word",
  '"focus", `field-${slug(props.label)}`':
    "a slug of the app's own field label (fixed UI text)",
  '"press", slug(props.logAs ?? props.label)':
    "a slug of the app's own button label, or the fixed word given for one that names library content",
  '"focus", slug(props.logAs ?? props.label)':
    "a slug of the app's own button label, or the fixed word given for one that names library content",
  '"signin:discover", reached.kind === "failure" ? reached.error.kind.toLowerCase() : "ok"':
    "an error kind (enum) or a fixed word",
  '"signin:cleartext", needsYes ? (given !== undefined ? "yes-given" : "yes-needed") : "none"':
    "fixed words",
  '"signin:call", signedIn.kind === "failure" ? signedIn.error.kind.toLowerCase() : "ok"':
    "an error kind (enum) or a fixed word",
  '"signin:store", "refused"': "fixed words",
  '"signin:thrown", thrown instanceof Error ? thrown.name.toLowerCase() : typeof thrown':
    "an error's class name or a JavaScript type name",
  // The session store and the session (issue #60): fixed words and enum kinds only, never a value or an error's text.
  '"keystore:module-missing", "absent"': "fixed words (through traceError)",
  '"keystore:module-missing", "contract"': "fixed words (through traceError)",
  '"keystore:probe", "failed"': "fixed words",
  '"keystore:backend", "crypto-file"': "fixed words",
  '"keystore:unavailable", "no-keystore"': "fixed words",
  '"keystore:unavailable", refusal(level)':
    "a fixed word from `refusal`, which compares the level and never prints it",
  '"keystore:ok", level === "tee" ? "tee" : "software"':
    "fixed words chosen by comparing the level, which is never printed",
  '"session:persist", outcome.toLowerCase()':
    "a persist outcome (an enum of three fixed words)",
  '"cookies", "unavailable"': "fixed words",
  '"cookies", "deadline"': "fixed words",
  '"cookies", "cleared"': "fixed words",
  '"cookies", "thrown"': "fixed words",
  '"restore", "deadline"': "fixed words",
  '"restore", "thrown"': "fixed words",
  '"restore", outcome.kind.toLowerCase()':
    "a restore outcome kind (an enum of four fixed words)",
  '"leftover:wiped-unrevoked"': "a fixed word",
  '"signout:incomplete"': "a fixed word",
  '"signout:step", "dropped"': "a fixed word",
  '"signout:step", "reported"': "a fixed word",
  '"signout:step", "released"': "a fixed word",
  '"signout:step", "left"': "a fixed word",
  '"signout:step", "cleared"': "a fixed word",
  '"signout:step", "stored"': "a fixed word",
  '"signout:step", "other"': "a fixed word",
  '"signout:step", "revoke-settled"': "a fixed word",
  '"signout:step", "revoke-failed"': "a fixed word",
  '"signout:step", "cookies"': "a fixed word",
  '"guide:logo", { w: logo.width, h: logo.height, rw: Math.round(said?.width ?? -1), rh: Math.round(said?.height ?? -1), bw: Math.round(box.width), bh: Math.round(box.height)}':
    "fixed field names; a logo's size from its header, the size the image view reports and the box it is drawn in, whole numbers (-1 when not reported)",
  '"guide:logo", "load"': "fixed words",
  '"guide:logo", "error"': "fixed words",
  '"guide:logo", "unsized"': "fixed words",
  '"jsheart", "stall", gap': "a fixed word and a gap in whole milliseconds",
  '"replace:incomplete"': "a fixed word",
};

/** The argument list of every `trace(` call in `text`, whitespace collapsed and a trailing comma dropped. */
export function traceCalls(
  text: string,
  names: string = "trace(?:Error|Fields)?",
): string[] {
  const out: string[] = [];
  // `traceError` prints through console.error, so its calls are reviewed the same way.
  const re = new RegExp(`(^|[^.\\w])${names}\\(`, "g");
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const before = text.slice(Math.max(0, m.index - 12), m.index + m[0].length);
    if (/function\s+trace(?:Error|Fields)?\($/.test(before)) continue;
    let depth = 1;
    let i = m.index + m[0].length;
    let args = "";
    for (; i < text.length && depth > 0; i++) {
      const c = text[i];
      if (c === "(") depth++;
      if (c === ")") depth--;
      if (depth > 0) args += c;
    }
    out.push(
      args
        .replace(/\s+/g, " ")
        .trim()
        .replace(/,\s*$/, "")
        // A trailing comma before a closing bracket is formatting, not content.
        .replace(/,\s*([)}\]])/g, "$1")
        .replace(/\( /g, "(")
        .replace(/ \)/g, ")"),
    );
  }
  return out;
}

/**
 * The `traceFields` calls the guard cannot read: its second argument must be an object literal written at the call (each value is then
 * reviewed with it), never a variable or a spread of one. Returns the offending argument lists.
 */
export function opaqueFieldCalls(text: string): string[] {
  return traceCalls(text, "traceFields").filter((args) => {
    const rest = args.slice(args.indexOf(",") + 1).trim();
    return !rest.startsWith("{") || rest.includes("...");
  });
}

const CONSOLE = /\bconsole\.(log|info|warn|error|debug|trace)\b/;

function sources(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (
        !["node_modules", "dist", "__tests__", "testing"].includes(entry.name)
      )
        sources(full, out);
    } else if (
      /\.(ts|tsx)$/.test(entry.name) &&
      !/\.test\.(ts|tsx)$/.test(entry.name)
    ) {
      out.push(full);
    }
  }
  return out;
}

// Comments are dropped before looking for console calls, so a comment that names console.log is not a call.
function withoutComments(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

const appSrc = __dirname;
const repo = path.join(__dirname, "..", "..");

describe("the log line guard", () => {
  it("refuses what it should and accepts what it should", () => {
    expect(traceCalls('trace("play:x", item.name);')).toEqual([
      '"play:x", item.name',
    ]);
    expect(REVIEWED['"play:x", item.name']).toBeUndefined();
    expect(traceCalls('trace(\n  "a",\n  b ? "c" : "d",\n);')).toEqual([
      '"a", b ? "c" : "d"',
    ]);
    expect(traceCalls('traceFields("a", { b: item.name });')).toEqual([
      '"a", { b: item.name }',
    ]);
    expect(traceCalls("export function trace(stage: string) {}")).toEqual([]);
    expect(traceCalls("x.trace(1); retrace(2);")).toEqual([]);
    expect(CONSOLE.test(withoutComments("// console.log(x)"))).toBe(false);
    expect(CONSOLE.test(withoutComments("console.warn(url);"))).toBe(true);
  });

  it("refuses a traceFields call whose fields are a variable or a spread", () => {
    expect(opaqueFieldCalls('traceFields("a", fields);')).toEqual([
      '"a", fields',
    ]);
    expect(opaqueFieldCalls('traceFields("a", { ...x, b: 1 });')).toHaveLength(
      1,
    );
    expect(opaqueFieldCalls('traceFields("a", { b: 1, c });')).toEqual([]);
    expect(opaqueFieldCalls('trace("a", route);')).toEqual([]);
  });

  it("has no traceFields call with fields the guard cannot read", () => {
    const opaque: string[] = [];
    for (const f of sources(appSrc)) {
      if (f.endsWith("debugTrace.ts")) continue;
      opaque.push(...opaqueFieldCalls(fs.readFileSync(f, "utf8")));
    }
    expect(opaque).toEqual([]);
  });

  it("finds the only console call in debugTrace.ts", () => {
    const files = [
      ...sources(appSrc),
      ...sources(path.join(repo, "packages", "core", "src")),
      ...sources(path.join(repo, "packages", "jellyfin", "src")),
    ];
    expect(files.length).toBeGreaterThan(60);
    const offenders = files
      .filter((f) => CONSOLE.test(withoutComments(fs.readFileSync(f, "utf8"))))
      .map((f) => path.relative(repo, f));
    expect(offenders).toEqual([path.join("app", "src", "debugTrace.ts")]);
  });

  // Vendored JavaScript (the Shaka build in src/vendor) is not scanned above. Shaka's release build printed whole
  // request objects (URL with token, headers) through its always-on warn/error sinks; those were removed from the build
  // (src/vendor/shaka/VENDOR.md), and this keeps any `console` from coming back with a rebuild.
  it("finds no console at all in vendored JavaScript", () => {
    const js = (dir: string, out: string[] = []): string[] => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) js(full, out);
        else if (/\.[cm]?js$/.test(entry.name)) out.push(full);
      }
      return out;
    };
    const files = js(path.join(appSrc, "vendor"));
    expect(files.length).toBeGreaterThan(0);
    const offenders = files
      .filter((f) => /\bconsole\b/.test(fs.readFileSync(f, "utf8")))
      .map((f) => path.relative(repo, f));
    expect(offenders).toEqual([]);
  });

  it("has every trace call reviewed", () => {
    const found: string[] = [];
    for (const f of sources(appSrc)) {
      if (f.endsWith("debugTrace.ts")) continue;
      for (const call of traceCalls(fs.readFileSync(f, "utf8")))
        found.push(call);
    }
    expect(found.length).toBeGreaterThan(30);
    const unreviewed = found.filter(
      (c) => !Object.prototype.hasOwnProperty.call(REVIEWED, c),
    );
    expect(unreviewed).toEqual([]);
    // A reviewed entry no call uses any more is stale: remove it.
    const stale = Object.keys(REVIEWED).filter((k) => !found.includes(k));
    expect(stale).toEqual([]);
  });
});
