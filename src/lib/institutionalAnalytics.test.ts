import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computePerformanceAttribution,
  runInstitutionalStressTests,
  computeIntelligentRebalancing,
  computeFinancialIndependencePlan,
  evaluateLiquidityResilience,
  analyzeTaxAwareWealth,
  createDefaultUserIps,
  evaluateIpsCompliance,
} from './institutionalAnalytics.ts';
import type { LedgerReconciliationResult, LedgerTransaction, ReconciledHolding } from './finance.ts';
import type { AlignedPortfolioAnalysis } from './analytics.ts';
import type { StockSummary, UserSettingsData } from '../context/TerminalContext.tsx';

const MOCK_SETTINGS: UserSettingsData = {
  costBasisMethod: 'AVG_COST',
  allowShortPositions: false,
  defaultBuyFeePct: 0.0015,
  defaultSellFeePct: 0.0025,
  dividendTaxPct: 0.1,
  riskMaxVolatilityPct: 25,
  riskMaxSingleStockPct: 25,
  riskMaxSectorPct: 40,
  riskMaxDrawdownPct: 20,
};

function makeStock(overrides: Partial<StockSummary> & { symbol: string }): StockSummary {
  return {
    id: `id-${overrides.symbol}`,
    yahooSymbol: `${overrides.symbol}.JK`,
    name: `PT ${overrides.symbol} Tbk`,
    board: 'Utama',
    listingDate: '2010-01-01',
    listingStatus: 'ACTIVE',
    isSyariah: true,
    indicesMembership: ['LQ45'],
    sectorCode: 'FIN',
    sectorName: 'Keuangan',
    industryName: 'Perbankan',
    sharesOutstanding: 10_000_000_000,
    close: 5000,
    prevClose: 4950,
    changePct: 1.01,
    volume: 20_000_000,
    tradingValue: 100_000_000_000,
    marketCap: 50_000_000_000_000,
    priceDate: '2026-11-26',
    sourceProvider: 'IDX',
    high52w: 5500,
    low52w: 4200,
    beta1y: 1.1,
    ratios: null,
    technicals: {
      rsi14: 55,
      sma20: 4950,
      sma50: 4900,
      sma200: 4700,
      macd: 10,
      macdSignal: 8,
      goldenCross: true,
      deathCross: false,
      volumeBreakout: false,
      momentum20dPct: 4,
    },
    ...overrides,
  };
}

const SAMPLE_STOCKS: StockSummary[] = [
  makeStock({ symbol: 'BBCA', sectorName: 'Keuangan', close: 10000, beta1y: 0.95, tradingValue: 400_000_000_000, isSyariah: false }),
  makeStock({ symbol: 'TLKM', sectorName: 'Infrastruktur', close: 3000, beta1y: 1.05, tradingValue: 200_000_000_000, isSyariah: true }),
  makeStock({ symbol: 'ADRO', sectorName: 'Energi', close: 2500, beta1y: 1.15, tradingValue: 1_200_000_000, isSyariah: true }),
];

const SAMPLE_HOLDINGS: ReconciledHolding[] = [
  {
    symbol: 'BBCA',
    assetName: 'PT Bank Central Asia Tbk',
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
    dividendReceived: 1_000_000,
    yieldOnCostPct: 2.22,
    weightPct: 50,
    fifoLots: [],
  },
  {
    symbol: 'TLKM',
    assetName: 'PT Telkom Indonesia Tbk',
    sectorName: 'Infrastruktur',
    units: 10000,
    lots: 100,
    avgCost: 2800,
    costBasisTotal: 28_000_000,
    marketPrice: 3000,
    marketValue: 30_000_000,
    unrealizedPnl: 2_000_000,
    unrealizedPnlPct: 7.14,
    realizedPnl: 0,
    dividendReceived: 0,
    yieldOnCostPct: null,
    weightPct: 30,
    fifoLots: [],
  },
];

const SAMPLE_SUMMARY: LedgerReconciliationResult = {
  costBasisMethod: 'AVG_COST',
  cashBalance: 20_000_000,
  netExternalCashflow: 95_000_000,
  investedCostBasis: 73_000_000,
  equityValue: 80_000_000,
  totalValue: 100_000_000,
  realizedPnl: 1_000_000,
  unrealizedPnl: 7_000_000,
  dividendIncome: 1_800_000,
  interestIncome: 200_000,
  totalFeesAndTaxes: 500_000,
  totalReturnAmount: 5_000_000,
  totalReturnPct: 5.26,
  holdings: SAMPLE_HOLDINGS,
  hasMissingPrices: false,
};

const SAMPLE_ALIGNED: AlignedPortfolioAnalysis = {
  series: [
    { date: '2026-01-02', portfolioIdx: 100, ihsgIdx: 100, activeSpreadPct: 0, drawdownPct: 0, portDailyReturn: 0, benchDailyReturn: 0, rollingVol20dPct: null, rollingBeta20d: null },
    { date: '2026-11-26', portfolioIdx: 112, ihsgIdx: 105, activeSpreadPct: 7, drawdownPct: -2, portDailyReturn: 0.005, benchDailyReturn: 0.002, rollingVol20dPct: 14, rollingBeta20d: 0.98 },
  ],
  risk: {
    annualizedReturnPct: 12,
    annualizedVolatilityPct: 15,
    benchmarkReturnPct: 5,
    beta: 0.98,
    alphaPct: 1.5,
    sharpeRatio: 0.9,
    sortinoRatio: 1.1,
    maxDrawdownPct: -8,
    calmarRatio: 1.5,
    historicalVar95Pct: -1.6,
    historicalVar99Pct: -2.4,
    cvar95Pct: -2.1,
    correlation: 0.85,
    trackingErrorPct: 4.5,
    informationRatio: 0.6,
    drawdownSeries: [0, -2],
    observations: 45,
  },
  periodCagrPct: 12,
  monthlyReturns: [],
  dates: ['2026-01-02', '2026-11-26'],
};

test('Performance Attribution computes Brinson-Fachler identity (Allocation + Selection + Interaction = Active Excess)', () => {
  const result = computePerformanceAttribution({
    holdings: SAMPLE_HOLDINGS,
    stocks: SAMPLE_STOCKS,
    alignedAnalysis: SAMPLE_ALIGNED,
    holdingPriceMap: {
      BBCA: [{ date: '2026-01-02', close: 8800 }, { date: '2026-11-26', close: 10000 }],
      TLKM: [{ date: '2026-01-02', close: 2800 }, { date: '2026-11-26', close: 3000 }],
    },
    sectorsData: [
      { nameId: 'Keuangan', totalMarketCap: 4000, avgDailyPct: 0.5, avg1MPct: 2, avg3MPct: 5, avg1YPct: 10 },
      { nameId: 'Infrastruktur', totalMarketCap: 2000, avgDailyPct: -0.2, avg1MPct: 1, avg3MPct: 2, avg1YPct: 4 },
      { nameId: 'Energi', totalMarketCap: 2000, avgDailyPct: 1.0, avg1MPct: 3, avg3MPct: 4, avg1YPct: 8 },
    ],
    period: '1Y',
    summary: SAMPLE_SUMMARY,
  });

  assert.equal(result.brinsonAvailable, true);
  assert.equal(result.currencyContributionPct, 0);
  assert.ok(result.allocationEffectPct !== null && result.selectionEffectPct !== null && result.interactionEffectPct !== null);
  const sumEffects = Number(((result.allocationEffectPct ?? 0) + (result.selectionEffectPct ?? 0) + (result.interactionEffectPct ?? 0)).toFixed(2));
  assert.ok(Math.abs(sumEffects - (result.activeEquityExcessPct ?? 0)) <= 0.15, `Expected sum ${sumEffects} close to active excess ${result.activeEquityExcessPct}`);
  assert.ok(result.brief.executiveInterpretation.length > 20);
});

test('Performance Attribution discloses gracefully when Brinson period is unsupported (6M)', () => {
  const result = computePerformanceAttribution({
    holdings: SAMPLE_HOLDINGS,
    stocks: SAMPLE_STOCKS,
    alignedAnalysis: SAMPLE_ALIGNED,
    holdingPriceMap: {},
    sectorsData: [],
    period: '6M',
    summary: SAMPLE_SUMMARY,
  });

  assert.equal(result.brinsonAvailable, false);
  assert.equal(result.allocationEffectPct, null);
  assert.ok((result.brinsonUnavailableReason ?? '').includes('6M'));
});

test('Institutional Stress Tests cover all 6 scenarios & distinguish Historical vs Hypothetical', () => {
  const res = runInstitutionalStressTests({
    holdings: SAMPLE_HOLDINGS,
    stocks: SAMPLE_STOCKS,
    cashBalance: 20_000_000,
    portfolioBeta: 1.0,
    customScenario: { equityMarketShockPct: -15, rateHikeBps: 100, advHaircutPct: 30 },
  });

  assert.equal(res.scenarios.length, 7);
  assert.ok(res.scenarios.some((s) => s.originType === 'HISTORICAL_REFERENCE'));
  assert.ok(res.scenarios.some((s) => s.originType === 'HYPOTHETICAL_SHOCK'));
  const bondProxy = res.scenarios.find((s) => s.category === 'BOND_PROXY');
  assert.ok(bondProxy?.directBondExposureNote?.includes('0%'));
  const liq = res.scenarios.find((s) => s.category === 'LIQUIDITY');
  assert.ok((liq?.totalPortfolioShockPct ?? 0) < 0);
});

test('Intelligent Rebalancing respects tolerance threshold, calculates 0.1% sell tax & cash sufficiency', () => {
  const plan = computeIntelligentRebalancing({
    totalPortfolioValue: 100_000_000,
    cashBalance: 20_000_000,
    positions: [
      { symbol: 'BBCA', currentUnits: 5000, avgCost: 9000, marketPrice: 10000, targetWeightPct: 48 }, // 50% vs 48% -> drift 2% <= 3% -> HOLD
      { symbol: 'TLKM', currentUnits: 10000, avgCost: 2800, marketPrice: 3000, targetWeightPct: 40 }, // 30% vs 40% -> drift -10% > 3% -> BUY
    ],
    thresholdPct: 3,
    buyFeePct: 0.0015,
    sellFeePct: 0.0025,
  });

  const bbca = plan.rows.find((r) => r.symbol === 'BBCA');
  const tlkm = plan.rows.find((r) => r.symbol === 'TLKM');
  assert.equal(bbca?.intelligentAction, 'HOLD');
  assert.equal(bbca?.withinThreshold, true);
  assert.equal(tlkm?.intelligentAction, 'BUY');
  assert.ok((tlkm?.intelligentLots ?? 0) > 0);
  assert.equal(plan.autoExecutionSupported, false);
  assert.equal(plan.isCashSufficient, true);
});

test('Financial Independence Plan computes required FI wealth and real timeline accurately', () => {
  const fi = computeFinancialIndependencePlan({
    currentPortfolioWealth: 500_000_000,
    monthlyExpenditureIdr: 10_000_000, // 120jt / yr -> at 4% SWR = 3.0 Miliar
    monthlySavingsIdr: 10_000_000,
    safeWithdrawalRatePct: 4.0,
    expectedNominalReturnPct: 10.0,
    annualInflationPct: 3.0,
    annualFeeDragPct: 0.25,
    horizonYears: 25,
  });

  assert.equal(fi.annualExpenditureToday, 120_000_000);
  assert.equal(fi.requiredFiWealthToday, 3_000_000_000);
  assert.ok(fi.yearsToFiReal !== null && fi.yearsToFiReal > 0 && fi.yearsToFiReal <= 25);
  assert.ok(fi.sustainabilityYearsAtTarget >= 30);
});

test('Liquidity & Financial Resilience evaluates tiered cash + ADV & adverse crash survival', () => {
  const liq = evaluateLiquidityResilience({
    holdings: SAMPLE_HOLDINGS,
    stocks: SAMPLE_STOCKS,
    cashBalance: 20_000_000,
    monthlyCashNeedIdr: 10_000_000,
    shortTermObligationsIdr: 10_000_000,
  });

  assert.equal(liq.tier1ImmediateCashIdr, 20_000_000);
  assert.equal(liq.tier2LiquidEquityIdr, 80_000_000);
  assert.equal(liq.liquidAssetRatioPct, 100);
  assert.equal(liq.immediateCashRunwayMonths, 1.0);
  assert.ok((liq.adverseRunwayMonths ?? 0) > 5);
  assert.equal(liq.resilienceRating, 'KUAT');
});

test('Tax-Aware Wealth analyzes ledger dividends, IDX 0.1% sell tax & pre-tax vs after-tax drag', () => {
  const txs: LedgerTransaction[] = [
    { id: '1', txType: 'DEPOSIT', txDate: '2025-01-01', units: 1, price: 100_000_000, feeAmount: 0, taxAmount: 0 },
    { id: '2', symbol: 'BBCA', txType: 'DIVIDEND', txDate: '2025-04-01', units: 5000, price: 400, feeAmount: 0, taxAmount: 200_000 },
    { id: '3', symbol: 'BBCA', txType: 'SELL', txDate: '2025-06-01', units: 1000, price: 10000, feeAmount: 15_000, taxAmount: 10_000 },
  ];

  const taxReport = analyzeTaxAwareWealth({
    transactions: txs,
    summary: SAMPLE_SUMMARY,
    settings: MOCK_SETTINGS,
  });

  assert.equal(taxReport.grossDividendRecordedIdr, 2_000_000);
  assert.equal(taxReport.dividendTaxRecordedIdr, 200_000);
  assert.equal(taxReport.effectiveDividendTaxRatePct, 10);
  assert.equal(taxReport.estimatedIdxFinalSellTaxRecordedIdr, 10_000);
  assert.ok(taxReport.preTaxAndFeeTotalReturnIdr > taxReport.afterTaxAndFeeTotalReturnIdr);
  assert.ok(taxReport.netLiquidationEquityValueIdr < SAMPLE_SUMMARY.equityValue);
});

test('IPS Compliance detects breaches against user-defined policy rules', () => {
  const ips = createDefaultUserIps(MOCK_SETTINGS);
  ips.syariahOnly = true; // BBCA is non-syariah in SAMPLE_STOCKS
  ips.maxSingleStockPct = 40; // BBCA is 50% in SAMPLE_HOLDINGS

  const report = evaluateIpsCompliance({
    ips,
    holdings: SAMPLE_HOLDINGS,
    stocks: SAMPLE_STOCKS,
    cashBalance: 20_000_000,
    totalValue: 100_000_000,
    annualizedVolatilityPct: 15,
    volatilityObservations: 45,
    liquidRunwayMonths: 9,
  });

  assert.equal(report.overallCompliant, false);
  assert.ok(report.breachedCount >= 2);
  const stockCheck = report.items.find((i) => i.id === 'ips-single-stock');
  assert.equal(stockCheck?.status, 'MELANGGAR');
  const restrictionCheck = report.items.find((i) => i.id === 'ips-restrictions');
  assert.equal(restrictionCheck?.status, 'MELANGGAR');
});
