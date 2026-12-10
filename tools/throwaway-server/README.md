# Throwaway Jellyfin 12 server

A disposable Jellyfin 12 server in Docker holding only synthetic media, for testing StationBreak sign-in,
library listing and HLS playback on a device or the Vega Virtual Device without touching anyone's real library.
It is meant to be thrown away: `down.sh` deletes everything it made.

## Usage

Needs `docker`, `ffmpeg` (with libx264 and drawtext), `curl`, `jq` and `openssl`. Run from this directory, in order:

```sh
./up.sh           # container on 127.0.0.1 only, then the first-run wizard (admin account) straight away
./seed-media.sh   # 8 series x 2 seasons x 4 episodes and 30 films, with .nfo metadata (about 450 MB)
./configure.sh    # two libraries, scan, one non-admin user, then the .configured sentinel
./expose.sh <ip>  # optional: republish on a LAN address (see below)
./down.sh         # remove the container, its network and the working directory
```

| Variable                   | Default                                  | Meaning                                                   |
| -------------------------- | ---------------------------------------- | --------------------------------------------------------- |
| `SB_THROWAWAY_DIR`         | `mktemp -d` (never inside the repo)      | Working directory. Later scripts find it again.          |
| `SB_PORT`                  | `18096`                                  | Host port (`up.sh` only; later scripts read `server.env`). |
| `SB_JELLYFIN_IMAGE`        | `jellyfin/jellyfin:12.4.20261026-211555` | `jellyfin/jellyfin:12.x` tag. Refused otherwise.          |
| `SB_PULL`                  | unset                                    | `1` pulls exactly that tag if it is not local.            |
| `SB_JELLYFIN_IMAGE_FORCE`  | unset                                    | `1` allows any image name.                                |
| `SB_SILENT`                | `0`                                      | `1` makes `seed-media.sh` generate video-only clips.      |
| `SB_SUBS`                  | `1`                                      | `0` skips the English `.en.srt` subtitle sidecar per clip (made with the clip: a clip seeded before keeps none). |
| `SB_SEED`, `SB_JOBS`       | `1`, `8`                                 | Seed for durations and tones; parallel ffmpeg jobs.       |
| `SB_LONG`                 | unset (0)                                | `1` makes realistic lengths (episodes 20-25 min, films 80-100 min) so the engine can fill channels; about 4 GB. |
| `SB_CLUSTER`              | unset (0)                                | `1` (with `SB_LONG=1`) clusters the years (series 2014-2022, films 1985-2024) so the app builds channels: see "Seeding for a lineup". |
| `SB_ALLOW_ANY_ADDRESS`     | unset                                    | `1` lets `expose.sh` publish on `0.0.0.0`.                |
| `SB_ALLOW_OLD_DOCKER`      | unset                                    | `1` lets `up.sh` run on Docker Engine older than 28.      |

`up.sh` always binds `127.0.0.1` and refuses anything else, and runs the wizard (`wizard.sh`) as soon as the server
is healthy, so the open first-run wizard exists only for seconds and never off loopback. It refuses to run on Docker
Engine older than 28 unless `SB_ALLOW_OLD_DOCKER=1` (see the caveats below). It writes `server.env` (bind, port, container name, image tag
and id) into the working directory; `configure.sh`, `expose.sh` and `down.sh` read it from there, not from the
environment. Before the wizard (`wizard.sh`, run by `up.sh`) and `configure.sh` do anything, they check that the server answering on that port reports the
same server id as the `config/` directory of this run, so they cannot configure someone else's server. The working
directory is recorded in `~/.local/state/sb-throwaway/current` (with a random nonce that is also in the marker) and in
`~/.local/state/sb-throwaway/runs/<nonce>` (mode 700 directory); `up.sh` creates the directory itself with
`mkdir -m 700` (it must not already exist, symlinks are never followed). The default `mktemp -d` location may be a RAM-backed `/tmp`; set
`SB_THROWAWAY_DIR` for disk.

The image is never pulled unless you set `SB_PULL=1`. On a machine without the image, run
`SB_PULL=1 ./up.sh`. The resolved image id is printed and recorded in `server.env`.

## Seeding for a lineup (so the app builds channels)

The app builds a themed channel only from a pool holding 12 hours of airable runtime (the Fire's rule, `LineupDefaults.MIN_AIRABLE_RUNTIME_MS`).
The first choice finalises however few themed channels fill (Fire #1246), so the four Odds & Ends channels air from any seed. The default seed
(clips of 2 to 6 minutes, about 6 hours in all) fills no themed channel, and `SB_LONG=1` alone spreads the years over 1955-2024 and 1975-2021,
so only two fill. For a fuller lineup:

```sh
./up.sh
SB_LONG=1 SB_CLUSTER=1 ./seed-media.sh   # add SB_SILENT=1 for the virtual device
./configure.sh
```

`seed-media.sh` prints the seed's total runtime and says so when it is under 12 hours. `app/src/data/throwawaySeed.test.ts` plans these shapes
headlessly (default: the four Odds & Ends only; `SB_LONG=1`: two themed channels; `SB_LONG=1 SB_CLUSTER=1`: three) and reads the script, so the two cannot drift apart.

## A large library (scale checks)

`seed-bulk.sh` makes a library of thousands of metadata-only items for the scale checks (#100: first sync time and memory, the lineup build and the guide
with a big library; #185: cold launches on one). Run it after `up.sh` and before `configure.sh`, instead of or together with `seed-media.sh`:

```sh
./up.sh
SB_BULK_ITEMS=10000 ./seed-bulk.sh   # default 10000, from 1 to 20000
./configure.sh
```

It writes 4 films in 10 and the rest episodes (40 to a series, 4 seasons of 10), each an `.nfo` (synthetic names `Bulk Film 00001`, `Bulk Show 0001 S01E01`; ratings across the US
ladder, genres, studios, years from 1975, a tag per series, `<dateadded>2020-01-01`) plus an `.mp4` that is a hard link to one of three small base clips of about 22, 44 and 95 minutes
(160x90, encoded once and looped without re-encoding), chosen from the item's index and `SB_SEED`. The server probes each file, so the runtimes are the base clips'. Every item shows
the same test picture: it is for counting, syncing and planning, not for judging playback. `SB_SILENT=1` leaves the clips without an audio track (as for `seed-media.sh`, and the same
refusal to mix). Everything is under `media/`, which `down.sh` accepts: the base clips in `media/.bulk-bases` (named `*.base`, so the `*.mp4` count `configure.sh` waits for is the item count)
and the markers `media/.bulk-seeding` (while it runs) and `media/.bulk-seeded` (when it is done). One bulk seeding per run. A run that stops part way (ffmpeg, a full disk, Ctrl-C) says so and
leaves `.bulk-seeding`: run `./down.sh` and start over; a rerun is refused, and a link whose file is already there is an error, never a replacement.

**Disk, inodes, memory.** About 3 inodes and 12 KB per item plus about 50 MB of base clips: 10000 items are about 30000 inodes and 90 MB, 20000 about 60000 inodes and 180 MB. The script
checks the free space and inodes first and refuses when they are short (a file system that does not report inodes, such as btrfs, or a `df` that cannot answer, skips that check with a note). `configure.sh` refuses a library whose bulk seeding stopped part way (the `media/.bulk-seeding` marker). On a RAM-backed `/tmp` (tmpfs) this is memory, and it warns; set `SB_THROWAWAY_DIR` for disk. Hard links need one file
system and a link-count limit (ext4 allows about 65000 links per file; 20000 items make about 7000 per clip, so it is not reached).

**Not verified.** The script has been run on 10000 items (about 25 to 50 s) but never against a running Jellyfin: whether the server counts that many hard-linked clips, and whether its first scan
finishes inside `configure.sh`'s 10-minute wait (the container has 3 GB of memory and 4 CPUs), is the first check for whoever runs it (`SB_BULK_ITEMS=300` first, then 10000). 20000 is the most the
script accepts and is untested against a server.
`app/src/data/throwawayBulkSeed.test.ts` runs the script, `down.sh` and the tool's real library in a scratch directory with stubs for `ffmpeg`, `docker`, `df` and `ln`.

## Virtual device: silent media

The Vega Virtual Device has no audio server and fails on any stream that has an audio track, and Jellyfin will not
drop the audio track on request. For the virtual device, seed video-only media:

```sh
./up.sh
SB_SILENT=1 ./seed-media.sh   # every clip has exactly one stream, video; no audio input, -an
./configure.sh
```

`SB_SILENT` is 0 or 1 (default 0) and is recorded in `server.env`; `seed-media.sh` refuses to mix modes in one run.
Use the default (with audio) for real devices.

## What is in it

- Libraries `Shows` (`/media/shows`) and `Movies` (`/media/movies`), read from local `.nfo` files only. Internet
  metadata providers are off and nothing is written back to the media.
- Names like `Synthetic Show A` and `Synthetic Film 07`; 640x360 H.264 + AAC clips of 2 to 6 minutes with a
  burned-in label and timecode. Durations come from a seeded checksum, so the set is repeatable.
- Official ratings across the US ladder (TV-Y, TV-Y7, TV-G, G, PG, TV-PG, PG-13, TV-14, R, TV-MA), genres
  (including Animation, Kids, Family, Comedy, Drama, Crime, Horror), a studio or network and a year on every item.
- Admin user `sb-admin` and a non-admin user `sb-viewer` (playback allowed, access to both libraries). Their
  passwords are generated per run and written only to `${SB_THROWAWAY_DIR}/credentials.env` (mode 600). Nothing
  prints or logs them. Point the app at `SB_URL` and sign in as `SB_USER`.

## Reaching it from a device

- Same machine: `http://127.0.0.1:18096`.
- Vega Virtual Device: the host is `10.0.2.2`, so use `http://10.0.2.2:18096`. Loopback publishing is enough.
- A device on the LAN (for example a Fire TV stick): on the machine running the server, in order,
  `./up.sh`, `./seed-media.sh`, `./configure.sh`, then `./expose.sh <the machine's LAN IPv4>`. `expose.sh`
  requires the `.configured` sentinel (written last by `configure.sh`, holding this run's nonce), signs in as the
  admin from `credentials.env` and checks that account is the server's only administrator, then recreates the container on the same `config/`,
  `cache/` and `media/` published on that address, and updates `SB_URL` in `credentials.env`. Use a specific
  address; `0.0.0.0` needs `SB_ALLOW_ANY_ADDRESS=1`. Run `./down.sh` when the test is over.

## Network exposure caveats

- Ports published by Docker bypass host firewalls such as ufw and firewalld (Docker adds its own iptables/nftables
  rules ahead of them). Do not rely on them to restrict who can reach an exposed server.
- Loopback publishing is only safe on a recent engine. To my knowledge Docker Engine 28.0.0 is the first release
  that stops other hosts on the same network segment from reaching ports published on `127.0.0.1`; `up.sh` refuses
  older engines unless `SB_ALLOW_OLD_DOCKER=1`. Check the Docker release notes for your version.
- The container's outbound traffic is not restricted. Internet metadata providers are disabled in the libraries,
  but the server itself can still reach the network (plugin and update checks, for example).

## Safety rules

- Synthetic data only. No real server address, token, user, password, library name or media title in code,
  commits or logs.
- Everything created is named `sb-throwaway-*` (container, network) and labelled `sb-throwaway=1`; the container and network also carry
  `sb-throwaway.nonce=<run nonce>`, and `down.sh` and `expose.sh` act on them only when it matches the marker's nonce. No existing container, network or volume is
  stopped, restarted, removed, exec'd into or reconfigured, and none is inspected; the scripts inspect only
  objects named `sb-throwaway-*`, plus the Jellyfin image's metadata. No existing media or config directory is read
  or mounted.
- No `--gpus`, no devices: software transcoding only. The container runs as the invoking user with
  `--cap-drop ALL`, `no-new-privileges` and `--pids-limit 512`, and is labelled so Watchtower skips it.
- `down.sh` deletes a directory only if it has a run record in `~/.local/state/sb-throwaway/runs/` naming that exact
  path (a marker file alone proves nothing, anyone can write one), the marker nonce matches, the directory is owned
  by the current user, it is not inside the repository, `/` or `$HOME`, and it holds nothing but the files this tool
  creates. It uses `rm -rf --one-file-system --`.

## Residual risk

Between the container starting and `wizard.sh` finishing (seconds, on loopback), another local process could reach
the unauthenticated wizard endpoints and alter startup settings. The scripts cannot prevent that, so before
publishing `expose.sh` requires that the admin from `credentials.env` signs in and is the only administrator, that
no API keys exist, and that the server holds exactly the accounts `sb-admin` and `sb-viewer`. Anything else, for
example a changed server setting or a plugin, is not checked. On a shared machine, treat the server as untrusted.
