import type {
  LedgerReconciliationResult,
  LedgerTransaction,
  ReconciledHolding,
  RiskMetricsResult,
} from './finance.ts';
import type { PortfolioRecord, StockSummary, UserSettingsData } from '../context/TerminalContext.tsx';

export interface MonthlyCashFlowBucket {
  month: string; // YYYY-MM
  deposits: number;
  withdrawals: number;
  buys: number;
  sells: number;
  dividendsAndInterest: number;
  feesAndTaxes: number;
  netExternalFlow: number;
}

export interface PortfolioCashFlowAnalysis {
  totalDeposits: number;
  totalWithdrawals: number;
  netExternalCashflow: number;
  totalBuyVolume: number;
  totalSellVolume: number;
  dividendIncome: number;
  interestIncome: number;
  passiveIncomeTotal: number;
  totalFees: number;
  totalTaxes: number;
  totalFeesAndTaxes: number;
  feeDragOfCapitalPct: number | null;
  feeDragOfTurnoverPct: number | null;
  cashBalance: number;
  equityValue: number;
  totalValue: number;
  cashRatioPct: number | null;
  investedRatioPct: number | null;
  monthlySeries: MonthlyCashFlowBucket[];
  hasCashFlowHistory: boolean;
}

export function analyzePortfolioCashFlowAndLiquidity(
  transactions: LedgerTransaction[],
  summary: LedgerReconciliationResult | undefined
): PortfolioCashFlowAnalysis {
  let totalDeposits = 0;
  let totalWithdrawals = 0;
  let totalBuyVolume = 0;
  let totalSellVolume = 0;
  let dividendIncome = 0;
  let interestIncome = 0;
  let totalFees = 0;
  let totalTaxes = 0;

  const monthlyMap = new Map<string, MonthlyCashFlowBucket>();
  const ensureMonth = (ym: string): MonthlyCashFlowBucket => {
    let b = monthlyMap.get(ym);
    if (!b) {
      b = {
        month: ym,
        deposits: 0,
        withdrawals: 0,
        buys: 0,
        sells: 0,
        dividendsAndInterest: 0,
        feesAndTaxes: 0,
        netExternalFlow: 0,
      };
      monthlyMap.set(ym, b);
    }
    return b;
  };

  for (const tx of transactions) {
    const ym = tx.txDate.slice(0, 7);
    const b = ensureMonth(ym);
    const fee = Math.max(0, tx.feeAmount || 0);
    const tax = Math.max(0, tx.taxAmount || 0);
    totalFees += fee;
    totalTaxes += tax;
    b.feesAndTaxes += fee + tax;

    const cashNominal = tx.units > 0 ? tx.units * tx.price : tx.price;
    if (tx.txType === 'DEPOSIT' || tx.txType === 'TRANSFER_IN') {
      totalDeposits += cashNominal;
      b.deposits += cashNominal;
      b.netExternalFlow += cashNominal;
    } else if (tx.txType === 'WITHDRAWAL' || tx.txType === 'TRANSFER_OUT') {
      totalWithdrawals += cashNominal;
      b.withdrawals += cashNominal;
      b.netExternalFlow -= cashNominal;
    } else if (tx.txType === 'BUY' || tx.txType === 'RIGHTS_ISSUE') {
      const gross = tx.units * tx.price;
      totalBuyVolume += gross;
      b.buys += gross;
    } else if (tx.txType === 'SELL') {
      const gross = tx.units * tx.price;
      totalSellVolume += gross;
      b.sells += gross;
    } else if (tx.txType === 'DIVIDEND') {
      const net = Math.max(0, cashNominal - fee - tax);
      dividendIncome += net;
      b.dividendsAndInterest += net;
    } else if (tx.txType === 'INTEREST') {
      const net = Math.max(0, cashNominal - fee - tax);
      interestIncome += net;
      b.dividendsAndInterest += net;
    } else if (tx.txType === 'FEE') {
      totalFees += cashNominal;
      b.feesAndTaxes += cashNominal;
    } else if (tx.txType === 'TAX') {
      totalTaxes += cashNominal;
      b.feesAndTaxes += cashNominal;
    }
  }

  const cashBalance = summary?.cashBalance ?? 0;
  const equityValue = summary?.equityValue ?? 0;
  const totalValue = summary?.totalValue ?? cashBalance + equityValue;
  const netExternalCashflow = summary?.netExternalCashflow ?? totalDeposits - totalWithdrawals;
  const resolvedDividends = summary?.dividendIncome ?? dividendIncome;
  const resolvedInterest = summary?.interestIncome ?? interestIncome;
  const totalFeesAndTaxes = summary?.totalFeesAndTaxes ?? totalFees + totalTaxes;

  const capitalDenominator = netExternalCashflow > 0 ? netExternalCashflow : totalDeposits > 0 ? totalDeposits : totalValue;
  const turnover = totalBuyVolume + totalSellVolume;

  const monthlySeries = Array.from(monthlyMap.values()).sort((a, b) => a.month.localeCompare(b.month));

  return {
    totalDeposits,
    totalWithdrawals,
    netExternalCashflow,
    totalBuyVolume,
    totalSellVolume,
    dividendIncome: resolvedDividends,
    interestIncome: resolvedInterest,
    passiveIncomeTotal: resolvedDividends + resolvedInterest,
    totalFees,
    totalTaxes,
    totalFeesAndTaxes,
    feeDragOfCapitalPct: capitalDenominator > 0 ? (totalFeesAndTaxes / capitalDenominator) * 100 : null,
    feeDragOfTurnoverPct: turnover > 0 ? (totalFeesAndTaxes / turnover) * 100 : null,
    cashBalance,
    equityValue,
    totalValue,
    cashRatioPct: totalValue > 0 ? (cashBalance / totalValue) * 100 : null,
    investedRatioPct: totalValue > 0 ? (equityValue / totalValue) * 100 : null,
    monthlySeries,
    hasCashFlowHistory: transactions.length > 0,
  };
}

export interface RealReturnComparison {
  nominalReturnPct: number | null;
  realReturnPct: number | null;
  inflationAssumptionPct: number;
  purchasingPowerDragPct: number | null;
  yearsEvaluated: number;
}

export function computeNominalVsRealReturn(
  nominalReturnPct: number | null | undefined,
  annualInflationPct: number,
  years = 1
): RealReturnComparison {
  const safeInf = Number.isFinite(annualInflationPct) ? Math.max(-5, Math.min(50, annualInflationPct)) : 2.8;
  const safeYears = Number.isFinite(years) && years > 0 ? years : 1;

  if (nominalReturnPct === null || nominalReturnPct === undefined || !Number.isFinite(nominalReturnPct)) {
    return {
      nominalReturnPct: null,
      realReturnPct: null,
      inflationAssumptionPct: safeInf,
      purchasingPowerDragPct: null,
      yearsEvaluated: safeYears,
    };
  }

  const rNom = nominalReturnPct / 100;
  const infCompound = Math.pow(1 + safeInf / 100, safeYears);
  const realReturnPct = ((1 + rNom) / infCompound - 1) * 100;
  const purchasingPowerDragPct = nominalReturnPct - realReturnPct;

  return {
    nominalReturnPct,
    realReturnPct,
    inflationAssumptionPct: safeInf,
    purchasingPowerDragPct,
    yearsEvaluated: safeYears,
  };
}

export type DiagnosticStatus = 'OPTIMAL' | 'WATCH' | 'ATTENTION' | 'INSUFFICIENT_DATA';

export interface HealthDiagnosticItem {
  id: string;
  title: string;
  category: 'LIKUIDITAS' | 'DIVERSIFIKASI' | 'RISIKO_PASAR' | 'EFISIENSI_BIAYA';
  status: DiagnosticStatus;
  score0to100: number | null;
  weightPct: number;
  currentValueFormatted: string;
  benchmarkGuideline: string;
  definition: string;
  formula: string;
  limitations: string;
  consideration: string;
}

export interface PortfolioHealthDiagnostics {
  overallScore: number | null;
  overallStatus: DiagnosticStatus;
  overallLabel: string;
  measuredWeightCoveragePct: number;
  items: HealthDiagnosticItem[];
  methodologyNote: string;
}

export function evaluatePortfolioHealthDiagnostics(params: {
  holdings: ReconciledHolding[];
  cashFlow: PortfolioCashFlowAnalysis;
  risk: RiskMetricsResult;
  settings: UserSettingsData;
}): PortfolioHealthDiagnostics {
  const { holdings, cashFlow, risk, settings } = params;
  const activeHoldings = holdings.filter((h) => h.units > 0 && (h.weightPct ?? 0) > 0);
  const items: HealthDiagnosticItem[] = [];

  // 1. Liquidity Buffer (Weight: 20%)
  const cashPct = cashFlow.cashRatioPct;
  let liqStatus: DiagnosticStatus = 'INSUFFICIENT_DATA';
  let liqScore: number | null = null;
  let liqConsideration = 'Catat setoran awal atau posisi aset untuk mengukur rasio kas RDN.';
  if (cashPct !== null) {
    if (cashPct >= 5 && cashPct <= 25) {
      liqStatus = 'OPTIMAL';
      liqScore = 92;
      liqConsideration = 'Porsi kas RDN berada di rentang taktis ideal (5%–25%) untuk menjaga fleksibilitas eksekusi.';
    } else if ((cashPct >= 2 && cashPct < 5) || (cashPct > 25 && cashPct <= 45)) {
      liqStatus = 'WATCH';
      liqScore = 68;
      liqConsideration =
        cashPct < 5
          ? 'Kas RDN relatif tipis (<5%); peluang beli saat koreksi atau penarikan dana mendadak menjadi terbatas.'
          : 'Porsi kas RDN cukup besar (>25%); dana menganggur berpotensi menurunkan imbal hasil jangka panjang terhadap inflasi.';
    } else {
      liqStatus = 'ATTENTION';
      liqScore = 42;
      liqConsideration =
        cashPct < 2
          ? 'Hampir seluruh dana terserap di ekuitas (<2% kas). Pertimbangkan menyisihkan cadangan kas RDN.'
          : 'Mayoritas aset berada dalam kas (>45%). Evaluasi apakah alokasi ini disengaja secara defensif atau belum terinvestasi.';
    }
  }
  items.push({
    id: 'liquidity_buffer',
    title: 'Rasio Penyangga Kas RDN',
    category: 'LIKUIDITAS',
    status: liqStatus,
    score0to100: liqScore,
    weightPct: 20,
    currentValueFormatted: cashPct !== null ? `${cashPct.toFixed(1)}%` : '—',
    benchmarkGuideline: 'Panduan taktis 5% – 25% dari total nilai portofolio',
    definition: 'Proporsi kas tunai di Rekening Dana Nasabah (RDN) terhadap total nilai portofolio ekuitas + kas.',
    formula: 'Kas RDN / (Nilai Ekuitas + Kas RDN) × 100%',
    limitations: 'Hanya mengukur likuiditas di akun investasi; tidak mencakup rekening tabungan atau dana darurat di luar platform.',
    consideration: liqConsideration,
  });

  // 2. Diversification HHI (Weight: 20%)
  const equityWeightSum = activeHoldings.reduce((s, h) => s + (h.weightPct ?? 0), 0);
  const hhi =
    equityWeightSum > 0
      ? activeHoldings.reduce((s, h) => s + Math.pow(((h.weightPct ?? 0) / equityWeightSum), 2), 0)
      : null;
  let hhiStatus: DiagnosticStatus = 'INSUFFICIENT_DATA';
  let hhiScore: number | null = null;
  let hhiConsideration = 'Tambahkan kepemilikan saham untuk menghitung indeks konsentrasi HHI.';
  if (hhi !== null && activeHoldings.length > 0) {
    if (hhi <= 0.16 && activeHoldings.length >= 5) {
      hhiStatus = 'OPTIMAL';
      hhiScore = 90;
      hhiConsideration = 'Sebaran bobot antar emiten terdiversifikasi dengan baik sehingga risiko spesifik emiten lebih teredam.';
    } else if (hhi <= 0.25) {
      hhiStatus = 'WATCH';
      hhiScore = 66;
      hhiConsideration = 'Konsentrasi portofolio moderat. Pantau bobot posisi inti agar tetap proporsional.';
    } else {
      hhiStatus = 'ATTENTION';
      hhiScore = 38;
      hhiConsideration = 'Konsentrasi tinggi (HHI > 0.25). Pergerakan 1–2 saham dominan akan sangat menentukan fluktuasi portofolio.';
    }
  }
  items.push({
    id: 'diversification_hhi',
    title: 'Diversifikasi Portofolio (HHI)',
    category: 'DIVERSIFIKASI',
    status: hhiStatus,
    score0to100: hhiScore,
    weightPct: 20,
    currentValueFormatted: hhi !== null ? `${hhi.toFixed(3)} (${activeHoldings.length} emiten)` : '—',
    benchmarkGuideline: 'HHI < 0.16 (terdiversifikasi), 0.16–0.25 (moderat), > 0.25 (terkonsentrasi)',
    definition: 'Herfindahl-Hirschman Index mengukur konsentrasi bobot kepemilikan saham (semakin mendekati 0 semakin merata).',
    formula: 'Σ (w_i)^2 dengan w_i = bobot ekuitas emiten ke-i (skala 0–1)',
    limitations: 'HHI hanya melihat bobot kapital, belum memperhitungkan korelasi pergerakan harga antar emiten.',
    consideration: hhiConsideration,
  });

  // 3. Single-Stock & Sector Concentration Compliance (Weight: 20%)
  const maxStock = activeHoldings.reduce((m, h) => Math.max(m, h.weightPct ?? 0), 0);
  const sectorMap = new Map<string, number>();
  for (const h of activeHoldings) {
    sectorMap.set(h.sectorName, (sectorMap.get(h.sectorName) ?? 0) + (h.weightPct ?? 0));
  }
  const maxSector = Math.max(0, ...Array.from(sectorMap.values()));
  let concStatus: DiagnosticStatus = 'INSUFFICIENT_DATA';
  let concScore: number | null = null;
  let concConsideration = 'Belum ada posisi saham aktif untuk dievaluasi terhadap batas konsentrasi.';
  if (activeHoldings.length > 0) {
    const stockOk = maxStock <= settings.riskMaxSingleStockPct;
    const secOk = maxSector <= settings.riskMaxSectorPct;
    if (stockOk && secOk) {
      concStatus = 'OPTIMAL';
      concScore = 94;
      concConsideration = 'Bobot emiten tunggal dan sektor terbesar masih di bawah batas konfigurasi Anda.';
    } else if (stockOk || secOk) {
      concStatus = 'WATCH';
      concScore = 58;
      concConsideration = !stockOk
        ? `Emiten terbesar (${maxStock.toFixed(1)}%) melampaui batas ${settings.riskMaxSingleStockPct}%. Pertimbangkan trimming bertahap saat rebalancing.`
        : `Sektor terbesar (${maxSector.toFixed(1)}%) melampaui batas ${settings.riskMaxSectorPct}%. Diversifikasikan ke sektor lain.`;
    } else {
      concStatus = 'ATTENTION';
      concScore = 32;
      concConsideration = `Baik saham terbesar (${maxStock.toFixed(1)}%) maupun sektor terbesar (${maxSector.toFixed(1)}%) melampaui batas risiko pribadi.`;
    }
  }
  items.push({
    id: 'concentration_limits',
    title: 'Kepatuhan Batas Saham & Sektor',
    category: 'DIVERSIFIKASI',
    status: concStatus,
    score0to100: concScore,
    weightPct: 20,
    currentValueFormatted:
      activeHoldings.length > 0 ? `Saham ${maxStock.toFixed(1)}% · Sektor ${maxSector.toFixed(1)}%` : '—',
    benchmarkGuideline: `Batas Anda: Saham <= ${settings.riskMaxSingleStockPct}% · Sektor <= ${settings.riskMaxSectorPct}%`,
    definition: 'Memeriksa apakah konsentrasi posisi individu atau eksposur satu sektor melebihi batas toleransi di Pengaturan.',
    formula: 'max(w_emiten) <= Batas Saham && max(Σ w_sektor) <= Batas Sektor',
    limitations: 'Batas merupakan preferensi pribadi pengguna dan tidak membedakan karakteristik defensif atau siklikal sektor.',
    consideration: concConsideration,
  });

  // 4. Risk-Adjusted Efficiency (Sharpe & Volatility) (Weight: 25%)
  const hasRiskObs = risk.observations >= 20 && activeHoldings.length > 0;
  let riskStatus: DiagnosticStatus = 'INSUFFICIENT_DATA';
  let riskScore: number | null = null;
  let riskConsideration = `Diperlukan minimal 20 hari bursa pengamatan (tersedia: ${risk.observations} hari) untuk menilai efisiensi risiko-return.`;
  if (hasRiskObs) {
    const volOk = risk.annualizedVolatilityPct <= settings.riskMaxVolatilityPct;
    const sharpe = risk.sharpeRatio ?? 0;
    if (volOk && sharpe >= 0.8) {
      riskStatus = 'OPTIMAL';
      riskScore = 90;
      riskConsideration = 'Imbal hasil historis sepadan dengan gejolak risiko (Sharpe >= 0.8) dan volatilitas terjaga.';
    } else if (volOk || sharpe >= 0.2) {
      riskStatus = 'WATCH';
      riskScore = 64;
      riskConsideration = !volOk
        ? `Volatilitas tahunan (${risk.annualizedVolatilityPct.toFixed(1)}%) melebihi batas ${settings.riskMaxVolatilityPct}%.`
        : `Sharpe Ratio (${sharpe.toFixed(2)}) masih moderat; evaluasi rasio imbal hasil terhadap risiko bebas risiko.`;
    } else {
      riskStatus = 'ATTENTION';
      riskScore = 36;
      riskConsideration = `Volatilitas tinggi (${risk.annualizedVolatilityPct.toFixed(1)}%) atau Sharpe negatif (${sharpe.toFixed(2)}). Tinjau ulang kualitas komposisi aset.`;
    }
  }
  items.push({
    id: 'risk_efficiency',
    title: 'Efisiensi Risiko & Volatilitas',
    category: 'RISIKO_PASAR',
    status: riskStatus,
    score0to100: riskScore,
    weightPct: 25,
    currentValueFormatted: hasRiskObs
      ? `Vol ${risk.annualizedVolatilityPct.toFixed(1)}% · Sharpe ${risk.sharpeRatio?.toFixed(2) ?? '—'}`
      : `Data ${risk.observations} hari`,
    benchmarkGuideline: `Volatilitas <= ${settings.riskMaxVolatilityPct}% · Sharpe Ratio >= 0.80`,
    definition: 'Mengukur apakah fluktuasi harga portofolio menghasilkan kompensasi return di atas suku bunga acuan (6.0% p.a.).',
    formula: 'Sharpe = (Return Tahunan - Risk-Free) / Volatilitas Tahunan',
    limitations: 'Berbasis volatilitas historis bobot statis saat ini; tidak menjamin korelasi atau volatilitas di masa depan.',
    consideration: riskConsideration,
  });

  // 5. Fee & Tax Friction Drag (Weight: 15%)
  const dragPct = cashFlow.feeDragOfCapitalPct;
  let feeStatus: DiagnosticStatus = 'INSUFFICIENT_DATA';
  let feeScore: number | null = null;
  let feeConsideration = 'Belum ada catatan transaksi biaya/pajak untuk dihitung.';
  if (cashFlow.hasCashFlowHistory && dragPct !== null) {
    if (dragPct <= 0.8) {
      feeStatus = 'OPTIMAL';
      feeScore = 92;
      feeConsideration = 'Beban fee broker dan pajak transaksi terjaga sangat efisien (< 0.8% dari modal).';
    } else if (dragPct <= 2.0) {
      feeStatus = 'WATCH';
      feeScore = 68;
      feeConsideration = 'Friksi biaya transaksi moderat. Hindari rotasi frekuensi terlalu tinggi tanpa alasan kuat.';
    } else {
      feeStatus = 'ATTENTION';
      feeScore = 40;
      feeConsideration = 'Beban akumulasi fee & pajak (> 2.0%) mulai menggerus hasil bersih. Evaluasi frekuensi turnover Anda.';
    }
  }
  items.push({
    id: 'fee_friction',
    title: 'Efisiensi Friksi Biaya & Pajak',
    category: 'EFISIENSI_BIAYA',
    status: feeStatus,
    score0to100: feeScore,
    weightPct: 15,
    currentValueFormatted: dragPct !== null ? `${dragPct.toFixed(2)}% dari modal` : '—',
    benchmarkGuideline: '< 0.80% (efisien), 0.80%–2.00% (moderat), > 2.00% (tinggi)',
    definition: 'Total biaya broker dan pajak transaksi yang tercatat di ledger dibandingkan dengan modal bersih portofolio.',
    formula: '(Total Fee + Total Pajak) / Modal Disetor Bersih × 100%',
    limitations: 'Hanya menghitung biaya dan pajak yang tercatat pada transaksi dalam platform; pajak penghasilan eksternal tidak termasuk.',
    consideration: feeConsideration,
  });

  const validItems = items.filter((it) => it.score0to100 !== null);
  const measuredWeight = validItems.reduce((s, it) => s + it.weightPct, 0);
  const overallScore =
    measuredWeight > 0
      ? Math.round(validItems.reduce((s, it) => s + (it.score0to100 as number) * it.weightPct, 0) / measuredWeight)
      : null;

  let overallStatus: DiagnosticStatus = 'INSUFFICIENT_DATA';
  let overallLabel = 'Data Belum Cukup';
  if (overallScore !== null) {
    if (overallScore >= 80) {
      overallStatus = 'OPTIMAL';
      overallLabel = 'Sehat & Terkendali';
    } else if (overallScore >= 60) {
      overallStatus = 'WATCH';
      overallLabel = 'Cukup Baik — Perlu Pantauan';
    } else {
      overallStatus = 'ATTENTION';
      overallLabel = 'Perlu Penyesuaian Struktur';
    }
  }

  return {
    overallScore,
    overallStatus,
    overallLabel,
    measuredWeightCoveragePct: measuredWeight,
    items,
    methodologyNote:
      'Skor Kesehatan Portofolio (0–100) dihitung secara transparan sebagai rata-rata tertimbang dari indikator terukur: Efisiensi Risiko (25%), Likuiditas Kas RDN (20%), Diversifikasi HHI (20%), Kepatuhan Batas Konsentrasi (20%), dan Efisiensi Biaya (15%). Indikator tanpa data memadai otomatis dikecualikan agar tidak menimbulkan bias.',
  };
}

export interface LiquidityHoldingRow {
  symbol: string;
  sectorName: string;
  marketValue: number;
  dailyTradingValue: number | null;
  daysToExit10PctAdv: number | null;
  tier: 'SANGAT_LIKUID' | 'LIKUID' | 'KURANG_LIKUID' | 'TIDAK_TERSEDIA';
}

export interface RiskIntelligenceProfile {
  liquidity: {
    weightedDaysToExit: number | null;
    illiquidPositionsCount: number;
    holdings: LiquidityHoldingRow[];
    methodology: string;
  };
  creditAndBalanceSheet: {
    weightedDer: number | null;
    weightedCurrentRatio: number | null;
    coveragePct: number;
    financialSectorWeightPct: number;
    note: string;
  };
  macroSensitivity: {
    rateSensitiveWeightPct: number;
    fxBeneficiaryWeightPct: number;
    defensiveInflationWeightPct: number;
    cyclicalDomesticWeightPct: number;
    summary: string;
  };
}

export function buildRiskIntelligenceProfile(
  holdings: ReconciledHolding[],
  stocks: StockSummary[]
): RiskIntelligenceProfile {
  const stockMap = new Map(stocks.map((s) => [s.symbol.toUpperCase(), s]));
  const active = holdings.filter((h) => h.units > 0 && (h.marketValue ?? 0) > 0);
  const totalEq = active.reduce((s, h) => s + (h.marketValue ?? 0), 0);

  let weightedDaysSum = 0;
  let weightedDaysCoverage = 0;
  let illiquidPositionsCount = 0;

  let derSum = 0;
  let derCoverage = 0;
  let crSum = 0;
  let crCoverage = 0;
  let financialSectorWeightPct = 0;

  let rateSensitiveWeightPct = 0;
  let fxBeneficiaryWeightPct = 0;
  let defensiveInflationWeightPct = 0;
  let cyclicalDomesticWeightPct = 0;

  const liquidityHoldings: LiquidityHoldingRow[] = active.map((h) => {
    const st = stockMap.get(h.symbol.toUpperCase());
    const mv = h.marketValue ?? 0;
    const w = totalEq > 0 ? mv / totalEq : 0;
    const wPct = w * 100;
    const adv = st?.tradingValue && st.tradingValue > 0 ? st.tradingValue : null;

    // 10% participation of daily market value traded
    const days = adv ? mv / (adv * 0.1) : null;
    if (days !== null) {
      weightedDaysSum += days * w;
      weightedDaysCoverage += w;
      if (days > 1.0) illiquidPositionsCount++;
    }

    const tier: LiquidityHoldingRow['tier'] =
      days === null
        ? 'TIDAK_TERSEDIA'
        : days <= 0.1
          ? 'SANGAT_LIKUID'
          : days <= 1.0
            ? 'LIKUID'
            : 'KURANG_LIKUID';

    if (h.sectorName === 'Keuangan') {
      financialSectorWeightPct += wPct;
      rateSensitiveWeightPct += wPct;
    } else if (h.sectorName === 'Properti & Real Estat' || h.sectorName === 'Infrastruktur') {
      rateSensitiveWeightPct += wPct;
    } else if (h.sectorName === 'Energi' || h.sectorName === 'Barang Baku') {
      fxBeneficiaryWeightPct += wPct;
    } else if (h.sectorName === 'Barang Konsumen Primer' || h.sectorName === 'Kesehatan') {
      defensiveInflationWeightPct += wPct;
    } else {
      cyclicalDomesticWeightPct += wPct;
    }

    const der = st?.ratios?.der;
    // Exclude banks from raw DER distortion if we want clean non-bank leverage, OR include & explicitly annotate
    if (der !== null && der !== undefined && Number.isFinite(der)) {
      derSum += der * w;
      derCoverage += w;
    }
    const cr = st?.ratios?.currentRatio;
    if (cr !== null && cr !== undefined && Number.isFinite(cr)) {
      crSum += cr * w;
      crCoverage += w;
    }

    return {
      symbol: h.symbol,
      sectorName: h.sectorName,
      marketValue: mv,
      dailyTradingValue: adv,
      daysToExit10PctAdv: days,
      tier,
    };
  });

  liquidityHoldings.sort((a, b) => (b.daysToExit10PctAdv ?? -1) - (a.daysToExit10PctAdv ?? -1));

  const weightedDaysToExit = weightedDaysCoverage > 0 ? weightedDaysSum / weightedDaysCoverage : null;
  const weightedDer = derCoverage > 0 ? derSum / derCoverage : null;
  const weightedCurrentRatio = crCoverage > 0 ? crSum / crCoverage : null;

  return {
    liquidity: {
      weightedDaysToExit,
      illiquidPositionsCount,
      holdings: liquidityHoldings,
      methodology:
        'Estimasi hari likuidasi dihitung dengan asumsi partisipasi maksimal 10% dari nilai transaksi harian emiten (Nilai Posisi / (0.10 × Nilai Transaksi Harian)). Nilai <= 0.1 hari tergolong sangat likuid.',
    },
    creditAndBalanceSheet: {
      weightedDer,
      weightedCurrentRatio,
      coveragePct: derCoverage * 100,
      financialSectorWeightPct,
      note:
        financialSectorWeightPct >= 25
          ? `Catatan: ${financialSectorWeightPct.toFixed(1)}% bobot berada di sektor Keuangan/Perbankan yang secara struktural memiliki DER lebih tinggi akibat dana pihak ketiga (simpanan nasabah).`
          : 'Rasio utang terhadap ekuitas (DER) dan Current Ratio ditimbang sesuai bobot nilai pasar emiten yang memiliki data rasio fundamental terbaru.',
    },
    macroSensitivity: {
      rateSensitiveWeightPct,
      fxBeneficiaryWeightPct,
      defensiveInflationWeightPct,
      cyclicalDomesticWeightPct,
      summary:
        rateSensitiveWeightPct > 45
          ? 'Portofolio memiliki sensitivitas tinggi terhadap arah suku bunga acuan BI Rate (dominasi Keuangan/Infrastruktur/Properti).'
          : fxBeneficiaryWeightPct > 35
            ? 'Eksposur signifikan pada sektor komoditas/energi yang cenderung diuntungkan pendapatan USD saat Rupiah melemah, namun rentan siklus harga komoditas.'
            : 'Komposisi sektor relatif berimbang antara pendorong domestik, defensif, dan sensitif suku bunga.',
    },
  };
}

export interface WealthProjectionInput {
  initialWealth: number;
  monthlyContribution: number;
  horizonYears: number;
  expectedAnnualReturnPct: number;
  annualVolatilityPct: number;
  annualInflationPct: number;
  annualFeeDragPct: number;
  targetWealthGoal?: number | null;
}

export interface WealthProjectionYearPoint {
  year: number;
  contributedTotal: number;
  conservativeNominal: number;
  baseNominal: number;
  optimisticNominal: number;
  conservativeReal: number;
  baseReal: number;
  optimisticReal: number;
  p10Nominal: number;
  p50Nominal: number;
  p90Nominal: number;
  p10Real: number;
  p50Real: number;
  p90Real: number;
}

export interface WealthProjectionResult {
  points: WealthProjectionYearPoint[];
  finalPoint: WealthProjectionYearPoint;
  conservativeRatePct: number;
  baseRatePct: number;
  optimisticRatePct: number;
  goalYearBaseNominal: number | null;
  goalYearBaseReal: number | null;
  requiredMonthlyContributionForGoalNominal: number | null;
  disclaimer: string;
}

function projectCompoundTrajectory(
  initial: number,
  monthlyContrib: number,
  annualRateNetPct: number,
  years: number
): number {
  const rMonth = annualRateNetPct / 100 / 12;
  let bal = initial;
  for (let m = 0; m < years * 12; m++) {
    bal = bal * (1 + rMonth) + monthlyContrib;
  }
  return bal;
}

// Inverse normal z-score for 10th and 90th percentiles: +/- 1.28155
const Z_10_90 = 1.28155;

export function generateWealthProjectionScenarios(
  input: WealthProjectionInput
): WealthProjectionResult {
  const initial = Math.max(0, Number.isFinite(input.initialWealth) ? input.initialWealth : 0);
  const monthly = Math.max(0, Number.isFinite(input.monthlyContribution) ? input.monthlyContribution : 0);
  const horizon = Math.max(1, Math.min(35, Math.round(input.horizonYears || 10)));
  const baseGross = Math.max(-10, Math.min(35, Number.isFinite(input.expectedAnnualReturnPct) ? input.expectedAnnualReturnPct : 9));
  const vol = Math.max(1, Math.min(60, Number.isFinite(input.annualVolatilityPct) ? input.annualVolatilityPct : 16));
  const inflation = Math.max(0, Math.min(20, Number.isFinite(input.annualInflationPct) ? input.annualInflationPct : 2.8));
  const feeDrag = Math.max(0, Math.min(5, Number.isFinite(input.annualFeeDragPct) ? input.annualFeeDragPct : 0.25));

  const baseNet = baseGross - feeDrag;
  const conservativeNet = Math.max(-5, baseNet - 3.5);
  const optimisticNet = baseNet + 3.5;

  const sigma = vol / 100;
  const muBase = baseNet / 100;

  const points: WealthProjectionYearPoint[] = [];
  let goalYearBaseNominal: number | null = null;
  let goalYearBaseReal: number | null = null;

  for (let y = 0; y <= horizon; y++) {
    const contributed = initial + monthly * 12 * y;
    const consNom = y === 0 ? initial : projectCompoundTrajectory(initial, monthly, conservativeNet, y);
    const baseNom = y === 0 ? initial : projectCompoundTrajectory(initial, monthly, baseNet, y);
    const optNom = y === 0 ? initial : projectCompoundTrajectory(initial, monthly, optimisticNet, y);

    const deflator = Math.pow(1 + inflation / 100, y);

    // Analytical log-normal quantile band centered around deterministic median base trajectory
    // Adjusted drift factor exp(-0.5 * sigma^2 * t +/- z * sigma * sqrt(t)) applied carefully on compounding equity
    const sqrtT = Math.sqrt(y);
    const logSpread = Z_10_90 * sigma * sqrtT;
    const medianDrag = Math.exp(-0.5 * sigma * sigma * Math.min(y, 12));
    const p50Nom = y === 0 ? initial : baseNom * (0.3 + 0.7 * medianDrag);
    const p10Nom = y === 0 ? initial : Math.max(0, p50Nom * Math.exp(-logSpread * 0.72));
    const p90Nom = y === 0 ? initial : p50Nom * Math.exp(logSpread * 0.72);

    const consReal = consNom / deflator;
    const baseReal = baseNom / deflator;
    const optReal = optNom / deflator;

    if (input.targetWealthGoal && input.targetWealthGoal > 0) {
      if (goalYearBaseNominal === null && baseNom >= input.targetWealthGoal) goalYearBaseNominal = y;
      if (goalYearBaseReal === null && baseReal >= input.targetWealthGoal) goalYearBaseReal = y;
    }

    points.push({
      year: y,
      contributedTotal: Math.round(contributed),
      conservativeNominal: Math.round(consNom),
      baseNominal: Math.round(baseNom),
      optimisticNominal: Math.round(optNom),
      conservativeReal: Math.round(consReal),
      baseReal: Math.round(baseReal),
      optimisticReal: Math.round(optReal),
      p10Nominal: Math.round(p10Nom),
      p50Nominal: Math.round(p50Nom),
      p90Nominal: Math.round(p90Nom),
      p10Real: Math.round(p10Nom / deflator),
      p50Real: Math.round(p50Nom / deflator),
      p90Real: Math.round(p90Nom / deflator),
    });
  }

  let requiredMonthlyContributionForGoalNominal: number | null = null;
  if (input.targetWealthGoal && input.targetWealthGoal > 0) {
    const rMonth = muBase / 12;
    const months = horizon * 12;
    const fvInitial = initial * Math.pow(1 + rMonth, months);
    const gap = input.targetWealthGoal - fvInitial;
    if (gap <= 0) {
      requiredMonthlyContributionForGoalNominal = 0;
    } else if (Math.abs(rMonth) < 1e-8) {
      requiredMonthlyContributionForGoalNominal = Math.round(gap / months);
    } else {
      const annuityFactor = (Math.pow(1 + rMonth, months) - 1) / rMonth;
      requiredMonthlyContributionForGoalNominal = Math.max(0, Math.round(gap / annuityFactor));
    }
  }

  return {
    points,
    finalPoint: points[points.length - 1],
    conservativeRatePct: Number(conservativeNet.toFixed(2)),
    baseRatePct: Number(baseNet.toFixed(2)),
    optimisticRatePct: Number(optimisticNet.toFixed(2)),
    goalYearBaseNominal,
    goalYearBaseReal,
    requiredMonthlyContributionForGoalNominal,
    disclaimer:
      'Proyeksi di atas bersifat simulasi matematis berdasarkan asumsi return, inflasi, volatilitas, dan setoran rutin yang Anda tentukan sendiri. Bukan jaminan hasil investasi.',
  };
}

export interface PortfolioInsightItem {
  id: string;
  title: string;
  priority: 'TINGGI' | 'SEDANG' | 'INFO';
  category: 'RISIKO' | 'KONSENTRASI' | 'KINERJA' | 'LIKUIDITAS' | 'BIAYA' | 'DATA';
  observation: string;
  evidence: string;
  impact: string;
  nextStep: string;
}

export function generatePrioritizedPortfolioInsights(params: {
  portfolio: PortfolioRecord | null;
  cashFlow: PortfolioCashFlowAnalysis;
  risk: RiskMetricsResult;
  settings: UserSettingsData;
  isStaleData?: boolean;
  latestDate?: string | null;
}): PortfolioInsightItem[] {
  const { portfolio, cashFlow, risk, settings, isStaleData, latestDate } = params;
  const insights: PortfolioInsightItem[] = [];
  if (!portfolio) return insights;

  const holdings = (portfolio.summary.holdings ?? []).filter((h) => h.units > 0);

  if (isStaleData) {
    insights.push({
      id: 'stale-market-data',
      title: 'Data Harga Penutupan BEI Memerlukan Sinkronisasi',
      priority: 'TINGGI',
      category: 'DATA',
      observation: `Data harga terakhir tercatat per ${latestDate ?? '—'} sehingga valuasi portofolio belum mencerminkan sesi bursa terbaru.`,
      evidence: `Timestamp pasar terakhir: ${latestDate ?? 'tidak tersedia'}`,
      impact: 'Unrealized P/L, bobot portofolio, dan rasio valuasi dapat bergeser dari kondisi pasar terkini.',
      nextStep: 'Jalankan sinkronisasi harga live BEI (.JK) di menu Operasi Data atau tombol Segarkan Pasar.',
    });
  }

  // Check single-stock concentration breach
  const topHolding = [...holdings].sort((a, b) => (b.weightPct ?? 0) - (a.weightPct ?? 0))[0];
  if (topHolding && (topHolding.weightPct ?? 0) > settings.riskMaxSingleStockPct) {
    insights.push({
      id: 'single-stock-overweight',
      title: `Konsentrasi ${topHolding.symbol} Melampaui Batas Risiko`,
      priority: 'TINGGI',
      category: 'KONSENTRASI',
      observation: `Posisi ${topHolding.symbol} saat ini mencapai ${(topHolding.weightPct ?? 0).toFixed(1)}% dari portofolio.`,
      evidence: `Bobot aktual ${(topHolding.weightPct ?? 0).toFixed(1)}% vs batas pengaturan ${settings.riskMaxSingleStockPct}%`,
      impact: 'Kinerja total portofolio sangat sensitif terhadap volatilitas dan risiko spesifik emiten tunggal.',
      nextStep: 'Evaluasi rencana rebalancing bertahap di halaman Detail Portofolio atau tinjau ulang tesis posisi.',
    });
  }

  // Check sector concentration
  const secTotals = new Map<string, number>();
  for (const h of holdings) {
    secTotals.set(h.sectorName, (secTotals.get(h.sectorName) ?? 0) + (h.weightPct ?? 0));
  }
  const topSec = Array.from(secTotals.entries()).sort((a, b) => b[1] - a[1])[0];
  if (topSec && topSec[1] > settings.riskMaxSectorPct) {
    insights.push({
      id: 'sector-overweight',
      title: `Eksposur Sektor ${topSec[0]} Di Atas Batas Target`,
      priority: 'TINGGI',
      category: 'KONSENTRASI',
      observation: `Alokasi pada sektor ${topSec[0]} menyumbang ${topSec[1].toFixed(1)}% dari nilai portofolio.`,
      evidence: `Bobot sektor ${topSec[1].toFixed(1)}% vs batas ${settings.riskMaxSectorPct}%`,
      impact: 'Risiko kebijakan sektoral atau siklus makro dapat berdampak serentak pada sebagian besar aset.',
      nextStep: 'Bandingkan peluang sektor lain melalui menu Intelijen Sektor atau Screener BEI.',
    });
  }

  // Volatility check
  if (risk.observations >= 20 && risk.annualizedVolatilityPct > settings.riskMaxVolatilityPct) {
    insights.push({
      id: 'volatility-breach',
      title: 'Volatilitas Portofolio Melewati Batas Toleransi',
      priority: 'TINGGI',
      category: 'RISIKO',
      observation: `Volatilitas tahunan historis tercatat ${risk.annualizedVolatilityPct.toFixed(1)}%, di atas plafon ${settings.riskMaxVolatilityPct}%.`,
      evidence: `Volatilitas ${risk.annualizedVolatilityPct.toFixed(1)}% · Max Drawdown ${Math.abs(risk.maxDrawdownPct).toFixed(1)}% (${risk.observations} hari)`,
      impact: 'Potensi fluktuasi nilai portofolio harian lebih lebar saat IHSG mengalami tekanan.',
      nextStep: 'Tinjau kontributor volatilitas 30/90 hari di Analitik Risiko dan cek porsi kas penyangga.',
    });
  }

  // Cash buffer check
  if (cashFlow.cashRatioPct !== null && cashFlow.cashRatioPct < 3 && holdings.length > 0) {
    insights.push({
      id: 'low-cash-buffer',
      title: 'Penyangga Kas RDN Sangat Tipis',
      priority: 'SEDANG',
      category: 'LIKUIDITAS',
      observation: `Saldo kas RDN hanya ${cashFlow.cashRatioPct.toFixed(1)}% dari total portofolio.`,
      evidence: `Kas RDN Rp ${Math.round(cashFlow.cashBalance).toLocaleString('id-ID')} dari total Rp ${Math.round(cashFlow.totalValue).toLocaleString('id-ID')}`,
      impact: 'Kesiapan dana tunai terbatas jika terjadi peluang akumulasi saat koreksi pasar.',
      nextStep: 'Pertimbangkan menyisihkan dividen masuk atau setoran berkala ke saldo RDN.',
    });
  } else if (cashFlow.cashRatioPct !== null && cashFlow.cashRatioPct > 35) {
    insights.push({
      id: 'idle-cash-high',
      title: 'Porsi Kas Menganggur Relatif Besar',
      priority: 'SEDANG',
      category: 'LIKUIDITAS',
      observation: `Sebesar ${cashFlow.cashRatioPct.toFixed(1)}% portofolio masih berbentuk kas RDN non-produktif.`,
      evidence: `Kas RDN Rp ${Math.round(cashFlow.cashBalance).toLocaleString('id-ID')}`,
      impact: 'Daya beli kas dapat tergerus inflasi jika dibiarkan menganggur dalam jangka panjang tanpa alokasi terencana.',
      nextStep: 'Simulasikan skenario penempatan bertahap di Proyeksi Kekayaan atau Screener.',
    });
  }

  // Fee drag check
  if (cashFlow.feeDragOfCapitalPct !== null && cashFlow.feeDragOfCapitalPct > 1.5) {
    insights.push({
      id: 'fee-drag-elevated',
      title: 'Friksi Biaya Broker & Pajak Perlu Dipantau',
      priority: 'SEDANG',
      category: 'BIAYA',
      observation: `Akumulasi biaya transaksi dan pajak mencapai ${cashFlow.feeDragOfCapitalPct.toFixed(2)}% dari modal disetor.`,
      evidence: `Total biaya + pajak tercatat Rp ${Math.round(cashFlow.totalFeesAndTaxes).toLocaleString('id-ID')}`,
      impact: 'Turnover terlalu sering mengikis compounding jangka panjang.',
      nextStep: 'Audit transaksi frekuensi tinggi di halaman Transaksi & Arus Kas.',
    });
  }

  // Top unrealized winner / dividend income positive observation
  const bestWinner = [...holdings]
    .filter((h) => (h.unrealizedPnlPct ?? 0) > 5)
    .sort((a, b) => (b.unrealizedPnl ?? 0) - (a.unrealizedPnl ?? 0))[0];
  if (bestWinner) {
    insights.push({
      id: 'top-contributor-winner',
      title: `${bestWinner.symbol} Menjadi Kontributor Apresiasi Terbesar`,
      priority: 'INFO',
      category: 'KINERJA',
      observation: `${bestWinner.symbol} mencatat unrealized gain ${bestWinner.unrealizedPnlPct?.toFixed(1)}% dengan bobot ${(bestWinner.weightPct ?? 0).toFixed(1)}%.`,
      evidence: `Unrealized P/L +Rp ${Math.round(bestWinner.unrealizedPnl ?? 0).toLocaleString('id-ID')}`,
      impact: 'Menopang imbal hasil portofolio bersih dan menambah ruang margin keamanan.',
      nextStep: 'Pastikan bobotnya masih selaras dengan target valuasi dan batas maksimum emiten.',
    });
  }

  if (cashFlow.passiveIncomeTotal > 0) {
    insights.push({
      id: 'passive-income-recorded',
      title: 'Arus Kas Pasif dari Dividen & Bunga Terverifikasi',
      priority: 'INFO',
      category: 'KINERJA',
      observation: `Total dividen bersih dan bunga tercatat mencapai Rp ${Math.round(cashFlow.passiveIncomeTotal).toLocaleString('id-ID')}.`,
      evidence: `Dividen bersih Rp ${Math.round(cashFlow.dividendIncome).toLocaleString('id-ID')}`,
      impact: 'Menambah saldo kas RDN tanpa perlu menjual aset inti.',
      nextStep: 'Pantau estimasi dividen tahunan di Asset Allocation X-Ray atau menu Dividen.',
    });
  }

  const order = { TINGGI: 0, SEDANG: 1, INFO: 2 };
  return insights.sort((a, b) => order[a.priority] - order[b.priority]).slice(0, 6);
}

export interface MetricMethodologyDoc {
  id: string;
  term: string;
  englishTerm: string;
  category: 'KINERJA' | 'RISIKO' | 'VALUASI' | 'LIKUIDITAS' | 'DIAGNOSTIK';
  plainSummary: string;
  formula: string;
  inputs: string;
  limitations: string;
  interpretationGuide: string;
}

export const METRIC_METHODOLOGY_CATALOG: MetricMethodologyDoc[] = [
  {
    id: 'total_return',
    term: 'Total Return Portofolio',
    englishTerm: 'Capital Gain + Realized + Dividend - Fees',
    category: 'KINERJA',
    plainSummary: 'Persentase keuntungan atau kerugian bersih keseluruhan relatif terhadap modal yang disetor atau modal pokok.',
    formula: '(Nilai Portofolio Akhir - Modal Disetor Bersih) / Modal Disetor Bersih × 100%',
    inputs: 'Saldo kas RDN, nilai pasar ekuitas terkini, total deposit, penarikan, dividen, biaya, dan pajak.',
    limitations: 'Sensitif terhadap waktu dan besarnya arus kas masuk/keluar (deposit besar sebelum koreksi atau reli dapat mendistorsi persentase).',
    interpretationGuide: 'Gunakan bersama XIRR dan TWR agar tidak terkecoh oleh timing top-up modal.',
  },
  {
    id: 'xirr',
    term: 'XIRR (Extended Internal Rate of Return)',
    englishTerm: 'Money-Weighted Annualized Return',
    category: 'KINERJA',
    plainSummary: 'Tingkat imbal hasil tahunan efektif yang memperhitungkan tanggal pasti setiap kali Anda setor atau tarik dana RDN.',
    formula: 'Σ CF_i / (1 + XIRR)^((t_i - t_0)/365) = 0',
    inputs: 'Tanggal & nominal seluruh transaksi DEPOSIT/TRANSFER_IN (-), WITHDRAWAL/TRANSFER_OUT (+), dan Nilai Portofolio Akhir (+).',
    limitations: 'Pada periode sangat singkat (< 30 hari), XIRR tahunan bisa tampak ekstrem karena efek ekstrapolasi.',
    interpretationGuide: 'Mencerminkan pengalaman imbal hasil nyata investor pribadi termasuk efek timing setoran.',
  },
  {
    id: 'cagr',
    term: 'CAGR (Compound Annual Growth Rate)',
    englishTerm: 'Time-Weighted Compound Annual Rate',
    category: 'KINERJA',
    plainSummary: 'Laju pertumbuhan majemuk tahunan rata-rata dari kurva indeks kinerja portofolio (basis 100) pada rentang waktu terpilih.',
    formula: '(Indeks_Akhir / Indeks_Awal)^(1 / Tahun) - 1',
    inputs: 'Indeks kinerja portofolio awal periode, akhir periode, dan durasi tahun kalender.',
    limitations: 'Mengasumsikan pertumbuhan mulus tiap tahun dan menyembunyikan gejolak (drawdown) di tengah periode.',
    interpretationGuide: 'Ideal untuk membandingkan kecepatan pertumbuhan dengan IHSG atau asumsi inflasi jangka panjang.',
  },
  {
    id: 'real_return',
    term: 'Imbal Hasil Riil (Fisher Equation)',
    englishTerm: 'Inflation-Adjusted Real Return',
    category: 'KINERJA',
    plainSummary: 'Kenaikan daya beli riil setelah imbal hasil nominal dikoreksi oleh asumsi laju inflasi tahunan.',
    formula: '((1 + Return_Nominal) / (1 + Inflasi)^Tahun) - 1',
    inputs: 'Return nominal periode dan asumsi laju inflasi tahunan (IHK Indonesia, dapat diubah pengguna).',
    limitations: 'Menggunakan asumsi inflasi konstan yang dimasukkan pengguna; inflasi aktual tiap rumah tangga dapat berbeda.',
    interpretationGuide: 'Jika return riil negatif meski return nominal positif, pertumbuhan portofolio belum mengalahkan kenaikan harga.',
  },
  {
    id: 'sharpe_sortino',
    term: 'Sharpe Ratio & Sortino Ratio',
    englishTerm: 'Risk-Adjusted Return Ratios',
    category: 'RISIKO',
    plainSummary: 'Mengukur seberapa besar kelebihan imbal hasil (di atas suku bunga bebas risiko) yang didapat untuk setiap unit risiko.',
    formula: 'Sharpe = (R_p - R_f) / σ_total  |  Sortino = (R_p - R_f) / σ_downside',
    inputs: 'Deret return harian portofolio, suku bunga bebas risiko tahunan (default 6.0% BI Rate), dan standar deviasi.',
    limitations: 'Sharpe menganggap volatilitas naik dan turun sama buruknya; Sortino lebih adil karena hanya menghukum volatilitas turun.',
    interpretationGuide: 'Di atas 1.0 umumnya dianggap efisien secara institusional; di bawah 0 berarti kinerja kalah dari instrumen bebas risiko.',
  },
  {
    id: 'var_cvar',
    term: 'Historical VaR & CVaR 95% (1-Hari)',
    englishTerm: 'Value at Risk & Expected Shortfall',
    category: 'RISIKO',
    plainSummary: 'VaR 95% mengestimasi batas kerugian harian normal pada 95% hari bursa; CVaR adalah rata-rata kerugian pada 5% hari terburuk.',
    formula: 'VaR_95 = Persentil ke-5 Return Harian  |  CVaR_95 = Mean(Return <= VaR_95)',
    inputs: 'Distribusi historis return harian portofolio berdasarkan bobot saham saat ini.',
    limitations: 'Kejadian krisis langka (tail event) di masa depan bisa lebih parah daripada riwayat historis.',
    interpretationGuide: 'CVaR memberikan gambaran lebih realistis atas risiko ekor (tail risk) saat pasar panik.',
  },
  {
    id: 'hhi',
    term: 'HHI (Indeks Konsentrasi Portofolio)',
    englishTerm: 'Herfindahl-Hirschman Index',
    category: 'DIAGNOSTIK',
    plainSummary: 'Angka ringkas antara 0 sampai 1 untuk melihat apakah bobot portofolio tersebar merata atau menumpuk di sedikit saham.',
    formula: 'HHI = Σ (Bobot_Emiten_i)^2  (skala bobot 0.0 – 1.0)',
    inputs: 'Bobot persentase nilai pasar tiap saham aktif dalam portofolio.',
    limitations: 'Tidak mendeteksi apakah saham-saham berbeda tersebut berasal dari sektor yang sama dan bergerak searah.',
    interpretationGuide: '< 0.15 terdiversifikasi baik · 0.15–0.25 moderat · > 0.25 terkonsentrasi tinggi.',
  },
  {
    id: 'liquidity_days',
    term: 'Estimasi Hari Likuidasi (Proksi Likuiditas BEI)',
    englishTerm: 'Days-to-Exit at 10% ADV Participation',
    category: 'LIKUIDITAS',
    plainSummary: 'Perkiraan berapa hari bursa dibutuhkan untuk mencairkan posisi saham tanpa mengganggu harga pasar secara berlebihan.',
    formula: 'Nilai Posisi Emiten / (10% × Nilai Transaksi Harian Emiten)',
    inputs: 'Nilai pasar posisi saat ini dan nilai transaksi harian saham (IDR) di database pasar BEI.',
    limitations: 'Volume harian bisa menyusut tajam saat pasar panik atau terkena batas Auto Rejection Bawah (ARB).',
    interpretationGuide: '<= 0.1 hari sangat likuid · 0.1–1.0 hari likuid · > 1.0 hari perlu kehati-hatian eksekusi bertahap.',
  },
];

export const REGULATORY_DISCLOSURES = {
  title: 'Pengungkapan Metodologi, Keterbatasan Data & Batasan Edukatif',
  currencyNotice: 'Seluruh valuasi portofolio, buku besar transaksi, dan harga pasar BEI disajikan dalam mata uang Rupiah Indonesia (IDR) kecuali dinyatakan lain (mis. kurs referensi USD/IDR).',
  nonAdvisoryNotice:
    'WealthTerminal adalah platform intelijen finansial dan perangkat bantu analisis kuantitatif mandiri. Platform ini bukan penasihat investasi, manajer investasi, atau perantara pedagang efek berizin OJK, dan tidak menyediakan rekomendasi beli/jual efek yang mengikat maupun menjamin imbal hasil.',
  dataScopeNotice:
    'Analisis kesehatan dan arus kas dihitung strictly dari data transaksi dan posisi BEI yang tersedia di database aplikasi. Kewajiban pribadi di luar platform (KPR, kartu kredit, pinjaman), pendapatan gaji/rumah tangga, serta kelas aset non-saham BEI tidak dimodelkan dan tidak pernah dikarang.',
  projectionNotice:
    'Seluruh proyeksi kekayaan, simulasi Monte Carlo/kuantil, dan valuasi DCF/DDM bergantung penuh pada asumsi pengguna (return, inflasi, biaya, tingkat diskonto) serta data historis yang tidak menjamin kinerja masa depan.',
};

export function checkMarketUniverseCompleteness(stocks: StockSummary[]): {
  totalStocks: number;
  withPricesCount: number;
  withRatiosCount: number;
  withMarketCapCount: number;
  withTradingValueCount: number;
  ratiosCoveragePct: number;
  liquidityCoveragePct: number;
} {
  const totalStocks = stocks.length;
  if (totalStocks === 0) {
    return {
      totalStocks: 0,
      withPricesCount: 0,
      withRatiosCount: 0,
      withMarketCapCount: 0,
      withTradingValueCount: 0,
      ratiosCoveragePct: 0,
      liquidityCoveragePct: 0,
    };
  }
  const withPricesCount = stocks.filter((s) => s.close > 0).length;
  const withRatiosCount = stocks.filter((s) => s.ratios !== null).length;
  const withMarketCapCount = stocks.filter((s) => (s.marketCap ?? 0) > 0).length;
  const withTradingValueCount = stocks.filter((s) => (s.tradingValue ?? 0) > 0).length;

  return {
    totalStocks,
    withPricesCount,
    withRatiosCount,
    withMarketCapCount,
    withTradingValueCount,
    ratiosCoveragePct: (withRatiosCount / totalStocks) * 100,
    liquidityCoveragePct: (withTradingValueCount / totalStocks) * 100,
  };
}
