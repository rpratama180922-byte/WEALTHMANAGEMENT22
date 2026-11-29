export type CostBasisMethod = 'AVG_COST' | 'FIFO';

export type TxType =
  | 'BUY'
  | 'SELL'
  | 'DEPOSIT'
  | 'WITHDRAWAL'
  | 'DIVIDEND'
  | 'INTEREST'
  | 'FEE'
  | 'TAX'
  | 'STOCK_SPLIT'
  | 'REVERSE_SPLIT'
  | 'RIGHTS_ISSUE'
  | 'BONUS_SHARES'
  | 'TRANSFER_IN'
  | 'TRANSFER_OUT';

export interface LedgerTransaction {
  id: string;
  symbol?: string | null;
  assetName?: string | null;
  sectorName?: string | null;
  txType: TxType;
  txDate: string; // ISO string or YYYY-MM-DD
  units: number; // shares (1 lot = 100 shares)
  price: number; // IDR per share
  feeAmount: number;
  taxAmount: number;
  splitRatio?: number | null; // newShares / oldShares, e.g. 5 for 1:5 split, 0.2 for 5:1 reverse
  notes?: string | null;
}

export interface FifoLot {
  units: number;
  costPerShare: number;
  acquiredDate: string;
}

export interface ReconciledHolding {
  symbol: string;
  assetName: string;
  sectorName: string;
  units: number;
  lots: number;
  avgCost: number;
  costBasisTotal: number;
  marketPrice: number | null;
  marketValue: number | null;
  unrealizedPnl: number | null;
  unrealizedPnlPct: number | null;
  realizedPnl: number;
  dividendReceived: number;
  yieldOnCostPct: number | null;
  weightPct: number | null;
  fifoLots: FifoLot[];
}

export interface LedgerReconciliationResult {
  costBasisMethod: CostBasisMethod;
  cashBalance: number;
  netExternalCashflow: number;
  investedCostBasis: number;
  equityValue: number;
  totalValue: number;
  realizedPnl: number;
  unrealizedPnl: number;
  dividendIncome: number;
  interestIncome: number;
  totalFeesAndTaxes: number;
  totalReturnAmount: number;
  totalReturnPct: number | null;
  holdings: ReconciledHolding[];
  hasMissingPrices: boolean;
}

export class LedgerValidationError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'LedgerValidationError';
    this.code = code;
  }
}

export function validateTransactionInput(
  tx: Omit<LedgerTransaction, 'id'>,
  currentHoldingUnits: number,
  allowShortPositions = false
): void {
  if (!tx.txDate || Number.isNaN(new Date(tx.txDate).getTime())) {
    throw new LedgerValidationError('INVALID_DATE', 'Tanggal transaksi tidak valid.');
  }
  if (tx.feeAmount < 0 || tx.taxAmount < 0) {
    throw new LedgerValidationError('NEGATIVE_FEE', 'Biaya atau pajak tidak boleh bernilai negatif.');
  }
  if (['BUY', 'SELL', 'TRANSFER_IN', 'TRANSFER_OUT', 'RIGHTS_ISSUE'].includes(tx.txType)) {
    if (!tx.symbol) {
      throw new LedgerValidationError('MISSING_SYMBOL', 'Kode saham (ticker) wajib diisi.');
    }
    if (!Number.isFinite(tx.units) || tx.units <= 0) {
      throw new LedgerValidationError('INVALID_UNITS', 'Jumlah unit saham harus lebih besar dari 0.');
    }
    if (!Number.isFinite(tx.price) || tx.price < 0) {
      throw new LedgerValidationError('INVALID_PRICE', 'Harga eksekusi tidak valid.');
    }
  }
  if ((tx.txType === 'SELL' || tx.txType === 'TRANSFER_OUT') && !allowShortPositions) {
    if (tx.units > currentHoldingUnits + 1e-8) {
      throw new LedgerValidationError(
        'INSUFFICIENT_UNITS',
        `Penjualan ${tx.units} lembar ${tx.symbol} melebihi kepemilikan tersedia (${currentHoldingUnits} lembar).`
      );
    }
  }
  if (['DEPOSIT', 'WITHDRAWAL', 'DIVIDEND', 'INTEREST', 'FEE', 'TAX'].includes(tx.txType)) {
    if (!Number.isFinite(tx.price) || tx.price < 0) {
      throw new LedgerValidationError('INVALID_AMOUNT', 'Nominal transaksi tidak valid.');
    }
  }
  if (tx.txType === 'STOCK_SPLIT' || tx.txType === 'REVERSE_SPLIT' || tx.txType === 'BONUS_SHARES') {
    if (!tx.symbol) {
      throw new LedgerValidationError('MISSING_SYMBOL', 'Kode saham wajib diisi untuk aksi korporasi.');
    }
    if (!tx.splitRatio || tx.splitRatio <= 0) {
      throw new LedgerValidationError('INVALID_RATIO', 'Rasio aksi korporasi harus lebih besar dari 0.');
    }
  }
}

export function reconcilePortfolioLedger(
  transactions: LedgerTransaction[],
  marketPrices: Record<string, number | null | undefined>,
  costBasisMethod: CostBasisMethod = 'AVG_COST',
  allowShortPositions = false
): LedgerReconciliationResult {
  const sorted = [...transactions].sort((a, b) => {
    const dt = new Date(a.txDate).getTime() - new Date(b.txDate).getTime();
    if (dt !== 0) return dt;
    return a.id.localeCompare(b.id);
  });

  let cashBalance = 0;
  let netExternalCashflow = 0;
  let totalRealizedPnl = 0;
  let dividendIncome = 0;
  let interestIncome = 0;
  let totalFeesAndTaxes = 0;

  interface PositionState {
    symbol: string;
    assetName: string;
    sectorName: string;
    units: number;
    avgCost: number;
    fifoLots: FifoLot[];
    realizedPnl: number;
    dividendReceived: number;
  }

  const positions = new Map<string, PositionState>();

  const getOrCreatePos = (tx: LedgerTransaction): PositionState => {
    const sym = (tx.symbol || '').toUpperCase();
    let pos = positions.get(sym);
    if (!pos) {
      pos = {
        symbol: sym,
        assetName: tx.assetName || sym,
        sectorName: tx.sectorName || 'Lainnya',
        units: 0,
        avgCost: 0,
        fifoLots: [],
        realizedPnl: 0,
        dividendReceived: 0,
      };
      positions.set(sym, pos);
    } else {
      if (tx.assetName) pos.assetName = tx.assetName;
      if (tx.sectorName) pos.sectorName = tx.sectorName;
    }
    return pos;
  };

  for (const tx of sorted) {
    const sym = (tx.symbol || '').toUpperCase();
    const existingUnits = sym ? positions.get(sym)?.units ?? 0 : 0;
    validateTransactionInput(tx, existingUnits, allowShortPositions);

    totalFeesAndTaxes += tx.feeAmount + tx.taxAmount;

    switch (tx.txType) {
      case 'DEPOSIT': {
        const gross = tx.price * (tx.units > 0 ? tx.units : 1);
        const net = gross - tx.feeAmount - tx.taxAmount;
        cashBalance += net;
        netExternalCashflow += net;
        break;
      }
      case 'WITHDRAWAL': {
        const gross = tx.price * (tx.units > 0 ? tx.units : 1);
        cashBalance -= gross + tx.feeAmount + tx.taxAmount;
        netExternalCashflow -= gross;
        break;
      }
      case 'BUY':
      case 'RIGHTS_ISSUE':
      case 'TRANSFER_IN': {
        const pos = getOrCreatePos(tx);
        const gross = tx.units * tx.price;
        const totalCost = gross + tx.feeAmount + tx.taxAmount;
        const effectiveCostPerShare = totalCost / tx.units;

        if (tx.txType !== 'TRANSFER_IN') {
          cashBalance -= totalCost;
        } else {
          netExternalCashflow += totalCost;
        }

        const prevCostTotal = pos.units * pos.avgCost;
        const newUnits = pos.units + tx.units;
        pos.avgCost = newUnits > 0 ? (prevCostTotal + totalCost) / newUnits : 0;
        pos.units = newUnits;
        pos.fifoLots.push({
          units: tx.units,
          costPerShare: effectiveCostPerShare,
          acquiredDate: tx.txDate,
        });
        break;
      }
      case 'SELL':
      case 'TRANSFER_OUT': {
        const pos = getOrCreatePos(tx);
        const grossProceeds = tx.units * tx.price;
        const netProceeds = grossProceeds - tx.feeAmount - tx.taxAmount;

        if (tx.txType === 'SELL') {
          cashBalance += netProceeds;
        } else {
          netExternalCashflow -= netProceeds;
        }

        let costBasisSold = 0;
        if (costBasisMethod === 'FIFO') {
          let remainingToSell = tx.units;
          while (remainingToSell > 1e-8 && pos.fifoLots.length > 0) {
            const head = pos.fifoLots[0];
            const take = Math.min(head.units, remainingToSell);
            costBasisSold += take * head.costPerShare;
            head.units -= take;
            remainingToSell -= take;
            if (head.units <= 1e-8) {
              pos.fifoLots.shift();
            }
          }
          // Update weighted avgCost to reflect remaining FIFO lots
          const remUnits = pos.fifoLots.reduce((s, l) => s + l.units, 0);
          const remCost = pos.fifoLots.reduce((s, l) => s + l.units * l.costPerShare, 0);
          pos.units = remUnits;
          pos.avgCost = remUnits > 1e-8 ? remCost / remUnits : 0;
        } else {
          // Weighted Average Cost
          costBasisSold = tx.units * pos.avgCost;
          pos.units = Math.max(0, pos.units - tx.units);
          if (pos.units <= 1e-8) {
            pos.units = 0;
            pos.avgCost = 0;
            pos.fifoLots = [];
          } else {
            // Proportionally trim FIFO queue for consistency
            let remainingToSell = tx.units;
            while (remainingToSell > 1e-8 && pos.fifoLots.length > 0) {
              const head = pos.fifoLots[0];
              const take = Math.min(head.units, remainingToSell);
              head.units -= take;
              remainingToSell -= take;
              if (head.units <= 1e-8) pos.fifoLots.shift();
            }
          }
        }

        if (tx.txType === 'SELL') {
          const realized = netProceeds - costBasisSold;
          pos.realizedPnl += realized;
          totalRealizedPnl += realized;
        }
        break;
      }
      case 'DIVIDEND': {
        // Gross dividend amount can be supplied as (units * price) if units > 0, else price as lump sum
        const gross = tx.units > 0 ? tx.units * tx.price : tx.price;
        const net = gross - tx.feeAmount - tx.taxAmount;
        cashBalance += net;
        dividendIncome += net;
        if (sym) {
          const pos = getOrCreatePos(tx);
          pos.dividendReceived += net;
        }
        break;
      }
      case 'INTEREST': {
        const gross = tx.units > 0 ? tx.units * tx.price : tx.price;
        const net = gross - tx.feeAmount - tx.taxAmount;
        cashBalance += net;
        interestIncome += net;
        break;
      }
      case 'FEE':
      case 'TAX': {
        const amt = (tx.units > 0 ? tx.units * tx.price : tx.price) + tx.feeAmount + tx.taxAmount;
        cashBalance -= amt;
        break;
      }
      case 'STOCK_SPLIT':
      case 'REVERSE_SPLIT':
      case 'BONUS_SHARES': {
        const pos = getOrCreatePos(tx);
        const ratio = tx.splitRatio ?? 1;
        if (pos.units > 0 && ratio > 0) {
          pos.units = pos.units * ratio;
          pos.avgCost = pos.avgCost / ratio;
          pos.fifoLots = pos.fifoLots.map((l) => ({
            ...l,
            units: l.units * ratio,
            costPerShare: l.costPerShare / ratio,
          }));
        }
        break;
      }
    }
  }

  let investedCostBasis = 0;
  let equityValue = 0;
  let unrealizedPnl = 0;
  let hasMissingPrices = false;

  const holdingsList: ReconciledHolding[] = [];

  for (const pos of positions.values()) {
    if (pos.units <= 1e-8 && Math.abs(pos.realizedPnl) < 1e-4 && pos.dividendReceived <= 0) {
      continue;
    }
    const costBasisTotal = pos.units * pos.avgCost;
    const rawPrice = marketPrices[pos.symbol];
    const marketPrice = rawPrice !== undefined && rawPrice !== null && Number.isFinite(rawPrice) ? rawPrice : null;

    let marketValue: number | null = null;
    let posUnrealized: number | null = null;
    let posUnrealizedPct: number | null = null;

    if (pos.units > 1e-8) {
      investedCostBasis += costBasisTotal;
      if (marketPrice !== null) {
        marketValue = pos.units * marketPrice;
        posUnrealized = marketValue - costBasisTotal;
        posUnrealizedPct = costBasisTotal > 0 ? (posUnrealized / costBasisTotal) * 100 : null;
        equityValue += marketValue;
        unrealizedPnl += posUnrealized;
      } else {
        hasMissingPrices = true;
      }
    } else {
      marketValue = 0;
      posUnrealized = 0;
      posUnrealizedPct = 0;
    }

    const yieldOnCostPct =
      costBasisTotal > 0 && pos.dividendReceived > 0 ? (pos.dividendReceived / costBasisTotal) * 100 : null;

    holdingsList.push({
      symbol: pos.symbol,
      assetName: pos.assetName,
      sectorName: pos.sectorName,
      units: pos.units,
      lots: pos.units / 100,
      avgCost: pos.avgCost,
      costBasisTotal,
      marketPrice,
      marketValue,
      unrealizedPnl: posUnrealized,
      unrealizedPnlPct: posUnrealizedPct,
      realizedPnl: pos.realizedPnl,
      dividendReceived: pos.dividendReceived,
      yieldOnCostPct,
      weightPct: null,
      fifoLots: pos.fifoLots,
    });
  }

  const totalValue = equityValue + cashBalance;

  for (const h of holdingsList) {
    if (h.marketValue !== null && totalValue > 0) {
      h.weightPct = (h.marketValue / totalValue) * 100;
    }
  }

  holdingsList.sort((a, b) => (b.marketValue ?? 0) - (a.marketValue ?? 0));

  const totalReturnAmount = totalValue - netExternalCashflow;
  const totalReturnPct = netExternalCashflow > 0 ? (totalReturnAmount / netExternalCashflow) * 100 : null;

  return {
    costBasisMethod,
    cashBalance,
    netExternalCashflow,
    investedCostBasis,
    equityValue,
    totalValue,
    realizedPnl: totalRealizedPnl,
    unrealizedPnl,
    dividendIncome,
    interestIncome,
    totalFeesAndTaxes,
    totalReturnAmount,
    totalReturnPct,
    holdings: holdingsList,
    hasMissingPrices,
  };
}

// ============================================================================
// RETURN & PERFORMANCE METRICS (CAGR, TWR, XIRR)
// ============================================================================

export function calculateCAGR(startValue: number, endValue: number, years: number): number | null {
  if (startValue <= 0 || endValue <= 0 || years <= 0) return null;
  return (Math.pow(endValue / startValue, 1 / years) - 1) * 100;
}

/**
 * Time-Weighted Return (TWR) chaining sub-period returns (in decimal form, e.g. 0.05 for +5%)
 */
export function calculateTWR(subPeriodReturns: number[]): number {
  if (subPeriodReturns.length === 0) return 0;
  let product = 1;
  for (const r of subPeriodReturns) {
    product *= 1 + r;
  }
  return (product - 1) * 100;
}

export interface CashflowEntry {
  date: string | Date;
  amount: number; // negative = outflow (investment/deposit), positive = inflow (withdrawal/ending value)
}

/**
 * XIRR using Newton-Raphson with bisection fallback
 */
export function calculateXIRR(cashflows: CashflowEntry[], guess = 0.1): number | null {
  if (cashflows.length < 2) return null;
  const parsed = cashflows
    .map((cf) => ({ time: new Date(cf.date).getTime(), amount: cf.amount }))
    .sort((a, b) => a.time - b.time);

  const hasPos = parsed.some((c) => c.amount > 0);
  const hasNeg = parsed.some((c) => c.amount < 0);
  if (!hasPos || !hasNeg) return null;

  const t0 = parsed[0].time;
  const dayMs = 86400000;
  const years = parsed.map((c) => (c.time - t0) / (365.0 * dayMs));

  const npv = (rate: number) => {
    let sum = 0;
    for (let i = 0; i < parsed.length; i++) {
      sum += parsed[i].amount / Math.pow(1 + rate, years[i]);
    }
    return sum;
  };

  const dNpv = (rate: number) => {
    let sum = 0;
    for (let i = 0; i < parsed.length; i++) {
      if (years[i] === 0) continue;
      sum -= (years[i] * parsed[i].amount) / Math.pow(1 + rate, years[i] + 1);
    }
    return sum;
  };

  let rate = guess;
  for (let iter = 0; iter < 100; iter++) {
    if (rate <= -0.9999) rate = -0.95;
    const f = npv(rate);
    if (Math.abs(f) < 1e-6) return rate * 100;
    const df = dNpv(rate);
    if (Math.abs(df) < 1e-12) break;
    const next = rate - f / df;
    if (!Number.isFinite(next) || next <= -1) break;
    if (Math.abs(next - rate) < 1e-8) return next * 100;
    rate = next;
  }

  // Bisection fallback on [-0.95, 5.0]
  let low = -0.95;
  let high = 5.0;
  let fLow = npv(low);
  let fHigh = npv(high);
  if (fLow * fHigh > 0) return null;

  for (let iter = 0; iter < 120; iter++) {
    const mid = (low + high) / 2;
    const fMid = npv(mid);
    if (Math.abs(fMid) < 1e-6 || (high - low) / 2 < 1e-7) return mid * 100;
    if (fLow * fMid < 0) {
      high = mid;
      fHigh = fMid;
    } else {
      low = mid;
      fLow = fMid;
    }
  }

  return null;
}

// ============================================================================
// RISK ANALYTICS ENGINE
// ============================================================================

export interface RiskMetricsResult {
  annualizedReturnPct: number;
  annualizedVolatilityPct: number;
  benchmarkReturnPct: number;
  beta: number | null;
  alphaPct: number | null;
  sharpeRatio: number | null;
  sortinoRatio: number | null;
  maxDrawdownPct: number;
  calmarRatio: number | null;
  historicalVar95Pct: number;
  historicalVar99Pct: number;
  cvar95Pct: number;
  correlation: number | null;
  trackingErrorPct: number | null;
  informationRatio: number | null;
  drawdownSeries: number[];
  observations: number;
}

export function calculateRiskMetrics(
  dailyReturns: number[], // decimal daily returns e.g. 0.012
  benchmarkDailyReturns: number[] = [],
  riskFreeAnnualRate = 0.06 // BI Rate / Indo 10Y proxy 6.0%
): RiskMetricsResult {
  const n = dailyReturns.length;
  if (n < 2) {
    return {
      annualizedReturnPct: 0,
      annualizedVolatilityPct: 0,
      benchmarkReturnPct: 0,
      beta: null,
      alphaPct: null,
      sharpeRatio: null,
      sortinoRatio: null,
      maxDrawdownPct: 0,
      calmarRatio: null,
      historicalVar95Pct: 0,
      historicalVar99Pct: 0,
      cvar95Pct: 0,
      correlation: null,
      trackingErrorPct: null,
      informationRatio: null,
      drawdownSeries: dailyReturns.map(() => 0),
      observations: n,
    };
  }

  const tradingDays = 252;
  const rfDaily = riskFreeAnnualRate / tradingDays;

  const mean = dailyReturns.reduce((s, r) => s + r, 0) / n;
  const variance = dailyReturns.reduce((s, r) => s + Math.pow(r - mean, 2), 0) / (n - 1);
  const dailyVol = Math.sqrt(variance);
  const annualizedVolatilityPct = dailyVol * Math.sqrt(tradingDays) * 100;

  let cumulative = 1;
  let peak = 1;
  let maxDd = 0;
  const drawdownSeries: number[] = [];
  for (const r of dailyReturns) {
    cumulative *= 1 + r;
    if (cumulative > peak) peak = cumulative;
    const dd = ((cumulative - peak) / peak) * 100;
    drawdownSeries.push(dd);
    if (dd < maxDd) maxDd = dd;
  }

  const totalYears = n / tradingDays;
  const annualizedReturn = totalYears > 0 && cumulative > 0 ? Math.pow(cumulative, 1 / totalYears) - 1 : mean * tradingDays;
  const annualizedReturnPct = annualizedReturn * 100;

  // Sharpe
  const excessMean = mean - rfDaily;
  const sharpeRatio = dailyVol > 1e-10 ? (excessMean / dailyVol) * Math.sqrt(tradingDays) : null;

  // Sortino (downside deviation relative to rfDaily)
  const downsideSq =
    dailyReturns.reduce((s, r) => {
      const diff = r - rfDaily;
      return diff < 0 ? s + diff * diff : s;
    }, 0) / n;
  const downsideDev = Math.sqrt(downsideSq);
  const sortinoRatio = downsideDev > 1e-10 ? (excessMean / downsideDev) * Math.sqrt(tradingDays) : null;

  // Calmar
  const maxDrawdownAbs = Math.abs(maxDd);
  const calmarRatio = maxDrawdownAbs > 1e-6 ? annualizedReturnPct / maxDrawdownAbs : null;

  // Historical VaR & CVaR (1-day loss expressed as negative %)
  const sortedReturns = [...dailyReturns].sort((a, b) => a - b);
  const idx95 = Math.max(0, Math.floor(0.05 * n) - 1);
  const idx99 = Math.max(0, Math.floor(0.01 * n) - 1);
  const historicalVar95Pct = sortedReturns[idx95] * 100;
  const historicalVar99Pct = sortedReturns[idx99] * 100;
  const tail95 = sortedReturns.slice(0, idx95 + 1);
  const cvar95Pct = tail95.length > 0 ? (tail95.reduce((s, v) => s + v, 0) / tail95.length) * 100 : historicalVar95Pct;

  // Benchmark-relative
  let beta: number | null = null;
  let alphaPct: number | null = null;
  let correlation: number | null = null;
  let trackingErrorPct: number | null = null;
  let informationRatio: number | null = null;
  let benchmarkReturnPct = 0;

  const m = Math.min(n, benchmarkDailyReturns.length);
  if (m >= 2) {
    const pSlice = dailyReturns.slice(n - m);
    const bSlice = benchmarkDailyReturns.slice(benchmarkDailyReturns.length - m);

    let bCum = 1;
    for (const br of bSlice) bCum *= 1 + br;
    const bYears = m / tradingDays;
    const bAnn = bYears > 0 && bCum > 0 ? Math.pow(bCum, 1 / bYears) - 1 : 0;
    benchmarkReturnPct = bAnn * 100;

    const pMean = pSlice.reduce((s, v) => s + v, 0) / m;
    const bMean = bSlice.reduce((s, v) => s + v, 0) / m;

    let cov = 0;
    let pVar = 0;
    let bVar = 0;
    const activeReturns: number[] = [];

    for (let i = 0; i < m; i++) {
      const dp = pSlice[i] - pMean;
      const db = bSlice[i] - bMean;
      cov += dp * db;
      pVar += dp * dp;
      bVar += db * db;
      activeReturns.push(pSlice[i] - bSlice[i]);
    }
    cov /= m - 1;
    pVar /= m - 1;
    bVar /= m - 1;

    if (bVar > 1e-12) {
      beta = cov / bVar;
      alphaPct = (annualizedReturn - (riskFreeAnnualRate + beta * (bAnn - riskFreeAnnualRate))) * 100;
    }
    if (pVar > 1e-12 && bVar > 1e-12) {
      correlation = cov / Math.sqrt(pVar * bVar);
    }

    const activeMean = activeReturns.reduce((s, v) => s + v, 0) / m;
    const activeVar = activeReturns.reduce((s, v) => s + Math.pow(v - activeMean, 2), 0) / (m - 1);
    const activeVolDaily = Math.sqrt(activeVar);
    trackingErrorPct = activeVolDaily * Math.sqrt(tradingDays) * 100;
    if (activeVolDaily > 1e-10) {
      informationRatio = (activeMean / activeVolDaily) * Math.sqrt(tradingDays);
    }
  }

  return {
    annualizedReturnPct,
    annualizedVolatilityPct,
    benchmarkReturnPct,
    beta,
    alphaPct,
    sharpeRatio,
    sortinoRatio,
    maxDrawdownPct: maxDd,
    calmarRatio,
    historicalVar95Pct,
    historicalVar99Pct,
    cvar95Pct,
    correlation,
    trackingErrorPct,
    informationRatio,
    drawdownSeries,
    observations: n,
  };
}

// ============================================================================
// TECHNICAL INDICATORS
// ============================================================================

export interface OHLCVBar {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export function computeSMA(closes: number[], period: number): Array<number | null> {
  return closes.map((_, idx) => {
    if (idx + 1 < period) return null;
    let sum = 0;
    for (let i = idx - period + 1; i <= idx; i++) sum += closes[i];
    return sum / period;
  });
}

export function computeEMA(closes: number[], period: number): Array<number | null> {
  const result: Array<number | null> = new Array(closes.length).fill(null);
  if (closes.length < period) return result;
  const k = 2 / (period + 1);
  let sum = 0;
  for (let i = 0; i < period; i++) sum += closes[i];
  let ema = sum / period;
  result[period - 1] = ema;
  for (let i = period; i < closes.length; i++) {
    ema = closes[i] * k + ema * (1 - k);
    result[i] = ema;
  }
  return result;
}

export function computeRSI(closes: number[], period = 14): Array<number | null> {
  const result: Array<number | null> = new Array(closes.length).fill(null);
  if (closes.length <= period) return result;

  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gainSum += diff;
    else lossSum += Math.abs(diff);
  }

  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;
  result[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);

  for (let i = period + 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? Math.abs(diff) : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    result[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return result;
}

export function computeMACD(
  closes: number[],
  fast = 12,
  slow = 26,
  signalPeriod = 9
): {
  macd: Array<number | null>;
  signal: Array<number | null>;
  histogram: Array<number | null>;
} {
  const emaFast = computeEMA(closes, fast);
  const emaSlow = computeEMA(closes, slow);
  const macd = closes.map((_, i) =>
    emaFast[i] !== null && emaSlow[i] !== null ? (emaFast[i] as number) - (emaSlow[i] as number) : null
  );

  const validMacdIndices: number[] = [];
  const validMacdValues: number[] = [];
  macd.forEach((v, i) => {
    if (v !== null) {
      validMacdIndices.push(i);
      validMacdValues.push(v);
    }
  });

  const signalVals = computeEMA(validMacdValues, signalPeriod);
  const signal: Array<number | null> = new Array(closes.length).fill(null);
  const histogram: Array<number | null> = new Array(closes.length).fill(null);

  validMacdIndices.forEach((origIdx, k) => {
    const sig = signalVals[k];
    signal[origIdx] = sig;
    if (sig !== null && macd[origIdx] !== null) {
      histogram[origIdx] = (macd[origIdx] as number) - sig;
    }
  });

  return { macd, signal, histogram };
}

export function computeBollingerBands(
  closes: number[],
  period = 20,
  stdDevMultiplier = 2
): {
  upper: Array<number | null>;
  middle: Array<number | null>;
  lower: Array<number | null>;
} {
  const middle = computeSMA(closes, period);
  const upper: Array<number | null> = new Array(closes.length).fill(null);
  const lower: Array<number | null> = new Array(closes.length).fill(null);

  for (let i = period - 1; i < closes.length; i++) {
    const sma = middle[i] as number;
    let sq = 0;
    for (let j = i - period + 1; j <= i; j++) {
      sq += Math.pow(closes[j] - sma, 2);
    }
    const sd = Math.sqrt(sq / period);
    upper[i] = sma + stdDevMultiplier * sd;
    lower[i] = sma - stdDevMultiplier * sd;
  }

  return { upper, middle, lower };
}

export function computeATR(bars: OHLCVBar[], period = 14): Array<number | null> {
  const result: Array<number | null> = new Array(bars.length).fill(null);
  if (bars.length <= period) return result;
  const trs: number[] = [bars[0].high - bars[0].low];
  for (let i = 1; i < bars.length; i++) {
    const prevClose = bars[i - 1].close;
    const tr = Math.max(
      bars[i].high - bars[i].low,
      Math.abs(bars[i].high - prevClose),
      Math.abs(bars[i].low - prevClose)
    );
    trs.push(tr);
  }
  let atr = trs.slice(1, period + 1).reduce((s, v) => s + v, 0) / period;
  result[period] = atr;
  for (let i = period + 1; i < bars.length; i++) {
    atr = (atr * (period - 1) + trs[i]) / period;
    result[i] = atr;
  }
  return result;
}

export function computeStochastic(
  bars: OHLCVBar[],
  kPeriod = 14,
  dPeriod = 3
): { k: Array<number | null>; d: Array<number | null> } {
  const kArr: Array<number | null> = new Array(bars.length).fill(null);
  for (let i = kPeriod - 1; i < bars.length; i++) {
    let highest = -Infinity;
    let lowest = Infinity;
    for (let j = i - kPeriod + 1; j <= i; j++) {
      if (bars[j].high > highest) highest = bars[j].high;
      if (bars[j].low < lowest) lowest = bars[j].low;
    }
    const denom = highest - lowest;
    kArr[i] = denom > 0 ? ((bars[i].close - lowest) / denom) * 100 : 50;
  }
  const dArr: Array<number | null> = new Array(bars.length).fill(null);
  for (let i = kPeriod - 1 + dPeriod - 1; i < bars.length; i++) {
    let sum = 0;
    let valid = true;
    for (let j = i - dPeriod + 1; j <= i; j++) {
      if (kArr[j] === null) {
        valid = false;
        break;
      }
      sum += kArr[j] as number;
    }
    if (valid) dArr[i] = sum / dPeriod;
  }
  return { k: kArr, d: dArr };
}

export function computeOBV(bars: OHLCVBar[]): number[] {
  if (bars.length === 0) return [];
  const obv: number[] = [0];
  for (let i = 1; i < bars.length; i++) {
    if (bars[i].close > bars[i - 1].close) obv.push(obv[i - 1] + bars[i].volume);
    else if (bars[i].close < bars[i - 1].close) obv.push(obv[i - 1] - bars[i].volume);
    else obv.push(obv[i - 1]);
  }
  return obv;
}

export function computeFibonacciLevels(high: number, low: number) {
  const diff = high - low;
  return [
    { level: '0.0%', price: high },
    { level: '23.6%', price: high - 0.236 * diff },
    { level: '38.2%', price: high - 0.382 * diff },
    { level: '50.0%', price: high - 0.5 * diff },
    { level: '61.8%', price: high - 0.618 * diff },
    { level: '78.6%', price: high - 0.786 * diff },
    { level: '100.0%', price: low },
  ];
}

// ============================================================================
// VALUATION MODELS (DCF, DDM, RELATIVE)
// ============================================================================

export interface DCFInput {
  freeCashFlow: number | null; // Latest annual FCF (IDR)
  sharesOutstanding: number | null;
  netDebt: number; // Total Debt - Cash (IDR)
  growthRate5Y: number; // decimal e.g. 0.08
  terminalGrowthRate: number; // decimal e.g. 0.04
  wacc: number; // decimal e.g. 0.105
  currentPrice?: number | null;
}

export interface DCFResult {
  status: 'VALID' | 'INSUFFICIENT_DATA';
  reason?: string;
  intrinsicValuePerShare: number | null;
  enterpriseValue: number | null;
  equityValue: number | null;
  pvProjectedCashflows: number | null;
  pvTerminalValue: number | null;
  marginOfSafetyPct: number | null;
  projectedFcf: number[];
}

export function calculateDCF(input: DCFInput): DCFResult {
  if (
    input.freeCashFlow === null ||
    input.sharesOutstanding === null ||
    input.sharesOutstanding <= 0 ||
    input.freeCashFlow <= 0
  ) {
    return {
      status: 'INSUFFICIENT_DATA',
      reason:
        input.freeCashFlow !== null && input.freeCashFlow <= 0
          ? 'Free Cash Flow historis negatif atau nol — model DCF standar tidak dapat diterapkan tanpa asumsi normalisasi arus kas.'
          : 'Data Free Cash Flow atau jumlah saham beredar tidak tersedia.',
      intrinsicValuePerShare: null,
      enterpriseValue: null,
      equityValue: null,
      pvProjectedCashflows: null,
      pvTerminalValue: null,
      marginOfSafetyPct: null,
      projectedFcf: [],
    };
  }
  if (input.wacc <= input.terminalGrowthRate) {
    return {
      status: 'INSUFFICIENT_DATA',
      reason: 'WACC harus lebih besar daripada tingkat pertumbuhan terminal.',
      intrinsicValuePerShare: null,
      enterpriseValue: null,
      equityValue: null,
      pvProjectedCashflows: null,
      pvTerminalValue: null,
      marginOfSafetyPct: null,
      projectedFcf: [],
    };
  }

  let fcf = input.freeCashFlow;
  let pvSum = 0;
  const projectedFcf: number[] = [];

  for (let yr = 1; yr <= 5; yr++) {
    fcf = fcf * (1 + input.growthRate5Y);
    projectedFcf.push(fcf);
    pvSum += fcf / Math.pow(1 + input.wacc, yr);
  }

  const terminalValue = (fcf * (1 + input.terminalGrowthRate)) / (input.wacc - input.terminalGrowthRate);
  const pvTerminalValue = terminalValue / Math.pow(1 + input.wacc, 5);
  const enterpriseValue = pvSum + pvTerminalValue;
  const equityValue = enterpriseValue - input.netDebt;
  const intrinsicValuePerShare = equityValue / input.sharesOutstanding;
  const marginOfSafetyPct =
    input.currentPrice && input.currentPrice > 0
      ? ((intrinsicValuePerShare - input.currentPrice) / intrinsicValuePerShare) * 100
      : null;

  return {
    status: 'VALID',
    intrinsicValuePerShare,
    enterpriseValue,
    equityValue,
    pvProjectedCashflows: pvSum,
    pvTerminalValue,
    marginOfSafetyPct,
    projectedFcf,
  };
}

export function calculateDDM(
  latestDps: number | null,
  dividendGrowthRate: number,
  costOfEquity: number,
  currentPrice?: number | null
): { status: 'VALID' | 'INSUFFICIENT_DATA'; reason?: string; fairValue: number | null; upsidePct: number | null } {
  if (latestDps === null || latestDps <= 0) {
    return {
      status: 'INSUFFICIENT_DATA',
      reason: 'Emiten tidak memiliki histori dividen tunai positif untuk Dividend Discount Model.',
      fairValue: null,
      upsidePct: null,
    };
  }
  if (costOfEquity <= dividendGrowthRate) {
    return {
      status: 'INSUFFICIENT_DATA',
      reason: 'Cost of Equity (Ke) harus lebih tinggi dari pertumbuhan dividen (g).',
      fairValue: null,
      upsidePct: null,
    };
  }
  const nextDiv = latestDps * (1 + dividendGrowthRate);
  const fairValue = nextDiv / (costOfEquity - dividendGrowthRate);
  const upsidePct = currentPrice && currentPrice > 0 ? ((fairValue - currentPrice) / currentPrice) * 100 : null;
  return { status: 'VALID', fairValue, upsidePct };
}

// ============================================================================
// PORTFOLIO REBALANCING ENGINE (IDX LOT ROUNDING)
// ============================================================================

export interface RebalanceItem {
  symbol: string;
  currentUnits: number;
  currentValue: number;
  currentWeightPct: number;
  targetWeightPct: number;
  targetValue: number;
  deltaValue: number;
  action: 'BUY' | 'SELL' | 'HOLD';
  suggestedLots: number;
  suggestedShares: number;
}

export function computeRebalancePlan(
  totalPortfolioValue: number,
  positions: Array<{ symbol: string; currentUnits: number; marketPrice: number; targetWeightPct: number }>,
  lotSize = 100
): RebalanceItem[] {
  if (totalPortfolioValue <= 0) return [];
  return positions.map((p) => {
    const currentValue = p.currentUnits * p.marketPrice;
    const currentWeightPct = (currentValue / totalPortfolioValue) * 100;
    const targetValue = (p.targetWeightPct / 100) * totalPortfolioValue;
    const deltaValue = targetValue - currentValue;
    const rawShares = p.marketPrice > 0 ? deltaValue / p.marketPrice : 0;
    const suggestedLots = Math.trunc(rawShares / lotSize);
    const suggestedShares = suggestedLots * lotSize;
    const action: 'BUY' | 'SELL' | 'HOLD' =
      suggestedLots > 0 ? 'BUY' : suggestedLots < 0 ? 'SELL' : 'HOLD';

    return {
      symbol: p.symbol,
      currentUnits: p.currentUnits,
      currentValue,
      currentWeightPct,
      targetWeightPct: p.targetWeightPct,
      targetValue,
      deltaValue,
      action,
      suggestedLots: Math.abs(suggestedLots),
      suggestedShares: Math.abs(suggestedShares),
    };
  });
}

// ============================================================================
// INSTITUTIONAL FORMATTING HELPERS (IDR & ID/EN)
// ============================================================================

export function formatIDR(value: number | null | undefined, showSign = false): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const sign = showSign && value > 0 ? '+' : value < 0 ? '-' : '';
  const formatted = new Intl.NumberFormat('id-ID', {
    maximumFractionDigits: 0,
  }).format(Math.abs(Math.round(value)));
  return `${sign}Rp ${formatted}`;
}

export function formatCompactIDR(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 1e12) return `${sign}Rp ${(abs / 1e12).toFixed(2)} T`;
  if (abs >= 1e9) return `${sign}Rp ${(abs / 1e9).toFixed(2)} M`;
  if (abs >= 1e6) return `${sign}Rp ${(abs / 1e6).toFixed(2)} Jt`;
  return formatIDR(value);
}

export function formatPct(value: number | null | undefined, decimals = 2, showSign = true): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const sign = showSign && value > 0 ? '+' : '';
  return `${sign}${value.toFixed(decimals)}%`;
}

export function formatNumber(value: number | null | undefined, decimals = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return new Intl.NumberFormat('id-ID', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);
}
