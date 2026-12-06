import React, { createContext, useContext, useMemo } from "react";
import type { ChannelChangeStyle } from "./channelChange";

// The viewer's channel-change style for the live screen under it (read with the other preferences by `ViewerPreferencesHost`). Where nothing
// provides it (tests, previews) it is the stand-by card and changing it does nothing.

interface Value {
  readonly style: ChannelChangeStyle;
  readonly setStyle: (style: ChannelChangeStyle) => void;
}

const ChannelChangeContext = createContext<Value>({
  style: "stan",
  setStyle: () => undefined,
});

/** Gives the screens under it the viewer's style (the host reads it and draws nothing until it has). */
export function ChannelChangeProvider({
  style,
  setStyle,
  children,
}: Value & { readonly children: React.ReactNode }) {
  const context = useMemo(() => ({ style, setStyle }), [style, setStyle]);
  return (
    <ChannelChangeContext.Provider value={context}>
      {children}
    </ChannelChangeContext.Provider>
  );
}

export const useChannelChange = (): Value => useContext(ChannelChangeContext);
