export type ProviderCapability =
  | 'UNIVERSE'
  | 'DAILY_OHLCV'
  | 'INDICES'
  | 'DIVIDENDS'
  | 'CORPORATE_ACTIONS'
  | 'FUNDAMENTALS'
  | 'PROFILES'
  | 'MACRO_FX';

export interface NormalizedPriceBar {
  symbol: string;
  priceDate: string; // YYYY-MM-DD
  open: number;
  high: number;
  low: number;
  close: number;
  adjClose: number;
  volume: number;
  tradingValue: number;
  sourceProvider: string;
}

export interface NormalizedDividendEvent {
  symbol: string;
  fiscalYear: number;
  dividendType: 'INTERIM' | 'FINAL' | 'SPECIAL';
  dps: number;
  cumDate: string | null;
  exDate: string;
  recordingDate: string | null;
  paymentDate: string | null;
  sourceProvider: string;
}

export interface ProviderQuoteMeta {
  regularMarketPrice?: number;
  previousClose?: number;
  regularMarketTime?: number;
  regularMarketDayHigh?: number;
  regularMarketDayLow?: number;
  regularMarketVolume?: number;
}

export interface ProviderFetchResult<T> {
  ok: boolean;
  providerCode: string;
  data: T[];
  fetchedAt: string;
  meta?: ProviderQuoteMeta;
  error?: string;
}

export interface MarketDataProvider {
  readonly code: string;
  readonly name: string;
  readonly priority: number;
  readonly capabilities: ProviderCapability[];
  checkHealth(): Promise<{ healthy: boolean; latencyMs: number; message: string }>;
  fetchDailyPrices(symbol: string, yahooSymbol: string, range?: string): Promise<ProviderFetchResult<NormalizedPriceBar>>;
}

export interface ValidationIssue {
  symbol: string;
  priceDate?: string;
  issueType: 'MISSING_VALUE' | 'DUPLICATE' | 'INVALID_PRICE' | 'INVALID_VOLUME' | 'OUTLIER' | 'STALE_DATA' | 'INVALID_TIMESTAMP';
  severity: 'INFO' | 'WARNING' | 'CRITICAL';
  description: string;
}

export interface ValidationOutcome {
  validBars: NormalizedPriceBar[];
  issues: ValidationIssue[];
  rejectedCount: number;
}
