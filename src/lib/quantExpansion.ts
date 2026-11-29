import { calculateDCF } from './finance.ts';
import type { StockSummary } from '../context/TerminalContext.tsx';

// ============================================================================
// 1. EXTENDED VALUATION MODELS (REVERSE DCF, OWNER EARNINGS, RESIDUAL INCOME, GRAHAM)
// ============================================================================

export interface ExtendedValuationInput {
  symbol: string;
  sectorName: string;
  currentPrice: number;
  sharesOutstanding: number | null;
  netDebt: number;
  freeCashFlow: number | null;
  netIncome: number | null;
  operatingCashFlow: number | null;
  capex: number | null; // positive magnitude or negative outflow; handled cleanly
  totalEquity: number | null;
  eps: number | null;
  bvps: number | null;
  roePct: number | null;
  historicalRevGrowthPct: number | null;
  waccPct: number;
  costOfEquityPct: number;
  terminalGrowthPct: number;
}

export interface ReverseDcfResult {
  status: 'VALID' | 'INSUFFICIENT_DATA';
  reason?: string;
  impliedGrowth5yPct: number | null;
  historicalGrowthPct: number | null;
  expectationGapPct: number | null;
  assessment: string;
}

export interface OwnerEarningsResult {
  status: 'VALID' | 'INSUFFICIENT_DATA';
  reason?: string;
  ownerEarningsTotal: number | null;
  ownerEarningsPerShare: number | null;
  impliedValueAt12x: number | null;
  fairValueYieldAdjusted: number | null;
  upsidePct: number | null;
}

export interface ResidualIncomeResult {
  status: 'VALID' | 'INSUFFICIENT_DATA';
  reason?: string;
  bvps: number | null;
  pvResidualIncome5y: number | null;
  pvContinuingValue: number | null;
  fairValuePerShare: number | null;
  upsidePct: number | null;
}

export interface GrahamAndAssetFloorResult {
  status: 'VALID' | 'INSUFFICIENT_DATA';
  reason?: string;
  grahamNumber: number | null;
  bvps: number | null;
  netCashPerShare: number | null;
  pbvRatio: number | null;
  bankingCaveat: string | null;
}

export interface ExtendedValuationSuite {
  reverseDcf: ReverseDcfResult;
  ownerEarnings: OwnerEarningsResult;
  residualIncome: ResidualIncomeResult;
  grahamFloor: GrahamAndAssetFloorResult;
  methodologyNote: string;
}

export function calculateReverseDCF(input: {
  freeCashFlow: number | null;
  sharesOutstanding: number | null;
  netDebt: number;
  wacc: number;
  terminalGrowthRate: number;
  currentPrice: number;
  historicalGrowthPct?: number | null;
}): ReverseDcfResult {
  if (
    input.freeCashFlow === null ||
    input.sharesOutstanding === null ||
    input.sharesOutstanding <= 0 ||
    input.freeCashFlow <= 0 ||
    input.currentPrice <= 0
  ) {
    return {
      status: 'INSUFFICIENT_DATA',
      reason: 'Membutuhkan FCF positif, saham beredar, dan harga pasar > 0 untuk memecahkan implied growth.',
      impliedGrowth5yPct: null,
      historicalGrowthPct: input.historicalGrowthPct ?? null,
      expectationGapPct: null,
      assessment: 'Tidak cukup data untuk Reverse DCF.',
    };
  }

  if (input.wacc <= input.terminalGrowthRate) {
    return {
      status: 'INSUFFICIENT_DATA',
      reason: 'WACC harus lebih tinggi daripada Terminal Growth Rate.',
      impliedGrowth5yPct: null,
      historicalGrowthPct: input.historicalGrowthPct ?? null,
      expectationGapPct: null,
      assessment: 'Asumsi diskonto tidak valid.',
    };
  }

  const evalAtGrowth = (g: number): number => {
    const res = calculateDCF({
      freeCashFlow: input.freeCashFlow,
      sharesOutstanding: input.sharesOutstanding,
      netDebt: input.netDebt,
      growthRate5Y: g,
      terminalGrowthRate: input.terminalGrowthRate,
      wacc: input.wacc,
      currentPrice: input.currentPrice,
    });
    return res.intrinsicValuePerShare ?? 0;
  };

  let low = -0.35;
  let high = 0.65;
  const fLow = evalAtGrowth(low) - input.currentPrice;
  const fHigh = evalAtGrowth(high) - input.currentPrice;

  if (fLow > 0) {
    // Even at -35% growth, DCF > current price -> market expects deep contraction
    return {
      status: 'VALID',
      impliedGrowth5yPct: -35,
      historicalGrowthPct: input.historicalGrowthPct ?? null,
      expectationGapPct:
        input.historicalGrowthPct !== null && input.historicalGrowthPct !== undefined
          ? Number((-35 - input.historicalGrowthPct).toFixed(2))
          : null,
      assessment: 'Harga pasar menyiratkan kontraksi FCF > -35%/tahun (valuasi sangat tertekan atau risiko struktural).',
    };
  }
  if (fHigh < 0) {
    return {
      status: 'VALID',
      impliedGrowth5yPct: 65,
      historicalGrowthPct: input.historicalGrowthPct ?? null,
      expectationGapPct:
        input.historicalGrowthPct !== null && input.historicalGrowthPct !== undefined
          ? Number((65 - input.historicalGrowthPct).toFixed(2))
          : null,
      assessment: 'Harga pasar menyiratkan pertumbuhan FCF > +65%/tahun (ekspektasi sangat agresif).',
    };
  }

  for (let i = 0; i < 60; i++) {
    const mid = (low + high) / 2;
    const diff = evalAtGrowth(mid) - input.currentPrice;
    if (Math.abs(diff) < 0.01) {
      low = mid;
      high = mid;
      break;
    }
    if (diff < 0) low = mid;
    else high = mid;
  }

  const impliedPct = Number((((low + high) / 2) * 100).toFixed(2));
  const histPct = input.historicalGrowthPct ?? null;
  const gap = histPct !== null ? Number((impliedPct - histPct).toFixed(2)) : null;

  let assessment = `Pasar menghargai ekspektasi pertumbuhan FCF ~${impliedPct.toFixed(1)}%/tahun selama 5 tahun ke depan.`;
  if (gap !== null) {
    if (gap > 5) {
      assessment += ` Ekspektasi pasar (+${gap.toFixed(1)}% di atas pertumbuhan historis) tergolong tinggi; butuh akselerasi fundamental.`;
    } else if (gap < -3) {
      assessment += ` Ekspektasi pasar (${gap.toFixed(1)}% di bawah pertumbuhan historis) relatif konservatif dibanding rekam jejak.`;
    } else {
      assessment += ` Ekspektasi pasar cukup selaras dengan laju pertumbuhan historis.`;
    }
  }

  return {
    status: 'VALID',
    impliedGrowth5yPct: impliedPct,
    historicalGrowthPct: histPct,
    expectationGapPct: gap,
    assessment,
  };
}

export function calculateExtendedValuationSuite(input: ExtendedValuationInput): ExtendedValuationSuite {
  const wacc = input.waccPct / 100;
  const ke = input.costOfEquityPct / 100;
  const tg = input.terminalGrowthPct / 100;

  // 1. Reverse DCF
  const reverseDcf = calculateReverseDCF({
    freeCashFlow: input.freeCashFlow,
    sharesOutstanding: input.sharesOutstanding,
    netDebt: input.netDebt,
    wacc,
    terminalGrowthRate: tg,
    currentPrice: input.currentPrice,
    historicalGrowthPct: input.historicalRevGrowthPct,
  });

  // 2. Owner Earnings (Buffett): OCF - Maintenance CapEx (fallback to Net Income or FCF)
  let ownerEarnings: OwnerEarningsResult;
  const ocf = input.operatingCashFlow;
  const capexMag = input.capex !== null ? Math.abs(input.capex) : null;
  const derivedOwnerEarnings =
    ocf !== null && capexMag !== null
      ? ocf - capexMag
      : input.freeCashFlow !== null
        ? input.freeCashFlow
        : input.netIncome;

  if (
    derivedOwnerEarnings === null ||
    !input.sharesOutstanding ||
    input.sharesOutstanding <= 0 ||
    derivedOwnerEarnings <= 0
  ) {
    ownerEarnings = {
      status: 'INSUFFICIENT_DATA',
      reason: 'Owner Earnings positif atau jumlah saham beredar tidak tersedia.',
      ownerEarningsTotal: derivedOwnerEarnings,
      ownerEarningsPerShare: null,
      impliedValueAt12x: null,
      fairValueYieldAdjusted: null,
      upsidePct: null,
    };
  } else {
    const oePerShare = derivedOwnerEarnings / input.sharesOutstanding;
    const spread = Math.max(0.035, ke - Math.min(tg, 0.045));
    const fairValueYieldAdjusted = oePerShare / spread;
    const impliedValueAt12x = oePerShare * 12;
    const upsidePct =
      input.currentPrice > 0 ? ((fairValueYieldAdjusted - input.currentPrice) / input.currentPrice) * 100 : null;
    ownerEarnings = {
      status: 'VALID',
      ownerEarningsTotal: derivedOwnerEarnings,
      ownerEarningsPerShare: Number(oePerShare.toFixed(2)),
      impliedValueAt12x: Number(impliedValueAt12x.toFixed(2)),
      fairValueYieldAdjusted: Number(fairValueYieldAdjusted.toFixed(2)),
      upsidePct: upsidePct !== null ? Number(upsidePct.toFixed(2)) : null,
    };
  }

  // 3. Residual Income Model (5Y explicit RI + fading persistence omega = 0.65)
  let residualIncome: ResidualIncomeResult;
  if (input.bvps === null || input.bvps <= 0 || input.roePct === null || ke <= 0.02) {
    residualIncome = {
      status: 'INSUFFICIENT_DATA',
      reason: 'Membutuhkan BVPS > 0 dan data ROE (%) untuk menghitung Residual Income.',
      bvps: input.bvps,
      pvResidualIncome5y: null,
      pvContinuingValue: null,
      fairValuePerShare: null,
      upsidePct: null,
    };
  } else {
    const roe = input.roePct / 100;
    const payoutProxy = 0.4;
    let book = input.bvps;
    let pvRi = 0;
    let lastRi = 0;
    for (let yr = 1; yr <= 5; yr++) {
      // Smoothly mean-revert ROE 15% toward Cost of Equity by year 5
      const fadedRoe = roe - (roe - ke) * ((yr - 1) * 0.06);
      const epsYr = book * fadedRoe;
      const ri = (fadedRoe - ke) * book;
      pvRi += ri / Math.pow(1 + ke, yr);
      lastRi = ri;
      book = book + epsYr * (1 - payoutProxy);
    }
    const omega = 0.65;
    const contVal = lastRi > 0 ? (lastRi * omega) / (1 + ke - omega) : 0;
    const pvCont = contVal / Math.pow(1 + ke, 5);
    const fairVal = Math.max(0, input.bvps + pvRi + pvCont);
    const upside = input.currentPrice > 0 ? ((fairVal - input.currentPrice) / input.currentPrice) * 100 : null;

    residualIncome = {
      status: 'VALID',
      bvps: Number(input.bvps.toFixed(2)),
      pvResidualIncome5y: Number(pvRi.toFixed(2)),
      pvContinuingValue: Number(pvCont.toFixed(2)),
      fairValuePerShare: Number(fairVal.toFixed(2)),
      upsidePct: upside !== null ? Number(upside.toFixed(2)) : null,
    };
  }

  // 4. Benjamin Graham & Asset-Based Floor
  const isFinancial = input.sectorName.toLowerCase().includes('keuangan');
  const netCashPerShare =
    input.sharesOutstanding && input.sharesOutstanding > 0 ? -input.netDebt / input.sharesOutstanding : null;
  const pbvRatio =
    input.bvps && input.bvps > 0 && input.currentPrice > 0 ? input.currentPrice / input.bvps : null;

  let grahamFloor: GrahamAndAssetFloorResult;
  if (input.eps !== null && input.eps > 0 && input.bvps !== null && input.bvps > 0) {
    const grahamNumber = Math.sqrt(22.5 * input.eps * input.bvps);
    grahamFloor = {
      status: 'VALID',
      grahamNumber: Number(grahamNumber.toFixed(2)),
      bvps: Number(input.bvps.toFixed(2)),
      netCashPerShare: netCashPerShare !== null ? Number(netCashPerShare.toFixed(2)) : null,
      pbvRatio: pbvRatio !== null ? Number(pbvRatio.toFixed(2)) : null,
      bankingCaveat: isFinancial
        ? 'Emiten sektor Keuangan: Net Debt dan FCF standar kurang representatif karena dana pihak ketiga (simpanan nasabah) merupakan bahan baku operasional bank; utamakan Residual Income / DDM / PBV vs ROE.'
        : null,
    };
  } else {
    grahamFloor = {
      status: 'INSUFFICIENT_DATA',
      reason: 'EPS dan BVPS positif diperlukan untuk Formula Graham (√(22.5 × EPS × BVPS)).',
      grahamNumber: null,
      bvps: input.bvps,
      netCashPerShare: netCashPerShare !== null ? Number(netCashPerShare.toFixed(2)) : null,
      pbvRatio: pbvRatio !== null ? Number(pbvRatio.toFixed(2)) : null,
      bankingCaveat: isFinancial
        ? 'Untuk bank, evaluasi berbasis PBV vs ROE dan DDM lebih relevan daripada FCF non-finansial.'
        : null,
    };
  }

  return {
    reverseDcf,
    ownerEarnings,
    residualIncome,
    grahamFloor,
    methodologyNote:
      'Semua model lanjutan dihitung secara deterministik dari laporan keuangan terbaru di PostgreSQL. Perbedaan antar model mencerminkan sensitivitas asumsi kapital, siklus arus kas, dan struktur neraca sektor.',
  };
}

// ============================================================================
// 2. PORTFOLIO QUANTITATIVE OPTIMIZATION & EFFICIENT FRONTIER
// ============================================================================

export interface PortfolioOptimizationAsset {
  symbol: string;
  currentWeightPct: number;
  expectedReturnPct: number;
  annualVolatilityPct: number;
}

export interface PortfolioOptimizationStrategy {
  id: 'CURRENT' | 'EQUAL_WEIGHT' | 'RISK_PARITY' | 'MIN_VARIANCE' | 'MAX_SHARPE';
  label: string;
  description: string;
  weightsPct: Record<string, number>;
  expectedReturnPct: number;
  annualVolatilityPct: number;
  sharpeRatio: number | null;
}

export interface FrontierPoint {
  volatilityPct: number;
  expectedReturnPct: number;
  sharpeRatio: number | null;
  label?: string;
}

export interface PortfolioOptimizationResult {
  available: boolean;
  reason?: string;
  observations: number;
  symbols: string[];
  assets: PortfolioOptimizationAsset[];
  strategies: PortfolioOptimizationStrategy[];
  frontier: FrontierPoint[];
  disclaimer: string;
}

function projectToSimplex(weights: number[]): number[] {
  const n = weights.length;
  const u = [...weights].sort((a, b) => b - a);
  let cssv = 0;
  let rho = -1;
  for (let i = 0; i < n; i++) {
    cssv += u[i];
    const t = (cssv - 1) / (i + 1);
    if (u[i] - t > 0) rho = i;
  }
  const theta = (u.slice(0, rho + 1).reduce((s, v) => s + v, 0) - 1) / (rho + 1);
  return weights.map((v) => Math.max(0, v - theta));
}

function evalPortfolioStats(
  w: number[],
  mu: number[],
  cov: number[][],
  rf: number
): { ret: number; vol: number; sharpe: number | null } {
  const n = w.length;
  let ret = 0;
  for (let i = 0; i < n; i++) ret += w[i] * mu[i];
  let variance = 0;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      variance += w[i] * w[j] * cov[i][j];
    }
  }
  const vol = Math.sqrt(Math.max(1e-10, variance));
  const sharpe = vol > 1e-6 ? (ret - rf) / vol : null;
  return { ret, vol, sharpe };
}

export function computePortfolioOptimization(params: {
  symbols: string[];
  currentWeightsPct: number[];
  dailyReturnsBySymbol: Record<string, number[]>;
  riskFreeRateAnnual?: number;
}): PortfolioOptimizationResult {
  const rf = params.riskFreeRateAnnual ?? 0.06;
  const validSymbols = params.symbols.filter(
    (s) => (params.dailyReturnsBySymbol[s]?.length ?? 0) >= 30
  );

  if (validSymbols.length < 2) {
    return {
      available: false,
      reason: 'Diperlukan minimal 2 emiten aktif dengan >= 30 hari histori return untuk optimasi kovarians & Efficient Frontier.',
      observations: 0,
      symbols: validSymbols,
      assets: [],
      strategies: [],
      frontier: [],
      disclaimer:
        'Optimasi berbasis statistik return historis tidak menjamin imbal hasil atau korelasi di masa mendatang.',
    };
  }

  const n = validSymbols.length;
  const minLen = Math.min(...validSymbols.map((s) => params.dailyReturnsBySymbol[s].length));
  const tradingDays = 252;

  const series = validSymbols.map((s) => {
    const arr = params.dailyReturnsBySymbol[s];
    return arr.slice(arr.length - minLen);
  });

  // Annualized mean return & covariance
  const meansDaily = series.map((arr) => arr.reduce((s, v) => s + v, 0) / minLen);
  const mu = meansDaily.map((m) => m * tradingDays);

  const cov: number[][] = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = i; j < n; j++) {
      let sum = 0;
      for (let t = 0; t < minLen; t++) {
        sum += (series[i][t] - meansDaily[i]) * (series[j][t] - meansDaily[j]);
      }
      const c = (sum / Math.max(1, minLen - 1)) * tradingDays;
      cov[i][j] = c;
      cov[j][i] = c;
    }
    // Small ridge regularization for numerical stability
    cov[i][i] = Math.max(cov[i][i], 1e-6);
  }

  const curRawWeights = validSymbols.map((s) => {
    const idx = params.symbols.indexOf(s);
    return idx >= 0 ? Math.max(0, params.currentWeightsPct[idx] ?? 0) : 0;
  });
  const curSum = curRawWeights.reduce((s, v) => s + v, 0) || 1;
  const wCurrent = curRawWeights.map((v) => v / curSum);
  const wEqual = new Array(n).fill(1 / n);

  // Inverse-volatility (Risk Parity proxy)
  const vols = cov.map((row, i) => Math.sqrt(row[i]));
  const invVols = vols.map((v) => (v > 1e-6 ? 1 / v : 1));
  const invSum = invVols.reduce((s, v) => s + v, 0);
  const wRiskParity = invVols.map((v) => v / invSum);

  // Projected gradient solver on simplex for variance minimization with optional return penalty lambda
  const solveMeanVariance = (riskAversionLambda: number): number[] => {
    let w = [...wEqual];
    const step = 0.08;
    for (let iter = 0; iter < 300; iter++) {
      // Minimize: 0.5 * w^T Cov w - (1/lambda) * mu^T w -> grad = Cov*w - (1/lambda)*mu
      const grad = new Array(n).fill(0);
      for (let i = 0; i < n; i++) {
        let covW = 0;
        for (let j = 0; j < n; j++) covW += cov[i][j] * w[j];
        grad[i] = covW - riskAversionLambda * mu[i];
      }
      const next = w.map((wi, i) => wi - step * grad[i]);
      w = projectToSimplex(next);
    }
    return w;
  };

  const wMinVar = solveMeanVariance(0);

  // Generate Efficient Frontier by sweeping return preference parameter and pick Max Sharpe
  const frontierLambdas = [0, 0.015, 0.03, 0.05, 0.08, 0.12, 0.18, 0.25, 0.35, 0.5, 0.75, 1.1, 1.6, 2.5];
  const frontier: FrontierPoint[] = [];
  let bestSharpe = -Infinity;
  let wMaxSharpe = [...wEqual];

  for (const lam of frontierLambdas) {
    const wCand = solveMeanVariance(lam);
    const st = evalPortfolioStats(wCand, mu, cov, rf);
    frontier.push({
      volatilityPct: Number((st.vol * 100).toFixed(2)),
      expectedReturnPct: Number((st.ret * 100).toFixed(2)),
      sharpeRatio: st.sharpe !== null ? Number(st.sharpe.toFixed(2)) : null,
    });
    if (st.sharpe !== null && st.sharpe > bestSharpe) {
      bestSharpe = st.sharpe;
      wMaxSharpe = wCand;
    }
  }

  // Sort frontier cleanly by volatility ascending
  frontier.sort((a, b) => a.volatilityPct - b.volatilityPct);

  const toWeightMap = (w: number[]) => {
    const m: Record<string, number> = {};
    validSymbols.forEach((s, idx) => {
      m[s] = Number((w[idx] * 100).toFixed(1));
    });
    return m;
  };

  const makeStrategy = (
    id: PortfolioOptimizationStrategy['id'],
    label: string,
    description: string,
    w: number[]
  ): PortfolioOptimizationStrategy => {
    const st = evalPortfolioStats(w, mu, cov, rf);
    return {
      id,
      label,
      description,
      weightsPct: toWeightMap(w),
      expectedReturnPct: Number((st.ret * 100).toFixed(2)),
      annualVolatilityPct: Number((st.vol * 100).toFixed(2)),
      sharpeRatio: st.sharpe !== null ? Number(st.sharpe.toFixed(2)) : null,
    };
  };

  const strategies: PortfolioOptimizationStrategy[] = [
    makeStrategy('CURRENT', 'Bobot Aktual Saat Ini', 'Komposisi kepemilikan portofolio Anda sekarang.', wCurrent),
    makeStrategy('MIN_VARIANCE', 'Minimum Variance', 'Meminimalkan volatilitas total portofolio berdasarkan matriks kovarians.', wMinVar),
    makeStrategy('MAX_SHARPE', 'Max Sharpe (Tangency)', 'Memaksimalkan rasio excess return per unit volatilitas terhadap BI Rate.', wMaxSharpe),
    makeStrategy('RISK_PARITY', 'Risk Parity (Inv-Vol)', 'Menyeimbangkan kontribusi volatilitas antar emiten tanpa bias ekspektasi return.', wRiskParity),
    makeStrategy('EQUAL_WEIGHT', 'Equal Weight (1/N)', 'Membagi modal merata ke seluruh emiten terpilih sebagai baseline netral.', wEqual),
  ];

  const assets: PortfolioOptimizationAsset[] = validSymbols.map((s, idx) => ({
    symbol: s,
    currentWeightPct: Number((wCurrent[idx] * 100).toFixed(1)),
    expectedReturnPct: Number((mu[idx] * 100).toFixed(2)),
    annualVolatilityPct: Number((vols[idx] * 100).toFixed(2)),
  }));

  return {
    available: true,
    observations: minLen,
    symbols: validSymbols,
    assets,
    strategies,
    frontier,
    disclaimer:
      'Matriks kovarians & Efficient Frontier dihitung dari return historis harian yang disetahunkan (252 hari bursa). Return historis tidak menjamin imbal hasil masa depan; gunakan hanya sebagai alat pembanding alokasi (decision support, bukan eksekusi otomatis).',
  };
}

// ============================================================================
// 3. 13-CRITERIA INVESTMENT QUALITY CHECKLIST (STRICT NON-INFLATING SCORECARD)
// ============================================================================

export type ChecklistVerdict = 'PASS' | 'CONDITIONAL' | 'REJECT';

export interface QualityChecklistCriterion {
  id: string;
  category: 'PROFITABILITAS' | 'NERACA' | 'VALUASI' | 'ARUS_KAS' | 'RISIKO_PASAR' | 'TATA_KELOLA';
  title: string;
  status: 'MEMENUHI' | 'PERLU_WASPADA' | 'GAGAL' | 'DATA_TERBATAS';
  actualFormatted: string;
  benchmarkRule: string;
  rationale: string;
}

export interface InvestmentQualityChecklistResult {
  symbol: string;
  verdict: ChecklistVerdict;
  passedCount: number;
  warningCount: number;
  failedCount: number;
  missingCount: number;
  criteria: QualityChecklistCriterion[];
  contrarianWarning: string;
}

export function evaluateInvestmentQualityChecklist(stock: StockSummary): InvestmentQualityChecklistResult {
  const r = stock.ratios;
  const isFinancial = stock.sectorName.toLowerCase().includes('keuangan');
  const criteria: QualityChecklistCriterion[] = [];

  const pushCrit = (c: QualityChecklistCriterion) => criteria.push(c);

  // 1. ROE >= 12%
  const roe = r?.roePct ?? null;
  pushCrit({
    id: 'roe_quality',
    category: 'PROFITABILITAS',
    title: '1. Return on Equity (ROE)',
    status: roe === null ? 'DATA_TERBATAS' : roe >= 14 ? 'MEMENUHI' : roe >= 8 ? 'PERLU_WASPADA' : 'GAGAL',
    actualFormatted: roe !== null ? `${roe.toFixed(1)}%` : '—',
    benchmarkRule: '>= 14% ideal · 8–14% moderat',
    rationale: roe !== null && roe >= 14 ? 'Efisiensi pengembalian ekuitas pemegang saham solid.' : 'ROE di bawah standar kualitas tinggi atau belum tersedia.',
  });

  // 2. ROA / ROIC Efficiency
  const roic = r?.roicPct ?? r?.roaPct ?? null;
  pushCrit({
    id: 'roic_roa',
    category: 'PROFITABILITAS',
    title: isFinancial ? '2. Return on Assets (ROA)' : '2. Return on Invested Capital (ROIC)',
    status:
      roic === null
        ? 'DATA_TERBATAS'
        : (isFinancial ? roic >= 1.5 : roic >= 10)
          ? 'MEMENUHI'
          : (isFinancial ? roic >= 0.8 : roic >= 5)
            ? 'PERLU_WASPADA'
            : 'GAGAL',
    actualFormatted: roic !== null ? `${roic.toFixed(1)}%` : '—',
    benchmarkRule: isFinancial ? 'ROA >= 1.5% (Perbankan)' : 'ROIC >= 10% (Non-Bank)',
    rationale: 'Mengukur daya hasil modal operasional sebelum rekayasa leverage utang.',
  });

  // 3. Operating Margin
  const opm = r?.operatingMarginPct ?? null;
  pushCrit({
    id: 'operating_margin',
    category: 'PROFITABILITAS',
    title: '3. Margin Laba Usaha (Operating Margin)',
    status: opm === null ? 'DATA_TERBATAS' : opm >= 15 ? 'MEMENUHI' : opm >= 7 ? 'PERLU_WASPADA' : 'GAGAL',
    actualFormatted: opm !== null ? `${opm.toFixed(1)}%` : '—',
    benchmarkRule: '>= 15% parit ekonomi kuat',
    rationale: 'Margin tipis membuat emiten rentan terhadap kenaikan biaya bahan baku atau persaingan harga.',
  });

  // 4. Net Margin
  const npm = r?.netMarginPct ?? null;
  pushCrit({
    id: 'net_margin',
    category: 'PROFITABILITAS',
    title: '4. Net Profit Margin',
    status: npm === null ? 'DATA_TERBATAS' : npm >= 10 ? 'MEMENUHI' : npm >= 4 ? 'PERLU_WASPADA' : 'GAGAL',
    actualFormatted: npm !== null ? `${npm.toFixed(1)}%` : '—',
    benchmarkRule: '>= 10% sehat · < 4% tipis',
    rationale: 'Menjaga penyangga laba bersih terhadap beban bunga & pajak.',
  });

  // 5. Revenue Growth
  const revG = r?.revenueGrowthPct ?? null;
  pushCrit({
    id: 'revenue_growth',
    category: 'PROFITABILITAS',
    title: '5. Pertumbuhan Pendapatan YoY',
    status: revG === null ? 'DATA_TERBATAS' : revG >= 5 ? 'MEMENUHI' : revG >= 0 ? 'PERLU_WASPADA' : 'GAGAL',
    actualFormatted: revG !== null ? `${revG.toFixed(1)}%` : '—',
    benchmarkRule: '>= 5% tumbuh positif',
    rationale: 'Pertumbuhan pendapatan negatif menandakan kehilangan pangsa pasar atau tekanan siklus.',
  });

  // 6. Earnings Growth
  const niG = r?.netIncomeGrowthPct ?? r?.epsGrowthPct ?? null;
  pushCrit({
    id: 'earnings_growth',
    category: 'PROFITABILITAS',
    title: '6. Pertumbuhan Laba Bersih / EPS YoY',
    status: niG === null ? 'DATA_TERBATAS' : niG >= 5 ? 'MEMENUHI' : niG >= -5 ? 'PERLU_WASPADA' : 'GAGAL',
    actualFormatted: niG !== null ? `${niG.toFixed(1)}%` : '—',
    benchmarkRule: '>= 5% pertumbuhan laba riil',
    rationale: 'Memastikan ekspansi pendapatan menetes menjadi laba pemegang saham.',
  });

  // 7. Leverage DER
  const der = r?.der ?? null;
  pushCrit({
    id: 'leverage_der',
    category: 'NERACA',
    title: '7. Rasio Utang terhadap Ekuitas (DER)',
    status:
      der === null
        ? 'DATA_TERBATAS'
        : isFinancial
          ? der <= 8.5
            ? 'MEMENUHI'
            : 'PERLU_WASPADA'
          : der <= 1.2
            ? 'MEMENUHI'
            : der <= 2.2
              ? 'PERLU_WASPADA'
              : 'GAGAL',
    actualFormatted: der !== null ? `${der.toFixed(2)}x` : '—',
    benchmarkRule: isFinancial ? 'Bank <= 8.5x (termasuk DPK)' : 'Non-Bank <= 1.2x konservatif',
    rationale: 'Utang berlebih memperbesar risiko gagal bayar saat suku bunga BI Rate meningkat.',
  });

  // 8. Current Ratio
  const cr = r?.currentRatio ?? null;
  pushCrit({
    id: 'current_ratio',
    category: 'NERACA',
    title: '8. Rasio Lancar (Current Ratio)',
    status:
      isFinancial
        ? 'MEMENUHI'
        : cr === null
          ? 'DATA_TERBATAS'
          : cr >= 1.25
            ? 'MEMENUHI'
            : cr >= 0.9
              ? 'PERLU_WASPADA'
              : 'GAGAL',
    actualFormatted: isFinancial ? 'N/A (Bank)' : cr !== null ? `${cr.toFixed(2)}x` : '—',
    benchmarkRule: isFinancial ? 'Dikecualikan untuk perbankan' : '>= 1.25x aset lancar vs kewajiban lancar',
    rationale: 'Menilai ketahanan kas jangka pendek terhadap kewajiban 12 bulan ke depan.',
  });

  // 9. Free Cash Flow
  const fcf = r?.freeCashFlow ?? null;
  pushCrit({
    id: 'fcf_positive',
    category: 'ARUS_KAS',
    title: '9. Free Cash Flow (FCF) Tahunan Positif',
    status: fcf === null ? 'DATA_TERBATAS' : fcf > 0 ? 'MEMENUHI' : 'GAGAL',
    actualFormatted: fcf !== null ? `Rp ${(fcf / 1e12).toFixed(2)} T` : '—',
    benchmarkRule: 'FCF > 0 (surplus arus kas bebas)',
    rationale: 'Laba akuntansi tanpa arus kas bebas nyata berisiko pada ekspansi modal yang menggerus nilai.',
  });

  // 10. Valuation PER Discipline
  const per = r?.per ?? null;
  pushCrit({
    id: 'valuation_per',
    category: 'VALUASI',
    title: '10. Disiplin Harga PER',
    status: per === null ? 'DATA_TERBATAS' : per > 0 && per <= 18 ? 'MEMENUHI' : per <= 28 ? 'PERLU_WASPADA' : 'GAGAL',
    actualFormatted: per !== null ? `${per.toFixed(1)}x` : '—',
    benchmarkRule: '<= 18x wajar · > 28x mahal / rugi',
    rationale: 'Membayar kelipatan terlalu mahal mempersempit margin of safety sekalipun bisnis bagus.',
  });

  // 11. Valuation PBV vs Quality
  const pbv = r?.pbv ?? null;
  pushCrit({
    id: 'valuation_pbv',
    category: 'VALUASI',
    title: '11. Kewajaran PBV terhadap Profitabilitas',
    status:
      pbv === null
        ? 'DATA_TERBATAS'
        : pbv <= 2.5 || (roe !== null && roe >= 18 && pbv <= 4.0)
          ? 'MEMENUHI'
          : pbv <= 5.0
            ? 'PERLU_WASPADA'
            : 'GAGAL',
    actualFormatted: pbv !== null ? `${pbv.toFixed(2)}x` : '—',
    benchmarkRule: '<= 2.5x umum atau <= 4x jika ROE >= 18%',
    rationale: 'Mengaitkan premi nilai buku dengan produktivitas ROE agar terhindar dari jebakan valuasi mahal.',
  });

  // 12. Dividend & Shareholder Return
  const divY = r?.dividendYieldPct ?? null;
  const payout = r?.payoutRatioPct ?? null;
  pushCrit({
    id: 'dividend_discipline',
    category: 'TATA_KELOLA',
    title: '12. Rekam Jejak & Keberlanjutan Dividen',
    status:
      divY === null
        ? 'DATA_TERBATAS'
        : divY >= 2.5 && (payout === null || payout <= 85)
          ? 'MEMENUHI'
          : divY > 0
            ? 'PERLU_WASPADA'
            : 'GAGAL',
    actualFormatted: divY !== null ? `${divY.toFixed(2)}% (Payout ${payout !== null ? `${payout.toFixed(0)}%` : '—'})` : '—',
    benchmarkRule: 'Yield >= 2.5% dengan Payout <= 85%',
    rationale: 'Dividen konsisten tanpa payout berlebihan membuktikan disiplin alokasi modal manajemen.',
  });

  // 13. Liquidity & Market Risk (ADV & Beta)
  const adv = stock.tradingValue;
  const beta = stock.beta1y;
  pushCrit({
    id: 'market_liquidity',
    category: 'RISIKO_PASAR',
    title: '13. Likuiditas Harian BEI & Sensitivitas Beta',
    status:
      adv >= 10_000_000_000 && (beta === null || beta <= 1.35)
        ? 'MEMENUHI'
        : adv >= 1_000_000_000
          ? 'PERLU_WASPADA'
          : 'GAGAL',
    actualFormatted: `Rp ${(adv / 1e9).toFixed(1)} M/hari · Beta ${beta !== null ? beta.toFixed(2) : '—'}`,
    benchmarkRule: 'Nilai Transaksi >= Rp 10 M/hari · Beta <= 1.35',
    rationale: 'Likuiditas tipis meningkatkan slippage keluar saat pasar terkoreksi tajam.',
  });

  const passedCount = criteria.filter((c) => c.status === 'MEMENUHI').length;
  const warningCount = criteria.filter((c) => c.status === 'PERLU_WASPADA').length;
  const failedCount = criteria.filter((c) => c.status === 'GAGAL').length;
  const missingCount = criteria.filter((c) => c.status === 'DATA_TERBATAS').length;

  let verdict: ChecklistVerdict = 'CONDITIONAL';
  if (failedCount >= 3 || passedCount <= 5) verdict = 'REJECT';
  else if (failedCount === 0 && passedCount >= 9 && missingCount <= 2) verdict = 'PASS';

  const weakest = criteria.filter((c) => c.status === 'GAGAL' || c.status === 'PERLU_WASPADA').slice(0, 2);
  const contrarianWarning =
    weakest.length > 0
      ? `Poin kehati-hatian utama pada ${stock.symbol}: ${weakest.map((w) => `${w.title} (${w.actualFormatted})`).join('; ')}.`
      : `Meskipun seluruh 13 kriteria terpenuhi, tetap evaluasi risiko siklus sektoral dan ketergantungan pada asumsi pertumbuhan masa depan.`;

  return {
    symbol: stock.symbol,
    verdict,
    passedCount,
    warningCount,
    failedCount,
    missingCount,
    criteria,
    contrarianWarning,
  };
}

// ============================================================================
// 4. THESIS VERSIONING & DRIFT DETECTION
// ============================================================================

export interface ThesisSnapshotRecord {
  version: number;
  savedAt: string;
  conviction: 'HIGH' | 'MEDIUM' | 'LOW';
  targetPrice: number | null;
  horizon: string;
  entryRationale: string;
  riskFactors: string;
}

export interface ThesisDriftAnalysis {
  hasDrift: boolean;
  targetDeltaPct: number | null;
  convictionChanged: boolean;
  upsideToTargetPct: number | null;
  invalidationAlert: string | null;
  summary: string;
}

export function analyzeThesisDrift(params: {
  latest: ThesisSnapshotRecord;
  previous?: ThesisSnapshotRecord | null;
  currentPrice?: number | null;
}): ThesisDriftAnalysis {
  const { latest, previous, currentPrice } = params;
  const upsideToTargetPct =
    latest.targetPrice && currentPrice && currentPrice > 0
      ? Number((((latest.targetPrice - currentPrice) / currentPrice) * 100).toFixed(2))
      : null;

  let targetDeltaPct: number | null = null;
  let convictionChanged = false;
  if (previous) {
    convictionChanged = previous.conviction !== latest.conviction;
    if (previous.targetPrice && previous.targetPrice > 0 && latest.targetPrice) {
      targetDeltaPct = Number(
        (((latest.targetPrice - previous.targetPrice) / previous.targetPrice) * 100).toFixed(2)
      );
    }
  }

  let invalidationAlert: string | null = null;
  if (upsideToTargetPct !== null && upsideToTargetPct <= -10) {
    invalidationAlert = `Harga pasar sudah melampaui target tesis sebesar ${Math.abs(upsideToTargetPct).toFixed(1)}% — evaluasi apakah perlu take-profit atau revisi target berbasis fundamental.`;
  } else if (latest.conviction === 'LOW') {
    invalidationAlert = 'Keyakinan tesis ditandai LOW — pastikan tidak menahan posisi hanya karena bias enggan rugi (sunk cost).';
  }

  const hasDrift =
    Boolean(previous) &&
    (convictionChanged ||
      (targetDeltaPct !== null && Math.abs(targetDeltaPct) >= 10) ||
      previous?.entryRationale !== latest.entryRationale);

  let summary = 'Belum ada revisi versi tesis sebelumnya.';
  if (previous) {
    const parts: string[] = [];
    if (convictionChanged) parts.push(`Keyakinan berubah ${previous.conviction} -> ${latest.conviction}`);
    if (targetDeltaPct !== null) {
      parts.push(`Target harga bergeser ${targetDeltaPct >= 0 ? '+' : ''}${targetDeltaPct.toFixed(1)}%`);
    }
    if (parts.length === 0) parts.push('Narasi rasional diperbarui tanpa mengubah target/keyakinan.');
    summary = parts.join(' · ');
  }

  return {
    hasDrift,
    targetDeltaPct,
    convictionChanged,
    upsideToTargetPct,
    invalidationAlert,
    summary,
  };
}

// ============================================================================
// 5. DATA QUALITY & DISCREPANCY AUDITOR (§20-21)
// ============================================================================

export interface StockDataDiscrepancy {
  symbol: string;
  severity: 'WARNING' | 'INFO';
  field: string;
  message: string;
}

export function auditStockUniverseDataQuality(stocks: StockSummary[]): {
  totalAudited: number;
  cleanCount: number;
  discrepancies: StockDataDiscrepancy[];
} {
  const discrepancies: StockDataDiscrepancy[] = [];
  const symbolsWithIssue = new Set<string>();

  for (const s of stocks) {
    if (s.close <= 0) {
      symbolsWithIssue.add(s.symbol);
      discrepancies.push({
        symbol: s.symbol,
        severity: 'WARNING',
        field: 'close',
        message: 'Harga penutupan <= 0 atau belum tersedia.',
      });
    }
    if (s.sharesOutstanding > 0 && s.marketCap && s.close > 0) {
      const impliedMcap = s.sharesOutstanding * s.close;
      const diffPct = Math.abs(impliedMcap - s.marketCap) / Math.max(1, impliedMcap);
      if (diffPct > 0.05) {
        symbolsWithIssue.add(s.symbol);
        discrepancies.push({
          symbol: s.symbol,
          severity: 'WARNING',
          field: 'marketCap',
          message: `Selisih kapitalisasi pasar vs (Harga × Saham Beredar) sebesar ${(diffPct * 100).toFixed(1)}%.`,
        });
      }
    }
    if (s.high52w && s.low52w && s.high52w < s.low52w) {
      symbolsWithIssue.add(s.symbol);
      discrepancies.push({
        symbol: s.symbol,
        severity: 'WARNING',
        field: '52w_range',
        message: '52W High tercatat lebih rendah daripada 52W Low.',
      });
    }
    if (!s.ratios) {
      symbolsWithIssue.add(s.symbol);
      discrepancies.push({
        symbol: s.symbol,
        severity: 'INFO',
        field: 'ratios',
        message: 'Rasio keuangan tahunan terbaru belum terhubung.',
      });
    }
  }

  return {
    totalAudited: stocks.length,
    cleanCount: Math.max(0, stocks.length - symbolsWithIssue.size),
    discrepancies: discrepancies.slice(0, 20),
  };
}
