import {
  InitSegmentError,
  readInitSegment,
  sourceBufferChoiceFor,
} from "./initSegment";

// Synthetic init segments, built box by box: ftyp, then moov with a video track (and optionally an audio one).

function u32(n: number): number[] {
  return [
    Math.floor(n / 16_777_216) % 256,
    Math.floor(n / 65_536) % 256,
    Math.floor(n / 256) % 256,
    n % 256,
  ];
}
function box(type: string, ...parts: number[][]): number[] {
  const body = parts.flat();
  return [
    ...u32(8 + body.length),
    ...Array.from(type, (c) => c.charCodeAt(0)),
    ...body,
  ];
}
const zeros = (n: number): number[] => new Array<number>(n).fill(0);

function avc1(profile: number, compat: number, level: number): number[] {
  return box(
    "avc1",
    zeros(78),
    box("avcC", [1, profile, compat, level, 0xff, 0xe1, 0, 0]),
  );
}
function mp4a(): number[] {
  return box("mp4a", zeros(28), box("esds", zeros(12)));
}
function track(entry: number[]): number[] {
  return box(
    "trak",
    box("mdia", box("minf", box("stbl", box("stsd", zeros(4), u32(1), entry)))),
  );
}
function segment(...tracks: number[][]): ArrayBuffer {
  const bytes = new Uint8Array([
    ...box("ftyp", [105, 115, 111, 54], zeros(4)),
    ...box("moov", box("mvhd", zeros(100)), ...tracks),
  ]);
  return bytes.buffer;
}

describe("readInitSegment", () => {
  it("reads the video codec from avcC: High 4.1 is avc1.640029", () => {
    expect(readInitSegment(segment(track(avc1(0x64, 0x00, 0x29))))).toEqual({
      videoCodec: "avc1.640029",
      hasAudio: false,
    });
  });

  it("reads what the stream holds, not what a playlist named (avc1.424029)", () => {
    const real = readInitSegment(segment(track(avc1(0x64, 0, 0x29))));
    expect(real.videoCodec).not.toBe("avc1.424029");
  });

  it("notes an audio track", () => {
    expect(
      readInitSegment(segment(track(avc1(0x4d, 0x40, 0x1e)), track(mp4a()))),
    ).toEqual({ videoCodec: "avc1.4d401e", hasAudio: true });
  });

  it("finds the audio track whichever track comes first", () => {
    expect(
      readInitSegment(segment(track(mp4a()), track(avc1(0x64, 0, 0x29))))
        .hasAudio,
    ).toBe(true);
  });

  it.each([
    ["no video track", segment(track(mp4a()))],
    ["no moov", new Uint8Array(box("ftyp", zeros(8))).buffer],
    ["an empty buffer", new ArrayBuffer(0)],
    [
      "a box longer than the buffer",
      new Uint8Array([0, 0, 1, 0, 109, 111, 111, 118]).buffer,
    ],
    [
      "a box shorter than its header",
      new Uint8Array([0, 0, 0, 4, 109, 111, 111, 118]).buffer,
    ],
    ["a video entry with no avcC", segment(track(box("avc1", zeros(78))))],
    ["another video codec", segment(track(box("hvc1", zeros(78))))],
    [
      "a truncated avcC",
      segment(track(box("avc1", zeros(78), box("avcC", [1, 2])))),
    ],
  ])("refuses %s, with fixed text", (_name, data) => {
    expect(() => readInitSegment(data)).toThrow(InitSegmentError);
    try {
      readInitSegment(data);
    } catch (e) {
      expect((e as Error).message).toBe(
        "The stream's header could not be read.",
      );
    }
  });

  it("stops at the box budget before listing millions of tiny boxes", () => {
    const count = 500_000;
    const bytes = new Uint8Array(8 + count * 8);
    new DataView(bytes.buffer).setUint32(0, bytes.length);
    bytes.set([109, 111, 111, 118], 4); // moov
    for (let i = 0; i < count; i++) {
      bytes.set([0, 0, 0, 8, 102, 114, 101, 101], 8 + i * 8); // free
    }
    expect(() => readInitSegment(bytes.buffer)).toThrow(InitSegmentError);
  });

  it("counts the boxes inside a sample entry against the same budget", () => {
    const tiny = box("free", zeros(0));
    const filler = Array.from({ length: 2500 }, () => tiny).flat();
    const entry = box("avc1", zeros(78), filler, box("avcC", [1, 100, 0, 41]));
    expect(() => readInitSegment(segment(track(entry)))).toThrow(
      InitSegmentError,
    );
  });

  it("does not run away on a box nested past the depth it follows", () => {
    let nested = box("stbl", zeros(0));
    for (let i = 0; i < 50; i++) nested = box("trak", nested);
    expect(() =>
      readInitSegment(new Uint8Array(box("moov", nested)).buffer),
    ).toThrow(InitSegmentError);
  });
});

describe("sourceBufferChoiceFor", () => {
  it("is video only for a video-only segment", () => {
    expect(sourceBufferChoiceFor(segment(track(avc1(0x64, 0, 0x29))))).toEqual({
      type: 'video/mp4; codecs="avc1.640029"',
      hasAudio: false,
    });
  });

  it("adds AAC when the segment has audio", () => {
    expect(
      sourceBufferChoiceFor(segment(track(avc1(0x64, 0, 0x29)), track(mp4a()))),
    ).toEqual({
      type: 'video/mp4; codecs="avc1.640029,mp4a.40.2"',
      hasAudio: true,
    });
  });
});
