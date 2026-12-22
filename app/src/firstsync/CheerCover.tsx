// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React, { useEffect, useLayoutEffect, useRef } from "react";
import { StyleSheet, View } from "react-native";
import { useTVEventHandler } from "@amazon-devices/react-native-kepler";
import { setOpeningCover } from "../stan/openingGate";
import { StanFrozen } from "../stan/useLoop";
import { FirstSyncScreen } from "./FirstSyncScreen";

// The first sync's cheer held over live TV (the Fire app's `CheerCover`, `SetupHandOver`): the cheer's last frame stays up while live TV is built and
// tunes beneath it, so the first session ends on a programme and not on a stand-by card. It lifts, with no fade (Fire's does not), when live TV stops
// standing by (the parent calls `onLift`), on a key or Back (which goes no further: the screens beneath hear nothing, `openingGate.ts`), or after
// `CHEER_COVER_WAIT_MS`, so a slow tune never leaves it up. Stan holds the frame the cheer last drew (`at`, ms
// into its loops, as `FirstSyncScreen` reports it).

/** How long the cheer may stay over live TV waiting for its picture (Fire `SETUP_HAND_OVER_WAIT`). */
export const CHEER_COVER_WAIT_MS = 5000;

export const CheerCover = ({
  at,
  onLift,
}: {
  readonly at: number;
  readonly onLift: () => void;
}) => {
  const lift = useRef(onLift);
  lift.current = onLift;
  // The gate says "covered" to every screen beneath, and Back is the cover's. The opening's host (always mounted) sees the keys for the gate.
  useLayoutEffect(() => {
    setOpeningCover(true, () => {
      lift.current();
      return true;
    });
    return () => setOpeningCover(false);
  }, []);
  useEffect(() => {
    const id = setTimeout(() => lift.current(), CHEER_COVER_WAIT_MS);
    // However it goes (the screen left live TV, say), the parent's flag goes with it.
    return () => {
      clearTimeout(id);
      lift.current();
    };
  }, []);
  useTVEventHandler((event) => {
    if (event.eventKeyAction !== 1 && event.eventType !== "back") {
      lift.current();
    }
  });
  return (
    <View
      style={StyleSheet.absoluteFill}
      pointerEvents="none"
      aria-hidden
      importantForAccessibility="no-hide-descendants"
    >
      <StanFrozen.Provider value={at}>
        <FirstSyncScreen progress={null} cheering still />
      </StanFrozen.Provider>
    </View>
  );
};
