// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The throwaway server's bulk seeder (tools/throwaway-server/seed-bulk.sh): metadata-only items for the scale checks (#100, #185). It runs here with the
// tool's REAL shared library (the marker, the run record, the "not / or $HOME" refusals) and the real down.sh check, in a scratch directory, with stubs
// only for `ffmpeg` (it logs its arguments and creates the file it was asked for), `docker` (every inspect fails, so down.sh finds nothing of ours to remove),
// and, in the tests that need it, `df` and `ln`. The environment is built from scratch, so nothing of a developer's own SB_* settings leaks in. What a real
// Jellyfin makes of the hard-linked clips is a check on a running server (the PR says so), not this test's.

export {};
declare const __dirname: string;
interface Dirent {
  name: string;
  isDirectory(): boolean;
}
const cp = jest.requireActual<{
  spawnSync(
    cmd: string,
    args: string[],
    o: {
      env: Record<string, string | undefined>;
      encoding: "utf8";
      cwd?: string;
    },
  ): { status: number | null; stdout: string; stderr: string };
}>("child_process");
const fs = jest.requireActual<{
  mkdtempSync(p: string): string;
  mkdirSync(p: string, o: { recursive: true; mode?: number }): void;
  writeFileSync(p: string, t: string, o?: { mode: number }): void;
  readdirSync(p: string, o: { withFileTypes: true }): Dirent[];
  readdirSync(p: string): string[];
  readFileSync(p: string, e: "utf8"): string;
  statSync(p: string): { nlink: number; size: number; ino: number };
  existsSync(p: string): boolean;
  realpathSync(p: string): string;
  rmSync(p: string, o: { recursive: true; force: true }): void;
}>("fs");
const os = jest.requireActual<{ tmpdir(): string }>("os");
const path = jest.requireActual<{ join(...p: string[]): string }>("path");

const TOOLS = path.join(
  __dirname,
  "..",
  "..",
  "..",
  "tools",
  "throwaway-server",
);
const SEED_BULK = path.join(TOOLS, "seed-bulk.sh");
const DOWN = path.join(TOOLS, "down.sh");
const CONFIGURE = path.join(TOOLS, "configure.sh");
const NONCE = "0123456789abcdef0123456789abcdef";

const STUB_FFMPEG = `#!/usr/bin/env bash
printf '%s\\n' "$*" >>"$STUB_LOG"
for last; do :; done
: >"$last"
`;
const STUB_DOCKER = `#!/usr/bin/env bash
exit 1
`;
const STUB_DF = `#!/usr/bin/env bash
[[ "\${DF_FAIL:-0}" == 1 ]] && exit 1
case "$*" in
  *itotal*) echo ITotal; echo "$DF_ITOTAL" ;;
  *iavail*) echo IAvail; echo "$DF_IAVAIL" ;;
  *avail*) echo Avail; echo "$DF_AVAIL" ;;
  *fstype*) echo Type; echo "$DF_FSTYPE" ;;
esac
`;
// Fails the probe link only; every other link is the real ln.
// With STUB_LN_PRECREATE=1 the first film's file is already there when the link is made (a partial earlier run, or something else's file).
const STUB_LN = `#!/usr/bin/env bash
for last; do :; done
[[ "$last" == *.bulk-link-probe && "\${STUB_LN_FAIL_PROBE:-0}" == 1 ]] && exit 1
[[ "\${STUB_LN_PRECREATE:-0}" == 1 && "$last" == *"Bulk Film 00001 (1982).mp4" ]] && printf keep >"$last"
exec /usr/bin/ln "$@"
`;

interface Rig {
  parent: string;
  run: string;
  env: Record<string, string | undefined>;
  log: string;
}

/** A run directory the real tool would accept: marker, run record, server.env, media; a stub bin; a clean environment. */
function rig(
  opts: { stubs?: ("df" | "ln")[]; silentRecorded?: "0" | "1" } = {},
): Rig {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), "sb-bulk-"));
  const run = path.join(parent, "run");
  const state = path.join(parent, "state");
  const bin = path.join(parent, "bin");
  const home = path.join(parent, "home");
  for (const d of [run, bin, home])
    fs.mkdirSync(d, { recursive: true, mode: 0o700 });
  fs.mkdirSync(path.join(run, "media"), { recursive: true });
  const real = fs.realpathSync(run);
  fs.writeFileSync(
    path.join(run, ".sb-throwaway-marker"),
    `sb-throwaway-v3\ncontainer=sb-throwaway-jellyfin\nnonce=${NONCE}\n`,
  );
  fs.mkdirSync(path.join(state, "sb-throwaway", "runs"), {
    recursive: true,
    mode: 0o700,
  });
  fs.writeFileSync(path.join(state, "sb-throwaway", "runs", NONCE), real);
  fs.writeFileSync(
    path.join(run, "server.env"),
    `SB_BIND=127.0.0.1\nSB_PORT=18096\nSB_CONTAINER=sb-throwaway-jellyfin\nSB_IMAGE=jellyfin/jellyfin:12.0\nSB_IMAGE_ID=sha256:${"a".repeat(64)}\nSB_SILENT=${opts.silentRecorded ?? "0"}\n`,
  );
  const log = path.join(parent, "ffmpeg.log");
  fs.writeFileSync(path.join(bin, "ffmpeg"), STUB_FFMPEG, { mode: 0o755 });
  for (const tool of ["docker", "curl", "jq", "openssl"])
    fs.writeFileSync(path.join(bin, tool), STUB_DOCKER, { mode: 0o755 });
  if (opts.stubs?.includes("df"))
    fs.writeFileSync(path.join(bin, "df"), STUB_DF, { mode: 0o755 });
  if (opts.stubs?.includes("ln"))
    fs.writeFileSync(path.join(bin, "ln"), STUB_LN, { mode: 0o755 });
  const env = {
    PATH: `${bin}:/usr/bin:/bin`,
    HOME: home,
    XDG_STATE_HOME: state,
    STUB_LOG: log,
    SB_THROWAWAY_DIR: real,
    SB_SEED: "1",
    SB_SILENT: "0",
    SB_BULK_ITEMS: "100",
    DF_AVAIL: "1000000000000",
    DF_IAVAIL: "1000000000",
    DF_ITOTAL: "2000000000",
    DF_FSTYPE: "ext4",
  };
  return { parent, run: real, env, log };
}

function bash(
  script: string,
  r: Rig,
  over: Record<string, string | undefined> = {},
) {
  return cp.spawnSync("bash", [script], {
    env: { ...r.env, ...over },
    encoding: "utf8",
    cwd: r.parent,
  });
}

function mp4s(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.name.endsWith(".mp4")) out.push(full);
    }
  };
  walk(root);
  return out.sort();
}
function nfos(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.name.endsWith(".nfo")) out.push(full);
    }
  };
  walk(root);
  return out.sort();
}
/** Which items share a base clip: the item paths grouped by inode, as sorted text. */
function grouping(run: string): string[] {
  const by = new Map<number, string[]>();
  for (const f of mp4s(path.join(run, "media"))) {
    const ino = fs.statSync(f).ino;
    by.set(ino, [...(by.get(ino) ?? []), f.slice(run.length)]);
  }
  return [...by.values()].map((g) => g.join("|")).sort();
}
const cleanup = (r: Rig): void =>
  fs.rmSync(r.parent, { recursive: true, force: true });
const ffmpegCalls = (r: Rig): string[] =>
  fs.readFileSync(r.log, "utf8").trim().split("\n");

describe("seed-bulk.sh, with the tool's real library", () => {
  it("writes the asked number of items: 4 in 10 films, the rest episodes, an .nfo for each and one tvshow.nfo per series", () => {
    const r = rig();
    try {
      const res = bash(SEED_BULK, r);
      expect(res.status).toBe(0);
      expect(res.stdout).toContain("bulk items: 40 films, 60 episodes");
      const media = path.join(r.run, "media");
      expect(mp4s(path.join(media, "movies"))).toHaveLength(40);
      expect(mp4s(path.join(media, "shows"))).toHaveLength(60);
      expect(nfos(path.join(media, "movies"))).toHaveLength(40);
      expect(nfos(path.join(media, "shows"))).toHaveLength(62);
    } finally {
      cleanup(r);
    }
  });

  it("the media files are hard links to three base clips, and the item count is the *.mp4 count that configure.sh waits for (the bases are not *.mp4)", () => {
    const r = rig();
    try {
      expect(bash(SEED_BULK, r).status).toBe(0);
      const all = mp4s(path.join(r.run, "media"));
      expect(all).toHaveLength(100);
      expect(
        new Set(all.map((f) => fs.statSync(f).ino)).size,
      ).toBeLessThanOrEqual(3);
      expect(all.every((f) => fs.statSync(f).nlink > 1)).toBe(true);
      const bases = path.join(r.run, "media", ".bulk-bases");
      expect(fs.readdirSync(bases).sort()).toEqual([
        "long.base",
        "medium.base",
        "short.base",
      ]);
      expect(all.some((f) => f.includes(".bulk-bases"))).toBe(false);
    } finally {
      cleanup(r);
    }
  });

  it("leaves only what down.sh accepts at the top of the run directory, and the real down.sh removes the seeded run", () => {
    const r = rig();
    try {
      expect(bash(SEED_BULK, r).status).toBe(0);
      expect(fs.readdirSync(r.run).sort()).toEqual([
        ".sb-throwaway-marker",
        "media",
        "server.env",
      ]);
      expect(fs.existsSync(path.join(r.run, "media", ".bulk-seeded"))).toBe(
        true,
      );
      expect(fs.existsSync(path.join(r.run, "media", ".bulk-seeding"))).toBe(
        false,
      );
      const down = bash(DOWN, r);
      expect(down.stderr).toBe("");
      expect(down.status).toBe(0);
      expect(fs.existsSync(r.run)).toBe(false);
    } finally {
      cleanup(r);
    }
  });

  it("the control: down.sh refuses a run directory with an entry it does not know", () => {
    const r = rig();
    try {
      expect(bash(SEED_BULK, r).status).toBe(0);
      fs.mkdirSync(path.join(r.run, "bulk-bases"), { recursive: true });
      const down = bash(DOWN, r);
      expect(down.status).not.toBe(0);
      expect(down.stderr).toContain("unexpected entry 'bulk-bases'");
      expect(fs.existsSync(r.run)).toBe(true);
    } finally {
      cleanup(r);
    }
  });

  it("each .nfo is well formed, synthetic and dated before today, with a rating, a year, a studio and a genre, and nothing like an address or a secret", () => {
    const r = rig({});
    try {
      expect(bash(SEED_BULK, r, { SB_BULK_ITEMS: "50" }).status).toBe(0);
      for (const f of nfos(path.join(r.run, "media"))) {
        const text = fs.readFileSync(f, "utf8");
        expect(
          text.startsWith(
            '<?xml version="1.0" encoding="utf-8" standalone="yes"?>',
          ),
        ).toBe(true);
        expect(text).toContain("<dateadded>2020-01-01 00:00:00</dateadded>");
        expect(text).toMatch(
          /<plot>Synthetic bulk (film|series|episode)\. No real content\.<\/plot>/,
        );
        expect(text).toMatch(/<mpaa>[A-Z0-9-]+<\/mpaa>/);
        expect(text).toMatch(/<year>\d{4}<\/year>/);
        expect(text).toMatch(/<genre>[A-Za-z ]+<\/genre>/);
        expect(text).not.toMatch(/https?:|@|password|token/i);
        const open = text.match(/<(movie|tvshow|episodedetails)>/)?.[1];
        expect(open).toBeDefined();
        expect(text.trimEnd().endsWith(`</${open}>`)).toBe(true);
      }
    } finally {
      cleanup(r);
    }
  });

  it("is deterministic for one seed, and another seed groups the items differently", () => {
    const a = rig();
    const b = rig();
    const c = rig();
    try {
      for (const [x, seed] of [
        [a, "1"],
        [b, "1"],
        [c, "2"],
      ] as const) {
        expect(
          bash(SEED_BULK, x, { SB_BULK_ITEMS: "60", SB_SEED: seed }).status,
        ).toBe(0);
      }
      expect(grouping(a.run)).toEqual(grouping(b.run));
      expect(grouping(a.run).length).toBeGreaterThan(1);
      expect(grouping(c.run)).not.toEqual(grouping(a.run));
    } finally {
      cleanup(a);
      cleanup(b);
      cleanup(c);
    }
  });

  it("asks ffmpeg for exactly the three clips: 160x90, 30 s looped with -stream_loop -1 to 22, 44 and 95 minutes by -c copy, in mp4, with or without audio", () => {
    for (const silent of ["0", "1"] as const) {
      const r = rig();
      try {
        expect(
          bash(SEED_BULK, r, { SB_SILENT: silent, SB_BULK_ITEMS: "10" }).status,
        ).toBe(0);
        const calls = ffmpegCalls(r);
        expect(calls).toHaveLength(6);
        const encodes = calls.filter((c) => c.includes("testsrc2"));
        const loops = calls.filter((c) => c.includes("-stream_loop -1"));
        expect(encodes).toHaveLength(3);
        expect(loops.map((c) => c.match(/-t (\d+)/)?.[1])).toEqual([
          "1320",
          "2640",
          "5700",
        ]);
        for (const c of encodes) {
          expect(c).toContain("testsrc2=size=160x90:rate=2:duration=30");
          expect(c).toContain("-c:v libx264");
          expect(c).toContain("-f mp4");
          if (silent === "1") {
            expect(c).toContain("-an");
            expect(c).not.toContain("sine=");
            expect(c).not.toContain("-c:a");
          } else {
            expect(c).toContain("sine=frequency=330");
            expect(c).toContain("-c:a aac");
            expect(c).not.toContain("-an");
          }
        }
        for (const c of loops) {
          expect(c).toContain("-c copy");
          expect(c).toContain("-f mp4");
        }
      } finally {
        cleanup(r);
      }
    }
  });

  it("refuses to mix with media seeded in the other SB_SILENT mode", () => {
    const r = rig({ silentRecorded: "1" });
    try {
      fs.mkdirSync(path.join(r.run, "media", "movies"), { recursive: true });
      fs.writeFileSync(path.join(r.run, "media", "movies", "x.mp4"), "");
      const res = bash(SEED_BULK, r, { SB_SILENT: "0" });
      expect(res.status).not.toBe(0);
      expect(res.stderr).toContain("seeded with SB_SILENT=1");
    } finally {
      cleanup(r);
    }
  });

  it("takes the whole range of counts: 1 works, 0, 20001 and non-numbers are refused, and 20000 is accepted (then stopped here by the free-space check)", () => {
    const one = rig();
    try {
      const res = bash(SEED_BULK, one, { SB_BULK_ITEMS: "1" });
      expect(res.status).toBe(0);
      expect(res.stdout).toContain("bulk items: 0 films, 1 episodes");
      expect(mp4s(path.join(one.run, "media"))).toHaveLength(1);
    } finally {
      cleanup(one);
    }
    for (const bad of ["0", "-5", "1.5", "abc", "20001", "50000", "010x"]) {
      const r = rig();
      try {
        const res = bash(SEED_BULK, r, { SB_BULK_ITEMS: bad });
        expect(res.status).not.toBe(0);
        expect(res.stderr).toContain(
          "SB_BULK_ITEMS must be a whole number from 1 to 20000",
        );
      } finally {
        cleanup(r);
      }
    }
    const max = rig({ stubs: ["df"] });
    try {
      const res = bash(SEED_BULK, max, {
        SB_BULK_ITEMS: "20000",
        DF_AVAIL: "1000",
      });
      expect(res.status).not.toBe(0);
      expect(res.stderr).toContain("not enough free space");
      expect(res.stderr).not.toContain("SB_BULK_ITEMS must be");
    } finally {
      cleanup(max);
    }
  });

  it("stops before writing anything when the disk or the inodes are short, and warns on a RAM-backed file system", () => {
    const space = rig({ stubs: ["df"] });
    try {
      const res = bash(SEED_BULK, space, { DF_AVAIL: "1000" });
      expect(res.status).not.toBe(0);
      expect(res.stderr).toContain("not enough free space");
      expect(fs.readdirSync(path.join(space.run, "media"))).toEqual([]);
    } finally {
      cleanup(space);
    }
    const inodes = rig({ stubs: ["df"] });
    try {
      const res = bash(SEED_BULK, inodes, { DF_IAVAIL: "10" });
      expect(res.status).not.toBe(0);
      expect(res.stderr).toContain("not enough free inodes");
      expect(fs.readdirSync(path.join(inodes.run, "media"))).toEqual([]);
    } finally {
      cleanup(inodes);
    }
    const ram = rig({ stubs: ["df"] });
    try {
      const res = bash(SEED_BULK, ram, {
        DF_FSTYPE: "tmpfs",
        SB_BULK_ITEMS: "10",
      });
      expect(res.status).toBe(0);
      expect(res.stderr).toContain("is on tmpfs (RAM)");
    } finally {
      cleanup(ram);
    }
  });

  it("checks that hard links can be made before the first item", () => {
    const r = rig({ stubs: ["ln"] });
    try {
      const res = bash(SEED_BULK, r, {
        SB_BULK_ITEMS: "10",
        STUB_LN_FAIL_PROBE: "1",
      });
      expect(res.status).not.toBe(0);
      expect(res.stderr).toContain("hard links failed");
      expect(
        fs.existsSync(
          path.join(r.run, "media", "movies", "Bulk Film 00001 (1982)"),
        ),
      ).toBe(false);
    } finally {
      cleanup(r);
    }
  });

  it("a directory already there (an earlier partial run) stops the script at once, leaves its file as it was, keeps the partial marker, and a rerun names the partial seeding", () => {
    const r = rig();
    try {
      const dir = path.join(r.run, "media", "movies", "Bulk Film 00001 (1982)");
      fs.mkdirSync(path.join(r.run, "media", "movies"), { recursive: true });
      fs.mkdirSync(dir, { recursive: true });
      const target = path.join(dir, "Bulk Film 00001 (1982).mp4");
      fs.writeFileSync(target, "keep");
      const first = bash(SEED_BULK, r, { SB_BULK_ITEMS: "10" });
      expect(first.status).not.toBe(0);
      expect(first.stderr).toContain(
        "partially seeded: run down.sh and start over",
      );
      expect(fs.readFileSync(target, "utf8")).toBe("keep");
      expect(fs.existsSync(path.join(r.run, "media", ".bulk-seeding"))).toBe(
        true,
      );
      const again = bash(SEED_BULK, r, { SB_BULK_ITEMS: "10" });
      expect(again.status).not.toBe(0);
      expect(again.stderr).toContain(
        "partial bulk seeding found; run down.sh and start over",
      );
    } finally {
      cleanup(r);
    }
  });

  it("a link that finds its file already there is an error, never a silent replacement (ln, not ln -f)", () => {
    const r = rig({ stubs: ["ln"] });
    try {
      const res = bash(SEED_BULK, r, {
        SB_BULK_ITEMS: "10",
        STUB_LN_PRECREATE: "1",
      });
      expect(res.status).not.toBe(0);
      expect(res.stderr).toContain("could not link");
      expect(res.stderr).toContain("partially seeded");
      const file = path.join(
        r.run,
        "media",
        "movies",
        "Bulk Film 00001 (1982)",
        "Bulk Film 00001 (1982).mp4",
      );
      expect(fs.readFileSync(file, "utf8")).toBe("keep");
    } finally {
      cleanup(r);
    }
  });

  it("a file system that reports no inodes at all (btrfs) is not refused for them: the inode check is skipped with a note", () => {
    const r = rig({ stubs: ["df"] });
    try {
      const res = bash(SEED_BULK, r, {
        DF_ITOTAL: "0",
        DF_IAVAIL: "0",
        SB_BULK_ITEMS: "10",
      });
      expect(res.status).toBe(0);
      expect(res.stderr).toContain("inodes of");
      expect(res.stderr).toContain("not checked");
      expect(res.stderr).not.toContain("not enough free inodes");
    } finally {
      cleanup(r);
    }
  });

  it("a df that cannot answer (no --output, as on BusyBox) does not kill the script: the checks are skipped with notes", () => {
    const r = rig({ stubs: ["df"] });
    try {
      const res = bash(SEED_BULK, r, { DF_FAIL: "1", SB_BULK_ITEMS: "10" });
      expect(res.status).toBe(0);
      expect(res.stderr).toContain("cannot read the free space");
      expect(res.stderr).toContain("not checked");
      expect(mp4s(path.join(r.run, "media"))).toHaveLength(10);
    } finally {
      cleanup(r);
    }
  });

  it("configure.sh refuses a half-seeded library: with media/.bulk-seeding it stops with the partial message, and without it it goes on to the next check", () => {
    const r = rig();
    try {
      fs.writeFileSync(path.join(r.run, "media", ".bulk-seeding"), "");
      const half = bash(CONFIGURE, r);
      expect(half.status).not.toBe(0);
      expect(half.stderr).toContain(
        "partially seeded: run down.sh and start over",
      );
      fs.rmSync(path.join(r.run, "media", ".bulk-seeding"), {
        recursive: true,
        force: true,
      });
      const whole = bash(CONFIGURE, r);
      expect(whole.status).not.toBe(0);
      expect(whole.stderr).toContain("no credentials.env");
      expect(whole.stderr).not.toContain("partially seeded");
    } finally {
      cleanup(r);
    }
  });

  it("refuses a second seeding after a complete one", () => {
    const r = rig();
    try {
      expect(bash(SEED_BULK, r, { SB_BULK_ITEMS: "10" }).status).toBe(0);
      const again = bash(SEED_BULK, r, { SB_BULK_ITEMS: "10" });
      expect(again.status).not.toBe(0);
      expect(again.stderr).toContain("already seeded in bulk");
    } finally {
      cleanup(r);
    }
  });

  it("the tool's own run checks apply: no marker, the home directory, a relative path and a missing run record are each refused, and nothing is written", () => {
    const noMarker = rig();
    try {
      fs.rmSync(path.join(noMarker.run, ".sb-throwaway-marker"), {
        recursive: true,
        force: true,
      });
      const res = bash(SEED_BULK, noMarker);
      expect(res.status).not.toBe(0);
      expect(res.stderr).toContain("has no valid .sb-throwaway-marker");
      expect(fs.readdirSync(path.join(noMarker.run, "media"))).toEqual([]);
    } finally {
      cleanup(noMarker);
    }
    const home = rig();
    try {
      const res = bash(SEED_BULK, home, { HOME: home.run });
      expect(res.status).not.toBe(0);
      expect(res.stderr).toContain("refusing to use");
    } finally {
      cleanup(home);
    }
    const relative = rig();
    try {
      const res = bash(SEED_BULK, relative, { SB_THROWAWAY_DIR: "run" });
      expect(res.status).not.toBe(0);
      expect(res.stderr).toContain("must be an absolute path");
    } finally {
      cleanup(relative);
    }
    const noRecord = rig();
    try {
      fs.rmSync(path.join(noRecord.parent, "state"), {
        recursive: true,
        force: true,
      });
      const res = bash(SEED_BULK, noRecord);
      expect(res.status).not.toBe(0);
      expect(res.stderr).toContain("has no run record");
    } finally {
      cleanup(noRecord);
    }
  });

  it("writes nothing outside the run directory (and the stub's own log), and the script holds no real value", () => {
    const r = rig();
    try {
      const before = fs.readdirSync(r.parent).sort();
      expect(bash(SEED_BULK, r, { SB_BULK_ITEMS: "30" }).status).toBe(0);
      expect(fs.readdirSync(r.parent).sort()).toEqual(
        [...before, "ffmpeg.log"].sort(),
      );
      expect(fs.readdirSync(path.join(r.parent, "home"))).toEqual([]);
      const script = fs.readFileSync(SEED_BULK, "utf8");
      expect(script).not.toMatch(
        /https?:\/\/|password|token|api_key|Authorization/i,
      );
    } finally {
      cleanup(r);
    }
  });
});
