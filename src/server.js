// TailReceipt web demo: the judge-facing surface for the screener.
//
//   npm run serve            (or: node src/server.js)
//   PORT=8341 HOST=0.0.0.0   environment knobs
//
// Plain node:http, no framework, no build step: same shape as our other
// project demos. Routes:
//   GET  /                  the demo page (screen a token, browse receipts)
//   POST /api/screen        { mint } -> screens, commits the signed
//                           receipt, returns it (anchor merged in)
//   GET  /api/ledger        all receipts + the ledger verification result
//   GET  /api/receipts/:seq one receipt
//   GET  /api/verify        recompute the hash chain + signatures
//
// Anchors recorded outside the receipt rows (the CLI's anchors.json
// sidecar, written when an anchor is attached after the fact) are merged
// into API responses by hash, so the page can always show the devnet
// anchor link when one exists.

import { createServer } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { config, resolveCoingeckoKey } from "./config.js";
import { CoinGeckoClient } from "./coingecko.js";
import { Screener } from "./screener.js";
import { ReceiptLedger } from "./ledger.js";
import { loadOrCreateSigner } from "./signer.js";
import { fixtureClient, FIXTURE_MINTS } from "./fixtures.js";

export function loadAnchorSidecar(path) {
  if (!path || !existsSync(path)) return {};
  try { return JSON.parse(readFileSync(path, "utf8")); } catch { return {}; }
}

export function withAnchors(rows, sidecar) {
  return rows.map((row) => {
    if (row.anchor) return row;
    const side = sidecar[row.hash];
    return side ? { ...row, anchor: side } : row;
  });
}

function sendJson(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(text);
}

function readBody(req, limit = 16384) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) { reject(new Error("request body too large")); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

const MINT_RE = /^[A-Za-z0-9]{32,44}$/;

export function createApp({ screener, ledger, anchorsPath = null }) {
  const sidecar = () => loadAnchorSidecar(anchorsPath || join(ledger.dir, "anchors.json"));

  return createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    try {
      if (req.method === "GET" && url.pathname === "/") {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        res.end(PAGE);
        return;
      }
      if (req.method === "POST" && url.pathname === "/api/screen") {
        const body = JSON.parse((await readBody(req)) || "{}");
        const mint = String(body.mint || "").trim();
        if (!MINT_RE.test(mint)) {
          sendJson(res, 400, { error: "Paste a Solana mint address (32-44 characters)." });
          return;
        }
        const payload = await screener.screen(mint);
        // draft + commit are synchronous back to back: no other request
        // can interleave and take this seq.
        const row = ledger.commit(ledger.draft(payload));
        sendJson(res, 200, withAnchors([row], sidecar())[0]);
        return;
      }
      if (req.method === "GET" && url.pathname === "/api/ledger") {
        sendJson(res, 200, { rows: withAnchors(ledger.rows(), sidecar()), verify: ledger.verify() });
        return;
      }
      const receiptMatch = url.pathname.match(/^\/api\/receipts\/(\d+)$/);
      if (req.method === "GET" && receiptMatch) {
        const row = withAnchors(ledger.rows(), sidecar()).find((r) => r.seq === Number(receiptMatch[1]));
        if (!row) { sendJson(res, 404, { error: "no such receipt" }); return; }
        sendJson(res, 200, row);
        return;
      }
      if (req.method === "GET" && url.pathname === "/api/verify") {
        sendJson(res, 200, ledger.verify());
        return;
      }
      sendJson(res, 404, { error: "not found" });
    } catch (e) {
      sendJson(res, 500, { error: e.message || "internal error" });
    }
  });
}

export function makeServerScreener() {
  if (config.mode === "mock") {
    const clean = new Screener({ client: fixtureClient("clean"), network: config.network });
    const scam = new Screener({ client: fixtureClient("scam"), network: config.network });
    return { screen: (mint) => (mint === FIXTURE_MINTS.scam ? scam : clean).screen(mint) };
  }
  const { key, source } = resolveCoingeckoKey();
  if (!key) {
    console.error("No CoinGecko API key found. Set COINGECKO_API_KEY or place the key in ../hidden_files/coingecko-key.txt.");
    process.exit(2);
  }
  console.log(`CoinGecko key: present (source: ${source})`);
  return new Screener({ client: new CoinGeckoClient({ apiKey: key }), network: config.network });
}

const PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>TailReceipt: long-tail Solana token risk screener</title>
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; background: #f6f7f9; color: #17202a; }
  header { background: #10243e; color: #fff; padding: 28px 20px 22px; }
  header .wrap, main { max-width: 880px; margin: 0 auto; }
  header h1 { margin: 0 0 6px; font-size: 28px; letter-spacing: -0.5px; }
  header p { margin: 0; color: #b9c9dd; max-width: 640px; line-height: 1.45; }
  main { padding: 20px; }
  .card { background: #fff; border: 1px solid #dde3ea; border-radius: 12px; padding: 18px; margin-bottom: 18px; }
  .card h2 { margin: 0 0 10px; font-size: 17px; }
  form { display: flex; gap: 8px; flex-wrap: wrap; }
  input[type=text] { flex: 1 1 340px; padding: 11px 12px; border: 1px solid #c4cedb; border-radius: 8px; font: inherit; }
  button { padding: 11px 18px; border: 0; border-radius: 8px; background: #1463d8; color: #fff; font: inherit; font-weight: 600; cursor: pointer; }
  button[disabled] { opacity: 0.55; cursor: wait; }
  .examples { margin-top: 10px; font-size: 14px; color: #5a6a7d; }
  .examples button { background: #e8eef6; color: #17457e; padding: 5px 10px; font-weight: 500; margin-left: 6px; }
  .verdict { display: inline-block; padding: 4px 14px; border-radius: 999px; font-weight: 700; font-size: 18px; }
  .v-CLEAR { background: #dcf5e3; color: #0d6e2f; }
  .v-CAUTION { background: #fdf0d3; color: #8a5a00; }
  .v-REJECT { background: #fbe0e0; color: #a11212; }
  .score { font-size: 18px; margin-left: 8px; color: #33475e; }
  .checks { list-style: none; margin: 14px 0 0; padding: 0; }
  .checks li { padding: 10px 0; border-top: 1px solid #edf1f5; }
  .pill { display: inline-block; min-width: 58px; text-align: center; padding: 2px 8px; border-radius: 999px; font-size: 12px; font-weight: 700; margin-right: 8px; }
  .s-pass { background: #dcf5e3; color: #0d6e2f; }
  .s-warn { background: #fdf0d3; color: #8a5a00; }
  .s-fail { background: #fbe0e0; color: #a11212; }
  .s-error { background: #e4e7ec; color: #44546a; }
  .checks .title { font-weight: 600; }
  .checks .detail { color: #40536a; line-height: 1.45; }
  .figs { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 8px 16px; margin-top: 12px; font-size: 14px; }
  .figs b { display: block; color: #5a6a7d; font-weight: 500; font-size: 12px; text-transform: uppercase; letter-spacing: 0.04em; }
  .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 13px; word-break: break-all; }
  .receipt { font-size: 14px; line-height: 1.55; }
  .receipt b { color: #5a6a7d; font-weight: 500; }
  table { width: 100%; border-collapse: collapse; font-size: 14px; }
  th, td { text-align: left; padding: 7px 6px; border-bottom: 1px solid #edf1f5; }
  th { color: #5a6a7d; font-weight: 500; font-size: 12px; text-transform: uppercase; letter-spacing: 0.04em; }
  tr.row { cursor: pointer; }
  tr.row:hover { background: #f2f6fb; }
  .err { color: #a11212; margin-top: 10px; }
  .ok { color: #0d6e2f; font-weight: 600; }
  footer { max-width: 880px; margin: 0 auto; padding: 0 20px 28px; color: #5a6a7d; font-size: 13px; line-height: 1.5; }
  a { color: #1463d8; }
</style>
</head>
<body>
<header>
  <div class="wrap">
    <h1>TailReceipt</h1>
    <p>An autonomous risk screener for long-tail Solana tokens. Paste a mint
    address: the agent gathers CoinGecko onchain data, runs five checks, and
    issues a signed CLEAR / CAUTION / REJECT verdict. Every verdict is a
    receipt in a hash-chained ledger, anchored on Solana devnet.</p>
  </div>
</header>
<main>
  <section class="card">
    <h2>Screen a token</h2>
    <form id="screen-form">
      <input type="text" id="mint" placeholder="Solana mint address, e.g. So11111111111111111111111111111111111111112" autocomplete="off" spellcheck="false">
      <button type="submit" id="screen-btn">Screen it</button>
    </form>
    <div class="examples">Try:
      <button type="button" data-mint="So11111111111111111111111111111111111111112">Wrapped SOL</button>
      <button type="button" data-mint="DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263">Bonk</button>
    </div>
    <div class="err" id="screen-error" hidden></div>
    <div id="result"></div>
  </section>

  <section class="card">
    <h2>Receipt ledger <span id="ledger-status" style="font-size:14px"></span></h2>
    <table>
      <thead><tr><th>#</th><th>Token</th><th>Verdict</th><th>Score</th><th>When (UTC)</th><th>Anchor</th></tr></thead>
      <tbody id="ledger-body"><tr><td colspan="6">Loading…</td></tr></tbody>
    </table>
  </section>
</main>
<footer>
  Data: <a href="https://www.coingecko.com" target="_blank" rel="noopener">CoinGecko</a> onchain API.
  Receipt hashes are anchored in Solana Memo transactions on devnet; open a receipt and follow its
  anchor link to check the memo on the Solana Explorer. Built for the Long Tail hackathon
  (CoinGecko API Hackathon on Solana, Superteam Earn), AI Agents track.
</footer>
<script>
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "");
  function el(tag, text, cls) {
    const n = document.createElement(tag);
    if (text !== undefined) n.textContent = esc(text);
    if (cls) n.className = cls;
    return n;
  }
  function fmtUsd(v) {
    if (v === null || v === undefined || !Number.isFinite(Number(v))) return "n/a";
    const n = Number(v);
    if (n >= 1e9) return "$" + (n / 1e9).toFixed(2) + "B";
    if (n >= 1e6) return "$" + (n / 1e6).toFixed(2) + "M";
    if (n >= 1e3) return "$" + (n / 1e3).toFixed(1) + "K";
    return "$" + n.toFixed(2);
  }
  function fmtNum(v) {
    if (v === null || v === undefined || !Number.isFinite(Number(v))) return "n/a";
    return Number(v).toLocaleString("en-US");
  }

  function renderReceipt(row) {
    const box = $("result");
    box.replaceChildren();
    const head = el("div");
    head.style.marginTop = "16px";
    const badge = el("span", row.verdict, "verdict v-" + row.verdict);
    head.append(badge, el("span", "Score " + row.score + "/100", "score"));
    const name = el("div");
    name.style.marginTop = "8px";
    name.append(el("b", (row.token && row.token.name) || "Unknown token"), document.createTextNode(" (" + esc((row.token && row.token.symbol) || "?") + "): "), el("span", row.mint, "mono"));
    box.append(head, name);

    const list = el("ul", undefined, "checks");
    for (const c of row.checks) {
      const li = el("li");
      li.append(el("span", c.status.toUpperCase(), "pill s-" + c.status), el("span", c.title + (c.hard ? " (hard fail)" : ""), "title"), document.createElement("br"), el("span", c.detail, "detail"));
      list.append(li);
    }
    box.append(list);

    const f = row.figures || {};
    const figs = el("div", undefined, "figs");
    const items = [
      ["Price", f.price_usd == null ? "n/a" : "$" + Number(f.price_usd).toPrecision(4)],
      ["FDV", fmtUsd(f.fdv_usd)],
      ["Holders", fmtNum(f.holder_count)],
      ["Top-10 share (info)", f.top10_distribution_pct == null ? "n/a" : Number(f.top10_distribution_pct).toFixed(1) + "%"],
      ["Pools", fmtNum(f.pool_count)],
      ["Total reserve", fmtUsd(f.total_reserve_usd)],
    ];
    for (const [label, value] of items) {
      const d = el("div");
      d.append(el("b", label), document.createTextNode(value));
      figs.append(d);
    }
    box.append(figs);

    const rec = el("div", undefined, "receipt");
    rec.style.marginTop = "14px";
    const line = (label, valueNode) => {
      const d = el("div");
      d.append(el("b", label + ": "));
      d.append(valueNode);
      rec.append(d);
    };
    line("Receipt", document.createTextNode("#" + row.seq + " · " + row.ts));
    line("Hash", el("span", row.hash, "mono"));
    line("Previous hash", el("span", row.prev_hash, "mono"));
    if (row.anchor && row.anchor.explorer_url) {
      const a = document.createElement("a");
      a.href = row.anchor.explorer_url;
      a.target = "_blank";
      a.rel = "noopener";
      a.textContent = "Solana devnet Memo anchor: check it on the Explorer";
      line("Anchor", a);
    } else {
      line("Anchor", document.createTextNode("not anchored yet (anchor it with: node src/cli.js anchor " + row.seq + ")"));
    }
    box.append(rec);
  }

  async function loadLedger() {
    const body = $("ledger-body");
    try {
      const data = await (await fetch("/api/ledger")).json();
      body.replaceChildren();
      $("ledger-status").textContent = data.verify && data.verify.ok
        ? "chain valid, " + data.verify.rows + " receipts, signatures verify"
        : "CHAIN BROKEN";
      $("ledger-status").className = data.verify && data.verify.ok ? "ok" : "err";
      for (const row of [...data.rows].reverse()) {
        const tr = el("tr", undefined, "row");
        tr.append(el("td", "#" + row.seq), el("td", (row.token && row.token.symbol) || "?"), el("td", row.verdict), el("td", String(row.score)), el("td", String(row.ts).replace("T", " ").slice(0, 19)));
        const td = el("td");
        if (row.anchor && row.anchor.explorer_url) {
          const a = document.createElement("a");
          a.href = row.anchor.explorer_url; a.target = "_blank"; a.rel = "noopener"; a.textContent = "devnet tx";
          td.append(a);
        } else td.textContent = "not yet";
        tr.append(td);
        tr.addEventListener("click", () => renderReceipt(row));
        body.append(tr);
      }
      if (!data.rows.length) {
        const tr = el("tr");
        const td = el("td", "No receipts yet. Screen a token above.");
        td.colSpan = 6;
        tr.append(td);
        body.append(tr);
      }
    } catch (e) {
      body.replaceChildren();
      const tr = el("tr");
      const td = el("td", "Could not load the ledger: " + e.message);
      td.colSpan = 6;
      tr.append(td);
      body.append(tr);
    }
  }

  $("screen-form").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const mint = $("mint").value.trim();
    const err = $("screen-error");
    err.hidden = true;
    const btn = $("screen-btn");
    btn.disabled = true;
    btn.textContent = "Screening…";
    try {
      const res = await fetch("/api/screen", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ mint }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || ("HTTP " + res.status));
      renderReceipt(data);
      loadLedger();
    } catch (e) {
      err.textContent = e.message;
      err.hidden = false;
    } finally {
      btn.disabled = false;
      btn.textContent = "Screen it";
    }
  });
  for (const b of document.querySelectorAll("[data-mint]")) {
    b.addEventListener("click", () => { $("mint").value = b.dataset.mint; $("screen-form").requestSubmit(); });
  }
  loadLedger();
</script>
</body>
</html>`;

const isMain = import.meta.url === `file://${process.argv[1]}`;
if (isMain) {
  const ledger = new ReceiptLedger(config.ledgerDir, loadOrCreateSigner(config.agentKeyFile));
  const app = createApp({ screener: makeServerScreener(), ledger });
  const port = Number(process.env.PORT || 8341);
  const host = process.env.HOST || "0.0.0.0";
  app.listen(port, host, () => {
    console.log(`TailReceipt demo on http://${host}:${port} (mode: ${config.mode})`);
  });
}
