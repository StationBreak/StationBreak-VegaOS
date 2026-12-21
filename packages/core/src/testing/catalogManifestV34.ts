// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { CatalogManifest } from "./catalogManifest";
import { CATALOG_MANIFEST_V33 } from "./catalogManifestV33";

/**
 * The starter catalog as it shipped at version 34 (rules format 7, ADR-0035): the recipes are unchanged, so it is
 * version 33 entry for entry; the bump makes the planner resolve every unedited starter again at format 7. Never edit it
 * (see `CatalogManifestTest`).
 */
export const CATALOG_MANIFEST_V34: CatalogManifest = {
  ...CATALOG_MANIFEST_V33,
  version: 34,
};
