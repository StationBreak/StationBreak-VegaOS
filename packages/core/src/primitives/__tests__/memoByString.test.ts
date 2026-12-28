import { MEMO_LIMIT, memoByString } from "../memoByString";

describe("memoByString", () => {
  it("works each input out once, a null answer too", () => {
    const of = jest.fn((key: string) => (key === "none" ? null : key.length));
    const memo = memoByString(of);
    expect([memo("abc"), memo("none"), memo("abc"), memo("none")]).toEqual([
      3,
      null,
      3,
      null,
    ]);
    expect(of).toHaveBeenCalledTimes(2);
  });

  it("stops keeping at the limit, and still answers", () => {
    const of = jest.fn((key: string) => key);
    const memo = memoByString(of);
    for (let i = 0; i < MEMO_LIMIT; i++) memo(String(i));
    of.mockClear();
    expect([memo("over"), memo("over"), memo("0")]).toEqual([
      "over",
      "over",
      "0",
    ]);
    expect(of.mock.calls).toEqual([["over"], ["over"]]);
  });
});
