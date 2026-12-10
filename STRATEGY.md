# Strategy — btc-ledger-bot

## Idea

Buy **one oversold dip in full**, ride the recovery with a **wide trailing
stop**, then lock. One round-trip at a time, no chasing momentum.

The score is `final BTC x (1 - worst drawdown)`, so the bot trades
rarely: while flat in BTC the equity curve is constant and cannot draw
down, and a losing position hurts twice — lower final BTC **and** a
drawdown multiplier. Missing a trade is better than taking a marginal one.

## Entry (all five must hold on the decision bar; the buy fills at the
next bar's open)

| # | Condition | Parameter |
|---|---|---|
| 1 | RSI(14) below 35 **and rising** (RSI_t > RSI_{t-1}), with RSI below 30 at least once in the last 5 bars | RSI 14, oversold 30, cap 35 |
| 2 | Close within 5 bps of the 20-bar low | 20 bars, 5 bps |
| 3 | Bollinger %B (20, 2σ) below 0.1 | BB 20 / 2σ, %B < 0.1 |
| 4 | Pullback of at least 100 bps from the session high so far | 100 bps |
| 5 | At least 60 bars of history | 60 bars |

Buy: **full holdings** (`pct: 100`). Only one position at a time; if a
second asset signals while a position (or a pending order) is open, it is
ignored. The first signal in line order (ETH, SOL, RAY) wins the step.

Rule 1's "rising" part matters: it buys the turn **out of** oversold,
not the fall. Rule 4 rejects noise near the open that only looks
oversold — a real dip sits well below the session high.

## Exit

**Trailing stop of 275 bps** from the position's peak value (valued at
each bar's close). Once it fires, the ride is over and the position is
sold in full (`pct: 100`). If the stop never fires, the harness flattens
the position at the last close. The peak starts at the fill value (the
quantity valued at the fill open) and is then updated on every close of
the held asset, so a fall straight from the fill still trips the stop
2.75% below the fill.

After an exit, the bot does **not** re-enter the same asset until its
RSI has closed above 40 again — a fresh dip must form, not a
continuation of the same fall.

## Own ledger

The bot gets no balance feed, so it tracks its own ledger exactly as the
rules define it, in integer pBTC (10^-12 BTC) with `BigInt`:

- BTC balance, one position (asset + quantity in 10^-12 units), and the
  one pending order.
- A buy spends `floor(E x pct / 100)` where E is total holdings; it
  fills at the asset's next candle open, quantity
  `floor(floor(spend x 9970 / 10000) x 10^12 / open)`, and the BTC
  balance falls by the spend at the fill.
- A sell of 100% closes the whole position; proceeds are
  `floor(value(qty, open) x 9970 / 10000)`.
- Fills are applied when the asset's next line arrives, at that line's
  open, before the decision for that line.

## What it does not do

- No network, no clock, no randomness, no reading anything outside the
  repository: the stdin candle lines are the only input. The same candle
  stream always produces the same answers.
- No momentum chasing, no averaging down, no re-entry into a falling
  position, no splitting into slices (each fill costs the 0.3% fee).

## Practice window (1–4 Dec 2026, official grader, process driver)

- Score **1.057845 BTC** (final BTC 1.083838, worst drawdown 2.3982%),
  **1 trade** (SOL), 0 rejected decisions, fees 0.006261 BTC.
- Reference: hold baseline 1.000000 BTC with 0 trades (bar not met);
  momentum baseline 0.620892 BTC (final 0.787967, drawdown 21.20%,
  440 trades).
- The trailing stop sits at 275 bps, the middle of the 250–300 bps
  plateau that grades identically on the practice window; 225 bps and
  below behave differently, so the middle of the flat neighbourhood was
  chosen, not an edge. The pullback threshold does not change the
  practice result anywhere in 75–150 bps.
- Two separate grade-local runs give identical `action_log_sha256` and
  `result_sha256`; L1 regrade reproduced byte for byte.

## Honest caveats

- Practice is one 3-day window; the final window (11–14 Dec) is a
  different market. One good practice ride does not predict the final.
- If no oversold dip of >= 100 bps forms in the final window, the bot
  stays flat, makes 0 trades, and takes no prize — that is the intended
  behaviour of a dip-only bot, not a bug.
