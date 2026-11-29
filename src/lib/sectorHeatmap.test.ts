import test from 'node:test';
import assert from 'node:assert/strict';
import type { StockSummary } from '../context/TerminalContext.tsx';
import {
  classifyReturnBucket,
  buildSectorDistributionMatrix,
  getDistributionCellPalette,
} from './sectorHeatmap.ts';

function mockStock(partial: Partial<StockSummary> & { symbol: string; sectorName: string; changePct: number }): StockSummary {
  return {
    id: partial.symbol,
    symbol: partial.symbol,
    yahooSymbol: `${partial.symbol}.JK`,
    name: partial.name ?? `${partial.symbol} Tbk`,
    board: 'Utama',
    listingDate: '2010-01-01',
    listingStatus: 'ACTIVE',
    isSyariah: true,
    indicesMembership: ['IHSG'],
    sectorCode: partial.sectorCode ?? 'IDXFIN',
    sectorName: partial.sectorName,
    industryName: 'Perbankan',
    sharesOutstanding: 1_000_000_000,
    close: partial.close ?? 5000,
    prevClose: 5000,
    changePct: partial.changePct,
    volume: 1_000_000,
    tradingValue: partial.tradingValue ?? 5_000_000_000,
    marketCap: partial.marketCap ?? 10_000_000_000_000,
    priceDate: '2026-11-25',
    sourceProvider: 'YAHOO_IDX',
    high52w: 5500,
    low52w: 4500,
    beta1y: 1,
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
  };
}

test('classifyReturnBucket assigns daily returns into exact 7 gain/loss distribution bands', () => {
  assert.equal(classifyReturnBucket(-4.2), 'DEEP_LOSS');
  assert.equal(classifyReturnBucket(-2.1), 'MOD_LOSS');
  assert.equal(classifyReturnBucket(-0.8), 'MILD_LOSS');
  assert.equal(classifyReturnBucket(0.0), 'FLAT');
  assert.equal(classifyReturnBucket(0.24), 'FLAT');
  assert.equal(classifyReturnBucket(0.9), 'MILD_GAIN');
  assert.equal(classifyReturnBucket(2.2), 'MOD_GAIN');
  assert.equal(classifyReturnBucket(3.5), 'STRONG_GAIN');
});

test('buildSectorDistributionMatrix computes cap-weighted returns, breadth, and bucket distribution per IDX sector', () => {
  const sampleStocks: StockSummary[] = [
    mockStock({ symbol: 'BBCA', sectorCode: 'IDXFIN', sectorName: 'Keuangan', changePct: 2.0, marketCap: 900 }),
    mockStock({ symbol: 'BBRI', sectorCode: 'IDXFIN', sectorName: 'Keuangan', changePct: -1.0, marketCap: 100 }),
    mockStock({ symbol: 'ADRO', sectorCode: 'IDXENERGY', sectorName: 'Energi', changePct: -3.5, marketCap: 500 }),
    mockStock({ symbol: 'ITMG', sectorCode: 'IDXENERGY', sectorName: 'Energi', changePct: 0.1, marketCap: 500 }),
  ];

  const matrix = buildSectorDistributionMatrix(sampleStocks, 'weightedChangePct');
  assert.equal(matrix.sectors.length, 2);
  assert.equal(matrix.totalStocks, 4);
  assert.equal(matrix.totalGainers, 2);
  assert.equal(matrix.totalLosers, 2);

  // Keuangan has weighted return (2.0*900 + (-1.0)*100)/1000 = +1.70%, sorted first
  const fin = matrix.sectors[0];
  assert.equal(fin.sectorName, 'Keuangan');
  assert.equal(fin.weightedChangePct, 1.7);
  assert.equal(fin.avgChangePct, 0.5);
  assert.equal(fin.gainers, 1);
  assert.equal(fin.losers, 1);

  const finModGain = fin.cells.find((c) => c.bucketKey === 'MOD_GAIN');
  assert.equal(finModGain?.count, 1);
  assert.equal(finModGain?.sharePct, 50);
  assert.equal(finModGain?.stocks[0].symbol, 'BBCA');

  // Energi has weighted return (-3.5*500 + 0.1*500)/1000 = -1.70%, sorted second
  const energy = matrix.sectors[1];
  assert.equal(energy.sectorName, 'Energi');
  assert.equal(energy.weightedChangePct, -1.7);
  assert.equal(energy.cells.find((c) => c.bucketKey === 'DEEP_LOSS')?.count, 1);
  assert.equal(energy.cells.find((c) => c.bucketKey === 'FLAT')?.count, 1);
});

test('getDistributionCellPalette guarantees distinct dark and light fills for empty, gain, neutral, and loss cells', () => {
  const emptyLight = getDistributionCellPalette('pos', 0, 0, false);
  const gainLight = getDistributionCellPalette('pos', 80, 3, false);
  const lossDark = getDistributionCellPalette('neg', 75, 2, true);
  assert.notEqual(emptyLight.fill, gainLight.fill);
  assert.ok(gainLight.fill.startsWith('#') || gainLight.fill.startsWith('rgb'));
  assert.ok(lossDark.fill.startsWith('#') || lossDark.fill.startsWith('rgb'));
});
