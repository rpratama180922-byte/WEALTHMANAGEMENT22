import React, { useState, useEffect, useMemo } from 'react';
import { Link, useParams, useNavigate } from 'react-router-dom';
import { Play, ArrowRight, AlertTriangle } from 'lucide-react';
import { useTerminal } from '../context/TerminalContext.tsx';
import {
  Panel,
  SectionHeader,
  PageHeader,
  MetricStrip,
  EChartBox,
  TableSkeleton,
  EmptyState,
} from '../components/ui/TerminalPrimitives.tsx';
import { NominalInput } from '../components/ui/NominalInput.tsx';
import { formatIDR, formatPct } from '../lib/finance.ts';

export interface BacktestPayloadResult {
  id: string;
  persisted?: boolean;
  name: string;
  strategyType: string;
  universe: string;
  startDate: string;
  endDate: string;
  initialCapital: number;
  engineVersion?: string;
  metrics: {
    totalReturnPct: number;
    cagrPct: number;
    annualReturnPct: number;
    benchmarkReturnPct: number;
    excessReturnPct: number;
    volatilityPct: number;
    sharpeRatio: number;
    sortinoRatio: number;
    maxDrawdownPct: number;
    calmarRatio: number;
    winRatePct: number;
    profitFactor: number;
    numTrades: number;
    turnoverPct: number;
    finalValue?: number;
    totalContributed?: number;
  };
  equityCurve: Array<{ date: string; portfolioValue: number; benchmarkValue: number; drawdownPct: number }>;
  monthlyReturns: Array<{ year: number; month: number; returnPct: number }>;
  annualReturns: Array<{ year: number; portfolioPct: number; benchmarkPct: number }>;
  rollingMetrics: Array<{ date: string; rollingVolatilityPct: number; rollingSharpe: number }>;
  sectorContribution: Array<{ sector: string; contributionPct: number; avgWeightPct: number }>;
  trades: Array<{ date: string; symbol: string; side: string; units: number; price: number; fee: number; pnl: number | null }>;
  finalPositions: Array<{ symbol: string; units: number; marketValue: number; weightPct: number }>;
  walkForward: {
    splitDate: string;
    inSampleReturnPct: number;
    outOfSampleReturnPct: number;
    inSampleSharpe: number;
    outOfSampleSharpe: number;
  } | null;
  monteCarlo: {
    runs: number;
    p10FinalValue: number;
    p50FinalValue: number;
    p90FinalValue: number;
    probLossPct: number;
  } | null;
  logs: Array<{ level: string; message: string }>;
  disclaimer?: string;
}

const STRATEGIES = [
  { value: 'MOMENTUM', label: 'Momentum 20-Hari (Trend Following)' },
  { value: 'VALUE_INVESTING', label: 'Value Investing (PER & PBV Rendah)' },
  { value: 'DIVIDEND_INVESTING', label: 'Dividend Yield & Payout' },
  { value: 'QUALITY_INVESTING', label: 'Quality Compounder (ROE & Margin Tinggi)' },
  { value: 'MULTI_FACTOR', label: 'Multi-Factor (Value + Quality + Momentum)' },
  { value: 'MA_CROSSOVER', label: 'Moving Average Crossover (SMA20 > SMA50)' },
  { value: 'RSI_MEAN_REVERSION', label: 'RSI Mean Reversion (Oversold Bounce)' },
  { value: 'EQUAL_WEIGHT', label: 'Equal Weight Rebalanced' },
  { value: 'BUY_AND_HOLD', label: 'Buy & Hold Blue-Chip' },
  { value: 'CUSTOM', label: 'Custom Factor Weights' },
];

// 1. /backtest — Strategy Builder & History
export function BacktestBuilderPage() {
  const { isAuthenticated, apiFetch, setLastBacktestResult, notify } = useTerminal();
  const navigate = useNavigate();

  const [name, setName] = useState('Simulasi Strategi Momentum LQ45');
  const [strategyType, setStrategyType] = useState('MOMENTUM');
  const [universe, setUniverse] = useState('LQ45');
  const [startDate, setStartDate] = useState('2025-01-02');
  const [endDate, setEndDate] = useState('2026-11-24');
  const [initialCapital, setInitialCapital] = useState(100_000_000);
  const [monthlyContribution, setMonthlyContribution] = useState(0);
  const [rebalancingFrequency, setRebalancingFrequency] = useState('MONTHLY');
  const [maxPositions, setMaxPositions] = useState(8);
  const [positionSizing, setPositionSizing] = useState('EQUAL');
  const [buyFeePct, setBuyFeePct] = useState(0.15);
  const [sellFeePct, setSellFeePct] = useState(0.25);
  const [slippagePct, setSlippagePct] = useState(0.10);
  const [dividendReinvestment, setDividendReinvestment] = useState(true);
  const [walkForwardSplit, setWalkForwardSplit] = useState(0.7);
  const [monteCarloRuns, setMonteCarloRuns] = useState(200);
  const [wValue, setWValue] = useState(0.35);
  const [wMomentum, setWMomentum] = useState(0.30);
  const [wQuality, setWQuality] = useState(0.35);

  const [running, setRunning] = useState(false);
  const [history, setHistory] = useState<Array<{ id: string; name: string; strategyType: string; universe: string; startDate: string; endDate: string; metrics?: { totalReturnPct: string; sharpeRatio: string; maxDrawdownPct: string } | null }>>([]);

  useEffect(() => {
    if (!isAuthenticated) return;
    apiFetch<{ runs: typeof history }>('/api/backtests')
      .then((d) => {
        if (d.runs) setHistory(d.runs);
      })
      .catch(() => {});
  }, [isAuthenticated, apiFetch]);

  const handleRun = async (e: React.FormEvent) => {
    e.preventDefault();
    setRunning(true);
    try {
      const result = await apiFetch<BacktestPayloadResult>('/api/backtest/run', {
        method: 'POST',
        body: JSON.stringify({
          name,
          strategyType,
          universe,
          startDate,
          endDate,
          initialCapital: Number(initialCapital),
          monthlyContribution: Number(monthlyContribution),
          rebalancingFrequency,
          maxPositions: Number(maxPositions),
          positionSizing,
          buyFeePct: buyFeePct / 100,
          sellFeePct: sellFeePct / 100,
          slippagePct: slippagePct / 100,
          dividendReinvestment,
          walkForwardSplit,
          monteCarloRuns,
          customWeights: strategyType === 'CUSTOM' ? { value: wValue, momentum: wMomentum, quality: wQuality } : undefined,
        }),
      });
      setLastBacktestResult(result as unknown as Record<string, unknown>);
      notify('success', `Backtest "${result.name}" selesai dijalankan oleh mesin Python.`);
      navigate(`/backtest/${result.id}`);
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Gagal menjalankan backtest.');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Strategy Backtest — Uji Strategi Sebelum Pakai Uang Asli"
        subtitle="Simulasikan strategi investasi Anda di data historis BEI, lengkap dengan hitungan lot saham, fee broker, dan risiko penurunan."
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Panel className="lg:col-span-2">
          <SectionHeader title="Konfigurasi Parameter Simulasi Strategi" />
          <form onSubmit={handleRun} className="p-4 space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="bt-name" className="block text-[11px] font-medium text-[#475569] dark:text-[#8C95AA] mb-1">
                  Nama Simulasi
                </label>
                <input
                  id="bt-name"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="wt-input w-full"
                />
              </div>
              <div>
                <label htmlFor="bt-strategy" className="block text-[11px] font-medium text-[#475569] dark:text-[#8C95AA] mb-1">
                  Strategi Investasi
                </label>
                <select
                  id="bt-strategy"
                  value={strategyType}
                  onChange={(e) => setStrategyType(e.target.value)}
                  className="wt-select w-full"
                >
                  {STRATEGIES.map((s) => (
                    <option key={s.value} value={s.value}>{s.label}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label htmlFor="bt-universe" className="block text-[11px] font-medium text-[#475569] dark:text-[#8C95AA] mb-1">
                  Semesta Saham
                </label>
                <select
                  id="bt-universe"
                  value={universe}
                  onChange={(e) => setUniverse(e.target.value)}
                  className="wt-select w-full"
                >
                  <option value="LQ45">LQ45 (Point-in-Time)</option>
                  <option value="IDX30">IDX30</option>
                  <option value="IDX80">IDX80</option>
                  <option value="BLUE_CHIP">Blue-Chip BEI</option>
                  <option value="ALL_IDX">Semua Saham Katalog</option>
                </select>
              </div>
              <div>
                <label htmlFor="bt-start" className="block text-[11px] font-medium text-[#475569] dark:text-[#8C95AA] mb-1">
                  Tanggal Mulai
                </label>
                <input
                  id="bt-start"
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="wt-input w-full font-mono"
                />
              </div>
              <div>
                <label htmlFor="bt-end" className="block text-[11px] font-medium text-[#475569] dark:text-[#8C95AA] mb-1">
                  Tanggal Akhir
                </label>
                <input
                  id="bt-end"
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="wt-input w-full font-mono"
                />
              </div>
              <div>
                <label htmlFor="bt-rebal" className="block text-[11px] font-medium text-[#475569] dark:text-[#8C95AA] mb-1">
                  Frekuensi Rebalance
                </label>
                <select
                  id="bt-rebal"
                  value={rebalancingFrequency}
                  onChange={(e) => setRebalancingFrequency(e.target.value)}
                  className="wt-select w-full"
                >
                  <option value="MONTHLY">Bulanan</option>
                  <option value="QUARTERLY">Kuartalan</option>
                  <option value="SEMI_ANNUAL">Semesteran</option>
                  <option value="ANNUAL">Tahunan</option>
                  <option value="NONE">Tanpa Rebalance</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label htmlFor="bt-cap" className="block text-[11px] font-medium text-[#475569] dark:text-[#8C95AA] mb-1">
                  Modal Awal (IDR)
                </label>
                <NominalInput
                  id="bt-cap"
                  min={1_000_000}
                  value={initialCapital}
                  onValueChange={(num) => setInitialCapital(num ?? 0)}
                  className="wt-input w-full font-mono"
                />
              </div>
              <div>
                <label htmlFor="bt-dca" className="block text-[11px] font-medium text-[#475569] dark:text-[#8C95AA] mb-1">
                  Setoran Bulanan (DCA)
                </label>
                <NominalInput
                  id="bt-dca"
                  min={0}
                  value={monthlyContribution}
                  onValueChange={(num) => setMonthlyContribution(num ?? 0)}
                  className="wt-input w-full font-mono"
                />
              </div>
              <div>
                <label htmlFor="bt-maxpos" className="block text-[11px] font-medium text-[#475569] dark:text-[#8C95AA] mb-1">
                  Maks Posisi Saham
                </label>
                <input
                  id="bt-maxpos"
                  type="number"
                  min="1"
                  max="24"
                  value={maxPositions}
                  onChange={(e) => setMaxPositions(Number(e.target.value))}
                  className="wt-input w-full font-mono"
                />
              </div>
              <div>
                <label htmlFor="bt-sizing" className="block text-[11px] font-medium text-[#475569] dark:text-[#8C95AA] mb-1">
                  Position Sizing
                </label>
                <select
                  id="bt-sizing"
                  value={positionSizing}
                  onChange={(e) => setPositionSizing(e.target.value)}
                  className="wt-select w-full"
                >
                  <option value="EQUAL">Equal Weight</option>
                  <option value="INV_VOL">Inverse Volatility</option>
                  <option value="SCORE_WEIGHTED">Factor Score Weighted</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              <div>
                <label htmlFor="bt-bfee" className="block text-[11px] font-medium text-[#475569] dark:text-[#8C95AA] mb-1">
                  Fee Beli (%)
                </label>
                <input
                  id="bt-bfee"
                  type="number"
                  step="0.01"
                  value={buyFeePct}
                  onChange={(e) => setBuyFeePct(Number(e.target.value))}
                  className="wt-input w-full font-mono"
                />
              </div>
              <div>
                <label htmlFor="bt-sfee" className="block text-[11px] font-medium text-[#475569] dark:text-[#8C95AA] mb-1">
                  Fee Jual (%)
                </label>
                <input
                  id="bt-sfee"
                  type="number"
                  step="0.01"
                  value={sellFeePct}
                  onChange={(e) => setSellFeePct(Number(e.target.value))}
                  className="wt-input w-full font-mono"
                />
              </div>
              <div>
                <label htmlFor="bt-slip" className="block text-[11px] font-medium text-[#475569] dark:text-[#8C95AA] mb-1">
                  Slippage (%)
                </label>
                <input
                  id="bt-slip"
                  type="number"
                  step="0.01"
                  value={slippagePct}
                  onChange={(e) => setSlippagePct(Number(e.target.value))}
                  className="wt-input w-full font-mono"
                />
              </div>
              <div>
                <label htmlFor="bt-wf" className="block text-[11px] font-medium text-[#475569] dark:text-[#8C95AA] mb-1">
                  Walk-Forward Split
                </label>
                <input
                  id="bt-wf"
                  type="number"
                  step="0.05"
                  min="0.4"
                  max="0.9"
                  value={walkForwardSplit}
                  onChange={(e) => setWalkForwardSplit(Number(e.target.value))}
                  className="wt-input w-full font-mono"
                />
              </div>
              <div>
                <label htmlFor="bt-mc" className="block text-[11px] font-medium text-[#475569] dark:text-[#8C95AA] mb-1">
                  Monte Carlo Runs
                </label>
                <input
                  id="bt-mc"
                  type="number"
                  min="50"
                  max="500"
                  value={monteCarloRuns}
                  onChange={(e) => setMonteCarloRuns(Number(e.target.value))}
                  className="wt-input w-full font-mono"
                />
              </div>
            </div>

            {strategyType === 'CUSTOM' && (
              <div className="grid grid-cols-3 gap-3 p-3 rounded-md border border-[#E2E7F0] dark:border-[#232A3B] bg-[#F1F4F9] dark:bg-[#0B0D13]">
                <div>
                  <label className="block text-[11px] font-medium text-[#475569] dark:text-[#8C95AA] mb-1">Bobot Value</label>
                  <input type="number" step="0.05" value={wValue} onChange={(e) => setWValue(Number(e.target.value))} className="wt-input w-full font-mono" />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#475569] dark:text-[#8C95AA] mb-1">Bobot Momentum</label>
                  <input type="number" step="0.05" value={wMomentum} onChange={(e) => setWMomentum(Number(e.target.value))} className="wt-input w-full font-mono" />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#475569] dark:text-[#8C95AA] mb-1">Bobot Quality</label>
                  <input type="number" step="0.05" value={wQuality} onChange={(e) => setWQuality(Number(e.target.value))} className="wt-input w-full font-mono" />
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#E2E7F0] dark:border-[#232A3B]">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={dividendReinvestment}
                  onChange={(e) => setDividendReinvestment(e.target.checked)}
                />
                <span>Reinvestasi Dividen (Neto PPh 10%)</span>
              </label>

              <button
                type="submit"
                disabled={running}
                className="wt-btn-primary !h-9 !px-5"
              >
                <Play className="w-3.5 h-3.5" />
                <span>{running ? 'Menjalankan Mesin Python...' : 'Jalankan Simulasi Backtest'}</span>
              </button>
            </div>
          </form>
        </Panel>

        <Panel>
          <SectionHeader title="Riwayat Backtest Tersimpan" meta={['Cloud SQL']} />
          <div className="text-xs">
            {history.length === 0 ? (
              <div className="p-4 text-[#475569] dark:text-[#8C95AA] leading-relaxed">
                Belum ada riwayat backtest tersimpan untuk user aktif ini. Jalankan simulasi untuk menyimpannya ke PostgreSQL.
              </div>
            ) : (
              <div className="divide-y divide-[#E2E7F0] dark:divide-[#232A3B]">
                {history.map((run) => (
                  <Link
                    key={run.id}
                    to={`/backtest/${run.id}`}
                    className="block px-4 py-3 hover:bg-[#F1F4F9] dark:hover:bg-[#1B2030] transition-colors"
                  >
                    <div className="flex items-center justify-between font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                      <span className="truncate">{run.name}</span>
                      <ArrowRight className="w-3.5 h-3.5 text-[#4F5FEF] dark:text-[#6C7CFF] shrink-0" />
                    </div>
                    <div className="text-[11px] text-[#475569] dark:text-[#8C95AA] mt-0.5 font-mono">
                      {run.strategyType} · {run.universe} · {run.startDate} s/d {run.endDate}
                    </div>
                    {run.metrics && (
                      <div className="text-[11px] font-mono tabular-nums mt-1 flex gap-3 text-[#0F172A] dark:text-[#F1F5F9]">
                        <span>Return: {Number(run.metrics.totalReturnPct).toFixed(2)}%</span>
                        <span>Sharpe: {Number(run.metrics.sharpeRatio).toFixed(2)}</span>
                        <span>MaxDD: {Number(run.metrics.maxDrawdownPct).toFixed(2)}%</span>
                      </div>
                    )}
                  </Link>
                ))}
              </div>
            )}
          </div>
        </Panel>
      </div>
    </div>
  );
}

// 2. /backtest/:id — Full Backtest Analytics Report
export function BacktestDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { lastBacktestResult, apiFetch, isAuthenticated } = useTerminal();
  const [data, setData] = useState<BacktestPayloadResult | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const cached = lastBacktestResult as BacktestPayloadResult | null;
    if (cached && cached.id === id) {
      setData(cached);
      setLoading(false);
      return;
    }
    if (!isAuthenticated || !id || id.startsWith('preview-')) {
      setData(cached);
      setLoading(false);
      return;
    }
    apiFetch<BacktestPayloadResult>(`/api/backtests/${id}`)
      .then((res) => setData(res))
      .catch(() => setData(cached))
      .finally(() => setLoading(false));
  }, [id, lastBacktestResult, apiFetch, isAuthenticated]);

  const equityOption = useMemo(() => {
    const curve = data?.equityCurve ?? [];
    return {
      tooltip: { trigger: 'axis' },
      legend: { data: ['Strategi (IDR)', 'Benchmark IHSG (IDR)'], top: 0 },
      grid: { left: 72, right: 20, top: 32, bottom: 28 },
      xAxis: { type: 'category', data: curve.map((c) => c.date) },
      yAxis: { type: 'value', scale: true },
      series: [
        { name: 'Strategi (IDR)', type: 'line', data: curve.map((c) => c.portfolioValue), showSymbol: false, lineStyle: { color: '#6C7CFF', width: 2 } },
        { name: 'Benchmark IHSG (IDR)', type: 'line', data: curve.map((c) => c.benchmarkValue), showSymbol: false, lineStyle: { color: '#22D3EE', type: 'dashed', width: 1.5 } },
      ],
    };
  }, [data]);

  const drawdownOption = useMemo(() => {
    const curve = data?.equityCurve ?? [];
    return {
      tooltip: { trigger: 'axis' },
      grid: { left: 48, right: 20, top: 20, bottom: 28 },
      xAxis: { type: 'category', data: curve.map((c) => c.date) },
      yAxis: { type: 'value', max: 0 },
      series: [
        {
          name: 'Drawdown (%)',
          type: 'line',
          data: curve.map((c) => c.drawdownPct),
          showSymbol: false,
          lineStyle: { color: '#F05A66', width: 1.5 },
          areaStyle: { color: 'rgba(225, 91, 100, 0.2)' },
        },
      ],
    };
  }, [data]);

  const annualOption = useMemo(() => {
    const ann = data?.annualReturns ?? [];
    return {
      tooltip: { trigger: 'axis' },
      legend: { data: ['Strategi (%)', 'IHSG (%)'], top: 0 },
      grid: { left: 45, right: 20, top: 30, bottom: 28 },
      xAxis: { type: 'category', data: ann.map((a) => String(a.year)) },
      yAxis: { type: 'value' },
      series: [
        { name: 'Strategi (%)', type: 'bar', data: ann.map((a) => a.portfolioPct), itemStyle: { color: '#6C7CFF' } },
        { name: 'IHSG (%)', type: 'bar', data: ann.map((a) => a.benchmarkPct), itemStyle: { color: '#22D3EE' } },
      ],
    };
  }, [data]);

  if (loading) return <TableSkeleton rows={8} cols={4} />;
  if (!data) {
    return (
      <EmptyState
        title="Hasil Backtest Tidak Ditemukan"
        description="Jalankan simulasi baru dari halaman Laboratorium Backtesting."
      />
    );
  }

  const m = data.metrics;

  return (
    <div className="space-y-4">
      <PageHeader
        title={data.name}
        meta={[data.strategyType, data.universe, `${data.startDate} s/d ${data.endDate}`, data.engineVersion ?? 'py-quant']}
        actions={
          <Link to="/backtest" className="wt-btn-secondary">
            ← Simulasi Baru
          </Link>
        }
      />

      {/* Disclaimer */}
      <div className="px-4 py-2.5 rounded-md border border-[#D97706]/40 dark:border-[#E5A93B]/40 bg-[#D97706]/8 dark:bg-[#E5A93B]/10 flex items-center gap-2 text-xs text-[#0F172A] dark:text-[#F1F5F9]">
        <AlertTriangle className="w-4 h-4 text-[#D97706] dark:text-[#E5A93B] shrink-0" />
        <span>
          {data.disclaimer || 'Simulasi historis bukan jaminan kinerja masa depan. Hasil sudah memperhitungkan biaya transaksi BEI.'}
        </span>
      </div>

      {/* Metrics Strip */}
      <MetricStrip
        columns={6}
        items={[
          {
            label: 'Total Return vs IHSG',
            value: formatPct(m.totalReturnPct),
            tone: m.totalReturnPct >= 0 ? 'positive' : 'negative',
            subValue: `IHSG: ${formatPct(m.benchmarkReturnPct)} · Alpha: ${formatPct(m.excessReturnPct)}`,
          },
          { label: 'CAGR (Tahunan)', value: formatPct(m.cagrPct), tone: m.cagrPct >= 0 ? 'positive' : 'negative' },
          { label: 'Sharpe / Sortino', value: `${m.sharpeRatio.toFixed(2)} / ${m.sortinoRatio.toFixed(2)}`, subValue: `Calmar: ${m.calmarRatio.toFixed(2)}` },
          { label: 'Max Drawdown', value: formatPct(m.maxDrawdownPct), tone: 'negative', subValue: `Volatilitas: ${m.volatilityPct.toFixed(2)}%` },
          { label: 'Win Rate / Profit Factor', value: `${m.winRatePct.toFixed(1)}% / ${m.profitFactor.toFixed(2)}`, subValue: `${m.numTrades} transaksi` },
          {
            label: 'Nilai Akhir Portofolio',
            value: formatIDR(m.finalValue ?? data.equityCurve[data.equityCurve.length - 1]?.portfolioValue),
            subValue: `Turnover: ${m.turnoverPct.toFixed(1)}%`,
          },
        ]}
      />

      {/* Equity Curve + Annual Returns */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Panel className="lg:col-span-2">
          <SectionHeader title="Kurva Ekuitas Simulasi vs IHSG (IDR)" />
          <div className="p-3">
            <EChartBox option={equityOption} height={300} testId="backtest-equity-chart" />
          </div>
        </Panel>

        <Panel>
          <SectionHeader title="Perbandingan Imbal Hasil Tahunan" />
          <div className="p-3">
            <EChartBox option={annualOption} height={300} testId="backtest-annual-chart" />
          </div>
        </Panel>
      </div>

      {/* Drawdown + Walk-Forward & Monte Carlo */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Panel>
          <SectionHeader title="Drawdown Historis Strategi (%)" />
          <div className="p-3">
            <EChartBox option={drawdownOption} height={240} />
          </div>
        </Panel>

        <Panel>
          <SectionHeader title="Validasi Out-of-Sample (Walk-Forward) & Monte Carlo" />
          <div className="p-4 space-y-4 text-xs">
            {data.walkForward && (
              <div>
                <div className="font-semibold text-[#0F172A] dark:text-[#F1F5F9] mb-1.5">
                  Walk-Forward Split (Cutoff: {data.walkForward.splitDate})
                </div>
                <div className="grid grid-cols-2 rounded-md border border-[#E2E7F0] dark:border-[#232A3B] bg-[#F1F4F9] dark:bg-[#0B0D13] divide-x divide-[#E2E7F0] dark:divide-[#232A3B]">
                  <div className="p-2.5">
                    <div className="text-[#475569] dark:text-[#8C95AA]">In-Sample</div>
                    <div className="font-mono tabular-nums font-semibold mt-0.5">
                      Return {formatPct(data.walkForward.inSampleReturnPct)} · Sharpe {data.walkForward.inSampleSharpe.toFixed(2)}
                    </div>
                  </div>
                  <div className="p-2.5">
                    <div className="text-[#475569] dark:text-[#8C95AA]">Out-of-Sample</div>
                    <div className="font-mono tabular-nums font-semibold mt-0.5">
                      Return {formatPct(data.walkForward.outOfSampleReturnPct)} · Sharpe {data.walkForward.outOfSampleSharpe.toFixed(2)}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {data.monteCarlo && (
              <div>
                <div className="font-semibold text-[#0F172A] dark:text-[#F1F5F9] mb-1.5">
                  Simulasi Monte Carlo ({data.monteCarlo.runs} Iterasi Bootstrap)
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 rounded-md border border-[#E2E7F0] dark:border-[#232A3B] bg-[#F1F4F9] dark:bg-[#0B0D13] divide-y sm:divide-y-0 sm:divide-x divide-[#E2E7F0] dark:divide-[#232A3B] font-mono tabular-nums">
                  <div className="p-2.5">
                    <div className="text-[10px] text-[#475569] dark:text-[#8C95AA]">Persentil 10</div>
                    <div className="font-semibold mt-0.5">{formatIDR(data.monteCarlo.p10FinalValue)}</div>
                  </div>
                  <div className="p-2.5">
                    <div className="text-[10px] text-[#475569] dark:text-[#8C95AA]">Median (P50)</div>
                    <div className="font-semibold mt-0.5 text-[#4F5FEF] dark:text-[#6C7CFF]">{formatIDR(data.monteCarlo.p50FinalValue)}</div>
                  </div>
                  <div className="p-2.5">
                    <div className="text-[10px] text-[#475569] dark:text-[#8C95AA]">Persentil 90</div>
                    <div className="font-semibold mt-0.5 text-[#0D946C] dark:text-[#1FD195]">{formatIDR(data.monteCarlo.p90FinalValue)}</div>
                  </div>
                  <div className="p-2.5">
                    <div className="text-[10px] text-[#475569] dark:text-[#8C95AA]">Prob. Rugi</div>
                    <div className="font-semibold mt-0.5 text-[#D63C49] dark:text-[#F05A66]">{data.monteCarlo.probLossPct.toFixed(1)}%</div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </Panel>
      </div>

      {/* Monthly Returns + Sector Contribution */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Panel>
          <SectionHeader title="Imbal Hasil Bulanan (%)" />
          <div className="p-3 grid grid-cols-2 sm:grid-cols-3 gap-1.5 text-xs font-mono tabular-nums">
            {data.monthlyReturns.map((mr) => (
              <div
                key={`${mr.year}-${mr.month}`}
                className={`px-2.5 py-1.5 rounded border border-[#E2E7F0] dark:border-[#232A3B] flex items-center justify-between ${
                  mr.returnPct >= 0
                    ? 'text-[#0D946C] dark:text-[#1FD195] bg-[#0D946C]/[0.06] dark:bg-[#1FD195]/[0.08]'
                    : 'text-[#D63C49] dark:text-[#F05A66] bg-[#D63C49]/[0.06] dark:bg-[#F05A66]/[0.08]'
                }`}
              >
                <span className="text-[#475569] dark:text-[#8C95AA]">
                  {mr.year}-{String(mr.month).padStart(2, '0')}
                </span>
                <span className="font-semibold">{formatPct(mr.returnPct)}</span>
              </div>
            ))}
          </div>
        </Panel>

        <Panel>
          <SectionHeader title="Kontribusi Sektor & Posisi Akhir" />
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="wt-table-head">
                  <th className="text-left px-4 py-2 font-medium">Sektor</th>
                  <th className="text-right px-3 py-2 font-medium">Rata-rata Bobot</th>
                  <th className="text-right px-4 py-2 font-medium">Kontribusi Return</th>
                </tr>
              </thead>
              <tbody>
                {data.sectorContribution.map((sc) => (
                  <tr key={sc.sector} className="wt-table-row">
                    <td className="px-4 py-2">{sc.sector}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{sc.avgWeightPct.toFixed(1)}%</td>
                    <td
                      className={`px-4 py-2 text-right font-mono tabular-nums ${
                        sc.contributionPct >= 0
                          ? 'text-[#0D946C] dark:text-[#1FD195]'
                          : 'text-[#D63C49] dark:text-[#F05A66]'
                      }`}
                    >
                      {formatPct(sc.contributionPct)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      </div>

      {/* Trades & Logs */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Panel>
          <SectionHeader title="Riwayat Eksekusi Transaksi Simulasi" meta={[`${data.trades.length} Eksekusi`]} />
          <div className="max-h-72 overflow-y-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="wt-table-head">
                  <th className="text-left px-4 py-2 font-medium">Tanggal</th>
                  <th className="text-left px-2 py-2 font-medium">Sisi</th>
                  <th className="text-left px-2 py-2 font-medium">Kode</th>
                  <th className="text-right px-2 py-2 font-medium">Lembar</th>
                  <th className="text-right px-4 py-2 font-medium">Harga</th>
                </tr>
              </thead>
              <tbody>
                {data.trades.slice(0, 60).map((t, i) => (
                  <tr key={i} className="wt-table-row">
                    <td className="px-4 py-1.5 font-mono tabular-nums">{t.date}</td>
                    <td
                      className={`px-2 py-1.5 font-mono font-semibold ${
                        t.side.startsWith('BUY')
                          ? 'text-[#0D946C] dark:text-[#1FD195]'
                          : 'text-[#D63C49] dark:text-[#F05A66]'
                      }`}
                    >
                      {t.side}
                    </td>
                    <td className="px-2 py-1.5 font-mono">{t.symbol}</td>
                    <td className="px-2 py-1.5 text-right font-mono tabular-nums">{t.units.toLocaleString('id-ID')}</td>
                    <td className="px-4 py-1.5 text-right font-mono tabular-nums">{formatIDR(t.price)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>

        <Panel>
          <SectionHeader title="Log Eksekusi Mesin Kuantitatif" />
          <div className="max-h-72 overflow-y-auto divide-y divide-[#E2E7F0]/70 dark:divide-[#232A3B]/70 font-mono text-[11px]">
            {data.logs.map((l, idx) => (
              <div key={idx} className="px-4 py-2">
                <span className={l.level === 'WARN' ? 'text-[#D97706] dark:text-[#E5A93B]' : 'text-[#0891B2] dark:text-[#22D3EE]'}>
                  [{l.level}]
                </span>{' '}
                <span className="text-[#0F172A] dark:text-[#F1F5F9]">{l.message}</span>
              </div>
            ))}
          </div>
        </Panel>
      </div>
    </div>
  );
}
