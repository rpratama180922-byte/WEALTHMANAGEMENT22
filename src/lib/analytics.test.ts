import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAlignedPortfolioAnalysis,
  buildFactorScatterDataset,
  computeMarketBreadthSnapshot,
  computePortfolioAttribution,
  simulatePortfolioMacroStress,
} from './analytics.ts';
import type { ReconciledHolding } from './finance.ts';
import type { StockSummary } from '../context/TerminalContext.tsx';

function makeStock(
  partial: Partial<StockSummary> & Pick<StockSummary, 'symbol' | 'sectorName' | 'sectorCode'>
): StockSummary {
  return {
    id: partial.symbol,
    yahooSymbol: `${partial.symbol}.JK`,
    name: partial.name ?? `${partial.symbol} Tbk`,
    board: 'MAIN',
    listingDate: '2000-01-01',
    listingStatus: 'ACTIVE',
    isSyariah: false,
    indicesMembership: ['LQ45'],
    industryName: 'Umum',
    sharesOutstanding: 1_000_000_000,
    close: partial.close ?? 5000,
    prevClose: 5000,
    changePct: partial.changePct ?? 0,
    volume: partial.volume ?? 10_000_000,
    tradingValue: partial.tradingValue ?? 50_000_000_000,
    marketCap: partial.marketCap ?? 50_000_000_000_000,
    priceDate: '2026-11-25',
    sourceProvider: 'YAHOO_IDX',
    high52w: 6000,
    low52w: 4000,
    beta1y: 1.0,
    ratios: {
      asOfDate: '2026-09-30',
      per: 12,
      pbv: 2,
      peg: 1.1,
      evEbitda: 8,
      roePct: 18,
      roaPct: 8,
      roicPct: 14,
      der: 0.4,
      currentRatio: 1.8,
      grossMarginPct: 40,
      operatingMarginPct: 25,
      netMarginPct: 18,
      revenueGrowthPct: 10,
      epsGrowthPct: 12,
      netIncomeGrowthPct: 12,
      dividendYieldPct: 4.5,
      payoutRatioPct: 50,
      eps: 400,
      bvps: 2500,
      freeCashFlow: 5_000_000_000_000,
    },
    technicals: {
      rsi14: 55,
      sma20: 5000,
      sma50: 4900,
      sma200: 4700,
      macd: 12,
      macdSignal: 8,
      goldenCross: true,
      deathCross: false,
      volumeBreakout: false,
      momentum20dPct: 4.2,
    },
    ...partial,
  };
}

test('buildAlignedPortfolioAnalysis computes aligned active spread, rolling 20d risk, and monthly returns', () => {
  const ihsgBars = Array.from({ length: 30 }, (_, i) => ({
    date: `2026-10-${String(i + 1).padStart(2, '0')}`,
    close: 7000 + i * 15,
  }));
  const holdingMap = {
    BBCA: ihsgBars.map((b, i) => ({
      date: b.date,
      close: 9000 + i * 45 + (i % 2 === 0 ? 30 : -15),
    })),
  };
  const holdings: ReconciledHolding[] = [
    {
      symbol: 'BBCA',
      assetName: 'PT Bank Central Asia Tbk',
      sectorName: 'Keuangan',
      units: 5000,
      lots: 50,
      avgCost: 9000,
      costBasisTotal: 45_000_000,
      marketPrice: 10305,
      marketValue: 51_525_000,
      unrealizedPnl: 6_525_000,
      unrealizedPnlPct: 14.5,
      realizedPnl: 0,
      dividendReceived: 1_000_000,
      yieldOnCostPct: 2.22,
      weightPct: 100,
      fifoLots: [],
    },
  ];

  const analysis = buildAlignedPortfolioAnalysis(ihsgBars, holdingMap, holdings, 'ALL');
  assert.equal(analysis.series.length, 30);
  assert.ok(analysis.series[29].portfolioIdx > analysis.series[29].ihsgIdx);
  assert.ok(analysis.series[29].activeSpreadPct > 0);
  assert.ok(analysis.series[25].rollingVol20dPct !== null);
  assert.equal(analysis.monthlyReturns.length, 1);
  assert.ok(analysis.risk.observations === 29);
});

test('computePortfolioAttribution & simulatePortfolioMacroStress calculate exact IDR deltas', () => {
  const stocks = [
    makeStock({
      symbol: 'BBCA',
      sectorCode: 'IDXFIN',
      sectorName: 'Keuangan',
      close: 10000,
      changePct: 2.0,
      beta1y: 1.0,
    }),
    makeStock({
      symbol: 'ADRO',
      sectorCode: 'IDXENERGY',
      sectorName: 'Energi',
      close: 3000,
      changePct: -1.0,
      beta1y: 1.2,
    }),
  ];

  const holdings: ReconciledHolding[] = [
    {
      symbol: 'BBCA',
      assetName: 'BCA',
      sectorName: 'Keuangan',
      units: 5000,
      lots: 50,
      avgCost: 9000,
      costBasisTotal: 45_000_000,
      marketPrice: 10000,
      marketValue: 50_000_000,
      unrealizedPnl: 5_000_000,
      unrealizedPnlPct: 11.11,
      realizedPnl: 0,
      dividendReceived: 0,
      yieldOnCostPct: null,
      weightPct: 50,
      fifoLots: [],
    },
    {
      symbol: 'ADRO',
      assetName: 'Adaro',
      sectorName: 'Energi',
      units: 10000,
      lots: 100,
      avgCost: 3000,
      costBasisTotal: 30_000_000,
      marketPrice: 3000,
      marketValue: 30_000_000,
      unrealizedPnl: 0,
      unrealizedPnlPct: 0,
      realizedPnl: 0,
      dividendReceived: 0,
      yieldOnCostPct: null,
      weightPct: 30,
      fifoLots: [],
    },
  ];

  const attr = computePortfolioAttribution(holdings, stocks, 100_000_000);
  assert.equal(attr.length, 2);
  assert.equal(attr[0].symbol, 'BBCA');
  assert.equal(attr[0].contributionBps, 500);

  const sim = simulatePortfolioMacroStress(attr, 20_000_000, -10, 0);
  assert.equal(sim.currentTotalValue, 100_000_000);
  // BBCA: -10% * 1.0 = -5M; ADRO: -10% * 1.2 = -3.6M => total equity delta = -8.6M
  assert.ok(Math.abs(sim.equityDeltaIdr - -8_600_000) < 1);
  assert.ok(sim.postShockCashPct > 20);
});

test('buildFactorScatterDataset & computeMarketBreadthSnapshot aggregate IDX universe accurately', () => {
  const universe: StockSummary[] = [
    makeStock({
      symbol: 'BBCA',
      sectorCode: 'IDXFIN',
      sectorName: 'Keuangan',
      marketCap: 700_000_000_000_000,
      changePct: 1.5,
      isSyariah: false,
      indicesMembership: ['LQ45', 'IDX30'],
    }),
    makeStock({
      symbol: 'TLKM',
      sectorCode: 'IDXINFRA',
      sectorName: 'Infrastruktur',
      marketCap: 200_000_000_000_000,
      changePct: -2.0,
      isSyariah: true,
      indicesMembership: ['LQ45', 'IDX30'],
      technicals: {
        rsi14: 25,
        sma20: 2800,
        sma50: 3000,
        sma200: 3200,
        macd: -10,
        macdSignal: -5,
        goldenCross: false,
        deathCross: true,
        volumeBreakout: true,
        momentum20dPct: -5.4,
      },
    }),
  ];

  const scatterAll = buildFactorScatterDataset(universe, 'VALUATION_QUALITY', 'ALL', 'ALL');
  assert.equal(scatterAll.points.length, 2);
  assert.equal(scatterAll.xLabel, 'PER (x)');

  const scatterSyariah = buildFactorScatterDataset(universe, 'RISK_MOMENTUM', 'SYARIAH', 'ALL');
  assert.equal(scatterSyariah.points.length, 1);
  assert.equal(scatterSyariah.points[0].symbol, 'TLKM');

  const breadth = computeMarketBreadthSnapshot(universe);
  assert.equal(breadth.advancers, 1);
  assert.equal(breadth.decliners, 1);
  assert.equal(breadth.goldenCrossCount, 1);
  assert.equal(breadth.volumeBreakoutCount, 1);
  assert.equal(breadth.rsiOversoldCount, 1);
  assert.equal(breadth.sectors.length, 2);
});
