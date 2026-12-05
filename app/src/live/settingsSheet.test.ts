import {
  SETTINGS_GROUPS,
  SETTINGS_LABELS,
  openSheet,
  pressSheet,
} from "./settingsSheet";

// The Settings sheet's logic (Fire: GuideSettings.kt `SettingsRow` / `SettingsGroup`, which Vega starts with the Account group's one row).

describe("the Settings sheet", () => {
  it("has the Fire's Account group with its Sign out row, and opens on it", () => {
    expect(SETTINGS_GROUPS).toEqual([{ flag: "Account", rows: ["signOut"] }]);
    expect(SETTINGS_LABELS.signOut).toBe("Sign out");
    expect(openSheet().row).toBe("signOut");
  });

  it("Select on a row asks for that row; Back closes; Up and Down stay on the only row", () => {
    const s = openSheet();
    expect(pressSheet(s, "select")).toEqual({ state: s, effect: "signOut" });
    expect(pressSheet(s, "back")).toEqual({ state: s, effect: "close" });
    expect(pressSheet(s, "up")).toEqual({ state: s, effect: null });
    expect(pressSheet(s, "down")).toEqual({ state: s, effect: null });
  });
});
