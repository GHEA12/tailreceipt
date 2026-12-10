// The check battery: five pure scorers over figures gathered from
// CoinGecko. Every scorer returns { id, title, status, hard, detail,
// evidence } where status is pass | warn | fail | error.
//
// Posture, inherited from ListGuard/ListReceipt: missing data is an ERROR,
// never a silent pass. A check that could not run caps the verdict at
// CAUTION (enforced in screener.js), and three findings are HARD fails
// that force REJECT on their own: live mint authority, live freeze
// authority, and a honeypot flag.
//
// Thresholds are named constants so the hardening pass tunes them in one
// place. The 6 Dec 2026 pass (see ../../HARDENING.md) verified the live
// verdicts against the raw data and changed no threshold: the two
// verdicts that looked harsh (JUP, ZEREBRO) traced to real, corroborated
// holder concentration, not measurement error.

export const THRESHOLDS = {
  holders: { top10WarnPct: 30, top10FailPct: 50, countWarn: 100, countFail: 25 },
  liquidity: { reserveWarnUsd: 50_000, reserveFailUsd: 10_000, topPoolShareWarnPct: 90 },
  ohlcv: { drawdownWarnPct: 50, drawdownFailPct: 80, volWarnPct: 25, volFailPct: 50, pumpMultiple: 5 },
  activity: { washMinTrades: 100, washMaxTraders: 10, concentratedMaxTraders: 2 },
  security: { devHoldingWarnPct: 5, devHoldingFailPct: 20, gtScoreWarn: 20 },
};

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

// Combine sub-findings into one check result: worst status wins
// (fail > error > warn > pass), hard if any sub-finding is hard.
function combine(id, title, parts, evidence) {
  const rank = { pass: 0, warn: 1, error: 2, fail: 3 };
  const worst = parts.reduce((a, b) => (rank[b.status] > rank[a.status] ? b : a), parts[0]);
  return {
    id,
    title,
    status: worst.status,
    hard: parts.some((p) => p.hard),
    detail: parts.map((p) => p.detail).join(" "),
    evidence,
  };
}

export function checkSecurity(fig) {
  const info = fig.info;
  if (!info) {
    return { id: "security", title: "Token security", status: "error", hard: false, detail: "CoinGecko returned no token info, so the security flags could not be read.", evidence: {} };
  }
  const parts = [];
  const mint = String(info.mint_authority ?? "").toLowerCase();
  if (mint === "yes") parts.push({ status: "fail", hard: true, detail: "Mint authority is still live: the supply can be inflated at will." });
  else if (mint === "no") parts.push({ status: "pass", detail: "Mint authority is renounced." });
  else parts.push({ status: "warn", detail: `Mint authority state is unclear ("${info.mint_authority ?? "missing"}").` });

  const freeze = String(info.freeze_authority ?? "").toLowerCase();
  if (freeze === "yes") parts.push({ status: "fail", hard: true, detail: "Freeze authority is still live: holder accounts can be frozen." });
  else if (freeze === "no") parts.push({ status: "pass", detail: "Freeze authority is renounced." });
  else parts.push({ status: "warn", detail: `Freeze authority state is unclear ("${info.freeze_authority ?? "missing"}").` });

  const honeypot = String(info.is_honeypot ?? "").toLowerCase();
  if (honeypot === "yes") parts.push({ status: "fail", hard: true, detail: "CoinGecko flags this token as a honeypot." });
  else if (honeypot === "no") parts.push({ status: "pass", detail: "Not flagged as a honeypot." });
  else parts.push({ status: "warn", detail: "Honeypot status is unknown to CoinGecko." });

  const dev = num(info.developer_holding_percentage);
  if (dev !== null) {
    if (dev > THRESHOLDS.security.devHoldingFailPct) parts.push({ status: "fail", detail: `The developer still holds ${dev}% of the supply.` });
    else if (dev > THRESHOLDS.security.devHoldingWarnPct) parts.push({ status: "warn", detail: `The developer holds ${dev}% of the supply.` });
    else parts.push({ status: "pass", detail: `Developer holding is ${dev}%.` });
  }
  const gt = num(info.gt_score);
  if (gt !== null && gt < THRESHOLDS.security.gtScoreWarn) {
    parts.push({ status: "warn", detail: `CoinGecko Trust score is low (${gt.toFixed(1)}).` });
  }
  return combine("security", "Token security", parts, {
    mint_authority: info.mint_authority ?? null,
    freeze_authority: info.freeze_authority ?? null,
    is_honeypot: info.is_honeypot ?? null,
    developer_holding_percentage: dev,
    gt_score: gt,
  });
}

export function checkHolders(fig) {
  const info = fig.info;
  const top = fig.topHolders;
  // Primary metric: the top-10 share held by non-LP accounts. LP-labelled
  // holders are pool contracts, not concentration risk; when the holder
  // list is unavailable, fall back to CoinGecko's distribution buckets
  // (which do include LPs, so that path is labelled as such).
  let top10Pct = null;
  let basis = null;
  if (Array.isArray(top) && top.length) {
    top10Pct = top
      .filter((h) => !String(h.label || "").toLowerCase().includes("lp"))
      .reduce((s, h) => s + (num(h.percentage) || 0), 0);
    basis = "top_holders excluding LP-labelled accounts";
  } else if (info?.holders?.distribution_percentage?.top_10 != null) {
    top10Pct = num(info.holders.distribution_percentage.top_10);
    basis = "info distribution buckets (includes LP accounts)";
  }
  const count = num(info?.holders?.count);
  if (top10Pct === null && count === null) {
    return { id: "holders", title: "Holder distribution", status: "error", hard: false, detail: "No holder data was returned, so concentration could not be measured.", evidence: {} };
  }
  const parts = [];
  if (top10Pct !== null) {
    if (top10Pct > THRESHOLDS.holders.top10FailPct) parts.push({ status: "fail", detail: `The top 10 non-LP holders control ${top10Pct.toFixed(1)}% of the supply.` });
    else if (top10Pct > THRESHOLDS.holders.top10WarnPct) parts.push({ status: "warn", detail: `The top 10 non-LP holders control ${top10Pct.toFixed(1)}% of the supply.` });
    else parts.push({ status: "pass", detail: `The top 10 non-LP holders control ${top10Pct.toFixed(1)}% of the supply.` });
  }
  if (count !== null) {
    // A count of exactly 0 is CoinGecko's not-yet-indexed state for a
    // minutes-old token, not a literal holder count (the pool creator
    // alone is a holder). It still fails: an unindexed holder set is
    // unmeasurable concentration: but the wording says what it is.
    // (Found in the 6 Dec hardening pass over newborn pump.fun tokens.)
    if (count === 0) parts.push({ status: "fail", detail: "CoinGecko reports 0 holders: a brand-new token whose holder index has not populated yet, so concentration is unmeasurable." });
    else if (count < THRESHOLDS.holders.countFail) parts.push({ status: "fail", detail: `Only ${count} holders.` });
    else if (count < THRESHOLDS.holders.countWarn) parts.push({ status: "warn", detail: `Only ${count} holders.` });
    else parts.push({ status: "pass", detail: `${count} holders.` });
  }
  return combine("holders", "Holder distribution", parts, { top10_pct: top10Pct, top10_basis: basis, holder_count: count });
}

export function checkLiquidity(fig) {
  const pools = fig.pools;
  if (!Array.isArray(pools)) {
    return { id: "liquidity", title: "Liquidity", status: "error", hard: false, detail: "Pool data could not be fetched.", evidence: {} };
  }
  if (!pools.length) {
    return { id: "liquidity", title: "Liquidity", status: "fail", hard: false, detail: "CoinGecko lists no pools for this token: there is nowhere to trade it.", evidence: { pool_count: 0 } };
  }
  const reserves = pools.map((p) => num(p.attributes?.reserve_in_usd) || 0);
  const totalReserve = reserves.reduce((s, v) => s + v, 0);
  const topShare = totalReserve > 0 ? (Math.max(...reserves) / totalReserve) * 100 : 0;
  const parts = [];
  if (totalReserve < THRESHOLDS.liquidity.reserveFailUsd) parts.push({ status: "fail", detail: `Total pool reserve is only $${Math.round(totalReserve)}.` });
  else if (totalReserve < THRESHOLDS.liquidity.reserveWarnUsd) parts.push({ status: "warn", detail: `Total pool reserve is $${Math.round(totalReserve)}, thin for a long-tail token.` });
  else parts.push({ status: "pass", detail: `Total pool reserve is $${Math.round(totalReserve)} across ${pools.length} pools.` });
  if (pools.length === 1) parts.push({ status: "warn", detail: "A single pool carries all liquidity." });
  else if (topShare > THRESHOLDS.liquidity.topPoolShareWarnPct) parts.push({ status: "warn", detail: `One pool holds ${topShare.toFixed(0)}% of the reserve.` });
  return combine("liquidity", "Liquidity", parts, {
    pool_count: pools.length,
    total_reserve_usd: totalReserve,
    top_pool_share_pct: topShare,
  });
}

export function checkOhlcv(fig) {
  const candles = fig.ohlcv;
  if (!Array.isArray(candles)) {
    return { id: "ohlcv", title: "Price history", status: "error", hard: false, detail: "OHLCV data could not be fetched for the top pool.", evidence: {} };
  }
  if (candles.length < 3) {
    return { id: "ohlcv", title: "Price history", status: "warn", hard: false, detail: `Only ${candles.length} daily candles of history: too young to judge price behaviour.`, evidence: { days: candles.length } };
  }
  // ohlcv_list arrives newest-first: [ts, open, high, low, close, volume].
  const closes = candles.map((c) => num(c[4])).filter((v) => v !== null && v > 0).reverse();
  let peak = -Infinity;
  let maxDrawdown = 0;
  for (const c of closes) {
    peak = Math.max(peak, c);
    if (peak > 0) maxDrawdown = Math.max(maxDrawdown, ((peak - c) / peak) * 100);
  }
  const dailyChanges = [];
  for (let i = 1; i < closes.length; i++) dailyChanges.push(Math.abs(((closes[i] - closes[i - 1]) / closes[i - 1]) * 100));
  const meanVol = dailyChanges.length ? dailyChanges.reduce((s, v) => s + v, 0) / dailyChanges.length : 0;
  const maxClose = Math.max(...closes);
  const pumped = maxClose >= closes[0] * THRESHOLDS.ohlcv.pumpMultiple && closes[closes.length - 1] <= maxClose * 0.5;

  const parts = [];
  if (maxDrawdown > THRESHOLDS.ohlcv.drawdownFailPct) parts.push({ status: "fail", detail: `Peak-to-trough drawdown of ${maxDrawdown.toFixed(0)}% in the window.` });
  else if (maxDrawdown > THRESHOLDS.ohlcv.drawdownWarnPct) parts.push({ status: "warn", detail: `Peak-to-trough drawdown of ${maxDrawdown.toFixed(0)}% in the window.` });
  else parts.push({ status: "pass", detail: `Worst drawdown in the window is ${maxDrawdown.toFixed(0)}%.` });
  if (meanVol > THRESHOLDS.ohlcv.volFailPct) parts.push({ status: "fail", detail: `Average daily move is ${meanVol.toFixed(0)}%: extreme volatility.` });
  else if (meanVol > THRESHOLDS.ohlcv.volWarnPct) parts.push({ status: "warn", detail: `Average daily move is ${meanVol.toFixed(0)}%: very volatile.` });
  if (pumped) parts.push({ status: "fail", detail: "Price history has a pump-and-collapse shape (5x+ run, then a fall below half the peak)." });
  return combine("ohlcv", "Price history", parts, {
    days: closes.length,
    max_drawdown_pct: maxDrawdown,
    mean_abs_daily_change_pct: meanVol,
    pump_shape: pumped,
  });
}

export function checkActivity(fig) {
  const pools = fig.pools;
  if (!Array.isArray(pools) || !pools.length) {
    return { id: "activity", title: "Activity sanity", status: "error", hard: false, detail: "No pool to read trading activity from.", evidence: {} };
  }
  const top = pools[0].attributes || {};
  const tx = top.transactions?.h24 || {};
  const trades = (num(tx.buys) || 0) + (num(tx.sells) || 0);
  const traders = num(tx.unique_traders);
  const volume = num(top.volume_usd?.h24) || 0;
  const parts = [];
  if (trades === 0) {
    parts.push({ status: "warn", detail: "No trades in the top pool in the last 24h." });
  } else if (traders !== null && volume > 0 && traders <= THRESHOLDS.activity.concentratedMaxTraders) {
    parts.push({ status: "fail", detail: `All 24h trading in the top pool comes from ${traders} unique wallets.` });
  } else if (traders !== null && trades >= THRESHOLDS.activity.washMinTrades && traders < THRESHOLDS.activity.washMaxTraders) {
    parts.push({ status: "warn", detail: `${trades} trades from only ${traders} unique traders in 24h: wash-trade smell.` });
  } else {
    parts.push({ status: "pass", detail: `${trades} trades from ${traders ?? "an unknown number of"} unique traders in the top pool in 24h.` });
  }
  return combine("activity", "Activity sanity", parts, {
    top_pool_trades_h24: trades,
    top_pool_unique_traders_h24: traders,
    top_pool_volume_h24_usd: volume,
  });
}

export const CHECKS = [checkSecurity, checkHolders, checkLiquidity, checkOhlcv, checkActivity];
