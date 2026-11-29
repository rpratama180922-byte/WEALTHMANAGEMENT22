import test from 'node:test';
import assert from 'node:assert/strict';
import { DataNormalizationService, DataValidationService } from './validation';

test('DataValidationService rejects invalid OHLC and duplicate bars', () => {
  const valid = DataNormalizationService.normalizeBar({
    symbol: 'BBCA.JK',
    timestampSec: 1740960000,
    open: 9500,
    high: 9700,
    low: 9450,
    close: 9650,
    volume: 45_000_000,
    sourceProvider: 'YAHOO_IDX',
  });
  assert.ok(valid);
  assert.equal(valid.symbol, 'BBCA');

  const outcome = DataValidationService.validateBars(
    [
      valid,
      { ...valid }, // duplicate
      { ...valid, priceDate: '2025-03-04', close: -100 }, // invalid negative price
      { ...valid, priceDate: '2025-03-05', high: 9000, low: 9500 }, // high < low
    ],
    new Date('2025-03-06T00:00:00Z')
  );

  assert.equal(outcome.validBars.length, 1);
  assert.equal(outcome.rejectedCount, 3);
  assert.equal(outcome.issues.length, 3);
});

test('DataNormalizationService.applyRealtimeMetaToBars updates live intraday bar while preserving OHLC invariants', () => {
  const baseBar = DataNormalizationService.normalizeBar({
    symbol: '^JKSE',
    timestampSec: 1795572000, // 2026-11-25 02:00 UTC (09:00 WIB)
    open: 5240,
    high: 5245,
    low: 5220,
    close: 5225,
    volume: 1000,
    sourceProvider: 'YAHOO_IDX',
  });
  assert.ok(baseBar);

  const updated = DataNormalizationService.applyRealtimeMetaToBars([baseBar], '^JKSE', {
    regularMarketPrice: 5216.79,
    regularMarketTime: 1795573440,
    regularMarketDayHigh: 5248,
    regularMarketDayLow: 5210.5,
    regularMarketVolume: 2500,
  });

  assert.equal(updated.length, 1);
  assert.equal(updated[0].close, 5216.79);
  assert.equal(updated[0].high, 5248);
  assert.equal(updated[0].low, 5210.5);
  assert.equal(updated[0].volume, 2500);

  const validation = DataValidationService.validateBars(updated, new Date('2026-11-26T00:00:00Z'));
  assert.equal(validation.validBars.length, 1);
  assert.equal(validation.rejectedCount, 0);
});
