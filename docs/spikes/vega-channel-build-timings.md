# Channel building on the stick: step timings (#464, #462)

The sections up to "Fire on a stick" are the Vega 4K stick, measured 2026-12-28, debug builds, against a throwaway
server with a synthetic library of 5,000 items (2,000 films, about a third of them 5 h long). One run of each there, so
differences of a second or two may be noise. The figures were read from the device during the two runs. The logs are not
in this repository, so they cannot be checked from it.

## First load, from Continue

| Step | ac47d36 | 2cbd4df |
| --- | --- | --- |
| Libraries | 0.1 s | |
| Film items | 1.6 s | |
| Series items | 2.7 s | |
| Collections | 0.4 s | |
| Planning | 6.1 s | 4.8 s |
| Channel days | 6.7 s | 7.8 s |
| Save | 1.1 s | |
| Load done | 18.8 s | 18.7 s |
| Channels screen | 21.5 s | 21.5 s |
| First picture | 29.7 s | 28.9 s |

An empty cell was not recorded. Planning and channel days include the pauses between steps (`app/src/data/plan.ts`).
2cbd4df adds #1007 and #1010 (kept rating reads and studio keys), among other merges. On desktop Hermes with a
synthetic 5,000-item set, #1007 took channel days from 478 to 377 ms and the first plan from 548 to 483 ms, and #1010
took the first plan from 517 to 419 ms. Those figures are in the two pull requests. On the stick, load done did not change and channel days was slower in this one run.

## Restart from the stored lineup

| | ac47d36 (4 runs) | 2cbd4df (7 runs) |
| --- | --- | --- |
| Channels screen | 4.7 to 5.1 s | 5.1 to 7.0 s |
| First picture | 12.9 to 16.6 s | 13.1 to 16.8 s |

Both builds had freezes of about 2 s on some restarts.

## Channel flips (#462)

20 flips on each build: the app did not crash. With long films (playlists of megabytes) a flip took 4.3 to 7.0 s on
ac47d36 and 4.5 to 6.0 s on 2cbd4df; short items took 1.9 to 3.7 s.

## Fire on a stick

Measured 2026-12-31 on a Fire TV Stick 4K Max (AFTKRT, Fire OS 8.1.8.7): Fire v1.0.0 (2bb2001c), a release-style
build, against a throwaway server with 2,000 films and 3,000 episodes in 75 series. The library is the same size as
the Vega one, not the same server. Times were read from screen recordings, which add a little load; the recordings are
not in this repository.

| Fire, 3 runs each | Time |
| --- | --- |
| First load: Continue to channels screen and picture, which appear together | 20.4 to 22.7 s |
| Restart: launch to picture (no channels screen) | 8.5 to 11.0 s |

In Fire's first run, fetching the library took about 11 s, building channels 6 s and tuning 5 s.

Against the Vega debug builds (release figures are below):

- First load: Vega (2cbd4df) showed the channels screen at 21.5 s and the picture at 28.9 s. Planning and channel days
  together took 12.6 s.
- Restart with saved days used: Vega (4c91ddf) showed the picture at 8.3 to 10.7 s, from the
  [stick run on #903](https://github.com/StationBreak/StationBreak-VegaOS/issues/903#issuecomment-8223583448).

## Vega release build

Measured 2026-12-31 on the Vega 4K stick: main at 35baa64, release build plus a local change (not committed) that keeps
the trace lines printing, against the same kind of server as the Fire run (2,000 films, 3,000 episodes, 75 series). Vega
has no screen recording, so times are from the device log, and "picture" is when the OS starts audio output. Fire was
timed from video on a different stick, so treat differences of about 1 s as noise. The logs are not in this repository.

| Seconds | Vega, 3 runs | Fire, 3 runs |
| --- | --- | --- |
| First load: channels screen | 17.7 to 18.0 | 20.4 to 22.7 (with the picture) |
| First load: first picture | 22.8 to 24.2 | 20.4 to 22.7 |
| Restart: first picture, saved days used | 9.3 to 11.1 (3 of 4 runs logged it) | 8.5 to 11.0 |

On first load, fetching the library took about 3.9 s and building channels 11.5 to 11.7 s, against 6 s for Fire's one
split run. So #464's "within Fire's time" is not met for channel building (#1067).

## Not measured

- A real library (#462 asks for one; only Phil's go allows that).
