// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import type { CatalogManifest } from "./catalogManifest";
import { CATALOG_MANIFEST_V32 } from "./catalogManifestV32";

/**
 * The starter catalog as it shipped at version 33 (rules format 6, ADR-0034): the recipes are unchanged, so it is
 * version 32 entry for entry; the bump makes the planner resolve every unedited starter again at format 6. Never edit it
 * (see `CatalogManifestTest`).
 */
export const CATALOG_MANIFEST_V33: CatalogManifest = {
  ...CATALOG_MANIFEST_V32,
  version: 33,
};
