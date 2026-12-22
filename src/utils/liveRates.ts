import type { LiveRateResult } from '../types/journal';

const RATE_CACHE_KEY = 'usdt_inr_rate_cache_v1';

async function fetchJsonWithTimeout(url: string, timeoutMs = 5000): Promise<unknown> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.json();
  } finally {
    window.clearTimeout(timer);
  }
}

export function readCachedLiveRate(): LiveRateResult | null {
  try {
    const raw = window.localStorage.getItem(RATE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LiveRateResult;
    if (
      parsed &&
      Number.isFinite(parsed.rate) &&
      parsed.rate > 10 &&
      parsed.rate < 500 &&
      typeof parsed.source === 'string' &&
      typeof parsed.fetchedAt === 'string'
    ) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function writeCachedLiveRate(result: LiveRateResult): void {
  try {
    window.localStorage.setItem(RATE_CACHE_KEY, JSON.stringify(result));
  } catch {
    // Ignore storage issues
  }
}

/**
 * Fetches live USDT/INR rate from 4 CORS-enabled, zero-key public endpoints with cache-busting:
 * 1) CoinGecko (direct Tether/INR spot price)
 * 2) Coinbase (USDT/INR exchange rate)
 * 3) Currency-API jsDelivr CDN (no rate limits, works reliably in Android WebViews/APKs)
 * 4) ExchangeRate-API (USD/INR fallback)
 */
export async function fetchLiveUsdtInrRate(): Promise<LiveRateResult> {
  const ts = Date.now();
  const errors: string[] = [];

  const providers: Array<{ name: string; url: string; extract: (d: unknown) => number }> = [
    {
      name: 'Coinbase',
      url: `https://api.coinbase.com/v2/exchange-rates?currency=USDT&_=${ts}`,
      extract: (d) => Number((d as { data?: { rates?: { INR?: string } } })?.data?.rates?.INR),
    },
    {
      name: 'Currency API',
      url: `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usdt.json?_=${ts}`,
      extract: (d) => Number((d as { usdt?: { inr?: number } })?.usdt?.inr),
    },
    {
      name: 'Currency API CF',
      url: `https://latest.currency-api.pages.dev/v1/currencies/usdt.json?_=${ts}`,
      extract: (d) => Number((d as { usdt?: { inr?: number } })?.usdt?.inr),
    },
    {
      name: 'ExchangeRate-API',
      url: `https://open.er-api.com/v6/latest/USD?_=${ts}`,
      extract: (d) => Number((d as { rates?: { INR?: number } })?.rates?.INR),
    },
    {
      name: 'CoinGecko',
      url: `https://api.coingecko.com/api/v3/simple/price?ids=tether&vs_currencies=inr&_=${ts}`,
      extract: (d) => Number((d as { tether?: { inr?: number } })?.tether?.inr),
    },
  ];

  for (const p of providers) {
    try {
      const data = await fetchJsonWithTimeout(p.url, 5000);
      const rate = p.extract(data);
      if (Number.isFinite(rate) && rate > 10 && rate < 500) {
        const result: LiveRateResult = {
          rate: Number(rate.toFixed(2)),
          source: p.name,
          fetchedAt: new Date().toISOString(),
        };
        writeCachedLiveRate(result);
        return result;
      }
      errors.push(`${p.name}: invalid value`);
    } catch (err) {
      errors.push(`${p.name}: ${err instanceof Error ? err.message : 'failed'}`);
    }
  }

  throw new Error(`Could not refresh live USDT/INR rate (${errors.join('; ')})`);
}
