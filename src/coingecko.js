// CoinGecko Pro API client (plain REST, fetch-based, no SDK).
//
// Endpoint shapes verified live on 5 Dec 2026 against the hackathon's
// Analyst key (see the smoke test in the build notes):
//   GET /ping                                                   -> { gecko_says }
//   GET /onchain/networks/{n}/tokens/{addr}                     -> data.attributes { price_usd, fdv_usd, total_supply, total_reserve_in_usd, volume_usd, market_cap_usd, ... }
//   GET /onchain/networks/{n}/tokens/{addr}/info                -> data.attributes { mint_authority: "yes"|"no", freeze_authority, is_honeypot, gt_score, holders: { count, distribution_percentage: { top_10, ... } }, developer_holding_percentage, ... }
//   GET /onchain/networks/{n}/tokens/{addr}/top_holders         -> data.attributes.holders: [{ rank, address, label, amount, percentage, value }]
//   GET /onchain/networks/{n}/tokens/{addr}/pools               -> data: [{ attributes: { address, reserve_in_usd, volume_usd: { h24 }, transactions: { h24: { buys, sells, unique_traders } }, pool_created_at } }]
//   GET /onchain/networks/{n}/pools/{pool}/ohlcv/day            -> data.attributes.ohlcv_list: [[ts, o, h, l, c, v], ...] newest first
//
// The API key travels only in the x-cg-pro-api-key header. It is never put
// in a URL, an error message, or a log line.

export class CoinGeckoError extends Error {
  constructor(message, { status = null, path = null } = {}) {
    super(message);
    this.name = "CoinGeckoError";
    this.status = status;
    this.path = path;
  }
}

const PRO_BASE = "https://pro-api.coingecko.com/api/v3";

export class CoinGeckoClient {
  /**
   * @param {object} opts
   * @param {string} opts.apiKey  Pro API key (from config.resolveCoingeckoKey).
   * @param {string} [opts.baseUrl]
   * @param {Function} [opts.fetchImpl]  Injectable for tests.
   * @param {number} [opts.timeoutMs]
   */
  constructor({ apiKey, baseUrl = PRO_BASE, fetchImpl = fetch, timeoutMs = 20000 } = {}) {
    if (!apiKey) throw new CoinGeckoError("no CoinGecko API key configured");
    this.apiKey = apiKey;
    this.baseUrl = baseUrl.replace(/\/$/, "");
    this.fetchImpl = fetchImpl;
    this.timeoutMs = timeoutMs;
  }

  async get(path) {
    let res;
    try {
      res = await this.fetchImpl(this.baseUrl + path, {
        headers: { "x-cg-pro-api-key": this.apiKey, accept: "application/json" },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (e) {
      throw new CoinGeckoError(`CoinGecko request failed (${e.name})`, { path });
    }
    if (!res.ok) {
      // Deliberately no response body in the error: keep errors safe to log.
      throw new CoinGeckoError(`CoinGecko HTTP ${res.status}`, { status: res.status, path });
    }
    return res.json();
  }

  async ping() {
    const body = await this.get("/ping");
    return body?.gecko_says || "";
  }

  /** Core token figures: price, supply, FDV, total reserve, 24h volume. */
  async tokenData(network, address) {
    const body = await this.get(`/onchain/networks/${network}/tokens/${address}`);
    return body?.data?.attributes || null;
  }

  /** Security + identity info: authorities, honeypot flag, gt_score, holder distribution. */
  async tokenInfo(network, address) {
    const body = await this.get(`/onchain/networks/${network}/tokens/${address}/info`);
    return body?.data?.attributes || null;
  }

  /** Top holder accounts: [{ rank, address, label, amount, percentage, value }]. */
  async topHolders(network, address) {
    const body = await this.get(`/onchain/networks/${network}/tokens/${address}/top_holders`);
    return body?.data?.attributes?.holders || null;
  }

  /** Pools for a token, largest first as CoinGecko returns them. */
  async tokenPools(network, address, page = 1) {
    const body = await this.get(`/onchain/networks/${network}/tokens/${address}/pools?page=${page}`);
    return Array.isArray(body?.data) ? body.data : null;
  }

  /** Daily OHLCV candles for a pool: [[ts, open, high, low, close, volume], ...], newest first. */
  async poolOhlcv(network, poolAddress, { limit = 30 } = {}) {
    const body = await this.get(
      `/onchain/networks/${network}/pools/${poolAddress}/ohlcv/day?aggregate=1&limit=${limit}`,
    );
    return body?.data?.attributes?.ohlcv_list || null;
  }
}
