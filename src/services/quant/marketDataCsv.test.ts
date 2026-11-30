import test from 'node:test';
import assert from 'node:assert/strict';
import { CsvMarketDataError, parseMarketDataCsv } from './marketDataCsv.ts';

test('parses daily OHLCV CSV and preserves adjusted close independently', () => {
  const result = parseMarketDataCsv(
    'Date,Open,High,Low,Close,Adj Close,Volume\r\n2026-01-02,100,110,95,105,102,1200\r\n'
  );
  assert.equal(result.rowsTotal, 1);
  assert.deepEqual(result.rejectedRows, []);
  assert.deepEqual(result.bars[0], {
    date: '2026-01-02',
    open: 100,
    high: 110,
    low: 95,
    close: 105,
    adjClose: 102,
    volume: 1200,
  });
});

test('rejects invalid rows with source line numbers while retaining valid rows', () => {
  const result = parseMarketDataCsv(
    'date,open,high,low,close,adjusted close,volume\n2026-02-30,1,2,1,2,2,10\n2026-01-02,1,2,1,2,1.8,10\n2026-01-03,1,2,1,2,2,1,extra'
  );
  assert.equal(result.bars.length, 1);
  assert.deepEqual(result.rejectedRows.map((row) => row.line), [2, 4]);
});

test('supports quoted CSV fields and escaped quotes', () => {
  const result = parseMarketDataCsv(
    'date,open,high,low,close,adjclose,volume,note\n2026-01-02,1,2,1,2,2,10,"close, adjusted ""price"""'
  );
  assert.equal(result.bars.length, 1);
});

test('rejects ambiguous or incomplete CSV headers and malformed quoting', () => {
  assert.throws(() => parseMarketDataCsv('date,open,high,low,close,volume\n2026-01-02,1,2,1,2,10'), CsvMarketDataError);
  assert.throws(
    () => parseMarketDataCsv('date,open,high,low,close,adjclose,volume\n2026-01-02,1,2,1,2,2,"10'),
    CsvMarketDataError
  );
});
