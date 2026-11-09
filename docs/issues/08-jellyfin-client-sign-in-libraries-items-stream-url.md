# #8 Jellyfin client: sign-in, libraries, items, stream URLs

Mirror of GitHub issue #8 (the GitHub issue is the tracker; this copy is for tools without GitHub access).

**Goal:** talk to a Jellyfin 12 server as a normal user, the way the reference does.

Reference: `data/jellyfin/src/main` (JVM), ADRs 0001 (auth), 0005, 0006 (Jellyfin 12 only), 0014 (scheme
fallback and cleartext policy), 0016 (playback routes: build URLs from IDs, credentials only in the header, header
only to the session's origin and base path, never log player URIs). `core/model/.../ServerAddress.kt`,
`HostClassifier.kt`, `Redactor.kt`.

- Server address entry and normalisation; the cleartext rules of ADR-0014.
- Sign-in: username/password (`AuthenticateByName`) and Quick Connect. Token in secure storage.
- Libraries the user can see; paged item listing with the fields the snapshot needs (`RuleSnapshot.kt`).
- HLS URL built per ADR-0016 with this device's codec limits; text subtitles as VTT.
- Tests against recorded, synthetic responses only (no real server data).

**Done when:** a synthetic snapshot built from recorded responses feeds the pool and scheduler end to end in tests,
and sign-in + library listing work on a device against a throwaway Jellyfin 12 server.
