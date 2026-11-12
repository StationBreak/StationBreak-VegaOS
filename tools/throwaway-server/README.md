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
| `SB_SEED`, `SB_JOBS`       | `1`, `8`                                 | Seed for durations and tones; parallel ffmpeg jobs.       |
| `SB_ALLOW_ANY_ADDRESS`     | unset                                    | `1` lets `expose.sh` publish on `0.0.0.0`.                |
| `SB_ALLOW_OLD_DOCKER`      | unset                                    | `1` lets `up.sh` run on Docker Engine older than 28.      |

`up.sh` always binds `127.0.0.1` and refuses anything else, and runs the wizard (`wizard.sh`) as soon as the server
is healthy, so the open first-run wizard exists only for seconds and never off loopback. It refuses to run on Docker
Engine older than 28 unless `SB_ALLOW_OLD_DOCKER=1` (see the caveats below). It writes `server.env` (bind, port, container name, image tag
and id) into the working directory; `configure.sh`, `expose.sh` and `down.sh` read it from there, not from the
environment. Before `configure.sh` runs the wizard it checks that the server answering on that port reports the
same server id as the `config/` directory of this run, so it cannot configure someone else's server. The working
directory is recorded, with a random nonce also stored in its marker file, in
`~/.local/state/sb-throwaway/current`. The default `mktemp -d` location may be a RAM-backed `/tmp`; set
`SB_THROWAWAY_DIR` for disk.

The image is never pulled unless you set `SB_PULL=1`. On a machine without the image, run
`SB_PULL=1 ./up.sh`. The resolved image id is printed and recorded in `server.env`.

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
- A device on the LAN (for example a Roku): on the machine running the server, in order,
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
  stopped, restarted, removed, inspected, exec'd into or reconfigured. No existing media or config directory is read
  or mounted.
- No `--gpus`, no devices: software transcoding only. The container runs as the invoking user with
  `--cap-drop ALL`, `no-new-privileges` and `--pids-limit 512`, and is labelled so Watchtower skips it.
- `down.sh` deletes a directory only if it holds the marker written by `up.sh`, the marker holds a valid nonce, it matches the
  pointer file when the pointer names that directory, the directory is owned by the current user, and it is not inside the repository, `/` or `$HOME`.
