import {
  SETTINGS_KINDS,
  SETTINGS_LABELS,
  groupsFor,
  openSheet,
  pressSheet,
  rowsOf,
} from "./settingsSheet";

// The Settings sheet's logic (Fire: GuideSettings.kt `SettingsRow` / `SettingsGroup`): Vega has the Library group's Libraries link and the
// Account group's Sign out so far. Libraries is there only where there is a server whose libraries can be changed.

describe("the Settings sheet", () => {
  it("has the Fire's Library group (Libraries, a link) above the Account group (Sign out, an action), in the Fire's order", () => {
    expect(groupsFor({ libraries: true })).toEqual([
      { flag: "Library", rows: ["libraries", "update"] },
      { flag: "Account", rows: ["signOut"] },
    ]);
    expect(SETTINGS_LABELS.libraries).toBe("Libraries");
    expect(SETTINGS_LABELS.update).toBe("Update library");
    expect(SETTINGS_LABELS.signOut).toBe("Sign out");
    expect(SETTINGS_KINDS).toEqual({
      libraries: "link",
      update: "action",
      signOut: "action",
    });
  });

  it("has no Libraries row where there is no server to change (the demo data): the Account group alone", () => {
    expect(groupsFor({ libraries: false })).toEqual([
      { flag: "Account", rows: ["signOut"] },
    ]);
    expect(rowsOf(groupsFor({ libraries: false }))).toEqual(["signOut"]);
  });

  it("opens on the first row; Up and Down move over the rows and stop at the ends; Select asks for the row; Back closes", () => {
    const rows = rowsOf(groupsFor({ libraries: true }));
    const first = openSheet(rows);
    expect(first.row).toBe("libraries");
    expect(pressSheet(first, "up", rows)).toEqual({
      state: first,
      effect: null,
    });
    const update = pressSheet(first, "down", rows).state;
    expect(update.row).toBe("update");
    expect(pressSheet(update, "select", rows).effect).toBe("update");
    const second = pressSheet(update, "down", rows).state;
    expect(second.row).toBe("signOut");
    expect(pressSheet(second, "down", rows)).toEqual({
      state: second,
      effect: null,
    });
    expect(pressSheet(second, "select", rows)).toEqual({
      state: second,
      effect: "signOut",
    });
    expect(pressSheet(first, "select", rows)).toEqual({
      state: first,
      effect: "libraries",
    });
    expect(pressSheet(first, "back", rows)).toEqual({
      state: first,
      effect: "close",
    });
  });
});
