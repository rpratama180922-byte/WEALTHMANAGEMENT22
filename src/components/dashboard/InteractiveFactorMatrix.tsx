import React, { useMemo, useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { RotateCcw, ArrowUpRight, ArrowDownRight, ExternalLink } from 'lucide-react';
import { useTerminal, type StockSummary } from '../../context/TerminalContext.tsx';
import { Panel, SectionHeader, MetricStrip, SegmentedControl, EChartBox, EmptyState } from '../ui/TerminalPrimitives.tsx';
import { formatIDR, formatCompactIDR, formatPct } from '../../lib/finance.ts';
import {
  buildFactorScatterDataset,
  computeMarketBreadthSnapshot,
  type FactorPresetKey,
  type UniverseFilterKey,
} from '../../lib/analytics.ts';

const PRESET_OPTIONS: Array<{ key: FactorPresetKey; label: string }> = [
  { key: 'VALUATION_QUALITY', label: 'PER vs ROE (Valuasi vs Kualitas)' },
  { key: 'RISK_MOMENTUM', label: 'Beta vs Momentum 20H' },
  { key: 'PBV_YIELD', label: 'PBV vs Dividend Yield' },
];

const UNIVERSE_OPTIONS: Array<{ key: UniverseFilterKey; label: string }> = [
  { key: 'ALL', label: 'Semua' },
  { key: 'LQ45', label: 'LQ45' },
  { key: 'IDX30', label: 'IDX30' },
  { key: 'IDX80', label: 'IDX80' },
  { key: 'SYARIAH', label: 'Syariah' },
];

export function InteractiveFactorMatrix({
  stocks,
  selectedSector,
  onSelectSector,
}: {
  stocks: StockSummary[];
  selectedSector: string;
  onSelectSector: (sector: string) => void;
}) {
  const { theme } = useTerminal();
  const isDark = theme === 'dark';

  const [preset, setPreset] = useState<FactorPresetKey>('VALUATION_QUALITY');
  const [universe, setUniverse] = useState<UniverseFilterKey>('ALL');
  const [selectedSymbol, setSelectedSymbol] = useState<string>('BBCA');

  const breadth = useMemo(() => computeMarketBreadthSnapshot(stocks), [stocks]);

  const scatter = useMemo(
    () => buildFactorScatterDataset(stocks, preset, universe, selectedSector),
    [stocks, preset, universe, selectedSector]
  );

  useEffect(() => {
    if (scatter.points.length > 0 && !scatter.points.some((p) => p.symbol === selectedSymbol)) {
      setSelectedSymbol(scatter.points[0].symbol);
    }
  }, [scatter.points, selectedSymbol]);

  const inspectedStock = useMemo(
    () => stocks.find((s) => s.symbol === selectedSymbol) ?? stocks[0] ?? null,
    [stocks, selectedSymbol]
  );

  const scatterOption = useMemo(() => {
    const maxMcap = Math.max(1, ...scatter.points.map((p) => p.marketCap));

    const dataPoints = scatter.points.map((p) => {
      const ratio = Math.sqrt(p.marketCap / maxMcap);
      const size = Math.max(12, Math.min(44, 12 + ratio * 32));
      const isSelected = p.symbol === selectedSymbol;
      return {
        name: p.symbol,
        value: [p.x, p.y, p.marketCap, p.changePct, p.symbol],
        symbolSize: size,
        itemStyle: {
          color:
            p.changePct > 0.05
              ? isDark
                ? 'rgba(22, 163, 123, 0.85)'
                : 'rgba(16, 150, 112, 0.82)'
              : p.changePct < -0.05
                ? isDark
                  ? 'rgba(225, 91, 100, 0.85)'
                  : 'rgba(217, 67, 78, 0.82)'
                : isDark
                  ? 'rgba(145, 161, 181, 0.75)'
                  : 'rgba(100, 116, 139, 0.72)',
          borderColor: isSelected ? '#6C7CFF' : isDark ? '#0F1B2C' : '#FFFFFF',
          borderWidth: isSelected ? 2.5 : 1,
        },
        label: {
          show: size >= 18 || isSelected,
          position: 'top',
          formatter: p.symbol,
          fontSize: 10,
          fontFamily: '"JetBrains Mono", monospace',
          fontWeight: isSelected ? 700 : 500,
          color: isSelected ? '#6C7CFF' : isDark ? '#D5DFEC' : '#17263A',
        },
      };
    });

    return {
      grid: { left: 54, right: 24, top: 28, bottom: 44 },
      tooltip: {
        trigger: 'item',
        backgroundColor: isDark ? '#0E1A2B' : '#FFFFFF',
        borderColor: isDark ? '#26384D' : '#D6E0EB',
        textStyle: { color: isDark ? '#F1F5F9' : '#17263A', fontSize: 12 },
        formatter: (params: { data?: { name?: string; value?: [number, number, number, number, string] } }) => {
          const sym = params?.data?.name;
          const pt = scatter.points.find((item) => item.symbol === sym);
          if (!pt) return '';
          const chgColor = pt.changePct >= 0 ? '#1FD195' : '#F05A66';
          return `
            <div style="min-width:190px;font-family:'Plus Jakarta Sans',sans-serif;">
              <div style="display:flex;justify-content:space-between;align-items:center;font-weight:700;">
                <span style="color:#6C7CFF;font-family:'JetBrains Mono',monospace;">${pt.symbol}</span>
                <span style="color:${chgColor};font-family:'JetBrains Mono',monospace;">${formatPct(pt.changePct)}</span>
              </div>
              <div style="font-size:11px;margin-bottom:6px;opacity:0.85;">${pt.sectorName}</div>
              <div style="display:grid;grid-template-columns:1fr auto;gap:2px 12px;font-size:11px;">
                <span>${scatter.xLabel}</span><strong style="font-family:'JetBrains Mono',monospace;">${pt.x}</strong>
                <span>${scatter.yLabel}</span><strong style="font-family:'JetBrains Mono',monospace;">${pt.y}</strong>
                <span>Harga</span><strong style="font-family:'JetBrains Mono',monospace;">${formatIDR(pt.close)}</strong>
                <span>Kapitalisasi</span><strong style="font-family:'JetBrains Mono',monospace;">${formatCompactIDR(pt.marketCap)}</strong>
              </div>
            </div>
          `;
        },
      },
      xAxis: {
        type: 'value',
        name: scatter.xLabel,
        nameLocation: 'middle',
        nameGap: 26,
        scale: true,
        splitLine: { lineStyle: { color: isDark ? '#1E2538' : '#EBF0F5' } },
      },
      yAxis: {
        type: 'value',
        name: scatter.yLabel,
        nameLocation: 'middle',
        nameGap: 38,
        scale: true,
        splitLine: { lineStyle: { color: isDark ? '#1E2538' : '#EBF0F5' } },
      },
      series: [
        {
          type: 'scatter',
          data: dataPoints,
          markLine:
            scatter.points.length >= 2
              ? {
                  silent: true,
                  symbol: 'none',
                  lineStyle: {
                    type: 'dashed',
                    color: isDark ? '#323C54' : '#94A3B8',
                    width: 1,
                  },
                  label: {
                    fontSize: 10,
                    fontFamily: '"JetBrains Mono", monospace',
                    color: isDark ? '#8C95AA' : '#52657D',
                  },
                  data: [
                    { xAxis: scatter.medianX, name: `Med ${scatter.medianX}` },
                    { yAxis: scatter.medianY, name: `Med ${scatter.medianY}` },
                  ],
                }
              : undefined,
        },
      ],
    };
  }, [scatter, selectedSymbol, isDark]);

  const handleScatterClick = (params: Record<string, unknown>) => {
    const name = typeof params.name === 'string' ? params.name : null;
    if (name && stocks.some((s) => s.symbol === name)) {
      setSelectedSymbol(name);
    }
  };

  const range52wPct = useMemo(() => {
    if (!inspectedStock || !inspectedStock.high52w || !inspectedStock.low52w) return null;
    const span = inspectedStock.high52w - inspectedStock.low52w;
    if (span <= 0) return 50;
    return Math.max(0, Math.min(100, ((inspectedStock.close - inspectedStock.low52w) / span) * 100));
  }, [inspectedStock]);

  return (
    <div className="space-y-4">
      {/* IDX Market Breadth & Technical Regime Strip */}
      <MetricStrip
        columns={6}
        items={[
          {
            label: 'Keluasan Pasar (Breadth)',
            value: `${breadth.advancers} / ${breadth.unchanged} / ${breadth.decliners}`,
            subValue: `A/D Ratio: ${breadth.adRatio !== null ? breadth.adRatio.toFixed(2) : '—'}`,
          },
          {
            label: 'Cap-Weighted Move',
            value: formatPct(breadth.capWeightedChangePct),
            tone: breadth.capWeightedChangePct >= 0 ? 'positive' : 'negative',
            subValue: `${breadth.totalStocks} emiten utama`,
          },
          {
            label: 'Total Likuiditas BEI',
            value: formatCompactIDR(breadth.totalTradingValue),
            subValue: `Kap: ${formatCompactIDR(breadth.totalMarketCap)}`,
          },
          {
            label: 'Sinyal Golden Cross',
            value: `${breadth.goldenCrossCount} Emiten`,
            tone: 'positive',
            subValue: 'SMA50 > SMA200',
          },
          {
            label: 'Volume Breakout',
            value: `${breadth.volumeBreakoutCount} Emiten`,
            subValue: 'Lonjakan likuiditas harian',
          },
          {
            label: 'Ekstrem RSI (14)',
            value: `${breadth.rsiOverboughtCount} OB / ${breadth.rsiOversoldCount} OS`,
            tone: 'warning',
            subValue: 'RSI >= 70 · RSI <= 30',
          },
        ]}
      />

      {/* Main Split: Factor Scatter Matrix (2 cols) + Sector Leaderboard (1 col) */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <Panel className="xl:col-span-2">
          <SectionHeader
            title="Peta Valuasi & Performa Saham BEI (Value vs Growth)"
            meta={[
              `${scatter.points.length} Emiten`,
              `Median ${scatter.xLabel}: ${scatter.medianX}`,
              `Median ${scatter.yLabel}: ${scatter.medianY}`,
            ]}
            actions={
              <div className="flex flex-wrap items-center gap-2">
                {selectedSector !== 'ALL' && (
                  <button
                    type="button"
                    onClick={() => onSelectSector('ALL')}
                    className="wt-btn-secondary"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Reset Sektor</span>
                  </button>
                )}

                <label htmlFor="factor-preset-select" className="sr-only">
                  Pilih pasangan faktor analisis
                </label>
                <select
                  id="factor-preset-select"
                  value={preset}
                  onChange={(e) => setPreset(e.target.value as FactorPresetKey)}
                  className="wt-select"
                >
                  {PRESET_OPTIONS.map((opt) => (
                    <option key={opt.key} value={opt.key}>
                      {opt.label}
                    </option>
                  ))}
                </select>

                <SegmentedControl
                  value={universe}
                  onChange={setUniverse}
                  ariaLabel="Filter indeks semesta"
                  options={UNIVERSE_OPTIONS.map((u) => ({ value: u.key, label: u.label }))}
                />
              </div>
            }
          />
          <div className="p-3">
            {scatter.points.length > 0 ? (
              <EChartBox
                option={scatterOption}
                height={360}
                testId="factor-scatter-chart"
                onChartClick={handleScatterClick}
              />
            ) : (
              <EmptyState
                title="Tidak Ada Emiten Memenuhi Filter"
                description="Sesuaikan filter indeks atau reset pilihan sektor untuk menampilkan distribusi faktor."
                actionLabel="Reset Filter"
                onAction={() => {
                  setUniverse('ALL');
                  onSelectSector('ALL');
                }}
              />
            )}
            <div className="mt-2 pt-2 border-t border-[#D6E0EB] dark:border-[#26384D] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#52657D] dark:text-[#8C95AA]">
              <span>Ukuran gelembung proporsional terhadap kapitalisasi pasar · Garis putus-putus menandai kuadran median</span>
              <span>Klik titik saham untuk inspeksi fundamental & teknikal</span>
            </div>
          </div>
        </Panel>

        {/* Sector Cross-Filter Leaderboard */}
        <Panel>
          <SectionHeader
            title="Peringkat Kinerja Sektor IDX-IC"
            meta={[selectedSector === 'ALL' ? 'Klik baris untuk filter' : `Filter: ${selectedSector}`]}
          />
          <div className="divide-y divide-[#D6E0EB]/60 dark:divide-[#26384D]/60 max-h-[430px] overflow-y-auto">
            {breadth.sectors.map((sec) => {
              const isSelected = selectedSector === sec.sectorName;
              const isPos = sec.weightedChangePct >= 0;
              return (
                <button
                  key={sec.sectorName}
                  type="button"
                  onClick={() => onSelectSector(isSelected ? 'ALL' : sec.sectorName)}
                  className={`w-full px-4 py-2.5 text-left transition-colors flex items-center justify-between gap-2 ${
                    isSelected
                      ? 'bg-[#6C7CFF]/12 dark:bg-[#6C7CFF]/20'
                      : 'hover:bg-[#F5F7FA] dark:hover:bg-[#1B2030]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-[#17263A] dark:text-[#F1F5F9] truncate">
                        {sec.sectorName}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#52657D] dark:text-[#8C95AA] mt-0.5 font-mono tabular-nums">
                      {sec.stockCount} emiten · Avg PER {sec.avgPer !== null ? `${sec.avgPer.toFixed(1)}x` : '—'} · Lik {formatCompactIDR(sec.totalTradingValue)}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div
                      className={`font-mono tabular-nums text-xs font-semibold flex items-center justify-end gap-0.5 ${
                        isPos ? 'text-[#1FD195]' : 'text-[#F05A66]'
                      }`}
                    >
                      {isPos ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownRight className="w-3 h-3" />}
                      <span>{formatPct(sec.weightedChangePct)}</span>
                    </div>
                    <div className="text-[10px] font-mono tabular-nums text-[#52657D] dark:text-[#8C95AA]">
                      Top: {sec.topMoverSymbol} ({formatPct(sec.topMoverChangePct, 1)})
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </Panel>
      </div>

      {/* Live Selected Emiten Quick Inspector */}
      {inspectedStock && (
        <Panel>
          <SectionHeader
            title={`Inspektor Cepat Emiten: ${inspectedStock.symbol} — ${inspectedStock.name}`}
            meta={[
              inspectedStock.sectorName,
              inspectedStock.industryName,
              inspectedStock.indicesMembership.join(' / ') || 'Papan Utama',
            ]}
            actions={
              <div className="flex items-center gap-2">
                <Link
                  to={`/technical?symbol=${inspectedStock.symbol}`}
                  className="wt-btn-secondary"
                >
                  <span>Chart Teknikal</span>
                </Link>
                <Link
                  to={`/stocks/${inspectedStock.symbol}`}
                  className="wt-btn-primary"
                >
                  <span>Profil Lengkap</span>
                  <ExternalLink className="w-3 h-3" />
                </Link>
              </div>
            }
          />
          <div className="p-4 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-4 text-xs">
            <div>
              <div className="text-[#52657D] dark:text-[#8C95AA]">Harga Terkini</div>
              <div className="font-mono tabular-nums text-sm font-bold mt-0.5">
                {formatIDR(inspectedStock.close)}
              </div>
              <div
                className={`font-mono tabular-nums text-[11px] font-medium ${
                  inspectedStock.changePct >= 0 ? 'text-[#1FD195]' : 'text-[#F05A66]'
                }`}
              >
                {formatPct(inspectedStock.changePct)}
              </div>
            </div>

            <div>
              <div className="text-[#52657D] dark:text-[#8C95AA]">Kapitalisasi Pasar</div>
              <div className="font-mono tabular-nums font-semibold mt-0.5">
                {formatCompactIDR(inspectedStock.marketCap)}
              </div>
              <div className="font-mono tabular-nums text-[11px] text-[#52657D] dark:text-[#8C95AA]">
                Nilai: {formatCompactIDR(inspectedStock.tradingValue)}
              </div>
            </div>

            <div>
              <div className="text-[#52657D] dark:text-[#8C95AA]">PER / PBV</div>
              <div className="font-mono tabular-nums font-semibold mt-0.5">
                {inspectedStock.ratios?.per !== null && inspectedStock.ratios?.per !== undefined
                  ? `${inspectedStock.ratios.per.toFixed(1)}x`
                  : '—'}
                {' / '}
                {inspectedStock.ratios?.pbv !== null && inspectedStock.ratios?.pbv !== undefined
                  ? `${inspectedStock.ratios.pbv.toFixed(2)}x`
                  : '—'}
              </div>
              <div className="font-mono tabular-nums text-[11px] text-[#52657D] dark:text-[#8C95AA]">
                EV/EBITDA: {inspectedStock.ratios?.evEbitda?.toFixed(1) ?? '—'}x
              </div>
            </div>

            <div>
              <div className="text-[#52657D] dark:text-[#8C95AA]">ROE / Net Margin</div>
              <div className="font-mono tabular-nums font-semibold mt-0.5">
                {inspectedStock.ratios?.roePct !== null && inspectedStock.ratios?.roePct !== undefined
                  ? `${inspectedStock.ratios.roePct.toFixed(1)}%`
                  : '—'}
              </div>
              <div className="font-mono tabular-nums text-[11px] text-[#52657D] dark:text-[#8C95AA]">
                NPM: {inspectedStock.ratios?.netMarginPct?.toFixed(1) ?? '—'}%
              </div>
            </div>

            <div>
              <div className="text-[#52657D] dark:text-[#8C95AA]">Dividend Yield</div>
              <div className="font-mono tabular-nums font-semibold text-[#1FD195] mt-0.5">
                {inspectedStock.ratios?.dividendYieldPct !== null &&
                inspectedStock.ratios?.dividendYieldPct !== undefined
                  ? `${inspectedStock.ratios.dividendYieldPct.toFixed(2)}%`
                  : '—'}
              </div>
              <div className="font-mono tabular-nums text-[11px] text-[#52657D] dark:text-[#8C95AA]">
                DER: {inspectedStock.ratios?.der?.toFixed(2) ?? '—'}x
              </div>
            </div>

            <div>
              <div className="text-[#52657D] dark:text-[#8C95AA]">Beta 1Y &amp; Mom 20H</div>
              <div className="font-mono tabular-nums font-semibold mt-0.5">
                {inspectedStock.beta1y?.toFixed(2) ?? '—'}
              </div>
              <div className="font-mono tabular-nums text-[11px] text-[#52657D] dark:text-[#8C95AA]">
                Mom: {formatPct(inspectedStock.technicals.momentum20dPct)}
              </div>
            </div>

            <div>
              <div className="text-[#52657D] dark:text-[#8C95AA]">RSI (14) &amp; Tren</div>
              <div className="font-mono tabular-nums font-semibold mt-0.5">
                {inspectedStock.technicals.rsi14?.toFixed(1) ?? '—'}
              </div>
              <div className="text-[11px] text-[#52657D] dark:text-[#8C95AA]">
                {inspectedStock.technicals.goldenCross
                  ? 'Golden Cross'
                  : inspectedStock.technicals.deathCross
                    ? 'Death Cross'
                    : 'Netral'}
              </div>
            </div>

            <div>
              <div className="text-[#52657D] dark:text-[#8C95AA]">Rentang 52 Minggu</div>
              <div className="font-mono tabular-nums text-[11px] mt-1 flex justify-between">
                <span>{formatIDR(inspectedStock.low52w)}</span>
                <span>{formatIDR(inspectedStock.high52w)}</span>
              </div>
              <div className="mt-1 h-1.5 w-full rounded-sm bg-[#E2E7F0] dark:bg-[#26384D] overflow-hidden relative">
                {range52wPct !== null && (
                  <div
                    className="h-full bg-[#6C7CFF]"
                    style={{ width: `${range52wPct}%` }}
                  />
                )}
              </div>
            </div>
          </div>
        </Panel>
      )}
    </div>
  );
}
