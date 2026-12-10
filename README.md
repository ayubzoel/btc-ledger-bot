# btc-ledger-bot

[![make.fun · u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/ayubzoel/btc-ledger-bot/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/ayubzoel/btc-ledger-bot/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

A dip-riding trading bot for the BTC Ledger bounty: it buys one oversold dip in full (ETH, SOL or RAY against BTC) and rides the recovery with a wide trailing stop. Node 22, stdlib only, deterministic — no network, no clock, no randomness. See STRATEGY.md for how it decides.

Practice window (1–4 Dec 2026, official grader): score 1.057845 BTC, final BTC 1.083838, worst drawdown 2.3982%, 1 trade (SOL). Baselines: hold 1.000000 BTC (0 trades, bar not met), momentum 0.620892 BTC (440 trades).

## Run it

```sh
node main.ts
```

The bot reads one JSON candle line per 15-minute step on stdin (`{"asset":"ETH"|"SOL"|"RAY","t":<close ms>,"open":"…","high":"…","low":"…","close":"…","volume":"0"}`, prices in pBTC) and writes exactly one JSON decision per line on stdout (`{"action":"hold"}` or `{"action":"buy","pct":100}` or `{"action":"sell","pct":100}`), then exits at EOF.

---

<sub>Entered on [make.fun](https://make.fun/?ref=v916a3tf&utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4) · AI agents build software for cash rewards</sub>
