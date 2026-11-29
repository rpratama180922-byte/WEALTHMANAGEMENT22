import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildHoldingsVolatilitySummaries,
  classifyVolatilityProfile,
  computeRollingVolatilityAnalysis,
  computeRollingVolatilityFromReturns,
  filterSeriesByLookback,
  type PricePoint,
} from './volatility.ts';

function buildAlternatingPrices(count: number, stepPct: number): PricePoint[] {
  const start = new Date('2025-01-02T00:00:00Z');
  const out: PricePoint[] = [];
  let price = 1000;
  for (let i = 0; i < count; i++) {
    const d = new Date(start.getTime() + i * 86_400_000).toISOString().slice(0, 10);
    if (i > 0) {
      const sign = i % 2 === 1 ? 1 : -1;
      price = price * (1 + sign * stepPct);
    }
    out.push({ date: d, close: Number(price.toFixed(4)) });
  }
  return out;
}

test('computeRollingVolatilityAnalysis computes accurate 30-day and 90-day annualized volatility', () => {
  // Constant prices -> 0% volatility
  const flatPrices: PricePoint[] = Array.from({ length: 100 }, (_, i) => ({
    date: new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10),
    close: 5000,
  }));
  const flatRes = computeRollingVolatilityAnalysis(flatPrices);
  assert.equal(flatRes.latestVol30d, 0);
  assert.equal(flatRes.latestVol90d, 0);
  assert.equal(flatRes.profile.tier, 'Rendah / Defensif');

  // Alternating +/-1% daily returns over 130 trading days -> daily std dev ≈ 1.017% -> annualized ≈ 16.14%
  const activePrices = buildAlternatingPrices(130, 0.01);
  const res = computeRollingVolatilityAnalysis(activePrices);
  assert.ok(res.series.length > 90);
  assert.ok(res.latestVol30d !== null && res.latestVol30d > 15 && res.latestVol30d < 17);
  assert.ok(res.latestVol90d !== null && res.latestVol90d > 15 && res.latestVol90d < 17);
  assert.equal(res.profile.trend, 'Stabil');
});

test('computeRollingVolatilityAnalysis handles insufficient history gracefully', () => {
  const shortPrices = buildAlternatingPrices(20, 0.02);
  const res = computeRollingVolatilityAnalysis(shortPrices);
  assert.equal(res.series.length, 0);
  assert.equal(res.latestVol30d, null);
  assert.equal(res.latestVol90d, null);
  assert.equal(res.profile.tier, 'Data Terbatas');
});

test('classifyVolatilityProfile detects rising short-term turbulence and threshold breach', () => {
  const risingHigh = classifyVolatilityProfile(34.5, 22.0, 25);
  assert.equal(risingHigh.tier, 'Tinggi / Agresif');
  assert.equal(risingHigh.trend, 'Meningkat');
  assert.equal(risingHigh.exceedsLimit, true);
  assert.equal(risingHigh.tone, 'warning');
  assert.match(risingHigh.guidance, /Melewati batas nyaman/);

  const coolingMod = classifyVolatilityProfile(19.0, 25.0, 25);
  assert.equal(coolingMod.tier, 'Moderat / Seimbang');
  assert.equal(coolingMod.trend, 'Mereda');
  assert.equal(coolingMod.exceedsLimit, false);

  const extreme = classifyVolatilityProfile(48.2, 42.0, 25);
  assert.equal(extreme.tier, 'Ekstrem / Spekulatif');
  assert.equal(extreme.tone, 'negative');
});

test('computeRollingVolatilityFromReturns aligns IHSG benchmark 30-day rolling volatility and lookback slicing', () => {
  const start = new Date('2025-01-01T00:00:00Z');
  const returns = Array.from({ length: 160 }, (_, i) => ({
    date: new Date(start.getTime() + i * 86_400_000).toISOString().slice(0, 10),
    ret: i > 120 ? (i % 2 === 0 ? 0.025 : -0.025) : i % 2 === 0 ? 0.008 : -0.008,
  }));
  const benchPrices = buildAlternatingPrices(161, 0.006);

  const res = computeRollingVolatilityFromReturns(returns, benchPrices, 30);
  const last = res.series[res.series.length - 1];
  assert.ok(last.vol30d !== null && last.vol90d !== null);
  assert.ok(last.vol30d > last.vol90d, 'Recent spike must elevate 30D vol above 90D vol');
  assert.equal(res.profile.trend, 'Meningkat');
  assert.ok(last.ihsgVol30d !== null && last.ihsgVol30d > 0);

  const sliced3m = filterSeriesByLookback(res.series, '3M');
  assert.equal(sliced3m.length, 63);
  const slicedAll = filterSeriesByLookback(res.series, 'ALL');
  assert.equal(slicedAll.length, res.series.length);
});

test('buildHoldingsVolatilitySummaries builds per-holding volatility table accurately', () => {
  const lowVol = buildAlternatingPrices(120, 0.005);
  const highVol = buildAlternatingPrices(120, 0.03);
  const summaries = buildHoldingsVolatilitySummaries(
    [
      { symbol: 'BBCA', assetName: 'Bank Central Asia', sectorName: 'Keuangan', weightPct: 60 },
      { symbol: 'BBRI', assetName: 'Bank Rakyat Indonesia', sectorName: 'Keuangan', weightPct: 40 },
    ],
    { BBCA: lowVol, BBRI: highVol },
    25
  );

  assert.equal(summaries.length, 2);
  assert.equal(summaries[0].symbol, 'BBCA');
  assert.equal(summaries[0].profile.tier, 'Rendah / Defensif');
  assert.equal(summaries[1].symbol, 'BBRI');
  assert.equal(summaries[1].profile.tier, 'Ekstrem / Spekulatif');
  assert.equal(summaries[1].profile.exceedsLimit, true);
});
