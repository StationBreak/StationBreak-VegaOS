import type { PlaybackSource, PlaybackTarget } from "./playbackSource";

/**
 * Playback from the signed-in Jellyfin server. NOT BUILT YET: it always answers "nothing to play". What is missing, as
 * found in `packages/jellyfin` and `packages/core` on this branch:
 *
 * 1. `MediaServer.playbackInfo(session, item, request)` gives the sources and a `StreamUrls` whose `hls(...)` builds the
 *    `master.m3u8` URL (no credential in it, no start offset: the server rejects `StartTimeTicks` on segment requests,
 *    ADR-0016). That part exists and is tested.
 * 2. TODO(jellyfin): there is no way to FETCH it as the signed-in user. The token travels only in the `Authorization`
 *    header, and the one choke point that adds it, `ApiClient.sendAuthorized`, reads at most 1 MiB as text and asks for
 *    JSON. A playlist fits; a media segment is binary and larger. Needed: a bytes-returning authorized GET on the client
 *    (same transport contract, cleartext gate and binding as `sendAuthorized`, no redirect following, a size cap per
 *    segment), exposed so the feeder's `fetch` can call it without the app ever holding the token. The app must not
 *    build the header by hand.
 * 3. TODO(jellyfin): `HlsUrls.hls` fixes `SegmentContainer=ts`. The spike measured only fMP4 in the media source;
 *    `video/mp2t` is NOT MEASURED. Either measure TS, or add an fMP4 container option.
 * 4. TODO(jellyfin): there is no video-only option (no way to leave the audio out), which the virtual device needs.
 *    Whether the server takes one for HLS is not in the repo's docs; not guessed here.
 */
export class ServerPlaybackSource implements PlaybackSource {
  describe(): Promise<PlaybackTarget> {
    return Promise.resolve({
      kind: "none",
      reason: "serverStreamNotImplemented",
    });
  }
}
