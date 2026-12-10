import { test } from "node:test";
import assert from "node:assert/strict";
import { Screener, scoreAndVerdict } from "../src/screener.js";
import { fixtureClient, FIXTURE_MINTS } from "../src/fixtures.js";

test("a clean fixture token screens CLEAR at full score", async () => {
  const screener = new Screener({ client: fixtureClient("clean") });
  const r = await screener.screen(FIXTURE_MINTS.clean);
  assert.equal(r.verdict, "CLEAR");
  assert.equal(r.score, 100);
  assert.ok(r.checks.every((c) => c.status === "pass"));
  assert.deepEqual(r.gather_errors, []);
});

test("a scam-shaped fixture token screens REJECT with a hard fail", async () => {
  const screener = new Screener({ client: fixtureClient("scam") });
  const r = await screener.screen(FIXTURE_MINTS.scam);
  assert.equal(r.verdict, "REJECT");
  const security = r.checks.find((c) => c.id === "security");
  assert.equal(security.status, "fail");
  assert.equal(security.hard, true);
});

test("when every endpoint fails, nothing passes silently: verdict caps at CAUTION", async () => {
  const broken = {
    async tokenData() { throw new Error("boom"); },
    async tokenInfo() { throw new Error("boom"); },
    async topHolders() { throw new Error("boom"); },
    async tokenPools() { throw new Error("boom"); },
    async poolOhlcv() { throw new Error("boom"); },
  };
  const screener = new Screener({ client: broken });
  const r = await screener.screen("AnyMint111111111111111111111111111111111111");
  assert.equal(r.verdict, "CAUTION");
  assert.ok(r.checks.every((c) => c.status === "error"));
  assert.equal(r.gather_errors.length, 4);
});

test("scoreAndVerdict: hard fail forces REJECT even at a passing score", () => {
  const checks = [
    { status: "fail", hard: true },
    { status: "pass", hard: false },
  ];
  // One fail deducts 40 -> score 60, which alone would be CAUTION.
  assert.equal(scoreAndVerdict(checks).verdict, "REJECT");
});
