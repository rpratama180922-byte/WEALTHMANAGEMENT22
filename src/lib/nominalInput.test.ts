import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatDotNumber,
  parseDotNumber,
  computeFormattedCaretPosition,
} from './nominalInput.ts';

test('formatDotNumber formats IDR integer nominals with dot thousand separators', () => {
  assert.equal(formatDotNumber(0), '0');
  assert.equal(formatDotNumber(500), '500');
  assert.equal(formatDotNumber(9350), '9.350');
  assert.equal(formatDotNumber(10000000), '10.000.000');
  assert.equal(formatDotNumber('250000000'), '250.000.000');
  assert.equal(formatDotNumber('001500000'), '1.500.000');
  assert.equal(formatDotNumber(''), '');
  assert.equal(formatDotNumber(null), '');
});

test('formatDotNumber handles decimals using comma and negative numbers when allowed', () => {
  assert.equal(formatDotNumber(1250.75, { allowDecimal: true }), '1.250,75');
  assert.equal(formatDotNumber('1000,', { allowDecimal: true }), '1.000,');
  assert.equal(formatDotNumber(-15000, { allowNegative: true }), '-15.000');
  assert.equal(formatDotNumber('-8,5', { allowDecimal: true, allowNegative: true }), '-8,5');
});

test('parseDotNumber strips dots and converts formatted strings to clean numbers', () => {
  assert.deepEqual(parseDotNumber('10.000.000'), {
    rawNumericString: '10000000',
    numericValue: 10_000_000,
    displayValue: '10.000.000',
  });
  assert.deepEqual(parseDotNumber('Rp 50.000.000'), {
    rawNumericString: '50000000',
    numericValue: 50_000_000,
    displayValue: '50.000.000',
  });
  assert.deepEqual(parseDotNumber(''), {
    rawNumericString: '',
    numericValue: null,
    displayValue: '',
  });
});

test('parseDotNumber preserves decimals with comma when allowDecimal=true', () => {
  const res = parseDotNumber('1.250,5', { allowDecimal: true });
  assert.equal(res.numericValue, 1250.5);
  assert.equal(res.rawNumericString, '1250.5');
  assert.equal(res.displayValue, '1.250,5');
});

test('computeFormattedCaretPosition keeps caret right after typed digit across inserted dots', () => {
  // User had "100" and typed "0" -> "1000" (caret at 4), formatted becomes "1.000" (caret should be 5)
  assert.equal(computeFormattedCaretPosition('1000', 4, '1.000'), 5);
  // User edited middle of "1.000.000" -> inserted "5" after "1." -> "1.5000.000" (caret 3) -> formatted "15.000.000" (caret 2)
  assert.equal(computeFormattedCaretPosition('1.5000.000', 3, '15.000.000'), 2);
});
