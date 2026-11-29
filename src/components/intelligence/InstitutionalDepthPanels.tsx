import React, { useMemo, useState, useEffect } from 'react';
import {
  CheckCircle2,
  ShieldAlert,
  Info,
  RotateCcw,
  Save,
} from 'lucide-react';
import {
  Panel,
  SectionHeader,
  SegmentedControl,
  EChartBox,
  EmptyState,
} from '../ui/TerminalPrimitives.tsx';
import { NominalInput } from '../ui/NominalInput.tsx';
import { InstitutionalResearchCard } from './InstitutionalResearchCard.tsx';
import { formatIDR, formatCompactIDR, formatPct, type RiskMetricsResult } from '../../lib/finance.ts';
import type { AlignedPortfolioAnalysis, DashboardPeriodKey } from '../../lib/analytics.ts';
import type { PortfolioRecord, StockSummary, UserSettingsData } from '../../context/TerminalContext.tsx';
import {
  computePerformanceAttribution,
  runInstitutionalStressTests,
  computeFinancialIndependencePlan,
  evaluateLiquidityResilience,
  analyzeTaxAwareWealth,
  createDefaultUserIps,
  evaluateIpsCompliance,
  type SectorBenchmarkSnapshot,
  type UserIpsProfile,
} from '../../lib/institutionalAnalytics.ts';
import { useTerminal } from '../../context/TerminalContext.tsx';

// ============================================================================
// A. PERFORMANCE ATTRIBUTION PANEL (FOR DASHBOARD QUANT DESK)
// ============================================================================

export function PerformanceAttributionPanel({
  portfolio,
  stocks,
  alignedAnalysis,
  holdingPriceMap,
  sectorsData,
  period,
}: {
  portfolio: PortfolioRecord | null;
  stocks: StockSummary[];
  alignedAnalysis: AlignedPortfolioAnalysis;
  holdingPriceMap: Record<string, Array<{ date: string; close: number }>>;
  sectorsData: SectorBenchmarkSnapshot[];
  period: DashboardPeriodKey;
}) {
  const result = useMemo(
    () =>
      computePerformanceAttribution({
        holdings: portfolio?.summary.holdings ?? [],
        stocks,
        alignedAnalysis,
        holdingPriceMap,
        sectorsData,
        period,
        summary: portfolio?.summary,
      }),
    [portfolio, stocks, alignedAnalysis, holdingPriceMap, sectorsData, period]
  );

  if (!portfolio) return null;

  return (
    <Panel testId="performance-attribution-panel">
      <SectionHeader
        title="Atribusi Kinerja Institusional (Brinson-Fachler & Dekomposisi Return)"
        meta={[
          `Periode ${period}`,
          result.brinsonAvailable ? 'Brinson-Fachler Aktif' : 'Dekomposisi Total Return',
          'Mata Uang: 100% IDR',
        ]}
      />

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-px bg-[#E2E7F0] dark:bg-[#232A3B]">
        <div className="p-3 bg-white dark:bg-[#141824]">
          <div className="text-[11px] text-[#475569] dark:text-[#8C95AA]">Return Ekuitas ({period})</div>
          <div
            className={`font-mono tabular-nums text-sm font-semibold mt-1 ${
              (result.portfolioEquityReturnPct ?? 0) >= 0
                ? 'text-[#0D946C] dark:text-[#1FD195]'
                : 'text-[#D63C49] dark:text-[#F05A66]'
            }`}
          >
            {result.portfolioEquityReturnPct !== null ? formatPct(result.portfolioEquityReturnPct) : '—'}
          </div>
          <div className="text-[10px] font-mono tabular-nums text-[#475569] dark:text-[#8C95AA] mt-0.5">
            IHSG: {result.ihsgReturnPct !== null ? formatPct(result.ihsgReturnPct) : '—'}
          </div>
        </div>

        <div className="p-3 bg-white dark:bg-[#141824]">
          <div className="text-[11px] text-[#475569] dark:text-[#8C95AA]">Efek Alokasi Sektor</div>
          <div
            className={`font-mono tabular-nums text-sm font-semibold mt-1 ${
              (result.allocationEffectPct ?? 0) >= 0
                ? 'text-[#0D946C] dark:text-[#1FD195]'
                : 'text-[#D63C49] dark:text-[#F05A66]'
            }`}
          >
            {result.allocationEffectPct !== null ? formatPct(result.allocationEffectPct) : '—'}
          </div>
          <div className="text-[10px] text-[#475569] dark:text-[#8C95AA] mt-0.5">
            {result.brinsonAvailable ? 'Bobot Sektor vs BEI' : 'Periode 1D/1M/3M/1Y'}
          </div>
        </div>

        <div className="p-3 bg-white dark:bg-[#141824]">
          <div className="text-[11px] text-[#475569] dark:text-[#8C95AA]">Efek Seleksi Saham</div>
          <div
            className={`font-mono tabular-nums text-sm font-semibold mt-1 ${
              (result.selectionEffectPct ?? 0) >= 0
                ? 'text-[#0D946C] dark:text-[#1FD195]'
                : 'text-[#D63C49] dark:text-[#F05A66]'
            }`}
          >
            {result.selectionEffectPct !== null ? formatPct(result.selectionEffectPct) : '—'}
          </div>
          <div className="text-[10px] font-mono tabular-nums text-[#475569] dark:text-[#8C95AA] mt-0.5">
            Interaksi: {result.interactionEffectPct !== null ? formatPct(result.interactionEffectPct) : '—'}
          </div>
        </div>

        <div className="p-3 bg-white dark:bg-[#141824]">
          <div className="text-[11px] text-[#475569] dark:text-[#8C95AA]">Kontribusi Dividen & Bunga</div>
          <div className="font-mono tabular-nums text-sm font-semibold mt-1 text-[#0D946C] dark:text-[#1FD195]">
            {result.incomeContributionPct !== null ? formatPct(result.incomeContributionPct) : '—'}
          </div>
          <div className="text-[10px] text-[#475569] dark:text-[#8C95AA] mt-0.5">Ledger kumulatif</div>
        </div>

        <div className="p-3 bg-white dark:bg-[#141824]">
          <div className="text-[11px] text-[#475569] dark:text-[#8C95AA]">Friksi Fee & Pajak</div>
          <div className="font-mono tabular-nums text-sm font-semibold mt-1 text-[#D63C49] dark:text-[#F05A66]">
            {result.feeAndTaxDragPct !== null ? formatPct(result.feeAndTaxDragPct) : '—'}
          </div>
          <div className="text-[10px] text-[#475569] dark:text-[#8C95AA] mt-0.5">Drag atas modal bersih</div>
        </div>

        <div className="p-3 bg-white dark:bg-[#141824]">
          <div className="text-[11px] text-[#475569] dark:text-[#8C95AA]">Kontribusi Kurs (FX)</div>
          <div className="font-mono tabular-nums text-sm font-semibold mt-1 text-[#0F172A] dark:text-[#F1F5F9]">
            {result.currencyContributionPct.toFixed(2)}%
          </div>
          <div className="text-[10px] text-[#475569] dark:text-[#8C95AA] mt-0.5">
            Cash Drag: {result.cashAllocationDragPct !== null ? formatPct(result.cashAllocationDragPct) : '—'}
          </div>
        </div>
      </div>

      {result.brinsonAvailable && result.sectorBreakdown.length > 0 ? (
        <div className="overflow-x-auto border-t border-[#E2E7F0] dark:border-[#232A3B]">
          <table className="w-full text-xs">
            <thead>
              <tr className="wt-table-head">
                <th className="text-left px-4 py-2 font-medium">Sektor BEI</th>
                <th className="text-right px-3 py-2 font-medium">Bobot Portofolio</th>
                <th className="text-right px-3 py-2 font-medium">Bobot Benchmark</th>
                <th className="text-right px-3 py-2 font-medium">Return Portofolio</th>
                <th className="text-right px-3 py-2 font-medium">Return Sektor BEI</th>
                <th className="text-right px-3 py-2 font-medium">Alokasi</th>
                <th className="text-right px-3 py-2 font-medium">Seleksi</th>
                <th className="text-right px-4 py-2 font-medium">Total Aktif</th>
              </tr>
            </thead>
            <tbody>
              {result.sectorBreakdown.map((row) => (
                <tr key={row.sectorName} className="wt-table-row">
                  <td className="px-4 py-2 font-medium text-[#0F172A] dark:text-[#F1F5F9]">{row.sectorName}</td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums">{row.portfolioWeightPct.toFixed(1)}%</td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums">{row.benchmarkWeightPct.toFixed(1)}%</td>
                  <td
                    className={`px-3 py-2 text-right font-mono tabular-nums ${
                      row.portfolioReturnPct >= 0
                        ? 'text-[#0D946C] dark:text-[#1FD195]'
                        : 'text-[#D63C49] dark:text-[#F05A66]'
                    }`}
                  >
                    {formatPct(row.portfolioReturnPct)}
                  </td>
                  <td
                    className={`px-3 py-2 text-right font-mono tabular-nums ${
                      row.benchmarkReturnPct >= 0
                        ? 'text-[#0D946C] dark:text-[#1FD195]'
                        : 'text-[#D63C49] dark:text-[#F05A66]'
                    }`}
                  >
                    {formatPct(row.benchmarkReturnPct)}
                  </td>
                  <td
                    className={`px-3 py-2 text-right font-mono tabular-nums ${
                      row.allocationEffectPct >= 0
                        ? 'text-[#0D946C] dark:text-[#1FD195]'
                        : 'text-[#D63C49] dark:text-[#F05A66]'
                    }`}
                  >
                    {formatPct(row.allocationEffectPct)}
                  </td>
                  <td
                    className={`px-3 py-2 text-right font-mono tabular-nums ${
                      row.selectionEffectPct >= 0
                        ? 'text-[#0D946C] dark:text-[#1FD195]'
                        : 'text-[#D63C49] dark:text-[#F05A66]'
                    }`}
                  >
                    {formatPct(row.selectionEffectPct)}
                  </td>
                  <td
                    className={`px-4 py-2 text-right font-mono tabular-nums font-semibold ${
                      row.totalActiveContributionPct >= 0
                        ? 'text-[#0D946C] dark:text-[#1FD195]'
                        : 'text-[#D63C49] dark:text-[#F05A66]'
                    }`}
                  >
                    {formatPct(row.totalActiveContributionPct)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="px-4 py-3 border-t border-[#E2E7F0] dark:border-[#232A3B] text-xs text-[#475569] dark:text-[#8C95AA]">
          {result.brinsonUnavailableReason}
        </div>
      )}

      <InstitutionalResearchCard
        brief={result.brief}
        title="Ringkasan Atribusi Kinerja"
        testId="attribution-research-brief"
      />
    </Panel>
  );
}

// ============================================================================
// B. INSTITUTIONAL STRESS TEST SUITE PANEL (FOR RISK PAGE)
// ============================================================================

export function InstitutionalStressSuitePanel({
  portfolio,
  stocks,
  portfolioBeta,
}: {
  portfolio: PortfolioRecord | null;
  stocks: StockSummary[];
  portfolioBeta: number | null;
}) {
  const [customEquityPct, setCustomEquityPct] = useState(-15);
  const [customRateBps, setCustomRateBps] = useState(100);
  const [customInflationBps, setCustomInflationBps] = useState(150);
  const [customFxPct, setCustomFxPct] = useState(5);
  const [customAdvHaircutPct, setCustomAdvHaircutPct] = useState(30);

  const holdings = useMemo(
    () => (portfolio?.summary.holdings ?? []).filter((h) => h.units > 0 && (h.weightPct ?? 0) > 0),
    [portfolio]
  );

  const result = useMemo(
    () =>
      runInstitutionalStressTests({
        holdings,
        stocks,
        cashBalance: portfolio?.summary.cashBalance ?? 0,
        portfolioBeta,
        customScenario: {
          name: 'Skenario Stres Kustom Pengguna',
          equityMarketShockPct: customEquityPct,
          rateHikeBps: customRateBps,
          inflationShockBps: customInflationBps,
          fxDepreciationPct: customFxPct,
          advHaircutPct: customAdvHaircutPct,
        },
      }),
    [holdings, stocks, portfolio?.summary.cashBalance, portfolioBeta, customEquityPct, customRateBps, customInflationBps, customFxPct, customAdvHaircutPct]
  );

  if (holdings.length === 0) return null;

  return (
    <Panel testId="institutional-stress-suite">
      <SectionHeader
        title="Uji Ketahanan Makro & Krisis Multi-Skenario (Event Historis vs Hipotetis)"
        meta={[
          `Beta Portofolio ${result.portfolioBeta.toFixed(2)}`,
          `Nilai Awal ${formatCompactIDR(result.currentTotalValue)}`,
          'Kas RDN Tidak Terdampak Shock',
        ]}
        actions={
          <button
            type="button"
            onClick={() => {
              setCustomEquityPct(-15);
              setCustomRateBps(100);
              setCustomInflationBps(150);
              setCustomFxPct(5);
              setCustomAdvHaircutPct(30);
            }}
            className="wt-btn-secondary !h-7 !px-2.5 !text-[11px]"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset Kustom</span>
          </button>
        }
      />

      {/* Custom Hypothetical Shock Parameter Bar */}
      <div className="p-4 border-b border-[#E2E7F0] dark:border-[#232A3B] grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs bg-[#F1F4F9]/50 dark:bg-[#10131C]/40">
        <div>
          <label htmlFor="st-eq" className="block text-[11px] text-[#475569] dark:text-[#8C95AA] mb-1">
            Kustom IHSG (%)
          </label>
          <input
            id="st-eq"
            type="number"
            step="1"
            min="-50"
            max="30"
            value={customEquityPct}
            onChange={(e) => setCustomEquityPct(Number(e.target.value))}
            className="wt-input w-full font-mono"
          />
        </div>
        <div>
          <label htmlFor="st-rate" className="block text-[11px] text-[#475569] dark:text-[#8C95AA] mb-1">
            Kenaikan BI Rate (bps)
          </label>
          <input
            id="st-rate"
            type="number"
            step="25"
            min="-200"
            max="500"
            value={customRateBps}
            onChange={(e) => setCustomRateBps(Number(e.target.value))}
            className="wt-input w-full font-mono"
          />
        </div>
        <div>
          <label htmlFor="st-inf" className="block text-[11px] text-[#475569] dark:text-[#8C95AA] mb-1">
            Kejut Inflasi (bps)
          </label>
          <input
            id="st-inf"
            type="number"
            step="50"
            min="0"
            max="800"
            value={customInflationBps}
            onChange={(e) => setCustomInflationBps(Number(e.target.value))}
            className="wt-input w-full font-mono"
          />
        </div>
        <div>
          <label htmlFor="st-fx" className="block text-[11px] text-[#475569] dark:text-[#8C95AA] mb-1">
            Depresiasi USD/IDR (%)
          </label>
          <input
            id="st-fx"
            type="number"
            step="1"
            min="-15"
            max="30"
            value={customFxPct}
            onChange={(e) => setCustomFxPct(Number(e.target.value))}
            className="wt-input w-full font-mono"
          />
        </div>
        <div>
          <label htmlFor="st-adv" className="block text-[11px] text-[#475569] dark:text-[#8C95AA] mb-1">
            Penyusutan ADV (%)
          </label>
          <input
            id="st-adv"
            type="number"
            step="5"
            min="0"
            max="80"
            value={customAdvHaircutPct}
            onChange={(e) => setCustomAdvHaircutPct(Number(e.target.value))}
            className="wt-input w-full font-mono"
          />
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="wt-table-head">
              <th className="text-left px-4 py-2.5 font-medium">Skenario Stres & Jenis Asumsi</th>
              <th className="text-right px-3 py-2.5 font-medium">Dampak Ekuitas</th>
              <th className="text-right px-3 py-2.5 font-medium">Slippage Likuiditas</th>
              <th className="text-right px-3 py-2.5 font-medium">Total Dampak (%)</th>
              <th className="text-right px-3 py-2.5 font-medium">Total Dampak (IDR)</th>
              <th className="text-right px-4 py-2.5 font-medium">Nilai Proyeksi / Terdampak</th>
            </tr>
          </thead>
          <tbody>
            {result.scenarios.map((sc) => (
              <tr key={sc.id} className="wt-table-row">
                <td className="px-4 py-2.5">
                  <div className="font-medium text-[#0F172A] dark:text-[#F1F5F9]">{sc.name}</div>
                  <div className="text-[11px] text-[#475569] dark:text-[#8C95AA] mt-0.5">
                    <span
                      className={`font-mono font-semibold ${
                        sc.originType === 'HISTORICAL_REFERENCE'
                          ? 'text-[#4F5FEF] dark:text-[#8D9BFF]'
                          : 'text-[#D97706] dark:text-[#E5A93B]'
                      }`}
                    >
                      {sc.originLabel}
                    </span>{' '}
                    · {sc.description}
                  </div>
                  {sc.directBondExposureNote && (
                    <div className="text-[10px] font-mono text-[#D97706] dark:text-[#E5A93B] mt-0.5">
                      Catatan Cakupan: {sc.directBondExposureNote}
                    </div>
                  )}
                </td>
                <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap text-[#D63C49] dark:text-[#F05A66]">
                  {formatPct(sc.equityImpactPct)}
                </td>
                <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap text-[#475569] dark:text-[#8C95AA]">
                  {sc.liquiditySlippageIdr < 0 ? formatIDR(sc.liquiditySlippageIdr, true) : 'Rp 0'}
                </td>
                <td
                  className={`px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap font-semibold ${
                    sc.totalPortfolioShockPct >= 0
                      ? 'text-[#0D946C] dark:text-[#1FD195]'
                      : 'text-[#D63C49] dark:text-[#F05A66]'
                  }`}
                >
                  {formatPct(sc.totalPortfolioShockPct)}
                </td>
                <td
                  className={`px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap font-semibold ${
                    sc.totalImpactIdr >= 0
                      ? 'text-[#0D946C] dark:text-[#1FD195]'
                      : 'text-[#D63C49] dark:text-[#F05A66]'
                  }`}
                >
                  {formatIDR(sc.totalImpactIdr, true)}
                </td>
                <td className="px-4 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                  <div>{formatCompactIDR(sc.projectedTotalValue)}</div>
                  <div className="text-[10px] text-[#475569] dark:text-[#8C95AA]">
                    Rentan: {sc.worstAffectedSymbol ?? '—'} ({sc.worstAffectedPct ?? 0}%)
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <InstitutionalResearchCard
        brief={result.brief}
        title="Ringkasan Stress-Testing Portofolio"
        testId="stress-suite-brief"
      />
    </Panel>
  );
}

// ============================================================================
// E. LIQUIDITY & FINANCIAL RESILIENCE PANEL (FOR RISK PAGE)
// ============================================================================

export function LiquidityResiliencePanel({
  portfolio,
  stocks,
}: {
  portfolio: PortfolioRecord | null;
  stocks: StockSummary[];
}) {
  const [monthlyCashNeed, setMonthlyCashNeed] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('wt_liq_monthly_need');
      return saved ? Number(saved) : 15_000_000;
    } catch {
      return 15_000_000;
    }
  });
  const [shortTermObligations, setShortTermObligations] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('wt_liq_obligations');
      return saved ? Number(saved) : 20_000_000;
    } catch {
      return 20_000_000;
    }
  });

  const holdings = useMemo(
    () => (portfolio?.summary.holdings ?? []).filter((h) => h.units > 0 && (h.marketValue ?? 0) > 0),
    [portfolio]
  );

  const res = useMemo(
    () =>
      evaluateLiquidityResilience({
        holdings,
        stocks,
        cashBalance: portfolio?.summary.cashBalance ?? 0,
        monthlyCashNeedIdr: monthlyCashNeed,
        shortTermObligationsIdr: shortTermObligations,
      }),
    [holdings, stocks, portfolio?.summary.cashBalance, monthlyCashNeed, shortTermObligations]
  );

  if (!portfolio) return null;

  return (
    <Panel testId="liquidity-resilience-panel">
      <SectionHeader
        title="Ketahanan Likuiditas & Cakupan Kebutuhan Kas Darurat"
        meta={[
          `Status Ketahanan: ${res.resilienceRating}`,
          `Rasio Aset Likuid: ${res.liquidAssetRatioPct !== null ? `${res.liquidAssetRatioPct.toFixed(1)}%` : '—'}`,
          'Asumsi Kebutuhan Kas Input Pengguna',
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <div className="flex items-center gap-1.5">
              <label htmlFor="liq-need" className="text-[11px] text-[#475569] dark:text-[#8C95AA]">
                Kebutuhan Kas/Bln:
              </label>
              <NominalInput
                id="liq-need"
                min={0}
                value={monthlyCashNeed}
                onValueChange={(num) => {
                  const v = num ?? 0;
                  setMonthlyCashNeed(v);
                  try {
                    localStorage.setItem('wt_liq_monthly_need', String(v));
                  } catch {
                    // ignore
                  }
                }}
                className="wt-input !h-7 w-32 font-mono text-right"
              />
            </div>
            <div className="flex items-center gap-1.5">
              <label htmlFor="liq-obl" className="text-[11px] text-[#475569] dark:text-[#8C95AA]">
                Kewajiban Jangka Pendek:
              </label>
              <NominalInput
                id="liq-obl"
                min={0}
                value={shortTermObligations}
                onValueChange={(num) => {
                  const v = num ?? 0;
                  setShortTermObligations(v);
                  try {
                    localStorage.setItem('wt_liq_obligations', String(v));
                  } catch {
                    // ignore
                  }
                }}
                className="wt-input !h-7 w-32 font-mono text-right"
              />
            </div>
          </div>
        }
      />

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-px bg-[#E2E7F0] dark:bg-[#232A3B]">
        <div className="p-3 bg-white dark:bg-[#141824]">
          <div className="text-[11px] text-[#475569] dark:text-[#8C95AA]">Tier 1: Kas RDN Tunai</div>
          <div className="font-mono tabular-nums text-sm font-semibold mt-1">{formatCompactIDR(res.tier1ImmediateCashIdr)}</div>
          <div className="text-[10px] font-mono text-[#475569] dark:text-[#8C95AA] mt-0.5">
            Runway Kas: {res.immediateCashRunwayMonths !== null ? `${res.immediateCashRunwayMonths.toFixed(1)} bln` : '—'}
          </div>
        </div>

        <div className="p-3 bg-white dark:bg-[#141824]">
          <div className="text-[11px] text-[#475569] dark:text-[#8C95AA]">Tier 2: Saham Likuid (T+2)</div>
          <div className="font-mono tabular-nums text-sm font-semibold mt-1">{formatCompactIDR(res.tier2LiquidEquityIdr)}</div>
          <div className="text-[10px] text-[#475569] dark:text-[#8C95AA] mt-0.5">&lt;= 1 hari @10% ADV</div>
        </div>

        <div className="p-3 bg-white dark:bg-[#141824]">
          <div className="text-[11px] text-[#475569] dark:text-[#8C95AA]">Tier 3: Ekuitas Terkendala</div>
          <div className="font-mono tabular-nums text-sm font-semibold mt-1">{formatCompactIDR(res.tier3ConstrainedEquityIdr)}</div>
          <div className="text-[10px] text-[#475569] dark:text-[#8C95AA] mt-0.5">&gt; 1 hari exit / non-ADV</div>
        </div>

        <div className="p-3 bg-white dark:bg-[#141824]">
          <div className="text-[11px] text-[#475569] dark:text-[#8C95AA]">Runway Total Likuid</div>
          <div className="font-mono tabular-nums text-sm font-semibold mt-1 text-[#0D946C] dark:text-[#1FD195]">
            {res.totalLiquidRunwayMonths !== null ? `${res.totalLiquidRunwayMonths.toFixed(1)} Bulan` : '—'}
          </div>
          <div className="text-[10px] text-[#475569] dark:text-[#8C95AA] mt-0.5">Setelah kewajiban pendek</div>
        </div>

        <div className="p-3 bg-white dark:bg-[#141824]">
          <div className="text-[11px] text-[#475569] dark:text-[#8C95AA]">Runway Saat Krisis (-20%/50% ADV)</div>
          <div
            className={`font-mono tabular-nums text-sm font-semibold mt-1 ${
              (res.adverseRunwayMonths ?? 0) >= 6
                ? 'text-[#0D946C] dark:text-[#1FD195]'
                : (res.adverseRunwayMonths ?? 0) >= 3
                  ? 'text-[#D97706] dark:text-[#E5A93B]'
                  : 'text-[#D63C49] dark:text-[#F05A66]'
            }`}
          >
            {res.adverseRunwayMonths !== null ? `${res.adverseRunwayMonths.toFixed(1)} Bulan` : '—'}
          </div>
          <div className="text-[10px] text-[#475569] dark:text-[#8C95AA] mt-0.5">
            Likuid krisis: {formatCompactIDR(res.adverseLiquidAssetsIdr)}
          </div>
        </div>

        <div className="p-3 bg-white dark:bg-[#141824]">
          <div className="text-[11px] text-[#475569] dark:text-[#8C95AA]">Konsentrasi Likuiditas #1</div>
          <div className="font-mono tabular-nums text-sm font-semibold mt-1">
            {res.liquidityConcentrationTop1Symbol ?? '—'}{' '}
            {res.liquidityConcentrationTop1Pct !== null ? `(${res.liquidityConcentrationTop1Pct.toFixed(1)}%)` : ''}
          </div>
          <div className="text-[10px] text-[#475569] dark:text-[#8C95AA] mt-0.5">Porsi dari total aset likuid</div>
        </div>
      </div>

      <InstitutionalResearchCard
        brief={res.brief}
        title="Ringkasan Ketahanan Likuiditas"
        testId="liquidity-resilience-brief"
      />
    </Panel>
  );
}

// ============================================================================
// D. FINANCIAL INDEPENDENCE (FI) PANEL (FOR PORTFOLIO PAGE WORKBENCH)
// ============================================================================

export function FinancialIndependencePanel({ portfolio }: { portfolio: PortfolioRecord | null }) {
  const { theme } = useTerminal();
  const isDark = theme === 'dark';
  const currentTotal = portfolio?.summary.totalValue ?? 100_000_000;

  const [monthlyExp, setMonthlyExp] = useState(12_000_000);
  const [monthlySav, setMonthlySav] = useState(5_000_000);
  const [swrPct, setSwrPct] = useState(4.0);
  const [expectedRetPct, setExpectedRetPct] = useState(10.0);
  const [inflationPct, setInflationPct] = useState(2.8);
  const [feeDragPct, setFeeDragPct] = useState(0.25);
  const [horizonYears, setHorizonYears] = useState(25);
  const [mode, setMode] = useState<'real' | 'nominal'>('real');

  const fi = useMemo(
    () =>
      computeFinancialIndependencePlan({
        currentPortfolioWealth: currentTotal,
        monthlyExpenditureIdr: monthlyExp,
        monthlySavingsIdr: monthlySav,
        safeWithdrawalRatePct: swrPct,
        expectedNominalReturnPct: expectedRetPct,
        annualInflationPct: inflationPct,
        annualFeeDragPct: feeDragPct,
        horizonYears,
      }),
    [currentTotal, monthlyExp, monthlySav, swrPct, expectedRetPct, inflationPct, feeDragPct, horizonYears]
  );

  const chartOption = useMemo(() => {
    const gridColor = isDark ? '#1E2538' : '#EBF0F5';
    const isReal = mode === 'real';
    return {
      tooltip: { trigger: 'axis' },
      legend: { data: ['Proyeksi Kekayaan', 'Target Dana FI'], top: 0 },
      grid: { left: 68, right: 20, top: 32, bottom: 28 },
      xAxis: { type: 'category', data: fi.trajectory.map((t) => `Th ${t.year}`) },
      yAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: gridColor } },
        axisLabel: { formatter: (v: number) => formatCompactIDR(v) },
      },
      series: [
        {
          name: 'Proyeksi Kekayaan',
          type: 'line',
          data: fi.trajectory.map((t) => (isReal ? t.projectedRealWealth : t.projectedNominalWealth)),
          showSymbol: false,
          lineStyle: { color: '#6C7CFF', width: 2.2 },
          areaStyle: { color: 'rgba(57, 120, 232, 0.14)' },
        },
        {
          name: 'Target Dana FI',
          type: 'line',
          data: fi.trajectory.map((t) => (isReal ? t.fiTargetReal : t.fiTargetNominal)),
          showSymbol: false,
          lineStyle: { color: '#1FD195', width: 2, type: 'dashed' },
        },
      ],
    };
  }, [fi.trajectory, mode, isDark]);

  return (
    <div data-testid="financial-independence-panel">
      <div className="grid grid-cols-1 lg:grid-cols-3 divide-y lg:divide-y-0 lg:divide-x divide-[#E2E7F0] dark:divide-[#232A3B]">
        <div className="p-4 space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">Parameter Perencanaan FI (Asumsi Pengguna)</span>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label htmlFor="fi-exp" className="block text-[11px] text-[#475569] dark:text-[#8C95AA] mb-1">
                Pengeluaran / Bln (IDR)
              </label>
              <NominalInput
                id="fi-exp"
                min={0}
                value={monthlyExp}
                onValueChange={(num) => setMonthlyExp(num ?? 0)}
                className="wt-input w-full font-mono"
              />
            </div>
            <div>
              <label htmlFor="fi-sav" className="block text-[11px] text-[#475569] dark:text-[#8C95AA] mb-1">
                Tabungan Investasi / Bln
              </label>
              <NominalInput
                id="fi-sav"
                min={0}
                value={monthlySav}
                onValueChange={(num) => setMonthlySav(num ?? 0)}
                className="wt-input w-full font-mono"
              />
            </div>
            <div>
              <label htmlFor="fi-swr" className="block text-[11px] text-[#475569] dark:text-[#8C95AA] mb-1">
                Safe Withdrawal Rate (%)
              </label>
              <input
                id="fi-swr"
                type="number"
                step="0.25"
                min="1.5"
                max="10"
                value={swrPct}
                onChange={(e) => setSwrPct(Number(e.target.value))}
                className="wt-input w-full font-mono"
              />
            </div>
            <div>
              <label htmlFor="fi-ret" className="block text-[11px] text-[#475569] dark:text-[#8C95AA] mb-1">
                Asumsi Return (% p.a.)
              </label>
              <input
                id="fi-ret"
                type="number"
                step="0.5"
                min="0"
                max="30"
                value={expectedRetPct}
                onChange={(e) => setExpectedRetPct(Number(e.target.value))}
                className="wt-input w-full font-mono"
              />
            </div>
            <div>
              <label htmlFor="fi-inf" className="block text-[11px] text-[#475569] dark:text-[#8C95AA] mb-1">
                Inflasi Tahunan (%)
              </label>
              <input
                id="fi-inf"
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
              <label htmlFor="fi-hor" className="block text-[11px] text-[#475569] dark:text-[#8C95AA] mb-1">
                Horizon Simulasi (Thn)
              </label>
              <input
                id="fi-hor"
                type="number"
                min="5"
                max="45"
                value={horizonYears}
                onChange={(e) => setHorizonYears(Number(e.target.value))}
                className="wt-input w-full font-mono"
              />
            </div>
          </div>

          <div className="pt-2 border-t border-[#E2E7F0] dark:border-[#232A3B] space-y-1.5 text-[11px]">
            <div className="flex justify-between">
              <span className="text-[#475569] dark:text-[#8C95AA]">Pengeluaran Tahunan Hari Ini</span>
              <span className="font-mono tabular-nums font-medium">{formatCompactIDR(fi.annualExpenditureToday)}/thn</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#475569] dark:text-[#8C95AA]">Target Dana FI (Nilai Hari Ini)</span>
              <span className="font-mono tabular-nums font-semibold text-[#4F5FEF] dark:text-[#8D9BFF]">
                {formatCompactIDR(fi.requiredFiWealthToday)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#475569] dark:text-[#8C95AA]">Kesiapan Saat Ini</span>
              <span className="font-mono tabular-nums font-semibold">{fi.fiProgressPct.toFixed(1)}%</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#475569] dark:text-[#8C95AA]">Estimasi Waktu Menuju FI (Riil)</span>
              <span className="font-mono tabular-nums font-semibold text-[#0D946C] dark:text-[#1FD195]">
                {fi.yearsToFiReal !== null ? `Tahun ke-${fi.yearsToFiReal}` : `> ${horizonYears} Tahun`}
              </span>
            </div>
          </div>
        </div>

        <div className="lg:col-span-2 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs text-[#475569] dark:text-[#8C95AA]">
              Return Riil Net: <strong className="font-mono tabular-nums text-[#0F172A] dark:text-[#F1F5F9]">{fi.realAnnualReturnPct.toFixed(2)}% p.a.</strong> · Ketahanan Penarikan: <strong className="font-mono tabular-nums text-[#0F172A] dark:text-[#F1F5F9]">&gt;= {fi.sustainabilityYearsAtTarget} tahun</strong>
            </div>
            <SegmentedControl
              value={mode}
              onChange={setMode}
              ariaLabel="Mode Grafik FI"
              options={[
                { value: 'real', label: 'Daya Beli Riil' },
                { value: 'nominal', label: 'Nominal (IDR)' },
              ]}
            />
          </div>
          <EChartBox option={chartOption} height={240} testId="fi-trajectory-chart" />
        </div>
      </div>

      <InstitutionalResearchCard
        brief={fi.brief}
        title="Ringkasan Financial Independence"
        testId="fi-research-brief"
      />
    </div>
  );
}

// ============================================================================
// F. TAX-AWARE WEALTH ANALYSIS PANEL
// ============================================================================

export function TaxAwareWealthPanel({
  portfolio,
  settings,
}: {
  portfolio: PortfolioRecord | null;
  settings: UserSettingsData;
}) {
  const tax = useMemo(
    () =>
      analyzeTaxAwareWealth({
        transactions: portfolio?.transactions ?? [],
        summary: portfolio?.summary,
        settings,
        costBasisMethod: portfolio?.costBasisMethod,
      }),
    [portfolio, settings]
  );

  if (!portfolio) return null;

  return (
    <div data-testid="tax-aware-panel">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-[#E2E7F0] dark:bg-[#232A3B]">
        <div className="p-3.5 bg-white dark:bg-[#141824]">
          <div className="text-[11px] text-[#475569] dark:text-[#8C95AA]">Pajak Dividen Tercatat</div>
          <div className="font-mono tabular-nums text-sm font-semibold mt-1">{formatIDR(tax.dividendTaxRecordedIdr)}</div>
          <div className="text-[10px] font-mono tabular-nums text-[#475569] dark:text-[#8C95AA] mt-0.5">
            Tarif Efektif: {tax.effectiveDividendTaxRatePct !== null ? `${tax.effectiveDividendTaxRatePct.toFixed(1)}%` : `Default ${tax.configuredDividendTaxPct}%`}
          </div>
        </div>

        <div className="p-3.5 bg-white dark:bg-[#141824]">
          <div className="text-[11px] text-[#475569] dark:text-[#8C95AA]">PPh Final Jual BEI (0.1%)</div>
          <div className="font-mono tabular-nums text-sm font-semibold mt-1">{formatIDR(tax.estimatedIdxFinalSellTaxRecordedIdr)}</div>
          <div className="text-[10px] font-mono tabular-nums text-[#475569] dark:text-[#8C95AA] mt-0.5">
            Omzet Jual: {formatCompactIDR(tax.grossSellProceedsRecordedIdr)}
          </div>
        </div>

        <div className="p-3.5 bg-white dark:bg-[#141824]">
          <div className="text-[11px] text-[#475569] dark:text-[#8C95AA]">Return Sebelum vs Setelah Biaya & Pajak</div>
          <div className="font-mono tabular-nums text-sm font-semibold mt-1">
            {tax.preTaxReturnPct !== null ? formatPct(tax.preTaxReturnPct) : '—'}{' '}
            <span className="text-[#475569] font-normal">→</span>{' '}
            <span className={(tax.afterTaxReturnPct ?? 0) >= 0 ? 'text-[#0D946C] dark:text-[#1FD195]' : 'text-[#D63C49] dark:text-[#F05A66]'}>
              {tax.afterTaxReturnPct !== null ? formatPct(tax.afterTaxReturnPct) : '—'}
            </span>
          </div>
          <div className="text-[10px] font-mono tabular-nums text-[#475569] dark:text-[#8C95AA] mt-0.5">
            Tax Drag: {tax.taxDragBps !== null ? `${tax.taxDragBps.toFixed(1)} bps` : '—'}
          </div>
        </div>

        <div className="p-3.5 bg-white dark:bg-[#141824]">
          <div className="text-[11px] text-[#475569] dark:text-[#8C95AA]">Nilai Likuidasi Ekuitas Bersih</div>
          <div className="font-mono tabular-nums text-sm font-semibold mt-1">{formatCompactIDR(tax.netLiquidationEquityValueIdr)}</div>
          <div className="text-[10px] font-mono tabular-nums text-[#475569] dark:text-[#8C95AA] mt-0.5">
            Est. Friksi Keluar: {formatIDR(tax.estimatedUnrealizedExitFeeIdr + tax.estimatedUnrealizedExitSellTaxIdr)}
          </div>
        </div>
      </div>

      <div className="p-4 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs border-t border-[#E2E7F0] dark:border-[#232A3B]">
        <div className="space-y-1.5">
          <div className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">Rekonsiliasi Beban Pajak & Transaksi Ledger</div>
          <div className="flex justify-between py-1 border-b border-[#E2E7F0]/70 dark:border-[#232A3B]/70">
            <span className="text-[#475569] dark:text-[#8C95AA]">Dividen Bruto Tercatat</span>
            <span className="font-mono tabular-nums">{formatIDR(tax.grossDividendRecordedIdr)}</span>
          </div>
          <div className="flex justify-between py-1 border-b border-[#E2E7F0]/70 dark:border-[#232A3B]/70">
            <span className="text-[#475569] dark:text-[#8C95AA]">Dividen Bersih Masuk RDN</span>
            <span className="font-mono tabular-nums font-medium">{formatIDR(tax.netDividendRecordedIdr)}</span>
          </div>
          <div className="flex justify-between py-1 border-b border-[#E2E7F0]/70 dark:border-[#232A3B]/70">
            <span className="text-[#475569] dark:text-[#8C95AA]">Realized P/L Bersih Tercatat</span>
            <span className="font-mono tabular-nums font-medium">{formatIDR(tax.realizedPnlAfterFrictionIdr, true)}</span>
          </div>
          <div className="flex justify-between py-1">
            <span className="text-[#475569] dark:text-[#8C95AA]">Total Akumulasi Biaya Broker & Pajak</span>
            <span className="font-mono tabular-nums text-[#D63C49] dark:text-[#F05A66]">
              {formatIDR(tax.totalFeesRecordedIdr + tax.totalTaxesRecordedIdr)}
            </span>
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">Simulasi Biaya Penjualan Ekuitas Saat Ini</div>
          <div className="flex justify-between py-1 border-b border-[#E2E7F0]/70 dark:border-[#232A3B]/70">
            <span className="text-[#475569] dark:text-[#8C95AA]">Yurisdiksi Kerangka Acuan</span>
            <span className="font-mono text-[11px]">{tax.jurisdictionLabel}</span>
          </div>
          <div className="flex justify-between py-1 border-b border-[#E2E7F0]/70 dark:border-[#232A3B]/70">
            <span className="text-[#475569] dark:text-[#8C95AA]">Estimasi Komisi Sekuritas Jual</span>
            <span className="font-mono tabular-nums">{formatIDR(tax.estimatedUnrealizedExitFeeIdr)}</span>
          </div>
          <div className="flex justify-between py-1 border-b border-[#E2E7F0]/70 dark:border-[#232A3B]/70">
            <span className="text-[#475569] dark:text-[#8C95AA]">Estimasi PPh Final BEI (0.10%)</span>
            <span className="font-mono tabular-nums">{formatIDR(tax.estimatedUnrealizedExitSellTaxIdr)}</span>
          </div>
          <div className="flex justify-between py-1">
            <span className="text-[#475569] dark:text-[#8C95AA]">Total Drag Return (Biaya + Pajak)</span>
            <span className="font-mono tabular-nums font-semibold">
              {tax.taxAndFeeDragPctPoints !== null ? `${tax.taxAndFeeDragPctPoints.toFixed(2)} %-poin` : '—'}
            </span>
          </div>
        </div>
      </div>

      <InstitutionalResearchCard
        brief={tax.brief}
        title="Ringkasan Analisis Pajak Portofolio"
        testId="tax-research-brief"
      />
    </div>
  );
}

// ============================================================================
// G. INVESTMENT POLICY STATEMENT (IPS) PANEL
// ============================================================================

export function InvestmentPolicyStatementPanel({
  portfolio,
  stocks,
  risk,
  settings,
}: {
  portfolio: PortfolioRecord | null;
  stocks: StockSummary[];
  risk: RiskMetricsResult;
  settings: UserSettingsData;
}) {
  const { notify } = useTerminal();
  const storageKey = `wt_ips_v1_${portfolio?.id ?? 'default'}`;

  const [ips, setIps] = useState<UserIpsProfile>(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) return JSON.parse(raw) as UserIpsProfile;
    } catch {
      // ignore
    }
    return createDefaultUserIps(settings);
  });

  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        setIps(JSON.parse(raw) as UserIpsProfile);
      } else {
        setIps(createDefaultUserIps(settings));
      }
    } catch {
      setIps(createDefaultUserIps(settings));
    }
  }, [storageKey, settings]);

  const liquidityRunway = useMemo(() => {
    let monthlyNeed = 15_000_000;
    let obligations = 20_000_000;
    try {
      const n = localStorage.getItem('wt_liq_monthly_need');
      const o = localStorage.getItem('wt_liq_obligations');
      if (n) monthlyNeed = Number(n);
      if (o) obligations = Number(o);
    } catch {
      // ignore
    }
    return evaluateLiquidityResilience({
      holdings: portfolio?.summary.holdings ?? [],
      stocks,
      cashBalance: portfolio?.summary.cashBalance ?? 0,
      monthlyCashNeedIdr: monthlyNeed,
      shortTermObligationsIdr: obligations,
    }).totalLiquidRunwayMonths;
  }, [portfolio, stocks]);

  const report = useMemo(
    () =>
      evaluateIpsCompliance({
        ips,
        holdings: portfolio?.summary.holdings ?? [],
        stocks,
        cashBalance: portfolio?.summary.cashBalance ?? 0,
        totalValue: portfolio?.summary.totalValue ?? 0,
        annualizedVolatilityPct: risk.annualizedVolatilityPct,
        volatilityObservations: risk.observations,
        liquidRunwayMonths: liquidityRunway,
      }),
    [ips, portfolio, stocks, risk, liquidityRunway]
  );

  const handleSaveIps = (e: React.FormEvent) => {
    e.preventDefault();
    const updated: UserIpsProfile = { ...ips, updatedAt: new Date().toISOString() };
    setIps(updated);
    try {
      localStorage.setItem(storageKey, JSON.stringify(updated));
      notify('success', `Investment Policy Statement (IPS) untuk ${portfolio?.name ?? 'portofolio'} tersimpan.`);
    } catch {
      notify('error', 'Gagal menyimpan IPS ke penyimpanan lokal.');
    }
  };

  if (!portfolio) return null;

  return (
    <div data-testid="ips-panel">
      <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-[#E2E7F0] dark:divide-[#232A3B]">
        {/* User-Defined IPS Form */}
        <form onSubmit={handleSaveIps} className="p-4 space-y-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                Mandat Investment Policy Statement (Ditetapkan Pengguna)
              </div>
              <div className="text-[11px] text-[#475569] dark:text-[#8C95AA]">
                Sistem tidak membuat mandat otomatis; seluruh kebijakan di bawah mencerminkan aturan pribadi Anda.
              </div>
            </div>
            <button type="submit" className="wt-btn-primary !h-7 !px-3 whitespace-nowrap shrink-0">
              <Save className="w-3.5 h-3.5" />
              <span>Simpan IPS</span>
            </button>
          </div>

          <div>
            <label htmlFor="ips-obj" className="block text-[11px] text-[#475569] dark:text-[#8C95AA] mb-1">
              Tujuan Investasi Utama
            </label>
            <input
              id="ips-obj"
              value={ips.investmentObjective}
              onChange={(e) => setIps((p) => ({ ...p, investmentObjective: e.target.value }))}
              className="wt-input w-full"
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            <div>
              <label htmlFor="ips-hor" className="block text-[11px] text-[#475569] dark:text-[#8C95AA] mb-1">
                Horizon (Thn)
              </label>
              <input
                id="ips-hor"
                type="number"
                min="1"
                max="40"
                value={ips.horizonYears}
                onChange={(e) => setIps((p) => ({ ...p, horizonYears: Number(e.target.value) }))}
                className="wt-input w-full font-mono"
              />
            </div>
            <div>
              <label htmlFor="ips-risk" className="block text-[11px] text-[#475569] dark:text-[#8C95AA] mb-1">
                Toleransi Risiko
              </label>
              <select
                id="ips-risk"
                value={ips.riskTolerance}
                onChange={(e) => setIps((p) => ({ ...p, riskTolerance: e.target.value as UserIpsProfile['riskTolerance'] }))}
                className="wt-select w-full"
              >
                <option value="KONSERVATIF">Konservatif</option>
                <option value="MODERAT">Moderat</option>
                <option value="AGRESIF">Agresif</option>
              </select>
            </div>
            <div>
              <label htmlFor="ips-rev" className="block text-[11px] text-[#475569] dark:text-[#8C95AA] mb-1">
                Jadwal Review
              </label>
              <select
                id="ips-rev"
                value={ips.reviewFrequency}
                onChange={(e) => setIps((p) => ({ ...p, reviewFrequency: e.target.value as UserIpsProfile['reviewFrequency'] }))}
                className="wt-select w-full"
              >
                <option value="BULANAN">Bulanan</option>
                <option value="KUARTALAN">Kuartalan</option>
                <option value="SEMESTERAN">Semesteran</option>
              </select>
            </div>
            <div>
              <label htmlFor="ips-eq" className="block text-[11px] text-[#475569] dark:text-[#8C95AA] mb-1">
                Target Ekuitas (%)
              </label>
              <input
                id="ips-eq"
                type="number"
                min="0"
                max="100"
                value={ips.targetEquityPct}
                onChange={(e) => {
                  const eq = Math.max(0, Math.min(100, Number(e.target.value)));
                  setIps((p) => ({ ...p, targetEquityPct: eq, targetCashPct: 100 - eq }));
                }}
                className="wt-input w-full font-mono"
              />
            </div>
            <div>
              <label htmlFor="ips-mincash" className="block text-[11px] text-[#475569] dark:text-[#8C95AA] mb-1">
                Min. Kas RDN (%)
              </label>
              <input
                id="ips-mincash"
                type="number"
                min="0"
                max="100"
                step="0.5"
                value={ips.minCashPct}
                onChange={(e) => setIps((p) => ({ ...p, minCashPct: Number(e.target.value) }))}
                className="wt-input w-full font-mono"
              />
            </div>
            <div>
              <label htmlFor="ips-band" className="block text-[11px] text-[#475569] dark:text-[#8C95AA] mb-1">
                Ambang Rebalance (%)
              </label>
              <input
                id="ips-band"
                type="number"
                min="0.5"
                max="20"
                step="0.5"
                value={ips.rebalanceThresholdPct}
                onChange={(e) => setIps((p) => ({ ...p, rebalanceThresholdPct: Number(e.target.value) }))}
                className="wt-input w-full font-mono"
              />
            </div>
            <div>
              <label htmlFor="ips-maxstock" className="block text-[11px] text-[#475569] dark:text-[#8C95AA] mb-1">
                Maks. 1 Saham (%)
              </label>
              <input
                id="ips-maxstock"
                type="number"
                min="5"
                max="100"
                value={ips.maxSingleStockPct}
                onChange={(e) => setIps((p) => ({ ...p, maxSingleStockPct: Number(e.target.value) }))}
                className="wt-input w-full font-mono"
              />
            </div>
            <div>
              <label htmlFor="ips-maxsec" className="block text-[11px] text-[#475569] dark:text-[#8C95AA] mb-1">
                Maks. 1 Sektor (%)
              </label>
              <input
                id="ips-maxsec"
                type="number"
                min="10"
                max="100"
                value={ips.maxSectorPct}
                onChange={(e) => setIps((p) => ({ ...p, maxSectorPct: Number(e.target.value) }))}
                className="wt-input w-full font-mono"
              />
            </div>
            <div>
              <label htmlFor="ips-maxvol" className="block text-[11px] text-[#475569] dark:text-[#8C95AA] mb-1">
                Plafon Volatilitas (%)
              </label>
              <input
                id="ips-maxvol"
                type="number"
                min="5"
                max="60"
                value={ips.maxVolatilityPct}
                onChange={(e) => setIps((p) => ({ ...p, maxVolatilityPct: Number(e.target.value) }))}
                className="wt-input w-full font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-end">
            <div>
              <label htmlFor="ips-perm" className="block text-[11px] text-[#475569] dark:text-[#8C95AA] mb-1">
                Kategori Aset Diizinkan
              </label>
              <input
                id="ips-perm"
                value={ips.permittedCategories}
                onChange={(e) => setIps((p) => ({ ...p, permittedCategories: e.target.value }))}
                className="wt-input w-full"
              />
            </div>
            <label className="flex items-center gap-2 py-1.5 cursor-pointer text-[#0F172A] dark:text-[#F1F5F9]">
              <input
                type="checkbox"
                checked={ips.syariahOnly}
                onChange={(e) => setIps((p) => ({ ...p, syariahOnly: e.target.checked }))}
                className="accent-[#6C7CFF]"
              />
              <span>Batasi Hanya Saham Indeks Syariah (ISSI)</span>
            </label>
          </div>
        </form>

        {/* Live IPS Compliance Monitor */}
        <div className="p-4 space-y-2.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
              Audit Kepatuhan Portofolio Terhadap IPS
            </span>
            <span
              className={`font-mono text-[11px] font-semibold ${
                report.overallCompliant
                  ? 'text-[#0D946C] dark:text-[#1FD195]'
                  : 'text-[#D63C49] dark:text-[#F05A66]'
              }`}
            >
              {report.passedCount} Patuh · {report.breachedCount} Melanggar
            </span>
          </div>

          <div className="divide-y divide-[#E2E7F0] dark:divide-[#232A3B] border border-[#E2E7F0] dark:border-[#232A3B] rounded-md">
            {report.items.map((item) => (
              <div key={item.id} className="px-3 py-2 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-medium text-[#0F172A] dark:text-[#F1F5F9]">{item.rule}</div>
                  <div className="text-[11px] text-[#475569] dark:text-[#8C95AA]">
                    Kebijakan: <span className="font-mono">{item.targetPolicy}</span> · Aktual:{' '}
                    <span className="font-mono font-semibold text-[#0F172A] dark:text-[#F1F5F9]">{item.actualValue}</span>
                  </div>
                </div>
                <span
                  className={`inline-flex items-center gap-1 font-mono text-[11px] font-semibold whitespace-nowrap shrink-0 ${
                    item.status === 'PATUH'
                      ? 'text-[#0D946C] dark:text-[#1FD195]'
                      : item.status === 'MELANGGAR'
                        ? 'text-[#D63C49] dark:text-[#F05A66]'
                        : 'text-[#475569] dark:text-[#8C95AA]'
                  }`}
                >
                  {item.status === 'PATUH' ? (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  ) : item.status === 'MELANGGAR' ? (
                    <ShieldAlert className="w-3.5 h-3.5" />
                  ) : (
                    <Info className="w-3.5 h-3.5" />
                  )}
                  <span>{item.status}</span>
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <InstitutionalResearchCard
        brief={report.brief}
        title="Ringkasan Tata Kelola IPS"
        testId="ips-research-brief"
      />
    </div>
  );
}

// ============================================================================
// CONSOLIDATED INSTITUTIONAL WEALTH WORKBENCH (FOR /portfolio)
// ============================================================================

export function InstitutionalWealthWorkbench({
  portfolio,
  stocks,
  risk,
  settings,
}: {
  portfolio: PortfolioRecord | null;
  stocks: StockSummary[];
  risk: RiskMetricsResult;
  settings: UserSettingsData;
}) {
  const [tab, setTab] = useState<'fi' | 'tax' | 'ips'>('fi');

  if (!portfolio) {
    return (
      <Panel>
        <EmptyState
          title="Belum Ada Portofolio Aktif"
          description="Pilih atau buat portofolio terlebih dahulu untuk membuka perencanaan Financial Independence, Analisis Pajak, dan Investment Policy Statement."
        />
      </Panel>
    );
  }

  return (
    <Panel testId="institutional-wealth-workbench">
      <SectionHeader
        title="Pusat Perencanaan Kekayaan, Pajak & Kebijakan Investasi (IPS)"
        meta={[
          `Portofolio: ${portfolio.name}`,
          tab === 'fi'
            ? 'Financial Independence Planner'
            : tab === 'tax'
              ? 'Analisis Pajak & Return Bersih BEI'
              : 'Investment Policy Statement',
        ]}
        actions={
          <SegmentedControl
            value={tab}
            onChange={setTab}
            ariaLabel="Modul Perencanaan Kekayaan Institusional"
            options={[
              { value: 'fi', label: 'Financial Independence' },
              { value: 'tax', label: 'Pajak & Return Bersih' },
              { value: 'ips', label: 'Investment Policy (IPS)' },
            ]}
          />
        }
      />

      {tab === 'fi' && <FinancialIndependencePanel portfolio={portfolio} />}
      {tab === 'tax' && <TaxAwareWealthPanel portfolio={portfolio} settings={settings} />}
      {tab === 'ips' && (
        <InvestmentPolicyStatementPanel
          portfolio={portfolio}
          stocks={stocks}
          risk={risk}
          settings={settings}
        />
      )}
    </Panel>
  );
}
