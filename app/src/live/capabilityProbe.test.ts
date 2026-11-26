import {
  Codecs,
  deviceCapabilities,
  videoCodecSupport,
} from "@stationbreak/core";
import {
  FALLBACK_CAPABILITIES,
  probeCapabilities,
  type DecodingInfo,
  type DecodingQuery,
} from "./capabilityProbe";

const STREAMING_BITRATE = 10_000_000;

const AAC = 'audio/mp4; codecs="mp4a.40.2"';
const AC3 = 'audio/mp4; codecs="ac-3"';
const EAC3 = 'audio/mp4; codecs="ec-3"';

const AVC_4K = 'video/mp4; codecs="avc1.640033"';
const AVC_42 = 'video/mp4; codecs="avc1.64002A"';
const AVC_40 = 'video/mp4; codecs="avc1.640028"';
const AVC_31 = 'video/mp4; codecs="avc1.64001F"';
const HEVC_4K = 'video/mp4; codecs="hvc1.1.6.L153.B0"';
const HEVC_1080 = 'video/mp4; codecs="hvc1.1.6.L123.B0"';
const HEVC_1080_10 = 'video/mp4; codecs="hvc1.2.4.L123.B0"';
const AV1_4K = 'video/mp4; codecs="av01.0.12M.08"';

function keyOf(query: DecodingQuery): string {
  const { video, audio } = query;
  return `${video.contentType}|${video.width}x${video.height}|${audio.contentType}|${audio.channels}`;
}

function qkey(
  video: string,
  width: number,
  height: number,
  audio: string,
  channels: string,
): string {
  return `${video}|${width}x${height}|${audio}|${channels}`;
}

function accepts(...keys: string[]): (query: DecodingQuery) => boolean {
  const accepted = new Set(keys);
  return (query) => accepted.has(keyOf(query));
}

interface FakeProbe {
  readonly info: DecodingInfo;
  readonly queries: DecodingQuery[];
  maxInFlight(): number;
}

function fake(answers: (query: DecodingQuery) => boolean): FakeProbe {
  const queries: DecodingQuery[] = [];
  let inFlight = 0;
  let peak = 0;
  const info: DecodingInfo = async (query) => {
    queries.push(query);
    inFlight += 1;
    peak = Math.max(peak, inFlight);
    // Yield, so a call started before this one settles would overlap and raise the peak.
    await Promise.resolve();
    inFlight -= 1;
    return { supported: answers(query) };
  };
  return { info, queries, maxInFlight: () => peak };
}

test("a device that supports everything reports the top rungs", async () => {
  const probe = fake(() => true);
  const result = await probeCapabilities(probe.info);

  expect(result.outcome).toBe("probed");
  expect(result.capabilities).toEqual(
    deviceCapabilities(
      new Set([Codecs.MP4, Codecs.TS]),
      [
        videoCodecSupport(
          Codecs.H264,
          new Set([Codecs.MAIN, Codecs.HIGH]),
          51,
          3840,
          2160,
          8,
          new Set<string>(),
        ),
        videoCodecSupport(
          Codecs.HEVC,
          new Set([Codecs.MAIN, Codecs.MAIN_10]),
          153,
          3840,
          2160,
          10,
          new Set<string>(),
        ),
        videoCodecSupport(
          Codecs.AV1,
          new Set<string>(),
          null,
          3840,
          2160,
          10,
          new Set<string>(),
        ),
      ],
      new Set([Codecs.AAC, Codecs.AC3, Codecs.EAC3]),
      new Set<string>(),
      6,
      STREAMING_BITRATE,
    ),
  );
});

test("a 1080p H.264-only device keeps the 1080p rung", async () => {
  const probe = fake(
    accepts(
      qkey(AVC_42, 1920, 1080, AAC, "2"),
      qkey(AVC_40, 1920, 1080, AAC, "2"),
      qkey(AVC_31, 1280, 720, AAC, "2"),
    ),
  );
  const result = await probeCapabilities(probe.info);

  expect(result.outcome).toBe("probed");
  expect(result.capabilities).toEqual(
    deviceCapabilities(
      new Set([Codecs.MP4, Codecs.TS]),
      [
        videoCodecSupport(
          Codecs.H264,
          new Set([Codecs.MAIN, Codecs.HIGH]),
          42,
          1920,
          1080,
          8,
          new Set<string>(),
        ),
      ],
      new Set([Codecs.AAC]),
      new Set<string>(),
      2,
      STREAMING_BITRATE,
    ),
  );
});

test("HEVC 1080p without 10-bit keeps Main at 8-bit", async () => {
  const probe = fake(
    accepts(
      qkey(AVC_42, 1920, 1080, AAC, "2"),
      qkey(HEVC_1080, 1920, 1080, AAC, "2"),
      qkey(AVC_40, 1920, 1080, AAC, "2"),
    ),
  );
  const result = await probeCapabilities(probe.info);

  expect(result.outcome).toBe("probed");
  expect(result.capabilities).toEqual(
    deviceCapabilities(
      new Set([Codecs.MP4, Codecs.TS]),
      [
        videoCodecSupport(
          Codecs.H264,
          new Set([Codecs.MAIN, Codecs.HIGH]),
          42,
          1920,
          1080,
          8,
          new Set<string>(),
        ),
        videoCodecSupport(
          Codecs.HEVC,
          new Set([Codecs.MAIN]),
          123,
          1920,
          1080,
          8,
          new Set<string>(),
        ),
      ],
      new Set([Codecs.AAC]),
      new Set<string>(),
      2,
      STREAMING_BITRATE,
    ),
  );
  expect(
    probe.queries.some((query) => query.video.contentType === HEVC_1080_10),
  ).toBe(true);
});

test("a device with no H.264 falls back", async () => {
  const probe = fake(
    accepts(
      qkey(HEVC_4K, 3840, 2160, AAC, "2"),
      qkey(AV1_4K, 3840, 2160, AAC, "2"),
      qkey(AVC_40, 1920, 1080, AC3, "6"),
      qkey(AVC_40, 1920, 1080, EAC3, "6"),
    ),
  );
  const result = await probeCapabilities(probe.info);

  expect(result.capabilities).toEqual(FALLBACK_CAPABILITIES);
  expect(result.outcome).toBe("noh264");
});

test("a device with no AAC falls back", async () => {
  const probe = fake(
    accepts(
      qkey(AVC_4K, 3840, 2160, AAC, "2"),
      qkey(AVC_40, 1920, 1080, AC3, "6"),
    ),
  );
  const result = await probeCapabilities(probe.info);

  expect(result.capabilities).toEqual(FALLBACK_CAPABILITIES);
  expect(result.outcome).toBe("noh264");
});

test("a rejecting decodingInfo falls back", async () => {
  let calls = 0;
  const info: DecodingInfo = async () => {
    calls += 1;
    if (calls === 3) throw new Error("no answer");
    return { supported: false };
  };
  const result = await probeCapabilities(info);

  expect(calls).toBe(3);
  expect(result.capabilities).toEqual(FALLBACK_CAPABILITIES);
  expect(result.outcome).toBe("threw");
});

test("a synchronously throwing decodingInfo falls back", async () => {
  const info: DecodingInfo = () => {
    throw new Error("no answer");
  };
  const result = await probeCapabilities(info);

  expect(result.capabilities).toEqual(FALLBACK_CAPABILITIES);
  expect(result.outcome).toBe("threw");
});

test("a truthy but not true answer counts as no", async () => {
  const info: DecodingInfo = async () => ({
    supported: "yes" as unknown as boolean,
  });
  const result = await probeCapabilities(info);

  expect(result.capabilities).toEqual(FALLBACK_CAPABILITIES);
  expect(result.outcome).toBe("noh264");
});

test("questions are asked one at a time", async () => {
  const probe = fake(() => false);
  await probeCapabilities(probe.info);

  expect(probe.queries.length).toBeGreaterThan(0);
  expect(probe.maxInFlight()).toBe(1);
});

test("every question names the media source and both halves", async () => {
  const probe = fake(() => false);
  await probeCapabilities(probe.info);

  expect(probe.queries.length).toBeGreaterThan(0);
  for (const query of probe.queries) {
    expect(query.type).toBe("media-source");
    expect(typeof query.video.contentType).toBe("string");
    expect(query.video.width).toBeGreaterThan(0);
    expect(query.video.height).toBeGreaterThan(0);
    expect(query.video.hasAlphaChannel).toBe(false);
    expect(typeof query.audio.contentType).toBe("string");
    expect(typeof query.audio.channels).toBe("string");
    expect(query.audio.samplerate).toBe(48_000);
  }
});

describe("the rung each codec was kept at (for the debug trace)", () => {
  it("is the index of the first rung the platform said yes to, 0 being the top", async () => {
    const top = await probeCapabilities(
      fake(
        accepts(
          qkey(AVC_4K, 3840, 2160, AAC, "2"),
          qkey(AVC_40, 1920, 1080, AAC, "2"), // the audio question's own video half
          qkey(HEVC_1080, 1920, 1080, AAC, "2"),
        ),
      ).info,
    );
    expect(top.rungs).toEqual([
      { codec: Codecs.H264, index: 0 },
      { codec: Codecs.HEVC, index: 1 },
    ]);
    const third = await probeCapabilities(
      fake(accepts(qkey(AVC_40, 1920, 1080, AAC, "2"))).info,
    );
    expect(third.rungs).toEqual([{ codec: Codecs.H264, index: 2 }]);
  });

  it("is empty for a device that falls back", async () => {
    const result = await probeCapabilities(fake(() => false).info);
    expect(result.outcome).toBe("noh264");
    expect(result.rungs).toEqual([]);
  });
});
