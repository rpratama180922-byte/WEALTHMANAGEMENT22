import type { PortfolioRecord, StockSummary } from '../context/TerminalContext.tsx';

export type MarketCapTierKey = 'MEGA_CAP' | 'LARGE_CAP' | 'MID_CAP' | 'SMALL_CAP' | 'CASH';
export type DividendYieldTierKey = 'HIGH_YIELD' | 'MODERATE_YIELD' | 'LOW_YIELD' | 'NON_DIVIDEND' | 'CASH';

export interface XRayHoldingItem {
  symbol: string;
  assetName: string;
  sectorName: string;
  marketValue: number;
  equityWeightPct: number;
  portfolioWeightPct: number;
  marketCapIdr: number | null;
  marketCapTier: MarketCapTierKey;
  marketCapTierLabel: string;
  dividendYieldPct: number | null;
  dividendYieldTier: DividendYieldTierKey;
  dividendYieldTierLabel: string;
  estimatedAnnualDividendIdr: number;
  dailyChangePct: number;
  unrealizedPnl: number;
  unrealizedPnlPct: number;
}

export interface XRayDimensionBucket<K extends string = string> {
  key: K;
  label: string;
  valueIdr: number;
  weightPct: number;
  count: number;
  weightedYieldPct: number | null;
  weightedChangePct: number;
  holdings: XRayHoldingItem[];
}

export interface PortfolioXRayAnalysis {
  portfolioId: string;
  portfolioName: string;
  includeCash: boolean;
  equityValue: number;
  cashBalance: number;
  totalValue: number;
  basisTotalValue: number;
  activeHoldingsCount: number;
  weightedDividendYieldPct: number;
  estimatedAnnualDividendIdr: number;
  weightedMarketCapIdr: number;
  topHoldingSymbol: string | null;
  topHoldingWeightPct: number;
  herfindahlIndex: number;
  diversificationLabel: 'Terdiversifikasi Baik' | 'Cukup Terkonsentrasi' | 'Terkonsentrasi Tinggi' | 'Belum Ada Posisi';
  holdings: XRayHoldingItem[];
  sectors: XRayDimensionBucket[];
  marketCapTiers: XRayDimensionBucket<MarketCapTierKey>[];
  dividendYieldTiers: XRayDimensionBucket<DividendYieldTierKey>[];
}

export const MARKET_CAP_TIER_LABELS: Record<MarketCapTierKey, string> = {
  MEGA_CAP: 'Mega Cap (> Rp 100 T)',
  LARGE_CAP: 'Large Cap (Rp 20–100 T)',
  MID_CAP: 'Mid Cap (Rp 5–20 T)',
  SMALL_CAP: 'Small Cap (< Rp 5 T)',
  CASH: 'Kas RDN',
};

export const DIVIDEND_YIELD_TIER_LABELS: Record<DividendYieldTierKey, string> = {
  HIGH_YIELD: 'High Yield (>= 5%)',
  MODERATE_YIELD: 'Moderat (2.5–<5%)',
  LOW_YIELD: 'Rendah (>0–<2.5%)',
  NON_DIVIDEND: 'Non-Dividen (0%)',
  CASH: 'Kas RDN',
};

const TRILLION = 1_000_000_000_000;

export function classifyMarketCapTier(marketCapIdr: number | null | undefined): MarketCapTierKey {
  if (marketCapIdr === null || marketCapIdr === undefined || !Number.isFinite(marketCapIdr) || marketCapIdr <= 0) {
    return 'SMALL_CAP';
  }
  if (marketCapIdr >= 100 * TRILLION) return 'MEGA_CAP';
  if (marketCapIdr >= 20 * TRILLION) return 'LARGE_CAP';
  if (marketCapIdr >= 5 * TRILLION) return 'MID_CAP';
  return 'SMALL_CAP';
}

export function classifyDividendYieldTier(dividendYieldPct: number | null | undefined): DividendYieldTierKey {
  if (dividendYieldPct === null || dividendYieldPct === undefined || !Number.isFinite(dividendYieldPct) || dividendYieldPct <= 0) {
    return 'NON_DIVIDEND';
  }
  if (dividendYieldPct >= 5) return 'HIGH_YIELD';
  if (dividendYieldPct >= 2.5) return 'MODERATE_YIELD';
  return 'LOW_YIELD';
}

export function buildPortfolioXRay(
  portfolio: PortfolioRecord,
  stocks: StockSummary[],
  includeCash = false
): PortfolioXRayAnalysis {
  const stockMap = new Map<string, StockSummary>();
  for (const s of stocks) {
    stockMap.set(s.symbol.toUpperCase(), s);
  }

  const activeHoldings = (portfolio.summary.holdings ?? []).filter((h) => h.units > 0);
  const rawItems = activeHoldings.map((h) => {
    const st = stockMap.get(h.symbol.toUpperCase());
    const price = h.marketPrice ?? st?.close ?? h.avgCost;
    const marketValue = h.marketValue ?? h.units * price;
    const marketCapIdr = st?.marketCap ?? null;
    const divYield =
      st?.ratios?.dividendYieldPct !== undefined && st.ratios.dividendYieldPct !== null
        ? st.ratios.dividendYieldPct
        : h.yieldOnCostPct ?? null;

    const capTier = classifyMarketCapTier(marketCapIdr);
    const yieldTier = classifyDividendYieldTier(divYield);
    const estAnnualDiv = divYield && divYield > 0 ? marketValue * (divYield / 100) : 0;

    return {
      symbol: h.symbol,
      assetName: h.assetName || st?.name || h.symbol,
      sectorName: h.sectorName || st?.sectorName || 'Lainnya',
      marketValue,
      marketCapIdr,
      marketCapTier: capTier,
      marketCapTierLabel: MARKET_CAP_TIER_LABELS[capTier],
      dividendYieldPct: divYield,
      dividendYieldTier: yieldTier,
      dividendYieldTierLabel: DIVIDEND_YIELD_TIER_LABELS[yieldTier],
      estimatedAnnualDividendIdr: estAnnualDiv,
      dailyChangePct: st?.changePct ?? 0,
      unrealizedPnl: h.unrealizedPnl ?? 0,
      unrealizedPnlPct: h.unrealizedPnlPct ?? 0,
    };
  });

  const equityValue = rawItems.reduce((sum, i) => sum + i.marketValue, 0);
  const cashBalance = Math.max(0, portfolio.summary.cashBalance ?? 0);
  const totalValue = equityValue + cashBalance;
  const basisTotalValue = includeCash ? totalValue : equityValue;

  const holdings: XRayHoldingItem[] = rawItems
    .map((item) => ({
      ...item,
      equityWeightPct: equityValue > 0 ? (item.marketValue / equityValue) * 100 : 0,
      portfolioWeightPct: totalValue > 0 ? (item.marketValue / totalValue) * 100 : 0,
    }))
    .sort((a, b) => b.marketValue - a.marketValue);

  const estimatedAnnualDividendIdr = holdings.reduce((s, h) => s + h.estimatedAnnualDividendIdr, 0);
  const weightedDividendYieldPct =
    equityValue > 0 ? (estimatedAnnualDividendIdr / equityValue) * 100 : 0;

  let mcapWeightedSum = 0;
  let mcapWeightBase = 0;
  for (const h of holdings) {
    if (h.marketCapIdr && h.marketCapIdr > 0) {
      mcapWeightedSum += h.marketCapIdr * h.marketValue;
      mcapWeightBase += h.marketValue;
    }
  }
  const weightedMarketCapIdr = mcapWeightBase > 0 ? mcapWeightedSum / mcapWeightBase : 0;

  const topHolding = holdings[0] ?? null;
  const topHoldingSymbol = topHolding?.symbol ?? null;
  const topHoldingWeightPct = topHolding
    ? includeCash
      ? topHolding.portfolioWeightPct
      : topHolding.equityWeightPct
    : 0;

  // Herfindahl-Hirschman Index (0..10000) across equity holdings
  const herfindahlIndex = Math.round(
    holdings.reduce((sum, h) => sum + h.equityWeightPct * h.equityWeightPct, 0)
  );
  const diversificationLabel: PortfolioXRayAnalysis['diversificationLabel'] =
    holdings.length === 0
      ? 'Belum Ada Posisi'
      : herfindahlIndex <= 1800
        ? 'Terdiversifikasi Baik'
        : herfindahlIndex <= 3000
          ? 'Cukup Terkonsentrasi'
          : 'Terkonsentrasi Tinggi';

  // 1. Sector aggregation
  const sectorMap = new Map<string, XRayHoldingItem[]>();
  for (const h of holdings) {
    const arr = sectorMap.get(h.sectorName) ?? [];
    arr.push(h);
    sectorMap.set(h.sectorName, arr);
  }
  const sectors: XRayDimensionBucket[] = Array.from(sectorMap.entries()).map(([sectorName, list]) => {
    const val = list.reduce((s, x) => s + x.marketValue, 0);
    const annDiv = list.reduce((s, x) => s + x.estimatedAnnualDividendIdr, 0);
    const wChg = val > 0 ? list.reduce((s, x) => s + x.dailyChangePct * x.marketValue, 0) / val : 0;
    return {
      key: sectorName,
      label: sectorName,
      valueIdr: val,
      weightPct: basisTotalValue > 0 ? Number(((val / basisTotalValue) * 100).toFixed(2)) : 0,
      count: list.length,
      weightedYieldPct: val > 0 ? Number(((annDiv / val) * 100).toFixed(2)) : null,
      weightedChangePct: Number(wChg.toFixed(2)),
      holdings: list,
    };
  });
  if (includeCash && cashBalance > 0) {
    sectors.push({
      key: 'Kas RDN',
      label: 'Kas RDN',
      valueIdr: cashBalance,
      weightPct: basisTotalValue > 0 ? Number(((cashBalance / basisTotalValue) * 100).toFixed(2)) : 0,
      count: 0,
      weightedYieldPct: null,
      weightedChangePct: 0,
      holdings: [],
    });
  }
  sectors.sort((a, b) => b.valueIdr - a.valueIdr);

  // 2. Market Cap Tier aggregation (preserving canonical order)
  const capOrder: MarketCapTierKey[] = includeCash && cashBalance > 0
    ? ['MEGA_CAP', 'LARGE_CAP', 'MID_CAP', 'SMALL_CAP', 'CASH']
    : ['MEGA_CAP', 'LARGE_CAP', 'MID_CAP', 'SMALL_CAP'];

  const marketCapTiers: XRayDimensionBucket<MarketCapTierKey>[] = capOrder.map((tierKey) => {
    if (tierKey === 'CASH') {
      return {
        key: 'CASH',
        label: MARKET_CAP_TIER_LABELS.CASH,
        valueIdr: cashBalance,
        weightPct: basisTotalValue > 0 ? Number(((cashBalance / basisTotalValue) * 100).toFixed(2)) : 0,
        count: 0,
        weightedYieldPct: null,
        weightedChangePct: 0,
        holdings: [],
      };
    }
    const list = holdings.filter((h) => h.marketCapTier === tierKey);
    const val = list.reduce((s, x) => s + x.marketValue, 0);
    const annDiv = list.reduce((s, x) => s + x.estimatedAnnualDividendIdr, 0);
    const wChg = val > 0 ? list.reduce((s, x) => s + x.dailyChangePct * x.marketValue, 0) / val : 0;
    return {
      key: tierKey,
      label: MARKET_CAP_TIER_LABELS[tierKey],
      valueIdr: val,
      weightPct: basisTotalValue > 0 ? Number(((val / basisTotalValue) * 100).toFixed(2)) : 0,
      count: list.length,
      weightedYieldPct: val > 0 ? Number(((annDiv / val) * 100).toFixed(2)) : null,
      weightedChangePct: Number(wChg.toFixed(2)),
      holdings: list,
    };
  });

  // 3. Dividend Yield Tier aggregation (preserving canonical order)
  const yieldOrder: DividendYieldTierKey[] = includeCash && cashBalance > 0
    ? ['HIGH_YIELD', 'MODERATE_YIELD', 'LOW_YIELD', 'NON_DIVIDEND', 'CASH']
    : ['HIGH_YIELD', 'MODERATE_YIELD', 'LOW_YIELD', 'NON_DIVIDEND'];

  const dividendYieldTiers: XRayDimensionBucket<DividendYieldTierKey>[] = yieldOrder.map((tierKey) => {
    if (tierKey === 'CASH') {
      return {
        key: 'CASH',
        label: DIVIDEND_YIELD_TIER_LABELS.CASH,
        valueIdr: cashBalance,
        weightPct: basisTotalValue > 0 ? Number(((cashBalance / basisTotalValue) * 100).toFixed(2)) : 0,
        count: 0,
        weightedYieldPct: null,
        weightedChangePct: 0,
        holdings: [],
      };
    }
    const list = holdings.filter((h) => h.dividendYieldTier === tierKey);
    const val = list.reduce((s, x) => s + x.marketValue, 0);
    const annDiv = list.reduce((s, x) => s + x.estimatedAnnualDividendIdr, 0);
    const wChg = val > 0 ? list.reduce((s, x) => s + x.dailyChangePct * x.marketValue, 0) / val : 0;
    return {
      key: tierKey,
      label: DIVIDEND_YIELD_TIER_LABELS[tierKey],
      valueIdr: val,
      weightPct: basisTotalValue > 0 ? Number(((val / basisTotalValue) * 100).toFixed(2)) : 0,
      count: list.length,
      weightedYieldPct: val > 0 ? Number(((annDiv / val) * 100).toFixed(2)) : null,
      weightedChangePct: Number(wChg.toFixed(2)),
      holdings: list,
    };
  });

  return {
    portfolioId: portfolio.id,
    portfolioName: portfolio.name,
    includeCash,
    equityValue,
    cashBalance,
    totalValue,
    basisTotalValue,
    activeHoldingsCount: holdings.length,
    weightedDividendYieldPct: Number(weightedDividendYieldPct.toFixed(2)),
    estimatedAnnualDividendIdr: Math.round(estimatedAnnualDividendIdr),
    weightedMarketCapIdr,
    topHoldingSymbol,
    topHoldingWeightPct: Number(topHoldingWeightPct.toFixed(2)),
    herfindahlIndex,
    diversificationLabel,
    holdings,
    sectors,
    marketCapTiers,
    dividendYieldTiers,
  };
}
