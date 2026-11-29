import {
  computeRebalancePlan,
  type CostBasisMethod,
  type LedgerReconciliationResult,
  type LedgerTransaction,
  type RebalanceItem,
  type ReconciledHolding,
} from './finance.ts';
import type { AlignedPortfolioAnalysis, DashboardPeriodKey } from './analytics.ts';
import type { StockSummary, UserSettingsData } from '../context/TerminalContext.tsx';

// ============================================================================
// SECTION H: STANDARDIZED INSTITUTIONAL RESEARCH BRIEF CONTRACT
// ============================================================================

export interface InstitutionalBrief {
  executiveInterpretation: string;
  supportingEvidence: string[];
  methodology: string;
  assumptions: string[];
  riskImplications: string;
  dataLimitations: string[];
  potentialActions: string[];
}

// ============================================================================
// A. PERFORMANCE ATTRIBUTION (BRINSON-FACHLER + TOTAL RETURN DECOMPOSITION)
// ============================================================================

export interface SectorBenchmarkSnapshot {
  code?: string;
  nameId: string;
  totalMarketCap: number;
  avgDailyPct: number;
  avg1MPct: number;
  avg3MPct: number;
  avg1YPct: number;
  stocks?: Array<{
    symbol: string;
    ret1M: number;
    ret3M: number;
    ret1Y: number;
  }>;
}

export interface SectorBrinsonRow {
  sectorName: string;
  portfolioWeightPct: number;
  benchmarkWeightPct: number;
  activeWeightPct: number;
  portfolioReturnPct: number;
  benchmarkReturnPct: number;
  allocationEffectPct: number;
  selectionEffectPct: number;
  interactionEffectPct: number;
  totalActiveContributionPct: number;
}

export interface PerformanceAttributionResult {
  period: DashboardPeriodKey;
  brinsonAvailable: boolean;
  brinsonUnavailableReason?: string;
  portfolioEquityReturnPct: number | null;
  benchmarkSectorReturnPct: number | null;
  ihsgReturnPct: number | null;
  allocationEffectPct: number | null;
  selectionEffectPct: number | null;
  interactionEffectPct: number | null;
  activeEquityExcessPct: number | null;
  incomeContributionPct: number | null;
  feeAndTaxDragPct: number | null;
  currencyContributionPct: number;
  cashAllocationDragPct: number | null;
  netPortfolioReturnPct: number | null;
  sectorBreakdown: SectorBrinsonRow[];
  brief: InstitutionalBrief;
}

function getSectorReturnForPeriod(
  sec: SectorBenchmarkSnapshot,
  period: DashboardPeriodKey
): number | null {
  if (period === '1D') return sec.avgDailyPct;
  if (period === '1M') return sec.avg1MPct;
  if (period === '3M') return sec.avg3MPct;
  if (period === '1Y') return sec.avg1YPct;
  return null;
}

export function computePerformanceAttribution(params: {
  holdings: ReconciledHolding[];
  stocks: StockSummary[];
  alignedAnalysis: AlignedPortfolioAnalysis;
  holdingPriceMap: Record<string, Array<{ date: string; close: number }>>;
  sectorsData: SectorBenchmarkSnapshot[];
  period: DashboardPeriodKey;
  summary: LedgerReconciliationResult | undefined;
}): PerformanceAttributionResult {
  const { holdings, stocks, alignedAnalysis, holdingPriceMap, sectorsData, period, summary } = params;
  const active = holdings.filter((h) => h.units > 0 && (h.marketValue ?? 0) > 0);
  const stockMap = new Map(stocks.map((s) => [s.symbol.toUpperCase(), s]));

  const totalValue = summary?.totalValue ?? 0;
  const equityValue = summary?.equityValue ?? 0;
  const cashBalance = summary?.cashBalance ?? 0;
  const cashWeight = totalValue > 0 ? cashBalance / totalValue : 0;

  const series = alignedAnalysis.series;
  const hasSeries = series.length >= 2;
  const firstPt = hasSeries ? series[0] : null;
  const lastPt = hasSeries ? series[series.length - 1] : null;

  const portfolioEquityReturnPct =
    firstPt && lastPt && firstPt.portfolioIdx > 0
      ? Number((((lastPt.portfolioIdx - firstPt.portfolioIdx) / firstPt.portfolioIdx) * 100).toFixed(2))
      : null;

  const ihsgReturnPct =
    firstPt && lastPt && firstPt.ihsgIdx > 0
      ? Number((((lastPt.ihsgIdx - firstPt.ihsgIdx) / firstPt.ihsgIdx) * 100).toFixed(2))
      : null;

  // Compute holding-level price return over aligned period dates
  const startDate = firstPt?.date ?? '';
  const endDate = lastPt?.date ?? '';
  const holdingReturnPctMap = new Map<string, number>();

  for (const h of active) {
    const sym = h.symbol.toUpperCase();
    const bars = holdingPriceMap[sym] ?? [];
    if (period === '1D') {
      const st = stockMap.get(sym);
      holdingReturnPctMap.set(sym, st?.changePct ?? 0);
      continue;
    }
    if (bars.length >= 2 && startDate && endDate) {
      const startBar = bars.find((b) => b.date >= startDate) ?? bars[0];
      const endBar = [...bars].reverse().find((b) => b.date <= endDate) ?? bars[bars.length - 1];
      if (startBar && endBar && startBar.close > 0) {
        holdingReturnPctMap.set(sym, ((endBar.close - startBar.close) / startBar.close) * 100);
        continue;
      }
    }
    holdingReturnPctMap.set(sym, h.unrealizedPnlPct ?? 0);
  }

  // Income & Fee/Tax impact relative to capital base (net external cashflow or totalValue)
  const capitalBase =
    summary && summary.netExternalCashflow > 0
      ? summary.netExternalCashflow
      : totalValue > 0
        ? totalValue
        : 0;
  const passiveIncome = (summary?.dividendIncome ?? 0) + (summary?.interestIncome ?? 0);
  const feesAndTaxes = summary?.totalFeesAndTaxes ?? 0;

  const incomeContributionPct =
    capitalBase > 0 ? Number(((passiveIncome / capitalBase) * 100).toFixed(2)) : null;
  const feeAndTaxDragPct =
    capitalBase > 0 ? Number(((-feesAndTaxes / capitalBase) * 100).toFixed(2)) : null;

  const cashAllocationDragPct =
    ihsgReturnPct !== null && totalValue > 0
      ? Number((cashWeight * (0 - ihsgReturnPct)).toFixed(2))
      : null;

  const netPortfolioReturnPct =
    portfolioEquityReturnPct !== null && totalValue > 0
      ? Number(
          (
            (1 - cashWeight) * portfolioEquityReturnPct +
            (incomeContributionPct ?? 0) +
            (feeAndTaxDragPct ?? 0)
          ).toFixed(2)
        )
      : summary?.totalReturnPct ?? null;

  // Brinson-Fachler Sector Attribution only supported when real sector benchmark period data exists (1D, 1M, 3M, 1Y)
  const supportsBrinsonPeriod = ['1D', '1M', '3M', '1Y'].includes(period);
  const validSectors = sectorsData.filter(
    (s) => s.totalMarketCap > 0 && getSectorReturnForPeriod(s, period) !== null
  );
  const brinsonAvailable = supportsBrinsonPeriod && validSectors.length > 0 && active.length > 0 && equityValue > 0;

  if (!brinsonAvailable) {
    const reason = !supportsBrinsonPeriod
      ? `Atribusi sektor Brinson-Fachler membutuhkan return acuan per sektor untuk periode ${period}; saat ini data sektor BEI tersedia untuk periode 1D, 1M, 3M, dan 1Y.`
      : active.length === 0
        ? 'Belum ada posisi saham aktif untuk dianalisis atribusinya.'
        : 'Data tolok ukur sektor BEI (/api/market/sectors) belum termuat.';

    return {
      period,
      brinsonAvailable: false,
      brinsonUnavailableReason: reason,
      portfolioEquityReturnPct,
      benchmarkSectorReturnPct: null,
      ihsgReturnPct,
      allocationEffectPct: null,
      selectionEffectPct: null,
      interactionEffectPct: null,
      activeEquityExcessPct:
        portfolioEquityReturnPct !== null && ihsgReturnPct !== null
          ? Number((portfolioEquityReturnPct - ihsgReturnPct).toFixed(2))
          : null,
      incomeContributionPct,
      feeAndTaxDragPct,
      currencyContributionPct: 0,
      cashAllocationDragPct,
      netPortfolioReturnPct,
      sectorBreakdown: [],
      brief: {
        executiveInterpretation:
          portfolioEquityReturnPct !== null && ihsgReturnPct !== null
            ? `Pada periode ${period}, kurva ekuitas portofolio mencatat ${portfolioEquityReturnPct.toFixed(2)}% dibanding IHSG ${ihsgReturnPct.toFixed(2)}% (selisih aktif ${(portfolioEquityReturnPct - ihsgReturnPct).toFixed(2)}%), dengan kontribusi pendapatan pasif kumulatif ${(incomeContributionPct ?? 0).toFixed(2)}% dan friksi biaya/pajak ${(feeAndTaxDragPct ?? 0).toFixed(2)}%.`
            : 'Analisis atribusi komponen pendapatan dan biaya tersedia, namun perbandingan indeks periode ini masih menunggu kelengkapan bar historis.',
        supportingEvidence: [
          `Return ekuitas periode ${period}: ${portfolioEquityReturnPct !== null ? `${portfolioEquityReturnPct.toFixed(2)}%` : '—'} vs IHSG ${ihsgReturnPct !== null ? `${ihsgReturnPct.toFixed(2)}%` : '—'}`,
          `Kontribusi Dividen & Bunga RDN (ledger kumulatif): ${incomeContributionPct !== null ? `+${incomeContributionPct.toFixed(2)}%` : '—'}`,
          `Friksi Fee Broker & Pajak (ledger kumulatif): ${feeAndTaxDragPct !== null ? `${feeAndTaxDragPct.toFixed(2)}%` : '—'}`,
          `Kontribusi Mata Uang: 0.00% (100% aset & benchmark berbasis IDR)`,
        ],
        methodology:
          'Dekomposisi return total menggabungkan kurva ekuitas berbasis harga historis, rasio arus kas pasif & friksi biaya terhadap modal bersih, serta efek alokasi kas RDN.',
        assumptions: [
          'Kurva historis ekuitas memakai bobot posisi aktif saat ini (static-weight backcast).',
          'Pendapatan dividen, bunga, dan biaya diambil secara kumulatif dari seluruh catatan transaksi ledger.',
        ],
        riskImplications:
          cashAllocationDragPct !== null && cashAllocationDragPct < -1
            ? `Porsi kas RDN (${(cashWeight * 100).toFixed(1)}%) menimbulkan cash drag sekitar ${cashAllocationDragPct.toFixed(2)}% saat IHSG menguat.`
            : 'Perubahan bobot di masa lalu yang tidak tercatat pada kurva statis dapat membedakan return realisasi dari simulasi bobot terkini.',
        dataLimitations: [
          reason,
          'Pencatatan dividen & biaya bersifat kumulatif sepanjang riwayat akun, bukan pro-rata harian hanya pada jendela periode terpilih.',
        ],
        potentialActions: [
          'Pilih periode 1D, 1M, 3M, atau 1Y untuk mengaktifkan dekomposisi Alokasi vs Seleksi Saham Brinson-Fachler per sektor BEI.',
          'Bandingkan kontribusi per emiten di tabel Matriks Atribusi di bawah untuk memverifikasi penyumbang selisih terhadap IHSG.',
        ],
      },
    };
  }

  // Compute benchmark sector weights (market cap weighted across BEI catalog)
  const totalBenchMcap = validSectors.reduce((s, sec) => s + sec.totalMarketCap, 0);
  const benchSecMap = new Map<string, { wB: number; rB: number }>();
  let totalBenchReturn = 0;

  for (const sec of validSectors) {
    const wB = totalBenchMcap > 0 ? sec.totalMarketCap / totalBenchMcap : 0;
    const rB = getSectorReturnForPeriod(sec, period) ?? 0;
    benchSecMap.set(sec.nameId, { wB, rB });
    totalBenchReturn += wB * rB;
  }

  // Group portfolio equity holdings by sector
  const portSecMap = new Map<string, { value: number; weightedRetSum: number }>();
  for (const h of active) {
    const mv = h.marketValue ?? 0;
    const ret = holdingReturnPctMap.get(h.symbol.toUpperCase()) ?? 0;
    const cur = portSecMap.get(h.sectorName) ?? { value: 0, weightedRetSum: 0 };
    cur.value += mv;
    cur.weightedRetSum += mv * ret;
    portSecMap.set(h.sectorName, cur);
  }

  const allSectorNames = new Set<string>([
    ...Array.from(benchSecMap.keys()),
    ...Array.from(portSecMap.keys()),
  ]);

  const sectorBreakdown: SectorBrinsonRow[] = [];
  let sumAlloc = 0;
  let sumSelect = 0;
  let sumInteract = 0;
  let portWeightedReturn = 0;

  for (const sectorName of allSectorNames) {
    const pData = portSecMap.get(sectorName);
    const bData = benchSecMap.get(sectorName);
    const wP = pData && equityValue > 0 ? pData.value / equityValue : 0;
    const rP = pData && pData.value > 0 ? pData.weightedRetSum / pData.value : bData?.rB ?? 0;
    const wB = bData?.wB ?? 0;
    const rB = bData?.rB ?? totalBenchReturn;

    if (wP === 0 && wB < 0.005) continue;

    // Brinson-Fachler decomposition:
    // Allocation = (wP - wB) * (rB - R_B)
    // Selection  = wB * (rP - rB)
    // Interaction= (wP - wB) * (rP - rB)
    const alloc = (wP - wB) * (rB - totalBenchReturn);
    const select = wP > 0 ? wB * (rP - rB) : 0;
    const interact = wP > 0 ? (wP - wB) * (rP - rB) : (0 - wB) * (0);
    // Note: for unheld sectors (wP === 0), selection & interaction are 0 because investor held no stock there;
    // total active contribution comes from underweighting that sector relative to R_B: (-wB) * (rB - R_B)
    const cleanAlloc = alloc;
    const cleanSelect = wP > 0 ? select : 0;
    const cleanInteract = wP > 0 ? interact : 0;
    const totalActive = cleanAlloc + cleanSelect + cleanInteract;

    sumAlloc += cleanAlloc;
    sumSelect += cleanSelect;
    sumInteract += cleanInteract;
    portWeightedReturn += wP * rP;

    sectorBreakdown.push({
      sectorName,
      portfolioWeightPct: Number((wP * 100).toFixed(2)),
      benchmarkWeightPct: Number((wB * 100).toFixed(2)),
      activeWeightPct: Number(((wP - wB) * 100).toFixed(2)),
      portfolioReturnPct: Number(rP.toFixed(2)),
      benchmarkReturnPct: Number(rB.toFixed(2)),
      allocationEffectPct: Number(cleanAlloc.toFixed(2)),
      selectionEffectPct: Number(cleanSelect.toFixed(2)),
      interactionEffectPct: Number(cleanInteract.toFixed(2)),
      totalActiveContributionPct: Number(totalActive.toFixed(2)),
    });
  }

  sectorBreakdown.sort((a, b) => Math.abs(b.totalActiveContributionPct) - Math.abs(a.totalActiveContributionPct));

  const activeExcess = Number((portWeightedReturn - totalBenchReturn).toFixed(2));
  const bestDriver = [...sectorBreakdown].sort((a, b) => b.totalActiveContributionPct - a.totalActiveContributionPct)[0];
  const worstDriver = [...sectorBreakdown].sort((a, b) => a.totalActiveContributionPct - b.totalActiveContributionPct)[0];

  return {
    period,
    brinsonAvailable: true,
    portfolioEquityReturnPct: Number(portWeightedReturn.toFixed(2)),
    benchmarkSectorReturnPct: Number(totalBenchReturn.toFixed(2)),
    ihsgReturnPct,
    allocationEffectPct: Number(sumAlloc.toFixed(2)),
    selectionEffectPct: Number(sumSelect.toFixed(2)),
    interactionEffectPct: Number(sumInteract.toFixed(2)),
    activeEquityExcessPct: activeExcess,
    incomeContributionPct,
    feeAndTaxDragPct,
    currencyContributionPct: 0,
    cashAllocationDragPct,
    netPortfolioReturnPct,
    sectorBreakdown,
    brief: {
      executiveInterpretation: `Dalam horizon ${period}, bagian ekuitas portofolio mencatat return ${portWeightedReturn.toFixed(2)}% dibanding tolok ukur sektor BEI ${totalBenchReturn.toFixed(2)}% (active spread ${activeExcess >= 0 ? '+' : ''}${activeExcess.toFixed(2)}%). Efek alokasi sektor menyumbang ${sumAlloc >= 0 ? '+' : ''}${sumAlloc.toFixed(2)}% sedangkan efek pemilihan emiten menyumbang ${sumSelect >= 0 ? '+' : ''}${sumSelect.toFixed(2)}%.`,
      supportingEvidence: [
        `Efek Alokasi Sektor (Allocation): ${sumAlloc >= 0 ? '+' : ''}${sumAlloc.toFixed(2)}%`,
        `Efek Pemilihan Saham (Selection): ${sumSelect >= 0 ? '+' : ''}${sumSelect.toFixed(2)}% (Interaksi: ${sumInteract >= 0 ? '+' : ''}${sumInteract.toFixed(2)}%)`,
        bestDriver
          ? `Kontributor positif utama: Sektor ${bestDriver.sectorName} (${bestDriver.totalActiveContributionPct >= 0 ? '+' : ''}${bestDriver.totalActiveContributionPct.toFixed(2)}%)`
          : 'Tidak ada kontributor sektor positif signifikan.',
        worstDriver && worstDriver.totalActiveContributionPct < 0
          ? `Penekan utama: Sektor ${worstDriver.sectorName} (${worstDriver.totalActiveContributionPct.toFixed(2)}%)`
          : 'Seluruh sektor aktif berkontribusi netral atau positif.',
      ],
      methodology:
        'Model Brinson-Fachler: Alokasi = (w_p,s - w_b,s) × (R_b,s - R_B), Seleksi = w_b,s × (R_p,s - R_b,s), Interaksi = (w_p,s - w_b,s) × (R_p,s - R_b,s). Efek kas, pendapatan dividen, dan friksi biaya disajikan terpisah.',
      assumptions: [
        'Tolok ukur sektor (w_b,s dan R_b,s) dibentuk dari kapitalisasi pasar & rata-rata return emiten per sektor pada katalog BEI di database (/api/market/sectors).',
        'Bobot portofolio menggunakan bobot ekuitas terkini (static holdings attribution) untuk periode pengamatan.',
        'Semua instrumen didenominasikan dalam Rupiah (IDR), sehingga kontribusi translasi mata uang (FX) = 0.00%.',
      ],
      riskImplications:
        Math.abs(sumAlloc) > Math.abs(sumSelect)
          ? 'Selisih kinerja lebih banyak didorong oleh deviasi bobot sektor (overweight/underweight) ketimbang stock-picking; perhatikan risiko konsentrasi sektoral.'
          : 'Kinerja aktif sangat bergantung pada ketepatan pemilihan emiten individual (stock-picking alpha) di dalam sektor.',
      dataLimitations: [
        'Tolok ukur sektor merefleksikan cakupan katalog saham BEI utama di database platform, sehingga return agregat sektor dapat sedikit berbeda dari indeks IHSG komposit penuh.',
        'Atribusi tidak merekonstruksi rotasi perdagangan intraday atau perubahan bobot harian di masa lalu.',
      ],
      potentialActions: [
        worstDriver && worstDriver.totalActiveContributionPct < -0.5
          ? `Evaluasi apakah ketertinggalan sektor ${worstDriver.sectorName} berasal dari bobot berlebih (allocation) atau performa emiten spesifik (selection).`
          : 'Pertahankan disiplin seleksi emiten pada sektor unggulan sambil menjaga batas bobot sektor.',
        'Tinjau dampak biaya transaksi agar active return bruto tidak tergerus oleh turnover berlebih.',
      ],
    },
  };
}

// ============================================================================
// B. PORTFOLIO STRESS TESTING (HISTORICAL EVENTS VS HYPOTHETICAL SHOCKS)
// ============================================================================

export type StressOriginType = 'HISTORICAL_REFERENCE' | 'HYPOTHETICAL_SHOCK';

export interface StressScenarioSpec {
  id: string;
  name: string;
  originType: StressOriginType;
  originLabel: string;
  category: 'EQUITY' | 'RATE' | 'INFLATION' | 'FX' | 'BOND_PROXY' | 'LIQUIDITY';
  description: string;
  equityMarketShockPct: number;
  rateHikeBps: number;
  inflationShockBps: number;
  fxDepreciationPct: number;
  advHaircutPct: number;
}

export interface StressScenarioOutcome {
  id: string;
  name: string;
  originType: StressOriginType;
  originLabel: string;
  category: StressScenarioSpec['category'];
  description: string;
  equityImpactPct: number;
  equityImpactIdr: number;
  liquiditySlippageIdr: number;
  totalImpactIdr: number;
  totalPortfolioShockPct: number;
  projectedTotalValue: number;
  postShockCashRatioPct: number;
  worstAffectedSymbol: string | null;
  worstAffectedPct: number | null;
  directBondExposureNote?: string;
}

export interface InstitutionalStressResult {
  currentEquityValue: number;
  currentCashBalance: number;
  currentTotalValue: number;
  portfolioBeta: number;
  scenarios: StressScenarioOutcome[];
  worstScenario: StressScenarioOutcome | null;
  brief: InstitutionalBrief;
}

export const INSTITUTIONAL_STRESS_PRESETS: StressScenarioSpec[] = [
  {
    id: 'hist-covid-2020',
    name: 'Kejatuhan Ekuitas BEI (Referensi COVID-19 Feb–Mar 2020)',
    originType: 'HISTORICAL_REFERENCE',
    originLabel: 'Event Historis (Referensi 2020)',
    category: 'EQUITY',
    description: 'Penurunan IHSG sekitar -28% disertai pelemahan Rupiah +6% dan kontraksi likuiditas.',
    equityMarketShockPct: -28,
    rateHikeBps: 0,
    inflationShockBps: 0,
    fxDepreciationPct: 6,
    advHaircutPct: 25,
  },
  {
    id: 'hist-taper-fx',
    name: 'Depresiasi Rupiah & Outflow Asing (Proksi Taper Tantrum 2013)',
    originType: 'HISTORICAL_REFERENCE',
    originLabel: 'Event Historis (Proksi 2013)',
    category: 'FX',
    description: 'Penguatan USD/IDR +10% disertai tekanan arus modal keluar dan koreksi IHSG -12%.',
    equityMarketShockPct: -12,
    rateHikeBps: 75,
    inflationShockBps: 100,
    fxDepreciationPct: 10,
    advHaircutPct: 15,
  },
  {
    id: 'hyp-bi-rate-hike',
    name: 'Kenaikan Suku Bunga Acuan BI Rate (+150 bps)',
    originType: 'HYPOTHETICAL_SHOCK',
    originLabel: 'Asumsi Hipotetis',
    category: 'RATE',
    description: 'Pengetatan moneter mendadak menekan valuasi sektor sensitif bunga (Keuangan, Properti, Infrastruktur, Teknologi).',
    equityMarketShockPct: -4,
    rateHikeBps: 150,
    inflationShockBps: 50,
    fxDepreciationPct: 2,
    advHaircutPct: 10,
  },
  {
    id: 'hyp-inflation-shock',
    name: 'Lonjakan Inflasi & Biaya Input (IHK +300 bps)',
    originType: 'HYPOTHETICAL_SHOCK',
    originLabel: 'Asumsi Hipotetis',
    category: 'INFLATION',
    description: 'Tekanan margin sektor konsumer siklikal & manufaktur, sementara sektor energi/komoditas relatif terlindungi.',
    equityMarketShockPct: -5,
    rateHikeBps: 75,
    inflationShockBps: 300,
    fxDepreciationPct: 3,
    advHaircutPct: 10,
  },
  {
    id: 'hyp-sbn-bond-selloff',
    name: 'Aksi Jual Pasar Obligasi (Yield SBN 10Y +125 bps — Proksi Ekuitas)',
    originType: 'HYPOTHETICAL_SHOCK',
    originLabel: 'Asumsi Hipotetis (0% Obligasi Langsung)',
    category: 'BOND_PROXY',
    description: 'Portofolio tidak memiliki obligasi langsung; shock memodelkan kenaikan discount rate ekuitas & penurunan margin kredit perbankan.',
    equityMarketShockPct: -6,
    rateHikeBps: 125,
    inflationShockBps: 100,
    fxDepreciationPct: 4,
    advHaircutPct: 15,
  },
  {
    id: 'hyp-liquidity-crisis',
    name: 'Krisis Likuiditas Pasar BEI (ADV Turun -50%)',
    originType: 'HYPOTHETICAL_SHOCK',
    originLabel: 'Asumsi Hipotetis',
    category: 'LIQUIDITY',
    description: 'Volume transaksi harian BEI menyusut 50% disertai koreksi harga -15% dan pelebaran slippage likuidasi.',
    equityMarketShockPct: -15,
    rateHikeBps: 25,
    inflationShockBps: 0,
    fxDepreciationPct: 4,
    advHaircutPct: 50,
  },
];

function evaluateSingleStressScenario(
  spec: StressScenarioSpec,
  holdings: ReconciledHolding[],
  stockMap: Map<string, StockSummary>,
  cashBalance: number
): StressScenarioOutcome {
  let equityCurrent = 0;
  let equityProjected = 0;
  let liquiditySlippageIdr = 0;
  let worstAffectedSymbol: string | null = null;
  let worstAffectedPct: number | null = null;

  for (const h of holdings) {
    const mv = h.marketValue ?? 0;
    if (h.units <= 0 || mv <= 0) continue;
    equityCurrent += mv;

    const st = stockMap.get(h.symbol.toUpperCase());
    const beta = st?.beta1y && Number.isFinite(st.beta1y) ? st.beta1y : 1.0;

    // 1. Broad equity shock * beta
    let pctShock = spec.equityMarketShockPct * beta;

    // 2. Interest rate sensitivity (+100 bps base)
    const rateUnits = spec.rateHikeBps / 100;
    if (['Keuangan', 'Properti & Real Estat', 'Infrastruktur', 'Teknologi'].includes(h.sectorName)) {
      pctShock += -3.8 * rateUnits;
    } else if (['Barang Konsumen Non-Primer', 'Perindustrian'].includes(h.sectorName)) {
      pctShock += -2.0 * rateUnits;
    } else {
      pctShock += -0.8 * rateUnits;
    }

    // 3. Inflation shock (+100 bps base)
    const infUnits = spec.inflationShockBps / 100;
    if (h.sectorName === 'Energi' || h.sectorName === 'Barang Baku') {
      pctShock += 1.1 * infUnits;
    } else if (h.sectorName === 'Barang Konsumen Primer' || h.sectorName === 'Kesehatan') {
      pctShock += -0.5 * infUnits;
    } else {
      pctShock += -1.4 * infUnits;
    }

    // 4. FX IDR depreciation (+10% base)
    const fxUnits = spec.fxDepreciationPct / 10;
    if (h.sectorName === 'Energi' || h.sectorName === 'Barang Baku') {
      pctShock += 1.8 * fxUnits;
    } else {
      pctShock += -2.8 * fxUnits;
    }

    const clampedShock = Math.max(-85, Math.min(80, pctShock));
    const shockedMv = mv * (1 + clampedShock / 100);
    equityProjected += shockedMv;

    // 5. Liquidity exit slippage when ADV haircut applies
    if (spec.advHaircutPct > 0) {
      const adv = st?.tradingValue && st.tradingValue > 0 ? st.tradingValue : null;
      if (adv) {
        const stressedAdv = adv * Math.max(0.1, 1 - spec.advHaircutPct / 100);
        const daysToExit = shockedMv / (stressedAdv * 0.1);
        if (daysToExit > 0.15) {
          const slipRate = Math.min(0.18, 0.003 + 0.015 * Math.sqrt(daysToExit));
          liquiditySlippageIdr += shockedMv * slipRate;
        }
      }
    }

    if (worstAffectedPct === null || clampedShock < worstAffectedPct) {
      worstAffectedPct = Number(clampedShock.toFixed(2));
      worstAffectedSymbol = h.symbol;
    }
  }

  const currentTotalValue = equityCurrent + cashBalance;
  const equityImpactIdr = equityProjected - equityCurrent;
  const totalImpactIdr = equityImpactIdr - liquiditySlippageIdr;
  const projectedTotalValue = Math.max(0, currentTotalValue + totalImpactIdr);
  const equityImpactPct = equityCurrent > 0 ? (equityImpactIdr / equityCurrent) * 100 : 0;
  const totalPortfolioShockPct = currentTotalValue > 0 ? (totalImpactIdr / currentTotalValue) * 100 : 0;
  const postShockCashRatioPct = projectedTotalValue > 0 ? (cashBalance / projectedTotalValue) * 100 : 0;

  return {
    id: spec.id,
    name: spec.name,
    originType: spec.originType,
    originLabel: spec.originLabel,
    category: spec.category,
    description: spec.description,
    equityImpactPct: Number(equityImpactPct.toFixed(2)),
    equityImpactIdr: Math.round(equityImpactIdr),
    liquiditySlippageIdr: Math.round(-liquiditySlippageIdr),
    totalImpactIdr: Math.round(totalImpactIdr),
    totalPortfolioShockPct: Number(totalPortfolioShockPct.toFixed(2)),
    projectedTotalValue: Math.round(projectedTotalValue),
    postShockCashRatioPct: Number(postShockCashRatioPct.toFixed(1)),
    worstAffectedSymbol,
    worstAffectedPct,
    directBondExposureNote:
      spec.category === 'BOND_PROXY'
        ? 'Portofolio memiliki 0% obligasi/SBN langsung; dampak dimodelkan lewat proksi sensitivitas diskonto ekuitas.'
        : undefined,
  };
}

export function runInstitutionalStressTests(params: {
  holdings: ReconciledHolding[];
  stocks: StockSummary[];
  cashBalance: number;
  portfolioBeta?: number | null;
  customScenario?: Partial<StressScenarioSpec>;
}): InstitutionalStressResult {
  const { holdings, stocks, cashBalance, portfolioBeta, customScenario } = params;
  const active = holdings.filter((h) => h.units > 0 && (h.marketValue ?? 0) > 0);
  const stockMap = new Map(stocks.map((s) => [s.symbol.toUpperCase(), s]));

  const currentEquityValue = active.reduce((s, h) => s + (h.marketValue ?? 0), 0);
  const currentTotalValue = currentEquityValue + cashBalance;

  const specs = [...INSTITUTIONAL_STRESS_PRESETS];
  if (customScenario) {
    specs.push({
      id: 'custom-shock',
      name: customScenario.name || 'Skenario Stress Kustom Pengguna',
      originType: 'HYPOTHETICAL_SHOCK',
      originLabel: 'Asumsi Hipotetis Kustom',
      category: 'EQUITY',
      description: 'Kombinasi parameter kejut ekuitas, suku bunga BI Rate, inflasi, kurs USD/IDR, dan likuiditas ADV.',
      equityMarketShockPct: customScenario.equityMarketShockPct ?? -10,
      rateHikeBps: customScenario.rateHikeBps ?? 100,
      inflationShockBps: customScenario.inflationShockBps ?? 100,
      fxDepreciationPct: customScenario.fxDepreciationPct ?? 5,
      advHaircutPct: customScenario.advHaircutPct ?? 20,
    });
  }

  const scenarios = specs.map((spec) => evaluateSingleStressScenario(spec, active, stockMap, cashBalance));
  const worstScenario =
    scenarios.length > 0
      ? [...scenarios].sort((a, b) => a.totalPortfolioShockPct - b.totalPortfolioShockPct)[0]
      : null;

  const resolvedBeta =
    portfolioBeta !== null && portfolioBeta !== undefined && Number.isFinite(portfolioBeta)
      ? portfolioBeta
      : active.length > 0 && currentEquityValue > 0
        ? active.reduce((s, h) => {
            const st = stockMap.get(h.symbol.toUpperCase());
            return s + ((h.marketValue ?? 0) / currentEquityValue) * (st?.beta1y ?? 1.0);
          }, 0)
        : 1.0;

  return {
    currentEquityValue,
    currentCashBalance: cashBalance,
    currentTotalValue,
    portfolioBeta: Number(resolvedBeta.toFixed(2)),
    scenarios,
    worstScenario,
    brief: {
      executiveInterpretation: worstScenario
        ? `Dari 6 skenario stress makro & likuiditas, tekanan terberat muncul pada "${worstScenario.name}" dengan proyeksi dampak ${worstScenario.totalPortfolioShockPct.toFixed(2)}% (Rp ${Math.round(worstScenario.totalImpactIdr).toLocaleString('id-ID')}), disangga oleh kas RDN sebesar ${currentTotalValue > 0 ? ((cashBalance / currentTotalValue) * 100).toFixed(1) : '0.0'}%.`
        : 'Belum ada posisi ekuitas aktif untuk disimulasikan.',
      supportingEvidence: worstScenario
        ? [
            `Skenario terparah (${worstScenario.originLabel}): ${worstScenario.totalPortfolioShockPct.toFixed(2)}%`,
            `Emiten paling rentan: ${worstScenario.worstAffectedSymbol ?? '—'} (${worstScenario.worstAffectedPct ?? 0}%)`,
            `Estimasi slippage likuiditas saat ADV tertekan: Rp ${Math.abs(worstScenario.liquiditySlippageIdr).toLocaleString('id-ID')}`,
            `Beta rata-rata tertimbang portofolio: ${resolvedBeta.toFixed(2)}`,
          ]
        : ['Tidak ada posisi aktif.'],
      methodology:
        'Simulasi multi-faktor menggabungkan Beta historis 1Y terhadap IHSG, koefisien sensitivitas sektor terhadap perubahan BI Rate, inflasi, kurs USD/IDR, serta penalti slippage berbasis rasio posisi terhadap 10% ADV.',
      assumptions: [
        'Skenario dikelompokkan secara eksplisit antara Referensi Event Historis (mis. 2020/2013) dan Asumsi Hipotetis.',
        'Saldo kas RDN diasumsikan tidak terdampak penurunan nilai pasar (shock 0%).',
        'Portofolio hanya berisi ekuitas BEI & kas RDN (0% obligasi langsung).',
      ],
      riskImplications:
        'Stress test linear dapat meremehkan korelasi ekstrem (tail correlation) ketika seluruh sektor jatuh serentak saat likuiditas mengering.',
      dataLimitations: [
        'Tidak mencakup eksposur obligasi, reksa dana pendapatan tetap, atau aset valas karena tidak terdapat dalam struktur portofolio saat ini.',
        'Sensitivitas sektor terhadap suku bunga dan inflasi adalah parameter heuristik sektoral, bukan regresi makro multi-tahun per emiten.',
      ],
      potentialActions: [
        'Pastikan porsi kas RDN atau posisi defensif cukup untuk menghindari forced-selling pada skenario penurunan -20% s/d -28%.',
        'Pantau emiten dengan slippage likuiditas terbesar agar ukuran posisi tetap proporsional terhadap transaksi harian BEI.',
      ],
    },
  };
}

// ============================================================================
// C. PORTFOLIO REBALANCING INTELLIGENCE (THRESHOLD, FEES, TAX & CASH CHECK)
// ============================================================================

export interface IntelligentRebalanceRow extends RebalanceItem {
  driftPct: number;
  absDriftPct: number;
  withinThreshold: boolean;
  intelligentAction: 'BUY' | 'SELL' | 'HOLD';
  intelligentLots: number;
  intelligentShares: number;
  estimatedTradeGrossIdr: number;
  estimatedBrokerFeeIdr: number;
  estimatedSellTaxIdr: number;
  estimatedNetCashDeltaIdr: number;
  estimatedRealizedPnlIdr: number | null;
}

export interface IntelligentRebalanceSummary {
  rows: IntelligentRebalanceRow[];
  thresholdPct: number;
  totalTargetWeightPct: number;
  unallocatedCashTargetPct: number;
  grossBuyIdr: number;
  grossSellIdr: number;
  totalEstimatedBrokerFeeIdr: number;
  totalEstimatedSellTaxIdr: number;
  totalEstimatedFrictionIdr: number;
  totalEstimatedRealizedPnlIdr: number;
  currentCashBalance: number;
  postRebalanceCashBalance: number;
  isCashSufficient: boolean;
  cashShortfallIdr: number;
  actionableOrdersCount: number;
  withinBandHoldCount: number;
  autoExecutionSupported: false;
  brief: InstitutionalBrief;
}

export function computeIntelligentRebalancing(params: {
  totalPortfolioValue: number;
  cashBalance: number;
  positions: Array<{
    symbol: string;
    currentUnits: number;
    avgCost?: number;
    marketPrice: number;
    targetWeightPct: number;
  }>;
  thresholdPct: number;
  buyFeePct: number;
  sellFeePct: number;
  lotSize?: number;
}): IntelligentRebalanceSummary {
  const {
    totalPortfolioValue,
    cashBalance,
    positions,
    thresholdPct,
    buyFeePct,
    sellFeePct,
    lotSize = 100,
  } = params;

  const safeThreshold = Math.max(0, Math.min(25, Number.isFinite(thresholdPct) ? thresholdPct : 3));
  const safeBuyFee = Math.max(0, Number.isFinite(buyFeePct) ? buyFeePct : 0.0015);
  const safeSellFee = Math.max(0, Number.isFinite(sellFeePct) ? sellFeePct : 0.0025);
  // IDX statutory final tax on equity sale proceeds = 0.10% (0.001)
  const idxSellTaxRate = 0.001;
  const brokerOnlySellRate = Math.max(0, safeSellFee - idxSellTaxRate);
  const effectiveSellTaxRate = safeSellFee >= idxSellTaxRate ? idxSellTaxRate : 0;

  const basePlan = computeRebalancePlan(totalPortfolioValue, positions, lotSize);
  const posMap = new Map(positions.map((p) => [p.symbol, p]));

  let grossBuyIdr = 0;
  let grossSellIdr = 0;
  let totalEstimatedBrokerFeeIdr = 0;
  let totalEstimatedSellTaxIdr = 0;
  let totalEstimatedRealizedPnlIdr = 0;
  let actionableOrdersCount = 0;
  let withinBandHoldCount = 0;

  const rows: IntelligentRebalanceRow[] = basePlan.map((item) => {
    const pos = posMap.get(item.symbol);
    const px = pos?.marketPrice ?? 0;
    const avgCost = pos?.avgCost ?? 0;
    const driftPct = Number((item.currentWeightPct - item.targetWeightPct).toFixed(2));
    const absDriftPct = Number(Math.abs(driftPct).toFixed(2));
    const withinThreshold = absDriftPct <= safeThreshold;

    const intelligentAction: 'BUY' | 'SELL' | 'HOLD' = withinThreshold ? 'HOLD' : item.action;
    const intelligentLots = withinThreshold ? 0 : item.suggestedLots;
    const intelligentShares = withinThreshold ? 0 : item.suggestedShares;

    if (withinThreshold && item.action !== 'HOLD') {
      withinBandHoldCount++;
    }
    if (intelligentAction !== 'HOLD' && intelligentLots > 0) {
      actionableOrdersCount++;
    }

    const estimatedTradeGrossIdr = Math.round(intelligentShares * px);
    let estimatedBrokerFeeIdr = 0;
    let estimatedSellTaxIdr = 0;
    let estimatedNetCashDeltaIdr = 0;
    let estimatedRealizedPnlIdr: number | null = null;

    if (intelligentAction === 'BUY' && estimatedTradeGrossIdr > 0) {
      estimatedBrokerFeeIdr = Math.round(estimatedTradeGrossIdr * safeBuyFee);
      estimatedNetCashDeltaIdr = -(estimatedTradeGrossIdr + estimatedBrokerFeeIdr);
      grossBuyIdr += estimatedTradeGrossIdr;
      totalEstimatedBrokerFeeIdr += estimatedBrokerFeeIdr;
    } else if (intelligentAction === 'SELL' && estimatedTradeGrossIdr > 0) {
      estimatedBrokerFeeIdr = Math.round(estimatedTradeGrossIdr * brokerOnlySellRate);
      estimatedSellTaxIdr = Math.round(estimatedTradeGrossIdr * effectiveSellTaxRate);
      const netProceeds = estimatedTradeGrossIdr - estimatedBrokerFeeIdr - estimatedSellTaxIdr;
      estimatedNetCashDeltaIdr = netProceeds;
      grossSellIdr += estimatedTradeGrossIdr;
      totalEstimatedBrokerFeeIdr += estimatedBrokerFeeIdr;
      totalEstimatedSellTaxIdr += estimatedSellTaxIdr;
      if (avgCost > 0) {
        estimatedRealizedPnlIdr = Math.round(netProceeds - intelligentShares * avgCost);
        totalEstimatedRealizedPnlIdr += estimatedRealizedPnlIdr;
      }
    }

    return {
      ...item,
      driftPct,
      absDriftPct,
      withinThreshold,
      intelligentAction,
      intelligentLots,
      intelligentShares,
      estimatedTradeGrossIdr,
      estimatedBrokerFeeIdr,
      estimatedSellTaxIdr,
      estimatedNetCashDeltaIdr,
      estimatedRealizedPnlIdr,
    };
  });

  const totalTargetWeightPct = Number(
    positions.reduce((s, p) => s + (Number.isFinite(p.targetWeightPct) ? p.targetWeightPct : 0), 0).toFixed(1)
  );
  const unallocatedCashTargetPct = Number((100 - totalTargetWeightPct).toFixed(1));
  const totalEstimatedFrictionIdr = totalEstimatedBrokerFeeIdr + totalEstimatedSellTaxIdr;
  const netCashChange = rows.reduce((s, r) => s + r.estimatedNetCashDeltaIdr, 0);
  const postRebalanceCashBalance = Math.round(cashBalance + netCashChange);
  const isCashSufficient = postRebalanceCashBalance >= 0;
  const cashShortfallIdr = isCashSufficient ? 0 : Math.abs(postRebalanceCashBalance);

  return {
    rows,
    thresholdPct: safeThreshold,
    totalTargetWeightPct,
    unallocatedCashTargetPct,
    grossBuyIdr,
    grossSellIdr,
    totalEstimatedBrokerFeeIdr,
    totalEstimatedSellTaxIdr,
    totalEstimatedFrictionIdr,
    totalEstimatedRealizedPnlIdr,
    currentCashBalance: cashBalance,
    postRebalanceCashBalance,
    isCashSufficient,
    cashShortfallIdr,
    actionableOrdersCount,
    withinBandHoldCount,
    autoExecutionSupported: false,
    brief: {
      executiveInterpretation:
        actionableOrdersCount === 0
          ? `Seluruh posisi berada dalam pita toleransi ±${safeThreshold.toFixed(1)}% sehingga tidak diperlukan transaksi rebalancing saat ini (menghindari friksi biaya tidak perlu).`
          : `Terdapat ${actionableOrdersCount} rekomendasi penyesuaian di luar pita toleransi ±${safeThreshold.toFixed(1)}% dengan estimasi total biaya broker & PPh Final jual Rp ${totalEstimatedFrictionIdr.toLocaleString('id-ID')}.`,
      supportingEvidence: [
        `Total Target Alokasi Ekuitas: ${totalTargetWeightPct.toFixed(1)}% (Sisa target kas RDN: ${unallocatedCashTargetPct.toFixed(1)}%)`,
        `Estimasi Beli: Rp ${grossBuyIdr.toLocaleString('id-ID')} · Jual: Rp ${grossSellIdr.toLocaleString('id-ID')}`,
        `Estimasi Biaya Broker: Rp ${totalEstimatedBrokerFeeIdr.toLocaleString('id-ID')} · PPh Final Jual BEI (0.1%): Rp ${totalEstimatedSellTaxIdr.toLocaleString('id-ID')}`,
        `Proyeksi Saldo Kas RDN Pasca-Rebalance: Rp ${postRebalanceCashBalance.toLocaleString('id-ID')} (${isCashSufficient ? 'Kas Mencukupi' : 'Defisit Kas'})`,
      ],
      methodology:
        'Deviasi bobot dihitung sebagai (Bobot Aktual - Bobot Target). Order hanya disarankan jika |Deviasi| > Pita Toleransi, dibulatkan ke kelipatan 1 lot (100 lembar BEI).',
      assumptions: [
        `Tarif biaya beli ${(safeBuyFee * 100).toFixed(2)}% dan biaya jual total ${(safeSellFee * 100).toFixed(2)}% (termasuk PPh Final penjualan saham BEI 0.10%).`,
        'Harga eksekusi memakai harga penutupan/live terkini tanpa memodelkan bid-ask spread intraday.',
      ],
      riskImplications: !isCashSufficient
        ? `Saldo kas RDN ditambah hasil penjualan belum mencukupi kebutuhan pembelian (kurang Rp ${cashShortfallIdr.toLocaleString('id-ID')}).`
        : totalTargetWeightPct > 100
          ? `Total target bobot melebihi 100% (${totalTargetWeightPct.toFixed(1)}%), sehingga alokasi aktual akan berisiko defisit kas.`
          : 'Rebalancing terukur menjaga disiplin risiko tanpa memicu turnover berlebihan.',
      dataLimitations: [
        'Aplikasi bersifat decision-support dan TIDAK mengeksekusi order otomatis ke bursa atau sekuritas.',
        'Perhitungan realisasi P/L jual berbasis Average Cost saat ini pada ringkasan posisi.',
      ],
      potentialActions: [
        actionableOrdersCount > 0 && isCashSufficient
          ? 'Eksekusi order jual terlebih dahulu (perhatikan settlement T+2) sebelum melakukan pembelian di broker Anda.'
          : !isCashSufficient
            ? 'Sesuaikan target bobot agar total <= 100% atau tambah setoran kas RDN sebelum membeli.'
            : 'Pertahankan alokasi saat ini dan tinjau kembali pada jadwal evaluasi berikutnya.',
      ],
    },
  };
}

// ============================================================================
// D. FINANCIAL INDEPENDENCE (FI) PLANNING
// ============================================================================

export interface FinancialIndependenceInput {
  currentPortfolioWealth: number;
  monthlyExpenditureIdr: number;
  monthlySavingsIdr: number;
  safeWithdrawalRatePct: number;
  expectedNominalReturnPct: number;
  annualInflationPct: number;
  annualFeeDragPct: number;
  horizonYears: number;
}

export interface FiTrajectoryPoint {
  year: number;
  projectedNominalWealth: number;
  projectedRealWealth: number;
  fiTargetNominal: number;
  fiTargetReal: number;
  sustainableMonthlyIncomeReal: number;
}

export interface FinancialIndependenceResult {
  annualExpenditureToday: number;
  requiredFiWealthToday: number;
  requiredFiWealthAtHorizonNominal: number;
  fiProgressPct: number;
  wealthGapToday: number;
  realAnnualReturnPct: number;
  netNominalReturnPct: number;
  yearsToFiReal: number | null;
  yearsToFiNominal: number | null;
  sustainabilityYearsAtTarget: number;
  isPerpetualAtAssumedSwr: boolean;
  trajectory: FiTrajectoryPoint[];
  brief: InstitutionalBrief;
}

export function computeFinancialIndependencePlan(
  input: FinancialIndependenceInput
): FinancialIndependenceResult {
  const currentWealth = Math.max(0, Number.isFinite(input.currentPortfolioWealth) ? input.currentPortfolioWealth : 0);
  const monthlyExpense = Math.max(0, Number.isFinite(input.monthlyExpenditureIdr) ? input.monthlyExpenditureIdr : 0);
  const monthlySavings = Math.max(0, Number.isFinite(input.monthlySavingsIdr) ? input.monthlySavingsIdr : 0);
  const swr = Math.max(1.5, Math.min(10, Number.isFinite(input.safeWithdrawalRatePct) ? input.safeWithdrawalRatePct : 4.0));
  const grossReturn = Math.max(-5, Math.min(30, Number.isFinite(input.expectedNominalReturnPct) ? input.expectedNominalReturnPct : 9.5));
  const inflation = Math.max(0, Math.min(20, Number.isFinite(input.annualInflationPct) ? input.annualInflationPct : 2.8));
  const feeDrag = Math.max(0, Math.min(5, Number.isFinite(input.annualFeeDragPct) ? input.annualFeeDragPct : 0.25));
  const horizon = Math.max(1, Math.min(45, Math.round(input.horizonYears || 25)));

  const annualExpenditureToday = monthlyExpense * 12;
  const requiredFiWealthToday = annualExpenditureToday > 0 ? annualExpenditureToday / (swr / 100) : 0;
  const netNominalReturnPct = grossReturn - feeDrag;
  const realAnnualReturnPct = (((1 + netNominalReturnPct / 100) / (1 + inflation / 100)) - 1) * 100;

  const rMonth = netNominalReturnPct / 100 / 12;
  const trajectory: FiTrajectoryPoint[] = [];
  let bal = currentWealth;
  let yearsToFiReal: number | null = requiredFiWealthToday > 0 && currentWealth >= requiredFiWealthToday ? 0 : null;
  let yearsToFiNominal: number | null = requiredFiWealthToday > 0 && currentWealth >= requiredFiWealthToday ? 0 : null;

  for (let y = 0; y <= horizon; y++) {
    if (y > 0) {
      for (let m = 0; m < 12; m++) {
        bal = bal * (1 + rMonth) + monthlySavings;
      }
    }
    const deflator = Math.pow(1 + inflation / 100, y);
    const realWealth = bal / deflator;
    const fiTargetNominal = requiredFiWealthToday * deflator;
    const fiTargetReal = requiredFiWealthToday;

    if (requiredFiWealthToday > 0) {
      if (yearsToFiReal === null && realWealth >= fiTargetReal) yearsToFiReal = y;
      if (yearsToFiNominal === null && bal >= fiTargetNominal) yearsToFiNominal = y;
    }

    trajectory.push({
      year: y,
      projectedNominalWealth: Math.round(bal),
      projectedRealWealth: Math.round(realWealth),
      fiTargetNominal: Math.round(fiTargetNominal),
      fiTargetReal: Math.round(fiTargetReal),
      sustainableMonthlyIncomeReal: Math.round((realWealth * (swr / 100)) / 12),
    });
  }

  // Test post-FI withdrawal sustainability over 40 years starting at FI wealth
  let simBal = requiredFiWealthToday;
  let draw = annualExpenditureToday;
  let sustainabilityYears = 0;
  if (requiredFiWealthToday > 0 && annualExpenditureToday > 0) {
    for (let yr = 1; yr <= 40; yr++) {
      simBal = simBal * (1 + netNominalReturnPct / 100) - draw;
      draw *= 1 + inflation / 100;
      if (simBal <= 0) break;
      sustainabilityYears = yr;
    }
  } else {
    sustainabilityYears = 40;
  }

  const fiProgressPct =
    requiredFiWealthToday > 0 ? Number(Math.min(999, (currentWealth / requiredFiWealthToday) * 100).toFixed(1)) : 0;
  const wealthGapToday = Math.max(0, Math.round(requiredFiWealthToday - currentWealth));
  const finalPt = trajectory[trajectory.length - 1];

  return {
    annualExpenditureToday: Math.round(annualExpenditureToday),
    requiredFiWealthToday: Math.round(requiredFiWealthToday),
    requiredFiWealthAtHorizonNominal: finalPt?.fiTargetNominal ?? Math.round(requiredFiWealthToday),
    fiProgressPct,
    wealthGapToday,
    realAnnualReturnPct: Number(realAnnualReturnPct.toFixed(2)),
    netNominalReturnPct: Number(netNominalReturnPct.toFixed(2)),
    yearsToFiReal,
    yearsToFiNominal,
    sustainabilityYearsAtTarget: sustainabilityYears,
    isPerpetualAtAssumedSwr: realAnnualReturnPct >= swr && sustainabilityYears >= 40,
    trajectory,
    brief: {
      executiveInterpretation:
        requiredFiWealthToday <= 0
          ? 'Masukkan estimasi pengeluaran bulanan untuk menghitung target kekayaan Financial Independence (FI).'
          : yearsToFiReal !== null
            ? `Dengan aset portofolio saat ini Rp ${Math.round(currentWealth).toLocaleString('id-ID')} (${fiProgressPct.toFixed(1)}% dari target FI riil Rp ${Math.round(requiredFiWealthToday).toLocaleString('id-ID')}), target kemandirian finansial tercapai sekitar Tahun ke-${yearsToFiReal} berdasarkan asumsi Anda.`
            : `Dengan kontribusi dan asumsi return saat ini, target FI riil sebesar Rp ${Math.round(requiredFiWealthToday).toLocaleString('id-ID')} belum tercapai dalam horizon ${horizon} tahun.`,
      supportingEvidence: [
        `Pengeluaran tahunan (nilai hari ini): Rp ${Math.round(annualExpenditureToday).toLocaleString('id-ID')}/tahun`,
        `Target Dana FI Riil (SWR ${swr.toFixed(1)}%): Rp ${Math.round(requiredFiWealthToday).toLocaleString('id-ID')}`,
        `Return riil majemuk setelah inflasi & biaya: ${realAnnualReturnPct.toFixed(2)}% p.a.`,
        `Ketahanan penarikan pasca-FI: bertahan >= ${sustainabilityYears} tahun (nominal disesuaikan inflasi).`,
      ],
      methodology:
        'Target FI = Pengeluaran Tahunan / Safe Withdrawal Rate (SWR). Akumulasi bulanan diproyeksikan secara majemuk lalu dideflasikan dengan laju inflasi tahunan untuk menjaga konsistensi daya beli riil.',
      assumptions: [
        `Seluruh angka pengeluaran (Rp ${monthlyExpense.toLocaleString('id-ID')}/bln), setoran rutin (Rp ${monthlySavings.toLocaleString('id-ID')}/bln), SWR (${swr.toFixed(1)}%), return (${grossReturn.toFixed(1)}%), inflasi (${inflation.toFixed(1)}%), dan biaya (${feeDrag.toFixed(2)}%) adalah ASUMSI PENGGUNA.`,
        'Tidak memodelkan penghasilan pensiun negara (BPJS/JHT), warisan, atau perubahan pengeluaran mendadak.',
      ],
      riskImplications:
        realAnnualReturnPct < swr
          ? `Return riil asumsi (${realAnnualReturnPct.toFixed(2)}%) lebih rendah daripada SWR (${swr.toFixed(1)}%), berisiko menggerus pokok kekayaan selama masa pensiun (sequence-of-returns risk).`
          : 'Volatilitas pasar saham pada tahun-tahun awal pensiun (sequence-of-returns risk) tetap dapat mempercepat penyusutan dana jika penarikan dilakukan saat pasar turun.',
      dataLimitations: [
        'Pengeluaran rumah tangga & tabungan bulanan tidak ada dalam skema database platform sehingga sepenuhnya bergantung pada input simulasi pengguna.',
        'Simulasi deterministik tidak memodelkan tahun pasar negatif berturut-turut pada fase penarikan.',
      ],
      potentialActions: [
        'Uji sensitivitas dengan menurunkan asumsi SWR ke 3.5% atau menaikkan inflasi untuk melihat margin keamanan.',
        'Siapkan penyangga kas likuid minimal 12–24 bulan pengeluaran menjelang masa pensiun agar tidak menjual saham saat pasar koreksi.',
      ],
    },
  };
}

// ============================================================================
// E. LIQUIDITY & FINANCIAL RESILIENCE
// ============================================================================

export interface LiquidityResilienceResult {
  tier1ImmediateCashIdr: number;
  tier2LiquidEquityIdr: number;
  tier3ConstrainedEquityIdr: number;
  totalPortfolioValueIdr: number;
  liquidAssetsTotalIdr: number;
  liquidAssetRatioPct: number | null;
  shortTermObligationsIdr: number;
  monthlyCashNeedIdr: number;
  netLiquidAfterObligationsIdr: number;
  immediateCashRunwayMonths: number | null;
  totalLiquidRunwayMonths: number | null;
  liquidityConcentrationTop1Symbol: string | null;
  liquidityConcentrationTop1Pct: number | null;
  adverseLiquidAssetsIdr: number;
  adverseRunwayMonths: number | null;
  resilienceRating: 'KUAT' | 'MEMADAI' | 'RENTAN';
  brief: InstitutionalBrief;
}

export function evaluateLiquidityResilience(params: {
  holdings: ReconciledHolding[];
  stocks: StockSummary[];
  cashBalance: number;
  monthlyCashNeedIdr: number;
  shortTermObligationsIdr: number;
}): LiquidityResilienceResult {
  const { holdings, stocks, cashBalance, monthlyCashNeedIdr, shortTermObligationsIdr } = params;
  const active = holdings.filter((h) => h.units > 0 && (h.marketValue ?? 0) > 0);
  const stockMap = new Map(stocks.map((s) => [s.symbol.toUpperCase(), s]));

  let tier2Liquid = 0;
  let tier3Constrained = 0;
  let adverseTier2Liquid = 0;
  let topLiquidSym: string | null = null;
  let topLiquidVal = 0;

  for (const h of active) {
    const mv = h.marketValue ?? 0;
    const st = stockMap.get(h.symbol.toUpperCase());
    const adv = st?.tradingValue && st.tradingValue > 0 ? st.tradingValue : null;
    const daysToExit = adv ? mv / (adv * 0.1) : null;

    if (adv !== null && daysToExit !== null && daysToExit <= 1.0) {
      tier2Liquid += mv;
      if (mv > topLiquidVal) {
        topLiquidVal = mv;
        topLiquidSym = h.symbol;
      }
      // Adverse scenario: market drops -20% & ADV shrinks by -50%
      const shockedMv = mv * 0.8;
      const stressedDays = shockedMv / (adv * 0.5 * 0.1);
      if (stressedDays <= 1.5) {
        adverseTier2Liquid += shockedMv;
      }
    } else {
      tier3Constrained += mv;
    }
  }

  const tier1Cash = Math.max(0, cashBalance);
  const totalVal = tier1Cash + tier2Liquid + tier3Constrained;
  const liquidTotal = tier1Cash + tier2Liquid;
  const liquidAssetRatioPct = totalVal > 0 ? Number(((liquidTotal / totalVal) * 100).toFixed(1)) : null;

  const obligations = Math.max(0, Number.isFinite(shortTermObligationsIdr) ? shortTermObligationsIdr : 0);
  const monthlyNeed = Math.max(0, Number.isFinite(monthlyCashNeedIdr) ? monthlyCashNeedIdr : 0);
  const netLiquid = Math.max(0, liquidTotal - obligations);

  const immediateCashRunwayMonths =
    monthlyNeed > 0 ? Number((Math.max(0, tier1Cash - obligations) / monthlyNeed).toFixed(1)) : null;
  const totalLiquidRunwayMonths = monthlyNeed > 0 ? Number((netLiquid / monthlyNeed).toFixed(1)) : null;

  const adverseLiquidAssetsIdr = Math.round(tier1Cash + adverseTier2Liquid);
  const adverseNet = Math.max(0, adverseLiquidAssetsIdr - obligations);
  const adverseRunwayMonths = monthlyNeed > 0 ? Number((adverseNet / monthlyNeed).toFixed(1)) : null;

  const liquidityConcentrationTop1Pct =
    liquidTotal > 0 && topLiquidVal > 0 ? Number(((topLiquidVal / liquidTotal) * 100).toFixed(1)) : null;

  let resilienceRating: LiquidityResilienceResult['resilienceRating'] = 'MEMADAI';
  if (
    (adverseRunwayMonths !== null && adverseRunwayMonths >= 6) ||
    (adverseRunwayMonths === null && (liquidAssetRatioPct ?? 0) >= 85 && tier1Cash >= obligations)
  ) {
    resilienceRating = 'KUAT';
  } else if (
    (adverseRunwayMonths !== null && adverseRunwayMonths < 3) ||
    tier1Cash + tier2Liquid < obligations
  ) {
    resilienceRating = 'RENTAN';
  }

  return {
    tier1ImmediateCashIdr: Math.round(tier1Cash),
    tier2LiquidEquityIdr: Math.round(tier2Liquid),
    tier3ConstrainedEquityIdr: Math.round(tier3Constrained),
    totalPortfolioValueIdr: Math.round(totalVal),
    liquidAssetsTotalIdr: Math.round(liquidTotal),
    liquidAssetRatioPct,
    shortTermObligationsIdr: Math.round(obligations),
    monthlyCashNeedIdr: Math.round(monthlyNeed),
    netLiquidAfterObligationsIdr: Math.round(netLiquid),
    immediateCashRunwayMonths,
    totalLiquidRunwayMonths,
    liquidityConcentrationTop1Symbol: topLiquidSym,
    liquidityConcentrationTop1Pct,
    adverseLiquidAssetsIdr,
    adverseRunwayMonths,
    resilienceRating,
    brief: {
      executiveInterpretation:
        monthlyNeed > 0
          ? `Ketahanan likuiditas dinilai ${resilienceRating}: kas RDN (Rp ${Math.round(tier1Cash).toLocaleString('id-ID')}) ditambah saham BEI sangat likuid (T+2 <= 1 hari exit) membentuk ${liquidAssetRatioPct?.toFixed(1) ?? '0'}% portofolio, cukup menutup sekitar ${totalLiquidRunwayMonths?.toFixed(1)} bulan kebutuhan kas (atau ${adverseRunwayMonths?.toFixed(1)} bulan saat skenario krisis -20% & ADV -50%).`
          : `Sebanyak ${liquidAssetRatioPct?.toFixed(1) ?? '0'}% portofolio berada pada kas RDN dan ekuitas likuid (<= 1 hari exit di 10% ADV). Masukkan kebutuhan kas bulanan Anda untuk menghitung runway dana darurat.`,
      supportingEvidence: [
        `Tier 1 (Kas RDN Tunai): Rp ${Math.round(tier1Cash).toLocaleString('id-ID')}`,
        `Tier 2 (Ekuitas Likuid <= 1 hari @10% ADV, settlement T+2): Rp ${Math.round(tier2Liquid).toLocaleString('id-ID')}`,
        `Tier 3 (Ekuitas Terkendala Likuiditas > 1 hari / tanpa ADV): Rp ${Math.round(tier3Constrained).toLocaleString('id-ID')}`,
        `Aset Likuid pada Skenario Buruk (-20% pasar, ADV -50%): Rp ${adverseLiquidAssetsIdr.toLocaleString('id-ID')}`,
      ],
      methodology:
        'Aset diklasifikasikan berjenjang: Tier 1 kas instan RDN, Tier 2 ekuitas dengan estimasi waktu exit <= 1 hari bursa pada partisipasi 10% nilai transaksi harian (ADV), dan Tier 3 selebihnya. Skenario buruk menguji koreksi ekuitas -20% sekaligus penyusutan ADV -50%.',
      assumptions: [
        `Kebutuhan kas bulanan (Rp ${monthlyNeed.toLocaleString('id-ID')}) dan kewajiban jangka pendek (Rp ${obligations.toLocaleString('id-ID')}) adalah parameter input pengguna.`,
        'Pencairan saham BEI ke rekening bank tunduk pada siklus penyelesaian bursa T+2 hari kerja.',
      ],
      riskImplications:
        tier1Cash < obligations
          ? 'Kas tunai RDN belum menutup kewajiban jangka pendek sehingga berisiko harus melikuidasi saham dalam kondisi harga tertekan.'
          : (liquidityConcentrationTop1Pct ?? 0) > 35
            ? `Konsentrasi likuiditas bertumpu pada ${topLiquidSym} (${liquidityConcentrationTop1Pct?.toFixed(1)}% dari aset likuid).`
            : 'Penyangga likuiditas relatif tersebar dan tidak bergantung pada satu posisi saja.',
      dataLimitations: [
        'Tidak mencakup saldo dana darurat di rekening tabungan, deposito bank, atau utang di luar platform.',
        'ADV dihitung dari nilai transaksi hari terakhir di database.',
      ],
      potentialActions: [
        'Pertahankan dana darurat kas murni terpisah dari ekuitas untuk kebutuhan mendesak < 2 hari kerja.',
        tier3Constrained > 0
          ? 'Pantau ukuran posisi Tier 3 agar tidak memicu slippage tinggi jika sewaktu-waktu membutuhkan kas cepat.'
          : 'Terus pantau volume perdagangan harian emiten inti secara berkala.',
      ],
    },
  };
}

// ============================================================================
// F. TAX-AWARE WEALTH ANALYSIS (STRICTLY INDONESIA IDX + USER LEDGER)
// ============================================================================

export interface TaxAwareWealthResult {
  jurisdictionLabel: string;
  grossDividendRecordedIdr: number;
  dividendTaxRecordedIdr: number;
  netDividendRecordedIdr: number;
  effectiveDividendTaxRatePct: number | null;
  configuredDividendTaxPct: number;
  grossSellProceedsRecordedIdr: number;
  sellTaxAndFeeRecordedIdr: number;
  estimatedIdxFinalSellTaxRecordedIdr: number;
  realizedPnlAfterFrictionIdr: number;
  standaloneTaxEntriesIdr: number;
  totalFeesRecordedIdr: number;
  totalTaxesRecordedIdr: number;
  preTaxAndFeeTotalReturnIdr: number;
  afterTaxAndFeeTotalReturnIdr: number;
  preTaxReturnPct: number | null;
  afterTaxReturnPct: number | null;
  taxAndFeeDragPctPoints: number | null;
  taxDragBps: number | null;
  estimatedUnrealizedExitFeeIdr: number;
  estimatedUnrealizedExitSellTaxIdr: number;
  netLiquidationEquityValueIdr: number;
  brief: InstitutionalBrief;
}

export function analyzeTaxAwareWealth(params: {
  transactions: LedgerTransaction[];
  summary: LedgerReconciliationResult | undefined;
  settings: UserSettingsData;
  costBasisMethod?: CostBasisMethod;
}): TaxAwareWealthResult {
  const { transactions, summary, settings, costBasisMethod } = params;

  let grossDividend = 0;
  let divTax = 0;
  let grossSell = 0;
  let sellFeesAndTaxes = 0;
  let standaloneTaxes = 0;
  let totalFees = 0;
  let totalTaxes = 0;

  for (const tx of transactions) {
    const fee = Math.max(0, tx.feeAmount || 0);
    const tax = Math.max(0, tx.taxAmount || 0);
    totalFees += fee;
    totalTaxes += tax;

    if (tx.txType === 'DIVIDEND') {
      const g = tx.units > 0 ? tx.units * tx.price : tx.price;
      grossDividend += g;
      divTax += tax;
    } else if (tx.txType === 'SELL') {
      const g = tx.units * tx.price;
      grossSell += g;
      sellFeesAndTaxes += fee + tax;
    } else if (tx.txType === 'TAX') {
      const amt = tx.units > 0 ? tx.units * tx.price : tx.price;
      standaloneTaxes += amt;
      totalTaxes += amt;
    } else if (tx.txType === 'FEE') {
      const amt = tx.units > 0 ? tx.units * tx.price : tx.price;
      totalFees += amt;
    }
  }

  const netDividend = Math.max(0, grossDividend - divTax);
  const effectiveDividendTaxRatePct =
    grossDividend > 0 ? Number(((divTax / grossDividend) * 100).toFixed(2)) : null;

  // IDX statutory final tax on stock sale = 0.1% of gross sell proceeds
  const idxFinalSellRate = 0.001;
  const estimatedIdxFinalSellTaxRecordedIdr = Math.round(grossSell * idxFinalSellRate);

  const afterTaxAndFeeTotalReturnIdr = summary?.totalReturnAmount ?? 0;
  const preTaxAndFeeTotalReturnIdr = afterTaxAndFeeTotalReturnIdr + totalFees + totalTaxes;
  const capitalBase = summary?.netExternalCashflow ?? 0;

  const afterTaxReturnPct = summary?.totalReturnPct ?? null;
  const preTaxReturnPct =
    capitalBase > 0 ? Number(((preTaxAndFeeTotalReturnIdr / capitalBase) * 100).toFixed(2)) : null;
  const taxAndFeeDragPctPoints =
    preTaxReturnPct !== null && afterTaxReturnPct !== null
      ? Number((preTaxReturnPct - afterTaxReturnPct).toFixed(2))
      : null;
  const taxDragBps =
    capitalBase > 0 ? Number(((totalTaxes / capitalBase) * 10000).toFixed(1)) : null;

  // Embedded liquidation cost on active equity positions using configured sellFeePct
  const equityVal = summary?.equityValue ?? 0;
  const sellFeeRate = Math.max(0, settings.defaultSellFeePct || 0.0025);
  const sellTaxComponent = sellFeeRate >= idxFinalSellRate ? idxFinalSellRate : 0;
  const sellBrokerComponent = Math.max(0, sellFeeRate - sellTaxComponent);

  const estimatedUnrealizedExitFeeIdr = Math.round(equityVal * sellBrokerComponent);
  const estimatedUnrealizedExitSellTaxIdr = Math.round(equityVal * sellTaxComponent);
  const netLiquidationEquityValueIdr = Math.max(
    0,
    Math.round(equityVal - estimatedUnrealizedExitFeeIdr - estimatedUnrealizedExitSellTaxIdr)
  );

  return {
    jurisdictionLabel: 'Pasar Modal Indonesia (BEI) — Sesuai Pengaturan & Ledger',
    grossDividendRecordedIdr: Math.round(grossDividend),
    dividendTaxRecordedIdr: Math.round(divTax),
    netDividendRecordedIdr: Math.round(netDividend),
    effectiveDividendTaxRatePct,
    configuredDividendTaxPct: Number(((settings.dividendTaxPct || 0.1) * 100).toFixed(1)),
    grossSellProceedsRecordedIdr: Math.round(grossSell),
    sellTaxAndFeeRecordedIdr: Math.round(sellFeesAndTaxes),
    estimatedIdxFinalSellTaxRecordedIdr,
    realizedPnlAfterFrictionIdr: Math.round(summary?.realizedPnl ?? 0),
    standaloneTaxEntriesIdr: Math.round(standaloneTaxes),
    totalFeesRecordedIdr: Math.round(totalFees),
    totalTaxesRecordedIdr: Math.round(totalTaxes),
    preTaxAndFeeTotalReturnIdr: Math.round(preTaxAndFeeTotalReturnIdr),
    afterTaxAndFeeTotalReturnIdr: Math.round(afterTaxAndFeeTotalReturnIdr),
    preTaxReturnPct,
    afterTaxReturnPct: afterTaxReturnPct !== null ? Number(afterTaxReturnPct.toFixed(2)) : null,
    taxAndFeeDragPctPoints,
    taxDragBps,
    estimatedUnrealizedExitFeeIdr,
    estimatedUnrealizedExitSellTaxIdr,
    netLiquidationEquityValueIdr,
    brief: {
      executiveInterpretation:
        capitalBase > 0
          ? `Total pajak tercatat pada ledger sebesar Rp ${Math.round(totalTaxes).toLocaleString('id-ID')} (${taxDragBps?.toFixed(1) ?? '0'} bps terhadap modal disetor) bersama biaya broker Rp ${Math.round(totalFees).toLocaleString('id-ID')}, memisahkan return bruto ${preTaxReturnPct?.toFixed(2) ?? '—'}% menjadi return bersih ${afterTaxReturnPct?.toFixed(2) ?? '—'}%.`
          : 'Belum ada modal disetor atau riwayat transaksi pajak yang tercatat pada ledger.',
      supportingEvidence: [
        `Pajak Dividen Tercatat: Rp ${Math.round(divTax).toLocaleString('id-ID')} dari bruto Rp ${Math.round(grossDividend).toLocaleString('id-ID')} (tarif efektif ${effectiveDividendTaxRatePct !== null ? `${effectiveDividendTaxRatePct.toFixed(1)}%` : '—'})`,
        `Estimasi PPh Final Penjualan Saham BEI (0.10% atas nilai jual tercatat Rp ${Math.round(grossSell).toLocaleString('id-ID')}): Rp ${estimatedIdxFinalSellTaxRecordedIdr.toLocaleString('id-ID')}`,
        `Total Fee & Pajak Tercatat: Rp ${Math.round(totalFees + totalTaxes).toLocaleString('id-ID')}`,
        `Estimasi Friksi Likuidasi Portofolio Saat Ini: Rp ${(estimatedUnrealizedExitFeeIdr + estimatedUnrealizedExitSellTaxIdr).toLocaleString('id-ID')} (Nilai Likuidasi Bersih Ekuitas: Rp ${netLiquidationEquityValueIdr.toLocaleString('id-ID')})`,
      ],
      methodology: `Rekonsiliasi langsung transaksi DIVIDEND, SELL, BUY, FEE, dan TAX pada ledger (${costBasisMethod ?? summary?.costBasisMethod ?? 'AVG_COST'}) dikombinasikan dengan tarif default pengaturan (${(sellFeeRate * 100).toFixed(2)}% jual, ${((settings.dividendTaxPct || 0.1) * 100).toFixed(1)}% pajak dividen).`,
      assumptions: [
        'Menggunakan kerangka pajak transaksi BEI yang tercatat di ledger & pengaturan akun (bukan tarif pajak yurisdiksi asing).',
        'Di BEI, transaksi jual saham dikenakan PPh Final 0.10% atas nilai bruto transaksi (umumnya sudah termasuk dalam komponen fee jual sekuritas), bukan pajak capital gain progresif.',
      ],
      riskImplications:
        'Frekuensi penjualan yang terlalu sering memicu PPh Final 0.10% dan komisi broker berulang setiap kali turnover terjadi, bahkan ketika posisi dijual dalam keadaan rugi.',
      dataLimitations: [
        'Tidak mengasumsikan pembebasan PPh Dividen (UU Cipta Kerja) secara otomatis karena aplikasi tidak melacak pelaporan SPT tahunan maupun bukti reinvestasi 3 tahun wajib pajak.',
        'Bukan merupakan nasihat perpajakan resmi; konsultasikan pelaporan SPT Tahunan dengan konsultan pajak terdaftar.',
      ],
      potentialActions: [
        'Pastikan setiap entri dividen dan jual di ledger mencatat nilai pajak aktual sesuai trade confirmation sekuritas.',
        'Evaluasi apakah rotasi saham jangka pendek memberikan alpha di atas biaya transaksi bolak-balik (~0.40% per round-trip).',
      ],
    },
  };
}

// ============================================================================
// G. INVESTMENT POLICY STATEMENT (IPS) FRAMEWORK & LIVE COMPLIANCE CHECK
// ============================================================================

export interface UserIpsProfile {
  investmentObjective: string;
  horizonYears: number;
  riskTolerance: 'KONSERVATIF' | 'MODERAT' | 'AGRESIF';
  targetEquityPct: number;
  targetCashPct: number;
  minCashPct: number;
  minRunwayMonths: number;
  maxSingleStockPct: number;
  maxSectorPct: number;
  maxVolatilityPct: number;
  permittedCategories: string;
  syariahOnly: boolean;
  rebalanceThresholdPct: number;
  reviewFrequency: 'BULANAN' | 'KUARTALAN' | 'SEMESTERAN';
  restrictionsNote: string;
  minDailyTradingValueIdr: number;
  updatedAt: string;
}

export function createDefaultUserIps(settings: UserSettingsData): UserIpsProfile {
  return {
    investmentObjective: 'Pertumbuhan modal jangka panjang di ekuitas BEI berkualitas dengan arus dividen bertumbuh.',
    horizonYears: 5,
    riskTolerance: 'MODERAT',
    targetEquityPct: 85,
    targetCashPct: 15,
    minCashPct: 5,
    minRunwayMonths: 6,
    maxSingleStockPct: settings.riskMaxSingleStockPct || 25,
    maxSectorPct: settings.riskMaxSectorPct || 40,
    maxVolatilityPct: settings.riskMaxVolatilityPct || 25,
    permittedCategories: 'Saham BEI Papan Utama & Pengembangan (LQ45 / IDX80 / Blue-Chip Likuid) + Kas RDN IDR',
    syariahOnly: false,
    rebalanceThresholdPct: 3,
    reviewFrequency: 'KUARTALAN',
    restrictionsNote: 'Dilarang short-selling dan margin leverage; hindari saham berlikuiditas sangat rendah.',
    minDailyTradingValueIdr: 5_000_000_000,
    updatedAt: new Date().toISOString(),
  };
}

export interface IpsComplianceItem {
  id: string;
  rule: string;
  targetPolicy: string;
  actualValue: string;
  status: 'PATUH' | 'MELANGGAR' | 'BELUM_TERUKUR';
  detail: string;
}

export interface IpsComplianceReport {
  items: IpsComplianceItem[];
  passedCount: number;
  breachedCount: number;
  unmeasuredCount: number;
  overallCompliant: boolean;
  brief: InstitutionalBrief;
}

export function evaluateIpsCompliance(params: {
  ips: UserIpsProfile;
  holdings: ReconciledHolding[];
  stocks: StockSummary[];
  cashBalance: number;
  totalValue: number;
  annualizedVolatilityPct: number | null;
  volatilityObservations: number;
  liquidRunwayMonths: number | null;
}): IpsComplianceReport {
  const {
    ips,
    holdings,
    stocks,
    cashBalance,
    totalValue,
    annualizedVolatilityPct,
    volatilityObservations,
    liquidRunwayMonths,
  } = params;

  const active = holdings.filter((h) => h.units > 0 && (h.marketValue ?? 0) > 0);
  const stockMap = new Map(stocks.map((s) => [s.symbol.toUpperCase(), s]));
  const items: IpsComplianceItem[] = [];

  const actualCashPct = totalValue > 0 ? (cashBalance / totalValue) * 100 : null;
  const actualEquityPct = totalValue > 0 ? ((totalValue - cashBalance) / totalValue) * 100 : null;

  // 1. Minimum RDN Cash Buffer
  items.push({
    id: 'ips-min-cash',
    rule: 'Cadangan Kas RDN Minimum',
    targetPolicy: `>= ${ips.minCashPct.toFixed(1)}% (Target ${ips.targetCashPct.toFixed(0)}%)`,
    actualValue: actualCashPct !== null ? `${actualCashPct.toFixed(1)}%` : '—',
    status: actualCashPct === null ? 'BELUM_TERUKUR' : actualCashPct >= ips.minCashPct ? 'PATUH' : 'MELANGGAR',
    detail:
      actualCashPct === null
        ? 'Total nilai portofolio belum tercatat.'
        : actualCashPct >= ips.minCashPct
          ? 'Penyangga kas RDN memenuhi batas minimum IPS.'
          : `Kas RDN berada di bawah kebijakan minimum ${ips.minCashPct.toFixed(1)}%.`,
  });

  // 2. Target Equity Allocation Band (+/- rebalanceThresholdPct)
  const eqDiff = actualEquityPct !== null ? Math.abs(actualEquityPct - ips.targetEquityPct) : null;
  items.push({
    id: 'ips-target-equity',
    rule: 'Kesesuaian Bobot Ekuitas vs Target IPS',
    targetPolicy: `${ips.targetEquityPct.toFixed(0)}% (±${ips.rebalanceThresholdPct.toFixed(1)}%)`,
    actualValue: actualEquityPct !== null ? `${actualEquityPct.toFixed(1)}%` : '—',
    status:
      eqDiff === null
        ? 'BELUM_TERUKUR'
        : eqDiff <= ips.rebalanceThresholdPct
          ? 'PATUH'
          : 'MELANGGAR',
    detail:
      eqDiff === null
        ? 'Data bobot ekuitas belum tersedia.'
        : eqDiff <= ips.rebalanceThresholdPct
          ? 'Eksposur ekuitas berada dalam pita toleransi rebalancing IPS.'
          : `Deviasi bobot ekuitas (${eqDiff.toFixed(1)}%) melampaui ambang rebalancing IPS.`,
  });

  // 3. Max Single Stock Concentration
  const maxStock = active.reduce((m, h) => Math.max(m, h.weightPct ?? 0), 0);
  items.push({
    id: 'ips-single-stock',
    rule: 'Batas Maksimum Saham Tunggal',
    targetPolicy: `<= ${ips.maxSingleStockPct.toFixed(1)}%`,
    actualValue: active.length > 0 ? `${maxStock.toFixed(1)}%` : '—',
    status: active.length === 0 ? 'BELUM_TERUKUR' : maxStock <= ips.maxSingleStockPct ? 'PATUH' : 'MELANGGAR',
    detail:
      active.length === 0
        ? 'Belum ada posisi saham aktif.'
        : maxStock <= ips.maxSingleStockPct
          ? 'Tidak ada emiten tunggal yang melebihi plafon IPS.'
          : `Posisi terbesar (${maxStock.toFixed(1)}%) melanggar batas maksimum IPS.`,
  });

  // 4. Max Sector Concentration
  const secTotals = new Map<string, number>();
  for (const h of active) {
    secTotals.set(h.sectorName, (secTotals.get(h.sectorName) ?? 0) + (h.weightPct ?? 0));
  }
  const maxSec = Math.max(0, ...Array.from(secTotals.values()));
  items.push({
    id: 'ips-sector',
    rule: 'Batas Maksimum Sektor Tunggal',
    targetPolicy: `<= ${ips.maxSectorPct.toFixed(1)}%`,
    actualValue: active.length > 0 ? `${maxSec.toFixed(1)}%` : '—',
    status: active.length === 0 ? 'BELUM_TERUKUR' : maxSec <= ips.maxSectorPct ? 'PATUH' : 'MELANGGAR',
    detail:
      active.length === 0
        ? 'Belum ada posisi saham aktif.'
        : maxSec <= ips.maxSectorPct
          ? 'Diversifikasi lintas sektor mematuhi plafon IPS.'
          : `Eksposur sektor dominan (${maxSec.toFixed(1)}%) melanggar batas IPS.`,
  });

  // 5. Volatility Cap
  const hasVol = volatilityObservations >= 20 && annualizedVolatilityPct !== null;
  items.push({
    id: 'ips-vol',
    rule: 'Plafon Volatilitas Tahunan Portofolio',
    targetPolicy: `<= ${ips.maxVolatilityPct.toFixed(1)}% p.a.`,
    actualValue: hasVol ? `${annualizedVolatilityPct.toFixed(1)}%` : '—',
    status: !hasVol ? 'BELUM_TERUKUR' : annualizedVolatilityPct <= ips.maxVolatilityPct ? 'PATUH' : 'MELANGGAR',
    detail: !hasVol
      ? 'Menunggu minimal 20 hari bursa observasi.'
      : annualizedVolatilityPct <= ips.maxVolatilityPct
        ? 'Volatilitas historis masih dalam toleransi IPS.'
        : 'Volatilitas portofolio melampaui anggaran risiko IPS.',
  });

  // 6. Syariah & Liquidity Restriction Check
  const nonSyariah = ips.syariahOnly
    ? active.filter((h) => stockMap.get(h.symbol.toUpperCase())?.isSyariah === false).map((h) => h.symbol)
    : [];
  const illiquidList = active
    .filter((h) => {
      const tv = stockMap.get(h.symbol.toUpperCase())?.tradingValue;
      return tv !== undefined && tv > 0 && tv < ips.minDailyTradingValueIdr;
    })
    .map((h) => h.symbol);

  const restrictionBreaches = [...nonSyariah, ...illiquidList];
  items.push({
    id: 'ips-restrictions',
    rule: 'Batasan Kategori & Likuiditas Minimum Emiten',
    targetPolicy: `${ips.syariahOnly ? 'Wajib Syariah · ' : ''}ADV >= Rp ${(ips.minDailyTradingValueIdr / 1e9).toFixed(1)} M/hari`,
    actualValue:
      active.length === 0
        ? '—'
        : restrictionBreaches.length === 0
          ? 'Semua Patuh'
          : `${restrictionBreaches.join(', ')}`,
    status:
      active.length === 0
        ? 'BELUM_TERUKUR'
        : restrictionBreaches.length === 0
          ? 'PATUH'
          : 'MELANGGAR',
    detail:
      restrictionBreaches.length === 0
        ? 'Seluruh kepemilikan memenuhi batasan kategori dan likuiditas harian minimum.'
        : `Terdapat emiten di luar ketentuan IPS: ${restrictionBreaches.join(', ')}.`,
  });

  // 7. Runway Liquidity Requirement
  items.push({
    id: 'ips-runway',
    rule: 'Kecukupan Runway Likuiditas Darurat',
    targetPolicy: `>= ${ips.minRunwayMonths} bulan kebutuhan kas`,
    actualValue: liquidRunwayMonths !== null ? `${liquidRunwayMonths.toFixed(1)} bln` : '—',
    status:
      liquidRunwayMonths === null
        ? 'BELUM_TERUKUR'
        : liquidRunwayMonths >= ips.minRunwayMonths
          ? 'PATUH'
          : 'MELANGGAR',
    detail:
      liquidRunwayMonths === null
        ? 'Tentukan kebutuhan kas bulanan pada modul Likuiditas untuk mengevaluasi runway IPS.'
        : liquidRunwayMonths >= ips.minRunwayMonths
          ? 'Aset likuid memenuhi target ketahanan bulan kebutuhan kas.'
          : 'Runway likuiditas saat ini masih di bawah mandat IPS.',
  });

  const passedCount = items.filter((i) => i.status === 'PATUH').length;
  const breachedCount = items.filter((i) => i.status === 'MELANGGAR').length;
  const unmeasuredCount = items.filter((i) => i.status === 'BELUM_TERUKUR').length;

  return {
    items,
    passedCount,
    breachedCount,
    unmeasuredCount,
    overallCompliant: breachedCount === 0 && passedCount > 0,
    brief: {
      executiveInterpretation:
        breachedCount === 0
          ? `Portofolio saat ini PATUH terhadap seluruh ${passedCount} parameter IPS yang terukur (jadwal tinjauan: ${ips.reviewFrequency}).`
          : `Terdeteksi ${breachedCount} deviasi terhadap Investment Policy Statement (IPS) yang Anda tetapkan, sementara ${passedCount} aturan lainnya terpenuhi.`,
      supportingEvidence: items
        .filter((i) => i.status !== 'BELUM_TERUKUR')
        .map((i) => `${i.rule}: Aktual ${i.actualValue} vs Kebijakan ${i.targetPolicy} [${i.status}]`),
      methodology:
        'Audit otomatis membandingkan struktur kepemilikan aktual, saldo kas RDN, volatilitas historis, dan profil likuiditas emiten BEI terhadap IPS yang didefinisikan pengguna.',
      assumptions: [
        'Seluruh target alokasi, toleransi risiko, dan larangan investasi dalam IPS ditentukan secara eksplisit oleh pengguna (bukan mandat otomatis sistem).',
        `Jadwal evaluasi berkala ditetapkan setiap ${ips.reviewFrequency.toLowerCase()}.`,
      ],
      riskImplications:
        breachedCount > 0
          ? 'Pelanggaran IPS yang dibiarkan berlarut-larut berpotensi menggeser profil risiko portofolio menjauh dari tujuan keuangan awal.'
          : 'Kepatuhan IPS membantu mencegah keputusan emosional saat pasar bergejolak.',
      dataLimitations: [
        'IPS disimpan pada browser lokal untuk portofolio aktif ini dan tidak tersinkronisasi ke server pihak ketiga.',
        'Aturan kualitatif pada catatan pembatasan diverifikasi secara manual oleh pemilik akun.',
      ],
      potentialActions: [
        breachedCount > 0
          ? 'Tinjau item berstatus MELANGGAR dan susun penyesuaian bertahap melalui Perencana Rebalancing.'
          : 'Lakukan review IPS minimal setiap pergantian kuartal atau saat terjadi perubahan kondisi keuangan pribadi.',
      ],
    },
  };
}
