// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

import { slottedFileKeyValueStore } from "../kids/slottedFileStore";
import { findFilePort } from "../platform/filePort";
import { LineupFileStore } from "./lineupFileStore";
import { LineupKeeper } from "./lineupKeeper";
import { SnapshotKeeper } from "./snapshotKeeper";

// Where the planned lineup is kept on this device: files, always (the lineup is about a megabyte at most, and the device store may
// be AsyncStorage on one run and files on the next: kids/slottedFileStore.ts), under the app's data directory. A device whose file
// system package cannot be loaded keeps none, and every start plans from nothing as it did before the lineup was stored.

let kept: LineupKeeper | null | undefined;
let keptSnapshots: SnapshotKeeper | null | undefined;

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
