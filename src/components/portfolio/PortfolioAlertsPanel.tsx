import React, { useState, useMemo, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  Bell,
  TrendingDown,
  TrendingUp,
  Plus,
  Trash2,
  Check,
  CheckCheck,
  RefreshCw,
  Pause,
  Play,
  RotateCcw,
  AlertCircle,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useTerminal, type PortfolioRecord } from '../../context/TerminalContext.tsx';
import { Panel, SectionHeader, EmptyState, SegmentedControl } from '../ui/TerminalPrimitives.tsx';
import { NominalInput } from '../ui/NominalInput.tsx';
import { formatIDR, formatPct } from '../../lib/finance.ts';
import {
  computeRuleProximity,
  type AlertRuleDirection,
  type AlertRuleMetric,
  type HoldingAlertSnapshot,
} from '../../lib/portfolioAlerts.ts';

interface PortfolioAlertsPanelProps {
  portfolio: PortfolioRecord;
  preselectedSymbol?: { symbol: string; seq: number } | string | null;
  sectionRef?: React.RefObject<HTMLDivElement | null>;
}

function formatRuleTimestamp(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function PortfolioAlertsPanel({
  portfolio,
  preselectedSymbol,
  sectionRef,
}: PortfolioAlertsPanelProps) {
  const {
    stocks,
    portfolioAlertRules,
    portfolioNotifications,
    realtimeConnected,
    createPortfolioAlertRule,
    updatePortfolioAlertRule,
    deletePortfolioAlertRule,
    evaluatePortfolioAlertsNow,
    markNotificationRead,
    markAllNotificationsRead,
    deletePortfolioNotification,
  } = useTerminal();

  const activeHoldings = useMemo(
    () => portfolio.summary.holdings.filter((h) => h.units > 0),
    [portfolio.summary.holdings]
  );

  const holdingOptions = useMemo(() => {
    if (activeHoldings.length > 0) {
      return activeHoldings.map((h) => ({
        symbol: h.symbol,
        name: h.assetName,
        marketPrice: h.marketPrice,
        avgCost: h.avgCost,
        unrealizedPnlPct: h.unrealizedPnlPct,
        isHeld: true,
      }));
    }
    return stocks.slice(0, 12).map((s) => ({
      symbol: s.symbol,
      name: s.name,
      marketPrice: s.close,
      avgCost: s.close,
      unrealizedPnlPct: 0,
      isHeld: false,
    }));
  }, [activeHoldings, stocks]);

  const [symbol, setSymbol] = useState<string>(() => holdingOptions[0]?.symbol ?? 'BBCA');
  const [direction, setDirection] = useState<AlertRuleDirection>('DROP_BELOW');
  const [metric, setMetric] = useState<AlertRuleMetric>('PRICE');
  const [thresholdInput, setThresholdInput] = useState<string>('');
  const [noteInput, setNoteInput] = useState<string>('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [evaluating, setEvaluating] = useState(false);
  const [notifFilter, setNotifFilter] = useState<'ALL' | 'UNREAD'>('ALL');

  useEffect(() => {
    const nextSym = typeof preselectedSymbol === 'string' ? preselectedSymbol : preselectedSymbol?.symbol;
    if (nextSym) {
      setSymbol(nextSym.toUpperCase());
      setFormError(null);
    }
  }, [preselectedSymbol]);

  useEffect(() => {
    if (holdingOptions.length > 0 && !holdingOptions.some((o) => o.symbol === symbol)) {
      setSymbol(holdingOptions[0].symbol);
    }
  }, [holdingOptions, symbol]);

  const selectedHolding = useMemo(
    () => holdingOptions.find((h) => h.symbol === symbol) ?? holdingOptions[0] ?? null,
    [holdingOptions, symbol]
  );

  const holdingMap = useMemo(() => {
    const map = new Map<string, HoldingAlertSnapshot>();
    for (const h of activeHoldings) {
      map.set(h.symbol.toUpperCase(), {
        symbol: h.symbol,
        assetName: h.assetName,
        units: h.units,
        avgCost: h.avgCost,
        marketPrice: h.marketPrice,
        unrealizedPnl: h.unrealizedPnl,
        unrealizedPnlPct: h.unrealizedPnlPct,
      });
    }
    return map;
  }, [activeHoldings]);

  const portRules = useMemo(
    () => portfolioAlertRules.filter((r) => r.portfolioId === portfolio.id),
    [portfolioAlertRules, portfolio.id]
  );

  const portNotifications = useMemo(
    () => portfolioNotifications.filter((n) => n.portfolioId === portfolio.id),
    [portfolioNotifications, portfolio.id]
  );

  const unreadCount = useMemo(
    () => portNotifications.filter((n) => !n.isRead).length,
    [portNotifications]
  );

  const filteredNotifications = useMemo(
    () => (notifFilter === 'UNREAD' ? portNotifications.filter((n) => !n.isRead) : portNotifications),
    [portNotifications, notifFilter]
  );

  const applyPreset = (pctOffset: number) => {
    setFormError(null);
    if (metric === 'PNL_PCT') {
      setThresholdInput(String(pctOffset));
      return;
    }
    const basePx = selectedHolding?.marketPrice ?? selectedHolding?.avgCost ?? 0;
    if (basePx > 0) {
      const target = Math.max(50, Math.round(basePx * (1 + pctOffset / 100)));
      setThresholdInput(String(target));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!symbol) {
      setFormError('Pilih emiten saham terlebih dahulu.');
      return;
    }
    const val = Number(thresholdInput);
    if (!thresholdInput.trim() || !Number.isFinite(val)) {
      setFormError('Masukkan nilai ambang batas atau target profit yang valid.');
      return;
    }
    if (metric === 'PRICE' && val <= 0) {
      setFormError('Ambang batas harga (IDR) harus lebih besar dari 0.');
      return;
    }
    if (metric === 'PNL_PCT' && (val < -99.9 || val > 10000)) {
      setFormError('Persentase P/L harus berada antara -99.9% hingga +10000%.');
      return;
    }

    setFormError(null);
    setSubmitting(true);
    try {
      await createPortfolioAlertRule({
        portfolioId: portfolio.id,
        symbol,
        direction,
        metric,
        thresholdValue: val,
        cooldownMinutes: 60,
        note: noteInput.trim() || undefined,
      });
      setThresholdInput('');
      setNoteInput('');
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Gagal menyimpan aturan alert.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleEvaluateNow = async () => {
    setEvaluating(true);
    try {
      await evaluatePortfolioAlertsNow(portfolio.id);
    } finally {
      setEvaluating(false);
    }
  };

  const activeRuleCount = portRules.filter((r) => r.isActive).length;

  return (
    <div ref={sectionRef} data-testid="portfolio-alerts-panel">
      <Panel>
        <SectionHeader
          title="Smart Alert — Pengingat Harga & Target Profit Real-Time"
          meta={[
            portfolio.name,
            `${activeRuleCount} Aturan Aktif`,
            `${unreadCount} Belum Dibaca`,
            realtimeConnected ? 'WebSocket Real-Time Terhubung' : 'Menghubungkan WebSocket...',
          ]}
          actions={
            <div className="flex items-center gap-2">
              <span
                className={`hidden sm:inline-flex items-center gap-1 text-[11px] font-medium whitespace-nowrap ${
                  realtimeConnected ? 'text-[#0D946C] dark:text-[#1FD195]' : 'text-[#D97706] dark:text-[#E5A93B]'
                }`}
                data-testid="ws-realtime-status"
              >
                {realtimeConnected ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
                <span>{realtimeConnected ? 'Live Stream' : 'Reconnecting'}</span>
              </span>
              <button
                type="button"
                onClick={handleEvaluateNow}
                disabled={evaluating || portRules.length === 0}
                className="wt-btn-secondary !h-7 !px-2.5"
              >
                <RefreshCw className={`w-3 h-3 ${evaluating ? 'animate-spin' : ''}`} />
                <span>Evaluasi Sekarang</span>
              </button>
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={() => markAllNotificationsRead(portfolio.id)}
                  className="wt-btn-primary !h-7 !px-2.5"
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                  <span>Tandai Semua Dibaca</span>
                </button>
              )}
            </div>
          }
        />

        {/* Rule Creation Form */}
        <form
          onSubmit={handleSubmit}
          className="p-4 border-b border-[#E2E7F0] dark:border-[#232A3B] bg-[#F1F4F9]/70 dark:bg-[#0B0D13]/45 space-y-3 text-xs"
        >
          {formError && (
            <div
              role="alert"
              className="flex items-center gap-2 p-2.5 rounded-md border border-[#D63C49]/50 dark:border-[#F05A66]/50 bg-[#F05A66]/10 text-[#D63C49] dark:text-[#F05A66]"
            >
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-medium text-[#0F172A] dark:text-[#F1F5F9] flex items-center gap-1.5">
              <Bell className="w-3.5 h-3.5 text-[#4F5FEF] dark:text-[#6C7CFF]" />
              <span>Tambah Aturan Ambang Penurunan atau Target Profit</span>
            </div>
            {selectedHolding && (
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono tabular-nums text-[#475569] dark:text-[#8C95AA]">
                <span>
                  Harga {selectedHolding.symbol}:{' '}
                  <strong className="text-[#0F172A] dark:text-[#F1F5F9]">
                    {formatIDR(selectedHolding.marketPrice)}
                  </strong>
                </span>
                {selectedHolding.isHeld && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>Avg Cost: {formatIDR(selectedHolding.avgCost)}</span>
                    <span aria-hidden="true">·</span>
                    <span
                      className={
                        (selectedHolding.unrealizedPnlPct ?? 0) >= 0 ? 'text-[#0D946C] dark:text-[#1FD195]' : 'text-[#D63C49] dark:text-[#F05A66]'
                      }
                    >
                      P/L: {formatPct(selectedHolding.unrealizedPnlPct)}
                    </span>
                  </>
                )}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
            {/* Holding selector */}
            <div className="lg:col-span-2">
              <label htmlFor="pa-symbol" className="block font-medium mb-1">
                Saham Holding
              </label>
              <select
                id="pa-symbol"
                value={symbol}
                onChange={(e) => setSymbol(e.target.value)}
                className="wt-select w-full !h-9"
              >
                {holdingOptions.map((h) => (
                  <option key={h.symbol} value={h.symbol}>
                    {h.symbol} {h.isHeld ? `(${formatIDR(h.marketPrice)})` : ''}
                  </option>
                ))}
              </select>
            </div>

            {/* Direction segmented control */}
            <div className="lg:col-span-3">
              <span className="block font-medium mb-1">Kondisi Pemicu</span>
              <div className="grid grid-cols-2 p-0.5 rounded-md bg-white dark:bg-[#141824] border border-[#E2E7F0] dark:border-[#232A3B] gap-0.5" role="group" aria-label="Kondisi Pemicu">
                <button
                  type="button"
                  aria-pressed={direction === 'DROP_BELOW'}
                  onClick={() => {
                    setDirection('DROP_BELOW');
                    setFormError(null);
                  }}
                  className={`h-8 px-2 rounded text-[11px] font-medium flex items-center justify-center gap-1 whitespace-nowrap transition-colors duration-150 ${
                    direction === 'DROP_BELOW'
                      ? 'bg-[#D63C49] dark:bg-[#F05A66] text-white'
                      : 'text-[#475569] dark:text-[#8C95AA] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]'
                  }`}
                >
                  <TrendingDown className="w-3 h-3 shrink-0" />
                  <span>Turun di Bawah</span>
                </button>
                <button
                  type="button"
                  aria-pressed={direction === 'TARGET_PROFIT_ABOVE'}
                  onClick={() => {
                    setDirection('TARGET_PROFIT_ABOVE');
                    setFormError(null);
                  }}
                  className={`h-8 px-2 rounded text-[11px] font-medium flex items-center justify-center gap-1 whitespace-nowrap transition-colors duration-150 ${
                    direction === 'TARGET_PROFIT_ABOVE'
                      ? 'bg-[#0D946C] dark:bg-[#1FD195] text-white'
                      : 'text-[#475569] dark:text-[#8C95AA] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]'
                  }`}
                >
                  <TrendingUp className="w-3 h-3 shrink-0" />
                  <span>Target Profit</span>
                </button>
              </div>
            </div>

            {/* Metric segmented control */}
            <div className="lg:col-span-2">
              <span className="block font-medium mb-1">Metrik</span>
              <div className="grid grid-cols-2 p-0.5 rounded-md bg-white dark:bg-[#141824] border border-[#E2E7F0] dark:border-[#232A3B] gap-0.5" role="group" aria-label="Metrik Alert">
                <button
                  type="button"
                  aria-pressed={metric === 'PRICE'}
                  onClick={() => {
                    setMetric('PRICE');
                    setThresholdInput('');
                    setFormError(null);
                  }}
                  className={`h-8 px-2 rounded text-[11px] font-medium whitespace-nowrap transition-colors duration-150 ${
                    metric === 'PRICE'
                      ? 'bg-[#4F5FEF] dark:bg-[#6C7CFF] text-white'
                      : 'text-[#475569] dark:text-[#8C95AA] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]'
                  }`}
                >
                  Harga (IDR)
                </button>
                <button
                  type="button"
                  aria-pressed={metric === 'PNL_PCT'}
                  onClick={() => {
                    setMetric('PNL_PCT');
                    setThresholdInput('');
                    setFormError(null);
                  }}
                  className={`h-8 px-2 rounded text-[11px] font-medium whitespace-nowrap transition-colors duration-150 ${
                    metric === 'PNL_PCT'
                      ? 'bg-[#4F5FEF] dark:bg-[#6C7CFF] text-white'
                      : 'text-[#475569] dark:text-[#8C95AA] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]'
                  }`}
                >
                  P/L (%)
                </button>
              </div>
            </div>

            {/* Threshold Input */}
            <div className="lg:col-span-2">
              <label htmlFor="pa-threshold" className="block font-medium mb-1">
                {metric === 'PRICE' ? 'Ambang Harga (Rp)' : 'Ambang P/L (%)'}
              </label>
              <NominalInput
                id="pa-threshold"
                allowDecimal={metric === 'PNL_PCT'}
                allowNegative={metric === 'PNL_PCT'}
                value={thresholdInput}
                onValueChange={(_, raw) => {
                  setThresholdInput(raw);
                  if (formError) setFormError(null);
                }}
                placeholder={
                  metric === 'PRICE'
                    ? direction === 'DROP_BELOW'
                      ? 'mis. 8.800'
                      : 'mis. 11.000'
                    : direction === 'DROP_BELOW'
                      ? 'mis. -8'
                      : 'mis. 15'
                }
                className="wt-input w-full !h-9 font-mono tabular-nums"
              />
            </div>

            {/* Note + Submit */}
            <div className="lg:col-span-3 flex gap-2 items-end">
              <div className="flex-1 min-w-0">
                <label htmlFor="pa-note" className="block font-medium mb-1">
                  Catatan (Opsional)
                </label>
                <input
                  id="pa-note"
                  type="text"
                  maxLength={120}
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  placeholder="Rencana eksekusi..."
                  className="wt-input w-full !h-9"
                />
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="wt-btn-primary !h-9 !px-3.5"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{submitting ? 'Menyimpan...' : 'Pasang Alert'}</span>
              </button>
            </div>
          </div>

          {/* Preset shortcuts */}
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#475569] dark:text-[#8C95AA]">
            <span>Preset cepat:</span>
            {direction === 'DROP_BELOW' ? (
              <>
                <button
                  type="button"
                  onClick={() => applyPreset(-5)}
                  className="wt-btn-secondary !h-6 !px-2 font-mono text-[11px]"
                >
                  -5%
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset(-10)}
                  className="wt-btn-secondary !h-6 !px-2 font-mono text-[11px]"
                >
                  -10%
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset(-15)}
                  className="wt-btn-secondary !h-6 !px-2 font-mono text-[11px]"
                >
                  -15%
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => applyPreset(10)}
                  className="wt-btn-secondary !h-6 !px-2 font-mono text-[11px]"
                >
                  +10%
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset(20)}
                  className="wt-btn-secondary !h-6 !px-2 font-mono text-[11px]"
                >
                  +20%
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset(30)}
                  className="wt-btn-secondary !h-6 !px-2 font-mono text-[11px]"
                >
                  +30%
                </button>
              </>
            )}
          </div>
        </form>

        {/* Split Body: Left Rules Table + Right Live Notification Feed */}
        <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[#E2E7F0] dark:divide-[#232A3B]">
          {/* Active Alert Rules */}
          <div className="lg:col-span-7 min-w-0">
            <div className="px-4 py-2.5 border-b border-[#E2E7F0] dark:border-[#232A3B] flex items-center justify-between text-xs">
              <span className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                Aturan Ambang Batas Holding ({portRules.length})
              </span>
              <span className="text-[11px] text-[#475569] dark:text-[#8C95AA]">
                Dievaluasi otomatis saat harga BEI diperbarui
              </span>
            </div>

            {portRules.length === 0 ? (
              <EmptyState
                title="Belum Ada Aturan Alert Portofolio"
                description="Tetapkan batas penurunan harga atau target profit pada kepemilikan saham Anda di formulir atas."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="wt-table-head">
                      <th className="text-left px-3 py-2 font-medium whitespace-nowrap">Emiten</th>
                      <th className="text-left px-2.5 py-2 font-medium whitespace-nowrap">Kondisi</th>
                      <th className="text-right px-2.5 py-2 font-medium whitespace-nowrap">Ambang</th>
                      <th className="text-right px-2.5 py-2 font-medium whitespace-nowrap">Saat Ini</th>
                      <th className="text-left px-2.5 py-2 font-medium whitespace-nowrap">Status</th>
                      <th className="text-right px-3 py-2 font-medium whitespace-nowrap">Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {portRules.map((rule) => {
                      const holding = holdingMap.get(rule.symbol.toUpperCase());
                      const prox = computeRuleProximity(rule, holding);
                      const isDrop = rule.direction === 'DROP_BELOW';
                      return (
                        <tr
                          key={rule.id}
                          className="wt-table-row"
                        >
                          <td className="px-3 py-2.5">
                            <Link
                              to={`/stocks/${rule.symbol}`}
                              className="font-mono font-semibold text-[#4F5FEF] dark:text-[#6C7CFF] hover:underline"
                            >
                              {rule.symbol}
                            </Link>
                            {rule.note && (
                              <div className="text-[11px] text-[#475569] dark:text-[#8C95AA] truncate max-w-[130px]">
                                {rule.note}
                              </div>
                            )}
                          </td>
                          <td className="px-2.5 py-2.5 whitespace-nowrap">
                            <span className={isDrop ? 'text-[#D63C49] dark:text-[#F05A66] font-medium' : 'text-[#0D946C] dark:text-[#1FD195] font-medium'}>
                              {isDrop ? 'Turun ≤' : 'Profit ≥'}
                            </span>
                            <span className="text-[#475569] dark:text-[#8C95AA]">
                              {' '}· {rule.metric === 'PRICE' ? 'Harga' : 'P/L %'}
                            </span>
                          </td>
                          <td className="px-2.5 py-2.5 text-right font-mono tabular-nums font-medium whitespace-nowrap">
                            {rule.metric === 'PRICE'
                              ? formatIDR(rule.thresholdValue)
                              : formatPct(rule.thresholdValue)}
                          </td>
                          <td className="px-2.5 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                            <div>
                              {prox.currentValue !== null
                                ? rule.metric === 'PRICE'
                                  ? formatIDR(prox.currentValue)
                                  : formatPct(prox.currentValue)
                                : '—'}
                            </div>
                            {prox.deltaPct !== null && (
                              <div className="text-[10px] text-[#475569] dark:text-[#8C95AA]">
                                {prox.isConditionMet
                                  ? 'Ambang tercapai'
                                  : `Jarak ${Math.abs(prox.deltaPct).toFixed(1)}%`}
                              </div>
                            )}
                          </td>
                          <td className="px-2.5 py-2.5 text-[11px] whitespace-nowrap">
                            {!rule.isActive ? (
                              <span className="text-[#475569] dark:text-[#8C95AA]">Dijeda</span>
                            ) : rule.lastTriggeredAt ? (
                              <div>
                                <div className={isDrop ? 'text-[#D63C49] dark:text-[#F05A66] font-semibold' : 'text-[#0D946C] dark:text-[#1FD195] font-semibold'}>
                                  Terpicu
                                </div>
                                <div className="text-[10px] font-mono tabular-nums text-[#475569] dark:text-[#8C95AA]">
                                  {formatRuleTimestamp(rule.lastTriggeredAt)}
                                </div>
                              </div>
                            ) : (
                              <span className="text-[#4F5FEF] dark:text-[#6C7CFF] font-medium">Memantau</span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              {rule.lastTriggeredAt && (
                                <button
                                  type="button"
                                  onClick={() => updatePortfolioAlertRule(rule.id, { resetTrigger: true })}
                                  title="Aktifkan ulang pemicu (reset cooldown)"
                                  aria-label={`Reset pemicu alert ${rule.symbol}`}
                                  className="p-1 rounded text-[#475569] dark:text-[#8C95AA] hover:text-[#4F5FEF] dark:hover:text-[#6C7CFF] transition-colors"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => updatePortfolioAlertRule(rule.id, { isActive: !rule.isActive })}
                                title={rule.isActive ? 'Jeda aturan alert' : 'Aktifkan aturan alert'}
                                aria-label={
                                  rule.isActive
                                    ? `Jeda alert ${rule.symbol}`
                                    : `Aktifkan alert ${rule.symbol}`
                                }
                                className="p-1 rounded text-[#475569] dark:text-[#8C95AA] hover:text-[#0F172A] dark:hover:text-[#F1F5F9] transition-colors"
                              >
                                {rule.isActive ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                              </button>
                              <button
                                type="button"
                                onClick={() => deletePortfolioAlertRule(rule.id)}
                                aria-label={`Hapus aturan alert ${rule.symbol} ${rule.direction}`}
                                className="p-1 rounded text-[#475569] dark:text-[#8C95AA] hover:text-[#D63C49] dark:hover:text-[#F05A66] transition-colors"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Live Notification Feed */}
          <div className="lg:col-span-5 min-w-0 flex flex-col">
            <div className="px-4 py-2 border-b border-[#E2E7F0] dark:border-[#232A3B] flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                Feed Notifikasi Real-Time
              </span>
              <SegmentedControl
                value={notifFilter}
                onChange={setNotifFilter}
                ariaLabel="Filter notifikasi"
                options={[
                  { value: 'ALL', label: `Semua (${portNotifications.length})` },
                  { value: 'UNREAD', label: `Belum Dibaca (${unreadCount})` },
                ]}
              />
            </div>

            {filteredNotifications.length === 0 ? (
              <EmptyState
                title={notifFilter === 'UNREAD' ? 'Tidak Ada Notifikasi Belum Dibaca' : 'Belum Ada Notifikasi Terpicu'}
                description="Notifikasi akan muncul seketika melalui WebSocket saat harga saham melewati ambang penurunan atau menyentuh target profit."
              />
            ) : (
              <div className="divide-y divide-[#E2E7F0]/70 dark:divide-[#232A3B]/70 max-h-[380px] overflow-y-auto">
                {filteredNotifications.map((notif) => {
                  const isPositive = notif.severity === 'positive';
                  return (
                    <div
                      key={notif.id}
                      className={`px-4 py-3 text-xs transition-colors ${
                        notif.isRead ? 'opacity-80' : 'bg-[#4F5FEF]/[0.04] dark:bg-[#6C7CFF]/[0.08]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                            <span
                              className={`font-semibold ${
                                isPositive ? 'text-[#0D946C] dark:text-[#1FD195]' : 'text-[#D63C49] dark:text-[#F05A66]'
                              }`}
                            >
                              {isPositive ? 'Target Profit Tercapai' : 'Peringatan Penurunan'}
                            </span>
                            <span aria-hidden="true" className="text-[#475569] dark:text-[#8C95AA]">·</span>
                            <span className="font-mono tabular-nums text-[#475569] dark:text-[#8C95AA]">
                              {formatRuleTimestamp(notif.triggeredAt)}
                            </span>
                            {!notif.isRead && (
                              <>
                                <span aria-hidden="true" className="text-[#475569] dark:text-[#8C95AA]">·</span>
                                <span className="font-semibold text-[#4F5FEF] dark:text-[#6C7CFF]">Baru</span>
                              </>
                            )}
                          </div>
                          <div className="font-semibold text-[#0F172A] dark:text-[#F1F5F9] mt-1">
                            {notif.title}
                          </div>
                          <p className="text-[#475569] dark:text-[#8C95AA] mt-0.5 leading-relaxed">
                            {notif.message}
                          </p>
                          <div className="mt-1.5 flex flex-wrap items-center gap-2 font-mono tabular-nums text-[11px] text-[#475569] dark:text-[#8C95AA]">
                            <span>Harga Pantau: {formatIDR(notif.observedPrice)}</span>
                            {notif.observedPnlPct !== null && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>P/L: {formatPct(notif.observedPnlPct)}</span>
                              </>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          {!notif.isRead && (
                            <button
                              type="button"
                              onClick={() => markNotificationRead(notif.id)}
                              title="Tandai sudah dibaca"
                              aria-label={`Tandai dibaca notifikasi ${notif.symbol}`}
                              className="p-1 rounded text-[#4F5FEF] dark:text-[#6C7CFF] hover:bg-[#6C7CFF]/10 transition-colors"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => deletePortfolioNotification(notif.id)}
                            title="Hapus notifikasi"
                            aria-label={`Hapus notifikasi ${notif.symbol}`}
                            className="p-1 rounded text-[#475569] dark:text-[#8C95AA] hover:text-[#D63C49] dark:hover:text-[#F05A66] transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </Panel>
    </div>
  );
}
