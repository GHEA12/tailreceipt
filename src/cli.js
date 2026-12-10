// TailReceipt CLI.
//
//   node src/cli.js screen <mint> [--anchor]   screen one token, receipt it
//   node src/cli.js verify                     verify the ledger chain + signatures
//   node src/cli.js ledger                     list receipts (newest last)
//   node src/cli.js anchor <seq>               anchor an existing receipt on devnet
//   node src/cli.js anchor --init              create the devnet agent keypair, fund it
//
// Modes: TAILRECEIPT_MODE=mock screens the built-in fixtures (no network,
// no key needed); live (default) uses the real CoinGecko API. The API key
// is resolved by config.js and is never printed: only its source is.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { config, resolveCoingeckoKey } from "./config.js";
import { CoinGeckoClient } from "./coingecko.js";
import { Screener } from "./screener.js";
import { ReceiptLedger } from "./ledger.js";
import { loadOrCreateSigner } from "./signer.js";
import { fixtureClient } from "./fixtures.js";
import { anchorReceiptHash, fetchMemoText, loadOrCreateSolanaKeypair, loadWeb3, memoTextForHash } from "./anchor.js";

function makeLedger() {
  const signer = loadOrCreateSigner(config.agentKeyFile);
  return new ReceiptLedger(config.ledgerDir, signer);
}

function makeScreener() {
  if (config.mode === "mock") {
    return { screener: new Screener({ client: fixtureClient("clean"), network: config.network }), mock: true };
  }
  const { key, source } = resolveCoingeckoKey();
  if (!key) {
    console.error("No CoinGecko API key found. Set COINGECKO_API_KEY or place the key in ../hidden_files/coingecko-key.txt.");
    process.exit(2);
  }
  console.log(`CoinGecko key: present (source: ${source})`);
  return { screener: new Screener({ client: new CoinGeckoClient({ apiKey: key }), network: config.network }), mock: false };
}

function printScreening(row) {
  console.log(`\n${row.token?.name || "?"} (${row.token?.symbol || "?"}): ${row.mint}`);
  for (const c of row.checks) {
    console.log(`  [${c.status.toUpperCase().padEnd(5)}] ${c.title}: ${c.detail}`);
  }
  console.log(`  Score ${row.score}/100 -> ${row.verdict}`);
  console.log(`  Receipt #${row.seq} hash ${row.hash}`);
  if (row.anchor) console.log(`  Anchor: ${row.anchor.explorer_url}`);
}

async function tryAnchor(row) {
  const keypair = await loadOrCreateSolanaKeypair(config.solanaKeyFile);
  return anchorReceiptHash({ hash: row.hash, keypair, cluster: config.solanaCluster });
}

async function cmdScreen(mint, { anchor }) {
  const { screener } = makeScreener();
  const ledger = makeLedger();
  const payload = await screener.screen(mint);
  const draft = ledger.draft(payload);
  if (anchor) {
    try {
      draft.anchor = await tryAnchor(draft);
    } catch (e) {
      console.error(`Anchoring failed (${e.message}); committing the receipt unanchored.`);
    }
  }
  const row = ledger.commit(draft);
  printScreening(row);
}

function cmdVerify() {
  const ledger = makeLedger();
  const result = ledger.verify();
  console.log(result.ok ? `Ledger OK: ${result.rows} receipts, chain and signatures verify.` : `Ledger BROKEN at #${result.brokenAt}: ${result.reason}`);
  const sidecar = join(config.ledgerDir, "anchors.json");
  if (existsSync(sidecar)) {
    const anchors = JSON.parse(readFileSync(sidecar, "utf8"));
    for (const [hash, a] of Object.entries(anchors)) console.log(`  anchored ${hash.slice(0, 12)}… -> ${a.explorer_url}`);
  }
  if (!result.ok) process.exit(1);
}

function cmdLedger() {
  const ledger = makeLedger();
  for (const row of ledger.rows()) {
    console.log(`#${row.seq} ${row.ts} ${row.verdict.padEnd(7)} score ${String(row.score).padStart(3)} ${row.token?.symbol || "?"} ${row.mint} ${row.anchor ? "anchored" : ""}`);
  }
}

async function cmdAnchorInit() {
  const web3 = await loadWeb3();
  const keypair = await loadOrCreateSolanaKeypair(config.solanaKeyFile);
  console.log(`Devnet agent: ${keypair.publicKey.toString()}`);
  const conn = new web3.Connection(web3.clusterApiUrl(config.solanaCluster), "confirmed");
  let balance = await conn.getBalance(keypair.publicKey);
  console.log(`Balance: ${balance / web3.LAMPORTS_PER_SOL} SOL`);
  if (balance < 0.1 * web3.LAMPORTS_PER_SOL) {
    console.log("Requesting a 1 SOL devnet airdrop…");
    const sig = await conn.requestAirdrop(keypair.publicKey, web3.LAMPORTS_PER_SOL);
    await conn.confirmTransaction(sig, "confirmed");
    balance = await conn.getBalance(keypair.publicKey);
    console.log(`Balance after airdrop: ${balance / web3.LAMPORTS_PER_SOL} SOL`);
  }
}

async function cmdAnchorSeq(seq) {
  const ledger = makeLedger();
  const row = ledger.rows().find((r) => r.seq === seq);
  if (!row) {
    console.error(`No receipt #${seq}.`);
    process.exit(2);
  }
  if (row.anchor) {
    console.log(`Receipt #${seq} already anchored: ${row.anchor.explorer_url}`);
    return;
  }
  const anchor = await tryAnchor(row);
  const sidecarPath = join(config.ledgerDir, "anchors.json");
  const anchors = existsSync(sidecarPath) ? JSON.parse(readFileSync(sidecarPath, "utf8")) : {};
  anchors[row.hash] = { ...anchor, anchored_at: new Date().toISOString() };
  writeFileSync(sidecarPath, JSON.stringify(anchors, null, 2));
  // Cross-check: read the transaction back and confirm the memo matches.
  const onchain = await fetchMemoText({ txSignature: anchor.tx_signature, cluster: config.solanaCluster });
  const matches = onchain === memoTextForHash(row.hash);
  console.log(`Receipt #${seq} anchored: ${anchor.explorer_url}`);
  console.log(`On-chain memo ${matches ? "matches" : "DOES NOT MATCH"} the receipt hash.`);
  if (!matches) process.exit(1);
}

const [cmd, ...rest] = process.argv.slice(2);
try {
  if (cmd === "screen" && rest[0]) await cmdScreen(rest[0], { anchor: rest.includes("--anchor") });
  else if (cmd === "verify") cmdVerify();
  else if (cmd === "ledger") cmdLedger();
  else if (cmd === "anchor" && rest[0] === "--init") await cmdAnchorInit();
  else if (cmd === "anchor" && rest[0]) await cmdAnchorSeq(Number(rest[0]));
  else {
    console.log("Usage: screen <mint> [--anchor] | verify | ledger | anchor <seq> | anchor --init");
    process.exit(cmd ? 2 : 0);
  }
} catch (e) {
  console.error(`Error: ${e.message}`);
  process.exit(1);
}
