// Fixture clients for offline work: TAILRECEIPT_MODE=mock screens these
// instead of calling CoinGecko, and the test suite drives the screener
// with them. Payload shapes mirror the real API responses probed live on
// 5 Dec 2026 (same attribute names and string-typed numbers).

function candles(closesOldestFirst) {
  // ohlcv_list arrives newest-first: [ts, open, high, low, close, volume]
  const day = 86400;
  const start = 1796256000;
  return closesOldestFirst
    .map((close, i) => {
      const open = i === 0 ? close : closesOldestFirst[i - 1];
      return [start + i * day, open, Math.max(open, close) * 1.01, Math.min(open, close) * 0.99, close, 50000 + i * 1000];
    })
    .reverse();
}

const cleanPayloads = {
  data: {
    address: "CleanFixture1111111111111111111111111111111",
    name: "Clean Fixture Token",
    symbol: "CLEAN",
    decimals: 9,
    price_usd: "1.25",
    fdv_usd: "125000000",
    total_supply: "100000000",
    total_reserve_in_usd: "2400000",
    volume_usd: { h24: "850000" },
    market_cap_usd: "125000000",
  },
  info: {
    address: "CleanFixture1111111111111111111111111111111",
    name: "Clean Fixture Token",
    symbol: "CLEAN",
    gt_score: 86.5,
    mint_authority: "no",
    freeze_authority: "no",
    is_honeypot: "no",
    developer_holding_percentage: 1.2,
    holders: {
      count: 254000,
      distribution_percentage: { top_10: "34.5", "11_20": "6.1", "21_40": "5.0", rest: "54.4" },
    },
  },
  topHolders: [
    { rank: 1, address: "LP111", label: "LP", amount: "16000000", percentage: "16.0", value: "20000000" },
    { rank: 2, address: "H2", label: null, amount: "5200000", percentage: "5.2", value: "6500000" },
    { rank: 3, address: "H3", label: null, amount: "4100000", percentage: "4.1", value: "5125000" },
    { rank: 4, address: "H4", label: null, amount: "3300000", percentage: "3.3", value: "4125000" },
    { rank: 5, address: "H5", label: null, amount: "2600000", percentage: "2.6", value: "3250000" },
  ],
  pools: [
    {
      attributes: {
        address: "CleanPool111111111111111111111111111111111",
        reserve_in_usd: "1800000",
        volume_usd: { h24: "640000" },
        transactions: { h24: { buys: 820, sells: 610, buyers: 390, sellers: 301, unique_traders: 512 } },
        pool_created_at: "2026-08-01T00:00:00Z",
      },
    },
    {
      attributes: {
        address: "CleanPool222222222222222222222222222222222",
        reserve_in_usd: "600000",
        volume_usd: { h24: "210000" },
        transactions: { h24: { buys: 300, sells: 240, buyers: 180, sellers: 150, unique_traders: 220 } },
        pool_created_at: "2026-09-01T00:00:00Z",
      },
    },
  ],
  ohlcv: candles([100, 101, 99, 102, 103, 101, 104, 105, 103, 106, 108, 107, 109, 110, 108, 111, 112, 110, 113, 114, 112, 115, 116, 114, 117, 118, 116, 119, 120, 121]),
};

const scamPayloads = {
  data: {
    address: "ScamFixture11111111111111111111111111111111",
    name: "Scam Fixture Token",
    symbol: "SCAM",
    decimals: 9,
    price_usd: "0.004",
    fdv_usd: "4000000",
    total_supply: "1000000000",
    total_reserve_in_usd: "3200",
    volume_usd: { h24: "1200" },
    market_cap_usd: "4000000",
  },
  info: {
    address: "ScamFixture11111111111111111111111111111111",
    name: "Scam Fixture Token",
    symbol: "SCAM",
    gt_score: 12.0,
    mint_authority: "yes",
    freeze_authority: "yes",
    is_honeypot: "unknown",
    developer_holding_percentage: 34.0,
    holders: {
      count: 41,
      distribution_percentage: { top_10: "82.0", "11_20": "6.0", "21_40": "4.0", rest: "8.0" },
    },
  },
  topHolders: [
    { rank: 1, address: "S1", label: null, amount: "410000000", percentage: "41.0", value: "1640000" },
    { rank: 2, address: "S2", label: null, amount: "230000000", percentage: "23.0", value: "920000" },
    { rank: 3, address: "S3", label: null, amount: "180000000", percentage: "18.0", value: "720000" },
  ],
  pools: [
    {
      attributes: {
        address: "ScamPool1111111111111111111111111111111111",
        reserve_in_usd: "3200",
        volume_usd: { h24: "1200" },
        transactions: { h24: { buys: 380, sells: 20, buyers: 3, sellers: 1, unique_traders: 3 } },
        pool_created_at: "2026-12-03T00:00:00Z",
      },
    },
  ],
  // Pump and collapse: 1 -> 6.5 -> back under 1.
  ohlcv: candles([1.0, 1.1, 2.2, 4.8, 6.5, 6.1, 3.2, 1.4, 0.9, 0.8]),
};

export class FixtureClient {
  constructor(payloads) {
    this.payloads = payloads;
  }
  async tokenData() { return this.payloads.data; }
  async tokenInfo() { return this.payloads.info; }
  async topHolders() { return this.payloads.topHolders; }
  async tokenPools() { return this.payloads.pools; }
  async poolOhlcv() { return this.payloads.ohlcv; }
}

export function fixtureClient(kind) {
  return new FixtureClient(kind === "scam" ? scamPayloads : cleanPayloads);
}

export const FIXTURE_MINTS = {
  clean: "CleanFixture1111111111111111111111111111111",
  scam: "ScamFixture11111111111111111111111111111111",
};
