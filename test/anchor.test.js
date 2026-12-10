import { test } from "node:test";
import assert from "node:assert/strict";
import { buildMemoTransaction, explorerTxUrl, loadWeb3, memoTextForHash, MEMO_PROGRAM_ID } from "../src/anchor.js";

test("the memo text carries the receipt hash under the tailreceipt prefix", () => {
  assert.equal(memoTextForHash("abc123"), "tailreceipt:v1:abc123");
});

test("the memo transaction targets the Memo program with the memo as data", async () => {
  const web3 = await loadWeb3();
  const payer = web3.Keypair.generate().publicKey;
  const tx = buildMemoTransaction(web3, payer, "tailreceipt:v1:deadbeef");
  assert.equal(tx.instructions.length, 1);
  const ix = tx.instructions[0];
  assert.equal(ix.programId.toString(), MEMO_PROGRAM_ID);
  assert.equal(ix.data.toString("utf8"), "tailreceipt:v1:deadbeef");
  assert.equal(tx.feePayer.toString(), payer.toString());
});

test("explorer URLs name the cluster except on mainnet", () => {
  assert.match(explorerTxUrl("devnet", "sig"), /\?cluster=devnet$/);
  assert.ok(!explorerTxUrl("mainnet-beta", "sig").includes("cluster"));
});
