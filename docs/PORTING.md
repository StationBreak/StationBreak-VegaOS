# Running the port with Aider

Once: check out the reference next to this repo (issue #1 later adds `scripts/reference.sh` for this):

    git clone https://github.com/StationBreak/stationbreaktv.git ../stationbreaktv
    git -C ../stationbreaktv checkout "$(cat REFERENCE_COMMIT)"

Each issue, from the repo root:

    aider --read CONVENTIONS.md --read docs/issues/<NN>-*.md --message-file prompts/<prompt>.md \
          --auto-test --test-cmd "npm test"

Add `--read` for the spec sections and Kotlin files the issue names, for example
`--read ../stationbreaktv/docs/rules-format.md`
`--read ../stationbreaktv/core/model/src/commonMain/kotlin/tv/stationbreak/core/model/ordering/SplitMix64.kt`.
Vector files are large: let the tests read them from disk rather than adding them to the chat.

Order:
1. `prompts/01-scaffold.md` (no `--auto-test` yet; there is no test command until it is done)
2. `prompts/02-spike.md`, then run it on a device and fill in `docs/spikes/64bit.md` by hand
3. `prompts/03-primitives.md`
4. `prompts/NEXT-ISSUE.md` for #4 to #11, in order (#8 may run alongside #5 to #7)

Tick the issue on GitHub (#12's checklist) when its "Done when" is met.
