# #11 Agreement check: the same lineup as the Fire TV app

Mirror of GitHub issue #11 (the GitHub issue is the tracker; this copy is for tools without GitHub access).

**Goal:** prove ADR-0002 across platforms: same account, same selection, same recorded inputs → same lineup.

1. Ask for a reference fixture export: for `SyntheticLibrary` (and later a captured, anonymised snapshot), the
   reference's planned lineup and N days of every channel as JSON. This needs a small addition to the reference
   repo; request it on the owner's terms (the reference repo is public, so the request must not mention this
   port).
2. A test here that builds the same lineup and days and diffs them field by field.
3. Device check: Fire TV and this device signed in as the same account with the same libraries chosen show the
   same programme on every channel at the same minute.

**Done when:** the fixture diff is empty in CI and the device check passes.
