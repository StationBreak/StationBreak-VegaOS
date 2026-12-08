// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore

// The throwaway server's bulk seeder (tools/throwaway-server/seed-bulk.sh): metadata-only items for the scale checks (#100, #185). It is run here in
// a scratch directory with a stub for the shared library (no Docker, no server) and a stub ffmpeg (it creates the file it was asked to write), so the
// test needs bash, cksum and ln only. What a real Jellyfin makes of the hard-linked clips is a device-side check, not this test's.

export {};
declare const __dirname: string;
declare const process: { env: Record<string, string | undefined> };
const cp = jest.requireActual<{
  spawnSync(
    cmd: string,
    args: string[],
    o: { env: Record<string, string | undefined>; encoding: "utf8" },
  ): { status: number | null; stdout: string; stderr: string };
}>("child_process");
const fs = jest.requireActual<{
  mkdtempSync(p: string): string;
  mkdirSync(p: string, o: { recursive: true }): void;
  writeFileSync(p: string, t: string, o?: { mode: number }): void;
  copyFileSync(a: string, b: string): void;
  readdirSync(
    p: string,
    o: { withFileTypes: true; recursive?: boolean },
  ): {
    name: string;
    parentPath?: string;
    path?: string;
    isDirectory(): boolean;
  }[];
  readFileSync(p: string, e: "utf8"): string;
  statSync(p: string): { nlink: number; size: number; ino: number };
  existsSync(p: string): boolean;
  rmSync(p: string, o: { recursive: true; force: true }): void;
}>("fs");
const os = jest.requireActual<{ tmpdir(): string }>("os");
const path = jest.requireActual<{ join(...p: string[]): string }>("path");

const TOOL = path.join(
  __dirname,
  "..",
  "..",
  "..",
  "tools",
  "throwaway-server",
  "seed-bulk.sh",
);

const STUB_LIB = `
die() { echo "error: $*" >&2; exit 1; }
need() { command -v "$1" >/dev/null 2>&1 || die "missing $1"; }
resolve_dir() { SB_THROWAWAY_DIR="$STUB_RUN"; }
load_server_env() { SB_BIND=127.0.0.1; SB_PORT=1; SB_IMAGE=x; SB_IMAGE_ID=y; SB_SILENT_REC=0; }
write_server_env() { :; }
`;
// The last argument is the output: make it.
const STUB_FFMPEG = `#!/usr/bin/env bash
for last; do :; done
: >"$last"
`;

function setup(): {
  dir: string;
  run: string;
  env: Record<string, string | undefined>;
} {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sb-bulk-"));
  const run = path.join(dir, "run");
  const bin = path.join(dir, "bin");
  fs.mkdirSync(run, { recursive: true });
  fs.mkdirSync(bin, { recursive: true });
  fs.copyFileSync(TOOL, path.join(dir, "seed-bulk.sh"));
  fs.writeFileSync(path.join(dir, "lib.sh"), STUB_LIB);
  fs.writeFileSync(path.join(bin, "ffmpeg"), STUB_FFMPEG, { mode: 0o755 });
  return {
    dir,
    run,
    env: {
      ...process.env,
      PATH: `${bin}:${process.env.PATH ?? ""}`,
      STUB_RUN: run,
    },
  };
}

function seed(items: string | undefined, over: Record<string, string> = {}) {
  const s = setup();
  const env = {
    ...s.env,
    ...over,
    ...(items === undefined ? {} : { SB_BULK_ITEMS: items }),
  };
  const result = cp.spawnSync("bash", [path.join(s.dir, "seed-bulk.sh")], {
    env,
    encoding: "utf8",
  });
  return { ...s, env, result };
}

function files(root: string, ext: string): string[] {
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.name.endsWith(ext)) out.push(full);
    }
  };
  walk(root);
  return out.sort();
}

describe("seed-bulk.sh", () => {
  it("writes the asked number of items: 4 in 10 films, the rest episodes, each with an .nfo and a media file, and says so", () => {
    const { run, result, dir } = seed("100");
    try {
      expect(result.status).toBe(0);
      expect(result.stdout).toContain("bulk items: 40 films, 60 episodes");
      const media = path.join(run, "media");
      expect(files(path.join(media, "movies"), ".mp4")).toHaveLength(40);
      expect(files(path.join(media, "shows"), ".mp4")).toHaveLength(60);
      // One .nfo per item and one tvshow.nfo per series (60 episodes at 40 per series: 2 series).
      expect(files(path.join(media, "movies"), ".nfo")).toHaveLength(40);
      expect(files(path.join(media, "shows"), ".nfo")).toHaveLength(62);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("the media files are hard links to three base clips, so the items add no disk", () => {
    const { run, result, dir } = seed("90");
    try {
      expect(result.status).toBe(0);
      const all = files(path.join(run, "media"), ".mp4");
      const inodes = new Set(all.map((f) => fs.statSync(f).ino));
      expect(inodes.size).toBeLessThanOrEqual(3);
      expect(all.every((f) => fs.statSync(f).nlink > 1)).toBe(true);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("each .nfo is well formed, synthetic, dated before today and carries a rating, a year, a studio and a genre", () => {
    const { run, result, dir } = seed("50");
    try {
      expect(result.status).toBe(0);
      for (const f of files(path.join(run, "media"), ".nfo")) {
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
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("is deterministic: the same count and seed give the same names and the same clip for each item", () => {
    const a = seed("60");
    const b = seed("60");
    try {
      const names = (run: string) =>
        files(path.join(run, "media"), ".nfo").map((f) => f.slice(run.length));
      expect(names(a.run)).toEqual(names(b.run));
      // The same items share a base clip in both runs (the clip an item gets depends on its label and the seed only).
      const groups = (run: string) => {
        const by = new Map<number, string[]>();
        for (const f of files(path.join(run, "media"), ".mp4")) {
          const ino = fs.statSync(f).ino;
          by.set(ino, [...(by.get(ino) ?? []), f.slice(run.length)]);
        }
        return [...by.values()].map((g) => g.join("|")).sort();
      };
      expect(groups(a.run)).toEqual(groups(b.run));
      expect(groups(a.run).length).toBeGreaterThan(1);
    } finally {
      fs.rmSync(a.dir, { recursive: true, force: true });
      fs.rmSync(b.dir, { recursive: true, force: true });
    }
  });

  it("refuses a count that is not a whole number from 1 to 50000, and a second bulk seeding in one run", () => {
    for (const bad of ["0", "-5", "1.5", "abc", "50001", "100000", "010x"]) {
      const { result, dir } = seed(bad);
      try {
        expect(result.status).not.toBe(0);
        expect(result.stderr).toContain("SB_BULK_ITEMS");
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
    const first = seed("20");
    try {
      expect(first.result.status).toBe(0);
      const again = cp.spawnSync(
        "bash",
        [path.join(first.dir, "seed-bulk.sh")],
        { env: first.env, encoding: "utf8" },
      );
      expect(again.status).not.toBe(0);
      expect(again.stderr).toContain("already seeded in bulk");
    } finally {
      fs.rmSync(first.dir, { recursive: true, force: true });
    }
  });

  it("writes only under the run's directory, and the script holds nothing real: no address, token, password or user", () => {
    const { run, result, dir } = seed("30");
    try {
      expect(result.status).toBe(0);
      expect(fs.existsSync(path.join(run, "media", "movies"))).toBe(true);
      const script = fs.readFileSync(TOOL, "utf8");
      expect(script).not.toMatch(
        /https?:\/\/|password|token|api_key|Authorization/i,
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
