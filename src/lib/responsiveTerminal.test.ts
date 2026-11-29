import assert from 'node:assert/strict';
import test from 'node:test';
import {
  sliceBarsByRange,
  computeVWAP,
  getAdaptiveChartHeight,
  computeMarketStripSnapshot,
  formatCompactVolume,
} from './responsiveTerminal.ts';

test('sliceBarsByRange slices trading history accurately while preserving >=2 bars and overlay alignment', () => {
  const bars = [
    { date: '2020-01-02', close: 100 },
    { date: '2024-11-25', close: 110 },
    { date: '2025-10-01', close: 120 },
    { date: '2026-06-01', close: 130 },
    { date: '2026-10-30', close: 135 },
    { date: '2026-11-20', close: 140 },
    { date: '2026-11-24', close: 142 },
    { date: '2026-11-25', close: 145 },
    { date: '2026-11-26', close: 148 },
    { date: '2026-11-27', close: 150 },
  ];

  const allRes = sliceBarsByRange(bars, 'ALL');
  assert.equal(allRes.bars.length, 10);
  assert.equal(allRes.startIndex, 0);

  const wRes = sliceBarsByRange(bars, '1W');
  assert.equal(wRes.bars.length, 5);
  assert.equal(wRes.startIndex, 5);
  assert.equal(wRes.bars[0].date, '2026-11-20');

  const dRes = sliceBarsByRange(bars, '1D');
  assert.equal(dRes.bars.length, 2);
  assert.equal(dRes.startIndex, 8);

  const mRes = sliceBarsByRange(bars, '1M');
  assert.equal(mRes.bars[0].date, '2026-10-30');
  assert.equal(mRes.bars.length, 6);

  const yRes = sliceBarsByRange(bars, '1Y');
  assert.equal(yRes.bars[0].date, '2026-06-01');
});

test('computeVWAP computes cumulative typical-price volume weighted average cleanly', () => {
  const res = computeVWAP([
    { high: 110, low: 90, close: 100, volume: 1000 }, // tp = 100
    { high: 120, low: 100, close: 110, volume: 2000 }, // tp = 110 -> (100*1000 + 110*2000)/3000 = 106.67
    { high: 120, low: 120, close: 120, volume: 0 }, // carries forward previous cumulative VWAP
  ]);
  assert.equal(res[0], 100);
  assert.equal(res[1], 106.67);
  assert.equal(res[2], 106.67);
});

test('getAdaptiveChartHeight enforces compact mobile chart bounds without altering desktop height', () => {
  assert.equal(getAdaptiveChartHeight(380, false), 380);
  const mobileMain = getAdaptiveChartHeight(380, true);
  assert.ok(mobileMain >= 230 && mobileMain <= 280);

  const mobileSub = getAdaptiveChartHeight(240, true);
  assert.ok(mobileSub >= 175 && mobileSub <= 220);

  assert.equal(getAdaptiveChartHeight(320, true, 250), 250);
});

test('computeMarketStripSnapshot aggregates volume, market cap, A/D breadth, and WIB session status', () => {
  const mockOverview = {
    indices: [
      {
        symbol: '^JKSE',
        name: 'IHSG',
        description: null,
        close: 7350.25,
        prevClose: 7300,
        change: 50.25,
        changePct: 0.69,
        priceDate: '2026-11-27',
        sourceProvider: 'IDX',
        sparkline: [],
      },
    ],
    usdIdr: null,
    topGainers: [],
    topLosers: [],
    mostActive: [],
    freshness: { latestDate: '2026-11-27', isStale: false, daysOld: 0 },
  };
  const mockStocks = [
    { volume: 1_500_000_000, tradingValue: 2e12, marketCap: 900e12, changePct: 1.5 },
    { volume: 500_000_000, tradingValue: 1e12, marketCap: 400e12, changePct: -0.8 },
    { volume: 200_000_000, tradingValue: 5e11, marketCap: 100e12, changePct: 0 },
  ] as Parameters<typeof computeMarketStripSnapshot>[1];

  // Friday 10:30 WIB (03:30 UTC) -> BEI Buka
  const fridayMorningUtc = new Date('2026-11-27T03:30:00Z');
  const snap = computeMarketStripSnapshot(mockOverview, mockStocks, fridayMorningUtc);
  assert.equal(snap.ihsgClose, 7350.25);
  assert.equal(snap.advancers, 1);
  assert.equal(snap.decliners, 1);
  assert.equal(snap.unchanged, 1);
  assert.equal(snap.totalVolume, 2_200_000_000);
  assert.equal(snap.totalMarketCap, 1400e12);
  assert.equal(snap.marketStatusLabel, 'BEI Buka');
  assert.equal(snap.isMarketOpen, true);

  // Sunday 10:30 WIB -> Pasar Tutup
  const sundaySnap = computeMarketStripSnapshot(mockOverview, mockStocks, new Date('2026-11-29T03:30:00Z'));
  assert.equal(sundaySnap.marketStatusLabel, 'Pasar Tutup');
  assert.equal(sundaySnap.isMarketOpen, false);

  assert.equal(formatCompactVolume(2_200_000_000), '2.20B');
  assert.equal(formatCompactVolume(15_400_000), '15.4M');
});
