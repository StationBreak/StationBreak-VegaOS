// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
//
// The programme details over the picture (Fire `ProgramInfoOverlay`, core/ui, v1.0.0): the Select banner's Info, or the remote's Info
// key with a banner up. Always Dark. The banner's words are there at once; the server's overview, year, genres and runtime follow, with
// a skeleton until they do, and nothing is said when they never come. Back closes it.

import React, { useEffect, useRef, useState } from "react";
import { ScrollView, View, useWindowDimensions } from "react-native";
import type { ItemDetails } from "@stationbreak/core";
import { slotOf } from "../guide/guideDetails";
import { EdgeFade, FADE_OPACITIES } from "../layout/EdgeFade";
import type { LoadDetails } from "../guide/useItemDetails";
import { GUIDE_COLORS, withAlpha } from "../layout/guideTheme";
import { useSafeInsets } from "../layout/ScreenFitContext";
import { Text } from "../layout/Text";
import { guideProse, guideText } from "../layout/typography";
import { chromeSurface } from "./chromeSurface";
import { oneLine } from "./oneLine";
import { edgeFadesFor } from "./settingsSheet";
import { bannerNumber, type TuneBannerData } from "./TuneBanner";

/** The overview shows six lines, and Up and Down move it three (Fire `OVERVIEW_MAX_LINES`, `OVERVIEW_STEP_LINES`). */
const LINES = 6;
const STEP_LINES = 3;
/** A clipped edge of the overview fades over this much of the box (Fire `FADE_FRACTION`). */
const FADE_FRACTION = 0.25;
/** The skeleton's bars, as parts of the panel's width (Fire `SKELETON_WIDTHS`). */
const SKELETON = ["100%", "92%", "60%"] as const;

/** Moves the overview one step; false when it all shows, so the key is still a channel key. */
export type OverviewStep = (forward: boolean) => boolean;

/** "1995 · Drama, Crime · 118 min", or null with none of the three. */
function detailLine(details: ItemDetails): string | null {
  const parts = [
    details.productionYear?.toString(),
    details.genres.join(", "),
    details.runtime === null ? null : `${details.runtime / 60_000n} min`,
  ].filter((part) => part !== null && part !== undefined && part !== "");
  return parts.length === 0 ? null : parts.join(" · ");
}

export function InfoPanel({
  banner,
  itemId,
  load,
  stepRef,
}: {
  readonly banner: TuneBannerData;
  readonly itemId: string | null;
  readonly load: LoadDetails | undefined;
  readonly stepRef: React.MutableRefObject<OverviewStep | null>;
}) {
  const { width } = useWindowDimensions();
  const insets = useSafeInsets();
  // Design pixels, two to Fire's dp, scaled to the window.
  const s = (px: number) => Math.round((px * width) / 1920);
  const colors = GUIDE_COLORS.dark;
  const [answer, setAnswer] = useState<{
    readonly details: ItemDetails | null;
  } | null>(null);
  const asks = itemId !== null && load !== undefined;
  useEffect(() => {
    if (itemId === null || load === undefined) return undefined;
    let current = true;
    load(itemId).then(
      (details) => {
        if (current) setAnswer({ details });
      },
      () => {
        if (current) setAnswer({ details: null });
      },
    );
    return () => {
      current = false;
    };
  }, [itemId, load]);
  const details = answer?.details ?? null;

  const scroll = useRef<ScrollView>(null);
  const sizes = useRef({ view: 0, content: 0, at: 0 });
  // Which edges of the overview have more behind them (Fire `fadeClippedEdges`).
  const [fades, setFades] = useState({ top: false, bottom: false });
  const fade = () => {
    const { view, content, at } = sizes.current;
    const next = edgeFadesFor(at, view, content);
    setFades((now) =>
      now.top === next.top && now.bottom === next.bottom ? now : next,
    );
  };
  const stripHeight = (s(36) * LINES * FADE_FRACTION) / FADE_OPACITIES.length;
  stepRef.current = (forward) => {
    const { view, content, at } = sizes.current;
    const end = content - view;
    if (end <= 0) return false;
    const step = s(36) * STEP_LINES;
    const to = Math.min(end, Math.max(0, at + (forward ? step : -step)));
    sizes.current.at = to;
    scroll.current?.scrollTo({ y: to, animated: false });
    fade();
    return true;
  };
  useEffect(
    () => () => {
      stepRef.current = null;
    },
    [stepRef],
  );

  const small = {
    ...guideText(),
    ...oneLine(s(22)),
    color: colors.textSecondary,
  };
  const extra = details === null ? null : detailLine(details);
  const safeWidth = width - insets.left - insets.right;
  return (
    <View
      testID="info-panel"
      aria-live="polite"
      style={{
        position: "absolute",
        left: insets.left,
        bottom: insets.bottom,
        // 65% of the safe width, within Fire's 480 and 600 dp.
        width: Math.min(s(1200), Math.max(s(960), safeWidth * 0.65)),
        paddingHorizontal: s(48),
        paddingVertical: s(40),
        rowGap: s(12),
        ...chromeSurface(s),
        backgroundColor: withAlpha(colors.page, 0.96),
      }}
    >
      <Text numberOfLines={1} style={[small, guideText("500")]}>
        {`${bannerNumber(banner.channel)} · ${banner.name}`}
      </Text>
      <Text
        numberOfLines={2}
        style={{
          ...guideText("600"),
          fontSize: s(48),
          lineHeight: s(56),
          color: colors.textPrimary,
        }}
      >
        {banner.title ?? ""}
      </Text>
      {banner.episode !== null && !banner.filmYear && (
        <Text
          numberOfLines={1}
          style={{
            ...guideText("500"),
            ...oneLine(s(26)),
            color: colors.textPrimary,
          }}
        >
          {banner.episode}
        </Text>
      )}
      {banner.startMs !== null && banner.endMs !== null && (
        <Text numberOfLines={1} style={small}>
          {slotOf(banner.startMs, banner.endMs)}
        </Text>
      )}
      {extra !== null && (
        <Text numberOfLines={1} style={small}>
          {extra}
        </Text>
      )}
      {details !== null && details.overview !== null && (
        <View style={{ marginTop: s(8) }}>
          <ScrollView
            ref={scroll}
            focusable={false}
            style={{ maxHeight: s(36) * LINES, flexGrow: 0 }}
            onLayout={(e) => {
              sizes.current.view = e.nativeEvent.layout.height;
              fade();
            }}
            onContentSizeChange={(_, height) => {
              sizes.current.content = height;
              fade();
            }}
          >
            <Text
              testID="info-overview"
              style={{
                ...guideProse(s(26)),
                lineHeight: s(36),
                color: colors.textPrimary,
              }}
            >
              {details.overview}
            </Text>
          </ScrollView>
          {fades.top && (
            <EdgeFade
              edge="top"
              color={colors.page}
              stripHeight={stripHeight}
              id="info-fade-top"
            />
          )}
          {fades.bottom && (
            <EdgeFade
              edge="bottom"
              color={colors.page}
              stripHeight={stripHeight}
              id="info-fade-bottom"
            />
          )}
        </View>
      )}
      {asks && answer === null && (
        <View
          accessibilityLabel="Loading details"
          style={{ marginTop: s(8), rowGap: s(16) }}
        >
          {SKELETON.map((part) => (
            <View
              key={part}
              style={{
                width: part,
                height: s(24),
                backgroundColor: withAlpha(colors.textPrimary, 0.12),
              }}
            />
          ))}
        </View>
      )}
      <Text numberOfLines={1} style={small}>
        Back to close
      </Text>
    </View>
  );
}
