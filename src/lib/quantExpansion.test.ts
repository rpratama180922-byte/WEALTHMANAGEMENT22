import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateReverseDCF,
  calculateExtendedValuationSuite,
  computePortfolioOptimization,
  evaluateInvestmentQualityChecklist,
  analyzeThesisDrift,
  auditStockUniverseDataQuality,
} from './quantExpansion';
import type { StockSummary } from '../context/TerminalContext';

function makeSampleStock(overrides: Partial<StockSummary> = {}): StockSummary {
  return {
    id: 'asset-1',
    symbol: 'BBCA',
    yahooSymbol: 'BBCA.JK',
    name: 'Bank Central Asia Tbk',
    board: 'Utama',
    listingDate: '2000-05-31',
    listingStatus: 'ACTIVE',
    isSyariah: false,
    indicesMembership: ['LQ45', 'IDX30'],
    sectorCode: 'FIN',
    sectorName: 'Keuangan',
    industryName: 'Bank',
    sharesOutstanding: 123_275_050_000,
    close: 10000,
    prevClose: 9900,
    changePct: 1.01,
    volume: 65_000_000,
    tradingValue: 650_000_000_000,
    marketCap: 1_232_750_500_000_000,
    priceDate: '2026-11-24',
    sourceProvider: 'YAHOO_IDX',
    high52w: 10900,
    low52w: 8800,
    beta1y: 0.92,
    ratios: {
      asOfDate: '2025-12-31',
      per: 17.5,
      pbv: 3.6,
      peg: 1.3,
      evEbitda: null,
      roePct: 21.5,
      roaPct: 3.7,
      roicPct: 18.0,
      der: 4.5,
      currentRatio: null,
      grossMarginPct: 72,
      operatingMarginPct: 54,
      netMarginPct: 45,
      revenueGrowthPct: 9.5,
      epsGrowthPct: 11.2,
      netIncomeGrowthPct: 11.2,
      dividendYieldPct: 2.9,
      payoutRatioPct: 51,
      eps: 571,
      bvps: 2777,
      freeCashFlow: 48_000_000_000_000,
    },
    technicals: {
      rsi14: 54,
      sma20: 9850,
      sma50: 9700,
      sma200: 9400,
      macd: 45,
      macdSignal: 32,
      goldenCross: true,
      deathCross: false,
      volumeBreakout: false,
      momentum20dPct: 2.4,
    },
    ...overrides,
  };
}

test('calculateReverseDCF recovers growth rate matching known DCF valuation', () => {
  // Known scenario: FCF = 100e9, shares = 1e9, netDebt = 0, wacc = 10%, tg = 4%, growth = 10%
  // Year 1..5 FCF = 110, 121, 133.1, 146.41, 161.051
  // PV FCF = 100 * 5 = 500; TV = 161.051*1.04 / 0.06 = 2791.55 -> PV TV = 2791.55 / 1.61051 = 1733.33
  // Total = 2233.33 per share
  const res = calculateReverseDCF({
    freeCashFlow: 100_000_000_000,
    sharesOutstanding: 1_000_000_000,
    netDebt: 0,
    wacc: 0.10,
    terminalGrowthRate: 0.04,
    currentPrice: 2233.33,
    historicalGrowthPct: 8,
  });
  assert.equal(res.status, 'VALID');
  assert.ok(res.impliedGrowth5yPct !== null);
  assert.ok(Math.abs((res.impliedGrowth5yPct ?? 0) - 10) < 0.3);
  assert.ok(res.expectationGapPct !== null);
});

test('calculateExtendedValuationSuite handles Owner Earnings, Residual Income & Banking caveat', () => {
  const suite = calculateExtendedValuationSuite({
    symbol: 'BBCA',
    sectorName: 'Keuangan',
    currentPrice: 10000,
    sharesOutstanding: 123_275_050_000,
    netDebt: -80_000_000_000_000,
    freeCashFlow: 48_000_000_000_000,
    netIncome: 52_000_000_000_000,
    operatingCashFlow: 56_000_000_000_000,
    capex: 8_000_000_000_000,
    totalEquity: 260_000_000_000_000,
    eps: 571,
    bvps: 2777,
    roePct: 21.5,
    historicalRevGrowthPct: 9.5,
    waccPct: 10.5,
    costOfEquityPct: 11.0,
    terminalGrowthPct: 4.0,
  });

  assert.equal(suite.ownerEarnings.status, 'VALID');
  assert.equal(suite.residualIncome.status, 'VALID');
  assert.equal(suite.grahamFloor.status, 'VALID');
  assert.ok(suite.grahamFloor.bankingCaveat && suite.grahamFloor.bankingCaveat.includes('Keuangan'));
  assert.ok((suite.residualIncome.fairValuePerShare ?? 0) > 2777); // ROE > Ke implies RI premium over BVPS
});

test('computePortfolioOptimization produces valid normalized weights & frontier points', () => {
  const n = 60;
  const rA: number[] = [];
  const rB: number[] = [];
  const rC: number[] = [];
  for (let i = 0; i < n; i++) {
    rA.push(0.0008 + Math.sin(i * 0.4) * 0.008);
    rB.push(0.0005 + Math.cos(i * 0.4) * 0.005);
    rC.push(0.0012 + Math.sin(i * 0.7) * 0.022);
  }
  const res = computePortfolioOptimization({
    symbols: ['BBCA', 'TLKM', 'ADRO'],
    currentWeightsPct: [50, 30, 20],
    dailyReturnsBySymbol: { BBCA: rA, TLKM: rB, ADRO: rC },
  });
  assert.equal(res.available, true);
  assert.equal(res.strategies.length, 5);
  assert.ok(res.frontier.length >= 5);

  const minVar = res.strategies.find((s) => s.id === 'MIN_VARIANCE')!;
  const maxSharpe = res.strategies.find((s) => s.id === 'MAX_SHARPE')!;
  const sumMinVar = Object.values(minVar.weightsPct).reduce((s, v) => s + v, 0);
  assert.ok(Math.abs(sumMinVar - 100) <= 0.5);
  // Lower-volatility assets should dominate min-variance over volatile ADRO
  assert.ok((minVar.weightsPct['ADRO'] ?? 0) < (minVar.weightsPct['TLKM'] ?? 0) + (minVar.weightsPct['BBCA'] ?? 0));
  assert.ok(maxSharpe.sharpeRatio !== null);
});

test('evaluateInvestmentQualityChecklist returns strict PASS/CONDITIONAL/REJECT without blind inflation', () => {
  const strong = evaluateInvestmentQualityChecklist(makeSampleStock());
  assert.equal(strong.criteria.length, 13);
  assert.equal(strong.verdict, 'PASS');

  const weak = evaluateInvestmentQualityChecklist(
    makeSampleStock({
      symbol: 'WEAK',
      sectorName: 'Teknologi',
      tradingValue: 200_000_000,
      ratios: {
        asOfDate: '2025-12-31',
        per: 85,
        pbv: 9.2,
        peg: null,
        evEbitda: null,
        roePct: 2.1,
        roaPct: 0.5,
        roicPct: 1.2,
        der: 3.4,
        currentRatio: 0.7,
        grossMarginPct: 12,
        operatingMarginPct: 2,
        netMarginPct: 1.1,
        revenueGrowthPct: -8,
        epsGrowthPct: -15,
        netIncomeGrowthPct: -15,
        dividendYieldPct: 0,
        payoutRatioPct: 0,
        eps: 12,
        bvps: 110,
        freeCashFlow: -50_000_000_000,
      },
    })
  );
  assert.equal(weak.verdict, 'REJECT');
  assert.ok(weak.failedCount >= 6);
});

test('analyzeThesisDrift & auditStockUniverseDataQuality detect changes and inconsistencies accurately', () => {
  const drift = analyzeThesisDrift({
    latest: {
      version: 2,
      savedAt: '2026-11-27T00:00:00Z',
      conviction: 'MEDIUM',
      targetPrice: 12000,
      horizon: '3Y',
      entryRationale: 'Updated margin view',
      riskFactors: 'NIM compression',
    },
    previous: {
      version: 1,
      savedAt: '2026-10-01T00:00:00Z',
      conviction: 'HIGH',
      targetPrice: 10000,
      horizon: '3Y',
      entryRationale: 'Initial thesis',
      riskFactors: 'NIM compression',
    },
    currentPrice: 14000,
  });
  assert.equal(drift.hasDrift, true);
  assert.equal(drift.convictionChanged, true);
  assert.equal(drift.targetDeltaPct, 20);
  assert.ok(drift.invalidationAlert !== null);

  const audit = auditStockUniverseDataQuality([
    makeSampleStock(),
    makeSampleStock({ symbol: 'BAD1', marketCap: 100, ratios: null }),
  ]);
  assert.equal(audit.totalAudited, 2);
  assert.equal(audit.cleanCount, 1);
  assert.ok(audit.discrepancies.length >= 2);
});
