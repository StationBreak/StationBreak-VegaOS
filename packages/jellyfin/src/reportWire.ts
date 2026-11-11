// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  checkItemId,
  checkMediaSourceId,
  checkPlaySessionId,
  failure,
  ok,
  userItemState,
  type PlaybackReport,
  type ServerResult,
  PLAY_METHODS,
  type UserItemState,
} from "@stationbreak/core";

import { playbackTicks } from "./deviceProfile";
import { JsonObject, writeJson } from "./jsonText";
import { runtimeOf } from "./itemWire";

/**
 * The body of `Sessions/Playing`, `/Progress` and `/Stopped`, with the Kotlin's members and order. `IsPaused`,
 * `PlayMethod` and `CanSeek` are left out of the last (`withPaused` false); `Failed` is sent only by it, and only when
 * true. A null `PlaySessionId` or `PlayMethod` is left out. Nothing here is a credential.
 */
export function reportBody(
  report: PlaybackReport,
  withPaused: boolean,
  failed: boolean,
): string {
  // A report built by hand skips the factories' checks: run them, so a blank or odd id or a method outside the
  // vocabulary is never posted to the server.
  checkItemId(report.itemId);
  checkMediaSourceId(report.sourceId);
  if (report.playSessionId !== null) checkPlaySessionId(report.playSessionId);
  if (report.playMethod !== null && !PLAY_METHODS.includes(report.playMethod)) {
    throw new RangeError("The play method is not one the server knows");
  }
  const body = new JsonObject();
  body.member("ItemId", report.itemId.value);
  body.member("MediaSourceId", report.sourceId.value);
  body.member("PositionTicks", playbackTicks(report.position));
  if (report.playSessionId !== null) {
    body.member("PlaySessionId", report.playSessionId.value);
  }
  if (withPaused) {
    body.member("IsPaused", report.isPaused);
    if (report.playMethod !== null)
      body.member("PlayMethod", report.playMethod);
    body.member("CanSeek", report.canSeek);
  }
  if (failed) body.member("Failed", true);
  return writeJson(body);
}

const NOT_JELLYFIN = { kind: "NotJellyfin", causes: [] } as const;

/**
 * `GET UserItems/{id}/UserData` as the model's state. The answer fails as a whole (`NotJellyfin`, no causes) when the
 * text is not a JSON object or a field it sends has the wrong type: `PlaybackPositionTicks` a whole number (absent or
 * null: 0 is not assumed for null, as the Kotlin's non-nullable `Long` fails on it), `Played` a boolean (absent: false).
 * A position past 2^53 ticks can't be trusted after `JSON.parse`, so it fails the answer too (a negative one is the start).
 */
export function decodeUserData(text: string): ServerResult<UserItemState> {
  let root: unknown;
  try {
    root = JSON.parse(text) as unknown;
  } catch {
    return failure(NOT_JELLYFIN);
  }
  if (root === null || typeof root !== "object" || Array.isArray(root)) {
    return failure(NOT_JELLYFIN);
  }
  const fields = root as Record<string, unknown>;

  const ticks = fields["PlaybackPositionTicks"];
  let position = 0n;
  if (ticks !== undefined) {
    if (typeof ticks !== "number" || !Number.isInteger(ticks)) {
      return failure(NOT_JELLYFIN);
    }
    if (ticks > Number.MAX_SAFE_INTEGER) return failure(NOT_JELLYFIN);
    position = runtimeOf(ticks) ?? 0n;
  }

  const played = fields["Played"];
  if (played !== undefined && typeof played !== "boolean") {
    return failure(NOT_JELLYFIN);
  }
  return ok(userItemState(position, played === true));
}
