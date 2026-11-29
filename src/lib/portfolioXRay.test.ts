import test from 'node:test';
import assert from 'node:assert/strict';
import type { PortfolioRecord, StockSummary } from '../context/TerminalContext.tsx';
import {
  classifyMarketCapTier,
  classifyDividendYieldTier,
  buildPortfolioXRay,
} from './portfolioXRay.ts';

const T = 1_000_000_000_000;

function makeStock(symbol: string, sectorName: string, marketCap: number, dividendYieldPct: number): StockSummary {
  return {
    id: symbol,
    symbol,
    yahooSymbol: `${symbol}.JK`,
    name: `${symbol} Tbk`,
    board: 'Utama',
    listingDate: '2010-01-01',
    listingStatus: 'ACTIVE',
    isSyariah: true,
    indicesMembership: ['IHSG'],
    sectorCode: 'IDX',
    sectorName,
    industryName: sectorName,
    sharesOutstanding: 1_000_000,
    close: 5000,
    prevClose: 5000,
    changePct: 1.0,
    volume: 1000,
    tradingValue: 5_000_000,
    marketCap,
    priceDate: '2026-11-25',
    sourceProvider: 'YAHOO_IDX',
    high52w: 5500,
    low52w: 4500,
    beta1y: 1.0,
    ratios: {
      asOfDate: '2026-11-25',
      per: 12,
      pbv: 1.8,
      peg: null,
      evEbitda: null,
      roePct: 15,
      roaPct: 8,
      roicPct: null,
      der: 0.4,
      currentRatio: 1.5,
      grossMarginPct: 40,
      operatingMarginPct: 25,
      netMarginPct: 18,
      revenueGrowthPct: 8,
      epsGrowthPct: 10,
      netIncomeGrowthPct: 10,
      dividendYieldPct,
      payoutRatioPct: 50,
      eps: 400,
      bvps: 2700,
      freeCashFlow: null,
    },
    technicals: {
      rsi14: 52,
      sma20: 4950,
      sma50: 4900,
      sma200: 4700,
      macd: 10,
      macdSignal: 8,
      goldenCross: false,
      deathCross: false,
      volumeBreakout: false,
      momentum20dPct: 2,
    },
  };
}

test('classifyMarketCapTier and classifyDividendYieldTier classify IDX ranges accurately', () => {
  assert.equal(classifyMarketCapTier(900 * T), 'MEGA_CAP');
  assert.equal(classifyMarketCapTier(45 * T), 'LARGE_CAP');
  assert.equal(classifyMarketCapTier(12 * T), 'MID_CAP');
  assert.equal(classifyMarketCapTier(3 * T), 'SMALL_CAP');
  assert.equal(classifyMarketCapTier(null), 'SMALL_CAP');

  assert.equal(classifyDividendYieldTier(6.8), 'HIGH_YIELD');
  assert.equal(classifyDividendYieldTier(3.2), 'MODERATE_YIELD');
  assert.equal(classifyDividendYieldTier(1.4), 'LOW_YIELD');
  assert.equal(classifyDividendYieldTier(0), 'NON_DIVIDEND');
  assert.equal(classifyDividendYieldTier(null), 'NON_DIVIDEND');
});

test('buildPortfolioXRay breaks down holdings across sectors, market-cap tiers, and dividend yields with cash toggle', () => {
  const stocks: StockSummary[] = [
    makeStock('BBCA', 'Keuangan', 950 * T, 2.2),
    makeStock('PTBA', 'Energi', 32 * T, 8.0),
    makeStock('BSDE', 'Properti & Real Estat', 18 * T, 0),
  ];

  const portfolio: PortfolioRecord = {
    id: 'p1',
    name: 'Portofolio Inti',
    description: null,
    strategyType: 'CORE_VALUE',
    baseCurrency: 'IDR',
    costBasisMethod: 'AVG_COST',
    benchmarkSymbol: '^JKSE',
    isDefault: true,
    notes: null,
    accounts: [],
    transactions: [],
    targets: [],
    summary: {
      costBasisMethod: 'AVG_COST',
      cashBalance: 100_000_000,
      equityValue: 100_000_000,
      totalValue: 200_000_000,
      investedCostBasis: 95_000_000,
      realizedPnl: 0,
      unrealizedPnl: 5_000_000,
      dividendIncome: 0,
      interestIncome: 0,
      totalFeesAndTaxes: 0,
      totalReturnAmount: 5_000_000,
      totalReturnPct: 5,
      netExternalCashflow: 195_000_000,
      hasMissingPrices: false,
      holdings: [
        {
          symbol: 'BBCA',
          assetName: 'Bank Central Asia',
          sectorName: 'Keuangan',
          units: 10000,
          lots: 100,
          avgCost: 4800,
          marketPrice: 5000,
          marketValue: 50_000_000,
          costBasisTotal: 48_000_000,
          unrealizedPnl: 2_000_000,
          unrealizedPnlPct: 4.17,
          realizedPnl: 0,
          fifoLots: [],
          dividendReceived: 0,
          yieldOnCostPct: null,
          weightPct: 25,
        },
        {
          symbol: 'PTBA',
          assetName: 'Bukit Asam',
          sectorName: 'Energi',
          units: 10000,
          lots: 100,
          avgCost: 2900,
          marketPrice: 3000,
          marketValue: 30_000_000,
          costBasisTotal: 29_000_000,
          unrealizedPnl: 1_000_000,
          unrealizedPnlPct: 3.45,
          realizedPnl: 0,
          fifoLots: [],
          dividendReceived: 0,
          yieldOnCostPct: null,
          weightPct: 15,
        },
        {
          symbol: 'BSDE',
          assetName: 'Bumi Serpong Damai',
          sectorName: 'Properti & Real Estat',
          units: 20000,
          lots: 200,
          avgCost: 950,
          marketPrice: 1000,
          marketValue: 20_000_000,
          costBasisTotal: 19_000_000,
          unrealizedPnl: 1_000_000,
          unrealizedPnlPct: 5.26,
          realizedPnl: 0,
          fifoLots: [],
          dividendReceived: 0,
          yieldOnCostPct: null,
          weightPct: 10,
        },
      ],
    },
  };

  // Equity-only breakdown
  const eqOnly = buildPortfolioXRay(portfolio, stocks, false);
  assert.equal(eqOnly.basisTotalValue, 100_000_000);
  assert.equal(eqOnly.sectors.length, 3);
  assert.equal(eqOnly.sectors[0].key, 'Keuangan');
  assert.equal(eqOnly.sectors[0].weightPct, 50);

  // Weighted dividend: (50M * 2.2% + 30M * 8.0% + 20M * 0%) / 100M = (1.1M + 2.4M) / 100M = 3.50%
  assert.equal(eqOnly.weightedDividendYieldPct, 3.5);
  assert.equal(eqOnly.estimatedAnnualDividendIdr, 3_500_000);

  assert.equal(eqOnly.marketCapTiers.find((m) => m.key === 'MEGA_CAP')?.weightPct, 50);
  assert.equal(eqOnly.marketCapTiers.find((m) => m.key === 'LARGE_CAP')?.weightPct, 30);
  assert.equal(eqOnly.marketCapTiers.find((m) => m.key === 'MID_CAP')?.weightPct, 20);

  assert.equal(eqOnly.dividendYieldTiers.find((d) => d.key === 'LOW_YIELD')?.weightPct, 50);
  assert.equal(eqOnly.dividendYieldTiers.find((d) => d.key === 'HIGH_YIELD')?.weightPct, 30);
  assert.equal(eqOnly.dividendYieldTiers.find((d) => d.key === 'NON_DIVIDEND')?.weightPct, 20);

  // Including Cash breakdown (100M equity + 100M cash = 200M)
  const withCash = buildPortfolioXRay(portfolio, stocks, true);
  assert.equal(withCash.basisTotalValue, 200_000_000);
  assert.equal(withCash.sectors.find((s) => s.key === 'Kas RDN')?.weightPct, 50);
  assert.equal(withCash.marketCapTiers.find((m) => m.key === 'CASH')?.weightPct, 50);
  assert.equal(withCash.dividendYieldTiers.find((d) => d.key === 'CASH')?.weightPct, 50);
});
