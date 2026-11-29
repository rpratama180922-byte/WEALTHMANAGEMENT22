import { useEffect, useState } from 'react';
import type { MarketOverview, StockSummary } from '../context/TerminalContext.tsx';

export type ChartRangeKey = '1D' | '1W' | '1M' | '3M' | '6M' | '1Y' | '5Y' | 'ALL';

export const CHART_RANGE_OPTIONS: Array<{ value: ChartRangeKey; label: string }> = [
  { value: '1D', label: '1D' },
  { value: '1W', label: '1W' },
  { value: '1M', label: '1M' },
  { value: '3M', label: '3M' },
  { value: '6M', label: '6M' },
  { value: '1Y', label: '1Y' },
  { value: '5Y', label: '5Y' },
  { value: 'ALL', label: 'ALL' },
];

/**
 * Slices ordered date-indexed bars to the requested terminal timeframe window
 * anchored to the latest bar's trading date. Returns slice startIndex alongside items
 * so indicator overlay arrays stay aligned 1-to-1.
 */
export function sliceBarsByRange<T extends { date: string }>(
  bars: T[],
  range: ChartRangeKey
): { bars: T[]; startIndex: number } {
  if (bars.length === 0 || range === 'ALL') {
    return { bars, startIndex: 0 };
  }

  const total = bars.length;
  if (range === '1D') {
    const count = Math.min(total, 2);
    const startIndex = Math.max(0, total - count);
    return { bars: bars.slice(startIndex), startIndex };
  }
  if (range === '1W') {
    const count = Math.min(total, 5);
    const startIndex = Math.max(0, total - count);
    return { bars: bars.slice(startIndex), startIndex };
  }

  const latestStr = bars[total - 1]?.date;
  const latestMs = Date.parse(`${latestStr}T00:00:00Z`);
  if (!Number.isFinite(latestMs)) {
    return { bars, startIndex: 0 };
  }

  const cutoff = new Date(latestMs);
  if (range === '1M') cutoff.setUTCMonth(cutoff.getUTCMonth() - 1);
  else if (range === '3M') cutoff.setUTCMonth(cutoff.getUTCMonth() - 3);
  else if (range === '6M') cutoff.setUTCMonth(cutoff.getUTCMonth() - 6);
  else if (range === '1Y') cutoff.setUTCFullYear(cutoff.getUTCFullYear() - 1);
  else if (range === '5Y') cutoff.setUTCFullYear(cutoff.getUTCFullYear() - 5);

  const cutoffIso = cutoff.toISOString().slice(0, 10);
  let idx = bars.findIndex((b) => b.date >= cutoffIso);
  if (idx === -1) idx = 0;
  // Ensure at least 2 bars remain whenever input has >= 2 bars
  if (total >= 2 && total - idx < 2) {
    idx = total - 2;
  }
  return { bars: bars.slice(idx), startIndex: idx };
}

/**
 * Computes cumulative Volume Weighted Average Price (VWAP) over an OHLCV slice:
 * VWAP_t = sum_{i<=t}(TypicalPrice_i * Volume_i) / sum_{i<=t}(Volume_i)
 */
export function computeVWAP(
  bars: Array<{ high: number; low: number; close: number; volume?: number }>
): Array<number | null> {
  let cumPV = 0;
  let cumV = 0;
  return bars.map((b) => {
    const vol = b.volume ?? 0;
    const tp = (b.high + b.low + b.close) / 3;
    if (vol > 0 && Number.isFinite(tp)) {
      cumPV += tp * vol;
      cumV += vol;
      return cumV > 0 ? Number((cumPV / cumV).toFixed(2)) : null;
    }
    return cumV > 0 ? Number((cumPV / cumV).toFixed(2)) : null;
  });
}

export function getAdaptiveChartHeight(
  desktopHeight: number,
  isMobile: boolean,
  explicitMobileHeight?: number
): number {
  if (!isMobile) return desktopHeight;
  if (typeof explicitMobileHeight === 'number' && explicitMobileHeight > 0) {
    return explicitMobileHeight;
  }
  if (desktopHeight >= 320) {
    return Math.min(270, Math.max(230, Math.round(desktopHeight * 0.72)));
  }
  return Math.min(220, Math.max(175, Math.round(desktopHeight * 0.82)));
}

export interface MarketStripSnapshot {
  ihsgClose: number | null;
  ihsgChangePct: number | null;
  totalVolume: number;
  totalTradingValue: number;
  totalMarketCap: number;
  advancers: number;
  decliners: number;
  unchanged: number;
  marketStatusLabel: 'BEI Buka' | 'Jeda Siang' | 'Pra-Buka' | 'Pasar Tutup';
  isMarketOpen: boolean;
  latestDate: string;
}

/**
 * Computes live IDX market ticker bar stats strictly from loaded backend market data
 * and current Asia/Jakarta (WIB) trading session clock.
 */
export function computeMarketStripSnapshot(
  overview: MarketOverview | null,
  stocks: StockSummary[],
  now: Date = new Date()
): MarketStripSnapshot {
  const ihsg = overview?.indices.find((i) => i.symbol === '^JKSE') ?? overview?.indices[0] ?? null;

  let totalVolume = 0;
  let totalTradingValue = 0;
  let totalMarketCap = 0;
  let advancers = 0;
  let decliners = 0;
  let unchanged = 0;

  for (const s of stocks) {
    totalVolume += Number.isFinite(s.volume) ? s.volume : 0;
    totalTradingValue += Number.isFinite(s.tradingValue) ? s.tradingValue : 0;
    totalMarketCap += Number.isFinite(s.marketCap ?? 0) ? (s.marketCap ?? 0) : 0;
    if (s.changePct > 0.0001) advancers++;
    else if (s.changePct < -0.0001) decliners++;
    else unchanged++;
  }

  const wibParts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Jakarta',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);

  const weekday = wibParts.find((p) => p.type === 'weekday')?.value ?? '';
  const hour = Number(wibParts.find((p) => p.type === 'hour')?.value ?? '0');
  const minute = Number(wibParts.find((p) => p.type === 'minute')?.value ?? '0');
  const hhmm = hour * 100 + minute;

  const isWeekend = weekday === 'Sat' || weekday === 'Sun';
  let marketStatusLabel: MarketStripSnapshot['marketStatusLabel'] = 'Pasar Tutup';
  let isMarketOpen = false;

  if (!isWeekend) {
    if (hhmm >= 845 && hhmm < 900) {
      marketStatusLabel = 'Pra-Buka';
    } else if ((hhmm >= 900 && hhmm < 1200) || (hhmm >= 1330 && hhmm <= 1600)) {
      marketStatusLabel = 'BEI Buka';
      isMarketOpen = true;
    } else if (hhmm >= 1200 && hhmm < 1330) {
      marketStatusLabel = 'Jeda Siang';
    }
  }

  return {
    ihsgClose: ihsg ? ihsg.close : null,
    ihsgChangePct: ihsg ? ihsg.changePct : null,
    totalVolume,
    totalTradingValue,
    totalMarketCap,
    advancers,
    decliners,
    unchanged,
    marketStatusLabel,
    isMarketOpen,
    latestDate: overview?.freshness?.latestDate ?? ihsg?.priceDate ?? '—',
  };
}

export function formatCompactVolume(val: number): string {
  if (!Number.isFinite(val) || val <= 0) return '—';
  if (val >= 1e9) return `${(val / 1e9).toFixed(2)}B`;
  if (val >= 1e6) return `${(val / 1e6).toFixed(1)}M`;
  if (val >= 1e3) return `${(val / 1e3).toFixed(1)}K`;
  return val.toLocaleString('id-ID');
}

export function useIsMobileViewport(breakpointPx = 768): boolean {
  const [isMobile, setIsMobile] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia(`(max-width: ${breakpointPx - 1}px)`).matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(`(max-width: ${breakpointPx - 1}px)`);
    const update = () => setIsMobile(mq.matches);
    update();
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', update);
      return () => mq.removeEventListener('change', update);
    }
    mq.addListener(update);
    return () => mq.removeListener(update);
  }, [breakpointPx]);

  return isMobile;
}

export function useDebouncedValue<T>(value: T, delayMs = 150): T {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(id);
  }, [value, delayMs]);

  return debounced;
}
