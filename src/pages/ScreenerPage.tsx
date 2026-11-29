import React, { useState, useMemo, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Save, Download, BookmarkPlus, RotateCcw, ArrowUp, ArrowDown, ArrowUpDown } from 'lucide-react';
import { useTerminal, type StockSummary } from '../context/TerminalContext.tsx';
import {
  Panel,
  SectionHeader,
  PageHeader,
  SegmentedControl,
  AdaptiveColumnToggle,
  EmptyState,
} from '../components/ui/TerminalPrimitives.tsx';
import { formatIDR, formatCompactIDR, formatPct } from '../lib/finance.ts';
import { exportWorkbookSheets } from '../lib/exporters.ts';

type FilterField =
  | 'per'
  | 'pbv'
  | 'peg'
  | 'evEbitda'
  | 'roePct'
  | 'roaPct'
  | 'roicPct'
  | 'der'
  | 'currentRatio'
  | 'grossMarginPct'
  | 'operatingMarginPct'
  | 'netMarginPct'
  | 'revenueGrowthPct'
  | 'epsGrowthPct'
  | 'dividendYieldPct'
  | 'payoutRatioPct'
  | 'rsi14'
  | 'momentum20dPct'
  | 'marketCapT';

interface ScreenerRule {
  id: string;
  field: FilterField;
  op: '<=' | '>=' | '<' | '>';
  value: number;
}

const FIELD_META: Array<{ field: FilterField; label: string; group: 'Fundamental' | 'Teknikal' | 'Pasar' }> = [
  { field: 'per', label: 'PER (x)', group: 'Fundamental' },
  { field: 'pbv', label: 'PBV (x)', group: 'Fundamental' },
  { field: 'peg', label: 'PEG (x)', group: 'Fundamental' },
  { field: 'evEbitda', label: 'EV/EBITDA (x)', group: 'Fundamental' },
  { field: 'roePct', label: 'ROE (%)', group: 'Fundamental' },
  { field: 'roaPct', label: 'ROA (%)', group: 'Fundamental' },
  { field: 'roicPct', label: 'ROIC (%)', group: 'Fundamental' },
  { field: 'der', label: 'DER (x)', group: 'Fundamental' },
  { field: 'currentRatio', label: 'Current Ratio (x)', group: 'Fundamental' },
  { field: 'grossMarginPct', label: 'Gross Margin (%)', group: 'Fundamental' },
  { field: 'operatingMarginPct', label: 'Operating Margin (%)', group: 'Fundamental' },
  { field: 'netMarginPct', label: 'Net Margin (%)', group: 'Fundamental' },
  { field: 'revenueGrowthPct', label: 'Revenue Growth (%)', group: 'Fundamental' },
  { field: 'epsGrowthPct', label: 'EPS Growth (%)', group: 'Fundamental' },
  { field: 'dividendYieldPct', label: 'Dividend Yield (%)', group: 'Fundamental' },
  { field: 'payoutRatioPct', label: 'Payout Ratio (%)', group: 'Fundamental' },
  { field: 'rsi14', label: 'RSI (14)', group: 'Teknikal' },
  { field: 'momentum20dPct', label: 'Momentum 20H (%)', group: 'Teknikal' },
  { field: 'marketCapT', label: 'Market Cap (Rp Triliun)', group: 'Pasar' },
];

function extractMetric(s: StockSummary, field: FilterField): number | null {
  if (field === 'marketCapT') return s.marketCap ? s.marketCap / 1e12 : null;
  if (field === 'rsi14') return s.technicals.rsi14;
  if (field === 'momentum20dPct') return s.technicals.momentum20dPct;
  const r = s.ratios;
  if (!r) return null;
  return r[field] ?? null;
}

function evaluateExpression(s: StockSummary, expr: string): boolean {
  const trimmed = expr.trim();
  if (!trimmed) return true;
  const clauses = trimmed.split(/\s*&&\s*/);
  for (const c of clauses) {
    const m = c.match(/^([a-zA-Z0-9_]+)\s*(<=|>=|<|>)\s*(-?\d+(?:\.\d+)?)$/);
    if (!m) continue;
    const [, rawKey, op, rawNum] = m;
    const keyMap: Record<string, FilterField> = {
      per: 'per',
      pbv: 'pbv',
      peg: 'peg',
      roe: 'roePct',
      roa: 'roaPct',
      roic: 'roicPct',
      der: 'der',
      yield: 'dividendYieldPct',
      rsi: 'rsi14',
      rsi14: 'rsi14',
      mcap: 'marketCapT',
    };
    const field = keyMap[rawKey.toLowerCase()] ?? (rawKey as FilterField);
    const val = extractMetric(s, field);
    if (val === null) return false;
    const target = Number(rawNum);
    if (op === '<' && !(val < target)) return false;
    if (op === '<=' && !(val <= target)) return false;
    if (op === '>' && !(val > target)) return false;
    if (op === '>=' && !(val >= target)) return false;
  }
  return true;
}

function SortIcon({ active, asc }: { active: boolean; asc: boolean }) {
  if (!active) return <ArrowUpDown className="w-3 h-3 opacity-45 shrink-0" aria-hidden="true" />;
  return asc ? (
    <ArrowUp className="w-3 h-3 text-[#4F5FEF] dark:text-[#6C7CFF] shrink-0" aria-hidden="true" />
  ) : (
    <ArrowDown className="w-3 h-3 text-[#4F5FEF] dark:text-[#6C7CFF] shrink-0" aria-hidden="true" />
  );
}

export function ScreenerPage() {
  const { stocks, watchlists, addWatchlistItem, isAuthenticated, apiFetch, notify } = useTerminal();

  const [logic, setLogic] = useState<'AND' | 'OR'>('AND');
  const [sector, setSector] = useState('ALL');
  const [indexMembership, setIndexMembership] = useState('ALL');
  const [goldenCrossOnly, setGoldenCrossOnly] = useState(false);
  const [volumeBreakoutOnly, setVolumeBreakoutOnly] = useState(false);
  const [customExpr, setCustomExpr] = useState('');
  const [rules, setRules] = useState<ScreenerRule[]>([
    { id: 'r1', field: 'per', op: '<=', value: 20 },
    { id: 'r2', field: 'roePct', op: '>=', value: 12 },
  ]);

  const [savedScreeners, setSavedScreeners] = useState<
    Array<{ id: string; name: string; logicOperator: 'AND' | 'OR'; conditions: ScreenerRule[]; customFormula?: string }>
  >([
    {
      id: 'preset-value-div',
      name: 'Value & Dividen Blue-Chip (PER <= 15, Yield >= 4%)',
      logicOperator: 'AND',
      conditions: [
        { id: 'p1', field: 'per', op: '<=', value: 15 },
        { id: 'p2', field: 'dividendYieldPct', op: '>=', value: 4 },
      ],
    },
    {
      id: 'preset-quality-roe',
      name: 'Quality Compounder (ROE >= 15%, DER <= 1.5)',
      logicOperator: 'AND',
      conditions: [
        { id: 'p3', field: 'roePct', op: '>=', value: 15 },
        { id: 'p4', field: 'der', op: '<=', value: 1.5 },
      ],
    },
  ]);
  const [screenerName, setScreenerName] = useState('');
  const [sortCol, setSortCol] = useState<'symbol' | 'marketCap' | 'per' | 'pbv' | 'roePct' | 'dividendYieldPct' | 'rsi14'>('roePct');
  const [sortAsc, setSortAsc] = useState(false);
  const [page, setPage] = useState(1);
  const [showAllCols, setShowAllCols] = useState(false);
  const pageSize = 12;

  useEffect(() => {
    if (!isAuthenticated) return;
    apiFetch<{ screeners: Array<{ id: string; name: string; logicOperator: 'AND' | 'OR'; conditions: ScreenerRule[]; customFormula?: string }> }>(
      '/api/screeners'
    )
      .then((res) => {
        if (res.screeners?.length) setSavedScreeners((prev) => [...res.screeners, ...prev]);
      })
      .catch(() => {});
  }, [isAuthenticated, apiFetch]);

  const sectorsList = useMemo(() => Array.from(new Set(stocks.map((s) => s.sectorName))).sort(), [stocks]);

  const filtered = useMemo(() => {
    const matches = stocks.filter((s) => {
      if (sector !== 'ALL' && s.sectorName !== sector) return false;
      if (indexMembership !== 'ALL' && !s.indicesMembership.includes(indexMembership)) return false;
      if (goldenCrossOnly && !s.technicals.goldenCross) return false;
      if (volumeBreakoutOnly && !s.technicals.volumeBreakout) return false;

      if (rules.length > 0) {
        const evalRule = (r: ScreenerRule) => {
          const val = extractMetric(s, r.field);
          if (val === null) return false;
          if (r.op === '<=') return val <= r.value;
          if (r.op === '>=') return val >= r.value;
          if (r.op === '<') return val < r.value;
          return val > r.value;
        };
        const pass = logic === 'AND' ? rules.every(evalRule) : rules.some(evalRule);
        if (!pass) return false;
      }

      if (customExpr.trim() && !evaluateExpression(s, customExpr)) return false;
      return true;
    });

    return [...matches].sort((a, b) => {
      const val = (x: StockSummary): number | string => {
        if (sortCol === 'symbol') return x.symbol;
        if (sortCol === 'marketCap') return x.marketCap ?? 0;
        if (sortCol === 'rsi14') return x.technicals.rsi14 ?? 0;
        return x.ratios?.[sortCol] ?? (sortAsc ? 9999 : -9999);
      };
      const va = val(a);
      const vb = val(b);
      if (typeof va === 'string' && typeof vb === 'string') return sortAsc ? va.localeCompare(vb) : vb.localeCompare(va);
      return sortAsc ? Number(va) - Number(vb) : Number(vb) - Number(va);
    });
  }, [stocks, sector, indexMembership, goldenCrossOnly, volumeBreakoutOnly, rules, logic, customExpr, sortCol, sortAsc]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const paged = filtered.slice((page - 1) * pageSize, page * pageSize);

  const toggleSort = (col: typeof sortCol) => {
    if (sortCol === col) setSortAsc((a) => !a);
    else {
      setSortCol(col);
      setSortAsc(col === 'symbol');
    }
  };

  const handleSaveScreener = async () => {
    const nm = screenerName.trim() || `Screener Kustom (${rules.length} kriteria)`;
    if (isAuthenticated) {
      await apiFetch('/api/screeners', {
        method: 'POST',
        body: JSON.stringify({ name: nm, logicOperator: logic, conditions: rules, customFormula: customExpr }),
      });
    }
    setSavedScreeners((prev) => [{ id: `sc-${Date.now()}`, name: nm, logicOperator: logic, conditions: rules, customFormula: customExpr }, ...prev]);
    setScreenerName('');
    notify('success', `Konfigurasi screener "${nm}" disimpan.`);
  };

  const handleExport = () => {
    exportWorkbookSheets(
      [
        {
          name: 'Hasil Screener BEI',
          rows: filtered.map((s) => ({
            Kode: s.symbol,
            Emiten: s.name,
            Sektor: s.sectorName,
            Harga: s.close,
            'PER (x)': s.ratios?.per ? Number(s.ratios.per.toFixed(2)) : null,
            'PBV (x)': s.ratios?.pbv ? Number(s.ratios.pbv.toFixed(2)) : null,
            'ROE (%)': s.ratios?.roePct ?? null,
            'DER (x)': s.ratios?.der ?? null,
            'Div Yield (%)': s.ratios?.dividendYieldPct ?? null,
            'RSI (14)': s.technicals.rsi14 ? Number(s.technicals.rsi14.toFixed(1)) : null,
          })),
        },
      ],
      'WealthTerminal_Screener_BEI.xlsx'
    );
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Stock Screener — Temukan Saham Potensial Lebih Cepat"
        subtitle="Saring emiten terbaik pakai filter fundamental, momentum teknikal, dan kombinasi kriteria pilihan Anda sendiri."
        actions={
          <button
            type="button"
            onClick={handleExport}
            className="wt-btn-secondary"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Ekspor Excel</span>
          </button>
        }
      />

      {/* Presets & Saved */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="text-[#475569] dark:text-[#8C95AA] font-medium">Preset:</span>
        {savedScreeners.map((sc) => (
          <button
            key={sc.id}
            type="button"
            onClick={() => {
              setLogic(sc.logicOperator);
              setRules(sc.conditions);
              setCustomExpr(sc.customFormula ?? '');
              setPage(1);
            }}
            className="wt-btn-secondary !h-7 !px-2.5"
          >
            {sc.name}
          </button>
        ))}
      </div>

      {/* Filter Builder */}
      <Panel>
        <SectionHeader
          title="Konfigurator Kriteria Screener"
          meta={[`${filtered.length} dari ${stocks.length} emiten lolos`]}
          actions={
            <div className="flex items-center gap-2 text-xs">
              <SegmentedControl
                value={logic}
                onChange={setLogic}
                ariaLabel="Operator logika kriteria"
                options={[
                  { value: 'AND', label: 'AND' },
                  { value: 'OR', label: 'OR' },
                ]}
              />
              <button
                type="button"
                onClick={() => {
                  setRules([]);
                  setSector('ALL');
                  setIndexMembership('ALL');
                  setGoldenCrossOnly(false);
                  setVolumeBreakoutOnly(false);
                  setCustomExpr('');
                }}
                className="wt-btn-secondary !h-7 !px-2.5"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset</span>
              </button>
            </div>
          }
        />

        <div className="p-4 space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <select
              value={sector}
              onChange={(e) => {
                setSector(e.target.value);
                setPage(1);
              }}
              aria-label="Filter Sektor"
              className="wt-select w-full"
            >
              <option value="ALL">Semua Sektor IDX-IC</option>
              {sectorsList.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>

            <select
              value={indexMembership}
              onChange={(e) => {
                setIndexMembership(e.target.value);
                setPage(1);
              }}
              aria-label="Filter Keanggotaan Indeks"
              className="wt-select w-full"
            >
              <option value="ALL">Semua Indeks (BEI)</option>
              <option value="LQ45">LQ45</option>
              <option value="IDX30">IDX30</option>
              <option value="IDX80">IDX80</option>
              <option value="ISSI">ISSI (Syariah)</option>
            </select>

            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={goldenCrossOnly}
                onChange={(e) => setGoldenCrossOnly(e.target.checked)}
              />
              <span>Golden Cross (SMA50 &gt; SMA200)</span>
            </label>

            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={volumeBreakoutOnly}
                onChange={(e) => setVolumeBreakoutOnly(e.target.checked)}
              />
              <span>Volume Breakout (&gt;1.4x Rata-rata 20H)</span>
            </label>
          </div>

          <div className="space-y-2">
            {rules.map((r, idx) => (
              <div key={r.id} className="flex flex-wrap items-center gap-2">
                <span className="w-10 font-mono text-[#475569] dark:text-[#8C95AA]">
                  {idx === 0 ? 'IF' : logic}
                </span>
                <select
                  value={r.field}
                  aria-label={`Metrik kriteria ${idx + 1}`}
                  onChange={(e) =>
                    setRules((prev) =>
                      prev.map((x) => (x.id === r.id ? { ...x, field: e.target.value as FilterField } : x))
                    )
                  }
                  className="wt-select flex-1 sm:flex-none min-w-0 max-w-full"
                >
                  {FIELD_META.map((fm) => (
                    <option key={fm.field} value={fm.field}>
                      [{fm.group}] {fm.label}
                    </option>
                  ))}
                </select>
                <select
                  value={r.op}
                  aria-label={`Operator kriteria ${idx + 1}`}
                  onChange={(e) =>
                    setRules((prev) =>
                      prev.map((x) => (x.id === r.id ? { ...x, op: e.target.value as ScreenerRule['op'] } : x))
                    )
                  }
                  className="wt-select font-mono"
                >
                  <option value="<=">&lt;=</option>
                  <option value=">=">&gt;=</option>
                  <option value="<">&lt;</option>
                  <option value=">">&gt;</option>
                </select>
                <input
                  type="number"
                  step="any"
                  aria-label={`Nilai kriteria ${idx + 1}`}
                  value={r.value}
                  onChange={(e) =>
                    setRules((prev) =>
                      prev.map((x) => (x.id === r.id ? { ...x, value: Number(e.target.value) } : x))
                    )
                  }
                  className="wt-input w-20 sm:w-24 font-mono"
                />
                <button
                  type="button"
                  onClick={() => setRules((prev) => prev.filter((x) => x.id !== r.id))}
                  className="text-[#D63C49] dark:text-[#F05A66] hover:underline px-2"
                >
                  Hapus
                </button>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#E2E7F0] dark:border-[#232A3B]">
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <button
                type="button"
                onClick={() =>
                  setRules((prev) => [
                    ...prev,
                    { id: `r-${Date.now()}`, field: 'dividendYieldPct', op: '>=', value: 3 },
                  ])
                }
                className="wt-btn-secondary shrink-0"
              >
                + Tambah Kriteria
              </button>
              <input
                type="text"
                value={customExpr}
                onChange={(e) => setCustomExpr(e.target.value)}
                placeholder="Ekspresi kustom, mis: per < 15 && roe > 15"
                aria-label="Ekspresi kustom screener"
                className="wt-input w-full sm:w-64 font-mono"
              />
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              <input
                type="text"
                value={screenerName}
                onChange={(e) => setScreenerName(e.target.value)}
                placeholder="Nama screener..."
                aria-label="Nama screener untuk disimpan"
                className="wt-input flex-1 min-w-0 sm:w-44"
              />
              <button
                type="button"
                onClick={handleSaveScreener}
                className="wt-btn-primary shrink-0"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Simpan</span>
              </button>
            </div>
          </div>
        </div>
      </Panel>

      {/* Results Table */}
      <Panel>
        <SectionHeader
          title="Hasil Multi-Factor Screener"
          meta={[`${filtered.length} emiten lolos`]}
          actions={
            paged.length > 0 ? (
              <AdaptiveColumnToggle
                showAllColumns={showAllCols}
                onToggle={() => setShowAllCols((v) => !v)}
              />
            ) : undefined
          }
        />
        {paged.length === 0 ? (
          <EmptyState
            title="Tidak Ada Emiten Memenuhi Kriteria"
            description="Longgarkan sebagian ambang rasio fundamental atau ubah operator logika ke OR."
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="wt-table-head">
                    <th className="text-left px-3 sm:px-4 py-2 sm:py-2.5 font-medium wt-sticky-col">Emiten</th>
                    <th className="text-right px-3 py-2 sm:py-2.5 font-medium whitespace-nowrap">Harga</th>
                    <th className={`text-right px-3 py-2 sm:py-2.5 font-medium whitespace-nowrap ${showAllCols ? '' : 'hidden lg:table-cell'}`}>
                      <button
                        type="button"
                        onClick={() => toggleSort('marketCap')}
                        className="inline-flex items-center gap-1 ml-auto hover:text-[#0F172A] dark:hover:text-[#F1F5F9] transition-colors"
                      >
                        <span>Market Cap</span>
                        <SortIcon active={sortCol === 'marketCap'} asc={sortAsc} />
                      </button>
                    </th>
                    <th className="text-right px-3 py-2 sm:py-2.5 font-medium whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleSort('per')}
                        className="inline-flex items-center gap-1 ml-auto hover:text-[#0F172A] dark:hover:text-[#F1F5F9] transition-colors"
                      >
                        <span>PER</span>
                        <SortIcon active={sortCol === 'per'} asc={sortAsc} />
                      </button>
                    </th>
                    <th className={`text-right px-3 py-2 sm:py-2.5 font-medium whitespace-nowrap ${showAllCols ? '' : 'hidden lg:table-cell'}`}>PBV</th>
                    <th className="text-right px-3 py-2 sm:py-2.5 font-medium whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleSort('roePct')}
                        className="inline-flex items-center gap-1 ml-auto hover:text-[#0F172A] dark:hover:text-[#F1F5F9] transition-colors"
                      >
                        <span>ROE %</span>
                        <SortIcon active={sortCol === 'roePct'} asc={sortAsc} />
                      </button>
                    </th>
                    <th className={`text-right px-3 py-2 sm:py-2.5 font-medium whitespace-nowrap ${showAllCols ? '' : 'hidden lg:table-cell'}`}>DER</th>
                    <th className={`text-right px-3 py-2 sm:py-2.5 font-medium whitespace-nowrap ${showAllCols ? '' : 'hidden lg:table-cell'}`}>
                      <button
                        type="button"
                        onClick={() => toggleSort('dividendYieldPct')}
                        className="inline-flex items-center gap-1 ml-auto hover:text-[#0F172A] dark:hover:text-[#F1F5F9] transition-colors"
                      >
                        <span>Div Yield</span>
                        <SortIcon active={sortCol === 'dividendYieldPct'} asc={sortAsc} />
                      </button>
                    </th>
                    <th className={`text-right px-3 py-2 sm:py-2.5 font-medium whitespace-nowrap ${showAllCols ? '' : 'hidden lg:table-cell'}`}>RSI (14)</th>
                    <th className="text-right px-3 sm:px-4 py-2 sm:py-2.5 font-medium whitespace-nowrap">Watchlist</th>
                  </tr>
                </thead>
                <tbody>
                  {paged.map((s) => (
                    <tr key={s.symbol} className="wt-table-row">
                      <td className="px-3 sm:px-4 py-2 sm:py-2.5 wt-sticky-col">
                        <Link
                          to={`/stocks/${s.symbol}`}
                          className="font-mono font-semibold text-[#4F5FEF] dark:text-[#6C7CFF] hover:underline"
                        >
                          {s.symbol}
                        </Link>
                        <div className="text-[11px] text-[#475569] dark:text-[#8C95AA] truncate max-w-[105px] sm:max-w-[180px]">{s.name}</div>
                      </td>
                      <td className="px-3 py-2 sm:py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                        <div>{formatIDR(s.close)}</div>
                        <div
                          className={`text-[10px] ${
                            s.changePct >= 0
                              ? 'text-[#0D946C] dark:text-[#1FD195]'
                              : 'text-[#D63C49] dark:text-[#F05A66]'
                          }`}
                        >
                          {formatPct(s.changePct)}
                        </div>
                      </td>
                      <td className={`px-3 py-2 sm:py-2.5 text-right font-mono tabular-nums whitespace-nowrap ${showAllCols ? '' : 'hidden lg:table-cell'}`}>{formatCompactIDR(s.marketCap)}</td>
                      <td className="px-3 py-2 sm:py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                        {s.ratios?.per ? `${s.ratios.per.toFixed(1)}x` : '—'}
                      </td>
                      <td className={`px-3 py-2 sm:py-2.5 text-right font-mono tabular-nums whitespace-nowrap ${showAllCols ? '' : 'hidden lg:table-cell'}`}>
                        {s.ratios?.pbv ? `${s.ratios.pbv.toFixed(2)}x` : '—'}
                      </td>
                      <td className="px-3 py-2 sm:py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                        {s.ratios?.roePct ? `${s.ratios.roePct.toFixed(1)}%` : '—'}
                      </td>
                      <td className={`px-3 py-2 sm:py-2.5 text-right font-mono tabular-nums whitespace-nowrap ${showAllCols ? '' : 'hidden lg:table-cell'}`}>
                        {s.ratios?.der !== null && s.ratios?.der !== undefined ? `${s.ratios.der.toFixed(2)}x` : '—'}
                      </td>
                      <td className={`px-3 py-2 sm:py-2.5 text-right font-mono tabular-nums text-[#0D946C] dark:text-[#1FD195] whitespace-nowrap ${showAllCols ? '' : 'hidden lg:table-cell'}`}>
                        {s.ratios?.dividendYieldPct ? `${s.ratios.dividendYieldPct.toFixed(2)}%` : '—'}
                      </td>
                      <td className={`px-3 py-2 sm:py-2.5 text-right font-mono tabular-nums whitespace-nowrap ${showAllCols ? '' : 'hidden lg:table-cell'}`}>
                        {s.technicals.rsi14 ? s.technicals.rsi14.toFixed(1) : '—'}
                      </td>
                      <td className="px-3 sm:px-4 py-2 sm:py-2.5 text-right">
                        {watchlists[0] && (
                          <button
                            type="button"
                            onClick={() => addWatchlistItem(watchlists[0].id, s.symbol)}
                            aria-label={`Tambahkan ${s.symbol} ke watchlist`}
                            className="p-1.5 rounded border border-[#E2E7F0] dark:border-[#232A3B] text-[#475569] dark:text-[#8C95AA] hover:text-[#4F5FEF] dark:hover:text-[#6C7CFF] hover:border-[#CBD5E1] dark:hover:border-[#323C54] transition-colors"
                          >
                            <BookmarkPlus className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <div className="px-4 py-2.5 border-t border-[#E2E7F0] dark:border-[#232A3B] flex items-center justify-between text-xs">
                <span className="font-mono tabular-nums text-[#475569] dark:text-[#8C95AA]">
                  Halaman {page} dari {totalPages}
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => p - 1)}
                    className="wt-btn-secondary !h-7 !px-2.5"
                  >
                    Sebelumnya
                  </button>
                  <button
                    type="button"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => p + 1)}
                    className="wt-btn-secondary !h-7 !px-2.5"
                  >
                    Berikutnya
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </Panel>
    </div>
  );
}
