import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { RotateCcw } from 'lucide-react';
import { useTerminal, type PortfolioRecord, type StockSummary } from '../../context/TerminalContext.tsx';
import { Panel, SectionHeader, EChartBox, EmptyState, SegmentedControl } from '../ui/TerminalPrimitives.tsx';
import { formatCompactIDR, formatIDR, formatPct } from '../../lib/finance.ts';
import {
  buildPortfolioXRay,
  type DividendYieldTierKey,
  type MarketCapTierKey,
} from '../../lib/portfolioXRay.ts';

type XRayActiveFilter =
  | { dimension: 'sector'; key: string; label: string }
  | { dimension: 'capTier'; key: MarketCapTierKey; label: string }
  | { dimension: 'yieldTier'; key: DividendYieldTierKey; label: string }
  | null;

const SECTOR_PALETTE = [
  '#6C7CFF',
  '#1FD195',
  '#22D3EE',
  '#E5A93B',
  '#8B5CF6',
  '#EC4899',
  '#F97316',
  '#64748B',
];

const CAP_COLORS: Record<MarketCapTierKey, string> = {
  MEGA_CAP: '#6C7CFF',
  LARGE_CAP: '#22D3EE',
  MID_CAP: '#1FD195',
  SMALL_CAP: '#E5A93B',
  CASH: '#64748B',
};

const YIELD_COLORS: Record<DividendYieldTierKey, string> = {
  HIGH_YIELD: '#1FD195',
  MODERATE_YIELD: '#6C7CFF',
  LOW_YIELD: '#22D3EE',
  NON_DIVIDEND: '#94A3B8',
  CASH: '#E5A93B',
};

export function AssetAllocationXRay({
  portfolio,
  stocks,
}: {
  portfolio: PortfolioRecord;
  stocks: StockSummary[];
}) {
  const { theme } = useTerminal();
  const isDark = theme === 'dark';

  const [includeCash, setIncludeCash] = useState<boolean>(false);
  const [activeFilter, setActiveFilter] = useState<XRayActiveFilter>(null);

  const analysis = useMemo(
    () => buildPortfolioXRay(portfolio, stocks, includeCash),
    [portfolio, stocks, includeCash]
  );

  const dominantCapTier = useMemo(() => {
    const eqTiers = analysis.marketCapTiers.filter((t) => t.key !== 'CASH' && t.valueIdr > 0);
    if (eqTiers.length === 0) return '—';
    return [...eqTiers].sort((a, b) => b.valueIdr - a.valueIdr)[0].label.split(' (')[0];
  }, [analysis.marketCapTiers]);

  const filteredHoldings = useMemo(() => {
    if (!activeFilter) return analysis.holdings;
    if (activeFilter.dimension === 'sector') {
      return analysis.holdings.filter((h) => h.sectorName === activeFilter.key);
    }
    if (activeFilter.dimension === 'capTier') {
      return analysis.holdings.filter((h) => h.marketCapTier === activeFilter.key);
    }
    return analysis.holdings.filter((h) => h.dividendYieldTier === activeFilter.key);
  }, [analysis.holdings, activeFilter]);

  const textMuted = isDark ? '#8C95AA' : '#475569';
  const gridLine = isDark ? '#1E2538' : '#E2E7F0';

  // 1. Sector Donut Option
  const sectorChartOption = useMemo(() => {
    const selectedSectorKey = activeFilter?.dimension === 'sector' ? activeFilter.key : null;
    return {
      animationDuration: 300,
      animationDurationUpdate: 300,
      tooltip: {
        trigger: 'item',
        formatter: (p: { name: string; value: number; percent: number }) =>
          `${p.name}<br/>${formatIDR(p.value)} (${p.percent.toFixed(1)}%)`,
      },
      series: [
        {
          name: 'Sektor BEI',
          type: 'pie',
          radius: ['46%', '74%'],
          center: ['50%', '50%'],
          avoidLabelOverlap: true,
          itemStyle: {
            borderRadius: 3,
            borderColor: isDark ? '#141824' : '#FFFFFF',
            borderWidth: 2,
          },
          label: {
            show: analysis.sectors.length <= 6,
            fontSize: 10,
            formatter: '{d}%',
            color: textMuted,
          },
          data: analysis.sectors.map((sec, idx) => ({
            name: sec.label,
            value: Math.round(sec.valueIdr),
            bucketKey: sec.key,
            selected: selectedSectorKey === sec.key,
            itemStyle: {
              color: sec.key === 'Kas RDN' ? '#64748B' : SECTOR_PALETTE[idx % SECTOR_PALETTE.length],
              opacity: selectedSectorKey && selectedSectorKey !== sec.key ? 0.35 : 1,
            },
          })),
        },
      ],
    };
  }, [analysis.sectors, activeFilter, isDark, textMuted]);

  // 2. Market Cap Tier Horizontal Bar Option
  const capChartOption = useMemo(() => {
    const selectedCapKey = activeFilter?.dimension === 'capTier' ? activeFilter.key : null;
    const rows = [...analysis.marketCapTiers].reverse();
    return {
      animationDuration: 300,
      animationDurationUpdate: 300,
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: (params: Array<{ dataIndex: number }>) => {
          const item = rows[params[0]?.dataIndex ?? 0];
          if (!item) return '';
          return `${item.label}<br/>Bobot: ${item.weightPct.toFixed(1)}%<br/>Nilai: ${formatIDR(item.valueIdr)}<br/>Emiten: ${item.count}`;
        },
      },
      grid: { left: 10, right: 48, top: 10, bottom: 16, containLabel: true },
      xAxis: {
        type: 'value',
        max: 100,
        axisLabel: { formatter: '{value}%', fontSize: 10, color: textMuted },
        splitLine: { lineStyle: { color: gridLine } },
      },
      yAxis: {
        type: 'category',
        data: rows.map((r) => r.label.replace('Rp ', '')),
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { fontSize: 10.5, color: isDark ? '#CBD5E1' : '#0F172A' },
      },
      series: [
        {
          name: 'Kapitalisasi Pasar',
          type: 'bar',
          barWidth: 18,
          data: rows.map((r) => ({
            value: r.weightPct,
            bucketKey: r.key,
            bucketLabel: r.label,
            itemStyle: {
              color: CAP_COLORS[r.key],
              borderRadius: [0, 3, 3, 0],
              opacity: selectedCapKey && selectedCapKey !== r.key ? 0.35 : 1,
            },
          })),
          label: {
            show: true,
            position: 'right',
            fontSize: 10,
            fontFamily: '"JetBrains Mono", monospace',
            color: textMuted,
            formatter: (p: { value: number }) => `${p.value.toFixed(1)}%`,
          },
        },
      ],
    };
  }, [analysis.marketCapTiers, activeFilter, isDark, textMuted, gridLine]);

  // 3. Dividend Yield Tier Vertical Bar Option
  const yieldChartOption = useMemo(() => {
    const selectedYieldKey = activeFilter?.dimension === 'yieldTier' ? activeFilter.key : null;
    const rows = analysis.dividendYieldTiers;
    return {
      animationDuration: 300,
      animationDurationUpdate: 300,
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: (params: Array<{ dataIndex: number }>) => {
          const item = rows[params[0]?.dataIndex ?? 0];
          if (!item) return '';
          return `${item.label}<br/>Bobot: ${item.weightPct.toFixed(1)}%<br/>Nilai: ${formatIDR(item.valueIdr)}<br/>Emiten: ${item.count}`;
        },
      },
      grid: { left: 10, right: 12, top: 24, bottom: 28, containLabel: true },
      xAxis: {
        type: 'category',
        data: rows.map((r) =>
          r.key === 'HIGH_YIELD'
            ? '>=5%'
            : r.key === 'MODERATE_YIELD'
              ? '2.5–5%'
              : r.key === 'LOW_YIELD'
                ? '<2.5%'
                : r.key === 'NON_DIVIDEND'
                  ? '0%'
                  : 'Kas'
        ),
        axisLine: { lineStyle: { color: gridLine } },
        axisTick: { show: false },
        axisLabel: { fontSize: 10.5, color: isDark ? '#CBD5E1' : '#0F172A' },
      },
      yAxis: {
        type: 'value',
        max: 100,
        axisLabel: { formatter: '{value}%', fontSize: 10, color: textMuted },
        splitLine: { lineStyle: { color: gridLine } },
      },
      series: [
        {
          name: 'Dividend Yield',
          type: 'bar',
          barWidth: 28,
          data: rows.map((r) => ({
            value: r.weightPct,
            bucketKey: r.key,
            bucketLabel: r.label,
            itemStyle: {
              color: YIELD_COLORS[r.key],
              borderRadius: [3, 3, 0, 0],
              opacity: selectedYieldKey && selectedYieldKey !== r.key ? 0.35 : 1,
            },
          })),
          label: {
            show: true,
            position: 'top',
            fontSize: 10,
            fontFamily: '"JetBrains Mono", monospace',
            color: textMuted,
            formatter: (p: { value: number }) => `${p.value.toFixed(1)}%`,
          },
        },
      ],
    };
  }, [analysis.dividendYieldTiers, activeFilter, isDark, textMuted, gridLine]);

  const toggleSectorFilter = (key: string, label: string) => {
    if (key === 'Kas RDN') return;
    setActiveFilter((prev) =>
      prev?.dimension === 'sector' && prev.key === key ? null : { dimension: 'sector', key, label }
    );
  };

  const toggleCapFilter = (key: MarketCapTierKey, label: string) => {
    if (key === 'CASH') return;
    setActiveFilter((prev) =>
      prev?.dimension === 'capTier' && prev.key === key ? null : { dimension: 'capTier', key, label }
    );
  };

  const toggleYieldFilter = (key: DividendYieldTierKey, label: string) => {
    if (key === 'CASH') return;
    setActiveFilter((prev) =>
      prev?.dimension === 'yieldTier' && prev.key === key ? null : { dimension: 'yieldTier', key, label }
    );
  };

  return (
    <Panel testId="asset-allocation-xray">
      <SectionHeader
        title="Asset Allocation X-Ray — Bedah Sebaran Portfolio Anda"
        meta={[
          portfolio.name,
          `${analysis.activeHoldingsCount} Emiten Aktif`,
          `HHI ${analysis.herfindahlIndex} · ${analysis.diversificationLabel}`,
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {activeFilter && (
              <button
                type="button"
                onClick={() => setActiveFilter(null)}
                className="wt-btn-secondary"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset Filter X-Ray</span>
              </button>
            )}

            <SegmentedControl
              value={includeCash ? 'CASH' : 'EQUITY'}
              onChange={(val) => setIncludeCash(val === 'CASH')}
              ariaLabel="Basis perhitungan alokasi X-Ray"
              options={[
                { value: 'EQUITY', label: 'Ekuitas Saham' },
                { value: 'CASH', label: 'Termasuk Kas RDN' },
              ]}
            />
          </div>
        }
      />

      {analysis.activeHoldingsCount === 0 && analysis.cashBalance <= 0 ? (
        <div className="p-6">
          <EmptyState
            title="Belum Ada Aset untuk Dianalisis"
            description="Catat transaksi beli saham atau setoran kas RDN agar Asset Allocation X-Ray dapat memetakan eksposur sektor, kapitalisasi, dan dividen portofolio Anda."
          />
        </div>
      ) : (
        <>
          {/* 4-Column Hairline Executive Summary Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border-b border-[#E2E7F0] dark:border-[#232A3B] divide-y sm:divide-y-0 sm:divide-x divide-[#E2E7F0] dark:divide-[#232A3B]">
            <div className="px-4 py-3">
              <div className="text-[11px] text-[#475569] dark:text-[#8C95AA]">
                {includeCash ? 'Total Nilai Portofolio (Incl. Kas)' : 'Total Nilai Ekuitas Saham'}
              </div>
              <div className="font-mono tabular-nums text-base font-bold text-[#0F172A] dark:text-[#F1F5F9] mt-0.5">
                {formatIDR(analysis.basisTotalValue)}
              </div>
              <div className="text-[11px] font-mono tabular-nums text-[#475569] dark:text-[#8C95AA] mt-0.5">
                Kas RDN: {formatCompactIDR(analysis.cashBalance)}
              </div>
            </div>

            <div className="px-4 py-3">
              <div className="text-[11px] text-[#475569] dark:text-[#8C95AA]">
                Proyeksi Dividen Tahunan
              </div>
              <div className="font-mono tabular-nums text-base font-bold text-[#0D946C] dark:text-[#1FD195] mt-0.5">
                {formatIDR(analysis.estimatedAnnualDividendIdr)}
              </div>
              <div className="text-[11px] font-mono tabular-nums text-[#475569] dark:text-[#8C95AA] mt-0.5">
                Weighted Yield: {analysis.weightedDividendYieldPct.toFixed(2)}% p.a.
              </div>
            </div>

            <div className="px-4 py-3">
              <div className="text-[11px] text-[#475569] dark:text-[#8C95AA]">
                Rata-rata Kapitalisasi Bobot
              </div>
              <div className="font-mono tabular-nums text-base font-bold text-[#0F172A] dark:text-[#F1F5F9] mt-0.5">
                {analysis.weightedMarketCapIdr > 0 ? formatCompactIDR(analysis.weightedMarketCapIdr) : '—'}
              </div>
              <div className="text-[11px] text-[#475569] dark:text-[#8C95AA] mt-0.5">
                Dominan: <strong className="text-[#0F172A] dark:text-[#F1F5F9]">{dominantCapTier}</strong>
              </div>
            </div>

            <div className="px-4 py-3">
              <div className="text-[11px] text-[#475569] dark:text-[#8C95AA]">
                Konsentrasi Posisi Terbesar
              </div>
              <div className="font-mono tabular-nums text-base font-bold text-[#0F172A] dark:text-[#F1F5F9] mt-0.5">
                {analysis.topHoldingSymbol ? `${analysis.topHoldingSymbol} · ${analysis.topHoldingWeightPct.toFixed(1)}%` : '—'}
              </div>
              <div className="text-[11px] text-[#475569] dark:text-[#8C95AA] mt-0.5">
                HHI {analysis.herfindahlIndex} · {analysis.diversificationLabel}
              </div>
            </div>
          </div>

          {/* 3 Synchronized Dynamic ECharts Breakdown Cards */}
          <div className="grid grid-cols-1 xl:grid-cols-3 border-b border-[#E2E7F0] dark:border-[#232A3B] divide-y xl:divide-y-0 xl:divide-x divide-[#E2E7F0] dark:divide-[#232A3B]">
            {/* Dimension 1: IDX Sectors */}
            <div className="p-4 space-y-3 min-w-0">
              <div className="xl:min-h-[34px]">
                <h3 className="font-heading text-xs font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                  1. Eksposur Sektor BEI
                </h3>
                <p className="text-[11px] text-[#475569] dark:text-[#8C95AA]">
                  Klik irisan atau baris untuk menyaring saham
                </p>
              </div>

              <EChartBox
                option={sectorChartOption}
                height={210}
                testId="xray-sector-chart"
                onChartClick={(params) => {
                  const d = params.data as { bucketKey?: string; name?: string } | undefined;
                  if (d?.bucketKey) toggleSectorFilter(d.bucketKey, d.name ?? d.bucketKey);
                }}
              />

              <div className="space-y-1 text-xs">
                {analysis.sectors.map((sec, idx) => {
                  const isSel = activeFilter?.dimension === 'sector' && activeFilter.key === sec.key;
                  const dotColor = sec.key === 'Kas RDN' ? '#64748B' : SECTOR_PALETTE[idx % SECTOR_PALETTE.length];
                  return (
                    <button
                      key={sec.key}
                      type="button"
                      disabled={sec.key === 'Kas RDN'}
                      onClick={() => toggleSectorFilter(sec.key, sec.label)}
                      className={`w-full flex items-center justify-between gap-2 px-2 py-1 rounded text-left transition-colors ${
                        isSel
                          ? 'bg-[#6C7CFF]/12 text-[#4F5FEF] dark:text-[#6C7CFF] font-semibold'
                          : 'hover:bg-[#F1F4F9] dark:hover:bg-[#1B2030]'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-sm shrink-0"
                          style={{ backgroundColor: dotColor }}
                          aria-hidden="true"
                        />
                        <span className="truncate">{sec.label}</span>
                      </span>
                      <span className="font-mono tabular-nums text-[11px] shrink-0">
                        {sec.weightPct.toFixed(1)}% · {formatCompactIDR(sec.valueIdr)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Dimension 2: Market Capitalization Tiers */}
            <div className="p-4 space-y-3 min-w-0">
              <div className="xl:min-h-[34px]">
                <h3 className="font-heading text-xs font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                  2. Tier Kapitalisasi Pasar
                </h3>
                <p className="text-[11px] text-[#475569] dark:text-[#8C95AA]">
                  Sebaran ukuran emiten Mega Cap (&gt;100T) hingga Small Cap
                </p>
              </div>

              <EChartBox
                option={capChartOption}
                height={210}
                testId="xray-cap-chart"
                onChartClick={(params) => {
                  const d = params.data as { bucketKey?: MarketCapTierKey; bucketLabel?: string } | undefined;
                  if (d?.bucketKey) toggleCapFilter(d.bucketKey, d.bucketLabel ?? d.bucketKey);
                }}
              />

              <div className="space-y-1 text-xs">
                {analysis.marketCapTiers.map((tier) => {
                  const isSel = activeFilter?.dimension === 'capTier' && activeFilter.key === tier.key;
                  return (
                    <button
                      key={tier.key}
                      type="button"
                      disabled={tier.key === 'CASH' || tier.count === 0}
                      onClick={() => toggleCapFilter(tier.key, tier.label)}
                      className={`w-full flex items-center justify-between gap-2 px-2 py-1 rounded text-left transition-colors disabled:opacity-50 ${
                        isSel
                          ? 'bg-[#6C7CFF]/12 text-[#4F5FEF] dark:text-[#6C7CFF] font-semibold'
                          : 'hover:bg-[#F1F4F9] dark:hover:bg-[#1B2030]'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-sm shrink-0"
                          style={{ backgroundColor: CAP_COLORS[tier.key] }}
                          aria-hidden="true"
                        />
                        <span className="truncate">{tier.label}</span>
                      </span>
                      <span className="font-mono tabular-nums text-[11px] shrink-0">
                        {tier.weightPct.toFixed(1)}% · {tier.key === 'CASH' ? 'Kas' : `${tier.count} emiten`}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Dimension 3: Dividend Yield Tiers */}
            <div className="p-4 space-y-3 min-w-0">
              <div className="xl:min-h-[34px]">
                <h3 className="font-heading text-xs font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                  3. Profil Dividend Yield
                </h3>
                <p className="text-[11px] text-[#475569] dark:text-[#8C95AA]">
                  Komposisi dividen tinggi vs saham pertumbuhan
                </p>
              </div>

              <EChartBox
                option={yieldChartOption}
                height={210}
                testId="xray-yield-chart"
                onChartClick={(params) => {
                  const d = params.data as { bucketKey?: DividendYieldTierKey; bucketLabel?: string } | undefined;
                  if (d?.bucketKey) toggleYieldFilter(d.bucketKey, d.bucketLabel ?? d.bucketKey);
                }}
              />

              <div className="space-y-1 text-xs">
                {analysis.dividendYieldTiers.map((tier) => {
                  const isSel = activeFilter?.dimension === 'yieldTier' && activeFilter.key === tier.key;
                  return (
                    <button
                      key={tier.key}
                      type="button"
                      disabled={tier.key === 'CASH' || tier.count === 0}
                      onClick={() => toggleYieldFilter(tier.key, tier.label)}
                      className={`w-full flex items-center justify-between gap-2 px-2 py-1 rounded text-left transition-colors disabled:opacity-50 ${
                        isSel
                          ? 'bg-[#6C7CFF]/12 text-[#4F5FEF] dark:text-[#6C7CFF] font-semibold'
                          : 'hover:bg-[#F1F4F9] dark:hover:bg-[#1B2030]'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-sm shrink-0"
                          style={{ backgroundColor: YIELD_COLORS[tier.key] }}
                          aria-hidden="true"
                        />
                        <span className="truncate">{tier.label}</span>
                      </span>
                      <span className="font-mono tabular-nums text-[11px] shrink-0">
                        {tier.weightPct.toFixed(1)}% · {tier.key === 'CASH' ? 'Kas' : `${tier.count} emiten`}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Interactive Cross-Filtered Holdings Table */}
          <div>
            <div className="px-4 py-2.5 bg-[#F1F4F9] dark:bg-[#0B0D13]/60 border-b border-[#E2E7F0] dark:border-[#232A3B] flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                  Rincian Konstituen X-Ray
                </span>
                <span className="text-[#475569] dark:text-[#8C95AA]" aria-hidden="true">·</span>
                <span className="text-[#475569] dark:text-[#8C95AA]">
                  {filteredHoldings.length} dari {analysis.activeHoldingsCount} emiten
                </span>
                {activeFilter && (
                  <>
                    <span className="text-[#475569] dark:text-[#8C95AA]" aria-hidden="true">·</span>
                    <span className="font-medium text-[#4F5FEF] dark:text-[#6C7CFF]">
                      Filter: {activeFilter.label}
                    </span>
                  </>
                )}
              </div>
              {activeFilter && (
                <button
                  type="button"
                  onClick={() => setActiveFilter(null)}
                  className="text-xs font-medium text-[#4F5FEF] dark:text-[#6C7CFF] hover:underline whitespace-nowrap shrink-0"
                >
                  Tampilkan Semua Emiten
                </button>
              )}
            </div>

            {filteredHoldings.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  title="Tidak Ada Emiten pada Filter Ini"
                  description="Pilih kategori lain pada grafik X-Ray atau hapus filter aktif untuk menampilkan semua saham."
                  actionLabel="Tampilkan Semua Emiten"
                  onAction={() => setActiveFilter(null)}
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="wt-table-head">
                      <th className="text-left px-4 py-2 font-medium whitespace-nowrap">Emiten</th>
                      <th className="text-left px-3 py-2 font-medium whitespace-nowrap">Sektor</th>
                      <th className="text-left px-3 py-2 font-medium whitespace-nowrap">Tier Kap.</th>
                      <th className="text-right px-3 py-2 font-medium whitespace-nowrap">Kap. Pasar</th>
                      <th className="text-right px-3 py-2 font-medium whitespace-nowrap">Div. Yield</th>
                      <th className="text-right px-3 py-2 font-medium whitespace-nowrap">Est. Dividen/Thn</th>
                      <th className="text-right px-3 py-2 font-medium whitespace-nowrap">Nilai Pasar</th>
                      <th className="text-right px-4 py-2 font-medium whitespace-nowrap">Bobot</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredHoldings.map((h) => {
                      const displayWeight = includeCash ? h.portfolioWeightPct : h.equityWeightPct;
                      return (
                        <tr
                          key={h.symbol}
                          data-testid={`xray-row-${h.symbol}`}
                          className="wt-table-row"
                        >
                          <td className="px-4 py-2">
                            <Link to={`/stocks/${h.symbol}`} className="font-mono font-semibold text-[#4F5FEF] dark:text-[#6C7CFF] hover:underline">
                              {h.symbol}
                            </Link>
                            <div className="text-[11px] text-[#475569] dark:text-[#8C95AA] truncate max-w-[150px]">
                              {h.assetName}
                            </div>
                          </td>
                          <td className="px-3 py-2 text-[#475569] dark:text-[#8C95AA] whitespace-nowrap">
                            {h.sectorName}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            <span className="text-[#0F172A] dark:text-[#F1F5F9] font-medium">
                              {h.marketCapTierLabel.split(' (')[0]}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                            {h.marketCapIdr ? formatCompactIDR(h.marketCapIdr) : '—'}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                            {h.dividendYieldPct !== null ? (
                              <span className={h.dividendYieldPct >= 5 ? 'text-[#0D946C] dark:text-[#1FD195] font-semibold' : ''}>
                                {h.dividendYieldPct.toFixed(2)}%
                              </span>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums whitespace-nowrap text-[#0D946C] dark:text-[#1FD195]">
                            {h.estimatedAnnualDividendIdr > 0 ? formatIDR(h.estimatedAnnualDividendIdr) : '—'}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums font-medium whitespace-nowrap">
                            {formatIDR(h.marketValue)}
                          </td>
                          <td className="px-4 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-2">
                              <div className="w-14 h-1.5 rounded-full bg-[#E2E7F0] dark:bg-[#232A3B] overflow-hidden">
                                <div
                                  className="h-full bg-[#4F5FEF] dark:bg-[#6C7CFF] rounded-full"
                                  style={{ width: `${Math.min(100, Math.max(2, displayWeight))}%` }}
                                />
                              </div>
                              <span className="w-11 text-right">{formatPct(displayWeight, 1, false)}</span>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                    {includeCash && !activeFilter && analysis.cashBalance > 0 && (
                      <tr
                        data-testid="xray-row-CASH"
                        className="wt-table-row bg-[#F1F4F9]/60 dark:bg-[#0B0D13]/40"
                      >
                        <td className="px-4 py-2">
                          <span className="font-mono font-semibold text-[#64748B]">RDN</span>
                          <div className="text-[11px] text-[#475569] dark:text-[#8C95AA]">
                            Kas Likuid Rekening Dana Nasabah
                          </div>
                        </td>
                        <td className="px-3 py-2 text-[#475569] dark:text-[#8C95AA] whitespace-nowrap">
                          Kas RDN
                        </td>
                        <td className="px-3 py-2 text-[#475569] dark:text-[#8C95AA] whitespace-nowrap">
                          Likuiditas
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-[#52657D] dark:text-[#8C95AA] whitespace-nowrap">
                          —
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-[#52657D] dark:text-[#8C95AA] whitespace-nowrap">
                          —
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-[#52657D] dark:text-[#8C95AA] whitespace-nowrap">
                          —
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums font-medium whitespace-nowrap">
                          {formatIDR(analysis.cashBalance)}
                        </td>
                        <td className="px-4 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-2">
                            <div className="w-14 h-1.5 rounded-full bg-[#E2E7F0] dark:bg-[#1E2538] overflow-hidden">
                              <div
                                className="h-full bg-[#64748B] rounded-full"
                                style={{
                                  width: `${Math.min(
                                    100,
                                    Math.max(
                                      2,
                                      analysis.basisTotalValue > 0
                                        ? (analysis.cashBalance / analysis.basisTotalValue) * 100
                                        : 0
                                    )
                                  )}%`,
                                }}
                              />
                            </div>
                            <span className="w-11 text-right">
                              {formatPct(
                                analysis.basisTotalValue > 0
                                  ? (analysis.cashBalance / analysis.basisTotalValue) * 100
                                  : 0,
                                1,
                                false
                              )}
                            </span>
                          </div>
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </Panel>
  );
}
