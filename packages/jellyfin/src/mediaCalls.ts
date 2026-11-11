// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  failure,
  normaliseId,
  ok,
  type ItemId,
  type Library,
  type ServerResult,
  type Session,
} from "@stationbreak/core";

import { getEndpoint, type ApiClient } from "./apiClient";
import { decodeItemIds, decodeLibraries } from "./wire";

/** How many IDs one existence question carries, so the request line stays short. */
const IDS_PER_REQUEST = 50;

/**
 * The libraries and items calls (ADR-0005, R2). Every call goes through [ApiClient.sendAuthorized], so the cleartext
 * gate, the token binding and the no-redirect rule apply as they do to sign-in. Answers are untrusted: they are read
 * leniently, and an entry whose ID is not an ID fails the whole answer as `NotJellyfin` (the safer reading for an existence check), and no
 * server text is kept in an error.
 */
export class MediaCalls {
  constructor(private readonly api: ApiClient) {}

  /**
   * The video-capable libraries (`GET /UserViews`). `includeHidden`: a library hidden from the server's home screen is
   * still listed, because hiding it there is a display setting and a listing that left it out would read as the
   * library going missing.
   */
  async libraries(session: Session): Promise<ServerResult<readonly Library[]>> {
    const answer = await this.api.sendAuthorized(
      session,
      getEndpoint("UserViews", [["includeHidden", "true"]]),
    );
    return answer.kind === "ok" ? decodeLibraries(answer.value) : answer;
  }

  /**
   * Which of `candidates` the server still has, asked by ID, whatever the kind or the user's view settings. Nothing but
   * the IDs is read from an answer, and only an ID that was asked about is returned (as the caller spelled it).
   */
  async existingLibraryIds(
    session: Session,
    candidates: ReadonlySet<ItemId>,
  ): Promise<ServerResult<ReadonlySet<ItemId>>> {
    const byCanonical = new Map<string, ItemId[]>();
    for (const candidate of candidates) {
      const normal = normaliseId(candidate.value);
      // A candidate that is not an ID can't exist on the server, and is not sent.
      if (normal !== null) {
        byCanonical.set(normal, [
          ...(byCanonical.get(normal) ?? []),
          candidate,
        ]);
      }
    }
    const asked = [...byCanonical.keys()];
    const found = new Set<ItemId>();
    for (let from = 0; from < asked.length; from += IDS_PER_REQUEST) {
      const chunk = asked.slice(from, from + IDS_PER_REQUEST);
      const answer = await this.api.sendAuthorized(
        session,
        getEndpoint("Items", [
          ["userId", session.userId.value],
          ["ids", chunk.join(",")],
          ["limit", String(chunk.length)],
          ["enableTotalRecordCount", "false"],
          ["enableImages", "false"],
          ["enableUserData", "false"],
        ]),
      );
      if (answer.kind !== "ok") return failure(answer.error);
      const ids = decodeItemIds(answer.value);
      if (ids.kind !== "ok") return failure(ids.error);
      for (const id of ids.value) {
        // Every spelling of an ID that was asked about in this request counts as found.
        if (!chunk.includes(id)) continue;
        for (const candidate of byCanonical.get(id) ?? []) found.add(candidate);
      }
    }
    return ok(found);
  }
}
