import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ReceiptLedger, verifyReceiptRows } from "../src/ledger.js";
import { loadOrCreateSigner, verifyHashSignature } from "../src/signer.js";

function makeLedger() {
  const dir = mkdtempSync(join(tmpdir(), "tailreceipt-test-"));
  const signer = loadOrCreateSigner(join(dir, "agent.json"));
  return { ledger: new ReceiptLedger(join(dir, "ledger"), signer), dir };
}

const payload = (verdict = "CLEAR") => ({
  mint: "Mint111111111111111111111111111111111111111",
  network: "solana",
  token: { name: "T", symbol: "T" },
  figures: {},
  checks: [],
  score: 100,
  verdict,
});

test("receipts chain, sign, and verify", () => {
  const { ledger } = makeLedger();
  const r1 = ledger.append(payload());
  const r2 = ledger.append(payload("CAUTION"));
  assert.equal(r1.seq, 1);
  assert.equal(r2.seq, 2);
  assert.equal(r2.prev_hash, r1.hash);
  assert.ok(verifyHashSignature(r1.hash, r1.signature, r1.signer));
  assert.deepEqual(ledger.verify(), { ok: true, rows: 2 });
});

test("editing a stored row breaks verification", () => {
  const { ledger } = makeLedger();
  ledger.append(payload());
  const lines = readFileSync(ledger.path, "utf8").trim().split("\n");
  const row = JSON.parse(lines[0]);
  row.verdict = "REJECT"; // quiet rewrite attempt
  writeFileSync(ledger.path, JSON.stringify(row) + "\n");
  const result = verifyReceiptRows([row]);
  assert.equal(result.ok, false);
  assert.match(result.reason, /hash mismatch/);
});

test("a forged signature does not verify", () => {
  const { ledger } = makeLedger();
  const row = ledger.append(payload());
  const forged = { ...row, signature: Buffer.from("x".repeat(64)).toString("base64") };
  const result = verifyReceiptRows([forged]);
  assert.equal(result.ok, false);
  assert.match(result.reason, /signature/);
});

test("a stale draft cannot be committed twice", () => {
  const { ledger } = makeLedger();
  const draft = ledger.draft(payload());
  ledger.commit(draft);
  assert.throws(() => ledger.commit(draft), /stale/);
});

test("the signer key file is created with mode 600", () => {
  const dir = mkdtempSync(join(tmpdir(), "tailreceipt-key-"));
  const keyFile = join(dir, "agent.json");
  loadOrCreateSigner(keyFile);
  assert.equal(statSync(keyFile).mode & 0o777, 0o600);
});
