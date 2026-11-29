import { DataNormalizationService, formatJakartaDate } from './validation.ts';
import type { MarketDataProvider, NormalizedPriceBar, ProviderCapability, ProviderFetchResult, ProviderQuoteMeta } from './types.ts';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

const YAHOO_HOSTS = ['query1.finance.yahoo.com', 'query2.finance.yahoo.com'] as const;
let hostCounter = 0;

export async function yahooChartFetch(pathAndQuery: string, timeoutMs = 10000): Promise<Response> {
  const startIdx = hostCounter++ % YAHOO_HOSTS.length;
  let lastRes: Response | null = null;

  for (let attempt = 0; attempt < 2; attempt++) {
    const host = YAHOO_HOSTS[(startIdx + attempt) % YAHOO_HOSTS.length];
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`https://${host}${pathAndQuery}`, {
        headers: {
          'User-Agent': BROWSER_UA,
          Accept: 'application/json,text/plain,*/*',
          'Accept-Language': 'en-US,en;q=0.9',
        },
        signal: controller.signal,
      });
      clearTimeout(timer);
      lastRes = res;
      if (res.ok || (res.status !== 429 && res.status < 500)) {
        return res;
      }
    } catch (err) {
      clearTimeout(timer);
      if (attempt === 1) throw err;
    }
    await new Promise((r) => setTimeout(r, 500 + attempt * 500));
  }

  return lastRes!;
}

export class YahooFinanceIDXProvider implements MarketDataProvider {
  readonly code = 'YAHOO_IDX';
  readonly name = 'Yahoo Finance IDX Feed (.JK)';
  readonly priority = 1;
  readonly capabilities: ProviderCapability[] = ['DAILY_OHLCV', 'INDICES'];

  async checkHealth(): Promise<{ healthy: boolean; latencyMs: number; message: string }> {
    const start = Date.now();
    try {
      const res = await yahooChartFetch('/v8/finance/chart/%5EJKSE?range=5d&interval=1d', 6000);
      const latencyMs = Date.now() - start;
      if (!res.ok) {
        return { healthy: false, latencyMs, message: `HTTP ${res.status} dari Yahoo Finance` };
      }
      return { healthy: true, latencyMs, message: 'Terhubung ke Yahoo Finance Chart API' };
    } catch (err: unknown) {
      return {
        healthy: false,
        latencyMs: Date.now() - start,
        message: err instanceof Error ? err.message : 'Gagal terhubung ke Yahoo Finance',
      };
    }
  }

  async fetchDailyPrices(
    symbol: string,
    yahooSymbol: string,
    range = '2y'
  ): Promise<ProviderFetchResult<NormalizedPriceBar>> {
    const fetchedAt = new Date().toISOString();
    try {
      const path = `/v8/finance/chart/${encodeURIComponent(yahooSymbol)}?range=${encodeURIComponent(range)}&interval=1d`;
      const res = await yahooChartFetch(path, 10000);

      if (!res.ok) {
        return {
          ok: false,
          providerCode: this.code,
          data: [],
          fetchedAt,
          error: `Provider HTTP ${res.status} untuk ${yahooSymbol}`,
        };
      }

      const json = (await res.json()) as {
        chart?: {
          result?: Array<{
            meta?: {
              regularMarketPrice?: number;
              previousClose?: number;
              chartPreviousClose?: number;
              regularMarketTime?: number;
              regularMarketDayHigh?: number;
              regularMarketDayLow?: number;
              regularMarketVolume?: number;
            };
            timestamp?: number[];
            indicators?: {
              quote?: Array<{
                open?: Array<number | null>;
                high?: Array<number | null>;
                low?: Array<number | null>;
                close?: Array<number | null>;
                volume?: Array<number | null>;
              }>;
              adjclose?: Array<{ adjclose?: Array<number | null> }>;
            };
          }>;
          error?: { description?: string } | null;
        };
      };

      const chartResult = json.chart?.result?.[0];
      if (!chartResult || !chartResult.timestamp || !chartResult.indicators?.quote?.[0]) {
        return {
          ok: false,
          providerCode: this.code,
          data: [],
          fetchedAt,
          error: json.chart?.error?.description || `Payload kosong untuk ${yahooSymbol}`,
        };
      }

      const ts = chartResult.timestamp;
      const q = chartResult.indicators.quote[0];
      const adj = chartResult.indicators.adjclose?.[0]?.adjclose ?? [];
      const rawBars: NormalizedPriceBar[] = [];

      for (let i = 0; i < ts.length; i++) {
        const bar = DataNormalizationService.normalizeBar({
          symbol,
          timestampSec: ts[i],
          open: q.open?.[i] ?? null,
          high: q.high?.[i] ?? null,
          low: q.low?.[i] ?? null,
          close: q.close?.[i] ?? null,
          adjClose: adj[i] ?? q.close?.[i] ?? null,
          volume: q.volume?.[i] ?? 0,
          sourceProvider: this.code,
        });
        if (bar) rawBars.push(bar);
      }

      const rawMeta = chartResult.meta;
      const meta: ProviderQuoteMeta | undefined = rawMeta
        ? {
            regularMarketPrice: rawMeta.regularMarketPrice,
            previousClose: rawMeta.previousClose ?? rawMeta.chartPreviousClose,
            regularMarketTime: rawMeta.regularMarketTime,
            regularMarketDayHigh: rawMeta.regularMarketDayHigh,
            regularMarketDayLow: rawMeta.regularMarketDayLow,
            regularMarketVolume: rawMeta.regularMarketVolume,
          }
        : undefined;

      // Deduplicate by priceDate before applying live regularMarketPrice metadata (keep latest occurrence per date)
      const byDate = new Map<string, NormalizedPriceBar>();
      for (const b of rawBars) byDate.set(b.priceDate, b);
      const bars = DataNormalizationService.applyRealtimeMetaToBars(
        Array.from(byDate.values()).sort((a, b) => a.priceDate.localeCompare(b.priceDate)),
        symbol,
        meta,
        this.code
      );

      return { ok: true, providerCode: this.code, data: bars, fetchedAt, meta };
    } catch (err: unknown) {
      return {
        ok: false,
        providerCode: this.code,
        data: [],
        fetchedAt,
        error: err instanceof Error ? err.message : 'Timeout atau kesalahan jaringan',
      };
    }
  }
}

export class IDXOfficialReferenceProvider implements MarketDataProvider {
  readonly code = 'IDX_REFERENCE';
  readonly name = 'IDX/BEI Master Reference & Fundamental Registry';
  readonly priority = 2;
  readonly capabilities: ProviderCapability[] = [
    'UNIVERSE',
    'INDICES',
    'DIVIDENDS',
    'CORPORATE_ACTIONS',
    'FUNDAMENTALS',
    'PROFILES',
  ];

  async checkHealth(): Promise<{ healthy: boolean; latencyMs: number; message: string }> {
    return { healthy: true, latencyMs: 4, message: 'Katalog master emiten BEI tersedia secara lokal' };
  }

  async fetchDailyPrices(symbol: string): Promise<ProviderFetchResult<NormalizedPriceBar>> {
    return {
      ok: false,
      providerCode: this.code,
      data: [],
      fetchedAt: new Date().toISOString(),
      error: `IDX_REFERENCE hanya menyediakan master data & fundamental untuk ${symbol}; gunakan YAHOO_IDX untuk harga OHLCV harian.`,
    };
  }
}

export class FundamentalDataProvider {
  readonly code = 'IDX_DISCLOSURE_FEED';
  readonly name = 'BEI Keterbukaan Informasi & Laporan Keuangan';
  readonly capabilities: ProviderCapability[] = ['FUNDAMENTALS', 'DIVIDENDS', 'CORPORATE_ACTIONS', 'PROFILES'];
}

export class EconomicDataProvider {
  readonly code = 'BI_MACRO_FEED';
  readonly name = 'Bank Indonesia Kurs & Indikator Makro';
  readonly capabilities: ProviderCapability[] = ['MACRO_FX'];

  async fetchUsdIdrRate(): Promise<{ ok: boolean; rate: number | null; date: string; source: string; error?: string }> {
    try {
      const res = await yahooChartFetch('/v8/finance/chart/USDIDR=X?range=5d&interval=1d', 7000);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as {
        chart?: {
          result?: Array<{
            meta?: { regularMarketPrice?: number; regularMarketTime?: number };
            timestamp?: number[];
            indicators?: { quote?: Array<{ close?: Array<number | null> }> };
          }>;
        };
      };
      const result = json.chart?.result?.[0];
      const metaPrice = result?.meta?.regularMarketPrice;
      const metaTime = result?.meta?.regularMarketTime;
      const closes = result?.indicators?.quote?.[0]?.close ?? [];
      const valid = closes.filter((v): v is number => v !== null && Number.isFinite(v));
      const latestClose = metaPrice && Number.isFinite(metaPrice) && metaPrice > 0 ? metaPrice : valid[valid.length - 1];
      if (!latestClose || !Number.isFinite(latestClose)) throw new Error('Data kurs kosong');

      const ts = result?.timestamp ?? [];
      const dateSec = metaTime && Number.isFinite(metaTime) ? metaTime : ts[ts.length - 1];
      const rateDate = dateSec ? formatJakartaDate(new Date(dateSec * 1000)) : formatJakartaDate(new Date());

      return {
        ok: true,
        rate: Number(latestClose.toFixed(2)),
        date: rateDate,
        source: 'YAHOO_FX',
      };
    } catch (err: unknown) {
      return {
        ok: false,
        rate: null,
        date: formatJakartaDate(new Date()),
        source: 'BI_MACRO_FEED',
        error: err instanceof Error ? err.message : 'Gagal mengambil kurs USD/IDR',
      };
    }
  }
}
