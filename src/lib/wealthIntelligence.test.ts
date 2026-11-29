import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzePortfolioCashFlowAndLiquidity,
  computeNominalVsRealReturn,
  evaluatePortfolioHealthDiagnostics,
  buildRiskIntelligenceProfile,
  generateWealthProjectionScenarios,
  generatePrioritizedPortfolioInsights,
  checkMarketUniverseCompleteness,
  METRIC_METHODOLOGY_CATALOG,
} from './wealthIntelligence.ts';
import type { LedgerTransaction, ReconciledHolding, RiskMetricsResult, LedgerReconciliationResult } from './finance.ts';
import type { PortfolioRecord, StockSummary, UserSettingsData } from '../context/TerminalContext.tsx';

const DEFAULT_SETTINGS: UserSettingsData = {
  costBasisMethod: 'AVG_COST',
  allowShortPositions: false,
  defaultBuyFeePct: 0.0015,
  defaultSellFeePct: 0.0025,
  dividendTaxPct: 0.1,
  riskMaxVolatilityPct: 22,
  riskMaxSingleStockPct: 25,
  riskMaxSectorPct: 45,
  riskMaxDrawdownPct: 20,
};

function makeRisk(overrides: Partial<RiskMetricsResult> = {}): RiskMetricsResult {
  return {
    annualizedReturnPct: 14,
    annualizedVolatilityPct: 15,
    benchmarkReturnPct: 9,
    sharpeRatio: 0.9,
    sortinoRatio: 1.2,
    maxDrawdownPct: -10,
    calmarRatio: 1.4,
    historicalVar95Pct: -1.8,
    historicalVar99Pct: -2.9,
    cvar95Pct: -2.4,
    beta: 0.95,
    alphaPct: 3.5,
    trackingErrorPct: 4.2,
    informationRatio: 0.6,
    correlation: 0.85,
    observations: 120,
    drawdownSeries: [0, -2, -5, 0],
    ...overrides,
  };
}

test('analyzePortfolioCashFlowAndLiquidity computes exact cash flows, fee drag, and monthly buckets', () => {
  const txs: LedgerTransaction[] = [
    { id: 't1', txType: 'DEPOSIT', txDate: '2026-01-05', units: 1, price: 100_000_000, feeAmount: 0, taxAmount: 0 },
    { id: 't2', symbol: 'BBCA', txType: 'BUY', txDate: '2026-01-10', units: 5000, price: 10_000, feeAmount: 75_000, taxAmount: 0 },
    { id: 't3', symbol: 'BBCA', txType: 'DIVIDEND', txDate: '2026-03-15', units: 1, price: 2_000_000, feeAmount: 0, taxAmount: 200_000 },
    { id: 't4', txType: 'WITHDRAWAL', txDate: '2026-03-20', units: 1, price: 10_000_000, feeAmount: 0, taxAmount: 0 },
  ];
  const summary: LedgerReconciliationResult = {
    costBasisMethod: 'AVG_COST',
    cashBalance: 41_725_000,
    netExternalCashflow: 90_000_000,
    investedCostBasis: 50_075_000,
    equityValue: 55_000_000,
    totalValue: 96_725_000,
    realizedPnl: 0,
    unrealizedPnl: 4_925_000,
    dividendIncome: 1_800_000,
    interestIncome: 0,
    totalFeesAndTaxes: 275_000,
    totalReturnAmount: 6_725_000,
    totalReturnPct: 7.47,
    holdings: [],
    hasMissingPrices: false,
  };

  const res = analyzePortfolioCashFlowAndLiquidity(txs, summary);
  assert.equal(res.totalDeposits, 100_000_000);
  assert.equal(res.totalWithdrawals, 10_000_000);
  assert.equal(res.netExternalCashflow, 90_000_000);
  assert.equal(res.totalBuyVolume, 50_000_000);
  assert.equal(res.dividendIncome, 1_800_000);
  assert.equal(res.totalFeesAndTaxes, 275_000);
  assert.equal(res.monthlySeries.length, 2);
  assert.equal(res.monthlySeries[0].month, '2026-01');
  assert.equal(res.monthlySeries[1].month, '2026-03');
  assert.ok(res.cashRatioPct !== null && Math.abs(res.cashRatioPct - (41_725_000 / 96_725_000) * 100) < 0.01);
});

test('computeNominalVsRealReturn applies Fisher equation accurately and handles null input', () => {
  const nullRes = computeNominalVsRealReturn(null, 3, 1);
  assert.equal(nullRes.realReturnPct, null);

  // (1.12 / 1.03) - 1 = 8.73786%
  const fisher1y = computeNominalVsRealReturn(12, 3, 1);
  assert.ok(fisher1y.realReturnPct !== null);
  assert.ok(Math.abs(fisher1y.realReturnPct - 8.737864) < 0.001);
  assert.ok(fisher1y.purchasingPowerDragPct !== null && fisher1y.purchasingPowerDragPct > 3.2);
});

test('evaluatePortfolioHealthDiagnostics scores cleanly and flags INSUFFICIENT_DATA when observations < 20', () => {
  const holdings: ReconciledHolding[] = [
    {
      symbol: 'BBCA',
      assetName: 'BCA',
      sectorName: 'Keuangan',
      units: 1000,
      lots: 10,
      avgCost: 9000,
      costBasisTotal: 9_000_000,
      marketPrice: 10000,
      marketValue: 10_000_000,
      unrealizedPnl: 1_000_000,
      unrealizedPnlPct: 11.1,
      realizedPnl: 0,
      dividendReceived: 200_000,
      yieldOnCostPct: 2.2,
      weightPct: 50,
      fifoLots: [],
    },
    {
      symbol: 'TLKM',
      assetName: 'Telkom',
      sectorName: 'Infrastruktur',
      units: 3000,
      lots: 30,
      avgCost: 3000,
      costBasisTotal: 9_000_000,
      marketPrice: 3333.33,
      marketValue: 10_000_000,
      unrealizedPnl: 1_000_000,
      unrealizedPnlPct: 11.1,
      realizedPnl: 0,
      dividendReceived: 300_000,
      yieldOnCostPct: 3.3,
      weightPct: 50,
      fifoLots: [],
    },
  ];
  const cashFlow = analyzePortfolioCashFlowAndLiquidity([], {
    costBasisMethod: 'AVG_COST',
    cashBalance: 3_000_000,
    netExternalCashflow: 20_000_000,
    investedCostBasis: 18_000_000,
    equityValue: 20_000_000,
    totalValue: 23_000_000,
    realizedPnl: 0,
    unrealizedPnl: 2_000_000,
    dividendIncome: 500_000,
    interestIncome: 0,
    totalFeesAndTaxes: 50_000,
    totalReturnAmount: 3_000_000,
    totalReturnPct: 15,
    holdings,
    hasMissingPrices: false,
  });

  const diag = evaluatePortfolioHealthDiagnostics({
    holdings,
    cashFlow,
    risk: makeRisk({ observations: 10 }),
    settings: DEFAULT_SETTINGS,
  });

  const riskItem = diag.items.find((i) => i.id === 'risk_efficiency');
  assert.equal(riskItem?.status, 'INSUFFICIENT_DATA');
  assert.ok(diag.overallScore !== null);
  assert.ok(diag.measuredWeightCoveragePct < 100);
});

test('buildRiskIntelligenceProfile computes liquidity days-to-exit and macro sector exposures', () => {
  const holdings: ReconciledHolding[] = [
    {
      symbol: 'BBCA',
      assetName: 'BCA',
      sectorName: 'Keuangan',
      units: 10000,
      lots: 100,
      avgCost: 9000,
      costBasisTotal: 90_000_000,
      marketPrice: 10000,
      marketValue: 100_000_000,
      unrealizedPnl: 10_000_000,
      unrealizedPnlPct: 11.1,
      realizedPnl: 0,
      dividendReceived: 0,
      yieldOnCostPct: 0,
      weightPct: 50,
      fifoLots: [],
    },
    {
      symbol: 'ADRO',
      assetName: 'Adaro',
      sectorName: 'Energi',
      units: 25000,
      lots: 250,
      avgCost: 3500,
      costBasisTotal: 87_500_000,
      marketPrice: 4000,
      marketValue: 100_000_000,
      unrealizedPnl: 12_500_000,
      unrealizedPnlPct: 14.3,
      realizedPnl: 0,
      dividendReceived: 0,
      yieldOnCostPct: 0,
      weightPct: 50,
      fifoLots: [],
    },
  ];
  const stocks = [
    {
      symbol: 'BBCA',
      tradingValue: 500_000_000_000,
      ratios: { der: 5.5, currentRatio: null },
    },
    {
      symbol: 'ADRO',
      tradingValue: 200_000_000, // Rp 200M daily trading value -> 10% ADV = 20M -> 5 days to exit 100M
      ratios: { der: 0.45, currentRatio: 2.1 },
    },
  ] as unknown as StockSummary[];

  const profile = buildRiskIntelligenceProfile(holdings, stocks);
  assert.equal(profile.liquidity.illiquidPositionsCount, 1);
  assert.equal(profile.macroSensitivity.rateSensitiveWeightPct, 50);
  assert.equal(profile.macroSensitivity.fxBeneficiaryWeightPct, 50);
  assert.equal(profile.creditAndBalanceSheet.financialSectorWeightPct, 50);
  assert.ok(profile.creditAndBalanceSheet.weightedCurrentRatio === 2.1);
});

test('generateWealthProjectionScenarios produces monotonic nominal/real scenarios and goal contribution solver', () => {
  const proj = generateWealthProjectionScenarios({
    initialWealth: 100_000_000,
    monthlyContribution: 5_000_000,
    horizonYears: 10,
    expectedAnnualReturnPct: 10,
    annualVolatilityPct: 16,
    annualInflationPct: 3,
    annualFeeDragPct: 0.25,
    targetWealthGoal: 1_500_000_000,
  });

  assert.equal(proj.points.length, 11);
  assert.ok(proj.finalPoint.optimisticNominal > proj.finalPoint.baseNominal);
  assert.ok(proj.finalPoint.baseNominal > proj.finalPoint.conservativeNominal);
  assert.ok(proj.finalPoint.baseNominal > proj.finalPoint.baseReal);
  assert.ok(proj.finalPoint.p90Nominal > proj.finalPoint.p50Nominal);
  assert.ok(proj.finalPoint.p50Nominal > proj.finalPoint.p10Nominal);
  assert.ok(proj.requiredMonthlyContributionForGoalNominal !== null && proj.requiredMonthlyContributionForGoalNominal > 0);
});

test('generatePrioritizedPortfolioInsights catches concentration and stale data warnings accurately', () => {
  const holdings: ReconciledHolding[] = [
    {
      symbol: 'BBCA',
      assetName: 'BCA',
      sectorName: 'Keuangan',
      units: 1000,
      lots: 10,
      avgCost: 9000,
      costBasisTotal: 9_000_000,
      marketPrice: 10000,
      marketValue: 10_000_000,
      unrealizedPnl: 1_000_000,
      unrealizedPnlPct: 11.1,
      realizedPnl: 0,
      dividendReceived: 0,
      yieldOnCostPct: 0,
      weightPct: 90,
      fifoLots: [],
    },
  ];
  const fakePort = {
    id: 'p1',
    name: 'Test',
    summary: {
      cashBalance: 100_000,
      totalValue: 10_100_000,
      holdings,
      dividendIncome: 0,
      interestIncome: 0,
      totalFeesAndTaxes: 0,
      netExternalCashflow: 10_000_000,
    },
    transactions: [],
  } as unknown as PortfolioRecord;
  const cf = analyzePortfolioCashFlowAndLiquidity([], fakePort.summary);

  const insights = generatePrioritizedPortfolioInsights({
    portfolio: fakePort,
    cashFlow: cf,
    risk: makeRisk(),
    settings: DEFAULT_SETTINGS,
    isStaleData: true,
    latestDate: '2026-11-20',
  });

  assert.ok(insights.some((i) => i.id === 'stale-market-data' && i.priority === 'TINGGI'));
  assert.ok(insights.some((i) => i.id === 'single-stock-overweight' && i.priority === 'TINGGI'));
  assert.ok(insights.some((i) => i.id === 'sector-overweight' && i.priority === 'TINGGI'));
});

test('checkMarketUniverseCompleteness and METRIC_METHODOLOGY_CATALOG return valid integrity metadata', () => {
  const comp = checkMarketUniverseCompleteness([
    { close: 1000, ratios: { per: 10 }, marketCap: 1e12, tradingValue: 1e9 } as unknown as StockSummary,
    { close: 2000, ratios: null, marketCap: 2e12, tradingValue: 0 } as unknown as StockSummary,
  ]);
  assert.equal(comp.totalStocks, 2);
  assert.equal(comp.ratiosCoveragePct, 50);
  assert.equal(comp.liquidityCoveragePct, 50);
  assert.ok(METRIC_METHODOLOGY_CATALOG.length >= 8);
});
