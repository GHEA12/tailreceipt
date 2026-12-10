# TailReceipt

An autonomous risk screener for long-tail Solana tokens. Paste a mint
address and the agent gathers CoinGecko onchain data, runs a five-part
check battery, and issues a signed **CLEAR / CAUTION / REJECT** verdict.
Every screening is written into a hash-chained receipt ledger, and each
receipt's hash can be anchored on Solana devnet in a Memo transaction,
so a verdict can be proven later, not just claimed.

Built for the **Long Tail: CoinGecko API Hackathon on Solana**
(Superteam Earn), **AI Agents** track.

**Live demo page:** https://ghea12.github.io/tailreceipt/ shows real
recorded screenings from the signed ledger, including the ZEREBRO catch.
It is static on purpose: live screening needs a CoinGecko API key, and
keys never ship in client-side code. Clone this repo and run it to screen
any mint live (quick start below).

## Quick start

```bash
npm install
cp .env.example .env   # add your CoinGecko Pro API key, or see below
node src/cli.js screen So11111111111111111111111111111111111111112
node src/cli.js verify
npm run serve          # web demo on http://localhost:8341
```

The web demo is the judge-facing surface: paste a mint address, get the
verdict with all five check scores, and open any receipt to see its hash
and its Solana devnet anchor link. It runs the same pipeline as the CLI
and commits a signed receipt for every screening.

The API key is resolved at runtime, in this order: the
`COINGECKO_API_KEY` environment variable, then the file named by
`COINGECKO_API_KEY_FILE` (default `../hidden_files/coingecko-key.txt`,
outside this repo). **Never commit a key**: a leaked key disqualifies
the entry. `.env` and key files are gitignored.

Offline demo (no key, no network): `TAILRECEIPT_MODE=mock node src/cli.js screen clean`
screens a built-in fixture token.

## Commands

| Command | What it does |
| --- | --- |
| `node src/cli.js screen <mint> [--anchor]` | Screen one token, append the signed receipt, optionally anchor it in the same pass |
| `npm run serve` | Start the web demo (screen a token, browse the receipt ledger) on `PORT` (default 8341) |
| `node src/cli.js verify` | Recompute the ledger's hash chain and verify every receipt signature |
| `node src/cli.js ledger` | List receipts |
| `node src/cli.js anchor <seq>` | Anchor an existing receipt on devnet and cross-check the on-chain memo |
| `node src/cli.js anchor --init` | Create the throwaway devnet agent keypair and fund it |

## How CoinGecko API is used

All token intelligence comes from the CoinGecko Pro (Analyst) onchain
API; the data drives every check, and each receipt cites the figures it
used so any number can be traced back to the response behind it.

- `GET /onchain/networks/solana/tokens/{mint}`: price, FDV, market cap,
  supply, total reserve.
- `GET /onchain/networks/solana/tokens/{mint}/info`: mint and freeze
  authority, honeypot flag, GeckoTerminal score, holder distribution,
  developer holding.
- `GET /onchain/networks/solana/tokens/{mint}/top_holders`: top holder
  accounts; the concentration check sums non-LP holders.
- `GET /onchain/networks/solana/tokens/{mint}/pools`: pool reserves,
  24h volume and trade counts for the liquidity and activity checks.
- `GET /onchain/networks/solana/pools/{pool}/ohlcv/day`: daily candles
  for drawdown, volatility and pump-shape detection.

Check battery: **security** (live mint/freeze authority or a honeypot
flag is a hard fail), **holders** (top-10 non-LP share, holder count),
**liquidity** (total reserve, pool count, single-pool dependence),
**price history** (drawdown, volatility, pump-and-collapse shape),
**activity** (trades vs. unique traders: wash-trade smell). Missing
data is reported as an error and caps the verdict at CAUTION: the agent
never says CLEAR about data it could not read.

Data: CoinGecko: https://www.coingecko.com

## How Solana is used

- **Input side:** every screened asset is a Solana mint, and all pool,
  holder and price data describes Solana onchain activity.
- **Proof side:** each receipt is hash-chained into the local ledger
  and signed with the agent's ed25519 key. The receipt hash is then
  written into a **Solana Memo transaction** (`tailreceipt:v1:<hash>`)
  on devnet from a throwaway agent keypair kept outside the repo,
  giving the verdict a public, timestamped, checkable anchor:
  `node src/cli.js anchor <seq>` reads the transaction back and confirms
  the memo matches the receipt hash.

## Live proof

Receipt #1 (Wrapped SOL, CLEAR 85/100) is anchored on Solana devnet:

- Receipt hash: `9d5fa3cc4a987407e42b20a62b770484a3769e16c4556a72b86942f1ded1f904`
- Memo transaction:
  [5YxPbq1m44huA3Ptgz8WwVruhcHUnqAF9K7XcHwsM3kPpUvyKwAv2Qh1aXMcduzg9vzkjVL1zVQPSQ9R4cqr6uCf](https://explorer.solana.com/tx/5YxPbq1m44huA3Ptgz8WwVruhcHUnqAF9K7XcHwsM3kPpUvyKwAv2Qh1aXMcduzg9vzkjVL1zVQPSQ9R4cqr6uCf?cluster=devnet)
- The transaction's memo reads `tailreceipt:v1:9d5fa3cc…f904`: the
  receipt hash itself. Open the Explorer link and compare, or run
  `node src/cli.js verify` to recompute the whole ledger locally.

The local ledger currently holds 9 live receipts (blue chips, trending
memes, and minutes-old pump.fun tokens screened during the hardening
pass), all chain- and signature-valid.

## Layout

- `src/coingecko.js`: Pro API client (key only ever in the header).
- `src/checks.js`: the five scorers (pure functions, unit-tested).
- `src/screener.js`: gather → check → score → verdict pipeline.
- `src/ledger.js`: hash-chained, signed receipt ledger + verifier.
- `src/anchor.js`: Solana devnet Memo anchoring.
- `src/cli.js`: the commands above.
- `src/server.js`: the web demo (plain node:http, no build step).
- `test/`: `npm test` (node:test, no framework); 33 tests.

## Screenshots

Live data, taken 6 Dec 2026 from the web demo running in live mode
against the CoinGecko Analyst API (receipts #10 and #11 in the ledger):

![TailReceipt demo: screen a token](screenshots/01-landing.jpg)

![Wrapped SOL verdict: CAUTION 70/100](screenshots/02-wsol-verdict.jpg)

![Bonk verdict: CAUTION 70/100](screenshots/03-bonk-verdict.jpg)

![Receipt ledger: chain valid, signatures verify](screenshots/04-ledger.jpg)

Note the honest wrinkle in shot 2: Wrapped SOL scored CLEAR 85 on
5 Dec and CAUTION 70 on 6 Dec, because CoinGecko returned only 2
daily candles that morning and the price-history check warned on the
short window. Nothing about the token changed. Verdicts drift with the
data behind them, which is exactly why every verdict carries its date
and its figures in a signed receipt.

## Status

Built during the hackathon window (from 1 Dec 2026). In place and
live-proven: the CoinGecko check battery, the signed hash-chained
ledger, devnet Memo anchoring, the web demo, a hardening pass over
real long-tail tokens (verdicts re-checked against the raw API data;
the two harshest calls traced to real holder concentration, so no
threshold moved), screenshots, and the static demo page in `docs/`
(recorded screenings from the ledger, rebuilt by
`node tools/build-demo-page.mjs`). Control verdicts were re-checked live
on 10 Dec 2026: Wrapped SOL CAUTION 70, Bonk CAUTION 70, ZEREBRO REJECT
30, JUP CAUTION 45, WIF CAUTION 55 (receipts #13 to #17).
