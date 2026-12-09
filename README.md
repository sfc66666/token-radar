# token-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/sfc66666/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/sfc66666/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar for the [make.fun bounty token-radar-01](https://make.fun/bounty/token-radar-01): it reads the competition's DeFiLlama snapshot, finds every protocol that has **no token yet**, and ranks them by what a launch would be worth. Each row carries an implied token value built from the protocol's own record, a farm plan with costs and time, and a dashboard that sorts, filters and opens a detail view for every protocol. Written in TypeScript for Node 22, standard library only, no dependencies.

## What it does

```
node main.ts --input <snapshot.json>        # writes board.json, dashboard, screenshots and dossier.json
```

1. **Find the pre-token protocols.** A protocol is a candidate when its snapshot entry records no market cap, no CoinGecko id and no symbol, and it is not a wrapped, staked, bridged, versioned or exchange product (`wstETH`, `cbETH`, `USDe` on another chain, `Foo v2`, `Binance Staked SOL` and the like are reference products, not launches). The 40 watchlist slugs are always on the board; every other pre-token protocol is added as an *early find*. On the 2026-11-14 snapshot that is 198 rows: 40 watchlist and 158 early finds out of 758 protocols (416 already carry a token).
2. **Price the launch with the market's own multiples (`peer-multiple-1`).** The 128 protocols that have both a token and a market cap set a category multiple: the median of `market_cap / TVL` among the priced peers of the same category, measured in log space, shrunk toward the all-category median with a pseudo-count of 8, and clamped to ×0.01…×20. A category with no priced peer takes the all-category median. Then
   `implied_value_usd = TVL × category multiple × growth × season × breadth`, where growth is `1 + clamp(change_7d, −50%, +100%) × 0.5`, season is `0.75 + 0.25 × min(days without a token, 365) / 365`, and breadth is `min(1 + 0.05 × (chains − 1), 1.2)`. Every row shows the five inputs so the number can be checked by hand. This is the radar's own claim about the snapshot, not a prediction.
3. **Turn the value into a farm plan.** Every row gets 8 concrete steps with a cost and a time: the wallet, the funding amount, the chain's gas, the first deposit, the weekly action that keeps the account alive, the holding period, the points or quests to complete, and when to stop. Funding scales with the protocol's TVL, gas with the chain (Ethereum is expensive, Solana and the L2s are cents), the holding period with how long the protocol has run without a token. A one-line farmer estimate shows what a 5% airdrop pool would be worth and what $1,000 of TVL would meet of it.
4. **Make it explorable.** The dashboard has three views: the pre-token board (search, watchlist / early finds, category, chain, TVL and 7-day-change filters, sort by rank, value, TVL, growth or age), a live-token view for the 416 priced protocols, and the value model with the multiples the snapshot produced. Every protocol opens a detail panel with the value breakdown and the farm plan; deep links (`#p/<slug>`, `#p/<slug>/plan`, `#f/<filter>`) make a row or a filtered view shareable.

Output is byte-identical across runs: the same snapshot gives the same `board.json`, `data.js`, dashboard and `dossier.json`.

## Repository layout

```
main.ts                 entry point: reads the snapshot, builds the board, writes the deliverables
lib/model.ts            pre-token detection, the peer-multiple value model, farmer estimate
lib/plan.ts             the farm plan generator (steps, costs, time, gas per chain)
vendor/makefun-board.ts board.json validation and dossier builder, copied from the competition kit
dashboard/              index.html, app.css, app.js: the radar dashboard (no network requests)
screenshots/            the four screenshots the dossier shows: board, detail, filtered view, farm plan
out/                    (generated) board.json, data.js, dashboard, screenshots, dossier.json
```

## Run it

```sh
git clone https://github.com/sfc66666/token-radar.git
cd token-radar
node main.ts --input path/to/snapshot.json          # Node 22 or newer; MAKEFUN_OUTPUT_DIR names the output directory (default: out)
```

`snapshot.json` is the competition's DeFiLlama snapshot (`input/snapshot.json` in the kit). The program prints the top of the board and writes the deliverables to the output directory; it exits with code 1 and a message when `board.json` fails a gate or `screenshots/` does not hold three or four images.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
