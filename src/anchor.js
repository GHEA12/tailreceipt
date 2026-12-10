// Solana Memo anchoring: a receipt's hash is written into a Memo
// transaction on Solana devnet (free), so anyone can check that this
// exact verdict existed at that time and has not been rewritten since:
// the ledger's hash chain proves the internal order, the on-chain memo
// proves the hash itself was public at anchor time.
//
// The agent's devnet keypair is a throwaway stored OUTSIDE the repo
// (default ../hidden_files/, mode 600, Solana CLI JSON format). Devnet
// SOL has no value; the keypair guards nothing but fees.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export const MEMO_PROGRAM_ID = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";

export function memoTextForHash(hash) {
  return `tailreceipt:v1:${hash}`;
}

export function explorerTxUrl(cluster, signature) {
  return cluster === "mainnet-beta"
    ? `https://explorer.solana.com/tx/${signature}`
    : `https://explorer.solana.com/tx/${signature}?cluster=${cluster}`;
}

let web3Promise = null;
export function loadWeb3() {
  if (!web3Promise) web3Promise = import("@solana/web3.js");
  return web3Promise;
}

export async function loadOrCreateSolanaKeypair(path) {
  const web3 = await loadWeb3();
  if (existsSync(path)) {
    const secret = Uint8Array.from(JSON.parse(readFileSync(path, "utf8")));
    return web3.Keypair.fromSecretKey(secret);
  }
  const keypair = web3.Keypair.generate();
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(Array.from(keypair.secretKey)), { mode: 0o600 });
  return keypair;
}

export function buildMemoTransaction(web3, payerPubkey, memoText) {
  const instruction = new web3.TransactionInstruction({
    keys: [],
    programId: new web3.PublicKey(MEMO_PROGRAM_ID),
    data: Buffer.from(memoText, "utf8"),
  });
  const tx = new web3.Transaction().add(instruction);
  tx.feePayer = payerPubkey;
  return tx;
}

function withTimeout(promise, ms, label) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms)),
  ]);
}

/**
 * Anchor one receipt hash. Returns { cluster, tx_signature, memo,
 * explorer_url }. Throws on network/funds failure: callers decide
 * whether a screening still commits unanchored (it does; the anchor is
 * evidence, not a precondition).
 */
export async function anchorReceiptHash({ hash, keypair, cluster = "devnet", connection = null, timeoutMs = 60000 }) {
  const web3 = await loadWeb3();
  const conn = connection || new web3.Connection(web3.clusterApiUrl(cluster), "confirmed");
  const memo = memoTextForHash(hash);
  const tx = buildMemoTransaction(web3, keypair.publicKey, memo);
  const { blockhash } = await withTimeout(conn.getLatestBlockhash(), timeoutMs, "getLatestBlockhash");
  tx.recentBlockhash = blockhash;
  tx.sign(keypair);
  const signature = await withTimeout(conn.sendRawTransaction(tx.serialize()), timeoutMs, "sendRawTransaction");
  await withTimeout(conn.confirmTransaction(signature, "confirmed"), timeoutMs, "confirmTransaction");
  return { cluster, tx_signature: signature, memo, explorer_url: explorerTxUrl(cluster, signature) };
}

/** Read a transaction back and return the memo text it carries, or null. */
export async function fetchMemoText({ txSignature, cluster = "devnet", connection = null, timeoutMs = 30000 }) {
  const web3 = await loadWeb3();
  const conn = connection || new web3.Connection(web3.clusterApiUrl(cluster), "confirmed");
  const tx = await withTimeout(conn.getParsedTransaction(txSignature, { maxSupportedTransactionVersion: 0 }), timeoutMs, "getParsedTransaction");
  if (!tx) return null;
  for (const ix of tx.transaction.message.instructions) {
    if (ix.program === "spl-memo" && typeof ix.parsed === "string") return ix.parsed;
    if (ix.programId?.toString?.() === MEMO_PROGRAM_ID && typeof ix.parsed === "string") return ix.parsed;
  }
  return null;
}
