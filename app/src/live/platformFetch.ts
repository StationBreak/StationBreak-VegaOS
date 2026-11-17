import type { StreamFetch } from "./streamFetch";

// The platform's `fetch`, for the debug test stream only (`SyntheticPlaybackSource`, which gives nothing to play in a
// release build). It is not a way to reach the Jellyfin server: that goes through the Jellyfin client, which carries the
// token and refuses what it must. No header is ever passed on from a target to this.
export const platformFetch: StreamFetch = (url) => fetch(url);
