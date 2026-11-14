Create ONE new file: docs/known-limitations.md. Edit README.md only to add one bullet at the end of its list:
`- \`docs/known-limitations.md\`: platform limits users and reviewers should know about.`

Content of docs/known-limitations.md (plain, short sentences, no marketing):

Title: `# Known limitations`

Section `## Cookies are shared and cannot be cleared (issue #52)`. Say, in your own words but with exactly these facts:
- On Vega the app's network calls go through a native cookie jar. The app cannot clear it, read it, or stop it from sending cookies: `credentials: "omit"` is ignored, an empty or overriding `Cookie` header is ignored, and there is no working clear call from JavaScript. This was measured on the Vega Virtual Device (`docs/spikes/vega-device-checks.md`).
- Jellyfin itself uses no cookies, and StationBreak never reads or sets one. So a plain Jellyfin server is not affected.
- It matters only when a reverse proxy in front of Jellyfin keeps its own login in a cookie (for example Authelia, oauth2-proxy or Cloudflare Access). That cookie stays in the jar after sign-out and after switching servers, and is sent to every port on that host.
- What a user can do: sign out of the proxy from another device, or clear the app's data in the device settings, when handing the device to someone else.
- Rule for contributors: no credential of this app may ever live in a cookie.
- The owner decided on 2026-11-12 to accept and document this. A native way to clear the jar stays open as a follow-up.

Keep it under 30 lines. Markdown only, no HTML.
