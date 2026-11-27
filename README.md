# token-radar-01

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/dyn92/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/dyn92/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Token Radar ranks the protocols that record no token yet by what their launch would be worth — and shows how to farm each one. It reads a sealed DefiLlama snapshot (758 protocols), scores every launch candidate from the snapshot's own figures, and writes a static dashboard: a sortable, filterable board of 198 protocols (the whole 40-protocol watchlist plus 158 early finds below the floor), a detail view per protocol with its implied-value breakdown, and five concrete farm steps per protocol with costs and times.

The value model: implied value = TVL × the median market-cap-to-TVL multiple of token-bearing protocols in the same category (global median where a category has fewer than three peers) × a growth factor from the 7-day TVL change × an age factor for years tracked with no token recorded × a chain-breadth factor. Every multiple is capped at the 90th percentile of all peer ratios, so one thinly-traded peer cannot set the price. Nothing is scored from a name. "Pre-token" means only that DefiLlama records no token — a record, not proof it has none, and never a prediction that a token will be issued.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

Node.js 22.18 or later, standard library only, no network. The program reads the snapshot, writes `board.json`, `data.js`, `dashboard/` and `screenshots/` to the output directory, and `dossier.json` via the vendored make.fun library. Run it twice and the bytes are identical.

---

<sub>Entered on [make.fun](https://make.fun/?ref=ct66xshw&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
