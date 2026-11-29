import * as d3 from 'd3';
import type { StockSummary } from '../context/TerminalContext.tsx';

export type HeatmapSizeMetric = 'marketCap' | 'tradingValue';

export interface HeatmapStockLeaf {
  kind: 'stock';
  symbol: string;
  name: string;
  sectorCode: string;
  sectorName: string;
  close: number;
  changePct: number;
  marketCap: number;
  tradingValue: number;
  volume: number;
  per: number | null;
  pbv: number | null;
  dividendYieldPct: number | null;
  sizeValue: number;
}

export interface HeatmapSectorGroup {
  kind: 'sector';
  sectorCode: string;
  name: string;
  totalMarketCap: number;
  totalTradingValue: number;
  weightedChangePct: number;
  gainers: number;
  losers: number;
  unchanged: number;
  children: HeatmapStockLeaf[];
}

export interface HeatmapRootData {
  kind: 'root';
  name: string;
  totalMarketCap: number;
  totalTradingValue: number;
  gainers: number;
  losers: number;
  unchanged: number;
  sectors: HeatmapSectorGroup[];
  children: HeatmapSectorGroup[];
}

export function buildHeatmapHierarchyData(
  stocks: StockSummary[],
  sizeBy: HeatmapSizeMetric = 'marketCap',
  sectorFilter = 'ALL'
): HeatmapRootData {
  const filtered =
    sectorFilter === 'ALL'
      ? stocks
      : stocks.filter((s) => s.sectorName === sectorFilter || s.sectorCode === sectorFilter);

  const bySector = new Map<
    string,
    { sectorCode: string; sectorName: string; items: HeatmapStockLeaf[] }
  >();

  let totalMarketCap = 0;
  let totalTradingValue = 0;
  let gainers = 0;
  let losers = 0;
  let unchanged = 0;

  for (const s of filtered) {
    const mcap = s.marketCap && s.marketCap > 0 ? s.marketCap : Math.max(s.close * 1_000_000, 1);
    const tval = s.tradingValue && s.tradingValue > 0 ? s.tradingValue : 0;
    const rawSize = sizeBy === 'tradingValue' ? tval : mcap;
    // Keep non-zero positive floor so halted/zero-volume stocks still appear cleanly in treemap
    const sizeValue = rawSize > 0 ? rawSize : Math.max(mcap * 0.0001, 1);

    if (s.changePct > 0.005) gainers++;
    else if (s.changePct < -0.005) losers++;
    else unchanged++;

    totalMarketCap += mcap;
    totalTradingValue += tval;

    const existing = bySector.get(s.sectorName) ?? {
      sectorCode: s.sectorCode,
      sectorName: s.sectorName,
      items: [],
    };
    existing.items.push({
      kind: 'stock',
      symbol: s.symbol,
      name: s.name,
      sectorCode: s.sectorCode,
      sectorName: s.sectorName,
      close: s.close,
      changePct: s.changePct,
      marketCap: mcap,
      tradingValue: tval,
      volume: s.volume,
      per: s.ratios?.per ?? null,
      pbv: s.ratios?.pbv ?? null,
      dividendYieldPct: s.ratios?.dividendYieldPct ?? null,
      sizeValue,
    });
    bySector.set(s.sectorName, existing);
  }

  const sectorGroups: HeatmapSectorGroup[] = Array.from(bySector.values())
    .map((grp) => {
      const secMcap = grp.items.reduce((sum, it) => sum + it.marketCap, 0);
      const secTval = grp.items.reduce((sum, it) => sum + it.tradingValue, 0);
      const weightedChangePct =
        secMcap > 0
          ? grp.items.reduce((sum, it) => sum + it.changePct * it.marketCap, 0) / secMcap
          : 0;
      return {
        kind: 'sector' as const,
        sectorCode: grp.sectorCode,
        name: grp.sectorName,
        totalMarketCap: secMcap,
        totalTradingValue: secTval,
        weightedChangePct,
        gainers: grp.items.filter((i) => i.changePct > 0.005).length,
        losers: grp.items.filter((i) => i.changePct < -0.005).length,
        unchanged: grp.items.filter((i) => Math.abs(i.changePct) <= 0.005).length,
        children: [...grp.items].sort((a, b) => b.sizeValue - a.sizeValue),
      };
    })
    .sort((a, b) => {
      const aSum = a.children.reduce((s, c) => s + c.sizeValue, 0);
      const bSum = b.children.reduce((s, c) => s + c.sizeValue, 0);
      return bSum - aSum;
    });

  return {
    kind: 'root',
    name: 'IDX',
    totalMarketCap,
    totalTradingValue,
    gainers,
    losers,
    unchanged,
    sectors: sectorGroups,
    children: sectorGroups,
  };
}

export function getHeatmapTilePalette(changePct: number, isDark: boolean): {
  fill: string;
  textPrimary: string;
  textSecondary: string;
  stroke: string;
} {
  const clamped = Math.max(-4, Math.min(4, Number.isFinite(changePct) ? changePct : 0));

  if (Math.abs(clamped) < 0.05) {
    return isDark
      ? {
          fill: '#243449',
          textPrimary: '#E8EEF5',
          textSecondary: '#B2C1D4',
          stroke: '#0F1B2C',
        }
      : {
          fill: '#E2E8F0',
          textPrimary: '#17263A',
          textSecondary: '#475569',
          stroke: '#FFFFFF',
        };
  }

  const negScale = d3
    .scaleLinear<string>()
    .domain([-4, -1.5, -0.05])
    .range(isDark ? ['#9B1C2E', '#C93B47', '#4D2B37'] : ['#B42318', '#D9434E', '#F3D0D4'])
    .clamp(true);

  const posScale = d3
    .scaleLinear<string>()
    .domain([0.05, 1.5, 4])
    .range(isDark ? ['#1B4B44', '#168567', '#0F6A52'] : ['#CFEFE5', '#1C9C77', '#0D7557'])
    .clamp(true);

  const fill = clamped < 0 ? negScale(clamped) : posScale(clamped);

  if (isDark) {
    return {
      fill,
      textPrimary: '#FFFFFF',
      textSecondary: 'rgba(255, 255, 255, 0.85)',
      stroke: '#0F1B2C',
    };
  }

  // In light mode, very mild changes (|pct| < 0.8) have pastel backgrounds so dark ink ensures >= 4.5:1 contrast
  const useDarkText = Math.abs(clamped) < 0.85;
  return {
    fill,
    textPrimary: useDarkText ? '#17263A' : '#FFFFFF',
    textSecondary: useDarkText ? '#334155' : 'rgba(255, 255, 255, 0.9)',
    stroke: '#FFFFFF',
  };
}
