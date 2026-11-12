# Throwaway Jellyfin 12 server

A disposable Jellyfin 12 server in Docker holding only synthetic media, for testing StationBreak sign-in,
library listing and HLS playback on a device or the Vega Virtual Device without touching anyone's real library.
It is meant to be thrown away: `down.sh` deletes everything it made.

## Usage

Needs `docker`, `ffmpeg` (with libx264 and drawtext), `curl`, `jq` and `openssl`. Run from this directory, in order:

```sh
./up.sh           # container sb-throwaway-jellyfin, empty config/cache/media in a fresh directory
./seed-media.sh   # 8 series x 2 seasons x 4 episodes and 30 films, with .nfo metadata (about 450 MB)
./configure.sh    # first-run wizard, two libraries, scan, one non-admin user
./down.sh         # remove the container, its network and the working directory
```

| Variable             | Default                                  | Meaning                                         |
| -------------------- | ---------------------------------------- | ----------------------------------------------- |
| `SB_THROWAWAY_DIR`   | `mktemp -d` (never inside the repo)      | Working directory. Later scripts find it again. |
| `SB_BIND`            | `127.0.0.1`                              | Host address the web port is published on.      |
| `SB_PORT`            | `18096`                                  | Host port.                                      |
| `SB_JELLYFIN_IMAGE`  | `jellyfin/jellyfin:12.4.20261026-211555` | A Jellyfin 12 image that is already local.      |
| `SB_SEED`, `SB_JOBS` | `1`, `8`                                 | Seed for durations/tones; parallel ffmpeg jobs. |

`up.sh` records the working directory in `~/.local/state/sb-throwaway/current` so the other scripts need no
arguments. The default `mktemp -d` location may be a RAM-backed `/tmp`; set `SB_THROWAWAY_DIR` for disk.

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
- A device on the LAN: whoever runs this must set `SB_BIND` to a host address (for example the LAN address, or
  `0.0.0.0`) before `up.sh`, and accepts that the server is then reachable on the network. It holds only
  synthetic data, but `sb-admin` is a real admin, so do not leave it up. The scripts never choose this for you.

## Safety rules

- Synthetic data only. No real server address, token, user, password, library name or media title in code,
  commits or logs.
- Everything created is named `sb-throwaway-*` (container, network). No existing container, network or volume is
  stopped, restarted, removed, inspected, exec'd into or reconfigured. No existing media or config directory is read
  or mounted.
- No `--gpus`, no devices: software transcoding only. The container is labelled so Watchtower skips it.
- Images are never pulled (`--pull=never`); `up.sh` fails if the image is not already local.
- `down.sh` refuses to delete a directory that lacks the marker file `.sb-throwaway-marker` written by `up.sh`.
