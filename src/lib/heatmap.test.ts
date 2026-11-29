import test from 'node:test';
import assert from 'node:assert/strict';
import { buildHeatmapHierarchyData, getHeatmapTilePalette } from './heatmap';
import type { StockSummary } from '../context/TerminalContext';

function makeStock(partial: Partial<StockSummary> & Pick<StockSummary, 'symbol' | 'sectorName' | 'sectorCode'>): StockSummary {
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
    ratios: null,
    technicals: {
      rsi14: 50,
      sma20: 5000,
      sma50: 5000,
      sma200: 5000,
      macd: 0,
      macdSignal: 0,
      goldenCross: false,
      deathCross: false,
      volumeBreakout: false,
      momentum20dPct: 0,
    },
    ...partial,
  };
}

test('buildHeatmapHierarchyData groups by IDX sector and computes market-cap-weighted performance', () => {
  const sample: StockSummary[] = [
    makeStock({
      symbol: 'BBCA',
      sectorCode: 'IDXFIN',
      sectorName: 'Keuangan',
      marketCap: 700_000_000_000_000,
      tradingValue: 400_000_000_000,
      changePct: 2.0,
    }),
    makeStock({
      symbol: 'BBRI',
      sectorCode: 'IDXFIN',
      sectorName: 'Keuangan',
      marketCap: 300_000_000_000_000,
      tradingValue: 600_000_000_000,
      changePct: -2.0,
    }),
    makeStock({
      symbol: 'UNVR',
      sectorCode: 'IDXNONCYC',
      sectorName: 'Barang Konsumen Primer',
      marketCap: 60_000_000_000_000,
      tradingValue: 0,
      changePct: 3.5,
    }),
  ];

  const byMcap = buildHeatmapHierarchyData(sample, 'marketCap', 'ALL');
  assert.equal(byMcap.sectors.length, 2);
  assert.equal(byMcap.gainers, 2);
  assert.equal(byMcap.losers, 1);
  assert.equal(byMcap.sectors[0].name, 'Keuangan');
  // 0.7 * 2.0 + 0.3 * (-2.0) = 1.4 - 0.6 = +0.8%
  assert.ok(Math.abs(byMcap.sectors[0].weightedChangePct - 0.8) < 1e-6);

  const byTval = buildHeatmapHierarchyData(sample, 'tradingValue', 'ALL');
  // BBRI has larger tradingValue than BBCA
  assert.equal(byTval.sectors[0].children[0].symbol, 'BBRI');
  // UNVR with 0 tradingValue still receives positive fallback sizeValue for treemap layout
  assert.ok(byTval.sectors[1].children[0].sizeValue > 0);

  const finOnly = buildHeatmapHierarchyData(sample, 'marketCap', 'Keuangan');
  assert.equal(finOnly.sectors.length, 1);
  assert.equal(finOnly.sectors[0].children.length, 2);
});

test('getHeatmapTilePalette maps gainers, neutrals, and losers with valid contrast', () => {
  const darkGain = getHeatmapTilePalette(3.2, true);
  const darkLoss = getHeatmapTilePalette(-2.8, true);
  const darkFlat = getHeatmapTilePalette(0, true);
  assert.notEqual(darkGain.fill, darkLoss.fill);
  assert.equal(darkGain.textPrimary, '#FFFFFF');
  assert.equal(darkLoss.textPrimary, '#FFFFFF');
  assert.equal(darkFlat.textPrimary, '#E8EEF5');

  const lightMild = getHeatmapTilePalette(0.3, false);
  const lightStrong = getHeatmapTilePalette(-3.0, false);
  assert.equal(lightMild.textPrimary, '#17263A');
  assert.equal(lightStrong.textPrimary, '#FFFFFF');
});
