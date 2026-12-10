# The reference checkout

The port follows the Fire app at the commit in `REFERENCE_COMMIT`. Check it out next to this repo (`scripts/reference.sh` does
the same):

    git clone https://github.com/StationBreak/stationbreaktv.git ../stationbreaktv
    git -C ../stationbreaktv checkout "$(cat REFERENCE_COMMIT)"

Read it only; never edit it (`CONVENTIONS.md`). The tests read the vectors and specs from it, for example
`../stationbreaktv/docs/rules-format.md` and `../stationbreaktv/docs/rules-format/vectors/`. Vector files are large: let the tests
read them from disk.

`docs/issues/` holds the plan, one file per GitHub issue (#12 is the tracker).
