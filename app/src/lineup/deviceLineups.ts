// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { PersistedDays } from "@stationbreak/core/src/engine/lineup/persistedDays";
import { slottedFileKeyValueStore } from "../kids/slottedFileStore";
import { findFilePort } from "../platform/filePort";
import { LineupFileStore } from "./lineupFileStore";
import { LineupKeeper } from "./lineupKeeper";
import { APP_VERSION } from "../session/client";
import { DayKeeper, traceDays } from "./dayKeeper";
import { SnapshotKeeper } from "./snapshotKeeper";

// Where the planned lineup is kept on this device: files, always (the lineup is about a megabyte at most, and the device store may
// be AsyncStorage on one run and files on the next: kids/slottedFileStore.ts), under the app's data directory. A device whose file
// system package cannot be loaded keeps none, and every start plans from nothing as it did before the lineup was stored.

let kept: LineupKeeper | null | undefined;
let keptSnapshots: SnapshotKeeper | null | undefined;
let keptDays: { store: DayKeeper; days: PersistedDays } | null | undefined;

/** The device's lineup keeper, made on first use, or null when the device has no file system. */
export function deviceLineups(): LineupKeeper | null {
  if (kept !== undefined) return kept;
  const files = findFilePort();
  kept =
    files === null
      ? null
      : new LineupKeeper(new LineupFileStore(slottedFileKeyValueStore(files)));
  return kept;
}

/** The device's library snapshot keeper (lineup/snapshotKeeper.ts), in files like the lineup, or null when the device has no file system. */
export function deviceSnapshots(): SnapshotKeeper | null {
  if (keptSnapshots !== undefined) return keptSnapshots;
  const files = findFilePort();
  keptSnapshots =
    files === null ? null : new SnapshotKeeper(slottedFileKeyValueStore(files));
  return keptSnapshots;
}

function dayKeeperOnDevice() {
  if (keptDays !== undefined) return keptDays;
  const files = findFilePort();
  if (files === null) {
    keptDays = null;
  } else {
    const store = new DayKeeper(slottedFileKeyValueStore(files));
    keptDays = {
      store,
      days: new PersistedDays(store, APP_VERSION, traceDays),
    };
  }
  return keptDays;
}

/** The device's built days (lineup/dayKeeper.ts, Fire's `PersistedDays`), in files like the lineup, or null when the device has no file system. */
export function deviceDays(): PersistedDays | null {
  return dayKeeperOnDevice()?.days ?? null;
}

/**
 * What a sign-out clears of the library kept for the next start: the snapshot and the built days that were made from it (Fire's
 * `AccountCaches`: the library cache and the day store are cleared together). Null when the device keeps neither.
 */
export function deviceLibraryCache(): { clear(): Promise<unknown> } | null {
  const snapshots = deviceSnapshots();
  const days = dayKeeperOnDevice();
  if (snapshots === null && days === null) return null;
  return {
    clear: () => Promise.all([snapshots?.clear(), days?.store.clear()]),
  };
}

/**
 * Reset channels forgets what the viewer chose: the v1 choices and, with them, the stored lineup that carries the same choices as
 * its marks. True when neither remains. A sign-out forgets neither, as before. Both are tried even when the first fails.
 */
export async function forgetViewerState(
  forgetChoices: () => Promise<boolean>,
  lineups: Pick<LineupKeeper, "forget"> | null,
  server: string,
  user: string,
): Promise<boolean> {
  const choices = await forgetChoices();
  const lineup = lineups === null ? true : await lineups.forget(server, user);
  return choices && lineup;
}
