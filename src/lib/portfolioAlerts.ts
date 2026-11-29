export type AlertRuleDirection = 'DROP_BELOW' | 'TARGET_PROFIT_ABOVE';
export type AlertRuleMetric = 'PRICE' | 'PNL_PCT';
export type AlertSeverity = 'warning' | 'positive';

export interface PortfolioAlertRule {
  id: string;
  portfolioId: string;
  symbol: string;
  direction: AlertRuleDirection;
  metric: AlertRuleMetric;
  thresholdValue: number;
  cooldownMinutes: number;
  isActive: boolean;
  lastTriggeredAt: string | null;
  lastEvaluatedAt: string | null;
  note: string | null;
  createdAt: string;
}

export interface PortfolioNotificationEvent {
  id: string;
  portfolioId: string;
  ruleId: string;
  symbol: string;
  direction: AlertRuleDirection;
  metric: AlertRuleMetric;
  thresholdValue: number;
  observedPrice: number;
  observedPnlPct: number | null;
  severity: AlertSeverity;
  title: string;
  message: string;
  isRead: boolean;
  readAt: string | null;
  triggeredAt: string;
}

export interface HoldingAlertSnapshot {
  symbol: string;
  assetName?: string;
  units: number;
  avgCost: number;
  marketPrice: number | null;
  unrealizedPnl: number | null;
  unrealizedPnlPct: number | null;
}

export interface SingleRuleEvaluationResult {
  triggered: boolean;
  reason: 'INACTIVE' | 'NO_POSITION' | 'MISSING_PRICE' | 'MISSING_PNL' | 'COOLDOWN' | 'NOT_MET' | 'TRIGGERED';
  observedValue: number | null;
  notification?: PortfolioNotificationEvent;
}

function formatRupiahPlain(val: number): string {
  return `Rp ${new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 }).format(Math.round(val))}`;
}

function formatPctPlain(val: number): string {
  const sign = val > 0 ? '+' : '';
  return `${sign}${val.toFixed(2)}%`;
}

export function isAlertConditionMet(
  direction: AlertRuleDirection,
  observedValue: number,
  thresholdValue: number
): boolean {
  if (!Number.isFinite(observedValue) || !Number.isFinite(thresholdValue)) return false;
  if (direction === 'DROP_BELOW') {
    return observedValue <= thresholdValue;
  }
  return observedValue >= thresholdValue;
}

export function evaluateHoldingAlertRule(
  rule: PortfolioAlertRule,
  holding: HoldingAlertSnapshot | undefined,
  nowMs: number = Date.now(),
  createId: () => string = () => `notif-${nowMs}-${Math.random().toString(36).slice(2, 8)}`
): SingleRuleEvaluationResult {
  if (!rule.isActive) {
    return { triggered: false, reason: 'INACTIVE', observedValue: null };
  }
  if (!holding || holding.units <= 0) {
    return { triggered: false, reason: 'NO_POSITION', observedValue: null };
  }
  if (holding.marketPrice === null || !Number.isFinite(holding.marketPrice) || holding.marketPrice <= 0) {
    return { triggered: false, reason: 'MISSING_PRICE', observedValue: null };
  }

  const observedValue = rule.metric === 'PRICE' ? holding.marketPrice : holding.unrealizedPnlPct;

  if (observedValue === null || !Number.isFinite(observedValue)) {
    return { triggered: false, reason: 'MISSING_PNL', observedValue: null };
  }

  const conditionMet = isAlertConditionMet(rule.direction, observedValue, rule.thresholdValue);
  if (!conditionMet) {
    return { triggered: false, reason: 'NOT_MET', observedValue };
  }

  if (rule.lastTriggeredAt) {
    const lastMs = new Date(rule.lastTriggeredAt).getTime();
    const cooldownMs = Math.max(0, rule.cooldownMinutes) * 60_000;
    if (Number.isFinite(lastMs) && cooldownMs > 0 && nowMs - lastMs < cooldownMs) {
      return { triggered: false, reason: 'COOLDOWN', observedValue };
    }
  }

  const triggeredAt = new Date(nowMs).toISOString();
  const severity: AlertSeverity = rule.direction === 'TARGET_PROFIT_ABOVE' ? 'positive' : 'warning';
  const symbol = rule.symbol.toUpperCase();

  let title: string;
  let message: string;

  if (rule.direction === 'DROP_BELOW') {
    if (rule.metric === 'PRICE') {
      title = `Batas Penurunan ${symbol} Terlewati`;
      message = `Harga ${symbol} saat ini ${formatRupiahPlain(holding.marketPrice)} telah menyentuh atau turun di bawah ambang batas ${formatRupiahPlain(rule.thresholdValue)}.`;
    } else {
      title = `Stop-Loss P/L ${symbol} Terpicu`;
      message = `Unrealized P/L ${symbol} saat ini ${formatPctPlain(observedValue)} (${formatRupiahPlain(holding.marketPrice)}) melewati batas penurunan ${formatPctPlain(rule.thresholdValue)}.`;
    }
  } else {
    if (rule.metric === 'PRICE') {
      title = `Target Profit Harga ${symbol} Tercapai`;
      message = `Harga ${symbol} mencapai ${formatRupiahPlain(holding.marketPrice)} dan melampaui target profit ${formatRupiahPlain(rule.thresholdValue)}.`;
    } else {
      title = `Target Profit P/L ${symbol} Tercapai`;
      message = `Unrealized P/L ${symbol} mencapai ${formatPctPlain(observedValue)} (${formatRupiahPlain(holding.marketPrice)}) dan memenuhi target profit ${formatPctPlain(rule.thresholdValue)}.`;
    }
  }

  return {
    triggered: true,
    reason: 'TRIGGERED',
    observedValue,
    notification: {
      id: createId(),
      portfolioId: rule.portfolioId,
      ruleId: rule.id,
      symbol,
      direction: rule.direction,
      metric: rule.metric,
      thresholdValue: rule.thresholdValue,
      observedPrice: holding.marketPrice,
      observedPnlPct: holding.unrealizedPnlPct,
      severity,
      title,
      message,
      isRead: false,
      readAt: null,
      triggeredAt,
    },
  };
}

export function evaluatePortfolioAlertRules(
  rules: PortfolioAlertRule[],
  holdings: HoldingAlertSnapshot[],
  nowMs: number = Date.now(),
  createId?: () => string
): {
  notifications: PortfolioNotificationEvent[];
  updatedRules: PortfolioAlertRule[];
  triggeredRuleIds: string[];
} {
  const holdingBySymbol = new Map<string, HoldingAlertSnapshot>();
  for (const h of holdings) {
    holdingBySymbol.set(h.symbol.toUpperCase(), h);
  }

  const nowIso = new Date(nowMs).toISOString();
  const notifications: PortfolioNotificationEvent[] = [];
  const triggeredRuleIds: string[] = [];

  const updatedRules = rules.map((rule) => {
    const holding = holdingBySymbol.get(rule.symbol.toUpperCase());
    const result = evaluateHoldingAlertRule(rule, holding, nowMs, createId);

    if (result.triggered && result.notification) {
      notifications.push(result.notification);
      triggeredRuleIds.push(rule.id);
      return {
        ...rule,
        lastTriggeredAt: nowIso,
        lastEvaluatedAt: nowIso,
      };
    }

    return {
      ...rule,
      lastEvaluatedAt: nowIso,
    };
  });

  return { notifications, updatedRules, triggeredRuleIds };
}

export function computeRuleProximity(
  rule: Pick<PortfolioAlertRule, 'direction' | 'metric' | 'thresholdValue'>,
  holding: HoldingAlertSnapshot | undefined
): {
  currentValue: number | null;
  delta: number | null;
  deltaPct: number | null;
  isConditionMet: boolean;
} {
  if (!holding || holding.units <= 0 || holding.marketPrice === null || holding.marketPrice <= 0) {
    return { currentValue: null, delta: null, deltaPct: null, isConditionMet: false };
  }

  const currentValue = rule.metric === 'PRICE' ? holding.marketPrice : holding.unrealizedPnlPct;
  if (currentValue === null || !Number.isFinite(currentValue)) {
    return { currentValue: null, delta: null, deltaPct: null, isConditionMet: false };
  }

  const met = isAlertConditionMet(rule.direction, currentValue, rule.thresholdValue);
  const delta = rule.thresholdValue - currentValue;
  const deltaPct =
    rule.metric === 'PRICE' && currentValue > 0
      ? ((rule.thresholdValue - currentValue) / currentValue) * 100
      : delta;

  return {
    currentValue,
    delta,
    deltaPct,
    isConditionMet: met,
  };
}
