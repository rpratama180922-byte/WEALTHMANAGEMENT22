import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateHoldingAlertRule,
  evaluatePortfolioAlertRules,
  computeRuleProximity,
  type PortfolioAlertRule,
  type HoldingAlertSnapshot,
} from './portfolioAlerts.ts';

const baseHoldings: HoldingAlertSnapshot[] = [
  {
    symbol: 'BBCA',
    assetName: 'PT Bank Central Asia Tbk',
    units: 5500,
    avgCost: 9350,
    marketPrice: 9000,
    unrealizedPnl: -1_925_000,
    unrealizedPnlPct: -3.74,
  },
  {
    symbol: 'BMRI',
    assetName: 'PT Bank Mandiri Tbk',
    units: 6000,
    avgCost: 5950,
    marketPrice: 7140,
    unrealizedPnl: 7_140_000,
    unrealizedPnlPct: 20.0,
  },
  {
    symbol: 'TLKM',
    assetName: 'PT Telkom Indonesia Tbk',
    units: 0,
    avgCost: 2820,
    marketPrice: 2700,
    unrealizedPnl: 0,
    unrealizedPnlPct: 0,
  },
];

function makeRule(overrides: Partial<PortfolioAlertRule>): PortfolioAlertRule {
  return {
    id: 'rule-1',
    portfolioId: 'port-1',
    symbol: 'BBCA',
    direction: 'DROP_BELOW',
    metric: 'PRICE',
    thresholdValue: 9100,
    cooldownMinutes: 60,
    isActive: true,
    lastTriggeredAt: null,
    lastEvaluatedAt: null,
    note: null,
    createdAt: '2026-11-25T00:00:00.000Z',
    ...overrides,
  };
}

test('triggers DROP_BELOW PRICE alert when holding price falls at or below threshold', () => {
  const rule = makeRule({ symbol: 'BBCA', direction: 'DROP_BELOW', metric: 'PRICE', thresholdValue: 9000 });
  const res = evaluateHoldingAlertRule(rule, baseHoldings[0], Date.parse('2026-11-25T04:00:00Z'), () => 'notif-1');
  assert.equal(res.triggered, true);
  assert.equal(res.reason, 'TRIGGERED');
  assert.equal(res.notification?.severity, 'warning');
  assert.equal(res.notification?.observedPrice, 9000);
  assert.match(res.notification?.title ?? '', /Batas Penurunan BBCA/);
});

test('triggers TARGET_PROFIT_ABOVE PRICE and PNL_PCT alerts when profit targets are reached', () => {
  const priceRule = makeRule({
    id: 'r-price',
    symbol: 'BMRI',
    direction: 'TARGET_PROFIT_ABOVE',
    metric: 'PRICE',
    thresholdValue: 7000,
  });
  const pnlRule = makeRule({
    id: 'r-pnl',
    symbol: 'BMRI',
    direction: 'TARGET_PROFIT_ABOVE',
    metric: 'PNL_PCT',
    thresholdValue: 18,
  });

  const r1 = evaluateHoldingAlertRule(priceRule, baseHoldings[1], 1_700_000_000_000, () => 'n1');
  const r2 = evaluateHoldingAlertRule(pnlRule, baseHoldings[1], 1_700_000_000_000, () => 'n2');

  assert.equal(r1.triggered, true);
  assert.equal(r1.notification?.severity, 'positive');
  assert.equal(r2.triggered, true);
  assert.equal(r2.notification?.severity, 'positive');
  assert.match(r2.notification?.message ?? '', /\+20\.00%/);
});

test('triggers DROP_BELOW PNL_PCT stop-loss alert when unrealized loss breaches negative threshold', () => {
  const stopLossRule = makeRule({
    symbol: 'BBCA',
    direction: 'DROP_BELOW',
    metric: 'PNL_PCT',
    thresholdValue: -3.5,
  });
  const res = evaluateHoldingAlertRule(stopLossRule, baseHoldings[0], 1_700_000_000_000, () => 'n-sl');
  assert.equal(res.triggered, true);
  assert.equal(res.notification?.severity, 'warning');
  assert.match(res.notification?.title ?? '', /Stop-Loss P\/L BBCA/);
});

test('ignores inactive rules, closed positions (units <= 0), and enforces cooldown deduplication', () => {
  const inactive = makeRule({ id: 'r-inactive', isActive: false });
  assert.equal(evaluateHoldingAlertRule(inactive, baseHoldings[0]).reason, 'INACTIVE');

  const zeroUnits = makeRule({ id: 'r-zero', symbol: 'TLKM', thresholdValue: 3000 });
  assert.equal(evaluateHoldingAlertRule(zeroUnits, baseHoldings[2]).reason, 'NO_POSITION');

  const nowMs = Date.parse('2026-11-25T05:00:00Z');
  const withinCooldown = makeRule({
    id: 'r-cool',
    lastTriggeredAt: '2026-11-25T04:30:00Z',
    cooldownMinutes: 60,
  });
  assert.equal(evaluateHoldingAlertRule(withinCooldown, baseHoldings[0], nowMs).reason, 'COOLDOWN');

  const afterCooldown = makeRule({
    id: 'r-after',
    lastTriggeredAt: '2026-11-25T03:59:00Z',
    cooldownMinutes: 60,
  });
  assert.equal(evaluateHoldingAlertRule(afterCooldown, baseHoldings[0], nowMs).triggered, true);
});

test('evaluatePortfolioAlertRules updates timestamps idempotently across multiple rules', () => {
  const now1 = Date.parse('2026-11-25T05:00:00Z');
  const rules: PortfolioAlertRule[] = [
    makeRule({ id: 'r1', symbol: 'BBCA', direction: 'DROP_BELOW', metric: 'PRICE', thresholdValue: 9100 }),
    makeRule({ id: 'r2', symbol: 'BMRI', direction: 'TARGET_PROFIT_ABOVE', metric: 'PNL_PCT', thresholdValue: 15 }),
    makeRule({ id: 'r3', symbol: 'BMRI', direction: 'TARGET_PROFIT_ABOVE', metric: 'PRICE', thresholdValue: 8500 }),
  ];

  const pass1 = evaluatePortfolioAlertRules(rules, baseHoldings, now1);
  assert.equal(pass1.notifications.length, 2);
  assert.deepEqual(pass1.triggeredRuleIds, ['r1', 'r2']);
  assert.ok(pass1.updatedRules[0].lastTriggeredAt);
  assert.equal(pass1.updatedRules[2].lastTriggeredAt, null);

  // Immediate re-evaluation 1 minute later should not emit duplicate alerts
  const pass2 = evaluatePortfolioAlertRules(pass1.updatedRules, baseHoldings, now1 + 60_000);
  assert.equal(pass2.notifications.length, 0);
});

test('computeRuleProximity calculates distance to threshold accurately', () => {
  const priceRule = makeRule({ symbol: 'BMRI', direction: 'TARGET_PROFIT_ABOVE', metric: 'PRICE', thresholdValue: 7854 });
  const prox = computeRuleProximity(priceRule, baseHoldings[1]);
  assert.equal(prox.currentValue, 7140);
  assert.equal(prox.isConditionMet, false);
  assert.ok(prox.deltaPct !== null && Math.abs(prox.deltaPct - 10) < 0.01);
});
