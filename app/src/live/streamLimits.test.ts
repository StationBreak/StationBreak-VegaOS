import { limitsOf } from "./streamLimits";

// The numbers a stream URL asks the server's transcode to stay within, read back from the URL we built (#127: what was the
// picture asked to be?). Whole numbers only; nothing else of the URL is ever returned.

const URL_ =
  "https://media.example/Videos/0123456789abcdef0123456789abcdef/master.m3u8?MediaSourceId=src1&PlaySessionId=play-1&VideoCodec=h264&MaxAudioChannels=2&MaxWidth=1920&MaxHeight=1080&h264-level=41&h264-profile=main%2Chigh&h264-videobitdepth=8&MaxStreamingBitrate=10000000&VideoBitrate=9808000&AudioBitrate=192000&api_key=SECRET";

describe("limitsOf", () => {
  it("reads the six limits as whole numbers", () => {
    expect(limitsOf(URL_)).toEqual([
      ["maxbitrate", 10_000_000],
      ["videobitrate", 9_808_000],
      ["width", 1920],
      ["height", 1080],
      ["level", 41],
      ["bitdepth", 8],
    ]);
  });

  it("leaves out a limit that is missing, not a whole number, or negative", () => {
    expect(
      limitsOf(
        "https://m.example/x?MaxWidth=abc&MaxHeight=-1&h264-level=4.1&VideoBitrate=5&MaxStreamingBitrate=",
      ),
    ).toEqual([["videobitrate", 5]]);
    expect(limitsOf("https://m.example/x")).toEqual([]);
    expect(limitsOf("not a url at all")).toEqual([]);
  });

  it("returns no text of the URL: only the six words and numbers", () => {
    const text = JSON.stringify(limitsOf(URL_));
    expect(text).not.toMatch(
      /SECRET|api_key|media\.example|play-1|src1|0123456789abcdef/,
    );
  });
});
