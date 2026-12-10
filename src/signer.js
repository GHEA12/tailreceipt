// The agent's ed25519 signing identity. Every receipt is signed over its
// hash, so a verdict in the ledger provably came from this agent and was
// not rewritten later: the hash chain proves the order and the content,
// the signature proves the author.
//
// Key material lives OUTSIDE the repo (default ../hidden_files/, mode
// 600). Only the public key travels with receipts.

import { createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export class Signer {
  constructor(privateKey, publicKeyDerB64) {
    this.privateKey = privateKey;
    this.publicKey = publicKeyDerB64; // base64 SPKI DER; printed on receipts as "signer"
  }

  signHash(hashHex) {
    return sign(null, Buffer.from(hashHex, "utf8"), this.privateKey).toString("base64");
  }
}

export function loadOrCreateSigner(keyFile) {
  if (existsSync(keyFile)) {
    const saved = JSON.parse(readFileSync(keyFile, "utf8"));
    const privateKey = createPrivateKey({
      key: Buffer.from(saved.privateKeyDer, "base64"),
      format: "der",
      type: "pkcs8",
    });
    return new Signer(privateKey, saved.publicKeyDer);
  }
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const record = {
    privateKeyDer: privateKey.export({ format: "der", type: "pkcs8" }).toString("base64"),
    publicKeyDer: publicKey.export({ format: "der", type: "spki" }).toString("base64"),
    created_at: new Date().toISOString(),
  };
  mkdirSync(dirname(keyFile), { recursive: true });
  writeFileSync(keyFile, JSON.stringify(record, null, 2), { mode: 0o600 });
  return new Signer(privateKey, record.publicKeyDer);
}

export function verifyHashSignature(hashHex, signatureB64, publicKeyDerB64) {
  try {
    const publicKey = createPublicKey({
      key: Buffer.from(publicKeyDerB64, "base64"),
      format: "der",
      type: "spki",
    });
    return verify(null, Buffer.from(hashHex, "utf8"), publicKey, Buffer.from(signatureB64, "base64"));
  } catch {
    return false;
  }
}
