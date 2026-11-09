# #9 Live TV: tune at offset, flipping, banner, dead items, reporting

Mirror of GitHub issue #9 (the GitHub issue is the tracker; this copy is for tools without GitHub access).

**Goal:** turn on the app and a channel is playing at the right point in the right show.

Reference: ADR-0017 (schedule wins, ident card to the end of a block, dead item: retry, slate, 30-minute rule,
stand-ins, drift for this sitting only), ADR-0018 (report a safe position, never the real one; 30 s settle; 90%
watched marks played), ADR-0021 (pause and seek), `feature/live/` for behaviour (not code).

- Tune: `whatsOn(now)` → item + offset → play from that offset.
- Up/Down flip with the channel banner; last channel recalled.
- Dead item handling and stand-ins per ADR-0017; timings as configurable defaults (`LiveTimings`).
- Playback reporting per ADR-0018.

**Done when:** on a device, opening the app plays the last channel at the scheduled offset, flips work, and a
deliberately unplayable item follows ADR-0017.
