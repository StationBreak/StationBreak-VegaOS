import { spokenHint } from "../layout/keyHints";
import {
  LOCKED_NOTE,
  SETTINGS_KINDS,
  capOptions,
  familyArrow,
  familyOkHint,
  familySelect,
  familyValue,
  isInert,
  type FamilyView,
  type SettingsRow,
  SETTINGS_LABELS,
  groupsFor,
  helpOf,
  hintsOf,
  choiceArrow,
  edgeFadesFor,
  rowsHeightFor,
  windowOffsetFor,
  noteClearOffset,
  scrollTargetFor,
  spokenHelp,
  openSheet,
  pressSheet,
  rowsOf,
} from "./settingsSheet";
import { FADE_OPACITIES } from "../layout/EdgeFade";
import { familyViewOf } from "../kids/useFamilyMode";

// The Settings sheet's logic (Fire: GuideSettings.kt `SettingsRow` / `SettingsGroup`): Vega has the Library group's Libraries link and the
// Account group's Sign out so far. Libraries is there only where there is a server whose libraries can be changed.

describe("the Settings sheet", () => {
  it("has the Fire's Library group (Libraries, a link) above the Account group (Sign out, an action), in the Fire's order", () => {
    expect(groupsFor({ libraries: true })).toEqual([
      { flag: "Picture", rows: ["appearance", "screenFit"] },
      { flag: "Playback", rows: ["channelChange"] },
      { flag: "Library", rows: ["libraries", "update"] },
      { flag: "Account", rows: ["signOut"] },
      { flag: "Help", rows: ["userGuide"] },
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
      familyMode: "action",
      familyCap: "choice",
      changePin: "action",
      libraries: "link",
      update: "action",
      signOut: "action",
      userGuide: "link",
    });
  });

  it("has no Libraries row where there is no server to change (the demo data): the Picture and Account groups", () => {
    expect(groupsFor({ libraries: false })).toEqual([
      { flag: "Picture", rows: ["appearance", "screenFit"] },
      { flag: "Playback", rows: ["channelChange"] },
      { flag: "Account", rows: ["signOut"] },
      { flag: "Help", rows: ["userGuide"] },
    ]);
    expect(rowsOf(groupsFor({ libraries: false }))).toEqual([
      "appearance",
      "screenFit",
      "channelChange",
      "signOut",
      "userGuide",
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
    const guide = pressSheet(second, "down", rows).state;
    expect(guide.row).toBe("userGuide");
    expect(pressSheet(guide, "down", rows)).toEqual({
      state: guide,
      effect: null,
    });
    expect(pressSheet(guide, "select", rows).effect).toBe("userGuide");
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

// Family Mode (Fire: Kids Mode, renamed; feature/guide GuideSettings.kt, SettingsChoiceStep.kt, SettingsKidsParts.kt at 07fbfd66).
describe("the Family Mode rows", () => {
  const view = (over: Partial<FamilyView> = {}): FamilyView => ({
    known: true,
    enabled: false,
    pinSet: true,
    cap: "kids",
    ...over,
  });
  const unread: FamilyView = {
    known: false,
    enabled: true,
    pinSet: false,
    cap: "kids",
  };

  it("have no group without a lock; with one, a Family Mode group between Playback and Library", () => {
    expect(groupsFor({ libraries: true }).map((g) => g.flag)).toEqual([
      "Picture",
      "Playback",
      "Library",
      "Account",
      "Help",
    ]);
    expect(
      groupsFor({ libraries: true, family: view() }).map((g) => g.flag),
    ).toEqual([
      "Picture",
      "Playback",
      "Family Mode",
      "Library",
      "Account",
      "Help",
    ]);
  });

  it("show Change PIN only with a PIN set and Family Mode off, and the cap stays while it is off", () => {
    const rows = (f: FamilyView) =>
      rowsOf(groupsFor({ libraries: false, family: f })).filter((r) =>
        ["familyMode", "familyCap", "changePin"].includes(r),
      );
    expect(rows(view())).toEqual(["familyMode", "familyCap", "changePin"]);
    expect(rows(view({ pinSet: false }))).toEqual(["familyMode", "familyCap"]);
    expect(rows(view({ enabled: true }))).toEqual(["familyMode", "familyCap"]);
    expect(rows(view({ known: false }))).toEqual(["familyMode", "familyCap"]);
  });

  it("say Fire's words: On, Off, a dash until read; the caps Tots, Kids, Teens with the chosen one marked", () => {
    expect(familyValue(view())).toBe("Off");
    expect(familyValue(view({ enabled: true }))).toBe("On");
    expect(familyValue(view({ known: false }))).toBe("\u2026");
    expect(capOptions(view({ cap: "family" }))).toEqual({
      words: ["Tots", "Kids", "Teens"],
      selected: 1,
    });
    expect(capOptions(view({ known: false })).selected).toBeNull();
    expect(familyOkHint(view({ pinSet: false }))).toBe("Set a PIN");
    expect(familyOkHint(view())).toBe("Turn on");
    expect(familyOkHint(view({ enabled: true }))).toBe("Turn off");
    // Unread counts as on, as in Fire: OK asks the PIN to turn it off.
    expect(familyOkHint(unread)).toBe("Turn off");
  });

  it("OK on Family Mode: no PIN asks for one, a PIN with it off turns it on at once, on asks the PIN to turn it off", () => {
    expect(familySelect("familyMode", view({ pinSet: false }))).toEqual({
      kind: "pin",
      purpose: "set",
    });
    expect(familySelect("familyMode", view())).toEqual({ kind: "turnOn" });
    expect(familySelect("familyMode", view({ enabled: true }))).toEqual({
      kind: "pin",
      purpose: "turnOff",
    });
    expect(familySelect("changePin", view())).toEqual({
      kind: "pin",
      purpose: "change",
    });
    // Unread (Fire: kidsOn true, kidsKnown false, whatever the PIN): the turn-off PIN pad, never "set" or "turn on".
    expect(familySelect("familyMode", unread)).toEqual({
      kind: "pin",
      purpose: "turnOff",
    });
    expect(
      familySelect("familyMode", { ...unread, enabled: false, pinSet: true }),
    ).toEqual({ kind: "pin", purpose: "turnOff" });
    expect(familyArrow("familyMode", "left", unread)).toBeNull();
    expect(familyArrow("familyMode", "right", unread)).toBeNull();
  });

  it("an unread lock keeps Libraries, Update library and Sign out closed, and only Family Mode's OK acts", () => {
    for (const r of ["libraries", "update", "signOut"] as const) {
      expect(isInert(r, unread)).toBe(true);
      expect(spokenHint(hintsOf(r, unread))).toBe("Back Close");
    }
    expect(isInert("appearance", unread)).toBe(false);
    for (const r of ["familyCap", "changePin"] as const) {
      expect(familySelect(r, unread)).toBeNull();
    }
    expect(familyViewOf({ kind: "unknown" })).toEqual(unread);
  });

  it("OK on Change PIN asks only where the row is offered: a PIN set and the mode off", () => {
    expect(familySelect("changePin", view({ enabled: true }))).toBeNull();
    expect(familySelect("changePin", view({ pinSet: false }))).toBeNull();
    expect(familySelect("changePin", view({ known: false }))).toBeNull();
  });

  it("OK on the cap goes round (Tots, Kids, Teens, Tots); with Family Mode on it goes through the PIN", () => {
    expect(familySelect("familyCap", view({ cap: "teen" }))).toEqual({
      kind: "cap",
      cap: "kids",
    });
    expect(familySelect("familyCap", view({ cap: "kids" }))).toEqual({
      kind: "cap",
      cap: "family",
    });
    expect(
      familySelect("familyCap", view({ cap: "kids", enabled: true })),
    ).toEqual({ kind: "capWithPin", cap: "family" });
  });

  it("Left and Right on the cap step it with no wrap, nothing at the ends; with it on, through the PIN", () => {
    expect(familyArrow("familyCap", "left", view({ cap: "kids" }))).toBeNull();
    expect(familyArrow("familyCap", "right", view({ cap: "teen" }))).toBeNull();
    expect(familyArrow("familyCap", "right", view({ cap: "kids" }))).toEqual({
      kind: "cap",
      cap: "family",
    });
    expect(
      familyArrow("familyCap", "left", view({ cap: "teen", enabled: true })),
    ).toEqual({ kind: "capWithPin", cap: "family" });
    expect(
      familyArrow("familyCap", "right", view({ known: false })),
    ).toBeNull();
  });

  it("Left and Right on Family Mode: Right is On, Left is Off; toward the state it is in does nothing", () => {
    expect(familyArrow("familyMode", "left", view())).toBeNull();
    expect(familyArrow("familyMode", "right", view())).toEqual({
      kind: "turnOn",
    });
    expect(
      familyArrow("familyMode", "right", view({ enabled: true })),
    ).toBeNull();
    expect(familyArrow("familyMode", "left", view({ enabled: true }))).toEqual({
      kind: "pin",
      purpose: "turnOff",
    });
  });

  it("switch off Libraries, Update library, Sign out and User guide while it is on (and unread), with Fire's note; the look rows stay", () => {
    for (const r of ["libraries", "update", "signOut", "userGuide"] as const) {
      expect(isInert(r, view())).toBe(false);
      expect(isInert(r, undefined)).toBe(false);
      expect(isInert(r, view({ enabled: true }))).toBe(true);
      expect(isInert(r, view({ known: false }))).toBe(true);
    }
    for (const r of ["appearance", "screenFit", "channelChange"] as const) {
      expect(isInert(r, view({ enabled: true }))).toBe(false);
    }
    // Off the air with the mode off is the lock on too: the rows are inert and say so.
    expect(isInert("signOut", view({ offAir: true }))).toBe(true);
    expect(isInert("signOut", view({ offAir: false }))).toBe(false);
    expect(LOCKED_NOTE).toBe("Turn off Family Mode first");
  });

  it("help well: Fire's words for Family Mode's rows, silent until the lock is read, the locked note on a locked row", () => {
    expect(helpOf("familyMode", view())?.text).toBe(
      "Keeps this TV to the channels of its cap. Turning it off needs your PIN.",
    );
    expect(helpOf("familyMode", view({ enabled: true }))?.text).toBe(
      "Only the channels of its cap play. Everything above stays hidden until the PIN turns Family Mode off.",
    );
    // The cap's line leads with the channels of the cap now chosen.
    expect(helpOf("familyCap", view({ cap: "family" }))?.text).toBe(
      "Channels 1 to 66: Tots and Kids. Changing the cap while Family Mode is on needs your PIN.",
    );
    expect(helpOf("changePin", view())?.text).toBe(
      "Change the PIN that guards Family Mode. You need the old one.",
    );
    expect(helpOf("userGuide", view({ enabled: true }))).toEqual({
      text: LOCKED_NOTE,
      locked: true,
    });
    expect(helpOf("familyMode", view({ known: false }))).toBeNull();
    expect(helpOf("familyCap", view({ known: false }))).toBeNull();
    expect(helpOf("familyMode", undefined)).toBeNull();
    expect(helpOf("appearance", undefined)?.text).toBe(
      "Dark for a dim room, Light for a bright one.",
    );
    expect(helpOf("signOut", view())?.text).toBe(
      "Signs this TV out of your server. Your channels are kept.",
    );
    expect(helpOf("signOut", view({ enabled: true }))).toEqual({
      text: LOCKED_NOTE,
      locked: true,
    });
  });

  it("spoken help: label, value, explainer; a locked row says its note and no explainer", () => {
    expect(spokenHelp("familyMode", view())).toBe(
      "Family Mode, Off. Keeps this TV to the channels of its cap. Turning it off needs your PIN.",
    );
    expect(spokenHelp("familyCap", view())).toMatch(
      /^Channels up to, Tots\. Channels 1 to 33\. /,
    );
    expect(spokenHelp("changePin", view())).toMatch(
      /^Change PIN, Change the PIN/,
    );
    expect(spokenHelp("signOut", view({ enabled: true }))).toBe(
      "Sign out, Turn off Family Mode first",
    );
    expect(spokenHelp("appearance", undefined, "Dark")).toBe(
      "Appearance, Dark. Dark for a dim room, Light for a bright one.",
    );
    expect(spokenHelp("signOut", undefined)).toBe(
      "Sign out, Signs this TV out of your server. Your channels are kept.",
    );
  });

  it("hints: Change only on a choice (and Family Mode once read), OK in the row's verb, only Back on a locked row (Fire `settingsHintOf`)", () => {
    const said = (row: SettingsRow, f: FamilyView | undefined) =>
      spokenHint(hintsOf(row, f));
    const change = "Left or right Change   OK Next   Back Close";
    expect(said("appearance", undefined)).toBe(change);
    expect(said("familyCap", view())).toBe(change);
    expect(said("libraries", undefined)).toBe("OK Open   Back Close");
    expect(said("update", undefined)).toBe("OK Update   Back Close");
    expect(said("signOut", view())).toBe("OK Sign out   Back Close");
    expect(said("changePin", view())).toBe("OK Change   Back Close");
    expect(said("familyMode", view({ pinSet: false }))).toBe(
      "Left or right Change   OK Set a PIN   Back Close",
    );
    // Unread: no Change arrows, OK turns it off (Fire `settingsHintOf`).
    expect(said("familyMode", unread)).toBe("OK Turn off   Back Close");
    expect(said("signOut", view({ enabled: true }))).toBe("Back Close");
    // The cap on a pair: OK is the round one, the arrows say their words.
    expect(hintsOf("appearance", undefined).map((p) => !!p.round)).toEqual([
      false,
      true,
      false,
    ]);
  });

  it("Update library's help is Fire's full line, spoken too", () => {
    const line =
      "Looks for new and changed titles. StationBreak also does this on its own.";
    expect(helpOf("update", undefined)).toEqual({ text: line, locked: false });
    expect(spokenHelp("update", undefined)).toBe(`Update library, ${line}`);
  });

  it("choiceArrow steps back and on and stops at the ends", () => {
    expect(choiceArrow(["a", "b"], "a", "right")).toBe("b");
    expect(choiceArrow(["a", "b"], "a", "left")).toBeNull();
    expect(choiceArrow(["a", "b"], "b", "right")).toBeNull();
    expect(choiceArrow(["a", "b"], "b", "left")).toBe("a");
  });

  it("scroll target: nothing while the row is whole in view; up to its top, down to its bottom, a tall row at its top; never on bad numbers", () => {
    expect(scrollTargetFor(0, 500, 100, 60)).toBeNull();
    expect(scrollTargetFor(100, 500, 100, 60)).toBeNull();
    expect(scrollTargetFor(100, 500, 540, 60)).toBeNull();
    expect(scrollTargetFor(300, 500, 100, 60)).toBe(100);
    expect(scrollTargetFor(0, 500, 480, 60)).toBe(40);
    expect(scrollTargetFor(0, 100, 480, 300)).toBe(480);
    expect(scrollTargetFor(0, 500, -20, 60)).toBe(0);
    expect(scrollTargetFor(Number.NaN, 500, 100, 60)).toBeNull();
    expect(scrollTargetFor(0, 0, 100, 60)).toBeNull();
  });

  it("rows height: what the title and a foot of any height leave; unmeasured or bad numbers flex; never negative", () => {
    expect(rowsHeightFor(1000, 100, 160)).toBe(740);
    expect(rowsHeightFor(1000, 100, 320)).toBe(580);
    expect(rowsHeightFor(100, 100, 160)).toBe(0);
    expect(rowsHeightFor(null, 100, 160)).toBeNull();
    expect(rowsHeightFor(1000, null, 160)).toBeNull();
    expect(rowsHeightFor(1000, 100, null)).toBeNull();
    expect(rowsHeightFor(Number.NaN, 100, 160)).toBeNull();
  });

  it("window offset, with the stick's measured numbers (inner 486, title 26, foot 74 / 94 / 114 gives windows of 386 / 366 / 346; content 511 or 553)", () => {
    // Rows inside the window: the offset stays at 0 (the trace showed 3, 68, 167 from the platform).
    expect(windowOffsetFor(0, 386, 511, 200, 82)).toBe(0);
    expect(windowOffsetFor(0, 346, 553, 200, 82)).toBe(0);
    // Sign out, the Account group's first row with its flag (top 400, to 482): a 346 window must reach 136, a 366 one 116, a 386 one 96.
    expect(windowOffsetFor(0, 346, 553, 400, 82)).toBe(136);
    expect(windowOffsetFor(0, 366, 553, 400, 82)).toBe(116);
    expect(windowOffsetFor(0, 386, 511, 400, 82)).toBe(96);
    // Back up to Family Mode (top 200 to 282) from there: only as far as needed.
    expect(windowOffsetFor(136, 346, 553, 200, 82)).toBe(136);
    expect(windowOffsetFor(136, 346, 553, 100, 82)).toBe(100);
    // The well grows at the focus (window 386 to 346) with the row at the bottom edge: the offset follows, so the row is not under the foot.
    expect(windowOffsetFor(96, 346, 511, 400, 82)).toBe(136);
    // A stale offset past the end, or a window larger than the content, is brought back; bad numbers give 0.
    expect(windowOffsetFor(300, 386, 511, 100, 82)).toBe(100);
    expect(windowOffsetFor(50, 600, 511, 100, 82)).toBe(0);
    expect(windowOffsetFor(Number.NaN, 386, 511, 100, 82)).toBe(0);
  });

  it("edge fades, with the stick's numbers: only the bottom at the start, only the top at the end, both between, none when the content fits", () => {
    for (const [view, content] of [
      [346, 553],
      [366, 553],
      [386, 511],
    ]) {
      const end = content - view;
      expect(edgeFadesFor(0, view, content)).toEqual({
        top: false,
        bottom: true,
      });
      expect(edgeFadesFor(end, view, content)).toEqual({
        top: true,
        bottom: false,
      });
    }
    expect(edgeFadesFor(125, 346, 553)).toEqual({ top: true, bottom: true });
    expect(edgeFadesFor(100, 386, 511)).toEqual({ top: true, bottom: true });
    // The platform's stale 167 past a 125 end: still only the top.
    expect(edgeFadesFor(167, 386, 511)).toEqual({ top: true, bottom: false });
    // Content shorter than (or the same as) the window; a pixel of rounding; bad numbers.
    expect(edgeFadesFor(0, 600, 511)).toEqual({ top: false, bottom: false });
    expect(edgeFadesFor(0, 511, 511)).toEqual({ top: false, bottom: false });
    expect(edgeFadesFor(0, 386, 386.6)).toEqual({ top: false, bottom: false });
    expect(edgeFadesFor(Number.NaN, 386, 511)).toEqual({
      top: false,
      bottom: false,
    });
  });

  it("the fade steps get fainter inward, all between 0 and 1", () => {
    for (let i = 1; i < FADE_OPACITIES.length; i++) {
      expect(FADE_OPACITIES[i]).toBeLessThan(FADE_OPACITIES[i - 1]);
    }
    expect(Math.min(...FADE_OPACITIES)).toBeGreaterThan(0);
    expect(Math.max(...FADE_OPACITIES)).toBeLessThan(1);
  });
});

describe("noteClearOffset (#711)", () => {
  const notes = [{ top: 300, bottom: 330 }];
  it("moves on just far enough for a cut note to stand above the fade", () => {
    expect(noteClearOffset(0, 320, 600, 100, 48, notes)).toBe(58);
  });
  it("goes no further than the end, where there is no fade", () => {
    expect(noteClearOffset(0, 320, 340, 100, 48, notes)).toBe(20);
  });
  it("leaves it when the note is clear, not yet in the window, or moving would lose the focused row", () => {
    expect(noteClearOffset(0, 400, 600, 100, 48, notes)).toBe(0);
    expect(noteClearOffset(0, 300, 600, 100, 48, notes)).toBe(0);
    expect(noteClearOffset(0, 320, 600, 10, 48, notes)).toBe(0);
  });
});
