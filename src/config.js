// TailReceipt configuration.
//
// The CoinGecko API key is resolved at runtime, in this order:
//   1. the COINGECKO_API_KEY environment variable,
//   2. the file named by COINGECKO_API_KEY_FILE,
//   3. ../hidden_files/coingecko-key.txt (outside this repo, mode 600).
// The key is NEVER hardcoded, NEVER printed, and NEVER committed: a leaked
// key disqualifies this hackathon entry (see ../RULES.md). Code that needs
// to report key status uses keySource(), which names the source only.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const ROOT = new URL("..", import.meta.url).pathname;
export const HIDDEN_DIR = join(ROOT, "..", "hidden_files");

export function loadEnvFile(path = join(ROOT, ".env")) {
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
}
loadEnvFile();

function readKeyFile(path) {
  try {
    const value = readFileSync(path, "utf8").trim();
    return value || null;
  } catch {
    return null;
  }
}

export function coingeckoKeyFile() {
  return process.env.COINGECKO_API_KEY_FILE || join(HIDDEN_DIR, "coingecko-key.txt");
}

// Returns { key, source } where source is "env" | "file" | null. The key
// itself must only ever be handed to the CoinGecko client's header builder.
export function resolveCoingeckoKey() {
  const fromEnv = (process.env.COINGECKO_API_KEY || "").trim();
  if (fromEnv) return { key: fromEnv, source: "env" };
  const fromFile = readKeyFile(coingeckoKeyFile());
  if (fromFile) return { key: fromFile, source: "file" };
  return { key: null, source: null };
}

export const config = {
  mode: (process.env.TAILRECEIPT_MODE || "live").toLowerCase(), // mock | live
  network: "solana", // CoinGecko onchain network id
  ledgerDir: process.env.TAILRECEIPT_LEDGER_DIR || join(ROOT, "ledger"),
  agentKeyFile:
    process.env.TAILRECEIPT_AGENT_KEY_FILE || join(HIDDEN_DIR, "tailreceipt-agent-ed25519.json"),
  solanaKeyFile:
    process.env.TAILRECEIPT_SOLANA_KEY_FILE || join(HIDDEN_DIR, "tailreceipt-solana-devnet.json"),
  solanaCluster: (process.env.TAILRECEIPT_SOLANA_CLUSTER || "devnet").toLowerCase(),
};
