# #4 Rules files v1–v3: strict JSON reader, schema, version gate, rating ladder

Mirror of GitHub issue #4 (the GitHub issue is the tracker; this copy is for tools without GitHub access).

**Goal:** read a channel-rules file exactly as the reference does, and refuse what it refuses.

Spec: `docs/rules-format.md` → Format version, JSON profile, Name, Maximum rating and the rating ladder,
String matching (incl. the studio fold), Unknown fields and unsupported kinds, Limits.
Schemas: `docs/rules-format/channel-rules.v{1,2,3}.schema.json`. Kotlin: `core/rules/src/commonMain`.

- Strict JSON profile: duplicate member names, BOM, `01`/`1.0`/`1e2` where a whole number is expected, `NaN`,
  and 64-bit numbers as JSON numbers are all rejected (the platform's JSON parser alone is not enough).
- Every file in `docs/rules-format/examples/` (and `v2/`, `v3/`) is read; every file in `examples/invalid/` is
  rejected or reported unsupported, as its name says.
- Version gate: `formatVersion` 4 is never scheduled; v1 files using v2 features and v2 files using v3 features
  are unsupported ("update required").
- Rating ladder: `rating.json`.

**Done when:** examples, invalid examples and `rating.json` pass, plus "Verify your client" items 1, 4, 7–10,
18–20 as named tests.
