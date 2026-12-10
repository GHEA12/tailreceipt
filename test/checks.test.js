import { test } from "node:test";
import assert from "node:assert/strict";
import { checkSecurity, checkHolders, checkLiquidity, checkOhlcv, checkActivity } from "../src/checks.js";

const cleanInfo = {
  mint_authority: "no",
  freeze_authority: "no",
  is_honeypot: "no",
  developer_holding_percentage: 1.0,
  gt_score: 80,
  holders: { count: 5000, distribution_percentage: { top_10: "20.0" } },
};

test("security: renounced authorities and no honeypot flag pass", () => {
  const r = checkSecurity({ info: cleanInfo });
  assert.equal(r.status, "pass");
  assert.equal(r.hard, false);
});

test("security: live mint authority is a hard fail", () => {
  const r = checkSecurity({ info: { ...cleanInfo, mint_authority: "yes" } });
  assert.equal(r.status, "fail");
  assert.equal(r.hard, true);
});

test("security: live freeze authority is a hard fail", () => {
  const r = checkSecurity({ info: { ...cleanInfo, freeze_authority: "yes" } });
  assert.equal(r.status, "fail");
  assert.equal(r.hard, true);
});

test("security: missing info is an error, never a pass", () => {
  const r = checkSecurity({ info: null });
  assert.equal(r.status, "error");
});

test("holders: LP-labelled balances are excluded from the top-10 share", () => {
  const topHolders = [
    { label: "LP", percentage: "40.0" },
    { label: null, percentage: "10.0" },
    { label: null, percentage: "5.0" },
  ];
  const r = checkHolders({ info: cleanInfo, topHolders });
  assert.equal(r.evidence.top10_pct, 15);
  assert.equal(r.status, "pass");
});

test("holders: concentrated supply fails", () => {
  const topHolders = [{ label: null, percentage: "60.0" }];
  const r = checkHolders({ info: cleanInfo, topHolders });
  assert.equal(r.status, "fail");
});

test("liquidity: no pools at all fails", () => {
  const r = checkLiquidity({ pools: [] });
  assert.equal(r.status, "fail");
});

test("liquidity: dust reserve fails, healthy reserve passes", () => {
  const dust = checkLiquidity({ pools: [{ attributes: { reserve_in_usd: "500" } }] });
  assert.equal(dust.status, "fail");
  const healthy = checkLiquidity({
    pools: [
      { attributes: { reserve_in_usd: "900000" } },
      { attributes: { reserve_in_usd: "700000" } },
    ],
  });
  assert.equal(healthy.status, "pass");
});

test("ohlcv: pump-and-collapse shape fails", () => {
  // newest-first candles, closes collapse from a 6.5 peak to 0.8
  const closesNewestFirst = [0.8, 0.9, 1.4, 3.2, 6.1, 6.5, 4.8, 2.2, 1.1, 1.0];
  const candles = closesNewestFirst.map((c, i) => [1796256000 + i * 86400, c, c, c, c, 1000]);
  const r = checkOhlcv({ ohlcv: candles });
  assert.equal(r.status, "fail");
  assert.equal(r.evidence.pump_shape, true);
});

test("ohlcv: too little history warns instead of guessing", () => {
  const r = checkOhlcv({ ohlcv: [[1796256000, 1, 1, 1, 1, 10]] });
  assert.equal(r.status, "warn");
});

test("activity: many trades from very few traders warns (wash smell)", () => {
  const pools = [{ attributes: { volume_usd: { h24: "50000" }, transactions: { h24: { buys: 300, sells: 200, unique_traders: 4 } } } }];
  const r = checkActivity({ pools });
  assert.equal(r.status, "warn");
});
