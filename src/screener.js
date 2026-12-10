// The screening pipeline: gather CoinGecko figures for one mint, run the
// check battery, score, and issue the verdict. This is the agent's core
// loop: the same code path serves the on-demand CLI, the tests (with a
// fixture client), and later the autonomous watch and the web demo.
//
// Scoring: start at 100; a fail deducts 40, a warn 15, an error 10.
// Verdict rules:
//   - any HARD fail (live mint/freeze authority, honeypot) -> REJECT
//   - any check in error -> verdict is capped at CAUTION (the agent does
//     not say CLEAR about data it could not read)
//   - score >= 75 -> CLEAR; >= 45 -> CAUTION; below -> REJECT

import { CHECKS } from "./checks.js";

export const DEDUCTIONS = { fail: 40, warn: 15, error: 10, pass: 0 };

export function scoreAndVerdict(checks) {
  const score = Math.max(0, 100 - checks.reduce((s, c) => s + (DEDUCTIONS[c.status] || 0), 0));
  const hardFail = checks.some((c) => c.status === "fail" && c.hard);
  const hasError = checks.some((c) => c.status === "error");
  let verdict;
  if (hardFail) verdict = "REJECT";
  else if (score < 45) verdict = "REJECT";
  else if (score < 75 || hasError) verdict = "CAUTION";
  else verdict = "CLEAR";
  return { score, verdict, hardFail, hasError };
}

// Pull the receipt's cited figures out of the raw endpoint payloads, so
// every number in a verdict can be traced to the response behind it.
export function extractFigures({ data, info, topHolders, pools, ohlcv }) {
  const num = (v) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  return {
    price_usd: num(data?.price_usd),
    fdv_usd: num(data?.fdv_usd),
    market_cap_usd: num(data?.market_cap_usd),
    total_supply: num(data?.total_supply),
    mint_authority: info?.mint_authority ?? null,
    freeze_authority: info?.freeze_authority ?? null,
    is_honeypot: info?.is_honeypot ?? null,
    gt_score: num(info?.gt_score),
    holder_count: num(info?.holders?.count),
    top10_distribution_pct: num(info?.holders?.distribution_percentage?.top_10),
    developer_holding_pct: num(info?.developer_holding_percentage),
    pool_count: Array.isArray(pools) ? pools.length : null,
    total_reserve_usd: Array.isArray(pools)
      ? pools.reduce((s, p) => s + (num(p.attributes?.reserve_in_usd) || 0), 0)
      : null,
    top_pool: pools?.[0]?.attributes?.address || null,
    ohlcv_days: Array.isArray(ohlcv) ? ohlcv.length : null,
  };
}

export class Screener {
  constructor({ client, network = "solana" }) {
    this.client = client;
    this.network = network;
  }

  /** Gather every input the battery needs. A failed endpoint yields null
   *  for its slice (and an entry in `gather_errors`), which the matching
   *  check then reports as an ERROR rather than guessing. */
  async gather(mint) {
    const attempt = async (fn) => {
      try { return await fn(); } catch { return null; }
    };
    const data = await attempt(() => this.client.tokenData(this.network, mint));
    const info = await attempt(() => this.client.tokenInfo(this.network, mint));
    const topHolders = await attempt(() => this.client.topHolders(this.network, mint));
    const pools = await attempt(() => this.client.tokenPools(this.network, mint));
    let ohlcv = null;
    const topPool = Array.isArray(pools) && pools.length ? pools[0]?.attributes?.address : null;
    if (topPool) ohlcv = await attempt(() => this.client.poolOhlcv(this.network, topPool));
    const gather_errors = [];
    if (!data) gather_errors.push("tokenData");
    if (!info) gather_errors.push("tokenInfo");
    if (!topHolders) gather_errors.push("topHolders");
    if (!pools) gather_errors.push("tokenPools");
    if (topPool && !ohlcv) gather_errors.push("poolOhlcv");
    return { data, info, topHolders, pools, ohlcv, gather_errors };
  }

  /** Screen one mint. Returns the receipt payload (everything the ledger
   *  row carries except seq/hashes/signature, which the ledger adds). */
  async screen(mint) {
    const gathered = await this.gather(mint);
    const fig = {
      info: gathered.info,
      topHolders: gathered.topHolders,
      pools: gathered.pools,
      ohlcv: gathered.ohlcv,
    };
    const checks = CHECKS.map((run) => run(fig));
    const { score, verdict } = scoreAndVerdict(checks);
    return {
      mint,
      network: this.network,
      token: {
        name: gathered.info?.name || gathered.data?.name || null,
        symbol: gathered.info?.symbol || gathered.data?.symbol || null,
      },
      figures: extractFigures({ ...gathered }),
      checks: checks.map(({ id, title, status, hard, detail, evidence }) => ({ id, title, status, hard, detail, evidence })),
      score,
      verdict,
      gather_errors: gathered.gather_errors,
      data_sources: [
        "coingecko:/onchain/networks/{network}/tokens/{mint}",
        "coingecko:/onchain/networks/{network}/tokens/{mint}/info",
        "coingecko:/onchain/networks/{network}/tokens/{mint}/top_holders",
        "coingecko:/onchain/networks/{network}/tokens/{mint}/pools",
        "coingecko:/onchain/networks/{network}/pools/{top_pool}/ohlcv/day",
      ],
    };
  }
}
