import * as d3 from 'd3';
import type { StockSummary } from '../context/TerminalContext.tsx';

export type ReturnBucketKey =
  | 'DEEP_LOSS'
  | 'MOD_LOSS'
  | 'MILD_LOSS'
  | 'FLAT'
  | 'MILD_GAIN'
  | 'MOD_GAIN'
  | 'STRONG_GAIN';

export interface ReturnBucketDefinition {
  key: ReturnBucketKey;
  label: string;
  shortLabel: string;
  polarity: 'neg' | 'neutral' | 'pos';
  minInclusive: number | null;
  maxExclusive: number | null;
}

export const IDX_RETURN_BUCKETS: ReturnBucketDefinition[] = [
  {
    key: 'DEEP_LOSS',
    label: 'Turun > 3%',
    shortLabel: '< -3%',
    polarity: 'neg',
    minInclusive: null,
    maxExclusive: -3,
  },
  {
    key: 'MOD_LOSS',
    label: '-3% s/d -1.5%',
    shortLabel: '-3..-1.5%',
    polarity: 'neg',
    minInclusive: -3,
    maxExclusive: -1.5,
  },
  {
    key: 'MILD_LOSS',
    label: '-1.5% s/d -0.25%',
    shortLabel: '-1.5..-0.25%',
    polarity: 'neg',
    minInclusive: -1.5,
    maxExclusive: -0.25,
  },
  {
    key: 'FLAT',
    label: '-0.25% s/d +0.25%',
    shortLabel: '±0.25%',
    polarity: 'neutral',
    minInclusive: -0.25,
    maxExclusive: 0.25,
  },
  {
    key: 'MILD_GAIN',
    label: '+0.25% s/d +1.5%',
    shortLabel: '+0.25..+1.5%',
    polarity: 'pos',
    minInclusive: 0.25,
    maxExclusive: 1.5,
  },
  {
    key: 'MOD_GAIN',
    label: '+1.5% s/d +3%',
    shortLabel: '+1.5..+3%',
    polarity: 'pos',
    minInclusive: 1.5,
    maxExclusive: 3,
  },
  {
    key: 'STRONG_GAIN',
    label: 'Naik >= 3%',
    shortLabel: '>= +3%',
    polarity: 'pos',
    minInclusive: 3,
    maxExclusive: null,
  },
];

export interface SectorBucketStockItem {
  symbol: string;
  name: string;
  close: number;
  changePct: number;
  marketCap: number;
  tradingValue: number;
}

export interface SectorDistributionCell {
  sectorCode: string;
  sectorName: string;
  bucketKey: ReturnBucketKey;
  bucketLabel: string;
  polarity: 'neg' | 'neutral' | 'pos';
  count: number;
  sharePct: number;
  stocks: SectorBucketStockItem[];
}

export interface SectorPerformanceRow {
  sectorCode: string;
  sectorName: string;
  stockCount: number;
  gainers: number;
  unchanged: number;
  losers: number;
  breadthRatio: number; // 0..1 advancing share
  avgChangePct: number;
  weightedChangePct: number;
  totalMarketCap: number;
  totalTradingValue: number;
  topGainer: SectorBucketStockItem | null;
  topLoser: SectorBucketStockItem | null;
  cells: SectorDistributionCell[];
}

export type SectorSortKey = 'weightedChangePct' | 'avgChangePct' | 'totalMarketCap' | 'breadthRatio';

export interface SectorDistributionMatrix {
  sectors: SectorPerformanceRow[];
  buckets: ReturnBucketDefinition[];
  totalStocks: number;
  totalGainers: number;
  totalUnchanged: number;
  totalLosers: number;
  overallWeightedChangePct: number;
  bucketTotals: Record<ReturnBucketKey, number>;
}

export function classifyReturnBucket(changePct: number): ReturnBucketKey {
  const v = Number.isFinite(changePct) ? changePct : 0;
  if (v < -3) return 'DEEP_LOSS';
  if (v < -1.5) return 'MOD_LOSS';
  if (v < -0.25) return 'MILD_LOSS';
  if (v < 0.25) return 'FLAT';
  if (v < 1.5) return 'MILD_GAIN';
  if (v < 3) return 'MOD_GAIN';
  return 'STRONG_GAIN';
}

export function buildSectorDistributionMatrix(
  stocks: StockSummary[],
  sortBy: SectorSortKey = 'weightedChangePct'
): SectorDistributionMatrix {
  const bySector = new Map<string, { sectorCode: string; sectorName: string; items: SectorBucketStockItem[] }>();

  const bucketTotals: Record<ReturnBucketKey, number> = {
    DEEP_LOSS: 0,
    MOD_LOSS: 0,
    MILD_LOSS: 0,
    FLAT: 0,
    MILD_GAIN: 0,
    MOD_GAIN: 0,
    STRONG_GAIN: 0,
  };

  let totalGainers = 0;
  let totalUnchanged = 0;
  let totalLosers = 0;
  let globalMcap = 0;
  let globalWeightedSum = 0;

  for (const s of stocks) {
    const changePct = Number.isFinite(s.changePct) ? s.changePct : 0;
    const mcap = s.marketCap && s.marketCap > 0 ? s.marketCap : Math.max(s.close * 1_000_000, 1);
    const tval = s.tradingValue && s.tradingValue > 0 ? s.tradingValue : 0;

    if (changePct > 0.005) totalGainers++;
    else if (changePct < -0.005) totalLosers++;
    else totalUnchanged++;

    globalMcap += mcap;
    globalWeightedSum += changePct * mcap;

    const bKey = classifyReturnBucket(changePct);
    bucketTotals[bKey]++;

    const grp = bySector.get(s.sectorName) ?? {
      sectorCode: s.sectorCode,
      sectorName: s.sectorName,
      items: [],
    };
    grp.items.push({
      symbol: s.symbol,
      name: s.name,
      close: s.close,
      changePct,
      marketCap: mcap,
      tradingValue: tval,
    });
    bySector.set(s.sectorName, grp);
  }

  const rows: SectorPerformanceRow[] = Array.from(bySector.values()).map((grp) => {
    const stockCount = grp.items.length;
    const totalMarketCap = grp.items.reduce((sum, i) => sum + i.marketCap, 0);
    const totalTradingValue = grp.items.reduce((sum, i) => sum + i.tradingValue, 0);
    const avgChangePct =
      stockCount > 0 ? grp.items.reduce((sum, i) => sum + i.changePct, 0) / stockCount : 0;
    const weightedChangePct =
      totalMarketCap > 0
        ? grp.items.reduce((sum, i) => sum + i.changePct * i.marketCap, 0) / totalMarketCap
        : avgChangePct;

    const gainers = grp.items.filter((i) => i.changePct > 0.005).length;
    const losers = grp.items.filter((i) => i.changePct < -0.005).length;
    const unchanged = stockCount - gainers - losers;
    const breadthRatio = stockCount > 0 ? gainers / stockCount : 0;

    const sortedItems = [...grp.items].sort((a, b) => b.changePct - a.changePct);
    const topGainer = sortedItems[0] ?? null;
    const topLoser = sortedItems[sortedItems.length - 1] ?? null;

    const bucketMap = new Map<ReturnBucketKey, SectorBucketStockItem[]>();
    for (const def of IDX_RETURN_BUCKETS) bucketMap.set(def.key, []);
    for (const item of grp.items) {
      const k = classifyReturnBucket(item.changePct);
      bucketMap.get(k)!.push(item);
    }

    const cells: SectorDistributionCell[] = IDX_RETURN_BUCKETS.map((def) => {
      const bucketStocks = (bucketMap.get(def.key) ?? []).sort((a, b) => b.marketCap - a.marketCap);
      return {
        sectorCode: grp.sectorCode,
        sectorName: grp.sectorName,
        bucketKey: def.key,
        bucketLabel: def.label,
        polarity: def.polarity,
        count: bucketStocks.length,
        sharePct: stockCount > 0 ? (bucketStocks.length / stockCount) * 100 : 0,
        stocks: bucketStocks,
      };
    });

    return {
      sectorCode: grp.sectorCode,
      sectorName: grp.sectorName,
      stockCount,
      gainers,
      unchanged,
      losers,
      breadthRatio,
      avgChangePct: Number(avgChangePct.toFixed(2)),
      weightedChangePct: Number(weightedChangePct.toFixed(2)),
      totalMarketCap,
      totalTradingValue,
      topGainer,
      topLoser,
      cells,
    };
  });

  rows.sort((a, b) => {
    if (sortBy === 'avgChangePct') return b.avgChangePct - a.avgChangePct;
    if (sortBy === 'totalMarketCap') return b.totalMarketCap - a.totalMarketCap;
    if (sortBy === 'breadthRatio') return b.breadthRatio - a.breadthRatio || b.weightedChangePct - a.weightedChangePct;
    return b.weightedChangePct - a.weightedChangePct;
  });

  return {
    sectors: rows,
    buckets: IDX_RETURN_BUCKETS,
    totalStocks: stocks.length,
    totalGainers,
    totalUnchanged,
    totalLosers,
    overallWeightedChangePct: globalMcap > 0 ? Number((globalWeightedSum / globalMcap).toFixed(2)) : 0,
    bucketTotals,
  };
}

export function getDistributionCellPalette(
  polarity: 'neg' | 'neutral' | 'pos',
  sharePct: number,
  count: number,
  isDark: boolean
): {
  fill: string;
  stroke: string;
  textPrimary: string;
  textSecondary: string;
} {
  if (count === 0) {
    return isDark
      ? {
          fill: '#0E1929',
          stroke: '#1B2D44',
          textPrimary: '#475970',
          textSecondary: '#475970',
        }
      : {
          fill: '#F8FAFC',
          stroke: '#E2E8F0',
          textPrimary: '#94A3B8',
          textSecondary: '#94A3B8',
        };
  }

  const intensity = Math.max(0.22, Math.min(1, sharePct / 100));

  if (polarity === 'neutral') {
    const scale = d3
      .scaleLinear<string>()
      .domain([0.2, 1])
      .range(isDark ? ['#223247', '#354B66'] : ['#E2E8F0', '#94A3B8'])
      .clamp(true);
    return {
      fill: scale(intensity),
      stroke: isDark ? '#324863' : '#CBD5E1',
      textPrimary: isDark ? '#E8EEF5' : '#17263A',
      textSecondary: isDark ? '#B2C1D4' : '#475569',
    };
  }

  if (polarity === 'neg') {
    const scale = d3
      .scaleLinear<string>()
      .domain([0.2, 0.55, 1])
      .range(isDark ? ['#4F232F', '#9E2A3B', '#C93647'] : ['#FADBD8', '#E25B67', '#B42318'])
      .clamp(true);
    const fill = scale(intensity);
    const useDarkInk = !isDark && intensity < 0.45;
    return {
      fill,
      stroke: isDark ? '#6D2C3A' : '#E5989F',
      textPrimary: useDarkInk ? '#7F1D1D' : '#FFFFFF',
      textSecondary: useDarkInk ? '#991B1B' : 'rgba(255,255,255,0.88)',
    };
  }

  const scale = d3
    .scaleLinear<string>()
    .domain([0.2, 0.55, 1])
    .range(isDark ? ['#15473E', '#137A5E', '#0F9F77'] : ['#D1FAE5', '#1C9C77', '#0D7557'])
    .clamp(true);
  const fill = scale(intensity);
  const useDarkInk = !isDark && intensity < 0.45;
  return {
    fill,
    stroke: isDark ? '#1D6B59' : '#6EE7B7',
    textPrimary: useDarkInk ? '#064E3B' : '#FFFFFF',
    textSecondary: useDarkInk ? '#065F46' : 'rgba(255,255,255,0.88)',
  };
}
