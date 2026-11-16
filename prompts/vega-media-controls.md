Create ONLY two NEW files: app/src/live/player/liveMediaControls.ts and app/src/live/player/liveMediaControls.test.ts.
Do not edit any other file. Style: TypeScript strict, no `any`, 2 spaces, double quotes, trailing commas, plain-English
comments; first line `// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore`. Never log
anything; use no console.

Purpose (issue #131): Vega's W3C media player has built-in media controls (KMC) that handle transport commands (remote
keys and Alexa voice) on their own. The app routes them to its own live transport instead, and ignores the KMC echo of
a remote key the app already handled.

1. export type LiveCommand = "toggle" | "play" | "pause" | "ahead" | "back";

2. export class CommandGate — decides whether a KMC command should be applied.
   - export const ECHO_WINDOW_MS = 1000;
   - keyHandled(command: LiveCommand, nowMs: number): void — the app handled this command from a remote key at nowMs.
     "play" and "pause" and "toggle" all count as the same kind ("playback"); "ahead" and "back" are their own kinds.
   - accept(command: LiveCommand, nowMs: number): boolean — false when a key of the same kind was handled within
     ECHO_WINDOW_MS before nowMs (nowMs - handledAt <= ECHO_WINDOW_MS and >= 0); that key's record is then consumed (a
     second KMC command of that kind is accepted). Otherwise true.

3. import { KeplerMediaControlHandler } from "@amazon-devices/react-native-w3cmedia";
   import type { IMediaSessionId, ITimeValue } from "@amazon-devices/kepler-media-controls";
   export class LiveMediaControlHandler extends KeplerMediaControlHandler {
     constructor(private readonly onCommand: (command: LiveCommand) => void) { super(); }
   Override (all async, all return Promise<void>, never throw: wrap the callback in try/catch and ignore errors):
     handlePlay -> onCommand("play"); handlePause(sessionId?, context?) -> onCommand("pause");
     handleTogglePlayPause -> onCommand("toggle");
     handleFastForward and handleSkipForward(delta, sessionId?) -> onCommand("ahead");
     handleRewind and handleSkipBackward(delta, sessionId?) -> onCommand("back");
     handleSeek(position, sessionId?), handleSetPlaybackSpeed(speed, sessionId?), handleStartOver, handleNext,
     handlePrevious, handleStop -> do nothing (a live channel cannot do these; the schedule never moves).
   Keep the base class's parameter lists exactly (read node_modules/@amazon-devices/react-native-w3cmedia/dist/interface/
   KeplerMediaControlHandler.d.ts); unused parameters prefixed with _.

4. Tests (jest): CommandGate: a KMC command with no key accepted; within 1000 ms after a key of the same kind refused,
   once; after 1001 ms accepted; "pause" after a "toggle" key refused (same kind); "ahead" after a "back" key accepted.
   LiveMediaControlHandler: mock "@amazon-devices/react-native-w3cmedia" with
   jest.mock("@amazon-devices/react-native-w3cmedia", () => ({ KeplerMediaControlHandler: class {} }), { virtual: true })
   and check each override calls onCommand with the right command, the do-nothing ones call nothing, and a throwing
   onCommand does not make the promise reject.
