// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React, { useCallback, useMemo, useState } from "react";
import { View } from "react-native";
import { fitSlots, overviewRoom, type PanelSlotKey } from "./panelFit";

// The lines of the details panel in a column that keeps what fits (Fire `PanelColumn`, GuidePanel.kt): every line is laid out, so its natural height
// is known, and the ones `fitSlots` leaves out are taken out of the flow whole, unseen and unread, never clipped through a glyph. They stay
// laid out, so they come back by themselves when there is room again. The overview takes what the kept lines leave.

/** One line of the panel: `lead` is the space above it that goes with it (it is kept or dropped with the line). */
export interface PanelSlot<K extends string = PanelSlotKey> {
  readonly key: K;
  readonly lead?: number;
  readonly node: React.ReactNode;
}

const DROPPED = {
  position: "absolute",
  left: 0,
  right: 0,
  top: 0,
  opacity: 0,
} as const;

export function PanelBody<K extends string = PanelSlotKey>({
  slots,
  room,
  overview,
  order,
}: {
  /** In the order they are drawn. */
  readonly slots: readonly PanelSlot<K>[];
  /** The keep order, for slots that are not the programme panel's own. */
  readonly order?: readonly K[];
  /** The height the body has, or null while it is not known (everything is then drawn, and clipped). */
  readonly room: number | null;
  /** The overview, given the room it has (see `overviewRoom`); null for none. */
  readonly overview: ((room: number | null) => React.ReactNode) | null;
}) {
  const [heights, setHeights] = useState<Partial<Record<K, number>>>({});
  const measure = useCallback((key: K, height: number) => {
    setHeights((held) =>
      held[key] === height ? held : { ...held, [key]: height },
    );
  }, []);
  const present = useMemo(
    () => new Set(slots.map((slot) => slot.key)),
    [slots],
  );
  const fit = fitSlots(present, heights, room, order);
  return (
    <>
      {slots.map(({ key, lead, node }) => {
        const kept = fit.kept.has(key);
        return (
          <View
            key={key}
            testID={`panel-slot-${key}`}
            style={[kept ? null : DROPPED, lead ? { paddingTop: lead } : null]}
            pointerEvents={kept ? undefined : "none"}
            importantForAccessibility={kept ? "auto" : "no-hide-descendants"}
            accessibilityElementsHidden={!kept}
            onLayout={(e) => measure(key, e.nativeEvent.layout.height)}
          >
            {node}
          </View>
        );
      })}
      {overview?.(overviewRoom(room, fit))}
    </>
  );
}
