// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { useEffect, useMemo, useRef, useState } from "react";
import type { ChannelLibrary } from "./channelSources";

/** Reads the server's libraries; null when they can't be read. */
export type ReadLibraries = () => Promise<
  readonly { readonly id: string; readonly name: string }[] | null
>;

/** `library` with the server's names for its libraries, read once as the screen opens. */
export function useNamedLibrary<L extends ChannelLibrary | undefined>(
  library: L,
  read: ReadLibraries | undefined,
): L {
  const [libraryNames, setLibraryNames] =
    useState<ChannelLibrary["libraryNames"]>(undefined);
  const first = useRef(read);
  useEffect(() => {
    let open = true;
    void first
      .current?.()
      .catch(() => null)
      .then((list) => {
        if (open)
          setLibraryNames(
            list && new Map(list.map((l) => [l.id, l.name] as const)),
          );
      });
    return () => {
      open = false;
    };
  }, []);
  return useMemo(
    () =>
      library === undefined || libraryNames === undefined
        ? library
        : { ...library, libraryNames },
    [library, libraryNames],
  );
}
