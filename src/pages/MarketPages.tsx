import React, { useState, useEffect, useMemo } from 'react';
import { Link, useParams, useNavigate } from 'react-router-dom';
import {
  BookmarkPlus,
  Plus,
  ArrowUpRight,
  ArrowDownRight,
  RefreshCw,
  ArrowUp,
  ArrowDown,
  ArrowUpDown,
} from 'lucide-react';
import { useTerminal } from '../context/TerminalContext.tsx';
import { fetchJson } from '../lib/apiClient.ts';
import {
  Panel,
  SectionHeader,
  PageHeader,
  MetricStrip,
  SegmentedControl,
  AdaptiveColumnToggle,
  LightweightPriceChart,
  RangeTrackBar,
  EChartBox,
  TableSkeleton,
  EmptyState,
  type LWBar,
} from '../components/ui/TerminalPrimitives.tsx';
import { TransactionModal } from '../components/portfolio/TransactionModal.tsx';
import { SectorDistributionHeatmap } from '../components/market/SectorDistributionHeatmap.tsx';
import { GlobalMacroPulsePanel } from '../components/market/GlobalMacroPulsePanel.tsx';
import {
  formatIDR,
  formatCompactIDR,
  formatPct,
  calculateDCF,
  calculateDDM,
  computeSMA,
  computeRSI,
} from '../lib/finance.ts';

function SortArrow({ active, dir }: { active: boolean; dir: 'asc' | 'desc' }) {
  if (!active) return <ArrowUpDown className="w-3 h-3 opacity-45 shrink-0" aria-hidden="true" />;
  return dir === 'asc' ? (
    <ArrowUp className="w-3 h-3 text-[#4F5FEF] dark:text-[#6C7CFF] shrink-0" aria-hidden="true" />
  ) : (
    <ArrowDown className="w-3 h-3 text-[#4F5FEF] dark:text-[#6C7CFF] shrink-0" aria-hidden="true" />
  );
}

// 1. /markets — IDX Market Overview (Indices, Movers, USD/IDR, Sector Pulse)
export function MarketsPage() {
  const { overview, stocks, marketLoading, syncLiveMarket, syncingLive, lastSyncedAt } = useTerminal();
  const [selectedIndex, setSelectedIndex] = useState('^JKSE');
  const [indexBars, setIndexBars] = useState<LWBar[]>([]);

  const syncEpoch = overview?.freshness?.lastSyncedAt ?? lastSyncedAt ?? overview?.freshness?.latestDate;

  useEffect(() => {
    fetchJson<{ bars?: LWBar[] }>(`/api/market/indices/${encodeURIComponent(selectedIndex)}/history`)
      .then((d) => {
        if (d.bars) setIndexBars(d.bars);
      })
      .catch(() => {});
  }, [selectedIndex, syncEpoch]);

  const idxObj = overview?.indices.find((i) => i.symbol === selectedIndex) ?? overview?.indices[0];
  const syncedTimeStr = lastSyncedAt
    ? new Date(lastSyncedAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' }) + ' WIB'
    : null;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Market Update — Kondisi Bursa Saham BEI Hari Ini"
        subtitle="Pantau pergerakan IHSG, kurs USD/IDR, dan saham top movers yang paling ramai ditransaksikan hari ini."
        meta={[
          overview?.usdIdr ? `USD/IDR: Rp ${overview.usdIdr.rate.toLocaleString('id-ID')}` : 'USD/IDR: —',
          `Data: ${overview?.freshness.latestDate ?? '—'}`,
          ...(syncedTimeStr ? [`Sync ${syncedTimeStr}`] : []),
        ]}
        actions={
          <button
            type="button"
            onClick={() => syncLiveMarket()}
            disabled={syncingLive}
            className="wt-btn-primary"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncingLive ? 'animate-spin' : ''}`} />
            <span>{syncingLive ? 'Menyinkronkan...' : 'Sinkronkan Live'}</span>
          </button>
        }
      />

      {/* Indices Selector Strip */}
      <Panel className="overflow-hidden">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#E2E7F0] dark:divide-[#232A3B]">
          {(overview?.indices ?? []).map((idx) => {
            const active = selectedIndex === idx.symbol;
            return (
              <button
                key={idx.symbol}
                type="button"
                aria-pressed={active}
                onClick={() => setSelectedIndex(idx.symbol)}
                className={`text-left px-4 py-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#6C7CFF]/50 ${
                  active
                    ? 'bg-[#4F5FEF]/[0.07] dark:bg-[#6C7CFF]/[0.12]'
                    : 'hover:bg-[#F1F4F9] dark:hover:bg-[#1B2030]/70'
                }`}
              >
                <div className="flex items-center justify-between text-xs">
                  <span className={`font-mono font-semibold ${active ? 'text-[#4F5FEF] dark:text-[#6C7CFF]' : ''}`}>
                    {idx.symbol}
                  </span>
                  <span
                    className={`font-mono tabular-nums font-semibold ${
                      idx.changePct >= 0
                        ? 'text-[#0D946C] dark:text-[#1FD195]'
                        : 'text-[#D63C49] dark:text-[#F05A66]'
                    }`}
                  >
                    {formatPct(idx.changePct)}
                  </span>
                </div>
                <div className="text-[11px] text-[#475569] dark:text-[#8C95AA] truncate mt-0.5">{idx.name}</div>
                <div className="font-mono tabular-nums text-base font-semibold mt-1 text-[#0F172A] dark:text-[#F1F5F9]">
                  {idx.close.toLocaleString('id-ID', { maximumFractionDigits: 2 })}
                </div>
              </button>
            );
          })}
        </div>
      </Panel>

      <Panel>
        <SectionHeader
          title={`Grafik Indeks ${idxObj?.name ?? selectedIndex} (${selectedIndex})`}
          meta={[`Sumber: ${idxObj?.sourceProvider ?? 'BEI'}`, `Terakhir: ${idxObj?.priceDate ?? '—'}`]}
        />
        <div className="p-3">
          {indexBars.length > 0 ? (
            <LightweightPriceChart bars={indexBars} chartType="area" height={320} testId="market-index-chart" />
          ) : (
            <TableSkeleton rows={4} cols={4} />
          )}
        </div>
      </Panel>

      {/* D3 Sectoral Performance & Daily Gain/Loss Distribution Heatmap */}
      <SectorDistributionHeatmap stocks={stocks} loading={marketLoading} />

      {/* Cross-Asset Global Indices, FX & Commodities */}
      <GlobalMacroPulsePanel />

      {/* Movers */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {[
          { title: 'Top Gainers BEI', rows: overview?.topGainers ?? [] },
          { title: 'Top Losers BEI', rows: overview?.topLosers ?? [] },
          { title: 'Nilai Transaksi Terbesar (Most Active)', rows: overview?.mostActive ?? [] },
        ].map((box) => (
          <Panel key={box.title}>
            <SectionHeader title={box.title} meta={[`${stocks.length} Saham Dipantau`]} />
            {marketLoading ? (
              <TableSkeleton rows={5} cols={3} />
            ) : (
              <div className="divide-y divide-[#E2E7F0]/70 dark:divide-[#232A3B]/70">
                {box.rows.map((r) => (
                  <Link
                    key={r.symbol}
                    to={`/stocks/${r.symbol}`}
                    className="px-4 py-2.5 flex items-center justify-between text-xs hover:bg-[#F1F4F9] dark:hover:bg-[#1B2030] transition-colors"
                  >
                    <div className="min-w-0 pr-2">
                      <div className="font-mono font-semibold text-[#4F5FEF] dark:text-[#6C7CFF]">{r.symbol}</div>
                      <div className="text-[11px] text-[#475569] dark:text-[#8C95AA] truncate max-w-[160px]">
                        {r.name}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono tabular-nums font-medium">{formatIDR(r.close)}</div>
                      <div
                        className={`font-mono tabular-nums text-[11px] flex items-center justify-end ${
                          r.changePct >= 0
                            ? 'text-[#0D946C] dark:text-[#1FD195]'
                            : 'text-[#D63C49] dark:text-[#F05A66]'
                        }`}
                      >
                        {r.changePct >= 0 ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownRight className="w-3 h-3" />}
                        {formatPct(r.changePct)}
                      </div>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </Panel>
        ))}
      </div>
    </div>
  );
}

// 2. /stocks — IDX Stock Universe Directory
export function StocksListPage() {
  const { stocks, marketLoading } = useTerminal();
  const [query, setQuery] = useState('');
  const [sectorFilter, setSectorFilter] = useState('ALL');
  const [indexFilter, setIndexFilter] = useState('ALL');
  const [sortBy, setSortBy] = useState<'symbol' | 'marketCap' | 'changePct' | 'per' | 'roePct' | 'dividendYieldPct'>('marketCap');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [showAllCols, setShowAllCols] = useState(false);

  const sectorsList = useMemo(
    () => Array.from(new Set(stocks.map((s) => s.sectorName))).sort(),
    [stocks]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = stocks.filter((s) => {
      if (sectorFilter !== 'ALL' && s.sectorName !== sectorFilter) return false;
      if (indexFilter !== 'ALL' && !s.indicesMembership.includes(indexFilter)) return false;
      if (q && !s.symbol.toLowerCase().includes(q) && !s.name.toLowerCase().includes(q)) return false;
      return true;
    });

    return [...list].sort((a, b) => {
      const getVal = (item: typeof a): number | string => {
        if (sortBy === 'symbol') return item.symbol;
        if (sortBy === 'marketCap') return item.marketCap ?? 0;
        if (sortBy === 'changePct') return item.changePct;
        if (sortBy === 'per') return item.ratios?.per ?? 9999;
        if (sortBy === 'roePct') return item.ratios?.roePct ?? -999;
        return item.ratios?.dividendYieldPct ?? 0;
      };
      const va = getVal(a);
      const vb = getVal(b);
      if (typeof va === 'string' && typeof vb === 'string') {
        return sortDir === 'asc' ? va.localeCompare(vb) : vb.localeCompare(va);
      }
      return sortDir === 'asc' ? Number(va) - Number(vb) : Number(vb) - Number(va);
    });
  }, [stocks, query, sectorFilter, indexFilter, sortBy, sortDir]);

  const toggleSort = (col: typeof sortBy) => {
    if (sortBy === col) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortBy(col);
      setSortDir(col === 'symbol' ? 'asc' : 'desc');
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Explore Saham Unggulan Bursa Efek Indonesia"
        subtitle="Temukan profil emiten, rasio valuasi penting, dan performa keuangan lintas 11 sektor utama di BEI."
        actions={
          <Link to="/screener" className="wt-btn-primary">
            Buka Multi-Factor Screener →
          </Link>
        }
      />

      <Panel>
        <div className="px-3 sm:px-4 py-2.5 sm:py-3 border-b border-[#E2E7F0] dark:border-[#232A3B] flex flex-wrap items-center gap-2 sm:gap-3 text-xs">
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari kode atau nama emiten..."
            aria-label="Cari kode atau nama emiten"
            className="wt-input w-full sm:w-56"
          />
          <select
            value={sectorFilter}
            onChange={(e) => setSectorFilter(e.target.value)}
            aria-label="Filter Sektor IDX-IC"
            className="wt-select flex-1 sm:flex-none min-w-0"
          >
            <option value="ALL">Semua Sektor IDX-IC</option>
            {sectorsList.map((sec) => (
              <option key={sec} value={sec}>{sec}</option>
            ))}
          </select>
          <select
            value={indexFilter}
            onChange={(e) => setIndexFilter(e.target.value)}
            aria-label="Filter Indeks BEI"
            className="wt-select flex-1 sm:flex-none min-w-0"
          >
            <option value="ALL">Semua Indeks</option>
            <option value="LQ45">LQ45</option>
            <option value="IDX30">IDX30</option>
            <option value="IDX80">IDX80</option>
            <option value="ISSI">ISSI (Syariah)</option>
          </select>
          <div className="ml-auto flex items-center gap-2">
            <AdaptiveColumnToggle
              showAllColumns={showAllCols}
              onToggle={() => setShowAllCols((v) => !v)}
            />
            <span className="font-mono tabular-nums text-[#475569] dark:text-[#8C95AA]">
              {filtered.length} emiten
            </span>
          </div>
        </div>

        {marketLoading ? (
          <TableSkeleton rows={8} cols={7} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="wt-table-head">
                  <th className="text-left px-3 sm:px-4 py-2 sm:py-2.5 font-medium wt-sticky-col">
                    <button
                      type="button"
                      onClick={() => toggleSort('symbol')}
                      className="inline-flex items-center gap-1 hover:text-[#0F172A] dark:hover:text-[#F1F5F9] transition-colors"
                    >
                      <span>Emiten</span>
                      <SortArrow active={sortBy === 'symbol'} dir={sortDir} />
                    </button>
                  </th>
                  <th className={`text-left px-3 py-2 sm:py-2.5 font-medium whitespace-nowrap ${showAllCols ? '' : 'hidden lg:table-cell'}`}>
                    Sektor
                  </th>
                  <th className="text-right px-3 py-2 sm:py-2.5 font-medium whitespace-nowrap">Harga (IDR)</th>
                  <th className="text-right px-3 py-2 sm:py-2.5 font-medium whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => toggleSort('changePct')}
                      className="inline-flex items-center gap-1 ml-auto hover:text-[#0F172A] dark:hover:text-[#F1F5F9] transition-colors"
                    >
                      <span>1D %</span>
                      <SortArrow active={sortBy === 'changePct'} dir={sortDir} />
                    </button>
                  </th>
                  <th className={`text-right px-3 py-2 sm:py-2.5 font-medium whitespace-nowrap ${showAllCols ? '' : 'hidden lg:table-cell'}`}>
                    <button
                      type="button"
                      onClick={() => toggleSort('marketCap')}
                      className="inline-flex items-center gap-1 ml-auto hover:text-[#0F172A] dark:hover:text-[#F1F5F9] transition-colors"
                    >
                      <span>Market Cap</span>
                      <SortArrow active={sortBy === 'marketCap'} dir={sortDir} />
                    </button>
                  </th>
                  <th className={`text-right px-3 py-2 sm:py-2.5 font-medium whitespace-nowrap ${showAllCols ? '' : 'hidden lg:table-cell'}`}>
                    <button
                      type="button"
                      onClick={() => toggleSort('per')}
                      className="inline-flex items-center gap-1 ml-auto hover:text-[#0F172A] dark:hover:text-[#F1F5F9] transition-colors"
                    >
                      <span>PER</span>
                      <SortArrow active={sortBy === 'per'} dir={sortDir} />
                    </button>
                  </th>
                  <th className={`text-right px-3 py-2 sm:py-2.5 font-medium whitespace-nowrap ${showAllCols ? '' : 'hidden lg:table-cell'}`}>
                    PBV
                  </th>
                  <th className={`text-right px-3 py-2 sm:py-2.5 font-medium whitespace-nowrap ${showAllCols ? '' : 'hidden lg:table-cell'}`}>
                    <button
                      type="button"
                      onClick={() => toggleSort('roePct')}
                      className="inline-flex items-center gap-1 ml-auto hover:text-[#0F172A] dark:hover:text-[#F1F5F9] transition-colors"
                    >
                      <span>ROE %</span>
                      <SortArrow active={sortBy === 'roePct'} dir={sortDir} />
                    </button>
                  </th>
                  <th className={`text-left px-3 py-2 sm:py-2.5 font-medium whitespace-nowrap ${showAllCols ? '' : 'hidden lg:table-cell'}`}>
                    52W Range
                  </th>
                  <th className={`text-right px-4 py-2 sm:py-2.5 font-medium whitespace-nowrap ${showAllCols ? '' : 'hidden lg:table-cell'}`}>
                    <button
                      type="button"
                      onClick={() => toggleSort('dividendYieldPct')}
                      className="inline-flex items-center gap-1 ml-auto hover:text-[#0F172A] dark:hover:text-[#F1F5F9] transition-colors"
                    >
                      <span>Div. Yield</span>
                      <SortArrow active={sortBy === 'dividendYieldPct'} dir={sortDir} />
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((s) => (
                  <tr key={s.symbol} className="wt-table-row">
                    <td className="px-3 sm:px-4 py-2 sm:py-2.5 wt-sticky-col">
                      <Link
                        to={`/stocks/${s.symbol}`}
                        className="font-mono font-semibold text-[#4F5FEF] dark:text-[#6C7CFF] hover:underline"
                      >
                        {s.symbol}
                      </Link>
                      <div className="text-[11px] text-[#475569] dark:text-[#8C95AA] truncate max-w-[125px] sm:max-w-[200px]">{s.name}</div>
                    </td>
                    <td className={`px-3 py-2 sm:py-2.5 text-[#475569] dark:text-[#8C95AA] whitespace-nowrap ${showAllCols ? '' : 'hidden lg:table-cell'}`}>
                      <div>{s.sectorName}</div>
                      <div className="text-[10px] font-mono">{s.indicesMembership.slice(0, 3).join(' · ')}</div>
                    </td>
                    <td className="px-3 py-2 sm:py-2.5 text-right font-mono tabular-nums font-medium whitespace-nowrap">{formatIDR(s.close)}</td>
                    <td
                      className={`px-3 py-2 sm:py-2.5 text-right font-mono tabular-nums whitespace-nowrap ${
                        s.changePct >= 0
                          ? 'text-[#0D946C] dark:text-[#1FD195]'
                          : 'text-[#D63C49] dark:text-[#F05A66]'
                      }`}
                    >
                      {formatPct(s.changePct)}
                    </td>
                    <td className={`px-3 py-2 sm:py-2.5 text-right font-mono tabular-nums whitespace-nowrap ${showAllCols ? '' : 'hidden lg:table-cell'}`}>{formatCompactIDR(s.marketCap)}</td>
                    <td className={`px-3 py-2 sm:py-2.5 text-right font-mono tabular-nums whitespace-nowrap ${showAllCols ? '' : 'hidden lg:table-cell'}`}>
                      {s.ratios?.per ? `${s.ratios.per.toFixed(1)}x` : '—'}
                    </td>
                    <td className={`px-3 py-2 sm:py-2.5 text-right font-mono tabular-nums whitespace-nowrap ${showAllCols ? '' : 'hidden lg:table-cell'}`}>
                      {s.ratios?.pbv ? `${s.ratios.pbv.toFixed(2)}x` : '—'}
                    </td>
                    <td className={`px-3 py-2 sm:py-2.5 text-right font-mono tabular-nums whitespace-nowrap ${showAllCols ? '' : 'hidden lg:table-cell'}`}>
                      {s.ratios?.roePct !== null && s.ratios?.roePct !== undefined ? `${s.ratios.roePct.toFixed(1)}%` : '—'}
                    </td>
                    <td className={`px-3 py-2 sm:py-2.5 ${showAllCols ? '' : 'hidden lg:table-cell'}`}>
                      <RangeTrackBar compact low={s.low52w} high={s.high52w} current={s.close} />
                    </td>
                    <td className={`px-4 py-2 sm:py-2.5 text-right font-mono tabular-nums text-[#0D946C] dark:text-[#1FD195] whitespace-nowrap ${showAllCols ? '' : 'hidden lg:table-cell'}`}>
                      {s.ratios?.dividendYieldPct ? `${s.ratios.dividendYieldPct.toFixed(2)}%` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}

// 3. /stocks/:symbol — Comprehensive Company Research Terminal
interface StockDetailPayload {
  asset: {
    symbol: string;
    yahooSymbol: string;
    name: string;
    board: string;
    listingDate: string | null;
    isSyariah: boolean;
    indicesMembership: string[];
    sharesOutstanding: number | null;
    sectorName: string;
    industryName: string;
  };
  profile: {
    descriptionId: string | null;
    descriptionEn: string | null;
    website: string | null;
    headquarters: string | null;
    ceoName: string | null;
    employeesCount: number | null;
  } | null;
  shareholders: Array<{
    holderName: string;
    holderType: string;
    shares: number;
    ownershipPct: number;
    isController: boolean;
  }>;
  statements: Array<{
    id: string;
    statementType: string;
    fiscalYear: number;
    periodLabel: string;
    sourceProvider: string;
    items: Array<{ lineCode: string; lineName: string; amount: number }>;
  }>;
  ratios: Array<{
    fiscalYear: number;
    periodLabel: string;
    per: number | null;
    pbv: number | null;
    evEbitda: number | null;
    roePct: number | null;
    roaPct: number | null;
    roicPct: number | null;
    der: number | null;
    currentRatio: number | null;
    grossMarginPct: number | null;
    operatingMarginPct: number | null;
    netMarginPct: number | null;
    revenueGrowthPct: number | null;
    netIncomeGrowthPct: number | null;
    dividendYieldPct: number | null;
    payoutRatioPct: number | null;
    eps: number | null;
    bvps: number | null;
    freeCashFlow: number | null;
  }>;
  dividends: Array<{
    id: string;
    fiscalYear: number;
    dividendType: string;
    dps: number;
    cumDate: string | null;
    exDate: string;
    paymentDate: string | null;
  }>;
  corporateActions: Array<{
    id: string;
    actionType: string;
    effectiveDate: string;
    description: string;
  }>;
  statistics: {
    marketCap: number | null;
    high52w: number | null;
    low52w: number | null;
    beta1y: number | null;
  } | null;
  prices: Array<LWBar & { adjClose: number; sourceProvider: string }>;
}

export function StockDetailPage() {
  const { symbol } = useParams<{ symbol: string }>();
  const navigate = useNavigate();
  const { watchlists, addWatchlistItem, theses, notes } = useTerminal();

  const [detail, setDetail] = useState<StockDetailPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'OVERVIEW' | 'FINANCIALS' | 'VALUATION' | 'DIVIDENDS' | 'NOTES'>('OVERVIEW');
  const [stmtTab, setStmtTab] = useState<'INCOME_STATEMENT' | 'BALANCE_SHEET' | 'CASH_FLOW'>('INCOME_STATEMENT');
  const [txOpen, setTxOpen] = useState(false);

  useEffect(() => {
    if (!symbol) return;
    setLoading(true);
    setError(null);
    fetchJson<StockDetailPayload>(`/api/market/stocks/${encodeURIComponent(symbol.toUpperCase())}`)
      .then((d) => {
        setDetail(d);
      })
      .catch((e) => setError(e instanceof Error ? e.message : 'Gagal memuat emiten.'))
      .finally(() => setLoading(false));
  }, [symbol]);

  const closes = useMemo(() => (detail?.prices ?? []).map((p) => p.close), [detail]);
  const sma20 = useMemo(() => computeSMA(closes, 20), [closes]);
  const sma50 = useMemo(() => computeSMA(closes, 50), [closes]);
  const rsi14 = useMemo(() => computeRSI(closes, 14), [closes]);

  if (loading) return <TableSkeleton rows={8} cols={4} />;
  if (error || !detail) {
    return (
      <EmptyState
        title="Data Emiten Tidak Ditemukan"
        description={error || 'Kode saham tidak tersedia di katalog BEI.'}
        actionLabel="Kembali ke Daftar Saham"
        onAction={() => navigate('/stocks')}
      />
    );
  }

  const latestPrice = detail.prices[detail.prices.length - 1];
  const prevPrice = detail.prices[detail.prices.length - 2] ?? latestPrice;
  const close = latestPrice?.close ?? 0;
  const changePct = prevPrice && prevPrice.close > 0 ? ((close - prevPrice.close) / prevPrice.close) * 100 : 0;
  const latestRatio = detail.ratios[detail.ratios.length - 1];

  // Statements grouped by fiscalYear
  const years = Array.from(new Set(detail.statements.map((s) => s.fiscalYear))).sort((a, b) => a - b);
  const activeStmts = detail.statements.filter((s) => s.statementType === stmtTab);
  const lineCodes = activeStmts[0]?.items.map((i) => ({ code: i.lineCode, name: i.lineName })) ?? [];

  // Latest Balance Sheet for net debt in quick DCF
  const latestBs = detail.statements
    .filter((s) => s.statementType === 'BALANCE_SHEET')
    .sort((a, b) => b.fiscalYear - a.fiscalYear)[0];
  const cashItem = latestBs?.items.find((i) => i.lineCode === 'CASH')?.amount ?? 0;
  const debtItem = latestBs?.items.find((i) => i.lineCode === 'TOTAL_DEBT')?.amount ?? 0;
  const netDebt = debtItem - cashItem;

  const dcf = calculateDCF({
    freeCashFlow: latestRatio?.freeCashFlow ?? null,
    sharesOutstanding: detail.asset.sharesOutstanding,
    netDebt,
    growthRate5Y: 0.08,
    terminalGrowthRate: 0.04,
    wacc: 0.105,
    currentPrice: close,
  });

  const latestDiv = detail.dividends[0]?.dps ?? null;
  const ddm = calculateDDM(latestDiv, 0.05, 0.11, close);

  const symTheses = theses.filter((t) => t.symbol === detail.asset.symbol);
  const symNotes = notes.filter((n) => n.symbol === detail.asset.symbol);

  const ratioChartOption = {
    tooltip: { trigger: 'axis' },
    legend: { data: ['ROE (%)', 'Net Margin (%)'], top: 0 },
    grid: { left: 45, right: 20, top: 30, bottom: 25 },
    xAxis: { type: 'category', data: detail.ratios.map((r) => `FY${r.fiscalYear}`) },
    yAxis: { type: 'value' },
    series: [
      { name: 'ROE (%)', type: 'bar', data: detail.ratios.map((r) => r.roePct ?? 0), itemStyle: { color: '#6C7CFF' } },
      { name: 'Net Margin (%)', type: 'line', data: detail.ratios.map((r) => r.netMarginPct ?? 0), lineStyle: { color: '#1FD195' } },
    ],
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title={`${detail.asset.symbol} — ${detail.asset.name}`}
        meta={[
          detail.asset.sectorName,
          detail.asset.board,
          ...(detail.asset.isSyariah ? ['Syariah (ISSI)'] : []),
          ...(detail.asset.indicesMembership.length > 0 ? [detail.asset.indicesMembership.join(', ')] : []),
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {watchlists[0] && (
              <button
                type="button"
                onClick={() => addWatchlistItem(watchlists[0].id, detail.asset.symbol)}
                className="wt-btn-secondary"
              >
                <BookmarkPlus className="w-3.5 h-3.5" />
                <span>+ Watchlist</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setTxOpen(true)}
              className="wt-btn-primary"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Catat Transaksi</span>
            </button>
          </div>
        }
      />

      <MetricStrip
        columns={6}
        items={[
          {
            label: 'Harga Penutupan',
            value: formatIDR(close),
            tone: changePct >= 0 ? 'positive' : 'negative',
            subValue: `${formatPct(changePct)} · ${latestPrice?.date ?? '—'}`,
          },
          {
            label: 'Kapitalisasi Pasar',
            value: formatCompactIDR(
              detail.asset.sharesOutstanding ? close * detail.asset.sharesOutstanding : detail.statistics?.marketCap
            ),
            subValue: `52W: ${formatIDR(detail.statistics?.low52w)} - ${formatIDR(detail.statistics?.high52w)}`,
          },
          {
            label: 'PER / PBV',
            value: `${latestRatio?.eps && close > 0 ? (close / latestRatio.eps).toFixed(1) : latestRatio?.per?.toFixed(1) ?? '—'}x / ${
              latestRatio?.bvps && close > 0 ? (close / latestRatio.bvps).toFixed(2) : latestRatio?.pbv?.toFixed(2) ?? '—'
            }x`,
            subValue: `EV/EBITDA: ${latestRatio?.evEbitda?.toFixed(1) ?? '—'}x`,
          },
          {
            label: 'ROE / Net Margin',
            value: `${latestRatio?.roePct?.toFixed(1) ?? '—'}% / ${latestRatio?.netMarginPct?.toFixed(1) ?? '—'}%`,
            subValue: `DER: ${latestRatio?.der?.toFixed(2) ?? '—'}x`,
          },
          {
            label: 'Dividen Yield / Payout',
            value: `${latestRatio?.dividendYieldPct?.toFixed(2) ?? '—'}%`,
            subValue: `Payout: ${latestRatio?.payoutRatioPct?.toFixed(1) ?? '—'}%`,
          },
          {
            label: 'RSI (14) / Beta 1Y',
            value: `${rsi14[rsi14.length - 1]?.toFixed(1) ?? '—'} / ${detail.statistics?.beta1y?.toFixed(2) ?? '—'}`,
            subValue: `Sumber: ${latestPrice?.sourceProvider ?? 'BEI'}`,
          },
        ]}
      />

      {/* Underline Tab Bar */}
      <div
        role="tablist"
        aria-label="Bagian analisis emiten"
        className="flex items-center gap-1 overflow-x-auto border-b border-[#E2E7F0] dark:border-[#232A3B]"
      >
        {(
          [
            ['OVERVIEW', 'Ringkasan & Grafik'],
            ['FINANCIALS', 'Laporan Keuangan (4 Tahun)'],
            ['VALUATION', 'Valuasi DCF & DDM'],
            ['DIVIDENDS', 'Dividen & Aksi Korporasi'],
            ['NOTES', `Tesis & Catatan (${symTheses.length + symNotes.length})`],
          ] as const
        ).map(([k, lbl]) => {
          const active = activeTab === k;
          return (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(k)}
              className={`px-3 py-2 text-xs font-medium whitespace-nowrap shrink-0 border-b-2 -mb-px transition-colors duration-150 ${
                active
                  ? 'border-[#4F5FEF] dark:border-[#6C7CFF] text-[#4F5FEF] dark:text-[#6C7CFF]'
                  : 'border-transparent text-[#475569] dark:text-[#8C95AA] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]'
              }`}
            >
              {lbl}
            </button>
          );
        })}
      </div>

      {activeTab === 'OVERVIEW' && (
        <div className="space-y-4">
          <Panel className="overflow-hidden">
            <SectionHeader
              title={`Grafik Harga Historis ${detail.asset.symbol} + SMA 20 & SMA 50`}
              meta={[`${detail.prices.length} Hari Bursa`, `Sumber: ${latestPrice?.sourceProvider ?? 'BEI'}`]}
              actions={
                <Link
                  to={`/technical?symbol=${detail.asset.symbol}`}
                  className="text-xs font-medium text-[#4F5FEF] dark:text-[#6C7CFF] hover:underline"
                >
                  Buka Terminal Teknikal →
                </Link>
              }
            />
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-[#E2E7F0] dark:bg-[#232A3B] border-b border-[#E2E7F0] dark:border-[#232A3B]">
              <div className="px-3.5 py-2.5 bg-white dark:bg-[#141824]">
                <div className="text-[9.5px] font-semibold uppercase tracking-[0.06em] text-[#475569] dark:text-[#8C95AA]">
                  Symbol
                </div>
                <div className="font-mono text-sm font-bold text-[#0F172A] dark:text-[#F1F5F9] mt-0.5">
                  {detail.asset.symbol}
                </div>
                <div className="text-[10px] text-[#475569] dark:text-[#8C95AA] truncate">{detail.asset.name}</div>
              </div>
              <div className="px-3.5 py-2.5 bg-white dark:bg-[#141824]">
                <div className="text-[9.5px] font-semibold uppercase tracking-[0.06em] text-[#475569] dark:text-[#8C95AA]">
                  Harga Terkini
                </div>
                <div className="font-mono tabular-nums text-sm font-bold text-[#0F172A] dark:text-[#F1F5F9] mt-0.5">
                  {formatIDR(close)}
                </div>
                <div className="text-[10px] font-mono text-[#475569] dark:text-[#8C95AA]">{latestPrice?.date ?? '—'}</div>
              </div>
              <div className="px-3.5 py-2.5 bg-white dark:bg-[#141824]">
                <div className="text-[9.5px] font-semibold uppercase tracking-[0.06em] text-[#475569] dark:text-[#8C95AA]">
                  Perubahan 1H
                </div>
                <div
                  className={`font-mono tabular-nums text-sm font-bold mt-0.5 ${
                    changePct >= 0 ? 'text-[#0D946C] dark:text-[#1FD195]' : 'text-[#D63C49] dark:text-[#F05A66]'
                  }`}
                >
                  {formatPct(changePct)}
                </div>
                <div className="text-[10px] font-mono text-[#475569] dark:text-[#8C95AA]">
                  {formatIDR(close - (prevPrice?.close ?? close), true)}
                </div>
              </div>
              <div className="px-3.5 py-2 bg-white dark:bg-[#141824]">
                <RangeTrackBar low={detail.statistics?.low52w} high={detail.statistics?.high52w} current={close} />
              </div>
            </div>
            <div className="p-3">
              <LightweightPriceChart
                bars={detail.prices}
                chartType="candlestick"
                allowModeToggle
                height={360}
                mobileHeight={255}
                overlays={{ sma20, sma50 }}
                testId="stock-detail-chart"
              />
            </div>
          </Panel>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Panel>
              <SectionHeader title="Profil Emiten & Tata Kelola" />
              <div className="p-4 space-y-3 text-xs">
                <p className="text-[#0F172A] dark:text-[#F1F5F9] leading-relaxed">
                  {detail.profile?.descriptionId || detail.profile?.descriptionEn || 'Profil perusahaan tersedia di dokumentasi BEI.'}
                </p>
                <div className="grid grid-cols-2 gap-2.5 pt-3 border-t border-[#E2E7F0] dark:border-[#232A3B]">
                  <div>
                    <span className="text-[#475569] dark:text-[#8C95AA]">Direktur Utama:</span>{' '}
                    <span className="font-medium">{detail.profile?.ceoName ?? '—'}</span>
                  </div>
                  <div>
                    <span className="text-[#475569] dark:text-[#8C95AA]">Kantor Pusat:</span>{' '}
                    <span className="font-medium">{detail.profile?.headquarters ?? 'Jakarta'}</span>
                  </div>
                  <div>
                    <span className="text-[#475569] dark:text-[#8C95AA]">Tanggal IPO:</span>{' '}
                    <span className="font-mono tabular-nums">{detail.asset.listingDate ?? '—'}</span>
                  </div>
                  <div>
                    <span className="text-[#475569] dark:text-[#8C95AA]">Saham Beredar:</span>{' '}
                    <span className="font-mono tabular-nums">
                      {detail.asset.sharesOutstanding ? `${(detail.asset.sharesOutstanding / 1e9).toFixed(2)} M` : '—'}
                    </span>
                  </div>
                </div>
              </div>
            </Panel>

            <Panel>
              <SectionHeader title="Struktur Pemegang Saham Utama" />
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="wt-table-head">
                      <th className="text-left px-4 py-2 font-medium">Pemegang Saham</th>
                      <th className="text-left px-3 py-2 font-medium">Tipe</th>
                      <th className="text-right px-4 py-2 font-medium">Kepemilikan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.shareholders.map((sh, i) => (
                      <tr key={i} className="wt-table-row">
                        <td className="px-4 py-2.5 font-medium">
                          {sh.holderName} {sh.isController ? '(Pengendali)' : ''}
                        </td>
                        <td className="px-3 py-2.5 text-[#475569] dark:text-[#8C95AA]">{sh.holderType}</td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums">{sh.ownershipPct.toFixed(2)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Panel>
          </div>
        </div>
      )}

      {activeTab === 'FINANCIALS' && (
        <div className="space-y-4">
          <Panel>
            <SectionHeader
              title="Laporan Keuangan Tahunan (IDR)"
              meta={['FY2022 – FY2025']}
              actions={
                <SegmentedControl
                  value={stmtTab}
                  onChange={setStmtTab}
                  ariaLabel="Jenis laporan keuangan"
                  options={[
                    { value: 'INCOME_STATEMENT', label: 'Laba Rugi' },
                    { value: 'BALANCE_SHEET', label: 'Neraca' },
                    { value: 'CASH_FLOW', label: 'Arus Kas' },
                  ]}
                />
              }
            />
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="wt-table-head">
                    <th className="text-left px-3 sm:px-4 py-2.5 font-medium wt-sticky-col">Akun Laporan Keuangan</th>
                    {years.map((yr) => (
                      <th key={yr} className="text-right px-3 sm:px-4 py-2.5 font-medium font-mono whitespace-nowrap">FY{yr}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {lineCodes.map((lc) => (
                    <tr key={lc.code} className="wt-table-row">
                      <td className="px-3 sm:px-4 py-2.5 font-medium wt-sticky-col max-w-[155px] sm:max-w-none truncate">{lc.name}</td>
                      {years.map((yr) => {
                        const stmt = activeStmts.find((s) => s.fiscalYear === yr);
                        const val = stmt?.items.find((it) => it.lineCode === lc.code)?.amount ?? null;
                        return (
                          <td key={yr} className="px-3 sm:px-4 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                            {formatCompactIDR(val)}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>

          <Panel>
            <SectionHeader title="Tren Rasio Profitabilitas & Pertumbuhan" />
            <div className="p-3">
              <EChartBox option={ratioChartOption} height={240} />
            </div>
          </Panel>
        </div>
      )}

      {activeTab === 'VALUATION' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Panel>
            <SectionHeader
              title="Ringkasan Valuasi DCF (5 Tahun + Terminal Value)"
              meta={['Asumsi Dasar: WACC 10.5% · Growth 8.0% · Terminal 4.0%']}
              actions={
                <Link
                  to={`/valuation?symbol=${detail.asset.symbol}`}
                  className="text-xs font-medium text-[#4F5FEF] dark:text-[#6C7CFF] hover:underline"
                >
                  Buka Lab Valuasi Penuh →
                </Link>
              }
            />
            <div className="divide-y divide-[#E2E7F0] dark:divide-[#232A3B] text-xs">
              {dcf.status === 'VALID' ? (
                <>
                  <div className="flex justify-between px-4 py-2.5">
                    <span className="text-[#475569] dark:text-[#8C95AA]">Nilai Intrinsik per Saham</span>
                    <span className="font-mono tabular-nums font-bold text-sm text-[#4F5FEF] dark:text-[#6C7CFF]">
                      {formatIDR(dcf.intrinsicValuePerShare)}
                    </span>
                  </div>
                  <div className="flex justify-between px-4 py-2.5">
                    <span className="text-[#475569] dark:text-[#8C95AA]">Harga Pasar Saat Ini</span>
                    <span className="font-mono tabular-nums">{formatIDR(close)}</span>
                  </div>
                  <div className="flex justify-between px-4 py-2.5">
                    <span className="text-[#475569] dark:text-[#8C95AA]">Margin of Safety</span>
                    <span
                      className={`font-mono tabular-nums font-semibold ${
                        (dcf.marginOfSafetyPct ?? 0) >= 0
                          ? 'text-[#0D946C] dark:text-[#1FD195]'
                          : 'text-[#D63C49] dark:text-[#F05A66]'
                      }`}
                    >
                      {formatPct(dcf.marginOfSafetyPct)}
                    </span>
                  </div>
                </>
              ) : (
                <div className="p-4 text-[#D97706] dark:text-[#E5A93B]">{dcf.reason}</div>
              )}
            </div>
          </Panel>

          <Panel>
            <SectionHeader title="Ringkasan Dividend Discount Model (Gordon Growth)" meta={['Asumsi Ke 11.0% · g 5.0%']} />
            <div className="divide-y divide-[#E2E7F0] dark:divide-[#232A3B] text-xs">
              {ddm.status === 'VALID' ? (
                <>
                  <div className="flex justify-between px-4 py-2.5">
                    <span className="text-[#475569] dark:text-[#8C95AA]">Dividen Terakhir (DPS)</span>
                    <span className="font-mono tabular-nums">{formatIDR(latestDiv)}</span>
                  </div>
                  <div className="flex justify-between px-4 py-2.5">
                    <span className="text-[#475569] dark:text-[#8C95AA]">Nilai Wajar DDM</span>
                    <span className="font-mono tabular-nums font-bold text-sm text-[#4F5FEF] dark:text-[#6C7CFF]">
                      {formatIDR(ddm.fairValue)}
                    </span>
                  </div>
                  <div className="flex justify-between px-4 py-2.5">
                    <span className="text-[#475569] dark:text-[#8C95AA]">Potensi Upside / Downside</span>
                    <span
                      className={`font-mono tabular-nums font-semibold ${
                        (ddm.upsidePct ?? 0) >= 0
                          ? 'text-[#0D946C] dark:text-[#1FD195]'
                          : 'text-[#D63C49] dark:text-[#F05A66]'
                      }`}
                    >
                      {formatPct(ddm.upsidePct)}
                    </span>
                  </div>
                </>
              ) : (
                <div className="p-4 text-[#475569] dark:text-[#8C95AA]">{ddm.reason}</div>
              )}
            </div>
          </Panel>
        </div>
      )}

      {activeTab === 'DIVIDENDS' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Panel>
            <SectionHeader title="Riwayat Dividen Tunai BEI" />
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="wt-table-head">
                    <th className="text-left px-4 py-2 font-medium">Tahun Buku</th>
                    <th className="text-left px-3 py-2 font-medium">Tipe</th>
                    <th className="text-left px-3 py-2 font-medium">Ex-Date</th>
                    <th className="text-right px-4 py-2 font-medium">DPS (IDR)</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.dividends.map((d) => (
                    <tr key={d.id} className="wt-table-row">
                      <td className="px-4 py-2.5 font-mono tabular-nums">{d.fiscalYear}</td>
                      <td className="px-3 py-2.5">{d.dividendType}</td>
                      <td className="px-3 py-2.5 font-mono tabular-nums">{d.exDate}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums font-medium">{formatIDR(d.dps)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>

          <Panel>
            <SectionHeader title="Riwayat Aksi Korporasi" />
            <div className="divide-y divide-[#E2E7F0] dark:divide-[#232A3B] text-xs">
              {detail.corporateActions.length === 0 ? (
                <div className="p-4 text-[#475569] dark:text-[#8C95AA]">
                  Tidak ada catatan aksi korporasi non-dividen dalam arsip.
                </div>
              ) : (
                detail.corporateActions.map((ca) => (
                  <div key={ca.id} className="px-4 py-3">
                    <div className="flex justify-between font-mono text-[11px] text-[#4F5FEF] dark:text-[#6C7CFF]">
                      <span>{ca.actionType}</span>
                      <span>{ca.effectiveDate}</span>
                    </div>
                    <div className="mt-1 text-[#0F172A] dark:text-[#F1F5F9]">{ca.description}</div>
                  </div>
                ))
              )}
            </div>
          </Panel>
        </div>
      )}

      {activeTab === 'NOTES' && (
        <Panel>
          <SectionHeader
            title={`Tesis & Catatan Riset untuk ${detail.asset.symbol}`}
            actions={
              <Link to="/journal" className="text-xs font-medium text-[#4F5FEF] dark:text-[#6C7CFF] hover:underline">
                Kelola di Jurnal Investasi →
              </Link>
            }
          />
          {symTheses.length === 0 && symNotes.length === 0 ? (
            <EmptyState
              title="Belum Ada Catatan"
              description={`Belum ada tesis atau catatan riset tertaut untuk ${detail.asset.symbol}.`}
            />
          ) : (
            <div className="divide-y divide-[#E2E7F0] dark:divide-[#232A3B] text-xs">
              {symTheses.map((t) => (
                <div key={t.id} className="px-4 py-3">
                  <div className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">{t.title}</div>
                  <div className="text-[11px] text-[#475569] dark:text-[#8C95AA] mt-0.5 font-mono">
                    Keyakinan: {t.conviction} · Horizon: {t.horizon} · Target: {formatIDR(t.targetPrice)}
                  </div>
                  <p className="mt-1.5 leading-relaxed">{t.entryRationale}</p>
                </div>
              ))}
              {symNotes.map((n) => (
                <div key={n.id} className="px-4 py-3">
                  <div className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">{n.title}</div>
                  <div className="text-[11px] text-[#475569] dark:text-[#8C95AA] font-mono mt-0.5">{n.category}</div>
                  <p className="mt-1.5 leading-relaxed">{n.content}</p>
                </div>
              ))}
            </div>
          )}
        </Panel>
      )}

      <TransactionModal open={txOpen} onClose={() => setTxOpen(false)} defaultSymbol={detail.asset.symbol} />
    </div>
  );
}
