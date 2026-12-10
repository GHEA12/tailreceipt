// The TailReceipt ledger: an append-only JSONL file of screening
// receipts, hash-chained exactly like the ListReceipt ledger (each row
// carries the previous row's SHA-256 hash and its own hash over its
// canonical form, so any later edit breaks the chain), plus an ed25519
// signature over each receipt hash from the agent's signing key.
//
// A receipt row IS the verdict record: mint, the raw figures the checks
// consumed, every check outcome, the score, the verdict, and: when the
// screening was anchored in the same pass: the Solana Memo anchor.

import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { verifyHashSignature } from "./signer.js";

export function sha256Hex(text) {
  return createHash("sha256").update(text).digest("hex");
}

// Deterministic JSON: object keys sorted at every depth, so a row's hash
// does not depend on key insertion order. (Same helper as ListReceipt.)
export function stableStringify(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(stableStringify).join(",") + "]";
  return "{" + Object.keys(value).sort().map((k) => JSON.stringify(k) + ":" + stableStringify(value[k])).join(",") + "}";
}

export const GENESIS_HASH = "GENESIS";

export class ReceiptLedger {
  constructor(dir, signer) {
    this.dir = dir;
    this.signer = signer;
    mkdirSync(dir, { recursive: true });
    this.path = join(dir, "receipts.jsonl");
  }

  rows() {
    if (!existsSync(this.path)) return [];
    const out = [];
    for (const line of readFileSync(this.path, "utf8").split("\n")) {
      if (!line.trim()) continue;
      try { out.push(JSON.parse(line)); } catch { /* ignore partial lines */ }
    }
    return out;
  }

  headHash() {
    const rows = this.rows();
    return rows.length ? rows[rows.length - 1].hash : GENESIS_HASH;
  }

  /**
   * Build the next receipt row (seq, prev_hash, hash, signature filled
   * in) WITHOUT writing it. The caller may anchor the hash on Solana
   * first and attach `anchor` to the returned row, then commit() it:
   * the anchor rides inside the row without changing the hash, because
   * the hash is computed over the row before anchoring (the anchor is
   * evidence about the hash, not an input to it; verifyReceiptRows
   * therefore excludes both `hash`, `signature` and `anchor`).
   */
  draft(fields) {
    const rows = this.rows();
    const row = {
      seq: rows.length + 1,
      ts: new Date().toISOString(),
      kind: "screening",
      ...fields,
      prev_hash: rows.length ? rows[rows.length - 1].hash : GENESIS_HASH,
      signer: this.signer.publicKey,
      anchor: null,
    };
    row.hash = sha256Hex(stableStringify(hashablePart(row)));
    row.signature = this.signer.signHash(row.hash);
    return row;
  }

  commit(row) {
    const rows = this.rows();
    if (row.seq !== rows.length + 1) throw new Error(`draft seq ${row.seq} is stale; ledger head is ${rows.length}`);
    const expectedPrev = rows.length ? rows[rows.length - 1].hash : GENESIS_HASH;
    if (row.prev_hash !== expectedPrev) throw new Error("draft prev_hash does not match the ledger head");
    if (sha256Hex(stableStringify(hashablePart(row))) !== row.hash) throw new Error("draft hash does not recompute");
    appendFileSync(this.path, JSON.stringify(row) + "\n");
    return row;
  }

  append(fields) {
    return this.commit(this.draft(fields));
  }

  verify() {
    return verifyReceiptRows(this.rows());
  }
}

// The part of a row the hash covers: everything except the hash itself,
// the signature (computed over the hash), and the anchor (evidence about
// the hash, attached after hashing when anchoring happens in one pass).
export function hashablePart(row) {
  const { hash, signature, anchor, ...rest } = row;
  return rest;
}

export function verifyReceiptRows(rows) {
  let prev = GENESIS_HASH;
  for (const [i, row] of rows.entries()) {
    if (row.seq !== i + 1) return { ok: false, rows: rows.length, brokenAt: row.seq, reason: "sequence gap" };
    if (row.prev_hash !== prev) return { ok: false, rows: rows.length, brokenAt: row.seq, reason: "prev_hash mismatch" };
    if (sha256Hex(stableStringify(hashablePart(row))) !== row.hash) {
      return { ok: false, rows: rows.length, brokenAt: row.seq, reason: "hash mismatch (row edited)" };
    }
    if (!row.signature || !row.signer || !verifyHashSignature(row.hash, row.signature, row.signer)) {
      return { ok: false, rows: rows.length, brokenAt: row.seq, reason: "signature does not verify" };
    }
    prev = row.hash;
  }
  return { ok: true, rows: rows.length };
}
