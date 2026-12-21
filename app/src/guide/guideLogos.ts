// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  imageMimeOf,
  type ItemLogo,
  type MediaServer,
  type Session,
} from "@stationbreak/core";
import { base64FromBytes } from "../keystore/blobCodec";

// The logos of the guide's details panel (Fire `CachedGuideLogos` over `LogoCache`): fetched on demand with the session's own token through
// `MediaServer.logo`, one request per logo at a time, and the last `LOGO_CACHE_CAP` kept as ready-to-draw picture sources, so a programme seen
// again shows its logo at once. The cache belongs to one account (server and user): another's is emptied before anything is read or kept, so a
// logo is never handed to an account that did not fetch it. A failure is not kept: the next ask tries again, and the answer is "no logo".
// Nothing is logged. Not on disk (the Fire keeps them there): a logo is one small request, and nothing durable holds an account's pictures.

/** How tall a logo is asked for, in pixels (Fire `LOGO_HEIGHT_PX`). */
export const LOGO_HEIGHT_PX = 192;
/** How many logos are kept (Fire `DecodedLogos.CAPACITY`). */
export const LOGO_CACHE_CAP = 24;

export interface GuideLogos {
  /** The picture source of `logo` when it is already held for the signed-in account, else null. */
  cached(logo: ItemLogo): string | null;
  /** The picture source of `logo` (a `data:` URI), or null when none are signed in, the server has none or it could not say. Never rejects. */
  load(logo: ItemLogo): Promise<string | null>;
}

const keyOf = (logo: ItemLogo): string => `${logo.owner.value}|${logo.tag}`;
const accountOf = (session: Session): string =>
  `${session.server.id.value}|${session.userId.value}`;

export function createGuideLogos(
  server: Pick<MediaServer, "logo">,
  held: { current(): Session | null },
): GuideLogos {
  let account: string | null = null;
  const kept = new Map<string, string>();
  const flights = new Map<string, Promise<string | null>>();

  // The cache as it is for `session`: emptied first if it was another account's.
  const forSession = (session: Session | null): string | null => {
    const now = session === null ? null : accountOf(session);
    if (now !== account) {
      kept.clear();
      flights.clear();
      account = now;
    }
    return now;
  };

  const remember = (key: string, source: string): void => {
    kept.delete(key);
    kept.set(key, source);
    while (kept.size > LOGO_CACHE_CAP) {
      const oldest = kept.keys().next();
      if (oldest.done === true) break;
      kept.delete(oldest.value);
    }
  };

  const fetchOne = async (
    session: Session,
    logo: ItemLogo,
    key: string,
    owner: string,
  ): Promise<string | null> => {
    try {
      const answer = await server.logo(session, logo, LOGO_HEIGHT_PX);
      if (answer.kind !== "ok") return null;
      const mime = imageMimeOf(answer.value);
      if (mime === null) return null;
      const source = `data:${mime};base64,${base64FromBytes(answer.value)}`;
      // Kept only for the account that asked: one that left meanwhile has its own (emptied) cache.
      if (forSession(held.current()) === owner) remember(key, source);
      return source;
    } catch {
      return null;
    }
  };

  return {
    cached(logo) {
      forSession(held.current());
      const key = keyOf(logo);
      const source = kept.get(key);
      if (source === undefined) return null;
      remember(key, source);
      return source;
    },
    load(logo) {
      const session = held.current();
      const owner = forSession(session);
      if (session === null || owner === null) return Promise.resolve(null);
      const key = keyOf(logo);
      const have = kept.get(key);
      if (have !== undefined) return Promise.resolve(have);
      const flying = flights.get(key);
      if (flying !== undefined) return flying;
      const flight = fetchOne(session, logo, key, owner).finally(() => {
        if (flights.get(key) === flight) flights.delete(key);
      });
      flights.set(key, flight);
      return flight;
    },
  };
}
