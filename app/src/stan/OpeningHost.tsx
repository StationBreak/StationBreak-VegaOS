// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import React, { useCallback, useLayoutEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useTVEventHandler } from "@amazon-devices/react-native-kepler";
import { StanOpening } from "./StanOpening";
import { OpeningCovers, openingSawKey, setOpeningCover } from "./openingGate";

// Stan's opening over the app's first screen (the Fire app's `AppNavGraph`, `OpeningCover`): the app starts and routes underneath, and the opening is
// drawn over it until it has somewhere to go and the name is in, then dissolves away. It plays once per start of the app: a lost session that brings
// the launch screen back later does not show it again.
//
// While it covers: the screen beneath is hidden from a screen reader; any key but Back skips it; Back does nothing until there is a screen to go
// to (an accidental press never leaves the app), then skips it too. A screen that has something to say (an error with Retry) says so with
// "needsScreen", and the opening leaves at once.

/** What the app tells the opening about its launch. */
export type LaunchState =
  /** Still checking the stored setup: nothing to show yet. */
  | "waiting"
  /** A screen has been chosen. */
  | "ready"
  /** The screen has a problem to show: the opening leaves at once. */
  | "needsScreen";

type Phase = "playing" | "dissolving" | "gone";

export function OpeningHost({
  children,
}: {
  readonly children: (
    onLaunch: (state: LaunchState) => void,
  ) => React.ReactNode;
}) {
  const [phase, setPhase] = useState<Phase>("playing");
  const [ready, setReady] = useState(false);
  const [skip, setSkip] = useState(false);
  const onLaunch = useCallback((state: LaunchState) => {
    if (state === "waiting") return;
    setReady(true);
    if (state === "needsScreen") setSkip(true);
  }, []);
  const covering = phase === "playing";

  // The screens beneath hear no key and no Back while it covers (`openingGate.ts`), and Back is this one's: nothing before there is a screen to go
  // to, so an accidental press never leaves the app, then a skip.
  useLayoutEffect(() => {
    setOpeningCover(covering, () => {
      if (ready) setSkip(true);
      return true;
    });
    return () => setOpeningCover(false);
  }, [covering, ready]);
  // Any key but a release skips it (Back is the gate's; the remote's volume is the platform's).
  useTVEventHandler((event) => {
    openingSawKey(event);
    if (covering && event.eventKeyAction !== 1 && event.eventType !== "back") {
      setSkip(true);
    }
  });

  return (
    <View style={StyleSheet.absoluteFill}>
      <View
        style={StyleSheet.absoluteFill}
        aria-hidden={covering}
        importantForAccessibility={covering ? "no-hide-descendants" : "auto"}
      >
        <OpeningCovers.Provider value={covering}>
          {children(onLaunch)}
        </OpeningCovers.Provider>
      </View>
      {phase !== "gone" && (
        <StanOpening
          appReady={ready}
          skip={skip}
          onHandOver={() => setPhase("dissolving")}
          onDissolved={() => setPhase("gone")}
        />
      )}
    </View>
  );
}
