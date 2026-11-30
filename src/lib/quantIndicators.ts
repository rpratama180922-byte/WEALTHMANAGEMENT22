import {
  computeSMA,
  computeEMA,
  computeRSI,
  computeMACD,
  computeBollingerBands,
  computeATR,
  computeStochastic,
  computeOBV,
  type OHLCVBar,
} from './finance.ts';

export type IndicatorCategory = 'TREND' | 'MOMENTUM' | 'VOLATILITY' | 'VOLUME';

export type QuantIndicatorCode =
  | 'SMA'
  | 'EMA'
  | 'WMA'
  | 'ADX'
  | 'SUPERTREND'
  | 'RSI'
  | 'MACD'
  | 'ROC'
  | 'STOCHASTIC'
  | 'CCI'
  | 'ATR'
  | 'BOLLINGER'
  | 'HISTORICAL_VOL'
  | 'STDDEV'
  | 'OBV'
  | 'VWAP'
  | 'VMA'
  | 'RVOL';

export interface IndicatorParamSpec {
  key: string;
  label: string;
  defaultValue: number;
  min: number;
  max: number;
  step: number;
}

export interface IndicatorDefinition {
  code: QuantIndicatorCode;
  name: string;
  category: IndicatorCategory;
  formula: string;
  description: string;
  params: IndicatorParamSpec[];
  warmupFormula: (params: Record<string, number>) => number;
}

export interface IndicatorSeriesOutput {
  code: QuantIndicatorCode;
  category: IndicatorCategory;
  params: Record<string, number>;
  warmupPeriod: number;
  barsCount: number;
  missingInputCount: number;
  series: Record<string, Array<number | null>>;
}

export const INDICATOR_CATALOG: IndicatorDefinition[] = [
  // TREND
  {
    code: 'SMA',
    name: 'Simple Moving Average (SMA)',
    category: 'TREND',
    formula: 'SMA_t = (1 / N) * Σ_{i=t-N+1..t} Close_i',
    description: 'Rata-rata bergerak sederhana harga penutupan untuk mengidentifikasi arah tren.',
    params: [{ key: 'period', label: 'Periode (N)', defaultValue: 20, min: 2, max: 250, step: 1 }],
    warmupFormula: (p) => Math.max(1, Math.round(p.period ?? 20)) - 1,
  },
  {
    code: 'EMA',
    name: 'Exponential Moving Average (EMA)',
    category: 'TREND',
    formula: 'EMA_t = Close_t * k + EMA_{t-1} * (1 - k), k = 2 / (N + 1)',
    description: 'Rata-rata bergerak eksponensial yang memberi bobot lebih tinggi pada harga terbaru.',
    params: [{ key: 'period', label: 'Periode (N)', defaultValue: 20, min: 2, max: 250, step: 1 }],
    warmupFormula: (p) => Math.max(1, Math.round(p.period ?? 20)) - 1,
  },
  {
    code: 'WMA',
    name: 'Weighted Moving Average (WMA)',
    category: 'TREND',
    formula: 'WMA_t = Σ_{j=1..N} (j * Close_{t-N+j}) / (N * (N + 1) / 2)',
    description: 'Rata-rata bergerak tertimbang linier untuk respons tren lebih cepat tanpa overshoot.',
    params: [{ key: 'period', label: 'Periode (N)', defaultValue: 20, min: 2, max: 250, step: 1 }],
    warmupFormula: (p) => Math.max(1, Math.round(p.period ?? 20)) - 1,
  },
  {
    code: 'ADX',
    name: 'Average Directional Index (ADX / +DI / -DI)',
    category: 'TREND',
    formula: 'DX = 100 * |+DI - -DI| / (+DI + -DI); ADX = WilderSmooth(DX, N)',
    description: 'Mengukur kekuatan tren pasar tanpa memandang arah naik atau turun.',
    params: [{ key: 'period', label: 'Periode Wilder (N)', defaultValue: 14, min: 2, max: 100, step: 1 }],
    warmupFormula: (p) => Math.max(2, Math.round(p.period ?? 14)) * 2 - 1,
  },
  {
    code: 'SUPERTREND',
    name: 'Supertrend',
    category: 'TREND',
    formula: 'HL2 ± Multiplier * ATR(N) dengan trailing band adaptif',
    description: 'Indikator pengikut tren berbasis ATR dengan batas trailing support/resistance dinamis.',
    params: [
      { key: 'period', label: 'Periode ATR (N)', defaultValue: 10, min: 2, max: 100, step: 1 },
      { key: 'multiplier', label: 'Pengali ATR (M)', defaultValue: 3, min: 0.5, max: 10, step: 0.5 },
    ],
    warmupFormula: (p) => Math.max(2, Math.round(p.period ?? 10)),
  },
  // MOMENTUM
  {
    code: 'RSI',
    name: 'Relative Strength Index (RSI)',
    category: 'MOMENTUM',
    formula: 'RSI = 100 - 100 / (1 + AvgGain(N) / AvgLoss(N))',
    description: 'Osilator momentum Wilder (0–100) untuk kondisi jenuh beli (>70) dan jenuh jual (<30).',
    params: [{ key: 'period', label: 'Periode (N)', defaultValue: 14, min: 2, max: 100, step: 1 }],
    warmupFormula: (p) => Math.max(2, Math.round(p.period ?? 14)),
  },
  {
    code: 'MACD',
    name: 'MACD (12, 26, 9)',
    category: 'MOMENTUM',
    formula: 'MACD = EMA(Fast) - EMA(Slow); Signal = EMA(MACD, Sig); Hist = MACD - Signal',
    description: 'Konvergensi/divergensi rata-rata eksponensial untuk mendeteksi pergeseran momentum.',
    params: [
      { key: 'fast', label: 'EMA Cepat', defaultValue: 12, min: 2, max: 100, step: 1 },
      { key: 'slow', label: 'EMA Lambat', defaultValue: 26, min: 5, max: 200, step: 1 },
      { key: 'signal', label: 'Periode Sinyal', defaultValue: 9, min: 2, max: 60, step: 1 },
    ],
    warmupFormula: (p) => Math.max(5, Math.round(p.slow ?? 26)) + Math.max(2, Math.round(p.signal ?? 9)) - 2,
  },
  {
    code: 'ROC',
    name: 'Rate of Change (ROC)',
    category: 'MOMENTUM',
    formula: 'ROC_t = ((Close_t - Close_{t-N}) / Close_{t-N}) * 100',
    description: 'Persentase perubahan harga terhadap N hari bursa sebelumnya.',
    params: [{ key: 'period', label: 'Periode (N)', defaultValue: 12, min: 1, max: 252, step: 1 }],
    warmupFormula: (p) => Math.max(1, Math.round(p.period ?? 12)),
  },
  {
    code: 'STOCHASTIC',
    name: 'Stochastic Oscillator (%K / %D)',
    category: 'MOMENTUM',
    formula: '%K = 100 * (Close - Low_N) / (High_N - Low_N); %D = SMA(%K, D)',
    description: 'Posisi penutupan terhadap rentang tertinggi-terendah selama N periode.',
    params: [
      { key: 'kPeriod', label: 'Periode %K', defaultValue: 14, min: 2, max: 100, step: 1 },
      { key: 'dPeriod', label: 'Periode %D', defaultValue: 3, min: 1, max: 30, step: 1 },
    ],
    warmupFormula: (p) => Math.max(2, Math.round(p.kPeriod ?? 14)) + Math.max(1, Math.round(p.dPeriod ?? 3)) - 2,
  },
  {
    code: 'CCI',
    name: 'Commodity Channel Index (CCI)',
    category: 'MOMENTUM',
    formula: 'CCI = (TP - SMA(TP, N)) / (0.015 * MeanDeviation(TP, N)), TP = (H+L+C)/3',
    description: 'Mengukur penyimpangan harga tipikal dari rata-rata statistiknya.',
    params: [{ key: 'period', label: 'Periode (N)', defaultValue: 20, min: 2, max: 100, step: 1 }],
    warmupFormula: (p) => Math.max(2, Math.round(p.period ?? 20)) - 1,
  },
  // VOLATILITY
  {
    code: 'ATR',
    name: 'Average True Range (ATR)',
    category: 'VOLATILITY',
    formula: 'TR = max(H-L, |H-C_{t-1}|, |L-C_{t-1}|); ATR = WilderSmooth(TR, N)',
    description: 'Mengukur volatilitas rentang perdagangan harian untuk position sizing & stop-loss.',
    params: [{ key: 'period', label: 'Periode (N)', defaultValue: 14, min: 2, max: 100, step: 1 }],
    warmupFormula: (p) => Math.max(2, Math.round(p.period ?? 14)),
  },
  {
    code: 'BOLLINGER',
    name: 'Bollinger Bands (BB)',
    category: 'VOLATILITY',
    formula: 'Mid = SMA(N); Upper/Lower = Mid ± k * StdDev(N)',
    description: 'Pita volatilitas dinamis untuk mendeteksi squeeze dan ekspansi harga.',
    params: [
      { key: 'period', label: 'Periode (N)', defaultValue: 20, min: 2, max: 200, step: 1 },
      { key: 'stdDev', label: 'Simpangan (k)', defaultValue: 2, min: 0.5, max: 5, step: 0.5 },
    ],
    warmupFormula: (p) => Math.max(2, Math.round(p.period ?? 20)) - 1,
  },
  {
    code: 'HISTORICAL_VOL',
    name: 'Historical Volatility (Annualized %)',
    category: 'VOLATILITY',
    formula: 'HV = StdDev(ln(C_t / C_{t-1}), N) * sqrt(252) * 100',
    description: 'Volatilitas historis terannualisasi (252 hari bursa BEI) berbasis imbal hasil logaritmik.',
    params: [{ key: 'period', label: 'Periode (N)', defaultValue: 20, min: 2, max: 252, step: 1 }],
    warmupFormula: (p) => Math.max(2, Math.round(p.period ?? 20)),
  },
  {
    code: 'STDDEV',
    name: 'Rolling Standard Deviation',
    category: 'VOLATILITY',
    formula: 'σ_t = sqrt((1 / (N - 1)) * Σ_{i=t-N+1..t} (C_i - SMA_t)^2)',
    description: 'Simpangan baku bergulir harga penutupan dalam satuan IDR.',
    params: [{ key: 'period', label: 'Periode (N)', defaultValue: 20, min: 2, max: 252, step: 1 }],
    warmupFormula: (p) => Math.max(2, Math.round(p.period ?? 20)) - 1,
  },
  // VOLUME
  {
    code: 'OBV',
    name: 'On-Balance Volume (OBV)',
    category: 'VOLUME',
    formula: 'OBV_t = OBV_{t-1} + sign(Close_t - Close_{t-1}) * Volume_t',
    description: 'Akumulasi volume bersih untuk mengonfirmasi tekanan beli/jual institusional.',
    params: [],
    warmupFormula: () => 1,
  },
  {
    code: 'VWAP',
    name: 'Rolling Volume-Weighted Average Price (VWAP)',
    category: 'VOLUME',
    formula: 'VWAP_t = Σ(TP_i * Vol_i) / Σ(Vol_i) untuk jendela N bar',
    description: 'Harga rata-rata tertimbang volume sebagai patokan eksekusi nilai wajar jangka pendek.',
    params: [{ key: 'period', label: 'Jendela (N)', defaultValue: 20, min: 2, max: 252, step: 1 }],
    warmupFormula: (p) => Math.max(2, Math.round(p.period ?? 20)) - 1,
  },
  {
    code: 'VMA',
    name: 'Volume Moving Average (VMA)',
    category: 'VOLUME',
    formula: 'VMA_t = (1 / N) * Σ_{i=t-N+1..t} Volume_i',
    description: 'Rata-rata bergerak volume perdagangan harian untuk menyaring likuiditas.',
    params: [{ key: 'period', label: 'Periode (N)', defaultValue: 20, min: 2, max: 252, step: 1 }],
    warmupFormula: (p) => Math.max(1, Math.round(p.period ?? 20)) - 1,
  },
  {
    code: 'RVOL',
    name: 'Relative Volume (RVOL)',
    category: 'VOLUME',
    formula: 'RVOL_t = Volume_t / VMA_{t-1}(N)',
    description: 'Rasio volume hari ini terhadap rata-rata volume historis N hari sebelumnya (tanpa bias masa depan).',
    params: [{ key: 'period', label: 'Periode Baseline (N)', defaultValue: 20, min: 2, max: 252, step: 1 }],
    warmupFormula: (p) => Math.max(2, Math.round(p.period ?? 20)),
  },
];

function validatePositiveInt(value: number, name: string, min = 1, max = 500): number {
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new Error(`Parameter ${name} harus berada di antara ${min} dan ${max}.`);
  }
  return Math.round(value);
}

function validateBarsAndCountMissing(bars: OHLCVBar[]): {
  closes: number[];
  validMask: boolean[];
  missingCount: number;
} {
  if (!Array.isArray(bars)) {
    throw new Error('Input bars harus berupa array OHLCV.');
  }
  const closes: number[] = [];
  const validMask: boolean[] = [];
  let missingCount = 0;

  for (const b of bars) {
    const ok =
      b !== null &&
      typeof b === 'object' &&
      Number.isFinite(b.open) &&
      Number.isFinite(b.high) &&
      Number.isFinite(b.low) &&
      Number.isFinite(b.close) &&
      b.close > 0 &&
      b.high >= b.low &&
      Number.isFinite(b.volume) &&
      b.volume >= 0;
    validMask.push(ok);
    if (!ok) {
      missingCount++;
      closes.push(NaN);
    } else {
      closes.push(b.close);
    }
  }
  return { closes, validMask, missingCount };
}

/**
 * Weighted Moving Average (WMA) — strictly causal
 */
export function computeWMA(closes: number[], period = 20): Array<number | null> {
  const n = validatePositiveInt(period, 'period', 1, 500);
  const out: Array<number | null> = new Array(closes.length).fill(null);
  const denom = (n * (n + 1)) / 2;
  for (let i = n - 1; i < closes.length; i++) {
    let sum = 0;
    let valid = true;
    for (let j = 0; j < n; j++) {
      const val = closes[i - n + 1 + j];
      if (!Number.isFinite(val)) {
        valid = false;
        break;
      }
      sum += val * (j + 1);
    }
    if (valid) out[i] = sum / denom;
  }
  return out;
}

/**
 * Average Directional Index (ADX, +DI, -DI) using Wilder smoothing — strictly causal
 */
export function computeADX(
  bars: OHLCVBar[],
  period = 14
): {
  adx: Array<number | null>;
  plusDI: Array<number | null>;
  minusDI: Array<number | null>;
} {
  const n = validatePositiveInt(period, 'period', 2, 200);
  const len = bars.length;
  const adx: Array<number | null> = new Array(len).fill(null);
  const plusDI: Array<number | null> = new Array(len).fill(null);
  const minusDI: Array<number | null> = new Array(len).fill(null);

  if (len <= n * 2) return { adx, plusDI, minusDI };

  const tr: number[] = new Array(len).fill(0);
  const plusDM: number[] = new Array(len).fill(0);
  const minusDM: number[] = new Array(len).fill(0);

  for (let i = 1; i < len; i++) {
    const cur = bars[i];
    const prev = bars[i - 1];
    if (
      !Number.isFinite(cur.high) ||
      !Number.isFinite(cur.low) ||
      !Number.isFinite(cur.close) ||
      !Number.isFinite(prev.high) ||
      !Number.isFinite(prev.low) ||
      !Number.isFinite(prev.close)
    ) {
      continue;
    }
    tr[i] = Math.max(
      cur.high - cur.low,
      Math.abs(cur.high - prev.close),
      Math.abs(cur.low - prev.close)
    );
    const upMove = cur.high - prev.high;
    const downMove = prev.low - cur.low;
    plusDM[i] = upMove > downMove && upMove > 0 ? upMove : 0;
    minusDM[i] = downMove > upMove && downMove > 0 ? downMove : 0;
  }

  let smoothTR = 0;
  let smoothPlusDM = 0;
  let smoothMinusDM = 0;
  for (let i = 1; i <= n; i++) {
    smoothTR += tr[i];
    smoothPlusDM += plusDM[i];
    smoothMinusDM += minusDM[i];
  }

  const dxArr: Array<number | null> = new Array(len).fill(null);
  for (let i = n; i < len; i++) {
    if (i > n) {
      smoothTR = smoothTR - smoothTR / n + tr[i];
      smoothPlusDM = smoothPlusDM - smoothPlusDM / n + plusDM[i];
      smoothMinusDM = smoothMinusDM - smoothMinusDM / n + minusDM[i];
    }
    const pdi = smoothTR > 0 ? (smoothPlusDM / smoothTR) * 100 : 0;
    const mdi = smoothTR > 0 ? (smoothMinusDM / smoothTR) * 100 : 0;
    plusDI[i] = pdi;
    minusDI[i] = mdi;
    const diSum = pdi + mdi;
    dxArr[i] = diSum > 0 ? (Math.abs(pdi - mdi) / diSum) * 100 : 0;
  }

  // Initial ADX is simple mean of first N DX values from index n..(2n-1)
  const adxStart = n * 2 - 1;
  if (adxStart < len) {
    let dxSum = 0;
    for (let i = n; i <= adxStart; i++) {
      dxSum += dxArr[i] ?? 0;
    }
    let curAdx = dxSum / n;
    adx[adxStart] = curAdx;
    for (let i = adxStart + 1; i < len; i++) {
      curAdx = (curAdx * (n - 1) + (dxArr[i] ?? 0)) / n;
      adx[i] = curAdx;
    }
  }

  return { adx, plusDI, minusDI };
}

/**
 * Supertrend indicator — strictly causal
 */
export function computeSupertrend(
  bars: OHLCVBar[],
  period = 10,
  multiplier = 3
): {
  supertrend: Array<number | null>;
  direction: Array<number | null>; // 1 = bullish, -1 = bearish
  upperBand: Array<number | null>;
  lowerBand: Array<number | null>;
} {
  const n = validatePositiveInt(period, 'period', 2, 200);
  if (!Number.isFinite(multiplier) || multiplier <= 0 || multiplier > 20) {
    throw new Error('Multiplier Supertrend harus > 0 dan <= 20.');
  }

  const len = bars.length;
  const supertrend: Array<number | null> = new Array(len).fill(null);
  const direction: Array<number | null> = new Array(len).fill(null);
  const upperBand: Array<number | null> = new Array(len).fill(null);
  const lowerBand: Array<number | null> = new Array(len).fill(null);

  const atr = computeATR(bars, n);
  let prevFinalUpper: number | null = null;
  let prevFinalLower: number | null = null;
  let prevDir = 1;

  for (let i = 0; i < len; i++) {
    const a = atr[i];
    if (a === null || !Number.isFinite(bars[i].high) || !Number.isFinite(bars[i].low) || !Number.isFinite(bars[i].close)) {
      continue;
    }
    const hl2 = (bars[i].high + bars[i].low) / 2;
    const basicUpper = hl2 + multiplier * a;
    const basicLower = hl2 - multiplier * a;

    const prevClose = i > 0 ? bars[i - 1].close : bars[i].close;
    const finalUpper: number =
      prevFinalUpper === null || basicUpper < prevFinalUpper || prevClose > prevFinalUpper
        ? basicUpper
        : prevFinalUpper;
    const finalLower: number =
      prevFinalLower === null || basicLower > prevFinalLower || prevClose < prevFinalLower
        ? basicLower
        : prevFinalLower;

    let dir = prevDir;
    if (prevDir === -1 && bars[i].close > finalUpper) {
      dir = 1;
    } else if (prevDir === 1 && bars[i].close < finalLower) {
      dir = -1;
    }

    upperBand[i] = finalUpper;
    lowerBand[i] = finalLower;
    direction[i] = dir;
    supertrend[i] = dir === 1 ? finalLower : finalUpper;

    prevFinalUpper = finalUpper;
    prevFinalLower = finalLower;
    prevDir = dir;
  }

  return { supertrend, direction, upperBand, lowerBand };
}

/**
 * Rate of Change (ROC %) — strictly causal
 */
export function computeROC(closes: number[], period = 12): Array<number | null> {
  const n = validatePositiveInt(period, 'period', 1, 500);
  const out: Array<number | null> = new Array(closes.length).fill(null);
  for (let i = n; i < closes.length; i++) {
    const cur = closes[i];
    const prev = closes[i - n];
    if (Number.isFinite(cur) && Number.isFinite(prev) && prev > 0) {
      out[i] = ((cur - prev) / prev) * 100;
    }
  }
  return out;
}

/**
 * Commodity Channel Index (CCI) — strictly causal
 */
export function computeCCI(bars: OHLCVBar[], period = 20): Array<number | null> {
  const n = validatePositiveInt(period, 'period', 2, 200);
  const len = bars.length;
  const out: Array<number | null> = new Array(len).fill(null);
  const tp = bars.map((b) =>
    Number.isFinite(b.high) && Number.isFinite(b.low) && Number.isFinite(b.close)
      ? (b.high + b.low + b.close) / 3
      : NaN
  );

  for (let i = n - 1; i < len; i++) {
    let sum = 0;
    let valid = true;
    for (let j = i - n + 1; j <= i; j++) {
      if (!Number.isFinite(tp[j])) {
        valid = false;
        break;
      }
      sum += tp[j];
    }
    if (!valid) continue;
    const smaTp = sum / n;
    let mdSum = 0;
    for (let j = i - n + 1; j <= i; j++) {
      mdSum += Math.abs(tp[j] - smaTp);
    }
    const meanDev = mdSum / n;
    out[i] = meanDev > 1e-12 ? (tp[i] - smaTp) / (0.015 * meanDev) : 0;
  }
  return out;
}

/**
 * Historical Volatility (annualized % from log returns, 252 trading days) — strictly causal
 */
export function computeHistoricalVolatility(
  closes: number[],
  period = 20,
  tradingDays = 252
): Array<number | null> {
  const n = validatePositiveInt(period, 'period', 2, 500);
  const len = closes.length;
  const out: Array<number | null> = new Array(len).fill(null);
  const logRets: number[] = new Array(len).fill(NaN);

  for (let i = 1; i < len; i++) {
    if (Number.isFinite(closes[i]) && Number.isFinite(closes[i - 1]) && closes[i] > 0 && closes[i - 1] > 0) {
      logRets[i] = Math.log(closes[i] / closes[i - 1]);
    }
  }

  const ann = Math.sqrt(tradingDays) * 100;
  for (let i = n; i < len; i++) {
    const slice: number[] = [];
    let valid = true;
    for (let j = i - n + 1; j <= i; j++) {
      if (!Number.isFinite(logRets[j])) {
        valid = false;
        break;
      }
      slice.push(logRets[j]);
    }
    if (!valid) continue;
    const mean = slice.reduce((s, v) => s + v, 0) / n;
    const varSample = slice.reduce((s, v) => s + Math.pow(v - mean, 2), 0) / (n - 1);
    out[i] = Math.sqrt(varSample) * ann;
  }
  return out;
}

/**
 * Rolling Sample Standard Deviation of close prices — strictly causal
 */
export function computeRollingStdDev(closes: number[], period = 20): Array<number | null> {
  const n = validatePositiveInt(period, 'period', 2, 500);
  const out: Array<number | null> = new Array(closes.length).fill(null);
  for (let i = n - 1; i < closes.length; i++) {
    const slice: number[] = [];
    let valid = true;
    for (let j = i - n + 1; j <= i; j++) {
      if (!Number.isFinite(closes[j])) {
        valid = false;
        break;
      }
      slice.push(closes[j]);
    }
    if (!valid) continue;
    const mean = slice.reduce((s, v) => s + v, 0) / n;
    const varSample = slice.reduce((s, v) => s + Math.pow(v - mean, 2), 0) / (n - 1);
    out[i] = Math.sqrt(varSample);
  }
  return out;
}

/**
 * Rolling Volume-Weighted Average Price (VWAP) — strictly causal
 */
export function computeVWAP(bars: OHLCVBar[], period = 20): Array<number | null> {
  const n = validatePositiveInt(period, 'period', 1, 500);
  const out: Array<number | null> = new Array(bars.length).fill(null);
  for (let i = n - 1; i < bars.length; i++) {
    let pvSum = 0;
    let volSum = 0;
    let valid = true;
    for (let j = i - n + 1; j <= i; j++) {
      const b = bars[j];
      if (!Number.isFinite(b.high) || !Number.isFinite(b.low) || !Number.isFinite(b.close) || !Number.isFinite(b.volume)) {
        valid = false;
        break;
      }
      const tp = (b.high + b.low + b.close) / 3;
      pvSum += tp * b.volume;
      volSum += b.volume;
    }
    if (valid && volSum > 0) {
      out[i] = pvSum / volSum;
    }
  }
  return out;
}

/**
 * Volume Moving Average (VMA) — strictly causal
 */
export function computeVolumeMA(bars: OHLCVBar[], period = 20): Array<number | null> {
  const n = validatePositiveInt(period, 'period', 1, 500);
  const vols = bars.map((b) => (Number.isFinite(b.volume) && b.volume >= 0 ? b.volume : NaN));
  const out: Array<number | null> = new Array(bars.length).fill(null);
  for (let i = n - 1; i < vols.length; i++) {
    let sum = 0;
    let valid = true;
    for (let j = i - n + 1; j <= i; j++) {
      if (!Number.isFinite(vols[j])) {
        valid = false;
        break;
      }
      sum += vols[j];
    }
    if (valid) out[i] = sum / n;
  }
  return out;
}

/**
 * Relative Volume (RVOL) = Volume_t / AvgVolume(t-N .. t-1) — strictly causal (uses prior baseline only)
 */
export function computeRelativeVolume(bars: OHLCVBar[], period = 20): Array<number | null> {
  const n = validatePositiveInt(period, 'period', 2, 500);
  const out: Array<number | null> = new Array(bars.length).fill(null);
  for (let i = n; i < bars.length; i++) {
    const curVol = bars[i].volume;
    if (!Number.isFinite(curVol) || curVol < 0) continue;
    let sumPrev = 0;
    let valid = true;
    for (let j = i - n; j < i; j++) {
      const v = bars[j].volume;
      if (!Number.isFinite(v) || v < 0) {
        valid = false;
        break;
      }
      sumPrev += v;
    }
    if (!valid) continue;
    const avgPrev = sumPrev / n;
    out[i] = avgPrev > 0 ? curVol / avgPrev : null;
  }
  return out;
}

/**
 * Unified indicator dispatcher with strict validation, warm-up tracking, and consistent indexing
 */
export function computeQuantIndicator(
  bars: OHLCVBar[],
  code: QuantIndicatorCode,
  rawParams: Record<string, number> = {}
): IndicatorSeriesOutput {
  const def = INDICATOR_CATALOG.find((d) => d.code === code);
  if (!def) {
    throw new Error(`Indikator kuantitatif tidak dikenal: ${code}`);
  }

  const params: Record<string, number> = {};
  for (const spec of def.params) {
    const candidate = rawParams[spec.key] ?? spec.defaultValue;
    if (!Number.isFinite(candidate) || candidate < spec.min || candidate > spec.max) {
      throw new Error(
        `Parameter ${spec.key} pada indikator ${code} di luar rentang valid (${spec.min}–${spec.max}).`
      );
    }
    params[spec.key] = candidate;
  }

  const { closes, validMask, missingCount } = validateBarsAndCountMissing(bars);
  const warmupPeriod = def.warmupFormula(params);

  const maskNull = (arr: Array<number | null>): Array<number | null> =>
    arr.map((v, i) => (validMask[i] && v !== null && Number.isFinite(v) ? Number(v.toFixed(6)) : null));

  let series: Record<string, Array<number | null>> = {};

  switch (code) {
    case 'SMA':
      series = { value: maskNull(computeSMA(closes, Math.round(params.period))) };
      break;
    case 'EMA':
      series = { value: maskNull(computeEMA(closes, Math.round(params.period))) };
      break;
    case 'WMA':
      series = { value: maskNull(computeWMA(closes, Math.round(params.period))) };
      break;
    case 'ADX': {
      const res = computeADX(bars, Math.round(params.period));
      series = {
        adx: maskNull(res.adx),
        plusDI: maskNull(res.plusDI),
        minusDI: maskNull(res.minusDI),
      };
      break;
    }
    case 'SUPERTREND': {
      const res = computeSupertrend(bars, Math.round(params.period), params.multiplier);
      series = {
        supertrend: maskNull(res.supertrend),
        direction: maskNull(res.direction),
        upperBand: maskNull(res.upperBand),
        lowerBand: maskNull(res.lowerBand),
      };
      break;
    }
    case 'RSI':
      series = { value: maskNull(computeRSI(closes, Math.round(params.period))) };
      break;
    case 'MACD': {
      const fast = Math.round(params.fast);
      const slow = Math.round(params.slow);
      if (fast >= slow) {
        throw new Error('MACD fast period harus lebih kecil dari slow period.');
      }
      const res = computeMACD(closes, fast, slow, Math.round(params.signal));
      series = {
        macd: maskNull(res.macd),
        signal: maskNull(res.signal),
        histogram: maskNull(res.histogram),
      };
      break;
    }
    case 'ROC':
      series = { value: maskNull(computeROC(closes, Math.round(params.period))) };
      break;
    case 'STOCHASTIC': {
      const res = computeStochastic(bars, Math.round(params.kPeriod), Math.round(params.dPeriod));
      series = { k: maskNull(res.k), d: maskNull(res.d) };
      break;
    }
    case 'CCI':
      series = { value: maskNull(computeCCI(bars, Math.round(params.period))) };
      break;
    case 'ATR':
      series = { value: maskNull(computeATR(bars, Math.round(params.period))) };
      break;
    case 'BOLLINGER': {
      const res = computeBollingerBands(closes, Math.round(params.period), params.stdDev);
      series = {
        upper: maskNull(res.upper),
        middle: maskNull(res.middle),
        lower: maskNull(res.lower),
      };
      break;
    }
    case 'HISTORICAL_VOL':
      series = { value: maskNull(computeHistoricalVolatility(closes, Math.round(params.period))) };
      break;
    case 'STDDEV':
      series = { value: maskNull(computeRollingStdDev(closes, Math.round(params.period))) };
      break;
    case 'OBV': {
      const obv = computeOBV(bars);
      series = { value: maskNull(obv) };
      break;
    }
    case 'VWAP':
      series = { value: maskNull(computeVWAP(bars, Math.round(params.period))) };
      break;
    case 'VMA':
      series = { value: maskNull(computeVolumeMA(bars, Math.round(params.period))) };
      break;
    case 'RVOL':
      series = { value: maskNull(computeRelativeVolume(bars, Math.round(params.period))) };
      break;
  }

  return {
    code,
    category: def.category,
    params,
    warmupPeriod,
    barsCount: bars.length,
    missingInputCount: missingCount,
    series,
  };
}
