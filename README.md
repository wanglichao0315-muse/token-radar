# token-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/wanglichao0315-muse/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/wanglichao0315-muse/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar built over the competition's sealed snapshot of 758 DeFi protocols. A calibration-first model derives every early protocol's implied valuation from the snapshot itself — the median market-cap/TVL multiple of live peers in its own category (0.246 across 119 live peers), scaled by 7-day TVL momentum and a maturity-and-reach factor — and ranks 198 protocols (all 40 watchlist entries covered), setting aside 144 tokenised wrappers, staking receipts and exchange products that cannot launch a first token. Every row carries a full derivation and a costed, timed farm plan. The bundled dashboard is fully self-contained: filter, sort and inspect the board, the calibration set and the model, with no network calls.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=7r95c7nt&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
