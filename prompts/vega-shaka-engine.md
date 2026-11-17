Create ONLY three NEW files: app/src/live/player/streamEngine.ts, app/src/live/player/shakaEngine.ts and
app/src/live/player/shakaEngine.test.ts. Do not edit any other file. Style: TypeScript strict, no `any`, 2 spaces, double
quotes, trailing commas, plain-English comments, like app/src/live/player/shakaFetch.ts. No console calls and no
trace() calls.

Why (issues #124, #127): playback moves from the app's own HLS feeder to Shaka Player, the player Amazon documents
for HLS on Vega. The vendored build is app/src/vendor/shaka/shaka-player.hls.js (read app/src/vendor/shaka/VENDOR.md,
"Notes for the adapter": every rule there applies). This step makes the small engine that plays ONE tune with Shaka.
The player controller is switched over to it in a later step; do not touch the controller now.

## 1. streamEngine.ts (types only, no imports except `import type { FeederFetch } from "./hlsFeeder";`)

```ts
/** What one tune needs: the playlist, how to fetch it, and the headers to send (may hold a credential: never log). */
export interface EngineSource {
  readonly playlistUrl: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly fetch: FeederFetch;
}

/** Why a tune failed, as numbers and a word only: never a message, URL or anything the server said. */
export interface EngineFailure {
  /** "stream": the network, the playlist or a segment. "player": anything else. */
  readonly kind: "stream" | "player";
  /** Shaka's numeric error code, or null when there is none. */
  readonly code: number | null;
}

/** Plays one tune on one player. Made by the platform for each tune; destroyed before the player is released. */
export interface StreamEngine {
  /** Attaches to the player and loads the stream, starting `startSeconds` into the media. Never rejects. */
  load(startSeconds: number): Promise<EngineFailure | null>;
  /** Called for each failure Shaka reports after `load` resolved. */
  onError(listener: (failure: EngineFailure) => void): void;
  /** Stops and frees the engine. Never rejects; safe to call more than once. */
  destroy(): Promise<void>;
}
```

## 2. shakaEngine.ts

```ts
import shaka from "../../vendor/shaka/shaka-player.hls";
import { installShakaGlobals, setShakaMediaElement } from "./shakaGlobals";
import { makeShakaFetch, type ShakaFailure } from "./shakaFetch";
import type { EngineFailure, EngineSource, StreamEngine } from "./streamEngine";

export function failureOf(e: unknown): EngineFailure;
export function shakaErrorFor(failure: ShakaFailure): Error;
export function createShakaEngine(player: object, source: EngineSource): StreamEngine;
```

Shaka API (exact names, all verified to exist in the vendored build):
- `new shaka.util.AbortableOperation(promise, onAbort)`
- `new shaka.util.Error(severity, category, code, ...data)`. Enums (use these names, not the numbers):
  `shaka.util.Error.Severity.RECOVERABLE` (1), `.CRITICAL` (2); `shaka.util.Error.Category.NETWORK` (1),
  `.MANIFEST` (4), `.PLAYER` (7); `shaka.util.Error.Code.BAD_HTTP_STATUS` (1001), `.HTTP_ERROR` (1002),
  `.REQUEST_FILTER_ERROR` (1006), `.OPERATION_ABORTED` (7001).
- `shaka.net.NetworkingEngine.registerScheme(scheme, plugin, shaka.net.NetworkingEngine.PluginPriority.APPLICATION, false)`
- `shaka.polyfill.installAll()`
- `shaka.media.ClosedCaptionParser.unregisterParser(mimeType)`
- `const p = new shaka.Player()`; `await p.attach(mediaElement)`; `p.configure(config)` returns a boolean (false: a
  key was not recognised); `await p.load(uri, startTime, mimeType)`; `await p.destroy()`;
  `p.addEventListener("error", (event) => { /* event.detail is the shaka.util.Error */ })`.
- The vendored .d.ts types are strict; where they get in the way, cast through `unknown` to a small local interface.
  Never use `any`.

`shakaErrorFor(failure)` builds the error the fetch plugin rejects with. Carry NO URL and no text:
- `{ kind: "status", status }` → `new shaka.util.Error(RECOVERABLE, NETWORK, BAD_HTTP_STATUS, "", status)`
- `{ kind: "network" }` → `new shaka.util.Error(RECOVERABLE, NETWORK, HTTP_ERROR, "")`
- `{ kind: "refused" }` → `new shaka.util.Error(CRITICAL, NETWORK, REQUEST_FILTER_ERROR, "")`
- `{ kind: "aborted" }` → `new shaka.util.Error(CRITICAL, PLAYER, OPERATION_ABORTED)`
(`shaka.util.Error` does not extend `Error`; return it cast through `unknown` to `Error`.)

`failureOf(e)` reduces ANY thrown or rejected value, or an error event's detail, to an `EngineFailure`. It reads only
two fields, and only when they are numbers: `code` and `category` (`typeof (e as {code?: unknown}).code === "number"`,
same for category; `e` may be null, undefined, a string or anything). `kind` is "stream" when category is NETWORK (1)
or MANIFEST (4), else "player". `code` is the number or null. It must NEVER call `String(e)`, use `${e}`, read
`message` or `data`, or JSON-stringify: Shaka's error text includes request URIs and headers.

`createShakaEngine(player, source)`:
1. On the first call only (module-level flag): `installShakaGlobals()`, then
   `setShakaMediaElement(player)`, then `shaka.polyfill.installAll()`, then
   `shaka.media.ClosedCaptionParser.unregisterParser("video/mp4")` and `("video/mp2t")` (as Amazon's integration does:
   in-band caption parsing in JS is costly). On every call: `setShakaMediaElement(player)` BEFORE anything else Shaka
   does (Shaka's support checks ask `document.createElement("video")`).
2. On every call, register for both "http" and "https":
   `makeShakaFetch({ fetch: source.fetch, headers: source.headers, playlistUrl: source.playlistUrl,
   operation: (promise, onAbort) => new shaka.util.AbortableOperation(promise, onAbort), error: shakaErrorFor })`
   with `registerScheme(scheme, plugin, PluginPriority.APPLICATION, false)`. Registering again replaces the previous
   tune's plugin; only one engine plays at a time.
3. `const p = new shaka.Player()` inside try/catch: on a throw, the engine's `load` resolves `failureOf(e)` without
   doing anything else, and `destroy` does nothing.
4. `load(startSeconds)`: once only (a second call resolves `{ kind: "player", code: null }`). Steps, each awaited and
   all inside one try/catch that resolves `failureOf(e)` on any throw or rejection:
   - if destroyed already: resolve `{ kind: "player", code: null }`;
   - `await p.attach(player)`;
   - `const ok = p.configure(CONFIG)`; if `ok` is false resolve `{ kind: "player", code: null }` (a key was wrong);
   - `await p.load(source.playlistUrl, startSeconds, "application/x-mpegurl")`;
   - resolve null.
   `CONFIG` is a module constant, exactly:
   ```ts
   {
     streaming: {
       lowLatencyMode: false,
       inaccurateManifestTolerance: 0,
       rebufferingGoal: 0.01,
       bufferingGoal: 10,
       bufferBehind: 10,
       alwaysStreamText: false,
       retryParameters: { maxAttempts: 3 },
     },
     manifest: {
       retryParameters: { maxAttempts: 3 },
       hls: {
         useSafariBehaviorForLive: false,
         disableClosedCaptionsDetection: true,
         sequenceMode: false,
       },
     },
   }
   ```
   (Amazon's sample values; text streaming and caption detection off; no CMCD, no DRM.)
5. `onError(listener)`: records listeners. One Shaka "error" event listener is added right after the Player is made;
   it calls every recorded listener with `failureOf(event.detail)`, unless destroyed. A listener that throws is
   caught and ignored.
6. `destroy()`: idempotent. Marks destroyed, drops the listeners, then `await p.destroy()` in try/catch (ignore the
   error; do not look at it), then `setShakaMediaElement(null)`. Never rejects.

Every Shaka promise is awaited inside a try/catch; none may be left unhandled (VENDOR.md).

## 3. shakaEngine.test.ts (Jest, fakes only)

Mock the vendored bundle and the globals module; never load the real bundle here:

```ts
jest.mock("./shakaGlobals", () => ({
  installShakaGlobals: jest.fn(),
  setShakaMediaElement: jest.fn(),
}));
jest.mock("../../vendor/shaka/shaka-player.hls", () => {
  // A fake `shaka` with the API above: util.Error (a class recording severity, category, code, data),
  // util.AbortableOperation (a class with `promise` and `abort`), util.Error.Severity/Category/Code enums with the
  // numbers above, net.NetworkingEngine.registerScheme (jest.fn) and .PluginPriority.APPLICATION = 3,
  // polyfill.installAll (jest.fn), media.ClosedCaptionParser.unregisterParser (jest.fn), and a Player class whose
  // attach/configure/load/destroy/addEventListener are controllable from the test (e.g. through a `last` instance
  // and per-test settings). Export it as `default` with `__esModule: true`.
});
```

Tests:
- `failureOf`: `{ code: 1001, category: 1 }` → stream/1001; `{ code: 4000, category: 4 }` → stream/4000;
  `{ code: 3016, category: 3 }` → player/3016; `{ code: "x", category: "1" }` → player/null; null, undefined, a
  string, a number, `new Error("https://a.example/x?api_key=SECRET")` → player/null. For an object whose `message`,
  `data` and `toString` are getters that throw, `failureOf` must not throw (proves it reads nothing else).
- `shakaErrorFor`: each of the four failures gives the severity/category/code above, and its data contains no URL
  (only "" and the status number).
- `createShakaEngine`: the first call installs globals, sets the media element, calls installAll and unregisters both
  caption parsers, in that order (record call order); a second engine does not repeat installAll; every engine sets
  the media element before making the Player, and registers both "http" and "https" with priority 3 and `false`.
- The registered plugin fetches through `source.fetch` with `source.headers` (call the plugin with a same-origin URI
  and a fake request `{ uris: [uri] }`; check the fake fetch got `(uri, { headers: source.headers })`), and refuses
  another origin with a REQUEST_FILTER_ERROR error.
- `load`: calls attach(player), configure(CONFIG), then load(url, startSeconds, "application/x-mpegurl") in order and
  resolves null. configure returning false → `{ kind: "player", code: null }` and Player.load not called. attach
  rejecting with `{ code: 7000, category: 7 }` → player/7000; load rejecting with `{ code: 1001, category: 1 }` →
  stream/1001. A second `load` → player/null. Player constructor throwing → load resolves a failure; destroy resolves.
- `onError`: a Shaka "error" event with detail `{ code: 1002, category: 1 }` reaches every listener as stream/1002;
  a throwing listener does not stop the next one; after destroy, events reach no listener.
- `destroy`: calls Player.destroy once even if called twice; Player.destroy rejecting does not make destroy reject;
  sets the media element to null afterwards.

Run nothing; just write the three files.
