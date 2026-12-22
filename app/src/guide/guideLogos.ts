// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  imageMimeOf,
  type ItemLogo,
  type MediaServer,
  type Session,
} from "@stationbreak/core";
import { trace } from "../debugTrace";
import { base64FromBytes } from "../keystore/blobCodec";
import { imageSize, type ImageSize } from "./imageSize";

// The logos of the guide's details panel (Fire `CachedGuideLogos` over `LogoCache`): fetched on demand with the session's own token through
// `MediaServer.logo`, one request per logo at a time, and the last `LOGO_CACHE_CAP` kept as ready-to-draw picture sources, so a programme seen
// again shows its logo at once. The cache belongs to one account (server and user): another's is emptied before anything is read or kept, so a
// logo is never handed to an account that did not fetch it. A picture refused for its size is kept as "no logo", so it is not downloaded again; any other failure is not kept, and the next ask tries again.
// Only a fixed debug word is traced, for a logo whose size is unreadable or refused. Not on disk (the Fire keeps them there): a logo is one small request, and nothing durable holds an account's pictures.

/** How tall a logo is asked for, in pixels (Fire `LOGO_HEIGHT_PX`). */
export const LOGO_HEIGHT_PX = 192;
/** How many logos are kept (Fire `DecodedLogos.CAPACITY`). */
export const LOGO_CACHE_CAP = 24;

/** The largest picture drawn (Fire `AndroidLogoDecoder`): a few compressed kilobytes must not become a huge bitmap. */
const MAX_WIDTH = 2048;
const MAX_HEIGHT = 512;
const MAX_PIXELS = 1_000_000;

/** A logo ready to draw: its `data:` URI and the pixel size its own header states. */
export interface GuideLogo extends ImageSize {
  readonly uri: string;
}

export interface GuideLogos {
  /** The picture of `logo` when it is already held for the signed-in account, else null. */
  cached(logo: ItemLogo): GuideLogo | null;
  /** The picture of `logo`, or null when none are signed in, the server has none, it could not say or it is unusable. Never rejects. */
  load(logo: ItemLogo): Promise<GuideLogo | null>;
}

const keyOf = (logo: ItemLogo): string => `${logo.owner.value}|${logo.tag}`;
const accountOf = (session: Session): string =>
  `${session.server.id.value}|${session.userId.value}`;

export function createGuideLogos(
  server: Pick<MediaServer, "logo">,
  held: { current(): Session | null },
): GuideLogos {
  let account: string | null = null;
  const kept = new Map<string, GuideLogo | null>(); // null: refused for its size
  const flights = new Map<string, Promise<GuideLogo | null>>();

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

  const remember = (key: string, source: GuideLogo | null): void => {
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
  ): Promise<GuideLogo | null> => {
    try {
      const answer = await server.logo(session, logo, LOGO_HEIGHT_PX);
      if (answer.kind !== "ok") return null;
      const mime = imageMimeOf(answer.value);
      if (mime === null) return null;
      const size = imageSize(answer.value);
      const refused =
        size === null ||
        size.width > MAX_WIDTH ||
        size.height > MAX_HEIGHT ||
        size.width * size.height > MAX_PIXELS;
      if (refused) trace("guide:logo", "unsized");
      const source = refused
        ? null
        : {
            uri: `data:${mime};base64,${base64FromBytes(answer.value)}`,
            ...size,
          };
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
      // A refusal is touched too, so it stays as long as it is asked for.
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
