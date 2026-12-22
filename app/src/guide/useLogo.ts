// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { useEffect, useState } from "react";
import type { ItemLogo } from "@stationbreak/core";
import type { GuideLogo, GuideLogos } from "./guideLogos";

/**
 * The picture source of `logo`, or null until it is held. One already held is returned on the very render that asks (so a programme seen again
 * shows its logo at once, with no fade); one that is not is asked for, and arrives later. No `logo` or no `logos` is always null.
 */
export function useLogo(
  logo: ItemLogo | null,
  logos: GuideLogos | undefined,
): GuideLogo | null {
  const [fetched, setFetched] = useState<{
    readonly owner: string;
    readonly tag: string;
    readonly source: GuideLogo;
  } | null>(null);
  useEffect(() => {
    if (logo === null || logos === undefined) return undefined;
    if (logos.cached(logo) !== null) return undefined;
    let current = true;
    void logos.load(logo).then((source) => {
      if (current && source !== null) {
        setFetched({ owner: logo.owner.value, tag: logo.tag, source });
      }
    });
    return () => {
      current = false;
    };
  }, [logo, logos]);
  if (logo === null || logos === undefined) return null;
  return (
    logos.cached(logo) ??
    (fetched?.owner === logo.owner.value && fetched.tag === logo.tag
      ? fetched.source
      : null)
  );
}
