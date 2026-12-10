import { test } from "node:test";
import assert from "node:assert/strict";
import { CoinGeckoClient, CoinGeckoError } from "../src/coingecko.js";

function fakeFetch(responder) {
  const calls = [];
  const impl = async (url, opts) => {
    calls.push({ url, opts });
    return responder(url, opts);
  };
  impl.calls = calls;
  return impl;
}

const okJson = (body) => ({ ok: true, status: 200, json: async () => body });

test("requests carry the key in the pro header and hit the pro base URL", async () => {
  const fetchImpl = fakeFetch(async () => okJson({ gecko_says: "(V3) To the Moon!" }));
  const client = new CoinGeckoClient({ apiKey: "TESTKEY", fetchImpl });
  const says = await client.ping();
  assert.equal(says, "(V3) To the Moon!");
  const { url, opts } = fetchImpl.calls[0];
  assert.equal(url, "https://pro-api.coingecko.com/api/v3/ping");
  assert.equal(opts.headers["x-cg-pro-api-key"], "TESTKEY");
  assert.ok(!url.includes("TESTKEY"), "the key must never appear in a URL");
});

test("token info parses the attributes envelope", async () => {
  const fetchImpl = fakeFetch(async () => okJson({ data: { attributes: { mint_authority: "no", gt_score: 42 } } }));
  const client = new CoinGeckoClient({ apiKey: "K", fetchImpl });
  const info = await client.tokenInfo("solana", "MintAddr");
  assert.equal(info.mint_authority, "no");
  assert.match(fetchImpl.calls[0].url, /\/onchain\/networks\/solana\/tokens\/MintAddr\/info$/);
});

test("HTTP errors surface status but never a response body or the key", async () => {
  const fetchImpl = fakeFetch(async () => ({ ok: false, status: 401, json: async () => ({ error: "bad key TESTKEY" }) }));
  const client = new CoinGeckoClient({ apiKey: "TESTKEY", fetchImpl });
  await assert.rejects(
    () => client.ping(),
    (e) => {
      assert.ok(e instanceof CoinGeckoError);
      assert.equal(e.status, 401);
      assert.ok(!e.message.includes("TESTKEY"));
      return true;
    },
  );
});

test("a missing key is refused at construction", () => {
  assert.throws(() => new CoinGeckoClient({ apiKey: "" }), /no CoinGecko API key/);
});
