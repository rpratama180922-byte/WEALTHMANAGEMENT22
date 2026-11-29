import React, { useState, useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  TrendingUp,
  ShieldAlert,
  Info,
  Target,
  BookOpen,
} from 'lucide-react';
import {
  Panel,
  SectionHeader,
  MetricStrip,
  SegmentedControl,
  EChartBox,
} from '../ui/TerminalPrimitives.tsx';
import { NominalInput } from '../ui/NominalInput.tsx';
import { MethodologyPopover } from '../ui/MethodologyPopover.tsx';
import { formatIDR, formatCompactIDR, formatPct, type RiskMetricsResult } from '../../lib/finance.ts';
import type { PortfolioRecord, StockSummary, UserSettingsData } from '../../context/TerminalContext.tsx';
import {
  analyzePortfolioCashFlowAndLiquidity,
  computeNominalVsRealReturn,
  evaluatePortfolioHealthDiagnostics,
  buildRiskIntelligenceProfile,
  generateWealthProjectionScenarios,
  generatePrioritizedPortfolioInsights,
  METRIC_METHODOLOGY_CATALOG,
  REGULATORY_DISCLOSURES,
  checkMarketUniverseCompleteness,
  type DiagnosticStatus,
} from '../../lib/wealthIntelligence.ts';
import { useTerminal } from '../../context/TerminalContext.tsx';

function StatusText({ status }: { status: DiagnosticStatus }) {
  if (status === 'OPTIMAL') {
    return (
      <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-[#0D946C] dark:text-[#1FD195]">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        Optimal
      </span>
    );
  }
  if (status === 'WATCH') {
    return (
      <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-[#D97706] dark:text-[#E5A93B]">
        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
        Pantau
      </span>
    );
  }
  if (status === 'ATTENTION') {
    return (
      <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-[#D63C49] dark:text-[#F05A66]">
        <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
        Perlu Tinjauan
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#475569] dark:text-[#8C95AA]">
      <Info className="w-3.5 h-3.5 shrink-0" />
      Data Belum Cukup
    </span>
  );
}

// 1. Executive Interpretation + Prioritized Insights + Nominal vs Real Return
export function ExecutiveIntelligencePanel({
  portfolio,
  risk,
  periodCagrPct,
  latestDate,
  isStaleData,
}: {
  portfolio: PortfolioRecord | null;
  risk: RiskMetricsResult;
  periodCagrPct: number | null;
  latestDate: string | null;
  isStaleData: boolean;
}) {
  const { settings } = useTerminal();
  const [inflationPct, setInflationPct] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('wt_inflation_assumption_pct');
      return saved ? Number(saved) : 2.8;
    } catch {
      return 2.8;
    }
  });

  const cashFlow = useMemo(
    () => analyzePortfolioCashFlowAndLiquidity(portfolio?.transactions ?? [], portfolio?.summary),
    [portfolio]
  );

  const diagnostics = useMemo(
    () =>
      evaluatePortfolioHealthDiagnostics({
        holdings: portfolio?.summary.holdings ?? [],
        cashFlow,
        risk,
        settings,
      }),
    [portfolio, cashFlow, risk, settings]
  );

  const insights = useMemo(
    () =>
      generatePrioritizedPortfolioInsights({
        portfolio,
        cashFlow,
        risk,
        settings,
        isStaleData,
        latestDate,
      }),
    [portfolio, cashFlow, risk, settings, isStaleData, latestDate]
  );

  const realTotalReturn = useMemo(
    () => computeNominalVsRealReturn(portfolio?.summary.totalReturnPct, inflationPct, 1),
    [portfolio?.summary.totalReturnPct, inflationPct]
  );

  const realCagr = useMemo(
    () => computeNominalVsRealReturn(periodCagrPct, inflationPct, 1),
    [periodCagrPct, inflationPct]
  );

  if (!portfolio) return null;

  return (
    <Panel testId="executive-intelligence-panel">
      <SectionHeader
        title="Intelijen Eksekutif, Return Riil & Prioritas Evaluasi"
        meta={[
          `Skor Kesehatan: ${diagnostics.overallScore !== null ? `${diagnostics.overallScore}/100 (${diagnostics.overallLabel})` : 'Data Belum Cukup'}`,
          `Kas RDN: ${cashFlow.cashRatioPct !== null ? `${cashFlow.cashRatioPct.toFixed(1)}%` : '—'}`,
          `Data: ${latestDate ?? '—'}`,
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label htmlFor="exec-inf-input" className="text-[11px] text-[#475569] dark:text-[#8C95AA]">
              Asumsi Inflasi (% p.a.):
            </label>
            <input
              id="exec-inf-input"
              type="number"
              step="0.1"
              min="0"
              max="20"
              value={inflationPct}
              onChange={(e) => {
                const v = Number(e.target.value);
                setInflationPct(v);
                try {
                  localStorage.setItem('wt_inflation_assumption_pct', String(v));
                } catch {
                  // ignore
                }
              }}
              className="wt-input !h-7 w-16 font-mono text-right"
            />
            <MethodologyPopover metricId="real_return" label="Rumus Fisher" />
          </div>
        }
      />

      {/* Nominal vs Real + Cash Flow & Friction Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-[#E2E7F0] dark:bg-[#232A3B] border-b border-[#E2E7F0] dark:border-[#232A3B]">
        <div className="p-3.5 bg-white dark:bg-[#141824]">
          <div className="text-[11px] text-[#475569] dark:text-[#8C95AA]">Return Nominal vs Riil (1Y Inflasi)</div>
          <div className="font-mono tabular-nums text-sm font-semibold mt-1 text-[#0F172A] dark:text-[#F1F5F9]">
            {formatPct(realTotalReturn.nominalReturnPct)}{' '}
            <span className="text-[#475569] dark:text-[#8C95AA] font-normal">→</span>{' '}
            <span
              className={
                (realTotalReturn.realReturnPct ?? 0) >= 0
                  ? 'text-[#0D946C] dark:text-[#1FD195]'
                  : 'text-[#D63C49] dark:text-[#F05A66]'
              }
            >
              {formatPct(realTotalReturn.realReturnPct)}
            </span>
          </div>
          <div className="font-mono tabular-nums text-[10px] text-[#475569] dark:text-[#8C95AA] mt-0.5">
            CAGR Riil: {realCagr.realReturnPct !== null ? formatPct(realCagr.realReturnPct) : '—'} (Asumsi inflasi {inflationPct.toFixed(1)}%)
          </div>
        </div>

        <div className="p-3.5 bg-white dark:bg-[#141824]">
          <div className="text-[11px] text-[#475569] dark:text-[#8C95AA]">Arus Kas Modal Bersih RDN</div>
          <div className="font-mono tabular-nums text-sm font-semibold mt-1 text-[#0F172A] dark:text-[#F1F5F9]">
            {formatCompactIDR(cashFlow.netExternalCashflow)}
          </div>
          <div className="font-mono tabular-nums text-[10px] text-[#475569] dark:text-[#8C95AA] mt-0.5">
            Setor {formatCompactIDR(cashFlow.totalDeposits)} · Tarik {formatCompactIDR(cashFlow.totalWithdrawals)}
          </div>
        </div>

        <div className="p-3.5 bg-white dark:bg-[#141824]">
          <div className="text-[11px] text-[#475569] dark:text-[#8C95AA]">Friksi Fee Broker & Pajak</div>
          <div className="font-mono tabular-nums text-sm font-semibold mt-1 text-[#0F172A] dark:text-[#F1F5F9]">
            {formatIDR(cashFlow.totalFeesAndTaxes)}
          </div>
          <div className="font-mono tabular-nums text-[10px] text-[#475569] dark:text-[#8C95AA] mt-0.5">
            Drag Modal: {cashFlow.feeDragOfCapitalPct !== null ? `${cashFlow.feeDragOfCapitalPct.toFixed(2)}%` : '—'}
          </div>
        </div>

        <div className="p-3.5 bg-white dark:bg-[#141824]">
          <div className="text-[11px] text-[#475569] dark:text-[#8C95AA]">Rasio Likuiditas & Indeks Sehat</div>
          <div className="font-mono tabular-nums text-sm font-semibold mt-1 text-[#0F172A] dark:text-[#F1F5F9]">
            {cashFlow.cashRatioPct !== null ? `${cashFlow.cashRatioPct.toFixed(1)}% Kas` : '—'} ·{' '}
            {diagnostics.overallScore !== null ? `${diagnostics.overallScore}/100` : '—'}
          </div>
          <div className="text-[10px] text-[#475569] dark:text-[#8C95AA] mt-0.5">
            <Link to="/portfolio" className="text-[#4F5FEF] dark:text-[#8D9BFF] hover:underline">
              Buka Diagnostik & Proyeksi Kekayaan →
            </Link>
          </div>
        </div>
      </div>

      {/* Prioritized Insights Feed */}
      <div className="divide-y divide-[#E2E7F0] dark:divide-[#232A3B] text-xs">
        {insights.length === 0 ? (
          <div className="px-4 py-3 text-[#475569] dark:text-[#8C95AA]">
            Belum ada catatan transaksi atau kepemilikan aktif untuk dievaluasi.
          </div>
        ) : (
          insights.map((ins) => (
            <div key={ins.id} className="px-4 py-3 flex flex-col sm:flex-row sm:items-start justify-between gap-2">
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span
                    className={`font-mono text-[10px] font-semibold uppercase ${
                      ins.priority === 'TINGGI'
                        ? 'text-[#D63C49] dark:text-[#F05A66]'
                        : ins.priority === 'SEDANG'
                          ? 'text-[#D97706] dark:text-[#E5A93B]'
                          : 'text-[#0D946C] dark:text-[#1FD195]'
                    }`}
                  >
                    [{ins.priority} · {ins.category}]
                  </span>
                  <span className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">{ins.title}</span>
                </div>
                <p className="text-[#475569] dark:text-[#8C95AA] leading-relaxed">
                  {ins.observation} <span className="font-mono text-[11px] text-[#0F172A] dark:text-[#F1F5F9]">({ins.evidence})</span>
                </p>
                <div className="text-[11px] text-[#475569] dark:text-[#8C95AA]">
                  <strong className="text-[#0F172A] dark:text-[#F1F5F9]">Langkah Evaluasi:</strong> {ins.nextStep}
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      <div className="px-4 py-2 bg-[#F1F4F9] dark:bg-[#10131C] border-t border-[#E2E7F0] dark:border-[#232A3B] text-[10px] text-[#475569] dark:text-[#8C95AA]">
        Cakupan data: hanya transaksi & kepemilikan BEI di aplikasi (gaji/beban rumah tangga & utang eksternal tidak dimodelkan). Bersifat informatif, bukan nasihat investasi berizin OJK.
      </div>
    </Panel>
  );
}

// 2. Portfolio Cash-Flow & Capital Waterfall Panel (for TransactionsPage)
export function PortfolioCashFlowPanel({ portfolio }: { portfolio: PortfolioRecord | null }) {
  const { theme } = useTerminal();
  const isDark = theme === 'dark';

  const cashFlow = useMemo(
    () => analyzePortfolioCashFlowAndLiquidity(portfolio?.transactions ?? [], portfolio?.summary),
    [portfolio]
  );

  const chartOption = useMemo(() => {
    const gridColor = isDark ? '#1E2538' : '#EBF0F5';
    return {
      tooltip: { trigger: 'axis' },
      legend: { data: ['Setoran Modal', 'Penarikan', 'Dividen & Bunga', 'Biaya & Pajak'], top: 0 },
      grid: { left: 56, right: 20, top: 32, bottom: 28 },
      xAxis: { type: 'category', data: cashFlow.monthlySeries.map((m) => m.month) },
      yAxis: { type: 'value', splitLine: { lineStyle: { color: gridColor } } },
      series: [
        {
          name: 'Setoran Modal',
          type: 'bar',
          data: cashFlow.monthlySeries.map((m) => Math.round(m.deposits)),
          itemStyle: { color: '#6C7CFF' },
        },
        {
          name: 'Penarikan',
          type: 'bar',
          data: cashFlow.monthlySeries.map((m) => -Math.round(m.withdrawals)),
          itemStyle: { color: '#F05A66' },
        },
        {
          name: 'Dividen & Bunga',
          type: 'bar',
          data: cashFlow.monthlySeries.map((m) => Math.round(m.dividendsAndInterest)),
          itemStyle: { color: '#1FD195' },
        },
        {
          name: 'Biaya & Pajak',
          type: 'line',
          data: cashFlow.monthlySeries.map((m) => Math.round(m.feesAndTaxes)),
          lineStyle: { color: '#E5A93B', width: 2 },
        },
      ],
    };
  }, [cashFlow.monthlySeries, isDark]);

  if (!portfolio) return null;

  return (
    <div className="space-y-4">
      <MetricStrip
        testId="cashflow-kpi-strip"
        columns={6}
        items={[
          { label: 'Total Setoran RDN', value: formatIDR(cashFlow.totalDeposits), tone: 'positive' },
          { label: 'Total Penarikan', value: formatIDR(cashFlow.totalWithdrawals) },
          { label: 'Modal Disetor Bersih', value: formatIDR(cashFlow.netExternalCashflow) },
          {
            label: 'Dividen & Bunga Bersih',
            value: formatIDR(cashFlow.passiveIncomeTotal),
            tone: cashFlow.passiveIncomeTotal > 0 ? 'positive' : 'neutral',
          },
          {
            label: 'Total Fee & Pajak',
            value: formatIDR(cashFlow.totalFeesAndTaxes),
            subValue:
              cashFlow.feeDragOfCapitalPct !== null
                ? `Drag: ${cashFlow.feeDragOfCapitalPct.toFixed(2)}% modal`
                : undefined,
          },
          {
            label: 'Saldo Kas / Likuiditas',
            value: formatIDR(cashFlow.cashBalance),
            subValue: cashFlow.cashRatioPct !== null ? `${cashFlow.cashRatioPct.toFixed(1)}% portofolio` : undefined,
          },
        ]}
      />

      {cashFlow.monthlySeries.length > 0 && (
        <Panel>
          <SectionHeader
            title="Dinamika Arus Kas RDN & Biaya Bulanan"
            meta={[
              `${cashFlow.monthlySeries.length} Bulan Tercatat`,
              `Total Beli ${formatCompactIDR(cashFlow.totalBuyVolume)} · Jual ${formatCompactIDR(cashFlow.totalSellVolume)}`,
            ]}
          />
          <div className="p-3">
            <EChartBox option={chartOption} height={240} testId="cashflow-monthly-chart" />
          </div>
          <div className="px-4 py-2 border-t border-[#E2E7F0] dark:border-[#232A3B] text-[11px] text-[#475569] dark:text-[#8C95AA]">
            Catatan: Arus kas di atas merefleksikan aktivitas dana investasi pada buku besar RDN portofolio ini (tidak mencakup penghasilan gaji atau pengeluaran konsumsi di luar aplikasi).
          </div>
        </Panel>
      )}
    </div>
  );
}

// 3. Portfolio Health Diagnostics Panel
export function PortfolioHealthDiagnosticsPanel({
  portfolio,
  risk,
  settings,
}: {
  portfolio: PortfolioRecord | null;
  risk: RiskMetricsResult;
  settings: UserSettingsData;
}) {
  const cashFlow = useMemo(
    () => analyzePortfolioCashFlowAndLiquidity(portfolio?.transactions ?? [], portfolio?.summary),
    [portfolio]
  );

  const diag = useMemo(
    () =>
      evaluatePortfolioHealthDiagnostics({
        holdings: portfolio?.summary.holdings ?? [],
        cashFlow,
        risk,
        settings,
      }),
    [portfolio, cashFlow, risk, settings]
  );

  if (!portfolio) return null;

  return (
    <Panel testId="portfolio-health-diagnostics">
      <SectionHeader
        title="Diagnostik Kesehatan & Struktur Portofolio"
        meta={[
          `Skor Terukur: ${diag.overallScore !== null ? `${diag.overallScore} / 100` : '—'}`,
          diag.overallLabel,
          `Cakupan Bobot Data: ${diag.measuredWeightCoveragePct}%`,
        ]}
        actions={<MethodologyPopover metricId="hhi" label="Metodologi Skor" />}
      />

      <div className="divide-y divide-[#E2E7F0] dark:divide-[#232A3B] text-xs">
        {diag.items.map((item) => (
          <div key={item.id} className="px-4 py-3.5 space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-heading font-semibold text-[#0F172A] dark:text-[#F1F5F9]">{item.title}</span>
                <span className="text-[11px] font-mono text-[#475569] dark:text-[#8C95AA]">
                  Bobot {item.weightPct}%
                </span>
              </div>
              <div className="flex items-center gap-3">
                <span className="font-mono tabular-nums font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                  {item.currentValueFormatted}
                </span>
                <StatusText status={item.status} />
              </div>
            </div>

            <p className="text-[#475569] dark:text-[#8C95AA]">{item.definition}</p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-[11px] pt-1">
              <div className="text-[#475569] dark:text-[#8C95AA]">
                <strong className="text-[#0F172A] dark:text-[#F1F5F9]">Rumus:</strong>{' '}
                <span className="font-mono">{item.formula}</span>
              </div>
              <div className="text-[#475569] dark:text-[#8C95AA]">
                <strong className="text-[#0F172A] dark:text-[#F1F5F9]">Acuan:</strong> {item.benchmarkGuideline}
              </div>
            </div>

            <div className="text-[11px] text-[#0F172A] dark:text-[#F1F5F9]">
              <strong>Pertimbangan:</strong> {item.consideration}
            </div>
            <div className="text-[10px] text-[#475569] dark:text-[#8C95AA]">
              Keterbatasan: {item.limitations}
            </div>
          </div>
        ))}
      </div>

      <div className="px-4 py-2.5 bg-[#F1F4F9] dark:bg-[#10131C] border-t border-[#E2E7F0] dark:border-[#232A3B] text-[11px] text-[#475569] dark:text-[#8C95AA]">
        {diag.methodologyNote}
      </div>
    </Panel>
  );
}

// 4. Interactive Wealth Projection & Goal Roadmap Lab
export function WealthProjectionLab({
  portfolio,
  historicalVolatilityPct,
}: {
  portfolio: PortfolioRecord | null;
  historicalVolatilityPct?: number;
}) {
  const { theme } = useTerminal();
  const isDark = theme === 'dark';
  const currentTotal = portfolio?.summary.totalValue ?? 100_000_000;

  const [initialWealth, setInitialWealth] = useState<number>(() => Math.round(currentTotal));
  const [monthlyContrib, setMonthlyContrib] = useState<number>(3_000_000);
  const [horizonYears, setHorizonYears] = useState<number>(10);
  const [expectedReturnPct, setExpectedReturnPct] = useState<number>(10);
  const [volatilityPct, setVolatilityPct] = useState<number>(() =>
    historicalVolatilityPct && historicalVolatilityPct > 2 ? Number(historicalVolatilityPct.toFixed(1)) : 16
  );
  const [inflationPct, setInflationPct] = useState<number>(2.8);
  const [feeDragPct, setFeeDragPct] = useState<number>(0.25);
  const [goalAmount, setGoalAmount] = useState<number>(() => Math.max(500_000_000, Math.round(currentTotal * 3)));
  const [valueMode, setValueMode] = useState<'nominal' | 'real'>('nominal');

  const result = useMemo(
    () =>
      generateWealthProjectionScenarios({
        initialWealth,
        monthlyContribution: monthlyContrib,
        horizonYears,
        expectedAnnualReturnPct: expectedReturnPct,
        annualVolatilityPct: volatilityPct,
        annualInflationPct: inflationPct,
        annualFeeDragPct: feeDragPct,
        targetWealthGoal: goalAmount > 0 ? goalAmount : null,
      }),
    [initialWealth, monthlyContrib, horizonYears, expectedReturnPct, volatilityPct, inflationPct, feeDragPct, goalAmount]
  );

  const chartOption = useMemo(() => {
    const gridColor = isDark ? '#1E2538' : '#EBF0F5';
    const isReal = valueMode === 'real';
    return {
      tooltip: { trigger: 'axis' },
      legend: {
        data: ['Optimis', 'Moderat (Base)', 'Konservatif', 'Total Modal Disetor', 'Band P10–P90'],
        top: 0,
      },
      grid: { left: 68, right: 20, top: 34, bottom: 28 },
      xAxis: { type: 'category', data: result.points.map((p) => `Th ${p.year}`) },
      yAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: gridColor } },
        axisLabel: {
          formatter: (val: number) => formatCompactIDR(val),
        },
      },
      series: [
        {
          name: 'Optimis',
          type: 'line',
          data: result.points.map((p) => (isReal ? p.optimisticReal : p.optimisticNominal)),
          showSymbol: false,
          lineStyle: { color: '#1FD195', width: 2 },
        },
        {
          name: 'Moderat (Base)',
          type: 'line',
          data: result.points.map((p) => (isReal ? p.baseReal : p.baseNominal)),
          showSymbol: false,
          lineStyle: { color: '#6C7CFF', width: 2.5 },
        },
        {
          name: 'Konservatif',
          type: 'line',
          data: result.points.map((p) => (isReal ? p.conservativeReal : p.conservativeNominal)),
          showSymbol: false,
          lineStyle: { color: '#E5A93B', width: 2 },
        },
        {
          name: 'Total Modal Disetor',
          type: 'line',
          data: result.points.map((p) => p.contributedTotal),
          showSymbol: false,
          lineStyle: { color: isDark ? '#8C95AA' : '#64748B', width: 1.5, type: 'dashed' },
        },
        {
          name: 'Band P10–P90',
          type: 'line',
          data: result.points.map((p) => (isReal ? p.p90Real : p.p90Nominal)),
          showSymbol: false,
          lineStyle: { color: 'rgba(57, 120, 232, 0.35)', width: 1, type: 'dotted' },
        },
        {
          name: 'P10 Bawah',
          type: 'line',
          data: result.points.map((p) => (isReal ? p.p10Real : p.p10Nominal)),
          showSymbol: false,
          lineStyle: { color: 'rgba(225, 91, 100, 0.45)', width: 1, type: 'dotted' },
        },
      ],
    };
  }, [result.points, valueMode, isDark]);

  const finalBase = valueMode === 'real' ? result.finalPoint.baseReal : result.finalPoint.baseNominal;
  const finalOpt = valueMode === 'real' ? result.finalPoint.optimisticReal : result.finalPoint.optimisticNominal;
  const finalCons = valueMode === 'real' ? result.finalPoint.conservativeReal : result.finalPoint.conservativeNominal;
  const goalYear = valueMode === 'real' ? result.goalYearBaseReal : result.goalYearBaseNominal;
  const progressPct = goalAmount > 0 ? Math.min(100, (currentTotal / goalAmount) * 100) : 0;

  return (
    <Panel testId="wealth-projection-lab">
      <SectionHeader
        title="Proyeksi Kekayaan, Skenario & Roadmap Target Dana"
        meta={[
          `Horizon ${horizonYears} Tahun`,
          `Return Net Base ${result.baseRatePct.toFixed(2)}% p.a.`,
          valueMode === 'real' ? `Daya Beli Riil (Inflasi ${inflationPct}%)` : 'Nilai Nominal IDR',
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setInitialWealth(Math.round(currentTotal))}
              className="wt-btn-secondary !h-7 !px-2.5 !text-[11px]"
            >
              Pakai Nilai Portofolio Saat Ini ({formatCompactIDR(currentTotal)})
            </button>
            <SegmentedControl
              value={valueMode}
              onChange={setValueMode}
              ariaLabel="Mode Nilai Proyeksi"
              options={[
                { value: 'nominal', label: 'Nominal (IDR)' },
                { value: 'real', label: 'Riil (Inflasi)' },
              ]}
            />
          </div>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 divide-y lg:divide-y-0 lg:divide-x divide-[#E2E7F0] dark:divide-[#232A3B]">
        {/* Interactive Assumption Controls */}
        <div className="p-4 space-y-3 text-xs">
          <div className="font-semibold text-[#0F172A] dark:text-[#F1F5F9] flex items-center gap-1.5">
            <Target className="w-3.5 h-3.5 text-[#6C7CFF]" />
            <span>Parameter Asumsi Simulasi (Editable)</span>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label htmlFor="wp-init" className="block text-[11px] text-[#475569] dark:text-[#8C95AA] mb-1">
                Modal Awal (IDR)
              </label>
              <NominalInput
                id="wp-init"
                min={0}
                value={initialWealth}
                onValueChange={(num) => setInitialWealth(num ?? 0)}
                className="wt-input w-full font-mono"
              />
            </div>
            <div>
              <label htmlFor="wp-monthly" className="block text-[11px] text-[#475569] dark:text-[#8C95AA] mb-1">
                Setoran Bulanan (IDR)
              </label>
              <NominalInput
                id="wp-monthly"
                min={0}
                value={monthlyContrib}
                onValueChange={(num) => setMonthlyContrib(num ?? 0)}
                className="wt-input w-full font-mono"
              />
            </div>
            <div>
              <label htmlFor="wp-horizon" className="block text-[11px] text-[#475569] dark:text-[#8C95AA] mb-1">
                Horizon (Tahun)
              </label>
              <input
                id="wp-horizon"
                type="number"
                min="1"
                max="35"
                value={horizonYears}
                onChange={(e) => setHorizonYears(Number(e.target.value))}
                className="wt-input w-full font-mono"
              />
            </div>
            <div>
              <label htmlFor="wp-goal" className="block text-[11px] text-[#475569] dark:text-[#8C95AA] mb-1">
                Target Kekayaan (IDR)
              </label>
              <NominalInput
                id="wp-goal"
                min={0}
                value={goalAmount}
                onValueChange={(num) => setGoalAmount(num ?? 0)}
                className="wt-input w-full font-mono"
              />
            </div>
            <div>
              <label htmlFor="wp-ret" className="block text-[11px] text-[#475569] dark:text-[#8C95AA] mb-1">
                Asumsi Return Gross (% p.a.)
              </label>
              <input
                id="wp-ret"
                type="number"
                step="0.5"
                min="-5"
                max="30"
                value={expectedReturnPct}
                onChange={(e) => setExpectedReturnPct(Number(e.target.value))}
                className="wt-input w-full font-mono"
              />
            </div>
            <div>
              <label htmlFor="wp-vol" className="block text-[11px] text-[#475569] dark:text-[#8C95AA] mb-1">
                Volatilitas Asumsi (% p.a.)
              </label>
              <input
                id="wp-vol"
                type="number"
                step="0.5"
                min="1"
                max="50"
                value={volatilityPct}
                onChange={(e) => setVolatilityPct(Number(e.target.value))}
                className="wt-input w-full font-mono"
              />
            </div>
            <div>
              <label htmlFor="wp-inf" className="block text-[11px] text-[#475569] dark:text-[#8C95AA] mb-1">
                Inflasi Tahunan (%)
              </label>
              <input
                id="wp-inf"
                type="number"
                step="0.1"
                min="0"
                max="15"
                value={inflationPct}
                onChange={(e) => setInflationPct(Number(e.target.value))}
                className="wt-input w-full font-mono"
              />
            </div>
            <div>
              <label htmlFor="wp-fee" className="block text-[11px] text-[#475569] dark:text-[#8C95AA] mb-1">
                Friksi Biaya (% p.a.)
              </label>
              <input
                id="wp-fee"
                type="number"
                step="0.05"
                min="0"
                max="5"
                value={feeDragPct}
                onChange={(e) => setFeeDragPct(Number(e.target.value))}
                className="wt-input w-full font-mono"
              />
            </div>
          </div>

          {goalAmount > 0 && (
            <div className="pt-2 border-t border-[#E2E7F0] dark:border-[#232A3B] space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-[#475569] dark:text-[#8C95AA]">Progres Target Saat Ini</span>
                <span className="font-mono tabular-nums font-semibold">{progressPct.toFixed(1)}%</span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-[#E2E7F0] dark:bg-[#232A3B] overflow-hidden">
                <div className="h-full bg-[#6C7CFF]" style={{ width: `${progressPct}%` }} />
              </div>
              <div className="text-[11px] text-[#475569] dark:text-[#8C95AA]">
                {goalYear !== null
                  ? `Estimasi tercapai pada Tahun ke-${goalYear} (skenario Base ${valueMode}).`
                  : `Belum tercapai dalam ${horizonYears} tahun dengan skenario saat ini.`}
              </div>
              {result.requiredMonthlyContributionForGoalNominal !== null && (
                <div className="text-[11px] text-[#0F172A] dark:text-[#F1F5F9]">
                  Setoran bulanan teoritis agar target nominal tercapai di Tahun ke-{horizonYears}:{' '}
                  <strong className="font-mono tabular-nums">
                    {formatIDR(result.requiredMonthlyContributionForGoalNominal)}/bln
                  </strong>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Chart & Scenario Summary */}
        <div className="lg:col-span-2 p-4 space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-[#E2E7F0] dark:bg-[#232A3B] rounded-md overflow-hidden border border-[#E2E7F0] dark:border-[#232A3B]">
            <div className="p-2.5 bg-white dark:bg-[#141824]">
              <div className="text-[10px] text-[#475569] dark:text-[#8C95AA]">Total Pokok Disetor</div>
              <div className="font-mono tabular-nums text-xs font-semibold mt-0.5">
                {formatCompactIDR(result.finalPoint.contributedTotal)}
              </div>
            </div>
            <div className="p-2.5 bg-white dark:bg-[#141824]">
              <div className="text-[10px] text-[#475569] dark:text-[#8C95AA]">Konservatif ({result.conservativeRatePct}%)</div>
              <div className="font-mono tabular-nums text-xs font-semibold mt-0.5 text-[#D97706] dark:text-[#E5A93B]">
                {formatCompactIDR(finalCons)}
              </div>
            </div>
            <div className="p-2.5 bg-white dark:bg-[#141824]">
              <div className="text-[10px] text-[#475569] dark:text-[#8C95AA]">Base ({result.baseRatePct}%)</div>
              <div className="font-mono tabular-nums text-xs font-semibold mt-0.5 text-[#4F5FEF] dark:text-[#8D9BFF]">
                {formatCompactIDR(finalBase)}
              </div>
            </div>
            <div className="p-2.5 bg-white dark:bg-[#141824]">
              <div className="text-[10px] text-[#475569] dark:text-[#8C95AA]">Optimis ({result.optimisticRatePct}%)</div>
              <div className="font-mono tabular-nums text-xs font-semibold mt-0.5 text-[#0D946C] dark:text-[#1FD195]">
                {formatCompactIDR(finalOpt)}
              </div>
            </div>
          </div>

          <EChartBox option={chartOption} height={270} testId="wealth-projection-chart" />

          <div className="text-[10px] text-[#475569] dark:text-[#8C95AA] leading-relaxed">
            {result.disclaimer} Rentang P10–P90 menggunakan model log-normal analitik berbasis asumsi volatilitas {volatilityPct}% p.a. dan tidak memodelkan pendapatan/pengeluaran rumah tangga di luar portofolio.
          </div>
        </div>
      </div>
    </Panel>
  );
}

// 5. Multi-Dimensional Risk Intelligence Matrix (for RiskPage)
export function RiskIntelligenceMatrix({
  portfolio,
  stocks,
}: {
  portfolio: PortfolioRecord | null;
  stocks: StockSummary[];
}) {
  const holdings = useMemo(
    () => (portfolio?.summary.holdings ?? []).filter((h) => h.units > 0 && (h.weightPct ?? 0) > 0),
    [portfolio]
  );

  const profile = useMemo(() => buildRiskIntelligenceProfile(holdings, stocks), [holdings, stocks]);

  if (holdings.length === 0) return null;

  return (
    <Panel testId="risk-intelligence-matrix">
      <SectionHeader
        title="Intelijen Risiko Multi-Dimensi (Likuiditas BEI, Kredit & Sensitivitas Makro)"
        meta={[
          `Rata-rata Exit: ${
            profile.liquidity.weightedDaysToExit !== null
              ? `${profile.liquidity.weightedDaysToExit.toFixed(2)} hari`
              : '—'
          }`,
          `Posisi > 1 Hari Exit: ${profile.liquidity.illiquidPositionsCount}`,
        ]}
        actions={<MethodologyPopover metricId="liquidity_days" label="Metodologi Likuiditas" />}
      />

      <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-[#E2E7F0] dark:divide-[#232A3B] text-xs">
        <div className="p-4 space-y-2">
          <div className="font-semibold text-[#0F172A] dark:text-[#F1F5F9] flex items-center gap-1.5">
            <TrendingUp className="w-3.5 h-3.5 text-[#6C7CFF]" />
            <span>Risiko Likuiditas Pasar BEI</span>
          </div>
          <div className="font-mono tabular-nums text-base font-semibold">
            {profile.liquidity.weightedDaysToExit !== null
              ? `${profile.liquidity.weightedDaysToExit.toFixed(2)} Hari Bursa`
              : 'Data Volume Tidak Tersedia'}
          </div>
          <p className="text-[11px] text-[#475569] dark:text-[#8C95AA] leading-relaxed">
            {profile.liquidity.methodology}
          </p>
        </div>

        <div className="p-4 space-y-2">
          <div className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">Risiko Kredit & Neraca Emiten</div>
          <div className="font-mono tabular-nums text-base font-semibold">
            DER Tertimbang:{' '}
            {profile.creditAndBalanceSheet.weightedDer !== null
              ? `${profile.creditAndBalanceSheet.weightedDer.toFixed(2)}x`
              : '—'}{' '}
            · CR:{' '}
            {profile.creditAndBalanceSheet.weightedCurrentRatio !== null
              ? `${profile.creditAndBalanceSheet.weightedCurrentRatio.toFixed(2)}x`
              : '—'}
          </div>
          <p className="text-[11px] text-[#475569] dark:text-[#8C95AA] leading-relaxed">
            {profile.creditAndBalanceSheet.note} (Cakupan rasio: {profile.creditAndBalanceSheet.coveragePct.toFixed(0)}%).
          </p>
        </div>

        <div className="p-4 space-y-2">
          <div className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">Sensitivitas Suku Bunga, FX & Inflasi</div>
          <div className="grid grid-cols-2 gap-x-2 gap-y-1 font-mono tabular-nums text-[11px]">
            <span>Sensitif Suku Bunga:</span>
            <span className="text-right font-semibold">{profile.macroSensitivity.rateSensitiveWeightPct.toFixed(1)}%</span>
            <span>Penerima Manfaat USD:</span>
            <span className="text-right font-semibold">{profile.macroSensitivity.fxBeneficiaryWeightPct.toFixed(1)}%</span>
            <span>Defensif / Inflasi:</span>
            <span className="text-right font-semibold">{profile.macroSensitivity.defensiveInflationWeightPct.toFixed(1)}%</span>
            <span>Siklikal Domestik:</span>
            <span className="text-right font-semibold">{profile.macroSensitivity.cyclicalDomesticWeightPct.toFixed(1)}%</span>
          </div>
          <p className="text-[11px] text-[#475569] dark:text-[#8C95AA] leading-relaxed">
            {profile.macroSensitivity.summary}
          </p>
        </div>
      </div>

      {/* Per-holding liquidity table */}
      <div className="overflow-x-auto border-t border-[#E2E7F0] dark:border-[#232A3B]">
        <table className="w-full text-xs">
          <thead>
            <tr className="wt-table-head">
              <th className="text-left px-4 py-2 font-medium">Emiten</th>
              <th className="text-left px-3 py-2 font-medium">Sektor</th>
              <th className="text-right px-3 py-2 font-medium">Nilai Posisi</th>
              <th className="text-right px-3 py-2 font-medium">Nilai Transaksi Harian BEI</th>
              <th className="text-right px-3 py-2 font-medium">Est. Hari Exit (10% ADV)</th>
              <th className="text-right px-4 py-2 font-medium">Profil Likuiditas</th>
            </tr>
          </thead>
          <tbody>
            {profile.liquidity.holdings.map((row) => (
              <tr key={row.symbol} className="wt-table-row">
                <td className="px-4 py-2 font-mono font-semibold text-[#4F5FEF] dark:text-[#8D9BFF]">
                  <Link to={`/stocks/${row.symbol}`} className="hover:underline">
                    {row.symbol}
                  </Link>
                </td>
                <td className="px-3 py-2 text-[#475569] dark:text-[#8C95AA]">{row.sectorName}</td>
                <td className="px-3 py-2 text-right font-mono tabular-nums">{formatIDR(row.marketValue)}</td>
                <td className="px-3 py-2 text-right font-mono tabular-nums">
                  {row.dailyTradingValue !== null ? formatCompactIDR(row.dailyTradingValue) : '—'}
                </td>
                <td className="px-3 py-2 text-right font-mono tabular-nums">
                  {row.daysToExit10PctAdv !== null ? `${row.daysToExit10PctAdv.toFixed(3)} hari` : '—'}
                </td>
                <td
                  className={`px-4 py-2 text-right font-mono font-semibold ${
                    row.tier === 'SANGAT_LIKUID' || row.tier === 'LIKUID'
                      ? 'text-[#0D946C] dark:text-[#1FD195]'
                      : row.tier === 'KURANG_LIKUID'
                        ? 'text-[#D97706] dark:text-[#E5A93B]'
                        : 'text-[#475569] dark:text-[#8C95AA]'
                  }`}
                >
                  {row.tier.replaceAll('_', ' ')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

// 6. Methodology, Data Transparency & Regulatory Disclosures Center (for DataCenterPage / SettingsPage)
export function MethodologyTransparencyPanel({ stocks }: { stocks: StockSummary[] }) {
  const [catFilter, setCatFilter] = useState<'ALL' | 'KINERJA' | 'RISIKO' | 'LIKUIDITAS' | 'DIAGNOSTIK'>('ALL');
  const completeness = useMemo(() => checkMarketUniverseCompleteness(stocks), [stocks]);

  const filteredDocs = useMemo(
    () => METRIC_METHODOLOGY_CATALOG.filter((m) => catFilter === 'ALL' || m.category === catFilter),
    [catFilter]
  );

  return (
    <div className="space-y-4">
      <Panel testId="data-completeness-panel">
        <SectionHeader
          title="Transparansi Kelengkapan Data Pasar Modal (Audit Otomatis)"
          meta={[`${completeness.totalStocks} Emiten BEI`, 'Mata Uang Dasar: IDR']}
        />
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-[#E2E7F0] dark:bg-[#232A3B]">
          <div className="p-3.5 bg-white dark:bg-[#141824]">
            <div className="text-[11px] text-[#475569] dark:text-[#8C95AA]">Cakupan Harga Penutupan</div>
            <div className="font-mono tabular-nums text-sm font-semibold mt-1">
              {completeness.withPricesCount} / {completeness.totalStocks}
            </div>
          </div>
          <div className="p-3.5 bg-white dark:bg-[#141824]">
            <div className="text-[11px] text-[#475569] dark:text-[#8C95AA]">Cakupan Rasio Fundamental</div>
            <div className="font-mono tabular-nums text-sm font-semibold mt-1">
              {completeness.ratiosCoveragePct.toFixed(0)}% ({completeness.withRatiosCount} emiten)
            </div>
          </div>
          <div className="p-3.5 bg-white dark:bg-[#141824]">
            <div className="text-[11px] text-[#475569] dark:text-[#8C95AA]">Cakupan Kapitalisasi Pasar</div>
            <div className="font-mono tabular-nums text-sm font-semibold mt-1">
              {completeness.withMarketCapCount} / {completeness.totalStocks}
            </div>
          </div>
          <div className="p-3.5 bg-white dark:bg-[#141824]">
            <div className="text-[11px] text-[#475569] dark:text-[#8C95AA]">Cakupan Data Likuiditas Harian</div>
            <div className="font-mono tabular-nums text-sm font-semibold mt-1">
              {completeness.liquidityCoveragePct.toFixed(0)}% ({completeness.withTradingValueCount} emiten)
            </div>
          </div>
        </div>
      </Panel>

      <Panel testId="methodology-library-panel">
        <SectionHeader
          title="Pusat Metodologi Keuangan, Rumus & Edukasi Investor"
          meta={[`${filteredDocs.length} Definisi Metrik`]}
          actions={
            <SegmentedControl
              value={catFilter}
              onChange={setCatFilter}
              ariaLabel="Filter Kategori Metodologi"
              options={[
                { value: 'ALL', label: 'Semua' },
                { value: 'KINERJA', label: 'Kinerja' },
                { value: 'RISIKO', label: 'Risiko' },
                { value: 'LIKUIDITAS', label: 'Likuiditas' },
                { value: 'DIAGNOSTIK', label: 'Diagnostik' },
              ]}
            />
          }
        />
        <div className="divide-y divide-[#E2E7F0] dark:divide-[#232A3B] text-xs">
          {filteredDocs.map((doc) => (
            <div key={doc.id} className="px-4 py-3.5 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <BookOpen className="w-3.5 h-3.5 text-[#6C7CFF] shrink-0" />
                  <span className="font-heading font-semibold text-[#0F172A] dark:text-[#F1F5F9]">{doc.term}</span>
                  <span className="text-[11px] font-mono text-[#475569] dark:text-[#8C95AA]">
                    · {doc.englishTerm}
                  </span>
                </div>
                <span className="font-mono text-[10px] text-[#475569] dark:text-[#8C95AA]">{doc.category}</span>
              </div>
              <p className="text-[#0F172A] dark:text-[#F1F5F9] leading-relaxed">{doc.plainSummary}</p>
              <div className="px-2.5 py-1.5 rounded bg-[#F1F4F9] dark:bg-[#0B0D13] border border-[#E2E7F0] dark:border-[#232A3B] font-mono text-[11px] text-[#4F5FEF] dark:text-[#8D9BFF]">
                {doc.formula}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2 text-[11px] text-[#475569] dark:text-[#8C95AA]">
                <div>
                  <strong className="text-[#0F172A] dark:text-[#F1F5F9]">Input:</strong> {doc.inputs}
                </div>
                <div>
                  <strong className="text-[#0F172A] dark:text-[#F1F5F9]">Interpretasi:</strong> {doc.interpretationGuide}
                </div>
                <div>
                  <strong className="text-[#0F172A] dark:text-[#F1F5F9]">Keterbatasan:</strong> {doc.limitations}
                </div>
              </div>
            </div>
          ))}
        </div>
      </Panel>

      <Panel testId="regulatory-disclosures-panel">
        <SectionHeader title={REGULATORY_DISCLOSURES.title} />
        <div className="p-4 space-y-2.5 text-xs text-[#475569] dark:text-[#8C95AA] leading-relaxed">
          <p>
            <strong className="text-[#0F172A] dark:text-[#F1F5F9]">1. Status Non-Advisory & Kepatuhan OJK:</strong>{' '}
            {REGULATORY_DISCLOSURES.nonAdvisoryNotice}
          </p>
          <p>
            <strong className="text-[#0F172A] dark:text-[#F1F5F9]">2. Cakupan Data & Kejujuran Analitik:</strong>{' '}
            {REGULATORY_DISCLOSURES.dataScopeNotice}
          </p>
          <p>
            <strong className="text-[#0F172A] dark:text-[#F1F5F9]">3. Mata Uang & Konsistensi Pelaporan:</strong>{' '}
            {REGULATORY_DISCLOSURES.currencyNotice}
          </p>
          <p>
            <strong className="text-[#0F172A] dark:text-[#F1F5F9]">4. Asumsi Proyeksi & Valuasi:</strong>{' '}
            {REGULATORY_DISCLOSURES.projectionNotice}
          </p>
        </div>
      </Panel>
    </div>
  );
}
