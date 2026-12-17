import { pickerLeft, rowSpoken } from "./TrackPickerSheet";

describe("the picker sheet's pure parts (Fire TrackPicker.kt)", () => {
  it("sits at its chip's left edge, but ends inside the safe area", () => {
    expect(pickerLeft(300, 96, 1824, 680)).toBe(300);
    expect(pickerLeft(1500, 96, 1824, 680)).toBe(1144);
    expect(pickerLeft(10, 96, 1824, 680)).toBe(96);
  });

  it("says the row, whether it plays, and the pause where the row or the heading says it", () => {
    const row = { label: "English", current: true, pause: true };
    expect(rowSpoken(row, false)).toBe("English, playing now, brief pause");
    expect(rowSpoken({ ...row, current: false, pause: false }, true)).toBe(
      "English, brief pause",
    );
    expect(rowSpoken({ ...row, current: false, pause: false }, false)).toBe(
      "English",
    );
  });
});
