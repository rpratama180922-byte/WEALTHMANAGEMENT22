import React, { useState, useMemo, useEffect, useRef } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Plus, Trash2, ArrowRight, RefreshCw, AlertCircle, Bell } from 'lucide-react';
import { useTerminal } from '../context/TerminalContext.tsx';
import { fetchJson } from '../lib/apiClient.ts';
import {
  Panel,
  SectionHeader,
  PageHeader,
  MetricStrip,
  SegmentedControl,
  AdaptiveColumnToggle,
  RangeTrackBar,
  EmptyState,
} from '../components/ui/TerminalPrimitives.tsx';
import { NominalInput } from '../components/ui/NominalInput.tsx';
import { TransactionModal } from '../components/portfolio/TransactionModal.tsx';
import { PortfolioAlertsPanel } from '../components/portfolio/PortfolioAlertsPanel.tsx';
import { AssetAllocationXRay } from '../components/portfolio/AssetAllocationXRay.tsx';
import {
  PortfolioCashFlowPanel,
  PortfolioHealthDiagnosticsPanel,
  WealthProjectionLab,
} from '../components/intelligence/PortfolioIntelligencePanels.tsx';
import { InstitutionalWealthWorkbench } from '../components/intelligence/InstitutionalDepthPanels.tsx';
import { InstitutionalResearchCard } from '../components/intelligence/InstitutionalResearchCard.tsx';
import {
  formatIDR,
  formatCompactIDR,
  formatPct,
  reconcilePortfolioLedger,
  type CostBasisMethod,
  type TxType,
} from '../lib/finance.ts';
import { computeIntelligentRebalancing } from '../lib/institutionalAnalytics.ts';
import { buildAlignedPortfolioAnalysis } from '../lib/analytics.ts';

// 1. /portfolio — Multi-Portfolio & Broker Accounts Overview
export function PortfolioListPage() {
  const {
    portfolios,
    activePortfolio,
    activePortfolioId,
    setActivePortfolioId,
    createPortfolio,
    deletePortfolio,
    createBrokerAccount,
    stocks,
    settings,
    notify,
  } = useTerminal();
  const [ihsgBars, setIhsgBars] = useState<Array<{ date: string; close: number }>>([]);
  const [holdingPriceMap, setHoldingPriceMap] = useState<Record<string, Array<{ date: string; close: number }>>>({});

  useEffect(() => {
    fetchJson<{ bars?: Array<{ date: string; close: number }> }>('/api/market/indices/%5EJKSE/history')
      .then((d) => {
        if (d.bars) setIhsgBars(d.bars);
      })
      .catch(() => {});
  }, []);

  const topActiveSymbols = useMemo(
    () => (activePortfolio?.summary.holdings ?? []).slice(0, 10).map((h) => h.symbol),
    [activePortfolio]
  );

  useEffect(() => {
    if (topActiveSymbols.length === 0) return;
    let active = true;
    Promise.all(
      topActiveSymbols.map((sym) =>
        fetchJson<{ prices?: Array<{ date: string; close: number }> }>(`/api/market/stocks/${sym}`)
          .then((d) => ({ sym, prices: d.prices ?? [] }))
          .catch(() => ({ sym, prices: [] }))
      )
    ).then((res) => {
      if (!active) return;
      const m: Record<string, Array<{ date: string; close: number }>> = {};
      for (const r of res) m[r.sym] = r.prices;
      setHoldingPriceMap(m);
    });
    return () => {
      active = false;
    };
  }, [topActiveSymbols]);

  const portfolioAligned = useMemo(
    () =>
      buildAlignedPortfolioAnalysis(
        ihsgBars,
        holdingPriceMap,
        activePortfolio?.summary.holdings ?? [],
        '1Y'
      ),
    [ihsgBars, holdingPriceMap, activePortfolio]
  );
  const [showNewPort, setShowNewPort] = useState(false);
  const [name, setName] = useState('');
  const [strategyType, setStrategyType] = useState('CORE_VALUE');
  const [costBasisMethod, setCostBasisMethod] = useState<CostBasisMethod>('AVG_COST');
  const [description, setDescription] = useState('');
  const [initialCash, setInitialCash] = useState('');
  const [submittingPort, setSubmittingPort] = useState(false);
  const [portError, setPortError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [accPortId, setAccPortId] = useState('');
  const [brokerName, setBrokerName] = useState('');
  const [rdnBank, setRdnBank] = useState('BCA');
  const [buyFee, setBuyFee] = useState('0.15');
  const [sellFee, setSellFee] = useState('0.25');

  const handleCreatePortfolio = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    if (cleanName.length < 2) {
      setPortError('Nama portofolio minimal 2 karakter.');
      return;
    }
    const cashVal = initialCash.trim() ? Number(initialCash) : 0;
    if (!Number.isFinite(cashVal) || cashVal < 0) {
      setPortError('Modal kas awal harus berupa angka nol atau positif.');
      return;
    }
    setPortError(null);
    setSubmittingPort(true);
    try {
      await createPortfolio({
        name: cleanName,
        description: description.trim() || undefined,
        strategyType,
        costBasisMethod,
        initialCash: cashVal > 0 ? cashVal : undefined,
      });
      setName('');
      setDescription('');
      setInitialCash('');
      setShowNewPort(false);
    } catch (err: unknown) {
      setPortError(err instanceof Error ? err.message : 'Gagal membuat portofolio baru.');
    } finally {
      setSubmittingPort(false);
    }
  };

  const handleDeletePortfolio = async (portfolioId: string) => {
    try {
      await deletePortfolio(portfolioId);
      setConfirmDeleteId(null);
    } catch {
      // toast already handled by context
    }
  };

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accPortId || !brokerName.trim()) return;
    try {
      await createBrokerAccount({
        portfolioId: accPortId,
        brokerName: brokerName.trim(),
        rdnBank: rdnBank.trim(),
        buyFeePct: (Number(buyFee) || 0.15) / 100,
        sellFeePct: (Number(sellFee) || 0.25) / 100,
      });
      setBrokerName('');
      setAccPortId('');
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Gagal menambahkan akun sekuritas.');
    }
  };

  const totalAum = portfolios.reduce((s, p) => s + p.summary.totalValue, 0);
  const totalCash = portfolios.reduce((s, p) => s + p.summary.cashBalance, 0);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Atur Multi-Portfolio & Rekening RDN dengan Rapi"
        subtitle="Pisahkan strategi investasi Anda—mulai dari dividend investing sampai swing trading—biar profit dan fee broker makin terukur."
        actions={
          <button
            type="button"
            onClick={() => setShowNewPort((v) => !v)}
            className="wt-btn-primary"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Buat Portofolio Baru</span>
          </button>
        }
      />

      <MetricStrip
        columns={4}
        items={[
          { label: 'Total AUM Konsolidasi', value: formatIDR(totalAum) },
          {
            label: 'Total Ekuitas Saham',
            value: formatIDR(totalAum - totalCash),
            subValue: totalAum > 0 ? `${(((totalAum - totalCash) / totalAum) * 100).toFixed(1)}% dari AUM` : undefined,
          },
          {
            label: 'Total Saldo Kas RDN',
            value: formatIDR(totalCash),
            subValue: totalAum > 0 ? `${((totalCash / totalAum) * 100).toFixed(1)}% likuiditas` : undefined,
          },
          { label: 'Jumlah Portofolio Aktif', value: `${portfolios.length} Portofolio` },
        ]}
      />

      {showNewPort && (
        <Panel>
          <SectionHeader title="Buat Portofolio Baru" />
          <form onSubmit={handleCreatePortfolio} className="p-4 space-y-3 text-xs">
            {portError && (
              <div
                role="alert"
                className="flex items-center gap-2 p-2.5 rounded-md border border-[#D63C49]/40 dark:border-[#F05A66]/40 bg-[#D63C49]/8 dark:bg-[#F05A66]/10 text-[#D63C49] dark:text-[#F05A66]"
              >
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{portError}</span>
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
              <div>
                <label htmlFor="np-name" className="block text-[11px] font-medium text-[#475569] dark:text-[#8C95AA] mb-1">
                  Nama Portofolio
                </label>
                <input
                  id="np-name"
                  required
                  minLength={2}
                  maxLength={80}
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (portError) setPortError(null);
                  }}
                  placeholder="Contoh: Portofolio Dividen 2026"
                  className="wt-input w-full"
                />
              </div>
              <div>
                <label htmlFor="np-strat" className="block text-[11px] font-medium text-[#475569] dark:text-[#8C95AA] mb-1">
                  Tipe Strategi
                </label>
                <select
                  id="np-strat"
                  value={strategyType}
                  onChange={(e) => setStrategyType(e.target.value)}
                  className="wt-select w-full"
                >
                  <option value="CORE_VALUE">Core Value</option>
                  <option value="DIVIDEND_INCOME">Dividend Income</option>
                  <option value="GROWTH">Growth Investing</option>
                  <option value="MOMENTUM_TACTICAL">Tactical Momentum</option>
                </select>
              </div>
              <div>
                <label htmlFor="np-cb" className="block text-[11px] font-medium text-[#475569] dark:text-[#8C95AA] mb-1">
                  Metode Cost Basis
                </label>
                <select
                  id="np-cb"
                  value={costBasisMethod}
                  onChange={(e) => setCostBasisMethod(e.target.value as CostBasisMethod)}
                  className="wt-select w-full"
                >
                  <option value="AVG_COST">Weighted Average Cost</option>
                  <option value="FIFO">FIFO (First-In First-Out)</option>
                </select>
              </div>
              <div>
                <label htmlFor="np-cash" className="block text-[11px] font-medium text-[#475569] dark:text-[#8C95AA] mb-1">
                  Modal Kas Awal RDN (IDR)
                </label>
                <NominalInput
                  id="np-cash"
                  min={0}
                  value={initialCash}
                  onValueChange={(_, raw) => setInitialCash(raw)}
                  placeholder="Opsional (mis. 50.000.000)"
                  className="wt-input w-full font-mono"
                />
              </div>
              <div>
                <label htmlFor="np-desc" className="block text-[11px] font-medium text-[#475569] dark:text-[#8C95AA] mb-1">
                  Deskripsi (Opsional)
                </label>
                <input
                  id="np-desc"
                  maxLength={400}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Catatan mandat atau target..."
                  className="wt-input w-full"
                />
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setShowNewPort(false);
                  setPortError(null);
                }}
                className="wt-btn-secondary"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={submittingPort}
                className="wt-btn-primary"
              >
                {submittingPort ? 'Menyimpan...' : 'Simpan'}
              </button>
            </div>
          </form>
        </Panel>
      )}

      <div className={`grid grid-cols-1 ${portfolios.length > 1 ? 'lg:grid-cols-2' : ''} gap-4`}>
        {portfolios.map((p) => (
          <Panel key={p.id}>
            <SectionHeader
              title={p.name}
              meta={[p.strategyType, p.costBasisMethod, `${p.summary.holdings.filter((h) => h.units > 0).length} Emiten`]}
              actions={
                <div className="flex items-center gap-2">
                  {p.id !== activePortfolioId && (
                    <button
                      type="button"
                      onClick={() => setActivePortfolioId(p.id)}
                      className="wt-btn-secondary !h-7 !px-2.5"
                    >
                      Aktifkan
                    </button>
                  )}
                  <Link
                    to={`/portfolio/${p.id}`}
                    className="wt-btn-primary !h-7 !px-2.5"
                  >
                    <span>Detail</span>
                    <ArrowRight className="w-3 h-3" />
                  </Link>
                  {portfolios.length > 1 &&
                    (confirmDeleteId === p.id ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleDeletePortfolio(p.id)}
                          className="h-7 px-2 rounded bg-[#D63C49] dark:bg-[#F05A66] text-white text-[11px] font-medium"
                        >
                          Hapus
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="wt-btn-secondary !h-7 !px-2 !text-[11px]"
                        >
                          Batal
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(p.id)}
                        aria-label={`Hapus portofolio ${p.name}`}
                        className="p-1.5 rounded text-[#475569] dark:text-[#8C95AA] hover:text-[#D63C49] dark:hover:text-[#F05A66] transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    ))}
                </div>
              }
            />
            <div className="p-4 space-y-3 text-xs">
              {p.description && <p className="text-[#475569] dark:text-[#8C95AA]">{p.description}</p>}
              <div className="grid grid-cols-3 gap-3 pt-0.5">
                <div>
                  <div className="text-[11px] text-[#475569] dark:text-[#8C95AA]">Total Nilai</div>
                  <div className="font-mono tabular-nums font-semibold text-sm mt-0.5">{formatIDR(p.summary.totalValue)}</div>
                </div>
                <div>
                  <div className="text-[11px] text-[#475569] dark:text-[#8C95AA]">Unrealized P/L</div>
                  <div
                    className={`font-mono tabular-nums font-semibold text-sm mt-0.5 ${
                      p.summary.unrealizedPnl >= 0
                        ? 'text-[#0D946C] dark:text-[#1FD195]'
                        : 'text-[#D63C49] dark:text-[#F05A66]'
                    }`}
                  >
                    {formatIDR(p.summary.unrealizedPnl, true)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#475569] dark:text-[#8C95AA]">Total Return</div>
                  <div
                    className={`font-mono tabular-nums font-semibold text-sm mt-0.5 ${
                      (p.summary.totalReturnPct ?? 0) >= 0
                        ? 'text-[#0D946C] dark:text-[#1FD195]'
                        : 'text-[#D63C49] dark:text-[#F05A66]'
                    }`}
                  >
                    {formatPct(p.summary.totalReturnPct)}
                  </div>
                </div>
              </div>

              <div className="pt-2.5 border-t border-[#E2E7F0] dark:border-[#232A3B]">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="font-medium text-[#0F172A] dark:text-[#F1F5F9]">Akun Sekuritas & RDN</span>
                  <button
                    type="button"
                    onClick={() => setAccPortId(p.id)}
                    className="text-[#4F5FEF] dark:text-[#6C7CFF] hover:underline font-medium"
                  >
                    + Tambah Sekuritas
                  </button>
                </div>
                {p.accounts.length === 0 ? (
                  <div className="text-[#475569] dark:text-[#8C95AA]">Belum ada akun broker terhubung.</div>
                ) : (
                  <div className="divide-y divide-[#E2E7F0]/70 dark:divide-[#232A3B]/70">
                    {p.accounts.map((acc) => (
                      <div key={acc.id} className="flex items-center justify-between py-1.5">
                        <span className="text-[#0F172A] dark:text-[#F1F5F9]">
                          {acc.brokerName} {acc.rdnBank ? `· RDN ${acc.rdnBank}` : ''}
                        </span>
                        <span className="font-mono tabular-nums text-[11px] text-[#475569] dark:text-[#8C95AA]">
                          Buy {(Number(acc.buyFeePct) * 100).toFixed(2)}% / Sell {(Number(acc.sellFeePct) * 100).toFixed(2)}%
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </Panel>
        ))}
      </div>

      {accPortId && (
        <Panel>
          <SectionHeader title="Tambah Akun Sekuritas / RDN Baru" />
          <form onSubmit={handleCreateAccount} className="p-4 grid grid-cols-1 sm:grid-cols-5 gap-3 text-xs items-end">
            <div>
              <label htmlFor="acc-broker" className="block text-[11px] font-medium text-[#475569] dark:text-[#8C95AA] mb-1">
                Nama Sekuritas
              </label>
              <input
                id="acc-broker"
                required
                value={brokerName}
                onChange={(e) => setBrokerName(e.target.value)}
                placeholder="Indo Premier / Mirae"
                className="wt-input w-full"
              />
            </div>
            <div>
              <label htmlFor="acc-rdn" className="block text-[11px] font-medium text-[#475569] dark:text-[#8C95AA] mb-1">
                Bank RDN
              </label>
              <input
                id="acc-rdn"
                value={rdnBank}
                onChange={(e) => setRdnBank(e.target.value)}
                className="wt-input w-full"
              />
            </div>
            <div>
              <label htmlFor="acc-buyfee" className="block text-[11px] font-medium text-[#475569] dark:text-[#8C95AA] mb-1">
                Fee Beli (%)
              </label>
              <input
                id="acc-buyfee"
                type="number"
                step="0.01"
                value={buyFee}
                onChange={(e) => setBuyFee(e.target.value)}
                className="wt-input w-full font-mono"
              />
            </div>
            <div>
              <label htmlFor="acc-sellfee" className="block text-[11px] font-medium text-[#475569] dark:text-[#8C95AA] mb-1">
                Fee Jual (%)
              </label>
              <input
                id="acc-sellfee"
                type="number"
                step="0.01"
                value={sellFee}
                onChange={(e) => setSellFee(e.target.value)}
                className="wt-input w-full font-mono"
              />
            </div>
            <div className="flex gap-2">
              <button type="submit" className="wt-btn-primary">Simpan</button>
              <button type="button" onClick={() => setAccPortId('')} className="wt-btn-secondary">Batal</button>
            </div>
          </form>
        </Panel>
      )}

      {activePortfolio && <AssetAllocationXRay portfolio={activePortfolio} stocks={stocks} />}

      {activePortfolio && (
        <PortfolioHealthDiagnosticsPanel
          portfolio={activePortfolio}
          risk={portfolioAligned.risk}
          settings={settings}
        />
      )}

      {activePortfolio && (
        <WealthProjectionLab
          portfolio={activePortfolio}
          historicalVolatilityPct={portfolioAligned.risk.annualizedVolatilityPct}
        />
      )}

      {activePortfolio && (
        <InstitutionalWealthWorkbench
          portfolio={activePortfolio}
          stocks={stocks}
          risk={portfolioAligned.risk}
          settings={settings}
        />
      )}

      {activePortfolio && <PortfolioAlertsPanel portfolio={activePortfolio} />}
    </div>
  );
}

// 2. /portfolio/:id — Single Portfolio Detail & Rebalancing Planner (IDX 100-share lots)
export function PortfolioDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { portfolios, activePortfolio, stocks, settings, savePortfolioTargets, notify } = useTerminal();
  const port = portfolios.find((p) => p.id === id) ?? activePortfolio;
  const [txModalOpen, setTxModalOpen] = useState(false);
  const [thresholdPct, setThresholdPct] = useState(3.0);

  const initialWeights = useMemo(() => {
    const map: Record<string, number> = {};
    for (const t of port?.targets ?? []) map[t.symbol] = t.targetWeightPct;
    for (const h of port?.summary.holdings ?? []) {
      if (h.units > 0 && map[h.symbol] === undefined) {
        map[h.symbol] = Math.round(h.weightPct ?? 0);
      }
    }
    return map;
  }, [port]);

  const [targetWeights, setTargetWeights] = useState<Record<string, number>>(initialWeights);

  useEffect(() => {
    setTargetWeights(initialWeights);
  }, [port?.id, initialWeights]);

  if (!port) {
    return <EmptyState title="Portofolio Tidak Ditemukan" description="Silakan pilih portofolio yang valid." />;
  }

  const primaryAccount = port.accounts[0];
  const buyFeePct = primaryAccount ? Number(primaryAccount.buyFeePct) : settings.defaultBuyFeePct;
  const sellFeePct = primaryAccount ? Number(primaryAccount.sellFeePct) : settings.defaultSellFeePct;

  const rebalanceIntel = computeIntelligentRebalancing({
    totalPortfolioValue: port.summary.totalValue,
    cashBalance: port.summary.cashBalance,
    positions: Object.keys(targetWeights).map((sym) => {
      const h = port.summary.holdings.find((x) => x.symbol === sym);
      const st = stocks.find((x) => x.symbol === sym);
      return {
        symbol: sym,
        currentUnits: h?.units ?? 0,
        avgCost: h?.avgCost ?? 0,
        marketPrice: h?.marketPrice ?? st?.close ?? 0,
        targetWeightPct: Number(targetWeights[sym]) || 0,
      };
    }),
    thresholdPct,
    buyFeePct,
    sellFeePct,
    lotSize: 100,
  });

  const handleSaveTargets = async () => {
    const list = Object.entries(targetWeights).map(([symbol, targetWeightPct]) => ({
      symbol,
      targetWeightPct: Number(targetWeightPct) || 0,
    }));
    try {
      await savePortfolioTargets(port.id, list);
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Gagal menyimpan target alokasi.');
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title={port.name}
        subtitle={`Strategi ${port.strategyType.replaceAll('_', ' ')} · Hitung Modal ${port.costBasisMethod === 'FIFO' ? 'FIFO' : 'Average Cost'} · Acuan IHSG`}
        actions={
          <button
            type="button"
            onClick={() => setTxModalOpen(true)}
            className="wt-btn-primary"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Catat Transaksi</span>
          </button>
        }
      />

      <MetricStrip
        columns={4}
        items={[
          { label: 'Total Nilai', value: formatIDR(port.summary.totalValue) },
          { label: 'Nilai Saham', value: formatIDR(port.summary.equityValue) },
          { label: 'Kas RDN', value: formatIDR(port.summary.cashBalance) },
          {
            label: 'Total Return',
            value: formatPct(port.summary.totalReturnPct),
            tone: (port.summary.totalReturnPct ?? 0) >= 0 ? 'positive' : 'negative',
          },
        ]}
      />

      <AssetAllocationXRay portfolio={port} stocks={stocks} />

      <Panel testId="rebalancing-intelligence-panel">
        <SectionHeader
          title="Intelijen Rebalancing Portofolio (Pembulatan Lot BEI = 100 Lembar)"
          meta={[
            `Target Ekuitas: ${rebalanceIntel.totalTargetWeightPct.toFixed(1)}%`,
            `Sisa Kas Target: ${rebalanceIntel.unallocatedCashTargetPct.toFixed(1)}%`,
            `Pita Toleransi: ±${rebalanceIntel.thresholdPct.toFixed(1)}%`,
            'Simulasi Manual (Tanpa Eksekusi Otomatis)',
          ]}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5 text-xs">
                <label htmlFor="reb-threshold" className="text-[11px] text-[#475569] dark:text-[#8C95AA]">
                  Toleransi Drift (%):
                </label>
                <input
                  id="reb-threshold"
                  type="number"
                  min="0"
                  max="15"
                  step="0.5"
                  value={thresholdPct}
                  onChange={(e) => setThresholdPct(Number(e.target.value))}
                  className="wt-input !h-7 w-16 font-mono text-right"
                />
              </div>
              <button
                type="button"
                onClick={handleSaveTargets}
                className="wt-btn-primary !h-7 !px-3"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Simpan Target Alokasi</span>
              </button>
            </div>
          }
        />

        {rebalanceIntel.rows.length === 0 ? (
          <EmptyState
            title="Belum Ada Posisi Saham"
            description="Catat setoran kas atau transaksi BUY pertama untuk menyusun rencana rebalancing portofolio."
            actionLabel="Catat Transaksi Pertama"
            onAction={() => setTxModalOpen(true)}
          />
        ) : (
          <>
            {/* Rebalancing Cost, Tax & Cash Sufficiency Summary */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-[#E2E7F0] dark:bg-[#232A3B] border-b border-[#E2E7F0] dark:border-[#232A3B]">
              <div className="p-3 bg-white dark:bg-[#141824]">
                <div className="text-[11px] text-[#475569] dark:text-[#8C95AA]">Order Di Luar Toleransi</div>
                <div className="font-mono tabular-nums text-sm font-semibold mt-0.5">
                  {rebalanceIntel.actionableOrdersCount} Aksi
                </div>
                <div className="text-[10px] text-[#475569] dark:text-[#8C95AA]">
                  {rebalanceIntel.withinBandHoldCount} ditahan dalam band ±{rebalanceIntel.thresholdPct.toFixed(1)}%
                </div>
              </div>
              <div className="p-3 bg-white dark:bg-[#141824]">
                <div className="text-[11px] text-[#475569] dark:text-[#8C95AA]">Est. Nilai Beli / Jual</div>
                <div className="font-mono tabular-nums text-xs font-semibold mt-1">
                  Beli {formatCompactIDR(rebalanceIntel.grossBuyIdr)} · Jual {formatCompactIDR(rebalanceIntel.grossSellIdr)}
                </div>
                <div className="text-[10px] font-mono text-[#475569] dark:text-[#8C95AA]">
                  Est. Realized P/L: {formatIDR(rebalanceIntel.totalEstimatedRealizedPnlIdr, true)}
                </div>
              </div>
              <div className="p-3 bg-white dark:bg-[#141824]">
                <div className="text-[11px] text-[#475569] dark:text-[#8C95AA]">Est. Fee Broker & Pajak Jual</div>
                <div className="font-mono tabular-nums text-sm font-semibold mt-0.5 text-[#D63C49] dark:text-[#F05A66]">
                  {formatIDR(rebalanceIntel.totalEstimatedFrictionIdr)}
                </div>
                <div className="text-[10px] font-mono text-[#475569] dark:text-[#8C95AA]">
                  Fee {formatIDR(rebalanceIntel.totalEstimatedBrokerFeeIdr)} · PPh 0.1% {formatIDR(rebalanceIntel.totalEstimatedSellTaxIdr)}
                </div>
              </div>
              <div className="p-3 bg-white dark:bg-[#141824]">
                <div className="text-[11px] text-[#475569] dark:text-[#8C95AA]">Kas RDN Pasca-Rebalance</div>
                <div
                  className={`font-mono tabular-nums text-sm font-semibold mt-0.5 ${
                    rebalanceIntel.isCashSufficient
                      ? 'text-[#0D946C] dark:text-[#1FD195]'
                      : 'text-[#D63C49] dark:text-[#F05A66]'
                  }`}
                >
                  {formatIDR(rebalanceIntel.postRebalanceCashBalance)}
                </div>
                <div className="text-[10px] text-[#475569] dark:text-[#8C95AA]">
                  {rebalanceIntel.isCashSufficient ? 'Kas mencukupi rencana beli' : `Defisit ${formatIDR(rebalanceIntel.cashShortfallIdr)}`}
                </div>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="wt-table-head">
                    <th className="text-left px-3 sm:px-4 py-2.5 font-medium wt-sticky-col">Emiten</th>
                    <th className="text-right px-3 py-2.5 font-medium whitespace-nowrap">Nilai Saat Ini</th>
                    <th className="text-right px-3 py-2.5 font-medium whitespace-nowrap">Bobot Aktual</th>
                    <th className="text-right px-3 py-2.5 font-medium whitespace-nowrap">Target Bobot (%)</th>
                    <th className="text-right px-3 py-2.5 font-medium whitespace-nowrap">Drift</th>
                    <th className="text-right px-3 py-2.5 font-medium whitespace-nowrap">Selisih (IDR)</th>
                    <th className="text-center px-3 py-2.5 font-medium whitespace-nowrap">Aksi</th>
                    <th className="text-right px-3 py-2.5 font-medium whitespace-nowrap">Rekomendasi Lot</th>
                    <th className="text-right px-4 py-2.5 font-medium whitespace-nowrap">Est. Biaya & Pajak</th>
                  </tr>
                </thead>
                <tbody>
                  {rebalanceIntel.rows.map((r) => (
                    <tr key={r.symbol} className="wt-table-row">
                      <td className="px-3 sm:px-4 py-2.5 font-mono font-semibold text-[#4F5FEF] dark:text-[#6C7CFF] wt-sticky-col">
                        <Link to={`/stocks/${r.symbol}`} className="hover:underline">{r.symbol}</Link>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">{formatIDR(r.currentValue)}</td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">{r.currentWeightPct.toFixed(1)}%</td>
                      <td className="px-3 py-2.5 text-right">
                        <input
                          type="number"
                          min="0"
                          max="100"
                          step="1"
                          aria-label={`Target bobot ${r.symbol}`}
                          value={targetWeights[r.symbol] ?? 0}
                          onChange={(e) =>
                            setTargetWeights((prev) => ({ ...prev, [r.symbol]: Number(e.target.value) }))
                          }
                          className="wt-input !h-7 w-16 text-right font-mono"
                        />
                      </td>
                      <td
                        className={`px-3 py-2.5 text-right font-mono tabular-nums ${
                          r.withinThreshold
                            ? 'text-[#475569] dark:text-[#8C95AA]'
                            : r.driftPct > 0
                              ? 'text-[#D97706] dark:text-[#E5A93B]'
                              : 'text-[#4F5FEF] dark:text-[#8D9BFF]'
                        }`}
                      >
                        {formatPct(r.driftPct, 1)}
                      </td>
                      <td
                        className={`px-3 py-2.5 text-right font-mono tabular-nums ${
                          r.deltaValue >= 0
                            ? 'text-[#0D946C] dark:text-[#1FD195]'
                            : 'text-[#D63C49] dark:text-[#F05A66]'
                        }`}
                      >
                        {formatIDR(r.deltaValue, true)}
                      </td>
                      <td className="px-3 py-2.5 text-center font-mono font-semibold">
                        <span
                          className={
                            r.intelligentAction === 'BUY'
                              ? 'text-[#0D946C] dark:text-[#1FD195]'
                              : r.intelligentAction === 'SELL'
                                ? 'text-[#D63C49] dark:text-[#F05A66]'
                                : 'text-[#475569] dark:text-[#8C95AA]'
                          }
                        >
                          {r.intelligentAction}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                        {r.intelligentLots} lot ({r.intelligentShares.toLocaleString('id-ID')} lbr)
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#475569] dark:text-[#8C95AA]">
                        {r.estimatedBrokerFeeIdr + r.estimatedSellTaxIdr > 0
                          ? formatIDR(r.estimatedBrokerFeeIdr + r.estimatedSellTaxIdr)
                          : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <InstitutionalResearchCard
              brief={rebalanceIntel.brief}
              title="Ringkasan Rebalancing Institusional"
              testId="rebalancing-research-brief"
            />
          </>
        )}
      </Panel>

      <PortfolioAlertsPanel portfolio={port} />

      <TransactionModal open={txModalOpen} onClose={() => setTxModalOpen(false)} />
    </div>
  );
}

// 3. /holdings — Consolidated Holdings + AVG_COST vs FIFO comparison toggle
export function HoldingsPage() {
  const { activePortfolio, stocks, settings, portfolioAlertRules } = useTerminal();
  const [basisOverride, setBasisOverride] = useState<CostBasisMethod>(
    activePortfolio?.costBasisMethod ?? settings.costBasisMethod
  );
  const [txModalOpen, setTxModalOpen] = useState(false);
  const [showAllCols, setShowAllCols] = useState(false);
  const [preselectedAlertSymbol, setPreselectedAlertSymbol] = useState<{ symbol: string; seq: number } | null>(null);
  const alertsSectionRef = useRef<HTMLDivElement | null>(null);

  const priceLookup = useMemo(() => {
    const map: Record<string, number> = {};
    for (const s of stocks) map[s.symbol] = s.close;
    return map;
  }, [stocks]);

  const reconciled = useMemo(() => {
    if (!activePortfolio) return null;
    return reconcilePortfolioLedger(
      activePortfolio.transactions,
      priceLookup,
      basisOverride,
      settings.allowShortPositions
    );
  }, [activePortfolio, priceLookup, basisOverride, settings.allowShortPositions]);

  const activeHoldings = (reconciled?.holdings ?? []).filter((h) => h.units > 0);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Daftar Saham di Portfolio Anda (Holdings)"
        subtitle="Cek posisi lot, harga modal rata-rata, dan floating profit/loss yang otomatis ter-update dari riwayat transaksi Anda."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <SegmentedControl
              value={basisOverride}
              onChange={setBasisOverride}
              ariaLabel="Metode Cost Basis"
              options={[
                { value: 'AVG_COST', label: 'Average Cost' },
                { value: 'FIFO', label: 'FIFO' },
              ]}
            />
            <button
              type="button"
              onClick={() => setTxModalOpen(true)}
              className="wt-btn-primary"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Tambah Posisi</span>
            </button>
          </div>
        }
      />

      <MetricStrip
        columns={4}
        items={[
          { label: 'Modal Pokok Terinvestasi', value: formatIDR(reconciled?.investedCostBasis) },
          { label: 'Nilai Pasar Ekuitas', value: formatIDR(reconciled?.equityValue) },
          {
            label: 'Unrealized P/L',
            value: formatIDR(reconciled?.unrealizedPnl, true),
            tone: (reconciled?.unrealizedPnl ?? 0) >= 0 ? 'positive' : 'negative',
          },
          {
            label: 'Realized P/L',
            value: formatIDR(reconciled?.realizedPnl, true),
            tone: (reconciled?.realizedPnl ?? 0) >= 0 ? 'positive' : 'negative',
          },
        ]}
      />

      <Panel>
        <SectionHeader
          title={`Daftar Kepemilikan Saham (${activePortfolio?.name ?? 'Portofolio'})`}
          meta={[`Metode ${basisOverride}`, `${activeHoldings.length} Emiten Aktif`]}
          actions={
            activeHoldings.length > 0 ? (
              <AdaptiveColumnToggle
                showAllColumns={showAllCols}
                onToggle={() => setShowAllCols((v) => !v)}
              />
            ) : undefined
          }
        />
        {activeHoldings.length === 0 ? (
          <EmptyState
            title="Belum Ada Kepemilikan Saham"
            description="Catat transaksi BUY untuk mulai melacak kepemilikan lot saham BEI Anda."
            actionLabel="Catat Transaksi BUY"
            onAction={() => setTxModalOpen(true)}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[11px] sm:text-xs">
              <thead>
                <tr className="wt-table-head">
                  <th className="text-left px-2.5 sm:px-3 py-2 font-medium whitespace-nowrap wt-sticky-col">Emiten</th>
                  <th className={`text-left px-1.5 py-2 font-medium whitespace-nowrap ${showAllCols ? '' : 'hidden lg:table-cell'}`}>Sektor</th>
                  <th className="text-right px-1.5 py-2 font-medium whitespace-nowrap">Lot</th>
                  <th className={`text-right px-1.5 py-2 font-medium whitespace-nowrap ${showAllCols ? '' : 'hidden lg:table-cell'}`}>Avg Cost</th>
                  <th className="text-right px-1.5 py-2 font-medium whitespace-nowrap">Pasar</th>
                  <th className={`text-right px-1.5 py-2 font-medium whitespace-nowrap ${showAllCols ? '' : 'hidden lg:table-cell'}`}>Modal</th>
                  <th className={`text-right px-1.5 py-2 font-medium whitespace-nowrap ${showAllCols ? '' : 'hidden lg:table-cell'}`}>Nilai Pasar</th>
                  <th className="text-right px-1.5 sm:px-2 py-2 font-medium whitespace-nowrap">Unrealized P/L</th>
                  <th className={`text-right px-1.5 py-2 font-medium whitespace-nowrap ${showAllCols ? '' : 'hidden lg:table-cell'}`}>Div / YoC</th>
                  <th className={`text-left px-1.5 py-2 font-medium whitespace-nowrap ${showAllCols ? '' : 'hidden xl:table-cell'}`}>52W Range</th>
                  <th className={`text-right px-1.5 py-2 font-medium whitespace-nowrap ${showAllCols ? '' : 'hidden lg:table-cell'}`}>Bobot</th>
                  <th className={`text-right px-2.5 py-2 font-medium whitespace-nowrap ${showAllCols ? '' : 'hidden lg:table-cell'}`}>Alert</th>
                </tr>
              </thead>
              <tbody>
                {activeHoldings.map((h) => {
                  const symRules = portfolioAlertRules.filter(
                    (r) =>
                      activePortfolio &&
                      r.portfolioId === activePortfolio.id &&
                      r.symbol.toUpperCase() === h.symbol.toUpperCase() &&
                      r.isActive
                  );
                  const triggeredCount = symRules.filter((r) => r.lastTriggeredAt !== null).length;
                  return (
                    <tr key={h.symbol} className="wt-table-row">
                      <td className="px-2.5 sm:px-3 py-2 wt-sticky-col">
                        <Link
                          to={`/stocks/${h.symbol}`}
                          className="font-mono font-semibold text-[#4F5FEF] dark:text-[#6C7CFF] hover:underline"
                        >
                          {h.symbol}
                        </Link>
                        <div className="text-[10px] sm:text-[10.5px] text-[#475569] dark:text-[#8C95AA] truncate max-w-[78px] sm:max-w-[115px]">
                          {h.assetName}
                        </div>
                      </td>
                      <td className={`px-1.5 py-2 text-[#475569] dark:text-[#8C95AA] ${showAllCols ? '' : 'hidden lg:table-cell'}`}>
                        <span className="block truncate max-w-[80px]" title={h.sectorName}>
                          {h.sectorName}
                        </span>
                      </td>
                      <td className="px-1.5 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                        <div>{h.lots.toLocaleString('id-ID')} lot</div>
                        <div className="text-[10px] text-[#475569] dark:text-[#8C95AA]">
                          {h.units.toLocaleString('id-ID')} lbr
                        </div>
                      </td>
                      <td className={`px-1.5 py-2 text-right font-mono tabular-nums whitespace-nowrap ${showAllCols ? '' : 'hidden lg:table-cell'}`}>{formatIDR(h.avgCost)}</td>
                      <td className="px-1.5 py-2 text-right font-mono tabular-nums whitespace-nowrap">{formatIDR(h.marketPrice)}</td>
                      <td className={`px-1.5 py-2 text-right font-mono tabular-nums whitespace-nowrap ${showAllCols ? '' : 'hidden lg:table-cell'}`}>{formatIDR(h.costBasisTotal)}</td>
                      <td className={`px-1.5 py-2 text-right font-mono tabular-nums font-medium whitespace-nowrap ${showAllCols ? '' : 'hidden lg:table-cell'}`}>{formatIDR(h.marketValue)}</td>
                      <td
                        className={`px-1.5 sm:px-2 py-2 text-right font-mono tabular-nums whitespace-nowrap ${
                          (h.unrealizedPnl ?? 0) >= 0
                            ? 'text-[#0D946C] dark:text-[#1FD195]'
                            : 'text-[#D63C49] dark:text-[#F05A66]'
                        }`}
                      >
                        <div>{formatIDR(h.unrealizedPnl, true)}</div>
                        <div className="text-[10px]">{formatPct(h.unrealizedPnlPct)}</div>
                      </td>
                      <td className={`px-1.5 py-2 text-right font-mono tabular-nums whitespace-nowrap ${showAllCols ? '' : 'hidden lg:table-cell'}`}>
                        <div>{formatIDR(h.dividendReceived)}</div>
                        <div className="text-[10px] text-[#475569] dark:text-[#8C95AA]">
                          YoC: {h.yieldOnCostPct !== null ? `${h.yieldOnCostPct.toFixed(2)}%` : '—'}
                        </div>
                      </td>
                      <td className={`px-1.5 py-2 ${showAllCols ? '' : 'hidden xl:table-cell'}`}>
                        {(() => {
                          const st = stocks.find((s) => s.symbol === h.symbol);
                          return <RangeTrackBar compact low={st?.low52w} high={st?.high52w} current={st?.close ?? h.marketPrice} />;
                        })()}
                      </td>
                      <td className={`px-1.5 py-2 text-right font-mono tabular-nums whitespace-nowrap ${showAllCols ? '' : 'hidden lg:table-cell'}`}>
                        {formatPct(h.weightPct, 1, false)}
                      </td>
                      <td className={`px-2.5 py-2 text-right ${showAllCols ? '' : 'hidden lg:table-cell'}`}>
                        <button
                          type="button"
                          onClick={() => {
                            setPreselectedAlertSymbol((prev) => ({ symbol: h.symbol, seq: (prev?.seq ?? 0) + 1 }));
                            alertsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                          }}
                          aria-label={`Atur alert untuk ${h.symbol}`}
                          className={`inline-flex items-center gap-1 h-7 px-2 rounded-md border text-[10.5px] font-medium whitespace-nowrap transition-colors ${
                            triggeredCount > 0
                              ? 'border-[#D63C49]/40 dark:border-[#F05A66]/45 text-[#D63C49] dark:text-[#F05A66] bg-[#D63C49]/8 dark:bg-[#F05A66]/10'
                              : symRules.length > 0
                                ? 'border-[#4F5FEF]/40 dark:border-[#6C7CFF]/40 text-[#4F5FEF] dark:text-[#6C7CFF] bg-[#4F5FEF]/8 dark:bg-[#6C7CFF]/10'
                                : 'border-[#E2E7F0] dark:border-[#232A3B] text-[#475569] dark:text-[#8C95AA] hover:text-[#4F5FEF] dark:hover:text-[#6C7CFF] hover:border-[#CBD5E1] dark:hover:border-[#323C54]'
                          }`}
                        >
                          <Bell className="w-3 h-3 shrink-0" />
                          <span>
                            {triggeredCount > 0
                              ? `${triggeredCount} Terpicu`
                              : symRules.length > 0
                                ? `${symRules.length} Aktif`
                                : 'Alert'}
                          </span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {activePortfolio && (
        <PortfolioAlertsPanel
          portfolio={activePortfolio}
          preselectedSymbol={preselectedAlertSymbol}
          sectionRef={alertsSectionRef}
        />
      )}

      <TransactionModal open={txModalOpen} onClose={() => setTxModalOpen(false)} />
    </div>
  );
}

// 4. /transactions — Full Ledger History + Filters + Add/Delete with validation
export function TransactionsPage() {
  const { activePortfolio, deleteTransaction, notify } = useTerminal();
  const [txModalOpen, setTxModalOpen] = useState(false);
  const [defaultTxType, setDefaultTxType] = useState<TxType>('BUY');
  const [filterType, setFilterType] = useState<string>('ALL');
  const [searchSym, setSearchSym] = useState('');

  const txs = useMemo(() => {
    const list = [...(activePortfolio?.transactions ?? [])].sort(
      (a, b) => new Date(b.txDate).getTime() - new Date(a.txDate).getTime()
    );
    return list.filter((t) => {
      if (filterType !== 'ALL' && t.txType !== filterType) return false;
      if (searchSym.trim()) {
        const q = searchSym.trim().toLowerCase();
        const matchSym = (t.symbol ?? '').toLowerCase().includes(q);
        const matchNote = (t.notes ?? '').toLowerCase().includes(q);
        if (!matchSym && !matchNote) return false;
      }
      return true;
    });
  }, [activePortfolio, filterType, searchSym]);

  const handleDelete = async (id: string) => {
    try {
      await deleteTransaction(id);
    } catch (err: unknown) {
      notify('error', err instanceof Error ? err.message : 'Penghapusan ditolak oleh validasi ledger.');
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Catatan Riwayat Transaksi & Cashflow"
        subtitle="Simpan setiap deposit RDN, aksi buy/sell, dan dividen dengan rapi supaya perhitungan profit Anda selalu akurat."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setDefaultTxType('DEPOSIT');
                setTxModalOpen(true);
              }}
              className="wt-btn-secondary"
            >
              Setor / Tarik Kas
            </button>
            <button
              type="button"
              onClick={() => {
                setDefaultTxType('BUY');
                setTxModalOpen(true);
              }}
              className="wt-btn-primary"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Catat Transaksi</span>
            </button>
          </div>
        }
      />

      <PortfolioCashFlowPanel portfolio={activePortfolio} />

      <Panel>
        <div className="px-4 py-3 border-b border-[#E2E7F0] dark:border-[#232A3B] flex flex-wrap items-center gap-3 text-xs">
          <div>
            <label htmlFor="tx-filter-type" className="sr-only">Filter Tipe Transaksi</label>
            <select
              id="tx-filter-type"
              value={filterType}
              onChange={(e) => setFilterType(e.target.value)}
              className="wt-select"
            >
              <option value="ALL">Semua Tipe Transaksi</option>
              <option value="BUY">BUY</option>
              <option value="SELL">SELL</option>
              <option value="DEPOSIT">DEPOSIT</option>
              <option value="WITHDRAWAL">WITHDRAWAL</option>
              <option value="DIVIDEND">DIVIDEND</option>
              <option value="STOCK_SPLIT">STOCK_SPLIT</option>
              <option value="RIGHTS_ISSUE">RIGHTS_ISSUE</option>
            </select>
          </div>
          <input
            type="text"
            value={searchSym}
            onChange={(e) => setSearchSym(e.target.value)}
            placeholder="Cari kode saham atau catatan..."
            aria-label="Cari kode saham atau catatan transaksi"
            className="wt-input w-full sm:w-64"
          />
          <div className="ml-auto text-[#475569] dark:text-[#8C95AA] font-mono tabular-nums">
            {txs.length} transaksi ditampilkan
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="wt-table-head">
                <th className="text-left px-3 sm:px-4 py-2.5 font-medium whitespace-nowrap wt-sticky-col">Tanggal</th>
                <th className="text-left px-3 py-2.5 font-medium whitespace-nowrap">Tipe</th>
                <th className="text-left px-3 py-2.5 font-medium whitespace-nowrap">Emiten</th>
                <th className="text-right px-3 py-2.5 font-medium whitespace-nowrap">Unit (Lembar)</th>
                <th className="text-right px-3 py-2.5 font-medium whitespace-nowrap">Harga / Nominal</th>
                <th className="text-right px-3 py-2.5 font-medium whitespace-nowrap">Biaya & Pajak</th>
                <th className="text-right px-3 py-2.5 font-medium whitespace-nowrap">Nilai Total</th>
                <th className="text-left px-3 py-2.5 font-medium whitespace-nowrap">Catatan</th>
                <th className="text-right px-4 py-2.5 font-medium whitespace-nowrap">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {txs.map((t) => {
                const isCashOnly = ['DEPOSIT', 'WITHDRAWAL', 'INTEREST', 'FEE', 'TAX'].includes(t.txType);
                const total = isCashOnly ? t.price : t.units * t.price;
                return (
                  <tr key={t.id} className="wt-table-row">
                    <td className="px-3 sm:px-4 py-2.5 font-mono tabular-nums whitespace-nowrap wt-sticky-col">{t.txDate.slice(0, 10)}</td>
                    <td className="px-3 py-2.5 font-mono font-semibold">
                      <span
                        className={
                          t.txType === 'BUY' || t.txType === 'DIVIDEND' || t.txType === 'DEPOSIT'
                            ? 'text-[#0D946C] dark:text-[#1FD195]'
                            : t.txType === 'SELL' || t.txType === 'WITHDRAWAL'
                              ? 'text-[#D63C49] dark:text-[#F05A66]'
                              : 'text-[#4F5FEF] dark:text-[#6C7CFF]'
                        }
                      >
                        {t.txType}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 font-mono font-semibold">
                      {t.symbol ? (
                        <Link
                          to={`/stocks/${t.symbol}`}
                          className="text-[#4F5FEF] dark:text-[#6C7CFF] hover:underline"
                        >
                          {t.symbol}
                        </Link>
                      ) : (
                        'KAS RDN'
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                      {isCashOnly ? '—' : t.units.toLocaleString('id-ID')}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">{formatIDR(t.price)}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[#475569] dark:text-[#8C95AA]">
                      {formatIDR(t.feeAmount + t.taxAmount)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums font-medium">{formatIDR(total)}</td>
                    <td className="px-3 py-2.5 text-[#475569] dark:text-[#8C95AA] max-w-[200px] truncate">{t.notes ?? '—'}</td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => handleDelete(t.id)}
                        aria-label={`Hapus transaksi ${t.txType} ${t.symbol ?? ''} tanggal ${t.txDate.slice(0, 10)}`}
                        className="p-1 text-[#475569] dark:text-[#8C95AA] hover:text-[#D63C49] dark:hover:text-[#F05A66] transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>

      <TransactionModal open={txModalOpen} onClose={() => setTxModalOpen(false)} defaultType={defaultTxType} />
    </div>
  );
}
