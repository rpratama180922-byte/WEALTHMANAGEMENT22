import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Link } from 'react-router-dom';
import {
  Plus,
  SlidersHorizontal,
  AlertTriangle,
  ArrowUpRight,
  ArrowDownRight,
  Search,
  RefreshCw,
} from 'lucide-react';
import { useTerminal } from '../context/TerminalContext.tsx';
import { fetchJson } from '../lib/apiClient.ts';
import {
  Panel,
  SectionHeader,
  MetricStrip,
  SegmentedControl,
  EChartBox,
  LightweightPriceChart,
  RangeTrackBar,
  ArcScoreGauge,
  AdaptiveColumnToggle,
  EmptyState,
  type LWBar,
} from '../components/ui/TerminalPrimitives.tsx';
import { TransactionModal } from '../components/portfolio/TransactionModal.tsx';
import { MarketHeatmap } from '../components/market/MarketHeatmap.tsx';
import { InstitutionalMacroStrip } from '../components/dashboard/InstitutionalMacroStrip.tsx';
import { DailyIntelligenceBrief } from '../components/dashboard/DailyIntelligenceBrief.tsx';
import { EconomicCalendar } from '../components/dashboard/EconomicCalendar.tsx';
import { InteractiveFactorMatrix } from '../components/dashboard/InteractiveFactorMatrix.tsx';
import { PortfolioQuantDesk } from '../components/dashboard/PortfolioQuantDesk.tsx';
import { ExecutiveIntelligencePanel } from '../components/intelligence/PortfolioIntelligencePanels.tsx';
import { formatIDR, formatCompactIDR, formatPct, calculateXIRR } from '../lib/finance.ts';
import {
  buildAlignedPortfolioAnalysis,
  computePortfolioAttribution,
  type DashboardPeriodKey,
} from '../lib/analytics.ts';
import {
  analyzePortfolioCashFlowAndLiquidity,
  evaluatePortfolioHealthDiagnostics,
} from '../lib/wealthIntelligence.ts';

type WorkspaceTab = 'executive' | 'factor' | 'quant';
type PrimaryChartMode = 'equity' | 'stock' | 'rolling' | 'drawdown' | 'monthly';
type BottomLedgerTab = 'holdings' | 'movers';

export function DashboardPage() {
  const {
    activePortfolio,
    stocks,
    overview,
    marketLoading,
    refreshMarket,
    syncLiveMarket,
    syncingLive,
    lastSyncedAt,
    settings,
    theme,
  } = useTerminal();
  const isDark = theme === 'dark';

  const [workspaceTab, setWorkspaceTab] = useState<WorkspaceTab>('executive');
  const [chartMode, setChartMode] = useState<PrimaryChartMode>('equity');
  const [period, setPeriod] = useState<DashboardPeriodKey>('1Y');
  const [customFrom, setCustomFrom] = useState('2025-01-01');
  const [customTo, setCustomTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [selectedSector, setSelectedSector] = useState<string>('ALL');
  const [txModalOpen, setTxModalOpen] = useState(false);
  const [customizerOpen, setCustomizerOpen] = useState(false);
  const [bottomTab, setBottomTab] = useState<BottomLedgerTab>('holdings');
  const [ledgerQuery, setLedgerQuery] = useState('');
  const [showAllLedgerCols, setShowAllLedgerCols] = useState(false);
  const [inspectedSymbol, setInspectedSymbol] = useState<string>('');
  const heatmapRef = useRef<HTMLDivElement | null>(null);
  const [widgets, setWidgets] = useState({
    macroStrip: true,
    executiveIntelligence: true,
    dailyBrief: true,
    primaryAnalytics: true,
    allocation: true,
    economicCalendar: true,
    marketHeatmap: true,
    contributors: true,
  });

  const [ihsgBars, setIhsgBars] = useState<Array<{ date: string; close: number }>>([]);
  const [holdingPriceMap, setHoldingPriceMap] = useState<Record<string, LWBar[]>>({});
  const [inspectedBars, setInspectedBars] = useState<LWBar[]>([]);
  const [sectorsData, setSectorsData] = useState<
    Array<{
      code?: string;
      nameId: string;
      totalMarketCap: number;
      avgDailyPct: number;
      avg1MPct: number;
      avg3MPct: number;
      avg1YPct: number;
      stocks?: Array<{ symbol: string; ret1M: number; ret3M: number; ret1Y: number }>;
    }>
  >([]);

  const syncEpoch = overview?.freshness?.lastSyncedAt ?? overview?.freshness?.latestDate ?? '';
  const initialMountRef = useRef(true);
  const prevSyncEpochRef = useRef('');

  useEffect(() => {
    const isInitial = initialMountRef.current;
    const isRealSyncUpdate =
      prevSyncEpochRef.current !== '' && syncEpoch !== '' && prevSyncEpochRef.current !== syncEpoch;
    if (!isInitial && !isRealSyncUpdate) {
      if (syncEpoch && prevSyncEpochRef.current === '') prevSyncEpochRef.current = syncEpoch;
      return;
    }
    initialMountRef.current = false;
    if (syncEpoch) prevSyncEpochRef.current = syncEpoch;

    fetchJson<{ bars?: Array<{ date: string; close: number }> }>('/api/market/indices/%5EJKSE/history')
      .then((d) => {
        if (d.bars) setIhsgBars(d.bars);
      })
      .catch(() => {});

    fetchJson<{ sectors?: typeof sectorsData }>('/api/market/sectors')
      .then((d) => {
        if (Array.isArray(d.sectors)) setSectorsData(d.sectors);
      })
      .catch(() => {});
  }, [syncEpoch]);

  const topSymbols = useMemo(() => {
    const available = new Set(stocks.map((s) => s.symbol));
    return (activePortfolio?.summary.holdings ?? [])
      .slice(0, 10)
      .map((h) => h.symbol)
      .filter((sym) => available.has(sym));
  }, [activePortfolio, stocks]);

  const topSymbolsKey = topSymbols.join(',');
  const lastHoldingFetchRef = useRef<{ symbolsKey: string; syncEpoch: string }>({
    symbolsKey: '',
    syncEpoch: '',
  });

  useEffect(() => {
    if (topSymbols.length === 0) return;
    const prev = lastHoldingFetchRef.current;
    const symbolsChanged = prev.symbolsKey !== topSymbolsKey;
    const realSyncChanged = prev.syncEpoch !== '' && syncEpoch !== '' && prev.syncEpoch !== syncEpoch;
    if (!symbolsChanged && !realSyncChanged) {
      if (syncEpoch && prev.syncEpoch === '') prev.syncEpoch = syncEpoch;
      return;
    }
    lastHoldingFetchRef.current = { symbolsKey: topSymbolsKey, syncEpoch };

    let active = true;
    Promise.all(
      topSymbols.map((sym) =>
        fetchJson<{ prices?: LWBar[] }>(`/api/market/stocks/${sym}`)
          .then((d) => ({ sym, prices: d.prices ?? [] }))
          .catch(() => ({ sym, prices: [] }))
      )
    ).then((results) => {
      if (!active) return;
      const map: Record<string, LWBar[]> = {};
      for (const r of results) map[r.sym] = r.prices;
      setHoldingPriceMap(map);
    });
    return () => {
      active = false;
    };
  }, [topSymbols, topSymbolsKey, syncEpoch]);

  const summary = activePortfolio?.summary;

  const attributionRows = useMemo(
    () =>
      computePortfolioAttribution(
        summary?.holdings ?? [],
        stocks,
        summary?.totalValue ?? 0
      ),
    [summary, stocks]
  );

  // Determine default inspected symbol (top holding or top market stock)
  const resolvedInspectedSymbol = useMemo(() => {
    if (inspectedSymbol && stocks.some((s) => s.symbol === inspectedSymbol)) {
      return inspectedSymbol;
    }
    if (attributionRows.length > 0) {
      return attributionRows[0].symbol;
    }
    return stocks[0]?.symbol ?? 'BBCA';
  }, [inspectedSymbol, attributionRows, stocks]);

  // Keep inspectedBars synced either from holdingPriceMap or on-demand fetch
  useEffect(() => {
    if (!resolvedInspectedSymbol) return;
    const cached = holdingPriceMap[resolvedInspectedSymbol];
    if (cached && cached.length > 0) {
      setInspectedBars(cached);
      return;
    }
    let active = true;
    fetchJson<{ prices?: LWBar[] }>(`/api/market/stocks/${encodeURIComponent(resolvedInspectedSymbol)}`)
      .then((d) => {
        if (active && Array.isArray(d.prices)) {
          setInspectedBars(d.prices);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [resolvedInspectedSymbol, holdingPriceMap]);

  const inspectedStock = useMemo(
    () => stocks.find((s) => s.symbol === resolvedInspectedSymbol) ?? stocks[0] ?? null,
    [stocks, resolvedInspectedSymbol]
  );

  const inspectedHolding = useMemo(
    () => summary?.holdings.find((h) => h.symbol === resolvedInspectedSymbol) ?? null,
    [summary, resolvedInspectedSymbol]
  );

  // Horizontal scrollable asset ticker cards (holdings first, supplemented with blue-chip IDX stocks)
  const tickerStripItems = useMemo(() => {
    const seen = new Set<string>();
    const list: Array<{
      symbol: string;
      name: string;
      close: number;
      changePct: number;
      weightPct: number | null;
      isHeld: boolean;
    }> = [];

    for (const h of attributionRows) {
      const st = stocks.find((s) => s.symbol === h.symbol);
      seen.add(h.symbol);
      list.push({
        symbol: h.symbol,
        name: h.assetName,
        close: st?.close ?? h.marketPrice,
        changePct: h.dailyChangePct,
        weightPct: h.weightPct,
        isHeld: true,
      });
    }

    for (const st of stocks) {
      if (list.length >= 12) break;
      if (seen.has(st.symbol)) continue;
      seen.add(st.symbol);
      list.push({
        symbol: st.symbol,
        name: st.name,
        close: st.close,
        changePct: st.changePct,
        weightPct: null,
        isHeld: false,
      });
    }

    return list;
  }, [attributionRows, stocks]);

  const xirrPct = useMemo(() => {
    if (!activePortfolio || !summary || summary.totalValue <= 0) return null;
    const cfs: Array<{ date: string; amount: number }> = [];
    for (const tx of activePortfolio.transactions) {
      if (tx.txType === 'DEPOSIT' || tx.txType === 'TRANSFER_IN') {
        const amt = tx.units > 0 ? tx.units * tx.price : tx.price;
        cfs.push({ date: tx.txDate, amount: -Math.abs(amt) });
      } else if (tx.txType === 'WITHDRAWAL' || tx.txType === 'TRANSFER_OUT') {
        const amt = tx.units > 0 ? tx.units * tx.price : tx.price;
        cfs.push({ date: tx.txDate, amount: Math.abs(amt) });
      }
    }
    if (cfs.length === 0) return null;
    cfs.push({ date: new Date().toISOString(), amount: summary.totalValue });
    return calculateXIRR(cfs);
  }, [activePortfolio, summary]);

  const alignedAnalysis = useMemo(
    () =>
      buildAlignedPortfolioAnalysis(
        ihsgBars,
        holdingPriceMap,
        summary?.holdings ?? [],
        period,
        customFrom,
        customTo
      ),
    [ihsgBars, holdingPriceMap, summary, period, customFrom, customTo]
  );

  const cashFlow = useMemo(
    () => analyzePortfolioCashFlowAndLiquidity(activePortfolio?.transactions ?? [], summary),
    [activePortfolio, summary]
  );

  const diagnostics = useMemo(
    () =>
      evaluatePortfolioHealthDiagnostics({
        holdings: summary?.holdings ?? [],
        cashFlow,
        risk: alignedAnalysis.risk,
        settings,
      }),
    [summary, cashFlow, alignedAnalysis.risk, settings]
  );

  const sectorAlloc = useMemo(() => {
    const map = new Map<string, number>();
    for (const h of summary?.holdings ?? []) {
      if (h.marketValue && h.marketValue > 0) {
        map.set(h.sectorName, (map.get(h.sectorName) ?? 0) + h.marketValue);
      }
    }
    if (summary && summary.cashBalance > 0) {
      map.set('Kas RDN', summary.cashBalance);
    }
    return Array.from(map.entries()).map(([name, value]) => ({ name, value: Math.round(value) }));
  }, [summary]);

  const primaryChartOption = useMemo(() => {
    const { series, monthlyReturns } = alignedAnalysis;
    const gridSplitColor = isDark ? '#1E2538' : '#EBF0F5';

    if (chartMode === 'rolling') {
      return {
        tooltip: { trigger: 'axis' },
        legend: { data: ['Volatilitas 20H (% p.a.)', 'Beta 20H vs IHSG'], top: 0 },
        grid: { left: 48, right: 48, top: 32, bottom: 28 },
        xAxis: { type: 'category', data: series.map((c) => c.date), axisLine: { show: false } },
        yAxis: [
          { type: 'value', name: 'Vol (%)', scale: true, splitLine: { lineStyle: { color: gridSplitColor } } },
          { type: 'value', name: 'Beta', scale: true, splitLine: { show: false } },
        ],
        series: [
          {
            name: 'Volatilitas 20H (% p.a.)',
            type: 'line',
            yAxisIndex: 0,
            data: series.map((c) => c.rollingVol20dPct),
            showSymbol: false,
            lineStyle: { width: 2, color: '#E5A93B' },
            areaStyle: { color: 'rgba(229, 169, 59, 0.14)' },
          },
          {
            name: 'Beta 20H vs IHSG',
            type: 'line',
            yAxisIndex: 1,
            data: series.map((c) => c.rollingBeta20d),
            showSymbol: false,
            lineStyle: { width: 1.75, color: '#6C7CFF' },
          },
        ],
      };
    }

    if (chartMode === 'drawdown') {
      return {
        tooltip: { trigger: 'axis' },
        grid: { left: 48, right: 20, top: 24, bottom: 28 },
        xAxis: { type: 'category', data: series.map((c) => c.date), axisLine: { show: false } },
        yAxis: { type: 'value', max: 0, splitLine: { lineStyle: { color: gridSplitColor } } },
        series: [
          {
            name: 'Drawdown (%)',
            type: 'line',
            data: series.map((c) => c.drawdownPct),
            showSymbol: false,
            lineStyle: { width: 1.75, color: '#F05A66' },
            areaStyle: { color: 'rgba(240, 90, 102, 0.20)' },
          },
        ],
      };
    }

    if (chartMode === 'monthly') {
      return {
        tooltip: { trigger: 'axis' },
        legend: { data: ['Portofolio (%)', 'IHSG (%)'], top: 0 },
        grid: { left: 48, right: 20, top: 32, bottom: 28 },
        xAxis: { type: 'category', data: monthlyReturns.map((m) => m.month) },
        yAxis: { type: 'value', splitLine: { lineStyle: { color: gridSplitColor } } },
        series: [
          {
            name: 'Portofolio (%)',
            type: 'bar',
            data: monthlyReturns.map((m) => ({
              value: m.retPct,
              itemStyle: { color: m.retPct >= 0 ? '#1FD195' : '#F05A66' },
            })),
          },
          {
            name: 'IHSG (%)',
            type: 'bar',
            data: monthlyReturns.map((m) => ({
              value: m.benchRetPct,
              itemStyle: { color: isDark ? '#323C54' : '#94A3B8' },
            })),
          },
        ],
      };
    }

    return {
      tooltip: { trigger: 'axis' },
      legend: { data: ['Portofolio (Indeks 100)', 'IHSG (^JKSE)', 'Active Spread (%)'], top: 0 },
      grid: { left: 48, right: 48, top: 32, bottom: 28 },
      xAxis: { type: 'category', data: series.map((c) => c.date), axisLine: { show: false } },
      yAxis: [
        { type: 'value', scale: true, splitLine: { lineStyle: { color: gridSplitColor } } },
        { type: 'value', name: 'Spread', scale: true, splitLine: { show: false } },
      ],
      series: [
        {
          name: 'Portofolio (Indeks 100)',
          type: 'line',
          yAxisIndex: 0,
          data: series.map((c) => c.portfolioIdx),
          showSymbol: false,
          lineStyle: { width: 2.2, color: '#6C7CFF' },
          areaStyle: { color: isDark ? 'rgba(108, 124, 255, 0.12)' : 'rgba(79, 95, 239, 0.10)' },
        },
        {
          name: 'IHSG (^JKSE)',
          type: 'line',
          yAxisIndex: 0,
          data: series.map((c) => c.ihsgIdx),
          showSymbol: false,
          lineStyle: { width: 1.5, type: 'dashed', color: '#E5A93B' },
        },
        {
          name: 'Active Spread (%)',
          type: 'bar',
          yAxisIndex: 1,
          data: series.map((c) => ({
            value: c.activeSpreadPct,
            itemStyle: {
              color:
                c.activeSpreadPct >= 0
                  ? 'rgba(31, 209, 149, 0.24)'
                  : 'rgba(240, 90, 102, 0.24)',
            },
          })),
        },
      ],
    };
  }, [alignedAnalysis, chartMode, isDark]);

  // Compact Amber/Indigo Donut for Executive Bento Card (Image 2 style)
  const allocOption = useMemo(
    () => ({
      color: ['#E5A93B', '#6C7CFF', '#1FD195', '#22D3EE', '#A78BFA', '#F05A66'],
      tooltip: { trigger: 'item', formatter: '{b}: Rp {c} ({d}%)' },
      legend: {
        bottom: 0,
        type: 'scroll',
        itemWidth: 8,
        itemHeight: 8,
        textStyle: { fontSize: 9.5 },
      },
      series: [
        {
          type: 'pie',
          radius: ['52%', '76%'],
          center: ['50%', '41%'],
          label: { show: false },
          labelLine: { show: false },
          itemStyle: {
            borderColor: isDark ? '#141824' : '#FFFFFF',
            borderWidth: 2,
          },
          data: sectorAlloc,
        },
      ],
    }),
    [sectorAlloc, isDark]
  );

  // Compact Golden Area Sparkline Option for Executive Bento Card (Image 2/3 style)
  const miniPerfOption = useMemo(() => {
    const pts = alignedAnalysis.series.slice(-45);
    return {
      tooltip: { trigger: 'axis' },
      grid: { left: 4, right: 4, top: 8, bottom: 4 },
      xAxis: { type: 'category', data: pts.map((p) => p.date), show: false },
      yAxis: { type: 'value', scale: true, show: false },
      series: [
        {
          name: 'Indeks Portofolio',
          type: 'line',
          smooth: true,
          showSymbol: false,
          data: pts.map((p) => p.portfolioIdx),
          lineStyle: { width: 2, color: '#E5A93B' },
          areaStyle: {
            color: {
              type: 'linear',
              x: 0,
              y: 0,
              x2: 0,
              y2: 1,
              colorStops: [
                { offset: 0, color: 'rgba(229, 169, 59, 0.35)' },
                { offset: 1, color: 'rgba(229, 169, 59, 0.01)' },
              ],
            },
          },
        },
      ],
    };
  }, [alignedAnalysis.series]);

  // Filtered holdings for bottom ledger table
  const filteredHoldings = useMemo(() => {
    const q = ledgerQuery.trim().toLowerCase();
    return attributionRows.filter(
      (h) => !q || h.symbol.toLowerCase().includes(q) || h.assetName.toLowerCase().includes(q)
    );
  }, [attributionRows, ledgerQuery]);

  const syncedTimeLabel = lastSyncedAt
    ? new Date(lastSyncedAt).toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Asia/Jakarta',
      })
    : null;

  const usdIdrRate = overview?.usdIdr?.rate ?? null;
  const totalUsdApprox =
    usdIdrRate && usdIdrRate > 0 && summary ? summary.totalValue / usdIdrRate : null;
  const activeHoldingsCount = (summary?.holdings ?? []).filter((h) => h.units > 0).length;

  const periodStartIdx = alignedAnalysis.series[0]?.portfolioIdx ?? 100;
  const periodEndIdx = alignedAnalysis.series[alignedAnalysis.series.length - 1]?.portfolioIdx ?? 100;
  const periodPerfPct = periodStartIdx > 0 ? ((periodEndIdx - periodStartIdx) / periodStartIdx) * 100 : 0;

  return (
    <div className="wt-reference-dashboard space-y-3 sm:space-y-3.5">
      {/* IMAGE 1 HERO PORTFOLIO HEADER */}
      <div className="pb-3 border-b border-[#E2E7F0] dark:border-[#232A3B] flex flex-col lg:flex-row lg:items-end justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h1 className="font-heading text-[18px] sm:text-[20px] font-semibold tracking-tight text-[#0F172A] dark:text-[#F1F5F9]">
            Portfolio Manager
          </h1>
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#475569] dark:text-[#8C95AA]">
            <span className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
              {activePortfolio?.name ?? 'Portofolio Utama'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{activeHoldingsCount} emiten</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">{activePortfolio?.costBasisMethod ?? 'AVG_COST'}</span>
            {totalUsdApprox !== null && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  ≈ US$ {totalUsdApprox.toLocaleString('en-US', { maximumFractionDigits: 0 })}
                </span>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h1
              data-testid="hero-portfolio-balance"
              className="font-mono tabular-nums text-[24px] sm:text-[32px] font-bold tracking-tight text-[#0F172A] dark:text-[#F1F5F9] leading-none"
            >
              {formatIDR(summary?.totalValue)}
            </h1>
            <span
              className={`font-mono tabular-nums text-xs sm:text-[13px] font-semibold inline-flex items-center gap-1 ${
                (summary?.unrealizedPnl ?? 0) >= 0
                  ? 'text-[#0D946C] dark:text-[#1FD195]'
                  : 'text-[#D63C49] dark:text-[#F05A66]'
              }`}
            >
              {(summary?.unrealizedPnl ?? 0) >= 0 ? (
                <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <ArrowDownRight className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>
                {formatIDR(summary?.unrealizedPnl, true)} · {formatPct(summary?.totalReturnPct)}
              </span>
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between lg:justify-end gap-2 shrink-0">
          <div className="flex items-center gap-1.5 text-[10.5px] font-mono tabular-nums text-[#475569] dark:text-[#8C95AA] mr-1">
            <span className="w-1.5 h-1.5 rounded-full bg-[#1FD195]" aria-hidden="true" />
            <span>
              Live · {overview?.freshness.latestDate ?? '—'}
              {syncedTimeLabel ? ` (${syncedTimeLabel} WIB)` : ''}
            </span>
          </div>
          <div className="flex items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => syncLiveMarket()}
              disabled={syncingLive}
              className="wt-btn-secondary"
              title="Sinkronkan harga live BEI"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncingLive ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">{syncingLive ? 'Sync...' : 'Sync BEI'}</span>
            </button>
            <button
              type="button"
              onClick={() => setCustomizerOpen((v) => !v)}
              aria-expanded={customizerOpen}
              className="wt-btn-secondary"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Kustomisasi</span>
            </button>
            <button
              type="button"
              onClick={() => setTxModalOpen(true)}
              className="wt-btn-primary"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Catat Transaksi</span>
            </button>
          </div>
        </div>
      </div>

      {/* Data Freshness Warning if stale */}
      {overview?.freshness.isStale && (
        <div className="px-4 py-2.5 rounded-xl border border-[#E5A93B]/50 bg-[#E5A93B]/10 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 text-[#0F172A] dark:text-[#F1F5F9]">
            <AlertTriangle className="w-4 h-4 text-[#D97706] dark:text-[#E5A93B] shrink-0" />
            <span>
              Data harga penutupan BEI terakhir tercatat pada{' '}
              <strong className="font-mono tabular-nums">{overview.freshness.latestDate}</strong> ({overview.freshness.daysOld} hari lalu).
            </span>
          </div>
          <Link
            to="/data-center"
            onClick={() => refreshMarket()}
            className="text-xs font-medium text-[#4F5FEF] dark:text-[#8D9BFF] hover:underline whitespace-nowrap"
          >
            Buka Pusat Sinkronisasi Data →
          </Link>
        </div>
      )}

      {/* Widget Customizer Bar */}
      {customizerOpen && (
        <Panel className="p-3.5">
          <div className="text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] mb-2">Visibilitas Panel Dasbor</div>
          <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-[#475569] dark:text-[#8C95AA]">
            {(
              [
                ['macroStrip', 'Pita Makro & Indeks BEI'],
                ['executiveIntelligence', 'Intelijen Eksekutif & Return Riil'],
                ['dailyBrief', 'Daily Intelligence Brief (Makro AI)'],
                ['primaryAnalytics', 'Workbench Grafik & Inspector'],
                ['allocation', 'Kartu Eksekutif & Alokasi'],
                ['economicCalendar', 'Kalender Ekonomi & Dampak Sektor'],
                ['marketHeatmap', 'Peta Panas Sektor BEI'],
                ['contributors', 'Tabel Posisi & Penggerak Pasar'],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="flex items-center gap-1.5 cursor-pointer hover:text-[#0F172A] dark:hover:text-[#F1F5F9]">
                <input
                  type="checkbox"
                  checked={widgets[key]}
                  onChange={(e) => setWidgets((prev) => ({ ...prev, [key]: e.target.checked }))}
                  className="accent-[#6C7CFF]"
                />
                <span>{label}</span>
              </label>
            ))}
          </div>
        </Panel>
      )}

      {/* IMAGE 1 SIGNATURE HAIRLINE-DIVIDED KPI STRIP */}
      <MetricStrip
        testId="dashboard-kpi-strip"
        columns={6}
        items={[
          {
            label: 'Total Nilai',
            value: formatIDR(summary?.totalValue),
            subValue: `Modal: ${formatCompactIDR(summary?.netExternalCashflow)}`,
          },
          {
            label: 'Ekuitas & Kas RDN',
            value: formatIDR(summary?.equityValue),
            subValue: `Kas: ${formatCompactIDR(summary?.cashBalance)} · ${
              summary && summary.totalValue > 0
                ? `${((summary.cashBalance / summary.totalValue) * 100).toFixed(1)}%`
                : '—'
            }`,
          },
          {
            label: 'Unrealized P/L',
            value: formatIDR(summary?.unrealizedPnl, true),
            tone: (summary?.unrealizedPnl ?? 0) >= 0 ? 'positive' : 'negative',
            subValue:
              summary && summary.investedCostBasis > 0
                ? formatPct((summary.unrealizedPnl / summary.investedCostBasis) * 100)
                : '—',
          },
          {
            label: 'Dividen & Realized',
            value: formatIDR((summary?.dividendIncome ?? 0) + (summary?.realizedPnl ?? 0), true),
            tone: (summary?.dividendIncome ?? 0) + (summary?.realizedPnl ?? 0) >= 0 ? 'positive' : 'negative',
            subValue: `Dividen: ${formatCompactIDR(summary?.dividendIncome)}`,
          },
          {
            label: 'Sharpe / Beta IHSG',
            value: `${alignedAnalysis.risk.sharpeRatio?.toFixed(2) ?? '—'} / ${
              alignedAnalysis.risk.beta?.toFixed(2) ?? '—'
            }`,
            subValue: `Vol ${alignedAnalysis.risk.annualizedVolatilityPct.toFixed(1)}% · MaxDD ${formatPct(
              alignedAnalysis.risk.maxDrawdownPct,
              1
            )}`,
          },
          {
            label: 'Total Return / XIRR',
            value: formatPct(summary?.totalReturnPct),
            tone: (summary?.totalReturnPct ?? 0) >= 0 ? 'positive' : 'negative',
            subValue: `XIRR ${xirrPct !== null ? formatPct(xirrPct) : '—'} · CAGR ${
              alignedAnalysis.periodCagrPct !== null ? formatPct(alignedAnalysis.periodCagrPct) : '—'
            }`,
          },
        ]}
      />

      {/* Workspace Mode Tabs + Period Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#E2E7F0] dark:border-[#232A3B] pb-2.5">
        <div
          className="inline-flex max-w-full overflow-x-auto wt-no-scrollbar items-center p-0.5 rounded-lg bg-[#F1F4F9] dark:bg-[#141824] border border-[#E2E7F0] dark:border-[#232A3B] gap-0.5"
          role="tablist"
          aria-label="Mode Analisis Dasbor"
        >
          {(
            [
              ['executive', 'Ringkasan Eksekutif'],
              ['factor', 'Analitik Faktor & Sektor'],
              ['quant', 'Risiko & Stress-Test'],
            ] as const
          ).map(([tabKey, tabLabel]) => (
            <button
              key={tabKey}
              type="button"
              role="tab"
              aria-selected={workspaceTab === tabKey}
              onClick={() => setWorkspaceTab(tabKey)}
              className={`h-6 px-2.5 text-[10.5px] sm:h-7 sm:px-3 sm:text-xs rounded-md font-medium transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6C7CFF]/40 ${
                workspaceTab === tabKey
                  ? 'bg-[#4F5FEF] dark:bg-[#6C7CFF] text-white'
                  : 'text-[#475569] dark:text-[#8C95AA] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]'
              }`}
            >
              {tabLabel}
            </button>
          ))}
        </div>

        {workspaceTab !== 'factor' && (
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 max-w-full">
            <div
              className="flex items-center gap-1 overflow-x-auto wt-no-scrollbar max-w-full pb-0.5 sm:pb-0 sm:flex-wrap"
              role="group"
              aria-label="Filter Periode Kinerja"
            >
              {(['1D', '1W', '1M', '3M', '6M', 'YTD', '1Y', '3Y', '5Y', 'ALL', 'CUSTOM'] as DashboardPeriodKey[]).map(
                (p) => (
                  <button
                    key={p}
                    type="button"
                    aria-pressed={period === p}
                    onClick={() => setPeriod(p)}
                    className={`h-6 px-1.5 text-[10px] sm:h-7 sm:px-2.5 sm:text-[11px] rounded-md font-mono tabular-nums transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6C7CFF]/40 ${
                      period === p
                        ? 'bg-[#4F5FEF] dark:bg-[#6C7CFF] text-white font-semibold'
                        : 'bg-white dark:bg-[#141824] border border-[#E2E7F0] dark:border-[#232A3B] text-[#475569] dark:text-[#8C95AA] hover:text-[#0F172A] dark:hover:text-[#F1F5F9] hover:border-[#CBD5E1] dark:hover:border-[#323C54]'
                    }`}
                  >
                    {p}
                  </button>
                )
              )}
            </div>
            {period === 'CUSTOM' && (
              <div className="flex items-center gap-2 text-xs">
                <input
                  type="date"
                  value={customFrom}
                  onChange={(e) => setCustomFrom(e.target.value)}
                  aria-label="Tanggal mulai kustom"
                  className="wt-input"
                />
                <span className="text-[#475569] dark:text-[#8C95AA]">s/d</span>
                <input
                  type="date"
                  value={customTo}
                  onChange={(e) => setCustomTo(e.target.value)}
                  aria-label="Tanggal akhir kustom"
                  className="wt-input"
                />
              </div>
            )}
          </div>
        )}
      </div>

      {/* TAB 1: EXECUTIVE OVERVIEW */}
      {workspaceTab === 'executive' && (
        <div className="space-y-4">
          {/* Live IDX Macro & Index Tape */}
          {widgets.macroStrip && <InstitutionalMacroStrip />}

          {/* IMAGE 2 & 3 INSPIRED 4-PANEL EXECUTIVE BENTO ROW */}
          {widgets.allocation && (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
              {/* Card 1: Top Gainers / Losers BEI */}
              <Panel className="p-3.5 flex flex-col justify-between">
                <div className="flex items-center justify-between mb-2">
                  <div>
                    <h2 className="font-heading text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                      Top Gainers / Losers
                    </h2>
                    <div className="text-[10px] text-[#475569] dark:text-[#8C95AA]">
                      Sesi BEI · {overview?.freshness.latestDate ?? '—'}
                    </div>
                  </div>
                  <Link to="/markets" className="text-[10.5px] font-medium text-[#4F5FEF] dark:text-[#8D9BFF] hover:underline">
                    Pasar →
                  </Link>
                </div>
                <div className="grid grid-cols-2 gap-x-3 text-[11px] font-mono tabular-nums">
                  <div className="space-y-1.5">
                    {(overview?.topGainers ?? []).slice(0, 4).map((g) => (
                      <Link
                        key={g.symbol}
                        to={`/stocks/${g.symbol}`}
                        className="flex items-center justify-between hover:text-[#4F5FEF] dark:hover:text-[#8D9BFF]"
                      >
                        <span className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">{g.symbol}</span>
                        <span className="text-[#0D946C] dark:text-[#1FD195]">{formatPct(g.changePct)}</span>
                      </Link>
                    ))}
                  </div>
                  <div className="space-y-1.5 border-l border-[#E2E7F0] dark:border-[#232A3B] pl-3">
                    {(overview?.topLosers ?? []).slice(0, 4).map((l) => (
                      <Link
                        key={l.symbol}
                        to={`/stocks/${l.symbol}`}
                        className="flex items-center justify-between hover:text-[#4F5FEF] dark:hover:text-[#8D9BFF]"
                      >
                        <span className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">{l.symbol}</span>
                        <span className="text-[#D63C49] dark:text-[#F05A66]">{formatPct(l.changePct)}</span>
                      </Link>
                    ))}
                  </div>
                </div>
              </Panel>

              {/* Card 2: Asset Allocation Donut (Amber/Indigo/Emerald) */}
              <Panel className="p-3.5 flex flex-col justify-between">
                <div className="flex items-center justify-between mb-1">
                  <div>
                    <h2 className="font-heading text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                      Alokasi Sektor &amp; Kas
                    </h2>
                    <div className="text-[10px] text-[#475569] dark:text-[#8C95AA]">
                      {sectorAlloc.length} segmen aset aktif
                    </div>
                  </div>
                  <Link to="/portfolio" className="text-[10.5px] font-medium text-[#4F5FEF] dark:text-[#8D9BFF] hover:underline">
                    X-Ray →
                  </Link>
                </div>
                {sectorAlloc.length > 0 ? (
                  <EChartBox
                    option={allocOption}
                    height={145}
                    mobileHeight={140}
                    allowFullscreen={false}
                    testId="dashboard-allocation-chart"
                  />
                ) : (
                  <div className="h-[140px] flex items-center justify-center text-[11px] text-[#475569] dark:text-[#8C95AA]">
                    Belum ada posisi saham aktif
                  </div>
                )}
              </Panel>

              {/* Card 3: Semi-Circle Portfolio Health Gauge (Image 3 style) */}
              <Panel className="p-3.5 flex flex-col justify-between">
                <div className="flex items-center justify-between mb-1">
                  <div>
                    <h2 className="font-heading text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                      Skor Kesehatan Portofolio
                    </h2>
                    <div className="text-[10px] text-[#475569] dark:text-[#8C95AA]">
                      Cakupan {diagnostics.measuredWeightCoveragePct}% bobot terukur
                    </div>
                  </div>
                  <Link to="/portfolio" className="text-[10.5px] font-medium text-[#4F5FEF] dark:text-[#8D9BFF] hover:underline">
                    Audit →
                  </Link>
                </div>
                <div className="my-auto py-1">
                  <ArcScoreGauge
                    score={diagnostics.overallScore}
                    label={diagnostics.overallLabel}
                    subLabel={`Kas ${cashFlow.cashRatioPct !== null ? `${cashFlow.cashRatioPct.toFixed(1)}%` : '—'} · ${activeHoldingsCount} emiten`}
                  />
                </div>
              </Panel>

              {/* Card 4: Period Performance Area Sparkline (Image 2 & 3 style) */}
              <Panel className="p-3.5 flex flex-col justify-between">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="font-heading text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                      Kinerja Periode ({period})
                    </h2>
                    <div className="font-mono tabular-nums text-base font-bold text-[#0F172A] dark:text-[#F1F5F9] mt-0.5">
                      {formatCompactIDR(summary?.totalValue)}
                    </div>
                  </div>
                  <span
                    className={`font-mono tabular-nums text-xs font-semibold ${
                      periodPerfPct >= 0
                        ? 'text-[#0D946C] dark:text-[#1FD195]'
                        : 'text-[#D63C49] dark:text-[#F05A66]'
                    }`}
                  >
                    {formatPct(periodPerfPct)}
                  </span>
                </div>
                {alignedAnalysis.series.length > 1 ? (
                  <EChartBox
                    option={miniPerfOption}
                    height={95}
                    mobileHeight={90}
                    allowFullscreen={false}
                  />
                ) : (
                  <div className="h-[90px] flex items-center justify-center text-[11px] text-[#475569] dark:text-[#8C95AA]">
                    Menunggu data historis
                  </div>
                )}
              </Panel>
            </div>
          )}

          {/* IMAGE 2 HORIZONTAL SCROLLABLE ASSET TICKER STRIP */}
          {tickerStripItems.length > 0 && (
            <div
              aria-label="Strip Kartu Saham Interaktif"
              className="flex items-stretch gap-2.5 overflow-x-auto wt-no-scrollbar pb-0.5"
            >
              {tickerStripItems.map((item) => {
                const isSelected = item.symbol === resolvedInspectedSymbol;
                const isPos = item.changePct >= 0;
                return (
                  <button
                    key={item.symbol}
                    type="button"
                    onClick={() => {
                      setInspectedSymbol(item.symbol);
                      if (chartMode !== 'stock') setChartMode('stock');
                    }}
                    className={`min-w-[136px] max-w-[162px] shrink-0 text-left px-3 py-2.5 rounded-xl border transition-colors duration-150 ${
                      isSelected
                        ? 'bg-[#4F5FEF]/10 dark:bg-[#6C7CFF]/15 border-[#4F5FEF] dark:border-[#6C7CFF]'
                        : 'bg-white dark:bg-[#141824] border-[#E2E7F0] dark:border-[#232A3B] hover:border-[#CBD5E1] dark:hover:border-[#323C54]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="font-mono text-xs font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                        {item.symbol}
                      </span>
                      <span
                        className={`font-mono tabular-nums text-[10.5px] font-semibold ${
                          isPos ? 'text-[#0D946C] dark:text-[#1FD195]' : 'text-[#D63C49] dark:text-[#F05A66]'
                        }`}
                      >
                        {formatPct(item.changePct)}
                      </span>
                    </div>
                    <div className="text-[10.5px] text-[#475569] dark:text-[#8C95AA] truncate mt-0.5">
                      {item.name}
                    </div>
                    <div className="flex items-center justify-between gap-1 mt-1.5 font-mono tabular-nums text-[11px]">
                      <span className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                        {formatIDR(item.close)}
                      </span>
                      {item.weightPct !== null && (
                        <span className="text-[10px] text-[#475569] dark:text-[#8C95AA]">
                          {item.weightPct.toFixed(1)}%
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* IMAGE 1 + 2 + 3: 2/3 PRIMARY WORKBENCH CHART + 1/3 SELECTED STOCK INSPECTOR */}
          {widgets.primaryAnalytics && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              {/* Left 2/3: Interactive Chart Workbench */}
              <Panel className="lg:col-span-2 overflow-hidden">
                <SectionHeader
                  title={
                    chartMode === 'stock'
                      ? `Grafik Harga ${inspectedStock?.symbol ?? resolvedInspectedSymbol} — ${inspectedStock?.name ?? ''}`
                      : chartMode === 'rolling'
                        ? 'Sensitivitas Pasar & Volatilitas (20H Rolling)'
                        : chartMode === 'drawdown'
                          ? 'Jejak Penurunan Maksimal (Drawdown)'
                          : chartMode === 'monthly'
                            ? 'Return Bulanan: Portofolio vs IHSG'
                            : 'Kurva Ekuitas Portofolio vs IHSG'
                  }
                  meta={[`Periode ${period}`, `${alignedAnalysis.series.length} Hari Bursa`]}
                  actions={
                    <SegmentedControl
                      value={chartMode}
                      onChange={setChartMode}
                      ariaLabel="Mode Grafik Kinerja"
                      options={[
                        { value: 'equity', label: 'Ekuitas' },
                        { value: 'stock', label: `Saham (${resolvedInspectedSymbol})` },
                        { value: 'rolling', label: 'Risiko' },
                        { value: 'drawdown', label: 'Drawdown' },
                        { value: 'monthly', label: 'Bulanan' },
                      ]}
                    />
                  }
                />

                {/* IMAGE 1 SIGNATURE 4-CELL CHART SUB-HEADER */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-[#E2E7F0] dark:bg-[#232A3B] border-b border-[#E2E7F0] dark:border-[#232A3B]">
                  <div className="px-3 py-2 bg-white dark:bg-[#141824] min-w-0">
                    <div className="text-[9.5px] font-semibold uppercase tracking-[0.06em] text-[#475569] dark:text-[#8C95AA]">
                      {chartMode === 'stock' ? 'Emiten' : 'Portofolio'}
                    </div>
                    <div className="font-mono text-xs sm:text-sm font-bold text-[#0F172A] dark:text-[#F1F5F9] truncate mt-0.5">
                      {chartMode === 'stock' ? resolvedInspectedSymbol : activePortfolio?.name ?? 'Utama'}
                    </div>
                  </div>
                  <div className="px-3 py-2 bg-white dark:bg-[#141824] min-w-0">
                    <div className="text-[9.5px] font-semibold uppercase tracking-[0.06em] text-[#475569] dark:text-[#8C95AA]">
                      {chartMode === 'stock' ? 'Harga Penutupan' : 'Nilai Portofolio'}
                    </div>
                    <div className="font-mono tabular-nums text-xs sm:text-sm font-bold text-[#0F172A] dark:text-[#F1F5F9] mt-0.5">
                      {chartMode === 'stock'
                        ? formatIDR(inspectedStock?.close)
                        : formatCompactIDR(summary?.totalValue)}
                    </div>
                  </div>
                  <div className="px-3 py-2 bg-white dark:bg-[#141824] min-w-0">
                    <div className="text-[9.5px] font-semibold uppercase tracking-[0.06em] text-[#475569] dark:text-[#8C95AA]">
                      {chartMode === 'stock' ? 'Perubahan 1H' : `${period} Return`}
                    </div>
                    <div
                      className={`font-mono tabular-nums text-xs sm:text-sm font-bold mt-0.5 ${
                        (chartMode === 'stock' ? inspectedStock?.changePct ?? 0 : periodPerfPct) >= 0
                          ? 'text-[#0D946C] dark:text-[#1FD195]'
                          : 'text-[#D63C49] dark:text-[#F05A66]'
                      }`}
                    >
                      {chartMode === 'stock'
                        ? formatPct(inspectedStock?.changePct)
                        : formatPct(periodPerfPct)}
                    </div>
                  </div>
                  <div className="px-3 py-2 bg-white dark:bg-[#141824] min-w-0">
                    <div className="text-[9.5px] font-semibold uppercase tracking-[0.06em] text-[#475569] dark:text-[#8C95AA]">
                      {chartMode === 'stock' ? 'RSI (14) / PER' : 'Sharpe / Max DD'}
                    </div>
                    <div className="font-mono tabular-nums text-xs sm:text-sm font-bold text-[#0F172A] dark:text-[#F1F5F9] mt-0.5">
                      {chartMode === 'stock'
                        ? `${inspectedStock?.technicals.rsi14?.toFixed(1) ?? '—'} · ${
                            inspectedStock?.ratios?.per?.toFixed(1) ?? '—'
                          }x`
                        : `${alignedAnalysis.risk.sharpeRatio?.toFixed(2) ?? '—'} · ${formatPct(
                            alignedAnalysis.risk.maxDrawdownPct,
                            1
                          )}`}
                    </div>
                  </div>
                </div>

                <div className="p-2.5 sm:p-3">
                  {chartMode === 'stock' ? (
                    inspectedBars.length > 0 ? (
                      <LightweightPriceChart
                        bars={inspectedBars}
                        chartType="candlestick"
                        allowModeToggle
                        height={300}
                        mobileHeight={230}
                        defaultRange="6M"
                        testId="dashboard-stock-candlestick-chart"
                      />
                    ) : (
                      <EmptyState
                        title="Memuat Data Candlestick"
                        description={`Mengambil data historis harga untuk ${resolvedInspectedSymbol}.`}
                      />
                    )
                  ) : alignedAnalysis.series.length > 1 ? (
                    <EChartBox
                      option={primaryChartOption}
                      height={310}
                      mobileHeight={230}
                      testId="dashboard-primary-chart"
                    />
                  ) : (
                    <EmptyState
                      title="Data Kurva Belum Tersedia"
                      description="Tambahkan kepemilikan saham atau muat ulang data historis BEI untuk menampilkan analisis kinerja."
                    />
                  )}
                </div>
              </Panel>

              {/* Right 1/3: IMAGE 2 FUNDAMENTAL INSPECTOR COLUMN */}
              <Panel className="flex flex-col justify-between overflow-hidden" testId="dashboard-stock-inspector">
                <div>
                  <div className="px-4 py-3 border-b border-[#E2E7F0] dark:border-[#232A3B] flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-sm font-bold text-[#4F5FEF] dark:text-[#8D9BFF]">
                          {inspectedStock?.symbol ?? resolvedInspectedSymbol}
                        </span>
                        <span className="text-[10.5px] text-[#475569] dark:text-[#8C95AA] truncate">
                          {inspectedStock?.sectorName ?? 'BEI'}
                        </span>
                      </div>
                      <h3 className="font-heading text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] truncate mt-0.5">
                        {inspectedStock?.name ?? 'Pilih emiten pada strip di atas'}
                      </h3>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono tabular-nums text-sm font-bold text-[#0F172A] dark:text-[#F1F5F9]">
                        {formatIDR(inspectedStock?.close)}
                      </div>
                      <div
                        className={`font-mono tabular-nums text-[11px] font-semibold ${
                          (inspectedStock?.changePct ?? 0) >= 0
                            ? 'text-[#0D946C] dark:text-[#1FD195]'
                            : 'text-[#D63C49] dark:text-[#F05A66]'
                        }`}
                      >
                        {formatPct(inspectedStock?.changePct)}
                      </div>
                    </div>
                  </div>

                  {/* Compact 2x4 Fundamental Metrics Grid */}
                  <div className="grid grid-cols-2 gap-px bg-[#E2E7F0] dark:bg-[#232A3B] border-b border-[#E2E7F0] dark:border-[#232A3B]">
                    {[
                      {
                        k: 'Market Cap',
                        v: formatCompactIDR(inspectedStock?.marketCap),
                      },
                      {
                        k: 'PER / PBV',
                        v: `${inspectedStock?.ratios?.per?.toFixed(1) ?? '—'}x / ${
                          inspectedStock?.ratios?.pbv?.toFixed(2) ?? '—'
                        }x`,
                      },
                      {
                        k: 'ROE / Net Margin',
                        v: `${inspectedStock?.ratios?.roePct?.toFixed(1) ?? '—'}% / ${
                          inspectedStock?.ratios?.netMarginPct?.toFixed(1) ?? '—'
                        }%`,
                      },
                      {
                        k: 'Div. Yield / DER',
                        v: `${inspectedStock?.ratios?.dividendYieldPct?.toFixed(2) ?? '—'}% / ${
                          inspectedStock?.ratios?.der?.toFixed(2) ?? '—'
                        }x`,
                      },
                      {
                        k: 'Posisi Anda',
                        v: inspectedHolding
                          ? `${inspectedHolding.lots.toLocaleString('id-ID')} lot`
                          : 'Belum Dimiliki',
                      },
                      {
                        k: 'Nilai Posisi',
                        v: inspectedHolding ? formatCompactIDR(inspectedHolding.marketValue) : 'Rp 0',
                      },
                    ].map((cell) => (
                      <div key={cell.k} className="px-3.5 py-2.5 bg-white dark:bg-[#141824]">
                        <div className="text-[10px] text-[#475569] dark:text-[#8C95AA]">{cell.k}</div>
                        <div className="font-mono tabular-nums text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] mt-0.5 truncate">
                          {cell.v}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* 52-Week Range Track Bar */}
                  <div className="px-4 py-3 border-b border-[#E2E7F0] dark:border-[#232A3B]">
                    <RangeTrackBar
                      low={inspectedStock?.low52w}
                      high={inspectedStock?.high52w}
                      current={inspectedStock?.close}
                    />
                  </div>
                </div>

                {/* Inspector Footer Actions */}
                <div className="p-3.5 flex flex-wrap items-center justify-between gap-2 bg-[#F5F7FA] dark:bg-[#10131C]">
                  <button
                    type="button"
                    onClick={() => setTxModalOpen(true)}
                    className="wt-btn-primary !h-7 !px-2.5 text-[11px]"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Transaksi</span>
                  </button>
                  <div className="flex items-center gap-3 text-[11px] font-medium">
                    <Link
                      to={`/technical?symbol=${resolvedInspectedSymbol}`}
                      className="text-[#475569] dark:text-[#8C95AA] hover:text-[#4F5FEF] dark:hover:text-[#8D9BFF]"
                    >
                      Teknikal →
                    </Link>
                    <Link
                      to={`/stocks/${resolvedInspectedSymbol}`}
                      className="text-[#4F5FEF] dark:text-[#8D9BFF] hover:underline"
                    >
                      Riset Penuh →
                    </Link>
                  </div>
                </div>
              </Panel>
            </div>
          )}

          {/* IMAGE 1 & 3 BOTTOM LEDGER WITH TABS & INLINE SEARCH + IMAGE 2 52W RANGE SLIDER */}
          {widgets.contributors && (
            <Panel className="overflow-hidden">
              <div className="px-3 sm:px-4 py-2.5 border-b border-[#E2E7F0] dark:border-[#232A3B] flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <SegmentedControl
                    value={bottomTab}
                    onChange={setBottomTab}
                    ariaLabel="Tampilan Tabel Bawah"
                    options={[
                      { value: 'holdings', label: `Posisi Portofolio (${attributionRows.length})` },
                      { value: 'movers', label: 'Penggerak Pasar BEI' },
                    ]}
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2 ml-auto">
                  {bottomTab === 'holdings' && (
                    <>
                      <div className="relative">
                        <Search className="w-3 h-3 text-[#64748B] dark:text-[#8C95AA] absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={ledgerQuery}
                          onChange={(e) => setLedgerQuery(e.target.value)}
                          placeholder="Filter emiten..."
                          aria-label="Filter posisi portofolio"
                          className="wt-input !h-7 pl-6 pr-2 w-32 sm:w-44 text-[11px]"
                        />
                      </div>
                      <AdaptiveColumnToggle
                        showAllColumns={showAllLedgerCols}
                        onToggle={() => setShowAllLedgerCols((v) => !v)}
                      />
                    </>
                  )}
                  <Link
                    to={bottomTab === 'holdings' ? '/holdings' : '/markets'}
                    className="text-xs font-medium text-[#4F5FEF] dark:text-[#8D9BFF] hover:underline whitespace-nowrap"
                  >
                    Lihat Semua →
                  </Link>
                </div>
              </div>

              {bottomTab === 'holdings' ? (
                filteredHoldings.length === 0 ? (
                  <EmptyState
                    title="Tidak Ada Posisi Ditemukan"
                    description="Catat transaksi BUY saham BEI untuk melacak kinerja tiap emiten dan rentang harga 52 minggu."
                    actionLabel="Catat Transaksi"
                    onAction={() => setTxModalOpen(true)}
                  />
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-[11px] sm:text-xs">
                      <thead>
                        <tr className="wt-table-head">
                          <th className="text-left px-3 sm:px-4 py-2 font-medium wt-sticky-col">Emiten</th>
                          <th className={`text-right px-3 py-2 font-medium whitespace-nowrap ${showAllLedgerCols ? '' : 'hidden md:table-cell'}`}>
                            Harga
                          </th>
                          <th className="text-right px-2 sm:px-3 py-2 font-medium whitespace-nowrap">1H (%)</th>
                          <th className="text-right px-2 sm:px-3 py-2 font-medium whitespace-nowrap">Nilai Pasar</th>
                          <th className="text-right px-2 sm:px-3 py-2 font-medium whitespace-nowrap">Unrealized P/L</th>
                          <th className={`text-left px-3 py-2 font-medium whitespace-nowrap ${showAllLedgerCols ? '' : 'hidden lg:table-cell'}`}>
                            52W Range
                          </th>
                          <th className="text-right px-3 sm:px-4 py-2 font-medium whitespace-nowrap">Bobot</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredHoldings.slice(0, 8).map((h) => {
                          const st = stocks.find((s) => s.symbol === h.symbol);
                          return (
                            <tr
                              key={h.symbol}
                              onClick={() => setInspectedSymbol(h.symbol)}
                              className="wt-table-row cursor-pointer"
                            >
                              <td className="px-3 sm:px-4 py-2 sm:py-2.5 wt-sticky-col">
                                <Link
                                  to={`/stocks/${h.symbol}`}
                                  onClick={(e) => e.stopPropagation()}
                                  className="font-mono font-semibold text-[#4F5FEF] dark:text-[#8D9BFF] hover:underline"
                                >
                                  {h.symbol}
                                </Link>
                                <div className="text-[10px] sm:text-[11px] text-[#475569] dark:text-[#8C95AA] truncate max-w-[100px] sm:max-w-[160px]">
                                  {h.assetName}
                                </div>
                              </td>
                              <td className={`px-3 py-2 sm:py-2.5 text-right font-mono tabular-nums whitespace-nowrap ${showAllLedgerCols ? '' : 'hidden md:table-cell'}`}>
                                {formatIDR(st?.close ?? h.marketPrice)}
                              </td>
                              <td
                                className={`px-2 sm:px-3 py-2 sm:py-2.5 text-right font-mono tabular-nums whitespace-nowrap ${
                                  h.dailyChangePct >= 0
                                    ? 'text-[#0D946C] dark:text-[#1FD195]'
                                    : 'text-[#D63C49] dark:text-[#F05A66]'
                                }`}
                              >
                                {formatPct(h.dailyChangePct)}
                              </td>
                              <td className="px-2 sm:px-3 py-2 sm:py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                                {formatIDR(h.marketValue)}
                              </td>
                              <td
                                className={`px-2 sm:px-3 py-2 sm:py-2.5 text-right font-mono tabular-nums whitespace-nowrap ${
                                  h.unrealizedPnl >= 0
                                    ? 'text-[#0D946C] dark:text-[#1FD195]'
                                    : 'text-[#D63C49] dark:text-[#F05A66]'
                                }`}
                              >
                                <div>{formatIDR(h.unrealizedPnl, true)}</div>
                                <div className="text-[10px]">{formatPct(h.unrealizedPnlPct)}</div>
                              </td>
                              <td className={`px-3 py-2 sm:py-2.5 ${showAllLedgerCols ? '' : 'hidden lg:table-cell'}`}>
                                <RangeTrackBar
                                  compact
                                  low={st?.low52w}
                                  high={st?.high52w}
                                  current={st?.close ?? h.marketPrice}
                                />
                              </td>
                              <td className="px-3 sm:px-4 py-2 sm:py-2.5 text-right font-mono tabular-nums font-medium whitespace-nowrap">
                                {h.weightPct.toFixed(1)}%
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-[#E2E7F0] dark:divide-[#232A3B]">
                  {[
                    { title: 'Top Gainers', rows: overview?.topGainers ?? [], tone: 'pos' },
                    { title: 'Top Losers', rows: overview?.topLosers ?? [], tone: 'neg' },
                    { title: 'Most Active (Nilai)', rows: overview?.mostActive ?? [], tone: 'neutral' },
                  ].map((col) => (
                    <div key={col.title} className="p-3.5 space-y-2">
                      <div
                        className={`text-xs font-semibold ${
                          col.tone === 'pos'
                            ? 'text-[#0D946C] dark:text-[#1FD195]'
                            : col.tone === 'neg'
                              ? 'text-[#D63C49] dark:text-[#F05A66]'
                              : 'text-[#4F5FEF] dark:text-[#8D9BFF]'
                        }`}
                      >
                        {col.title}
                      </div>
                      {col.rows.slice(0, 5).map((r) => (
                        <Link
                          key={r.symbol}
                          to={`/stocks/${r.symbol}`}
                          className="flex items-center justify-between text-xs py-1 rounded hover:bg-[#F1F4F9] dark:hover:bg-[#1B2030] px-1.5 -mx-1.5 transition-colors"
                        >
                          <span className="font-mono font-semibold">{r.symbol}</span>
                          <span className="font-mono tabular-nums">{formatIDR(r.close)}</span>
                          <span
                            className={`font-mono tabular-nums ${
                              r.changePct >= 0
                                ? 'text-[#0D946C] dark:text-[#1FD195]'
                                : 'text-[#D63C49] dark:text-[#F05A66]'
                            }`}
                          >
                            {formatPct(r.changePct)}
                          </span>
                        </Link>
                      ))}
                    </div>
                  ))}
                </div>
              )}
            </Panel>
          )}

          {/* Executive Intelligence, Real vs Nominal Return & Prioritized Insights */}
          {widgets.executiveIntelligence && (
            <ExecutiveIntelligencePanel
              portfolio={activePortfolio}
              risk={alignedAnalysis.risk}
              periodCagrPct={alignedAnalysis.periodCagrPct}
              latestDate={overview?.freshness.latestDate ?? null}
              isStaleData={Boolean(overview?.freshness.isStale)}
            />
          )}

          {/* Daily Intelligence Brief (Macro News & IDX Market Summary) */}
          {widgets.dailyBrief && <DailyIntelligenceBrief />}

          {/* Indonesian Macroeconomic Calendar & IDX Sector Impacts */}
          {widgets.economicCalendar && (
            <EconomicCalendar
              selectedSector={selectedSector}
              onSelectSector={setSelectedSector}
              heatmapRef={heatmapRef}
            />
          )}

          {/* Interactive IDX Sector Market Heatmap (D3) */}
          {widgets.marketHeatmap && (
            <div ref={heatmapRef}>
              <MarketHeatmap
                stocks={stocks}
                loading={marketLoading}
                sectorFilter={selectedSector}
                onSectorFilterChange={setSelectedSector}
              />
            </div>
          )}
        </div>
      )}

      {/* TAB 2: CROSS-SECTIONAL FACTOR & SECTOR INTELLIGENCE */}
      {workspaceTab === 'factor' && (
        <div className="space-y-4">
          <InteractiveFactorMatrix
            stocks={stocks}
            selectedSector={selectedSector}
            onSelectSector={setSelectedSector}
          />
          <MarketHeatmap
            stocks={stocks}
            loading={marketLoading}
            sectorFilter={selectedSector}
            onSectorFilterChange={setSelectedSector}
          />
        </div>
      )}

      {/* TAB 3: PORTFOLIO QUANT RISK, ATTRIBUTION & STRESS-TEST */}
      {workspaceTab === 'quant' && (
        <PortfolioQuantDesk
          analysis={alignedAnalysis}
          attribution={attributionRows}
          cashBalance={summary?.cashBalance ?? 0}
          portfolio={activePortfolio}
          stocks={stocks}
          holdingPriceMap={holdingPriceMap}
          sectorsData={sectorsData}
          period={period}
        />
      )}

      <TransactionModal open={txModalOpen} onClose={() => setTxModalOpen(false)} />
    </div>
  );
}
