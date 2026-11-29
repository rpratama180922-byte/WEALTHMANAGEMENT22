export interface PricePoint {
  date: string;
  close: number;
}

export type VolatilityLookback = '3M' | '6M' | '1Y' | 'ALL';

export type VolatilityProfileTier =
  | 'Rendah / Defensif'
  | 'Moderat / Seimbang'
  | 'Tinggi / Agresif'
  | 'Ekstrem / Spekulatif'
  | 'Data Terbatas';

export type VolatilityTrend = 'Meningkat' | 'Stabil' | 'Mereda' | '—';

export interface RollingVolatilityPoint {
  date: string;
  vol30d: number | null;
  vol90d: number | null;
  ihsgVol30d: number | null;
}

export interface VolatilityProfileAssessment {
  tier: VolatilityProfileTier;
  tone: 'positive' | 'info' | 'warning' | 'negative';
  trend: VolatilityTrend;
  guidance: string;
  exceedsLimit: boolean;
}

export interface RollingVolatilityResult {
  series: RollingVolatilityPoint[];
  latestVol30d: number | null;
  latestVol90d: number | null;
  avgVol30d: number | null;
  peakVol30d: number | null;
  peakVol30dDate: string | null;
  spread30vs90: number | null;
  observations: number;
  profile: VolatilityProfileAssessment;
}

export interface HoldingVolatilitySummary {
  symbol: string;
  name: string;
  sectorName: string;
  weightPct: number;
  latestVol30d: number | null;
  latestVol90d: number | null;
  peakVol30d: number | null;
  spread30vs90: number | null;
  observations: number;
  profile: VolatilityProfileAssessment;
}

const TRADING_DAYS_PER_YEAR = 252;

function sanitizeChronologicalPrices(prices: PricePoint[]): PricePoint[] {
  const deduped = new Map<string, number>();
  for (const p of prices) {
    if (!p?.date || !Number.isFinite(p.close) || p.close <= 0) continue;
    deduped.set(p.date, p.close);
  }
  return Array.from(deduped.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, close]) => ({ date, close }));
}

export function computeSampleStdDev(values: number[]): number {
  const n = values.length;
  if (n < 2) return 0;
  const mean = values.reduce((s, v) => s + v, 0) / n;
  let sq = 0;
  for (let i = 0; i < n; i++) {
    const diff = values[i] - mean;
    sq += diff * diff;
  }
  return Math.sqrt(sq / (n - 1));
}

export function computeDailyReturnSeries(prices: PricePoint[]): Array<{ date: string; ret: number }> {
  const clean = sanitizeChronologicalPrices(prices);
  const returns: Array<{ date: string; ret: number }> = [];
  for (let i = 1; i < clean.length; i++) {
    const prev = clean[i - 1].close;
    const cur = clean[i].close;
    if (prev > 0 && cur > 0) {
      returns.push({
        date: clean[i].date,
        ret: cur / prev - 1,
      });
    }
  }
  return returns;
}

export function computeRollingAnnualizedVol(
  returns: Array<{ date: string; ret: number }>,
  windowSize: number,
  tradingDays = TRADING_DAYS_PER_YEAR
): Map<string, number> {
  const result = new Map<string, number>();
  if (windowSize < 2 || returns.length < windowSize) return result;
  const annFactor = Math.sqrt(tradingDays) * 100;

  for (let i = windowSize - 1; i < returns.length; i++) {
    const slice = returns.slice(i - windowSize + 1, i + 1).map((r) => r.ret);
    const volPct = computeSampleStdDev(slice) * annFactor;
    result.set(returns[i].date, Number(volPct.toFixed(2)));
  }
  return result;
}

export function classifyVolatilityProfile(
  vol30d: number | null,
  vol90d: number | null,
  maxLimitPct?: number
): VolatilityProfileAssessment {
  const refVol = vol30d ?? vol90d;
  if (refVol === null || !Number.isFinite(refVol)) {
    return {
      tier: 'Data Terbatas',
      tone: 'info',
      trend: '—',
      guidance: 'Butuh minimal 30 hari bursa untuk membaca profil volatilitas historis.',
      exceedsLimit: false,
    };
  }

  let trend: VolatilityTrend = 'Stabil';
  if (vol30d !== null && vol90d !== null && vol90d > 0.01) {
    const ratio = vol30d / vol90d;
    if (ratio >= 1.15) trend = 'Meningkat';
    else if (ratio <= 0.85) trend = 'Mereda';
  }

  const exceedsLimit =
    maxLimitPct !== undefined && Number.isFinite(maxLimitPct) && maxLimitPct > 0 ? refVol > maxLimitPct : false;

  let tier: VolatilityProfileTier;
  let tone: VolatilityProfileAssessment['tone'];
  let guidance: string;

  if (refVol < 18) {
    tier = 'Rendah / Defensif';
    tone = 'positive';
    guidance =
      trend === 'Meningkat'
        ? 'Fluktuasi masih tergolong rendah dan defensif, meski gejolak jangka pendek mulai naik.'
        : 'Pergerakan harga relatif tenang dan stabil—cocok sebagai jangkar defensif portfolio.';
  } else if (refVol < 28) {
    tier = 'Moderat / Seimbang';
    tone = 'info';
    guidance =
      trend === 'Meningkat'
        ? 'Volatilitas berada di zona moderat dengan momentum jangka pendek yang sedikit memanas.'
        : 'Ayunan harga harian masih seimbang untuk saham inti BEI dengan profil risk-reward wajar.';
  } else if (refVol < 40) {
    tier = 'Tinggi / Agresif';
    tone = 'warning';
    guidance =
      trend === 'Mereda'
        ? 'Volatilitas historis masih tinggi, namun tekanan jangka pendek 30 hari mulai mereda.'
        : 'Fluktuasi harga cukup agresif—pertimbangkan ukuran posisi (position sizing) & batas stop-loss.';
  } else {
    tier = 'Ekstrem / Spekulatif';
    tone = 'negative';
    guidance =
      'Ayunan harga sangat tinggi. Batasi eksposur bobot agar drawdown tidak mengganggu ketahanan portfolio.';
  }

  if (exceedsLimit) {
    guidance = `Melewati batas nyaman (${maxLimitPct?.toFixed(0)}%). ${guidance}`;
  }

  return {
    tier,
    tone,
    trend,
    guidance,
    exceedsLimit,
  };
}

export function filterSeriesByLookback(
  series: RollingVolatilityPoint[],
  lookback: VolatilityLookback
): RollingVolatilityPoint[] {
  if (lookback === 'ALL' || series.length === 0) return series;
  const bars = lookback === '3M' ? 63 : lookback === '6M' ? 126 : 252;
  if (series.length <= bars) return series;
  return series.slice(series.length - bars);
}

export function computeRollingVolatilityFromReturns(
  returns: Array<{ date: string; ret: number }>,
  benchmarkPrices: PricePoint[] = [],
  maxLimitPct?: number,
  tradingDays = TRADING_DAYS_PER_YEAR
): RollingVolatilityResult {
  const vol30Map = computeRollingAnnualizedVol(returns, 30, tradingDays);
  const vol90Map = computeRollingAnnualizedVol(returns, 90, tradingDays);
  const benchReturns = computeDailyReturnSeries(benchmarkPrices);
  const benchVol30Map = computeRollingAnnualizedVol(benchReturns, 30, tradingDays);

  const series: RollingVolatilityPoint[] = [];
  let sumVol30 = 0;
  let countVol30 = 0;
  let peakVol30d: number | null = null;
  let peakVol30dDate: string | null = null;

  for (const r of returns) {
    const v30 = vol30Map.get(r.date) ?? null;
    const v90 = vol90Map.get(r.date) ?? null;
    if (v30 === null && v90 === null) continue;

    if (v30 !== null) {
      sumVol30 += v30;
      countVol30++;
      if (peakVol30d === null || v30 > peakVol30d) {
        peakVol30d = v30;
        peakVol30dDate = r.date;
      }
    }

    series.push({
      date: r.date,
      vol30d: v30,
      vol90d: v90,
      ihsgVol30d: benchVol30Map.get(r.date) ?? null,
    });
  }

  const latestPoint = series[series.length - 1] ?? null;
  const latestVol30d = latestPoint?.vol30d ?? null;
  const latestVol90d = latestPoint?.vol90d ?? null;
  const avgVol30d = countVol30 > 0 ? Number((sumVol30 / countVol30).toFixed(2)) : null;
  const spread30vs90 =
    latestVol30d !== null && latestVol90d !== null
      ? Number((latestVol30d - latestVol90d).toFixed(2))
      : null;

  return {
    series,
    latestVol30d,
    latestVol90d,
    avgVol30d,
    peakVol30d,
    peakVol30dDate,
    spread30vs90,
    observations: returns.length,
    profile: classifyVolatilityProfile(latestVol30d, latestVol90d, maxLimitPct),
  };
}

export function computeRollingVolatilityAnalysis(
  prices: PricePoint[],
  benchmarkPrices: PricePoint[] = [],
  maxLimitPct?: number,
  tradingDays = TRADING_DAYS_PER_YEAR
): RollingVolatilityResult {
  const returns = computeDailyReturnSeries(prices);
  return computeRollingVolatilityFromReturns(returns, benchmarkPrices, maxLimitPct, tradingDays);
}

export function buildHoldingsVolatilitySummaries(
  holdings: Array<{ symbol: string; assetName: string; sectorName: string; weightPct: number | null }>,
  stockHistories: Record<string, PricePoint[]>,
  maxLimitPct?: number
): HoldingVolatilitySummary[] {
  return holdings.map((h) => {
    const prices = stockHistories[h.symbol] ?? [];
    const res = computeRollingVolatilityAnalysis(prices, [], maxLimitPct);
    return {
      symbol: h.symbol,
      name: h.assetName || h.symbol,
      sectorName: h.sectorName || 'Lainnya',
      weightPct: h.weightPct ?? 0,
      latestVol30d: res.latestVol30d,
      latestVol90d: res.latestVol90d,
      peakVol30d: res.peakVol30d,
      spread30vs90: res.spread30vs90,
      observations: res.observations,
      profile: res.profile,
    };
  });
}
