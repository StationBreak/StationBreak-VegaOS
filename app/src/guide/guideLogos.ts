// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import {
  imageMimeOf,
  type ItemLogo,
  type MediaServer,
  type Session,
} from "@stationbreak/core";
import { trace } from "../debugTrace";
import { base64FromBytes } from "../keystore/blobCodec";
import { imageSizeOf } from "./imageSize";
import { deviceLogos } from "../lineup/deviceLineups";
import type { LogoStore } from "./logoStore";

// The logos of the guide's details panel (Fire `CachedGuideLogos` over `LogoCache`): fetched on demand with the session's own token through
// `MediaServer.logo`, one request per logo at a time, and the last `LOGO_CACHE_CAP` kept as ready-to-draw picture sources, so a programme seen
// again shows its logo at once. The cache belongs to one account (server and user): another's is emptied before anything is read or kept, so a
// logo is never handed to an account that did not fetch it. A picture refused for its size is kept as "no logo", so it is not downloaded
// again; any other failure is not kept, and the next ask tries again. Only a fixed debug word is traced, for a refusal. The picture's bytes are also kept on disk (logoStore.ts), so a later start asks the server for none of them.

/** How tall a logo is asked for, in pixels (Fire `LOGO_HEIGHT_PX`). */
export const LOGO_HEIGHT_PX = 192;
/** How many ready-to-draw logos are held in memory (Fire `DecodedLogos.CAPACITY`). */
export const LOGO_CACHE_CAP = 24;

/** The most a logo may claim to be (Fire `AndroidLogoDecoder`): it was asked for 192 pixels tall, and a few bytes can claim a huge picture. */
const MAX_WIDTH = 2_048;
const MAX_HEIGHT = 512;
const MAX_PIXELS = 1_000_000;

/** A logo ready to draw: its picture source and the size its own header states. */
export interface LogoPicture {
  readonly uri: string;
  readonly width: number;
  readonly height: number;
}

export interface GuideLogos {
  /** The picture of `logo` when it is already held for the signed-in account, else null. */
  cached(logo: ItemLogo): LogoPicture | null;
  /** The picture of `logo` (a `data:` URI), or null when none are signed in, the server has none, it could not say, or it is no logo to draw. Never rejects. */
  load(logo: ItemLogo): Promise<LogoPicture | null>;
}

const keyOf = (logo: ItemLogo): string => `${logo.owner.value}|${logo.tag}`;
const accountOf = (session: Session): string =>
  `${session.server.id.value}|${session.userId.value}`;

export function createGuideLogos(
  server: Pick<MediaServer, "logo">,
  held: { current(): Session | null },
  disk: LogoStore | null = deviceLogos(),
): GuideLogos {
  let account: string | null = null;
  const kept = new Map<string, LogoPicture | null>(); // null: refused for its size
  const flights = new Map<string, Promise<LogoPicture | null>>();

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

  const remember = (key: string, source: LogoPicture | null): void => {
    kept.delete(key);
    kept.set(key, source);
    while (kept.size > LOGO_CACHE_CAP) {
      const oldest = kept.keys().next();
      if (oldest.done === true) break;
      kept.delete(oldest.value);
    }
  };

  // The picture `bytes` draw, or null when they are no picture, or one refused for its size.
  const pictureOf = (
    bytes: Uint8Array,
  ): LogoPicture | "notImage" | "refused" => {
    const mime = imageMimeOf(bytes);
    if (mime === null) return "notImage";
    const size = imageSizeOf(bytes);
    if (
      size === null ||
      size.width > MAX_WIDTH ||
      size.height > MAX_HEIGHT ||
      size.width * size.height > MAX_PIXELS
    )
      return "refused";
    return {
      uri: `data:${mime};base64,${base64FromBytes(bytes)}`,
      ...size,
    };
  };

  const fetchOne = async (
    session: Session,
    logo: ItemLogo,
    key: string,
    owner: string,
  ): Promise<LogoPicture | null> => {
    // Kept only for the account that asked: one that left meanwhile has its own (emptied) cache.
    const stillAsked = (): boolean => forSession(held.current()) === owner;
    try {
      // On disk the height is part of the name: the same image at another size is another file.
      const name = `${key}|h${LOGO_HEIGHT_PX}`;
      if (disk !== null) {
        const saved = await disk.get(owner, name);
        const picture = saved === null ? "notImage" : pictureOf(saved);
        // A file that no longer draws is asked for again, and written over.
        if (typeof picture !== "string") {
          if (stillAsked()) remember(key, picture);
          return picture;
        }
      }
      const answer = await server.logo(session, logo, LOGO_HEIGHT_PX);
      if (answer.kind !== "ok") return null;
      const picture = pictureOf(answer.value);
      if (picture === "notImage") return null;
      if (picture === "refused") trace("guide:logo", "unsized");
      const source = picture === "refused" ? null : picture;
      if (stillAsked()) {
        remember(key, source);
        // Not awaited: the picture is drawn without waiting for the disk.
        if (source !== null) void disk?.put(owner, name, answer.value);
      }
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
