import { Dimensions } from "react-native";

// The debug trace of what the device reports (#127): the screen size the app can see, and the ladder rung each codec was kept
// at. Whole numbers and fixed words only.

const mockDecodingInfo = jest.fn();
jest.mock(
  "@amazon-devices/react-native-w3cmedia",
  () => ({ decodingInfo: (q: unknown) => mockDecodingInfo(q) }),
  { virtual: true },
);

import { vegaCapabilities } from "./vegaCapabilities";

describe("vegaCapabilities traces", () => {
  it("says the screen width and height and the rung of each codec, as whole numbers, once", async () => {
    jest.spyOn(Dimensions, "get").mockReturnValue({
      width: 1920.4,
      height: 1080,
      scale: 1,
      fontScale: 1,
    });
    // Everything supported: H.264, HEVC and AV1 all keep their top rung (0).
    mockDecodingInfo.mockResolvedValue({ supported: true });
    const lines: string[] = [];
    const spy = jest
      .spyOn(console, "log")
      .mockImplementation((line: unknown) => {
        lines.push(String(line));
      });
    try {
      await vegaCapabilities();
      await vegaCapabilities();
    } finally {
      spy.mockRestore();
    }
    const caps = lines.filter(
      (l) => l.includes("caps:display") || l.includes("caps:rung"),
    );
    expect(caps).toEqual([
      "[sb-debug] caps:display kind=width n=1920",
      "[sb-debug] caps:display kind=height n=1080",
      "[sb-debug] caps:rung kind=h264 n=0",
      "[sb-debug] caps:rung kind=hevc n=0",
      "[sb-debug] caps:rung kind=av1 n=0",
    ]);
  });

  it("leaves out a screen size that is not a number", async () => {
    jest.resetModules();
    jest.spyOn(Dimensions, "get").mockReturnValue({
      width: Number.NaN,
      height: 1080,
      scale: 1,
      fontScale: 1,
    });
    mockDecodingInfo.mockResolvedValue({ supported: false });
    const lines: string[] = [];
    const spy = jest
      .spyOn(console, "log")
      .mockImplementation((line: unknown) => {
        lines.push(String(line));
      });
    try {
      const fresh =
        require("./vegaCapabilities") as typeof import("./vegaCapabilities");
      await fresh.vegaCapabilities();
    } finally {
      spy.mockRestore();
    }
    expect(lines.filter((l) => l.includes("caps:display"))).toEqual([
      "[sb-debug] caps:display kind=height n=1080",
    ]);
  });
});
