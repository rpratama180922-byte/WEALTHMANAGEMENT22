import test from 'node:test';
import assert from 'node:assert/strict';
import {
  reconcilePortfolioLedger,
  calculateCAGR,
  calculateTWR,
  calculateXIRR,
  calculateRiskMetrics,
  computeSMA,
  computeRSI,
  computeMACD,
  computeBollingerBands,
  calculateDCF,
  calculateDDM,
  computeRebalancePlan,
  LedgerValidationError,
  type LedgerTransaction,
} from './finance';

test('Weighted Average Cost & Unrealized/Realized P/L accounting', () => {
  const txs: LedgerTransaction[] = [
    {
      id: '1',
      txType: 'DEPOSIT',
      txDate: '2025-01-01',
      units: 1,
      price: 50_000_000,
      feeAmount: 0,
      taxAmount: 0,
    },
    {
      id: '2',
      symbol: 'BBCA',
      txType: 'BUY',
      txDate: '2025-01-05',
      units: 1000, // 10 lot
      price: 9000,
      feeAmount: 13_500, // 0.15%
      taxAmount: 0,
    },
    {
      id: '3',
      symbol: 'BBCA',
      txType: 'BUY',
      txDate: '2025-02-05',
      units: 1000, // 10 lot
      price: 10000,
      feeAmount: 15_000,
      taxAmount: 0,
    },
    {
      id: '4',
      symbol: 'BBCA',
      txType: 'SELL',
      txDate: '2025-03-05',
      units: 500, // 5 lot
      price: 11000,
      feeAmount: 13_750, // 0.25%
      taxAmount: 0,
    },
  ];

  const res = reconcilePortfolioLedger(txs, { BBCA: 10500 }, 'AVG_COST');
  const bbca = res.holdings.find((h) => h.symbol === 'BBCA');
  assert.ok(bbca);

  // Avg cost before sell = (9,013,500 + 10,015,000) / 2000 = 9,514.25
  assert.ok(Math.abs(bbca.avgCost - 9514.25) < 0.01);
  assert.equal(bbca.units, 1500);
  assert.equal(bbca.lots, 15);

  // Realized P/L = (500 * 11,000 - 13,750) - (500 * 9,514.25) = 5,486,250 - 4,757,125 = 729,125
  assert.ok(Math.abs(res.realizedPnl - 729_125) < 1);

  // Market value = 1500 * 10,500 = 15,750,000; cost basis = 1500 * 9,514.25 = 14,271,375
  assert.equal(bbca.marketValue, 15_750_000);
  assert.ok(Math.abs(res.unrealizedPnl - 1_478_625) < 1);
});

test('FIFO accounting calculates lot-specific realized P/L', () => {
  const txs: LedgerTransaction[] = [
    { id: '1', txType: 'DEPOSIT', txDate: '2025-01-01', units: 1, price: 30_000_000, feeAmount: 0, taxAmount: 0 },
    { id: '2', symbol: 'BBRI', txType: 'BUY', txDate: '2025-01-02', units: 1000, price: 4000, feeAmount: 0, taxAmount: 0 },
    { id: '3', symbol: 'BBRI', txType: 'BUY', txDate: '2025-01-10', units: 1000, price: 5000, feeAmount: 0, taxAmount: 0 },
    { id: '4', symbol: 'BBRI', txType: 'SELL', txDate: '2025-02-01', units: 1000, price: 5500, feeAmount: 0, taxAmount: 0 },
  ];

  const res = reconcilePortfolioLedger(txs, { BBRI: 5200 }, 'FIFO');
  const bbri = res.holdings[0];
  // First lot (4000) sold at 5500 => realized 1,500,000; remaining lot is 1000 @ 5000
  assert.equal(res.realizedPnl, 1_500_000);
  assert.equal(bbri.avgCost, 5000);
  assert.equal(bbri.units, 1000);
  assert.equal(bbri.unrealizedPnl, 200_000);
});

test('Overselling units raises LedgerValidationError when shorting disabled', () => {
  const txs: LedgerTransaction[] = [
    { id: '1', txType: 'DEPOSIT', txDate: '2025-01-01', units: 1, price: 10_000_000, feeAmount: 0, taxAmount: 0 },
    { id: '2', symbol: 'TLKM', txType: 'BUY', txDate: '2025-01-02', units: 500, price: 3000, feeAmount: 0, taxAmount: 0 },
    { id: '3', symbol: 'TLKM', txType: 'SELL', txDate: '2025-01-03', units: 600, price: 3100, feeAmount: 0, taxAmount: 0 },
  ];

  assert.throws(
    () => reconcilePortfolioLedger(txs, { TLKM: 3100 }, 'AVG_COST', false),
    (err: unknown) => err instanceof LedgerValidationError && err.code === 'INSUFFICIENT_UNITS'
  );
});

test('Stock split and dividend accounting preserve cost basis without double counting', () => {
  const txs: LedgerTransaction[] = [
    { id: '1', txType: 'DEPOSIT', txDate: '2025-01-01', units: 1, price: 20_000_000, feeAmount: 0, taxAmount: 0 },
    { id: '2', symbol: 'BBCA', txType: 'BUY', txDate: '2025-01-02', units: 200, price: 30_000, feeAmount: 0, taxAmount: 0 },
    {
      id: '3',
      symbol: 'BBCA',
      txType: 'STOCK_SPLIT',
      txDate: '2025-02-01',
      units: 0,
      price: 0,
      feeAmount: 0,
      taxAmount: 0,
      splitRatio: 5, // 1:5 split => 1000 shares @ 6000 avg cost
    },
    {
      id: '4',
      symbol: 'BBCA',
      txType: 'DIVIDEND',
      txDate: '2025-03-01',
      units: 1000,
      price: 250, // Rp 250/sh gross = 250,000
      feeAmount: 0,
      taxAmount: 25_000, // 10% PPh = 25,000 => Net 225,000
    },
  ];

  const res = reconcilePortfolioLedger(txs, { BBCA: 7000 }, 'AVG_COST');
  const bbca = res.holdings[0];
  assert.equal(bbca.units, 1000);
  assert.equal(bbca.avgCost, 6000);
  assert.equal(res.dividendIncome, 225_000);
  // Cash = 20,000,000 - 6,000,000 + 225,000 = 14,225,000
  assert.equal(res.cashBalance, 14_225_000);
  // Equity = 7,000,000 => Total = 21,225,000; Unrealized = 1,000,000; Dividend = 225,000
  assert.equal(res.totalValue, 21_225_000);
  assert.equal(res.unrealizedPnl, 1_000_000);
  assert.equal(res.totalReturnAmount, 1_225_000);
});

test('CAGR, TWR, and XIRR return accurate annualized figures', () => {
  const cagr = calculateCAGR(100_000_000, 144_000_000, 2);
  assert.ok(cagr !== null && Math.abs(cagr - 20) < 0.001);

  const twr = calculateTWR([0.1, -0.05, 0.08]);
  assert.ok(Math.abs(twr - 12.86) < 0.01);

  const xirr = calculateXIRR([
    { date: '2024-01-01', amount: -100_000_000 },
    { date: '2025-01-01', amount: 115_000_000 },
  ]);
  assert.ok(xirr !== null && Math.abs(xirr - 14.95) < 0.2);
});

test('Risk metrics compute Volatility, Beta, Alpha, Sharpe, Sortino, MaxDD, VaR', () => {
  const port = [0.01, -0.02, 0.015, 0.005, -0.01, 0.02, -0.005, 0.012, -0.015, 0.018];
  const bench = [0.008, -0.015, 0.01, 0.004, -0.008, 0.014, -0.003, 0.009, -0.012, 0.012];
  const risk = calculateRiskMetrics(port, bench, 0.06);

  assert.ok(risk.annualizedVolatilityPct > 0);
  assert.ok(risk.beta !== null && risk.beta > 1.0);
  assert.ok(risk.correlation !== null && risk.correlation > 0.9);
  assert.ok(risk.maxDrawdownPct < 0);
  assert.ok(risk.sharpeRatio !== null);
  assert.ok(risk.sortinoRatio !== null);
  assert.ok(risk.historicalVar95Pct < 0);
});

test('Technical indicators SMA, RSI, MACD, Bollinger work cleanly', () => {
  const closes = Array.from({ length: 40 }, (_, i) => 1000 + i * 10 + (i % 3 === 0 ? -15 : 10));
  const sma20 = computeSMA(closes, 20);
  const rsi14 = computeRSI(closes, 14);
  const macd = computeMACD(closes, 12, 26, 9);
  const bb = computeBollingerBands(closes, 20, 2);

  assert.equal(sma20[18], null);
  assert.ok(sma20[19] !== null);
  assert.ok(rsi14[39] !== null && (rsi14[39] as number) > 50);
  assert.ok(macd.macd[39] !== null);
  assert.ok(bb.upper[39] !== null && bb.lower[39] !== null && (bb.upper[39] as number) > (bb.lower[39] as number));
});

test('DCF and DDM reject insufficient/invalid inputs and compute valid intrinsic values', () => {
  const invalidDcf = calculateDCF({
    freeCashFlow: -500_000,
    sharesOutstanding: 1_000_000,
    netDebt: 0,
    growthRate5Y: 0.08,
    terminalGrowthRate: 0.04,
    wacc: 0.1,
  });
  assert.equal(invalidDcf.status, 'INSUFFICIENT_DATA');

  const validDcf = calculateDCF({
    freeCashFlow: 10_000_000_000,
    sharesOutstanding: 10_000_000,
    netDebt: 0,
    growthRate5Y: 0.1,
    terminalGrowthRate: 0.04,
    wacc: 0.1,
    currentPrice: 12000,
  });
  assert.equal(validDcf.status, 'VALID');
  assert.ok(validDcf.intrinsicValuePerShare !== null && validDcf.intrinsicValuePerShare > 15000);

  const ddm = calculateDDM(300, 0.05, 0.11, 4500);
  assert.equal(ddm.status, 'VALID');
  // 300 * 1.05 / (0.11 - 0.05) = 315 / 0.06 = 5250
  assert.ok(ddm.fairValue !== null && Math.abs(ddm.fairValue - 5250) < 0.01);
});

test('Rebalance planner rounds suggestions to IDX 100-share lots', () => {
  const plan = computeRebalancePlan(100_000_000, [
    { symbol: 'BBCA', currentUnits: 3000, marketPrice: 10_000, targetWeightPct: 50 }, // cur 30M, target 50M => +20M => +2000 sh (20 lots)
    { symbol: 'BBRI', currentUnits: 10000, marketPrice: 5000, targetWeightPct: 30 }, // cur 50M, target 30M => -20M => -4000 sh (40 lots)
  ]);

  assert.equal(plan[0].action, 'BUY');
  assert.equal(plan[0].suggestedLots, 20);
  assert.equal(plan[0].suggestedShares, 2000);
  assert.equal(plan[1].action, 'SELL');
  assert.equal(plan[1].suggestedLots, 40);
  assert.equal(plan[1].suggestedShares, 4000);
});
