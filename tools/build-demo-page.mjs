// Builds docs/index.html: the static public demo page for GitHub Pages.
//
// Why static: the live demo is a Node server that calls the CoinGecko API
// with a key, and the key must never ship in client-side code. This page
// therefore shows real recorded screenings from the signed receipt ledger,
// labelled with when they were recorded, and points judges to the repo to
// run live screening themselves. Nothing here is mocked: every figure comes
// from a receipt row in ledger/receipts.jsonl.
//
// Usage: node tools/build-demo-page.mjs

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const rows = readFileSync(join(ROOT, "ledger/receipts.jsonl"), "utf8")
  .trim().split("\n").map((l) => JSON.parse(l));
const anchors = JSON.parse(readFileSync(join(ROOT, "ledger/anchors.json"), "utf8"));

// Featured receipts: the ZEREBRO catch first, then the calmer controls,
// then receipt #1 with its devnet anchor.
const featuredSeqs = [18, 19, 13, 16, 17, 1];
const featured = featuredSeqs.map((s) => rows.find((r) => r.seq === s)).filter(Boolean);

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const verdictClass = (v) => ({ CLEAR: "clear", CAUTION: "caution", REJECT: "reject" }[v] || "caution");
const dateOf = (ts) => new Date(ts).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

function receiptCard(r) {
  const anchor = r.anchor || anchors[r.hash];
  const checks = r.checks.map((c) => `
        <div class="check">
          <span class="chip ${c.status}">${esc(c.status.toUpperCase())}</span>
          <div><strong>${esc(c.title)}</strong><p>${esc(c.detail)}</p></div>
        </div>`).join("");
  return `
    <article class="receipt">
      <header>
        <div>
          <h3>${esc(r.token?.name || "?")} <span class="sym">${esc(r.token?.symbol || "")}</span></h3>
          <p class="mint">${esc(r.mint)}</p>
        </div>
        <div class="verdict ${verdictClass(r.verdict)}">${esc(r.verdict)}<span>${r.score}/100</span></div>
      </header>
      <p class="prov">Recorded live screening, ${dateOf(r.ts)}, CoinGecko onchain data. Receipt #${r.seq}.</p>
      ${checks}
      <footer>
        <span>Receipt hash <code>${esc(r.hash.slice(0, 16))}...</code></span>
        ${anchor ? `<a href="${esc(anchor.explorer_url)}" target="_blank" rel="noopener">Anchored on Solana devnet, open the Memo transaction</a>` : `<span class="dim">Signed into the hash-chained ledger</span>`}
      </footer>
    </article>`;
}

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>TailReceipt: autonomous risk screener for long-tail Solana tokens</title>
<meta name="description" content="Paste a Solana mint. TailReceipt reads its onchain footprint through CoinGecko, runs five checks, and calls CLEAR, CAUTION, or REJECT with a signed receipt for every verdict.">
<style>
  :root { --bg:#0b1020; --panel:#121a33; --panel2:#0f1730; --line:#22305c; --text:#eef2ff; --muted:#9fb0d8; --accent:#7ee787; --amber:#f5c451; --red:#ff7b72; --blue:#6ea8fe; }
  * { box-sizing:border-box; }
  body { margin:0; background:var(--bg); color:var(--text); font:16px/1.55 -apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif; }
  .wrap { max-width:1060px; margin:0 auto; padding:0 20px 72px; }
  header.top { display:flex; justify-content:space-between; align-items:center; padding:22px 0; }
  .brand { font-weight:800; letter-spacing:.14em; } .brand span { color:var(--accent); }
  .top a { color:var(--muted); text-decoration:none; font-size:14px; }
  h1 { font-size:clamp(34px,6vw,58px); line-height:1.08; margin:38px 0 14px; max-width:16ch; }
  h1 .hl { color:var(--accent); }
  .lede { color:var(--muted); font-size:19px; max-width:62ch; margin:0 0 26px; }
  .status { display:flex; flex-wrap:wrap; gap:10px; margin:0 0 34px; }
  .status div { border:1px solid var(--line); background:var(--panel2); border-radius:999px; padding:7px 14px; font-size:13.5px; color:var(--muted); }
  .status b { color:var(--text); letter-spacing:.06em; font-size:12px; margin-right:7px; }
  .dot { display:inline-block; width:8px; height:8px; border-radius:50%; background:var(--accent); margin-right:7px; }
  .dot.amber { background:var(--amber); }
  .steps { display:grid; grid-template-columns:repeat(3,1fr); gap:18px; margin:0 0 44px; }
  .step { border-top:2px solid var(--line); padding-top:14px; }
  .step .n { color:var(--blue); font-weight:700; font-size:13px; letter-spacing:.12em; }
  .step h2 { font-size:19px; margin:6px 0; } .step p { color:var(--muted); margin:0; font-size:15px; }
  h2.section { font-size:26px; margin:8px 0 6px; }
  .section-note { color:var(--muted); margin:0 0 22px; max-width:68ch; }
  .receipt { background:var(--panel); border:1px solid var(--line); border-radius:16px; padding:22px; margin:0 0 18px; }
  .receipt header { display:flex; justify-content:space-between; gap:16px; align-items:flex-start; }
  .receipt h3 { margin:0; font-size:21px; } .sym { color:var(--muted); font-size:15px; font-weight:600; }
  .mint { color:var(--muted); font-size:12.5px; word-break:break-all; margin:4px 0 0; font-family:ui-monospace,Menlo,Consolas,monospace; }
  .verdict { text-align:right; font-weight:800; letter-spacing:.08em; font-size:19px; }
  .verdict span { display:block; color:var(--muted); font-size:13px; font-weight:600; letter-spacing:0; }
  .verdict.clear { color:var(--accent); } .verdict.caution { color:var(--amber); } .verdict.reject { color:var(--red); }
  .prov { color:var(--muted); font-size:13px; letter-spacing:.04em; text-transform:uppercase; margin:14px 0 6px; }
  .check { display:flex; gap:12px; padding:11px 0; border-top:1px solid var(--line); }
  .check p { margin:2px 0 0; color:var(--muted); font-size:15px; }
  .chip { flex:0 0 auto; height:fit-content; font-size:11px; font-weight:800; letter-spacing:.08em; padding:3px 8px; border-radius:6px; border:1px solid var(--line); }
  .chip.pass { color:var(--accent); } .chip.warn { color:var(--amber); } .chip.fail { color:var(--red); }
  .receipt footer { display:flex; flex-wrap:wrap; gap:8px 22px; border-top:1px solid var(--line); padding-top:13px; margin-top:4px; font-size:14px; color:var(--muted); }
  .receipt footer a { color:var(--blue); }
  code { font-family:ui-monospace,Menlo,Consolas,monospace; font-size:13px; }
  .run { background:var(--panel2); border:1px solid var(--line); border-radius:16px; padding:22px; margin:34px 0 0; }
  .run pre { background:#070c1a; border:1px solid var(--line); border-radius:10px; padding:14px 16px; overflow-x:auto; font-size:14px; }
  .run p { color:var(--muted); }
  footer.page { margin-top:48px; border-top:1px solid var(--line); padding-top:20px; color:var(--muted); font-size:14px; display:flex; flex-wrap:wrap; gap:8px 26px; justify-content:space-between; }
  footer.page a { color:var(--blue); }
  @media (max-width:760px) { .steps { grid-template-columns:1fr; } }
</style>
</head>
<body>
<div class="wrap">
  <header class="top">
    <div class="brand">TAIL<span>RECEIPT</span></div>
    <a href="https://github.com/GHEA12/tailreceipt">GitHub repo</a>
  </header>

  <h1>52,000 holders. <span class="hl">Still REJECT.</span></h1>
  <p class="lede">TailReceipt is an autonomous risk screener for long-tail Solana tokens. Paste a mint address and the agent reads the token's onchain footprint through CoinGecko, runs five checks, and calls CLEAR, CAUTION, or REJECT in under a minute, with a signed receipt for every verdict.</p>

  <div class="status">
    <div><span class="dot"></span><b>AGENT</b> Screening live from the repo</div>
    <div><span class="dot"></span><b>RECEIPTS</b> Hash-chained and signed</div>
    <div><span class="dot amber"></span><b>THIS PAGE</b> Recorded screenings, labelled with dates</div>
  </div>

  <section class="steps">
    <div class="step"><div class="n">01</div><h2>Paste a mint</h2><p>Any Solana token, however obscure. The agent gathers CoinGecko onchain data on its own.</p></div>
    <div class="step"><div class="n">02</div><h2>Five checks run</h2><p>Security, holder concentration, liquidity, price history, activity. Missing data is reported openly and caps the verdict at CAUTION.</p></div>
    <div class="step"><div class="n">03</div><h2>Verdict, receipted</h2><p>Every verdict is signed into a hash-chained ledger, and a receipt hash can be anchored on Solana so it can be proven later.</p></div>
  </section>

  <h2 class="section">The catch, and the controls</h2>
  <p class="section-note">Real screenings from the signed ledger. ZEREBRO looks established until the holder check runs: the top 10 non-LP holders control 70.4% of supply. The calmer tokens below show the same battery reading them honestly. Verdicts drift as data moves, so each card carries the date it was recorded.</p>

  ${featured.map(receiptCard).join("\n")}

  <section class="run">
    <h2 class="section">Run it live</h2>
    <p>This page is static on purpose: live screening needs a CoinGecko API key, and keys never ship in client-side code. Clone the repo, add your key, and screen any mint yourself.</p>
    <pre>git clone https://github.com/GHEA12/tailreceipt
cd tailreceipt
npm install
cp .env.example .env   # add your CoinGecko Pro API key
node src/cli.js screen 8x5VqbHA8D7NkD52uNuS5nnt3PwA8pLD34ymskeSo2Wn
npm run serve          # web demo on http://localhost:8341</pre>
    <p>No key handy? <code>TAILRECEIPT_MODE=mock node src/cli.js screen clean</code> screens a built-in fixture offline.</p>
  </section>

  <footer class="page">
    <span>Built for the Long Tail CoinGecko API Hackathon on Solana, AI Agents track. Data: CoinGecko.</span>
    <span><a href="https://github.com/GHEA12/tailreceipt">github.com/GHEA12/tailreceipt</a></span>
  </footer>
</div>
</body>
</html>
`;

mkdirSync(join(ROOT, "docs"), { recursive: true });
writeFileSync(join(ROOT, "docs/index.html"), html);
console.log(`docs/index.html written, ${featured.length} receipts featured, ${html.length} bytes`);
