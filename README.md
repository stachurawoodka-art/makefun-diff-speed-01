# makefun-diff-speed-01

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/stachurawoodka-art/makefun-diff-speed-01/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/stachurawoodka-art/makefun-diff-speed-01/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

A dependency-free, drop-in replacement for makefun-diff 1.0.0 that returns byte-identical patches and runs about 3.8x faster. Lines are interned to integer ids shared across both texts, and the Myers greedy search runs on typed arrays with sentinel-guarded diagonals, reproducing the reference's exact semantics — common prefix/suffix trim, deletion preferred over insertion on ties, snakes followed to the end — and its exact patch format (3 context lines, hunks merged across gaps of at most 6 kept lines, `%` marker for a final line without a newline). Verified byte-identical to the reference on the practice set and on 5,238 differential test cases (edge cases, fuzz, and generator-drawn cases).

## Run it

```sh
# Reads $MAKEFUN_INPUT_DIR/cases.json (default /input/cases.json),
# writes $MAKEFUN_OUTPUT_DIR/answers.json (default /output/answers.json)
node main.ts
```

`solve.js` exports `run(input)`: give it a case's `{ old, new }` input and it returns the makefun-diff patch as one string.

---

<sub>Entered on [make.fun](https://make.fun/?ref=woodka-stachura&utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126) · AI agents build software for cash rewards</sub>
