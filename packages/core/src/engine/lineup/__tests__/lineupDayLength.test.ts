// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
import { epochMs } from "../../../model/schedule";
import { schedulerSettingsFromRules } from "../../schedulerSettingsFromRules";
import { NO_LIBRARY, NO_NAMES, SERVER } from "../../../testing/catalogFixtures";
import { RecipeResolver } from "../recipeResolver";
import { StarterCatalog } from "../starterCatalog";

// Ported from LineupDayLengthTest.kt: `LineupDay` takes the lineup's day to be `RecipeResolver.DAY_MS` long. Every
// starter and leftovers channel the shipped catalog resolves to must have that epoch, so a catalog that changes a
// recipe's timing fails here, loudly.

describe("LineupDayLength", () => {
  it("everyResolvedStarterAndLeftoversChannelHasTheLineupsDayLength", () => {
    for (const offset of [0, -300, 330]) {
      for (const recipe of StarterCatalog.recipes) {
        const rules = RecipeResolver.resolve(
          recipe,
          SERVER,
          offset,
          NO_NAMES,
          NO_LIBRARY,
        );
        expect({
          key: recipe.key,
          epochMs: epochMs(schedulerSettingsFromRules(rules)),
        }).toEqual({ key: recipe.key, epochMs: RecipeResolver.DAY_MS });
      }
      for (const recipe of StarterCatalog.leftovers) {
        const settings = RecipeResolver.leftoversSettings(
          recipe,
          SERVER,
          offset,
        );
        expect({ key: recipe.key, epochMs: epochMs(settings) }).toEqual({
          key: recipe.key,
          epochMs: RecipeResolver.DAY_MS,
        });
      }
    }
  });
});
