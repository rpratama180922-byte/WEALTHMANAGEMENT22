import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, RotateCcw } from 'lucide-react';
import { Panel, SectionHeader, MetricStrip, EmptyState } from '../ui/TerminalPrimitives.tsx';
import { PerformanceAttributionPanel } from '../intelligence/InstitutionalDepthPanels.tsx';
import { formatIDR, formatCompactIDR, formatPct } from '../../lib/finance.ts';
import {
  simulatePortfolioMacroStress,
  type AlignedPortfolioAnalysis,
  type DashboardPeriodKey,
  type PortfolioAttributionRow,
} from '../../lib/analytics.ts';
import type { PortfolioRecord, StockSummary } from '../../context/TerminalContext.tsx';
import type { SectorBenchmarkSnapshot } from '../../lib/institutionalAnalytics.ts';

type AttributionSortKey =
  | 'weightPct'
  | 'marketValue'
  | 'dailyChangePct'
  | 'unrealizedPnl'
  | 'contributionBps'
  | 'beta1y';

export function PortfolioQuantDesk({
  analysis,
  attribution,
  cashBalance,
  portfolio = null,
  stocks = [],
  holdingPriceMap = {},
  sectorsData = [],
  period = '1Y',
}: {
  analysis: AlignedPortfolioAnalysis;
  attribution: PortfolioAttributionRow[];
  cashBalance: number;
  portfolio?: PortfolioRecord | null;
  stocks?: StockSummary[];
  holdingPriceMap?: Record<string, Array<{ date: string; close: number }>>;
  sectorsData?: SectorBenchmarkSnapshot[];
  period?: DashboardPeriodKey;
}) {
  const [ihsgShockPct, setIhsgShockPct] = useState<number>(-10);
  const [fxShockPct, setFxShockPct] = useState<number>(0);
  const [sortBy, setSortBy] = useState<AttributionSortKey>('weightPct');

  const stress = useMemo(
    () => simulatePortfolioMacroStress(attribution, cashBalance, ihsgShockPct, fxShockPct),
    [attribution, cashBalance, ihsgShockPct, fxShockPct]
  );

  const sortedAttribution = useMemo(() => {
    const copy = [...attribution];
    copy.sort((a, b) => b[sortBy] - a[sortBy]);
    return copy;
  }, [attribution, sortBy]);

  const handleExportCsv = () => {
    const headers = [
      'Emiten',
      'Nama',
      'Sektor',
      'Lot',
      'Bobot(%)',
      'Harga(IDR)',
      'NilaiPasar(IDR)',
      'Harian(%)',
      'UnrealizedP/L(IDR)',
      'UnrealizedP/L(%)',
      'Kontribusi(bps)',
      'Beta1Y',
      'PER',
      'ROE(%)',
      'RSI14',
    ];
    const rows = sortedAttribution.map((r) => [
      r.symbol,
      `"${r.assetName.replace(/"/g, '""')}"`,
      `"${r.sectorName.replace(/"/g, '""')}"`,
      r.lots,
      r.weightPct.toFixed(2),
      r.marketPrice,
      Math.round(r.marketValue),
      r.dailyChangePct.toFixed(2),
      Math.round(r.unrealizedPnl),
      r.unrealizedPnlPct.toFixed(2),
      r.contributionBps.toFixed(1),
      r.beta1y.toFixed(2),
      r.per !== null ? r.per.toFixed(2) : '',
      r.roePct !== null ? r.roePct.toFixed(2) : '',
      r.rsi14 !== null ? r.rsi14.toFixed(1) : '',
    ]);
    const csv = [headers.join(','), ...rows.map((row) => row.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `atribusi-portofolio-bei-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  if (attribution.length === 0) {
    return (
      <EmptyState
        title="Belum Ada Posisi Saham Aktif"
        description="Catat transaksi BUY untuk mengaktifkan simulasi stress-test makro dan tabel atribusi kuantitatif portofolio."
      />
    );
  }

  const { risk } = analysis;

  return (
    <div className="space-y-4">
      {/* Quant Risk KPI Strip */}
      <MetricStrip
        columns={6}
        items={[
          {
            label: 'Annualized Return',
            value: formatPct(risk.annualizedReturnPct),
            tone: risk.annualizedReturnPct >= 0 ? 'positive' : 'negative',
            subValue: `Benchmark: ${formatPct(risk.benchmarkReturnPct)}`,
          },
          {
            label: 'Volatilitas Tahunan',
            value: `${risk.annualizedVolatilityPct.toFixed(2)}%`,
            subValue: `Tracking Error: ${risk.trackingErrorPct?.toFixed(2) ?? '—'}%`,
          },
          {
            label: 'Sharpe / Sortino',
            value: `${risk.sharpeRatio?.toFixed(2) ?? '—'} / ${risk.sortinoRatio?.toFixed(2) ?? '—'}`,
            subValue: `Calmar: ${risk.calmarRatio?.toFixed(2) ?? '—'}`,
          },
          {
            label: 'Beta & Korelasi IHSG',
            value: risk.beta !== null ? risk.beta.toFixed(2) : '—',
            subValue: `r = ${risk.correlation?.toFixed(2) ?? '—'}`,
          },
          {
            label: "Jensen's Alpha",
            value: formatPct(risk.alphaPct),
            tone: (risk.alphaPct ?? 0) >= 0 ? 'positive' : 'negative',
            subValue: `Info Ratio: ${risk.informationRatio?.toFixed(2) ?? '—'}`,
          },
          {
            label: 'VaR 95% / CVaR (1H)',
            value: formatPct(risk.historicalVar95Pct),
            tone: 'negative',
            subValue: `CVaR 95%: ${formatPct(risk.cvar95Pct)}`,
          },
        ]}
      />

      {/* Institutional Performance Attribution (Brinson-Fachler & Total Return) */}
      {portfolio && (
        <PerformanceAttributionPanel
          portfolio={portfolio}
          stocks={stocks}
          alignedAnalysis={analysis}
          holdingPriceMap={holdingPriceMap}
          sectorsData={sectorsData}
          period={period}
        />
      )}

      {/* Interactive Macro Stress-Test Simulator */}
      <Panel>
        <SectionHeader
          title="Stress-Test Portfolio — Simulasi Jika Market Turun atau Naik"
          meta={[
            `Nilai Awal: ${formatCompactIDR(stress.currentTotalValue)}`,
            'Estimasi dampak ke aset Anda berdasarkan Beta saham & sektor',
          ]}
          actions={
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { label: 'Koreksi -10%', ihsg: -10, fx: 2 },
                { label: 'Krisis -20%', ihsg: -20, fx: 8 },
                { label: 'Rupiah +10%', ihsg: -4, fx: 10 },
                { label: 'Reli +10%', ihsg: 10, fx: -2 },
              ].map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    setIhsgShockPct(preset.ihsg);
                    setFxShockPct(preset.fx);
                  }}
                  className={`h-7 px-2.5 rounded-md border text-xs font-medium whitespace-nowrap shrink-0 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6C7CFF]/40 ${
                    ihsgShockPct === preset.ihsg && fxShockPct === preset.fx
                      ? 'bg-[#4F5FEF] dark:bg-[#6C7CFF] border-[#4F5FEF] dark:border-[#6C7CFF] text-white'
                      : 'border-[#E2E7F0] dark:border-[#232A3B] bg-[#F1F4F9] dark:bg-[#0B0D13] text-[#475569] dark:text-[#8C95AA] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  setIhsgShockPct(0);
                  setFxShockPct(0);
                }}
                className="wt-btn-secondary h-7 px-2.5"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset</span>
              </button>
            </div>
          }
        />

        <div className="p-4 grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Interactive Controls & Projected KPIs */}
          <div className="space-y-4">
            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <label htmlFor="stress-ihsg-slider" className="font-medium">
                  Skenario Perubahan IHSG (%)
                </label>
                <span
                  className={`font-mono tabular-nums font-semibold ${
                    ihsgShockPct >= 0 ? 'text-[#1FD195]' : 'text-[#F05A66]'
                  }`}
                >
                  {formatPct(ihsgShockPct, 0)}
                </span>
              </div>
              <input
                id="stress-ihsg-slider"
                type="range"
                min={-25}
                max={15}
                step={1}
                value={ihsgShockPct}
                onChange={(e) => setIhsgShockPct(Number(e.target.value))}
                className="w-full accent-[#6C7CFF] cursor-pointer"
              />
              <div className="flex justify-between text-[10px] font-mono text-[#52657D] dark:text-[#8C95AA]">
                <span>-25%</span>
                <span>0%</span>
                <span>+15%</span>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <label htmlFor="stress-fx-slider" className="font-medium">
                  Skenario Pergerakan USD/IDR (%)
                </label>
                <span
                  className={`font-mono tabular-nums font-semibold ${
                    fxShockPct <= 0 ? 'text-[#1FD195]' : 'text-[#E5A93B]'
                  }`}
                >
                  {formatPct(fxShockPct, 0)}
                </span>
              </div>
              <input
                id="stress-fx-slider"
                type="range"
                min={-10}
                max={15}
                step={1}
                value={fxShockPct}
                onChange={(e) => setFxShockPct(Number(e.target.value))}
                className="w-full accent-[#6C7CFF] cursor-pointer"
              />
              <div className="flex justify-between text-[10px] font-mono text-[#52657D] dark:text-[#8C95AA]">
                <span>-10% (Menguat)</span>
                <span>0%</span>
                <span>+15% (Melemah)</span>
              </div>
            </div>

            <div className="pt-3 border-t border-[#D6E0EB] dark:border-[#26384D] space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-[#52657D] dark:text-[#8C95AA]">Nilai Portofolio Proyeksi</span>
                <span
                  data-testid="stress-projected-total"
                  className="font-mono tabular-nums font-bold text-sm"
                >
                  {formatIDR(stress.projectedTotalValue)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#52657D] dark:text-[#8C95AA]">Estimasi Dampak Ekuitas</span>
                <span
                  data-testid="stress-equity-delta"
                  className={`font-mono tabular-nums font-semibold ${
                    stress.equityDeltaIdr >= 0 ? 'text-[#1FD195]' : 'text-[#F05A66]'
                  }`}
                >
                  {formatIDR(stress.equityDeltaIdr, true)} ({formatPct(stress.portfolioDeltaPct)})
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#52657D] dark:text-[#8C95AA]">Rasio Kas RDN Pasca-Shock</span>
                <span className="font-mono tabular-nums font-medium">
                  {stress.postShockCashPct.toFixed(1)}%
                </span>
              </div>
            </div>
          </div>

          {/* Per-Holding Shock Impact Table */}
          <div className="lg:col-span-2 overflow-x-auto border border-[#E2E7F0] dark:border-[#232A3B] rounded-md">
            <table className="w-full text-xs">
              <thead>
                <tr className="wt-table-head">
                  <th className="text-left px-3 py-2 font-medium">Emiten</th>
                  <th className="text-left px-3 py-2 font-medium">Sektor</th>
                  <th className="text-right px-3 py-2 font-medium">Beta 1Y</th>
                  <th className="text-right px-3 py-2 font-medium">Bobot</th>
                  <th className="text-right px-3 py-2 font-medium">Shock (%)</th>
                  <th className="text-right px-3 py-2 font-medium">Dampak (IDR)</th>
                  <th className="text-right px-3 py-2 font-medium">Nilai Proyeksi</th>
                </tr>
              </thead>
              <tbody>
                {stress.holdingsImpact.map((h) => (
                  <tr key={h.symbol} className="wt-table-row">
                    <td className="px-3 py-2 font-mono font-semibold">
                      <Link to={`/stocks/${h.symbol}`} className="text-[#6C7CFF] hover:underline">
                        {h.symbol}
                      </Link>
                    </td>
                    <td className="px-3 py-2 text-[#52657D] dark:text-[#8C95AA]">{h.sectorName}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{h.beta.toFixed(2)}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">
                      {h.weightPct.toFixed(1)}%
                    </td>
                    <td
                      className={`px-3 py-2 text-right font-mono tabular-nums ${
                        h.estimatedShockPct >= 0 ? 'text-[#1FD195]' : 'text-[#F05A66]'
                      }`}
                    >
                      {formatPct(h.estimatedShockPct)}
                    </td>
                    <td
                      className={`px-3 py-2 text-right font-mono tabular-nums font-medium ${
                        h.projectedDeltaIdr >= 0 ? 'text-[#1FD195]' : 'text-[#F05A66]'
                      }`}
                    >
                      {formatIDR(h.projectedDeltaIdr, true)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">
                      {formatIDR(h.projectedValue)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </Panel>

      {/* Multi-Factor Holdings Attribution Table */}
      <Panel>
        <SectionHeader
          title="Matriks Atribusi Posisi & Overlay Fundamental"
          meta={[`${sortedAttribution.length} Emiten Aktif`, `Basis ${analysis.dates.length} hari bursa`]}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="attr-sort-select" className="sr-only">
                Urutkan matriks atribusi
              </label>
              <select
                id="attr-sort-select"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as AttributionSortKey)}
                className="wt-select"
              >
                <option value="weightPct">Urut: Bobot (%)</option>
                <option value="marketValue">Urut: Nilai Pasar</option>
                <option value="dailyChangePct">Urut: Perubahan Harian</option>
                <option value="unrealizedPnl">Urut: Unrealized P/L</option>
                <option value="contributionBps">Urut: Kontribusi (bps)</option>
                <option value="beta1y">Urut: Beta 1Y</option>
              </select>

              <button
                type="button"
                onClick={handleExportCsv}
                className="wt-btn-secondary"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Unduh CSV</span>
              </button>
            </div>
          }
        />
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="wt-table-head">
                <th className="text-left px-4 py-2.5 font-medium">Emiten</th>
                <th className="text-right px-3 py-2.5 font-medium">Lot</th>
                <th className="text-right px-3 py-2.5 font-medium">Bobot</th>
                <th className="text-right px-3 py-2.5 font-medium">Nilai Pasar</th>
                <th className="text-right px-3 py-2.5 font-medium">1H (%)</th>
                <th className="text-right px-3 py-2.5 font-medium">Unrealized P/L</th>
                <th className="text-right px-3 py-2.5 font-medium">Kontribusi</th>
                <th className="text-right px-3 py-2.5 font-medium">Beta</th>
                <th className="text-right px-3 py-2.5 font-medium">PER</th>
                <th className="text-right px-3 py-2.5 font-medium">ROE</th>
                <th className="text-right px-4 py-2.5 font-medium">RSI(14)</th>
              </tr>
            </thead>
            <tbody>
              {sortedAttribution.map((row) => (
                <tr key={row.symbol} className="wt-table-row">
                  <td className="px-4 py-2.5">
                    <Link to={`/stocks/${row.symbol}`} className="font-mono font-semibold text-[#6C7CFF] hover:underline">
                      {row.symbol}
                    </Link>
                    <div className="text-[11px] text-[#52657D] dark:text-[#8C95AA] truncate max-w-[170px]">
                      {row.sectorName}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                    {row.lots.toLocaleString('id-ID')}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                    {row.weightPct.toFixed(1)}%
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums font-medium">
                    {formatIDR(row.marketValue)}
                  </td>
                  <td
                    className={`px-3 py-2.5 text-right font-mono tabular-nums ${
                      row.dailyChangePct >= 0 ? 'text-[#1FD195]' : 'text-[#F05A66]'
                    }`}
                  >
                    {formatPct(row.dailyChangePct)}
                  </td>
                  <td
                    className={`px-3 py-2.5 text-right font-mono tabular-nums ${
                      row.unrealizedPnl >= 0 ? 'text-[#1FD195]' : 'text-[#F05A66]'
                    }`}
                  >
                    {formatIDR(row.unrealizedPnl, true)} ({formatPct(row.unrealizedPnlPct)})
                  </td>
                  <td
                    className={`px-3 py-2.5 text-right font-mono tabular-nums font-medium ${
                      row.contributionBps >= 0 ? 'text-[#1FD195]' : 'text-[#F05A66]'
                    }`}
                  >
                    {row.contributionBps >= 0 ? '+' : ''}
                    {row.contributionBps.toFixed(0)} bps
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                    {row.beta1y.toFixed(2)}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                    {row.per !== null ? `${row.per.toFixed(1)}x` : '—'}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                    {row.roePct !== null ? `${row.roePct.toFixed(1)}%` : '—'}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                    {row.rsi14 !== null ? row.rsi14.toFixed(1) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}
