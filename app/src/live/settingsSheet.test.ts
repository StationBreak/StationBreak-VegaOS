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
      { flag: "Picture", rows: ["appearance", "screenFit"] },
      { flag: "Playback", rows: ["channelChange"] },
      { flag: "Library", rows: ["libraries", "update"] },
      { flag: "Account", rows: ["signOut"] },
    ]);
    expect(SETTINGS_LABELS.appearance).toBe("Appearance");
    expect(SETTINGS_LABELS.screenFit).toBe("Screen fit");
    expect(SETTINGS_LABELS.channelChange).toBe("When changing channel");
    expect(SETTINGS_LABELS.libraries).toBe("Libraries");
    expect(SETTINGS_LABELS.update).toBe("Update library");
    expect(SETTINGS_LABELS.signOut).toBe("Sign out");
    expect(SETTINGS_KINDS).toEqual({
      appearance: "choice",
      screenFit: "choice",
      channelChange: "choice",
      libraries: "link",
      update: "action",
      signOut: "action",
    });
  });

  it("has no Libraries row where there is no server to change (the demo data): the Picture and Account groups", () => {
    expect(groupsFor({ libraries: false })).toEqual([
      { flag: "Picture", rows: ["appearance", "screenFit"] },
      { flag: "Playback", rows: ["channelChange"] },
      { flag: "Account", rows: ["signOut"] },
    ]);
    expect(rowsOf(groupsFor({ libraries: false }))).toEqual([
      "appearance",
      "screenFit",
      "channelChange",
      "signOut",
    ]);
  });

  it("opens on the first row; Up and Down move over the rows and stop at the ends; Select asks for the row; Back closes", () => {
    const rows = rowsOf(groupsFor({ libraries: true }));
    const top = openSheet(rows);
    expect(top.row).toBe("appearance");
    expect(pressSheet(top, "up", rows)).toEqual({ state: top, effect: null });
    expect(pressSheet(top, "select", rows).effect).toBe("appearance");
    const fit = pressSheet(top, "down", rows).state;
    expect(fit.row).toBe("screenFit");
    expect(pressSheet(fit, "select", rows).effect).toBe("screenFit");
    const change = pressSheet(fit, "down", rows).state;
    expect(change.row).toBe("channelChange");
    expect(pressSheet(change, "select", rows).effect).toBe("channelChange");
    const first = pressSheet(change, "down", rows).state;
    expect(first.row).toBe("libraries");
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
