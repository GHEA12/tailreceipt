// Web demo tests: the server is exercised over real HTTP on an ephemeral
// port, driven by the fixture screener (no network, no API key) and a
// throwaway ledger in a temp dir.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../src/server.js";
import { Screener } from "../src/screener.js";
import { ReceiptLedger } from "../src/ledger.js";
import { loadOrCreateSigner } from "../src/signer.js";
import { fixtureClient, FIXTURE_MINTS } from "../src/fixtures.js";

async function startApp(t) {
  const dir = mkdtempSync(join(tmpdir(), "tailreceipt-web-"));
  const signer = loadOrCreateSigner(join(dir, "agent.json"));
  const ledger = new ReceiptLedger(join(dir, "ledger"), signer);
  const clean = new Screener({ client: fixtureClient("clean") });
  const scam = new Screener({ client: fixtureClient("scam") });
  const screener = { screen: (mint) => (mint === FIXTURE_MINTS.scam ? scam : clean).screen(mint) };
  const app = createApp({ screener, ledger });
  await new Promise((resolve) => app.listen(0, "127.0.0.1", resolve));
  t.after(() => app.close());
  return { base: `http://127.0.0.1:${app.address().port}`, dir, ledger };
}

test("GET / serves the demo page with the screen form and attribution", async (t) => {
  const { base } = await startApp(t);
  const res = await fetch(base + "/");
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /TailReceipt/);
  assert.match(html, /Screen a token/);
  assert.match(html, /coingecko\.com/);
});

test("POST /api/screen screens, commits a signed receipt, and returns it", async (t) => {
  const { base, ledger } = await startApp(t);
  const res = await fetch(base + "/api/screen", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ mint: FIXTURE_MINTS.clean }),
  });
  assert.equal(res.status, 200);
  const row = await res.json();
  assert.equal(row.verdict, "CLEAR");
  assert.equal(row.seq, 1);
  assert.match(row.hash, /^[0-9a-f]{64}$/);
  assert.equal(ledger.rows().length, 1);
  assert.equal(ledger.verify().ok, true);
});

test("POST /api/screen rejects a malformed mint", async (t) => {
  const { base } = await startApp(t);
  const res = await fetch(base + "/api/screen", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ mint: "too short" }),
  });
  assert.equal(res.status, 400);
});

test("GET /api/ledger lists receipts and the verification result", async (t) => {
  const { base } = await startApp(t);
  await fetch(base + "/api/screen", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ mint: FIXTURE_MINTS.scam }),
  });
  const res = await fetch(base + "/api/ledger");
  const data = await res.json();
  assert.equal(data.rows.length, 1);
  assert.equal(data.rows[0].verdict, "REJECT");
  assert.equal(data.verify.ok, true);
});

test("GET /api/receipts/:seq returns one receipt, 404 for a missing one", async (t) => {
  const { base } = await startApp(t);
  await fetch(base + "/api/screen", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ mint: FIXTURE_MINTS.clean }),
  });
  const one = await fetch(base + "/api/receipts/1");
  assert.equal(one.status, 200);
  assert.equal((await one.json()).seq, 1);
  const missing = await fetch(base + "/api/receipts/99");
  assert.equal(missing.status, 404);
});

test("anchors from the sidecar are merged into API responses by hash", async (t) => {
  const { base, dir, ledger } = await startApp(t);
  const screened = await (await fetch(base + "/api/screen", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ mint: FIXTURE_MINTS.clean }),
  })).json();
  const sidecar = {
    [screened.hash]: {
      cluster: "devnet",
      tx_signature: "sig123",
      memo: `tailreceipt:v1:${screened.hash}`,
      explorer_url: "https://explorer.solana.com/tx/sig123?cluster=devnet",
    },
  };
  writeFileSync(join(dir, "ledger", "anchors.json"), JSON.stringify(sidecar));
  assert.equal(ledger.rows()[0].anchor, null); // the row itself stays unanchored
  const data = await (await fetch(base + "/api/ledger")).json();
  assert.equal(data.rows[0].anchor.tx_signature, "sig123");
});
