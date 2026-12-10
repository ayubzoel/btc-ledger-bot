// btc-ledger-bot — Dip Rider adapted for BTC Ledger (ETH / SOL / RAY vs BTC).
//
// One oversold dip, bought in full, ridden with a wide trailing stop.
// The score is final BTC x (1 - worst drawdown), so the bot trades rarely:
// while flat in BTC the equity curve is constant and cannot draw down,
// and a losing position hurts twice (lower final BTC AND a drawdown
// multiplier). Prefer missing a trade over taking a marginal one.
//
// Written from the RULES.txt line protocol only. Node 22, stdlib only:
// no imports, no network, no clock, no randomness. Fully deterministic —
// the same candle stream always produces the same answers.

// ---- ledger constants (exact integer math, pBTC = 10^-12 BTC) ----
const START_BTC = 1000000000000n; // 1 BTC in pBTC
const SCALE = 1000000000000n; // 10^12: price-quoted units per whole unit
const FEE_NUM = 9970n; // 0.3% fee: the fill keeps 9970 / 10000
const FEE_DEN = 10000n;

// ---- strategy parameters (Dip Rider template, Ayub's standing rule) ----
const RSI_PERIOD = 14;
const BB_PERIOD = 20;
const BB_SIGMA = 2;
const LOW_PERIOD = 20;
const MIN_BARS = 60; // bars of history before the first entry is allowed
const PULLBACK_MIN_BPS = 100; // dip must sit >= 100 bps below the session high
const STOP_BPS = 275; // trailing stop, bps below the position's peak value
// (275 sits in the middle of the 250–300 plateau that grades identically
// on the practice window; 225 and below behave differently, so the
// middle of the flat neighbourhood is the robust choice, not an edge.)
const LOW_TOL_BPS = 5; // close within 5 bps of the 20-bar low

type Asset = "ETH" | "SOL" | "RAY";

interface AssetState {
  closes: bigint[]; // closes so far, oldest first
  sessionHigh: bigint; // highest close seen so far
  gainSum: number; // RSI seeding: sum of gains over the first 14 changes
  lossSum: number; // RSI seeding: sum of losses over the first 14 changes
  changes: number; // number of close-to-close changes seen
  avgGain: number; // Wilder-smoothed average gain
  avgLoss: number; // Wilder-smoothed average loss
  rsi: number | null;
  prevRsi: number | null;
  rsiWindow: number[]; // last 5 RSI values, oldest first
  armed: boolean; // false after an exit, until RSI closes above 40 again
  lastClose: bigint;
}

function newAssetState(): AssetState {
  return {
    closes: [],
    sessionHigh: 0n,
    gainSum: 0,
    lossSum: 0,
    changes: 0,
    avgGain: 0,
    avgLoss: 0,
    rsi: null,
    prevRsi: null,
    rsiWindow: [],
    armed: true,
    lastClose: 0n,
  };
}

const states: Record<Asset, AssetState> = {
  ETH: newAssetState(),
  SOL: newAssetState(),
  RAY: newAssetState(),
};

// ---- indicators (floating point is fine here; the ledger stays BigInt) ----

function rsiFrom(avgGain: number, avgLoss: number): number {
  if (avgLoss === 0) return 100;
  if (avgGain === 0) return 0;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

function updateRsi(st: AssetState): void {
  const n = st.closes.length;
  if (n < 2) return;
  const prev = Number(st.closes[n - 2]);
  const cur = Number(st.closes[n - 1]);
  const change = cur - prev;
  const gain = Math.max(change, 0);
  const loss = Math.max(-change, 0);
  if (st.changes < RSI_PERIOD) {
    st.gainSum += gain;
    st.lossSum += loss;
    st.changes += 1;
    if (st.changes === RSI_PERIOD) {
      st.avgGain = st.gainSum / RSI_PERIOD;
      st.avgLoss = st.lossSum / RSI_PERIOD;
      st.prevRsi = st.rsi;
      st.rsi = rsiFrom(st.avgGain, st.avgLoss);
    }
  } else {
    st.avgGain = (st.avgGain * (RSI_PERIOD - 1) + gain) / RSI_PERIOD;
    st.avgLoss = (st.avgLoss * (RSI_PERIOD - 1) + loss) / RSI_PERIOD;
    st.prevRsi = st.rsi;
    st.rsi = rsiFrom(st.avgGain, st.avgLoss);
  }
  if (st.rsi !== null) {
    st.rsiWindow.push(st.rsi);
    if (st.rsiWindow.length > 5) st.rsiWindow.shift();
  }
}

// Bollinger %B over the last BB_PERIOD closes; null while short on data
// or while the band has zero width.
function bollingerPctB(closes: bigint[]): number | null {
  if (closes.length < BB_PERIOD) return null;
  const w = closes.slice(-BB_PERIOD).map((c) => Number(c));
  const mean = w.reduce((a, b) => a + b, 0) / w.length;
  let variance = 0;
  for (const v of w) variance += (v - mean) * (v - mean);
  variance /= w.length;
  const sd = Math.sqrt(variance);
  if (sd === 0) return null;
  const lower = mean - BB_SIGMA * sd;
  const upper = mean + BB_SIGMA * sd;
  return (Number(closes[closes.length - 1]) - lower) / (upper - lower);
}

function lowOf(closes: bigint[], period: number): number {
  let low = Number(closes[closes.length - 1]);
  const start = Math.max(0, closes.length - period);
  for (let i = start; i < closes.length; i++) {
    const v = Number(closes[i]);
    if (v < low) low = v;
  }
  return low;
}

// All five Dip Rider entry conditions must hold on this bar.
function entrySignal(st: AssetState): boolean {
  if (st.closes.length < MIN_BARS) return false;
  if (!st.armed) return false;
  if (st.rsi === null || st.prevRsi === null) return false;
  // RSI below 35 and rising, with RSI below 30 at least once in the
  // last 5 bars: buy the turn out of oversold, not the fall.
  if (!(st.rsi < 35 && st.rsi > st.prevRsi)) return false;
  let dipped = false;
  for (const r of st.rsiWindow) if (r < 30) dipped = true;
  if (!dipped) return false;
  // Bollinger %B below 0.1: price hugging the lower band.
  const pctB = bollingerPctB(st.closes);
  if (pctB === null || !(pctB < 0.1)) return false;
  // Close within 5 bps of the 20-bar low.
  const close = Number(st.closes[st.closes.length - 1]);
  const low = lowOf(st.closes, LOW_PERIOD);
  if (!((close - low) * 10000 <= low * LOW_TOL_BPS)) return false;
  // Real dip: at least 100 bps below the session high so far.
  // This rejects noise near the open that only looks oversold.
  const high = Number(st.sessionHigh);
  if (!((high - close) * 10000 >= high * PULLBACK_MIN_BPS)) return false;
  return true;
}

// ---- own ledger (the bot gets no balance feed) ----
// value(qty, price) = floor(qty * price / 10^12), in pBTC.
function valueOf(qty: bigint, price: bigint): bigint {
  return (qty * price) / SCALE;
}

let btc: bigint = START_BTC; // BTC balance, pBTC
let position: { asset: Asset; qty: bigint } | null = null;
let peakValue = 0n; // peak value of the open position, pBTC
let pending:
  | { kind: "buy"; asset: Asset; spend: bigint }
  | { kind: "sell"; asset: Asset }
  | null = null;

interface CandleLine {
  asset: Asset;
  t: number;
  open: string;
  high: string;
  low: string;
  close: string;
  volume: string;
}

type Decision = { action: "hold" } | { action: "buy"; pct: number } | { action: "sell"; pct: number };

function decide(line: CandleLine): Decision {
  const asset = line.asset;
  const open = BigInt(line.open);
  const close = BigInt(line.close);
  const st = states[asset];

  // 1. Apply any pending fill for this asset at this candle's open.
  //    Fills happen at the next step's opens, in decision order, before
  //    that step's first line — so the fill lands before this decision.
  if (pending !== null && pending.asset === asset) {
    if (pending.kind === "buy") {
      const spend = pending.spend;
      const qty = (((spend * FEE_NUM) / FEE_DEN) * SCALE) / open;
      if (qty > 0n) {
        // A buy whose quantity floors to 0 is rejected and takes no BTC.
        btc -= spend;
        position = { asset, qty };
        peakValue = valueOf(qty, open);
      }
    } else {
      if (position !== null && position.asset === asset) {
        const proceeds = (valueOf(position.qty, open) * FEE_NUM) / FEE_DEN;
        btc += proceeds;
        position = null;
        peakValue = 0n;
        // Do not re-enter this asset until RSI has reset above 40:
        // a fresh dip must form, not a continuation of the same fall.
        st.armed = false;
      }
    }
    pending = null;
  }

  // 2. Update this asset's history with the new close.
  st.closes.push(close);
  if (close > st.sessionHigh) st.sessionHigh = close;
  st.lastClose = close;
  updateRsi(st);
  if (!st.armed && st.rsi !== null && st.rsi > 40) st.armed = true;

  // 3. Decide for this line.
  if (position !== null && position.asset === asset) {
    // Riding: trailing stop 275 bps below the position's peak value,
    // valued at each close. Once it fires the ride is over.
    const value = valueOf(position.qty, close);
    if (value > peakValue) peakValue = value;
    if (value * 10000n <= peakValue * (10000n - BigInt(STOP_BPS))) {
      pending = { kind: "sell", asset };
      return { action: "sell", pct: 100 };
    }
    return { action: "hold" };
  }
  if (position === null && pending === null && entrySignal(st)) {
    // Flat, no order waiting: buy the dip in full. Total holdings E
    // equal the BTC balance while flat, so spend = the whole balance.
    pending = { kind: "buy", asset, spend: btc };
    return { action: "buy", pct: 100 };
  }
  return { action: "hold" };
}

// ---- line protocol: one JSON line in, exactly one JSON line out ----
let buffer = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk: string) => {
  buffer += chunk;
  let idx = buffer.indexOf("\n");
  while (idx >= 0) {
    const raw = buffer.slice(0, idx).trim();
    buffer = buffer.slice(idx + 1);
    if (raw.length > 0) {
      let decision: Decision = { action: "hold" };
      try {
        decision = decide(JSON.parse(raw) as CandleLine);
      } catch {
        decision = { action: "hold" };
      }
      process.stdout.write(JSON.stringify(decision) + "\n");
    }
    idx = buffer.indexOf("\n");
  }
});
process.stdin.on("end", () => {
  process.exit(0);
});
