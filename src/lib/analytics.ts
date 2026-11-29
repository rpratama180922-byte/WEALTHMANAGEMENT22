import {
  calculateCAGR,
  calculateRiskMetrics,
  type ReconciledHolding,
  type RiskMetricsResult,
} from './finance.ts';
import type { StockSummary } from '../context/TerminalContext.tsx';

export type DashboardPeriodKey =
  | '1D'
  | '1W'
  | '1M'
  | '3M'
  | '6M'
  | 'YTD'
  | '1Y'
  | '3Y'
  | '5Y'
  | 'ALL'
  | 'CUSTOM';

export type FactorPresetKey = 'VALUATION_QUALITY' | 'RISK_MOMENTUM' | 'PBV_YIELD';
export type UniverseFilterKey = 'ALL' | 'LQ45' | 'IDX30' | 'IDX80' | 'SYARIAH';

export interface AlignedPortfolioPoint {
  date: string;
  portfolioIdx: number;
  ihsgIdx: number;
  activeSpreadPct: number;
  drawdownPct: number;
  portDailyReturn: number;
  benchDailyReturn: number;
  rollingVol20dPct: number | null;
  rollingBeta20d: number | null;
}

export interface AlignedPortfolioAnalysis {
  series: AlignedPortfolioPoint[];
  risk: RiskMetricsResult;
  periodCagrPct: number | null;
  monthlyReturns: Array<{ month: string; retPct: number; benchRetPct: number }>;
  dates: string[];
}

export function buildAlignedPortfolioAnalysis(
  ihsgBars: Array<{ date: string; close: number }>,
  holdingPriceMap: Record<string, Array<{ date: string; close: number }>>,
  holdings: ReconciledHolding[],
  period: DashboardPeriodKey,
  customFrom = '2025-01-01',
  customTo = '',
  riskFreeAnnualRate = 0.06
): AlignedPortfolioAnalysis {
  const activeHoldings = holdings.filter((h) => h.units > 0 && (h.weightPct ?? 0) > 0);
  if (ihsgBars.length < 2) {
    return {
      series: [],
      risk: calculateRiskMetrics([], [], riskFreeAnnualRate),
      periodCagrPct: null,
      monthlyReturns: [],
      dates: [],
    };
  }

  const lastDateStr = ihsgBars[ihsgBars.length - 1].date;
  const lastMs = new Date(lastDateStr).getTime();
  let cutoffMs = 0;

  if (period === '1D') cutoffMs = lastMs - 2 * 86400000;
  else if (period === '1W') cutoffMs = lastMs - 7 * 86400000;
  else if (period === '1M') cutoffMs = lastMs - 30 * 86400000;
  else if (period === '3M') cutoffMs = lastMs - 90 * 86400000;
  else if (period === '6M') cutoffMs = lastMs - 180 * 86400000;
  else if (period === 'YTD') cutoffMs = new Date(`${lastDateStr.slice(0, 4)}-01-01`).getTime();
  else if (period === '1Y') cutoffMs = lastMs - 365 * 86400000;
  else if (period === '3Y') cutoffMs = lastMs - 3 * 365 * 86400000;
  else if (period === '5Y') cutoffMs = lastMs - 5 * 365 * 86400000;
  else if (period === 'CUSTOM') cutoffMs = new Date(customFrom).getTime();

  const endMs =
    period === 'CUSTOM' && customTo ? new Date(customTo).getTime() : lastMs + 86400000;

  const filteredIhsg = ihsgBars.filter((b) => {
    const t = new Date(b.date).getTime();
    return Number.isFinite(t) && t >= cutoffMs && t <= endMs;
  });

  if (filteredIhsg.length < 2) {
    return {
      series: [],
      risk: calculateRiskMetrics([], [], riskFreeAnnualRate),
      periodCagrPct: null,
      monthlyReturns: [],
      dates: [],
    };
  }

  const lookupBySym: Record<string, Map<string, number>> = {};
  for (const h of activeHoldings) {
    const m = new Map<string, number>();
    for (const p of holdingPriceMap[h.symbol] ?? []) m.set(p.date, p.close);
    lookupBySym[h.symbol] = m;
  }

  const baseIhsg = filteredIhsg[0].close > 0 ? filteredIhsg[0].close : 1;
  const basePrices: Record<string, number> = {};
  const lastKnownPrices: Record<string, number> = {};
  for (const h of activeHoldings) {
    const m = lookupBySym[h.symbol];
    const firstVal = m?.get(filteredIhsg[0].date) ?? h.marketPrice ?? h.avgCost;
    const safeBase = firstVal > 0 ? firstVal : 1;
    basePrices[h.symbol] = safeBase;
    lastKnownPrices[h.symbol] = safeBase;
  }

  const totalWeight = activeHoldings.reduce((s, h) => s + (h.weightPct ?? 0), 0) || 100;

  let peak = 100;
  const portReturns: number[] = [];
  const benchReturns: number[] = [];
  const series: AlignedPortfolioPoint[] = [];

  for (let i = 0; i < filteredIhsg.length; i++) {
    const b = filteredIhsg[i];
    const ihsgIdx = (b.close / baseIhsg) * 100;

    let portIdx = 100;
    if (activeHoldings.length > 0) {
      let weightedRatio = 0;
      for (const h of activeHoldings) {
        const w = (h.weightPct ?? 0) / totalWeight;
        const foundPx = lookupBySym[h.symbol]?.get(b.date);
        if (foundPx && foundPx > 0) {
          lastKnownPrices[h.symbol] = foundPx;
        }
        weightedRatio += w * (lastKnownPrices[h.symbol] / basePrices[h.symbol]);
      }
      portIdx = weightedRatio * 100;
    }

    if (portIdx > peak) peak = portIdx;
    const dd = peak > 0 ? ((portIdx - peak) / peak) * 100 : 0;

    let pRet = 0;
    let bRet = 0;
    if (i > 0) {
      const prev = series[i - 1];
      pRet = prev.portfolioIdx > 0 ? portIdx / prev.portfolioIdx - 1 : 0;
      bRet = prev.ihsgIdx > 0 ? ihsgIdx / prev.ihsgIdx - 1 : 0;
      portReturns.push(pRet);
      benchReturns.push(bRet);
    }

    let rollingVol20dPct: number | null = null;
    let rollingBeta20d: number | null = null;
    if (portReturns.length >= 20) {
      const pWin = portReturns.slice(-20);
      const bWin = benchReturns.slice(-20);
      const pMean = pWin.reduce((s, v) => s + v, 0) / 20;
      const bMean = bWin.reduce((s, v) => s + v, 0) / 20;
      let pVar = 0;
      let bVar = 0;
      let cov = 0;
      for (let k = 0; k < 20; k++) {
        const dp = pWin[k] - pMean;
        const db = bWin[k] - bMean;
        pVar += dp * dp;
        bVar += db * db;
        cov += dp * db;
      }
      pVar /= 19;
      bVar /= 19;
      cov /= 19;
      rollingVol20dPct = Number((Math.sqrt(pVar) * Math.sqrt(252) * 100).toFixed(2));
      rollingBeta20d = bVar > 1e-12 ? Number((cov / bVar).toFixed(2)) : null;
    }

    series.push({
      date: b.date,
      portfolioIdx: Number(portIdx.toFixed(2)),
      ihsgIdx: Number(ihsgIdx.toFixed(2)),
      activeSpreadPct: Number((portIdx - ihsgIdx).toFixed(2)),
      drawdownPct: Number(dd.toFixed(2)),
      portDailyReturn: pRet,
      benchDailyReturn: bRet,
      rollingVol20dPct,
      rollingBeta20d,
    });
  }

  const risk = calculateRiskMetrics(portReturns, benchReturns, riskFreeAnnualRate);
  const first = series[0];
  const last = series[series.length - 1];
  const years = (new Date(last.date).getTime() - new Date(first.date).getTime()) / (365 * 86400000);
  const periodCagrPct = calculateCAGR(first.portfolioIdx, last.portfolioIdx, Math.max(years, 1 / 12));

  const byMonth = new Map<
    string,
    { pStart: number; pEnd: number; bStart: number; bEnd: number }
  >();
  for (const pt of series) {
    const ym = pt.date.slice(0, 7);
    const cur = byMonth.get(ym);
    if (!cur) {
      byMonth.set(ym, {
        pStart: pt.portfolioIdx,
        pEnd: pt.portfolioIdx,
        bStart: pt.ihsgIdx,
        bEnd: pt.ihsgIdx,
      });
    } else {
      cur.pEnd = pt.portfolioIdx;
      cur.bEnd = pt.ihsgIdx;
    }
  }

  const monthlyReturns = Array.from(byMonth.entries()).map(([month, v]) => ({
    month,
    retPct: Number((v.pStart > 0 ? ((v.pEnd - v.pStart) / v.pStart) * 100 : 0).toFixed(2)),
    benchRetPct: Number((v.bStart > 0 ? ((v.bEnd - v.bStart) / v.bStart) * 100 : 0).toFixed(2)),
  }));

  return {
    series,
    risk,
    periodCagrPct,
    monthlyReturns,
    dates: series.map((s) => s.date),
  };
}

export interface PortfolioAttributionRow {
  symbol: string;
  assetName: string;
  sectorName: string;
  lots: number;
  weightPct: number;
  marketPrice: number;
  marketValue: number;
  costBasisTotal: number;
  dailyChangePct: number;
  dailyPnlIdr: number;
  unrealizedPnl: number;
  unrealizedPnlPct: number;
  contributionBps: number;
  dividendReceived: number;
  beta1y: number;
  per: number | null;
  pbv: number | null;
  roePct: number | null;
  rsi14: number | null;
}

export function computePortfolioAttribution(
  holdings: ReconciledHolding[],
  stocks: StockSummary[],
  totalValue: number
): PortfolioAttributionRow[] {
  const stockMap = new Map(stocks.map((s) => [s.symbol, s]));
  const active = holdings.filter((h) => h.units > 0 && (h.marketValue ?? 0) > 0);

  return active
    .map((h) => {
      const st = stockMap.get(h.symbol);
      const mv = h.marketValue ?? 0;
      const weightPct = totalValue > 0 ? (mv / totalValue) * 100 : h.weightPct ?? 0;
      const dailyChangePct = st?.changePct ?? 0;
      const prevMv = dailyChangePct > -99 ? mv / (1 + dailyChangePct / 100) : mv;
      const dailyPnlIdr = mv - prevMv;
      const unrealizedPnl = h.unrealizedPnl ?? 0;
      const contributionBps =
        totalValue > 0 ? Number(((unrealizedPnl / totalValue) * 10000).toFixed(1)) : 0;

      return {
        symbol: h.symbol,
        assetName: h.assetName,
        sectorName: h.sectorName,
        lots: h.lots,
        weightPct,
        marketPrice: h.marketPrice ?? st?.close ?? h.avgCost,
        marketValue: mv,
        costBasisTotal: h.costBasisTotal,
        dailyChangePct,
        dailyPnlIdr,
        unrealizedPnl,
        unrealizedPnlPct: h.unrealizedPnlPct ?? 0,
        contributionBps,
        dividendReceived: h.dividendReceived,
        beta1y: st?.beta1y ?? 1.0,
        per: st?.ratios?.per ?? null,
        pbv: st?.ratios?.pbv ?? null,
        roePct: st?.ratios?.roePct ?? null,
        rsi14: st?.technicals?.rsi14 ?? null,
      };
    })
    .sort((a, b) => b.weightPct - a.weightPct);
}

export interface StressSimulationHolding {
  symbol: string;
  sectorName: string;
  weightPct: number;
  beta: number;
  currentValue: number;
  estimatedShockPct: number;
  projectedDeltaIdr: number;
  projectedValue: number;
}

export interface PortfolioStressSimulation {
  currentTotalValue: number;
  currentEquityValue: number;
  cashBalance: number;
  projectedEquityValue: number;
  projectedTotalValue: number;
  equityDeltaIdr: number;
  portfolioDeltaPct: number;
  postShockCashPct: number;
  holdingsImpact: StressSimulationHolding[];
}

export function simulatePortfolioMacroStress(
  attributionRows: PortfolioAttributionRow[],
  cashBalance: number,
  ihsgShockPct: number,
  fxShockPct: number
): PortfolioStressSimulation {
  const currentEquityValue = attributionRows.reduce((s, r) => s + r.marketValue, 0);
  const currentTotalValue = currentEquityValue + cashBalance;

  let projectedEquityValue = 0;
  const holdingsImpact: StressSimulationHolding[] = attributionRows.map((row) => {
    const beta = Number.isFinite(row.beta1y) ? row.beta1y : 1.0;
    // Commodity/energy exporters benefit modestly from IDR depreciation while importers/rate-sensitives face pressure
    const isFxBeneficiary =
      row.sectorName === 'Energi' || row.sectorName === 'Barang Baku';
    const fxSensitivity = isFxBeneficiary ? 0.18 : -0.32;
    const rawShockPct = ihsgShockPct * beta + fxShockPct * fxSensitivity;
    const clampedShockPct = Math.max(-95, Math.min(200, rawShockPct));
    const projectedValue = row.marketValue * (1 + clampedShockPct / 100);
    const projectedDeltaIdr = projectedValue - row.marketValue;
    projectedEquityValue += projectedValue;

    return {
      symbol: row.symbol,
      sectorName: row.sectorName,
      weightPct: row.weightPct,
      beta,
      currentValue: row.marketValue,
      estimatedShockPct: clampedShockPct,
      projectedDeltaIdr,
      projectedValue,
    };
  });

  holdingsImpact.sort((a, b) => a.projectedDeltaIdr - b.projectedDeltaIdr);

  const projectedTotalValue = projectedEquityValue + cashBalance;
  const equityDeltaIdr = projectedEquityValue - currentEquityValue;
  const portfolioDeltaPct =
    currentTotalValue > 0 ? ((projectedTotalValue - currentTotalValue) / currentTotalValue) * 100 : 0;
  const postShockCashPct =
    projectedTotalValue > 0 ? (cashBalance / projectedTotalValue) * 100 : 0;

  return {
    currentTotalValue,
    currentEquityValue,
    cashBalance,
    projectedEquityValue,
    projectedTotalValue,
    equityDeltaIdr,
    portfolioDeltaPct,
    postShockCashPct,
    holdingsImpact,
  };
}

export interface FactorScatterPoint {
  symbol: string;
  name: string;
  sectorName: string;
  close: number;
  changePct: number;
  marketCap: number;
  tradingValue: number;
  x: number;
  y: number;
  per: number | null;
  pbv: number | null;
  roePct: number | null;
  beta1y: number | null;
  momentum20dPct: number | null;
  dividendYieldPct: number | null;
  rsi14: number | null;
}

export interface FactorScatterDataset {
  xLabel: string;
  yLabel: string;
  points: FactorScatterPoint[];
  medianX: number;
  medianY: number;
}

function medianOf(nums: number[]): number {
  if (nums.length === 0) return 0;
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

export function filterStocksByUniverse(
  stocks: StockSummary[],
  universe: UniverseFilterKey,
  sectorFilter: string
): StockSummary[] {
  return stocks.filter((s) => {
    if (sectorFilter !== 'ALL' && s.sectorName !== sectorFilter) return false;
    if (universe === 'ALL') return true;
    if (universe === 'SYARIAH') return s.isSyariah;
    return s.indicesMembership.includes(universe);
  });
}

export function buildFactorScatterDataset(
  stocks: StockSummary[],
  preset: FactorPresetKey,
  universe: UniverseFilterKey = 'ALL',
  sectorFilter = 'ALL'
): FactorScatterDataset {
  const filtered = filterStocksByUniverse(stocks, universe, sectorFilter);
  const points: FactorScatterPoint[] = [];

  for (const s of filtered) {
    let x: number | null = null;
    let y: number | null = null;

    if (preset === 'VALUATION_QUALITY') {
      const per = s.ratios?.per ?? null;
      const roe = s.ratios?.roePct ?? null;
      if (per !== null && per > 0 && per <= 60 && roe !== null && Number.isFinite(roe)) {
        x = Number(per.toFixed(2));
        y = Number(roe.toFixed(2));
      }
    } else if (preset === 'RISK_MOMENTUM') {
      const beta = s.beta1y;
      const mom = s.technicals?.momentum20dPct ?? null;
      if (beta !== null && Number.isFinite(beta) && mom !== null && Number.isFinite(mom)) {
        x = Number(beta.toFixed(2));
        y = Number(mom.toFixed(2));
      }
    } else if (preset === 'PBV_YIELD') {
      const pbv = s.ratios?.pbv ?? null;
      const dy = s.ratios?.dividendYieldPct ?? 0;
      if (pbv !== null && pbv > 0 && pbv <= 12 && dy !== null && Number.isFinite(dy)) {
        x = Number(pbv.toFixed(2));
        y = Number(dy.toFixed(2));
      }
    }

    if (x !== null && y !== null) {
      points.push({
        symbol: s.symbol,
        name: s.name,
        sectorName: s.sectorName,
        close: s.close,
        changePct: s.changePct,
        marketCap: s.marketCap ?? s.close * 1_000_000,
        tradingValue: s.tradingValue,
        x,
        y,
        per: s.ratios?.per ?? null,
        pbv: s.ratios?.pbv ?? null,
        roePct: s.ratios?.roePct ?? null,
        beta1y: s.beta1y,
        momentum20dPct: s.technicals?.momentum20dPct ?? null,
        dividendYieldPct: s.ratios?.dividendYieldPct ?? null,
        rsi14: s.technicals?.rsi14 ?? null,
      });
    }
  }

  const xLabel =
    preset === 'VALUATION_QUALITY'
      ? 'PER (x)'
      : preset === 'RISK_MOMENTUM'
        ? 'Beta 1Y vs IHSG'
        : 'PBV (x)';

  const yLabel =
    preset === 'VALUATION_QUALITY'
      ? 'ROE (%)'
      : preset === 'RISK_MOMENTUM'
        ? 'Momentum 20H (%)'
        : 'Dividend Yield (%)';

  return {
    xLabel,
    yLabel,
    points,
    medianX: Number(medianOf(points.map((p) => p.x)).toFixed(2)),
    medianY: Number(medianOf(points.map((p) => p.y)).toFixed(2)),
  };
}

export interface SectorAnalyticsRow {
  sectorCode: string;
  sectorName: string;
  stockCount: number;
  gainers: number;
  losers: number;
  unchanged: number;
  weightedChangePct: number;
  equalWeightChangePct: number;
  totalMarketCap: number;
  totalTradingValue: number;
  avgPer: number | null;
  avgRoePct: number | null;
  topMoverSymbol: string;
  topMoverChangePct: number;
}

export interface MarketBreadthSnapshot {
  totalStocks: number;
  advancers: number;
  decliners: number;
  unchanged: number;
  adRatio: number | null;
  goldenCrossCount: number;
  volumeBreakoutCount: number;
  rsiOverboughtCount: number;
  rsiOversoldCount: number;
  totalMarketCap: number;
  totalTradingValue: number;
  capWeightedChangePct: number;
  sectors: SectorAnalyticsRow[];
}

export function computeMarketBreadthSnapshot(stocks: StockSummary[]): MarketBreadthSnapshot {
  let advancers = 0;
  let decliners = 0;
  let unchanged = 0;
  let goldenCrossCount = 0;
  let volumeBreakoutCount = 0;
  let rsiOverboughtCount = 0;
  let rsiOversoldCount = 0;
  let totalMarketCap = 0;
  let totalTradingValue = 0;
  let weightedSum = 0;

  const bySec = new Map<string, StockSummary[]>();

  for (const s of stocks) {
    if (s.changePct > 0.005) advancers++;
    else if (s.changePct < -0.005) decliners++;
    else unchanged++;

    if (s.technicals?.goldenCross) goldenCrossCount++;
    if (s.technicals?.volumeBreakout) volumeBreakoutCount++;
    if (s.technicals?.rsi14 !== null && s.technicals?.rsi14 !== undefined) {
      if (s.technicals.rsi14 >= 70) rsiOverboughtCount++;
      else if (s.technicals.rsi14 <= 30) rsiOversoldCount++;
    }

    const mcap = s.marketCap && s.marketCap > 0 ? s.marketCap : Math.max(s.close * 1_000_000, 1);
    totalMarketCap += mcap;
    totalTradingValue += s.tradingValue ?? 0;
    weightedSum += s.changePct * mcap;

    const list = bySec.get(s.sectorName) ?? [];
    list.push(s);
    bySec.set(s.sectorName, list);
  }

  const sectors: SectorAnalyticsRow[] = Array.from(bySec.entries())
    .map(([sectorName, items]) => {
      let secMcap = 0;
      let secTval = 0;
      let secWeighted = 0;
      let secEqual = 0;
      let g = 0;
      let l = 0;
      let u = 0;
      const pers: number[] = [];
      const roes: number[] = [];
      let topMover = items[0];

      for (const item of items) {
        const mc = item.marketCap && item.marketCap > 0 ? item.marketCap : Math.max(item.close * 1_000_000, 1);
        secMcap += mc;
        secTval += item.tradingValue ?? 0;
        secWeighted += item.changePct * mc;
        secEqual += item.changePct;
        if (item.changePct > 0.005) g++;
        else if (item.changePct < -0.005) l++;
        else u++;

        if (item.ratios?.per && item.ratios.per > 0 && item.ratios.per < 100) pers.push(item.ratios.per);
        if (item.ratios?.roePct !== null && item.ratios?.roePct !== undefined) roes.push(item.ratios.roePct);
        if (Math.abs(item.changePct) > Math.abs(topMover.changePct)) topMover = item;
      }

      return {
        sectorCode: items[0].sectorCode,
        sectorName,
        stockCount: items.length,
        gainers: g,
        losers: l,
        unchanged: u,
        weightedChangePct: secMcap > 0 ? secWeighted / secMcap : 0,
        equalWeightChangePct: items.length > 0 ? secEqual / items.length : 0,
        totalMarketCap: secMcap,
        totalTradingValue: secTval,
        avgPer: pers.length > 0 ? pers.reduce((a, b) => a + b, 0) / pers.length : null,
        avgRoePct: roes.length > 0 ? roes.reduce((a, b) => a + b, 0) / roes.length : null,
        topMoverSymbol: topMover.symbol,
        topMoverChangePct: topMover.changePct,
      };
    })
    .sort((a, b) => b.weightedChangePct - a.weightedChangePct);

  return {
    totalStocks: stocks.length,
    advancers,
    decliners,
    unchanged,
    adRatio: decliners > 0 ? Number((advancers / decliners).toFixed(2)) : null,
    goldenCrossCount,
    volumeBreakoutCount,
    rsiOverboughtCount,
    rsiOversoldCount,
    totalMarketCap,
    totalTradingValue,
    capWeightedChangePct: totalMarketCap > 0 ? weightedSum / totalMarketCap : 0,
    sectors,
  };
}
