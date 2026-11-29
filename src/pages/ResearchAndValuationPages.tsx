import React, { useState, useEffect, useMemo } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { Sparkles, AlertTriangle } from 'lucide-react';
import { useTerminal } from '../context/TerminalContext.tsx';
import { fetchJson } from '../lib/apiClient.ts';
import {
  Panel,
  SectionHeader,
  PageHeader,
  MetricStrip,
  SegmentedControl,
  TableSkeleton,
} from '../components/ui/TerminalPrimitives.tsx';
import { formatIDR, formatCompactIDR, formatPct, calculateDCF, calculateDDM } from '../lib/finance.ts';
import { calculateExtendedValuationSuite } from '../lib/quantExpansion.ts';
import {
  QualityChecklistPanel,
  MultiPerspectivePanel,
  FinancialCopilotPanel,
} from '../components/research/ResearchCommandPanels.tsx';

// 1. /valuation — DCF, Bull/Base/Bear, 2D Sensitivity Matrix, DDM & Peer Comparison
export function ValuationPage() {
  const [searchParams] = useSearchParams();
  const { stocks } = useTerminal();
  const initialSym = (searchParams.get('symbol') || 'BBCA').toUpperCase();

  const [symbol, setSymbol] = useState(initialSym);
  const [growth5yPct, setGrowth5yPct] = useState(9);
  const [terminalGrowthPct, setTerminalGrowthPct] = useState(4);
  const [waccPct, setWaccPct] = useState(10.5);
  const [ddmGrowthPct, setDdmGrowthPct] = useState(5.5);
  const [ddmKePct, setDdmKePct] = useState(11);

  const [detail, setDetail] = useState<{
    asset: { symbol: string; name: string; sectorName: string; sharesOutstanding: number | null };
    statements: Array<{ statementType: string; fiscalYear: number; items: Array<{ lineCode: string; amount: number }> }>;
    ratios: Array<{
      fiscalYear: number;
      per: number | null;
      pbv: number | null;
      roePct: number | null;
      revenueGrowthPct?: number | null;
      freeCashFlow: number | null;
      eps: number | null;
      bvps: number | null;
    }>;
    dividends: Array<{ dps: number; fiscalYear: number }>;
    prices: Array<{ close: number; date: string }>;
  } | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    fetchJson<typeof detail>(`/api/market/stocks/${encodeURIComponent(symbol)}`)
      .then((d) => setDetail(d))
      .catch(() => setDetail(null))
      .finally(() => setLoading(false));
  }, [symbol]);

  const stockMeta = stocks.find((s) => s.symbol === symbol);
  const close = detail?.prices?.[detail.prices.length - 1]?.close ?? stockMeta?.close ?? 0;
  const latestRatio = detail?.ratios?.[detail.ratios.length - 1];
  const latestBs = detail?.statements
    ?.filter((s) => s.statementType === 'BALANCE_SHEET')
    .sort((a, b) => b.fiscalYear - a.fiscalYear)[0];
  const cash = latestBs?.items.find((i) => i.lineCode === 'CASH')?.amount ?? 0;
  const debt = latestBs?.items.find((i) => i.lineCode === 'TOTAL_DEBT')?.amount ?? 0;
  const netDebt = debt - cash;
  const latestFcf = latestRatio?.freeCashFlow ?? null;
  const shares = detail?.asset?.sharesOutstanding ?? stockMeta?.sharesOutstanding ?? null;

  const baseDcf = useMemo(
    () =>
      calculateDCF({
        freeCashFlow: latestFcf,
        sharesOutstanding: shares,
        netDebt,
        growthRate5Y: growth5yPct / 100,
        terminalGrowthRate: terminalGrowthPct / 100,
        wacc: waccPct / 100,
        currentPrice: close,
      }),
    [latestFcf, shares, netDebt, growth5yPct, terminalGrowthPct, waccPct, close]
  );

  const bullDcf = useMemo(
    () =>
      calculateDCF({
        freeCashFlow: latestFcf,
        sharesOutstanding: shares,
        netDebt,
        growthRate5Y: (growth5yPct + 3) / 100,
        terminalGrowthRate: (terminalGrowthPct + 0.5) / 100,
        wacc: Math.max(waccPct - 1, terminalGrowthPct + 1) / 100,
        currentPrice: close,
      }),
    [latestFcf, shares, netDebt, growth5yPct, terminalGrowthPct, waccPct, close]
  );

  const bearDcf = useMemo(
    () =>
      calculateDCF({
        freeCashFlow: latestFcf,
        sharesOutstanding: shares,
        netDebt,
        growthRate5Y: Math.max(0, growth5yPct - 3) / 100,
        terminalGrowthRate: Math.max(2, terminalGrowthPct - 0.5) / 100,
        wacc: (waccPct + 1.5) / 100,
        currentPrice: close,
      }),
    [latestFcf, shares, netDebt, growth5yPct, terminalGrowthPct, waccPct, close]
  );

  const waccGrid = [waccPct - 1.5, waccPct - 0.75, waccPct, waccPct + 0.75, waccPct + 1.5];
  const tgGrid = [terminalGrowthPct - 1, terminalGrowthPct - 0.5, terminalGrowthPct, terminalGrowthPct + 0.5, terminalGrowthPct + 1];

  const latestDps = detail?.dividends?.[0]?.dps ?? null;
  const ddm = calculateDDM(latestDps, ddmGrowthPct / 100, ddmKePct / 100, close);

  const peers = useMemo(() => {
    const sec = detail?.asset?.sectorName ?? stockMeta?.sectorName;
    return stocks.filter((s) => s.sectorName === sec).slice(0, 6);
  }, [stocks, detail, stockMeta]);

  const extendedSuite = useMemo(() => {
    const latestIs = detail?.statements
      ?.filter((s) => s.statementType === 'INCOME_STATEMENT')
      .sort((a, b) => b.fiscalYear - a.fiscalYear)[0];
    const latestCf = detail?.statements
      ?.filter((s) => s.statementType === 'CASH_FLOW')
      .sort((a, b) => b.fiscalYear - a.fiscalYear)[0];

    const findLine = (stmt: typeof latestIs, codes: string[]) => {
      if (!stmt) return null;
      for (const c of codes) {
        const hit = stmt.items.find((i) => i.lineCode === c);
        if (hit) return hit.amount;
      }
      return null;
    };

    const netIncome = findLine(latestIs, ['NET_INCOME', 'PROFIT_FOR_YEAR']);
    const operatingCashFlow = findLine(latestCf, ['OCF', 'OPERATING_CASH_FLOW']);
    const capex = findLine(latestCf, ['CAPEX', 'CAPITAL_EXPENDITURE']);
    const totalEquity = findLine(latestBs, ['TOTAL_EQUITY', 'EQUITY']);

    return calculateExtendedValuationSuite({
      symbol,
      sectorName: detail?.asset?.sectorName ?? stockMeta?.sectorName ?? 'Lainnya',
      currentPrice: close,
      sharesOutstanding: shares,
      netDebt,
      freeCashFlow: latestFcf,
      netIncome,
      operatingCashFlow,
      capex,
      totalEquity,
      eps: latestRatio?.eps ?? stockMeta?.ratios?.eps ?? null,
      bvps: latestRatio?.bvps ?? stockMeta?.ratios?.bvps ?? null,
      roePct: latestRatio?.roePct ?? stockMeta?.ratios?.roePct ?? null,
      historicalRevGrowthPct: latestRatio?.revenueGrowthPct ?? stockMeta?.ratios?.revenueGrowthPct ?? null,
      waccPct,
      costOfEquityPct: ddmKePct,
      terminalGrowthPct,
    });
  }, [detail, latestBs, stockMeta, symbol, close, shares, netDebt, latestFcf, latestRatio, waccPct, ddmKePct, terminalGrowthPct]);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Fair Value Lab — Cek Apakah Saham Masih Murah"
        subtitle="Hitung perkiraan harga wajar saham lewat simulasi cashflow (DCF), dividen, dan perbandingan dengan kompetitor sejenis."
        actions={
          <div className="flex items-center gap-2 text-xs">
            <label htmlFor="val-symbol" className="font-medium text-[#475569] dark:text-[#8C95AA]">
              Emiten:
            </label>
            <select
              id="val-symbol"
              value={symbol}
              onChange={(e) => setSymbol(e.target.value)}
              className="wt-select"
            >
              {stocks.map((s) => (
                <option key={s.symbol} value={s.symbol}>
                  {s.symbol} — {s.name}
                </option>
              ))}
            </select>
          </div>
        }
      />

      {loading ? (
        <TableSkeleton rows={6} cols={4} />
      ) : (
        <>
          <MetricStrip
            columns={4}
            items={[
              {
                label: 'Harga Pasar Terkini',
                value: formatIDR(close),
                subValue: detail?.asset?.name,
              },
              {
                label: 'Nilai Intrinsik DCF (Base)',
                value: baseDcf.status === 'VALID' ? formatIDR(baseDcf.intrinsicValuePerShare) : 'Data Tidak Cukup',
                tone:
                  baseDcf.marginOfSafetyPct !== null
                    ? baseDcf.marginOfSafetyPct >= 0
                      ? 'positive'
                      : 'negative'
                    : 'warning',
                subValue:
                  baseDcf.status === 'VALID'
                    ? `Margin of Safety: ${formatPct(baseDcf.marginOfSafetyPct)}`
                    : 'DCF tidak valid untuk FCF <= 0',
              },
              {
                label: 'Nilai Wajar DDM',
                value: ddm.status === 'VALID' ? formatIDR(ddm.fairValue) : '—',
                subValue: ddm.status === 'VALID' ? `Upside: ${formatPct(ddm.upsidePct)}` : ddm.reason,
              },
              {
                label: 'FCF Tahunan Terakhir & Net Debt',
                value: formatCompactIDR(latestFcf),
                subValue: `Net Debt: ${formatCompactIDR(netDebt)}`,
              },
            ]}
          />

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* Parameter Inputs */}
            <Panel>
              <SectionHeader title="Asumsi Parameter Valuasi" />
              <div className="p-4 space-y-3 text-xs">
                <div>
                  <label htmlFor="val-g5" className="flex justify-between font-medium mb-1">
                    <span>Pertumbuhan FCF 5 Tahun (%)</span>
                    <span className="font-mono tabular-nums">{growth5yPct.toFixed(1)}%</span>
                  </label>
                  <input
                    id="val-g5"
                    type="range"
                    min="0"
                    max="25"
                    step="0.5"
                    value={growth5yPct}
                    onChange={(e) => setGrowth5yPct(Number(e.target.value))}
                    className="w-full accent-[#4F5FEF] dark:accent-[#6C7CFF]"
                  />
                </div>
                <div>
                  <label htmlFor="val-wacc" className="flex justify-between font-medium mb-1">
                    <span>WACC / Discount Rate (%)</span>
                    <span className="font-mono tabular-nums">{waccPct.toFixed(1)}%</span>
                  </label>
                  <input
                    id="val-wacc"
                    type="range"
                    min="7"
                    max="18"
                    step="0.5"
                    value={waccPct}
                    onChange={(e) => setWaccPct(Number(e.target.value))}
                    className="w-full accent-[#4F5FEF] dark:accent-[#6C7CFF]"
                  />
                </div>
                <div>
                  <label htmlFor="val-tg" className="flex justify-between font-medium mb-1">
                    <span>Terminal Growth Rate (%)</span>
                    <span className="font-mono tabular-nums">{terminalGrowthPct.toFixed(1)}%</span>
                  </label>
                  <input
                    id="val-tg"
                    type="range"
                    min="1"
                    max="6"
                    step="0.5"
                    value={terminalGrowthPct}
                    onChange={(e) => setTerminalGrowthPct(Number(e.target.value))}
                    className="w-full accent-[#4F5FEF] dark:accent-[#6C7CFF]"
                  />
                </div>

                <div className="pt-3 border-t border-[#E2E7F0] dark:border-[#232A3B] space-y-2">
                  <div className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">Asumsi Dividend Discount Model</div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label htmlFor="ddm-ke" className="block text-[11px] text-[#475569] dark:text-[#8C95AA] mb-1">
                        Cost of Equity (%)
                      </label>
                      <input
                        id="ddm-ke"
                        type="number"
                        step="0.5"
                        value={ddmKePct}
                        onChange={(e) => setDdmKePct(Number(e.target.value))}
                        className="wt-input w-full font-mono"
                      />
                    </div>
                    <div>
                      <label htmlFor="ddm-g" className="block text-[11px] text-[#475569] dark:text-[#8C95AA] mb-1">
                        Div. Growth (%)
                      </label>
                      <input
                        id="ddm-g"
                        type="number"
                        step="0.5"
                        value={ddmGrowthPct}
                        onChange={(e) => setDdmGrowthPct(Number(e.target.value))}
                        className="wt-input w-full font-mono"
                      />
                    </div>
                  </div>
                </div>
              </div>
            </Panel>

            {/* Scenarios + Sensitivity Matrix */}
            <Panel className="lg:col-span-2">
              <SectionHeader title="Skenario Bull / Base / Bear & Matriks Sensitivitas DCF" />
              <div className="p-4 space-y-4 text-xs">
                {baseDcf.status === 'INSUFFICIENT_DATA' ? (
                  <div className="p-3.5 rounded-md border border-[#D97706]/40 dark:border-[#E5A93B]/40 bg-[#D97706]/8 dark:bg-[#E5A93B]/10 flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 text-[#D97706] dark:text-[#E5A93B] shrink-0 mt-0.5" />
                    <div>
                      <div className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">Model DCF Tidak Dapat Dihitung</div>
                      <p className="mt-1 text-[#475569] dark:text-[#8C95AA]">{baseDcf.reason}</p>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-3 rounded-md border border-[#E2E7F0] dark:border-[#232A3B] bg-[#F1F4F9] dark:bg-[#0B0D13] divide-y sm:divide-y-0 sm:divide-x divide-[#E2E7F0] dark:divide-[#232A3B]">
                      {[
                        { label: 'Skenario Bear', res: bearDcf, note: `Growth ${Math.max(0, growth5yPct - 3).toFixed(1)}% · WACC ${(waccPct + 1.5).toFixed(1)}%` },
                        { label: 'Skenario Base', res: baseDcf, note: `Growth ${growth5yPct.toFixed(1)}% · WACC ${waccPct.toFixed(1)}%` },
                        { label: 'Skenario Bull', res: bullDcf, note: `Growth ${(growth5yPct + 3).toFixed(1)}% · WACC ${Math.max(waccPct - 1, terminalGrowthPct + 1).toFixed(1)}%` },
                      ].map((sc) => (
                        <div key={sc.label} className="p-3">
                          <div className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">{sc.label}</div>
                          <div className="text-[10px] text-[#475569] dark:text-[#8C95AA] mt-0.5">{sc.note}</div>
                          <div className="font-mono tabular-nums text-base font-bold mt-1.5 text-[#4F5FEF] dark:text-[#6C7CFF]">
                            {formatIDR(sc.res.intrinsicValuePerShare)}
                          </div>
                          <div
                            className={`font-mono tabular-nums text-[11px] mt-0.5 ${
                              (sc.res.marginOfSafetyPct ?? 0) >= 0
                                ? 'text-[#0D946C] dark:text-[#1FD195]'
                                : 'text-[#D63C49] dark:text-[#F05A66]'
                            }`}
                          >
                            MoS: {formatPct(sc.res.marginOfSafetyPct)}
                          </div>
                        </div>
                      ))}
                    </div>

                    <div>
                      <div className="font-semibold text-[#0F172A] dark:text-[#F1F5F9] mb-2">
                        Matriks Sensitivitas Nilai Intrinsik (Baris = WACC, Kolom = Terminal Growth)
                      </div>
                      <div className="overflow-x-auto rounded-md border border-[#E2E7F0] dark:border-[#232A3B]">
                        <table className="w-full text-xs">
                          <thead>
                            <tr className="wt-table-head">
                              <th className="px-3 py-2 text-left font-mono">WACC \ TG</th>
                              {tgGrid.map((tg) => (
                                <th key={tg} className="px-3 py-2 text-right font-mono">{tg.toFixed(1)}%</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {waccGrid.map((w) => (
                              <tr key={w} className="wt-table-row">
                                <td className="px-3 py-2 font-mono font-semibold bg-[#F1F4F9] dark:bg-[#0B0D13]">
                                  {w.toFixed(2)}%
                                </td>
                                {tgGrid.map((tg) => {
                                  const cell = calculateDCF({
                                    freeCashFlow: latestFcf,
                                    sharesOutstanding: shares,
                                    netDebt,
                                    growthRate5Y: growth5yPct / 100,
                                    terminalGrowthRate: tg / 100,
                                    wacc: w / 100,
                                    currentPrice: close,
                                  });
                                  const val = cell.intrinsicValuePerShare;
                                  const isUndervalued = val !== null && val > close;
                                  return (
                                    <td
                                      key={tg}
                                      className={`px-3 py-2 text-right font-mono tabular-nums ${
                                        isUndervalued
                                          ? 'text-[#0D946C] dark:text-[#1FD195]'
                                          : 'text-[#D63C49] dark:text-[#F05A66]'
                                      }`}
                                    >
                                      {formatIDR(val)}
                                    </td>
                                  );
                                })}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </>
                )}
              </div>
            </Panel>
          </div>

          {/* Extended Institutional Valuation Suite: Reverse DCF, Owner Earnings, Residual Income, Graham */}
          <Panel testId="extended-valuation-panel">
            <SectionHeader
              title="Ekspansi Model Valuasi Institusional (Reverse DCF · Owner Earnings · Residual Income · Graham)"
              meta={[`WACC ${waccPct.toFixed(1)}%`, `Cost of Equity ${ddmKePct.toFixed(1)}%`]}
            />
            <div className="p-3 sm:p-4 space-y-3 text-[11px] sm:text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {/* 1. Reverse DCF */}
                <div className="p-3 rounded-md border border-[#E2E7F0] dark:border-[#232A3B] bg-[#F1F4F9]/60 dark:bg-[#0B0D13]/50 space-y-1">
                  <div className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">1. Reverse DCF (Implied Growth)</div>
                  {extendedSuite.reverseDcf.status === 'VALID' ? (
                    <>
                      <div className="font-mono tabular-nums text-base font-bold text-[#4F5FEF] dark:text-[#8D9BFF]">
                        {extendedSuite.reverseDcf.impliedGrowth5yPct?.toFixed(1)}% / thn
                      </div>
                      <div className="text-[10px] font-mono text-[#475569] dark:text-[#8C95AA]">
                        Historis: {extendedSuite.reverseDcf.historicalGrowthPct !== null ? `${extendedSuite.reverseDcf.historicalGrowthPct.toFixed(1)}%` : '—'} · Gap:{' '}
                        {extendedSuite.reverseDcf.expectationGapPct !== null ? `${extendedSuite.reverseDcf.expectationGapPct > 0 ? '+' : ''}${extendedSuite.reverseDcf.expectationGapPct.toFixed(1)}%` : '—'}
                      </div>
                      <p className="text-[10px] text-[#475569] dark:text-[#8C95AA] leading-snug">
                        {extendedSuite.reverseDcf.assessment}
                      </p>
                    </>
                  ) : (
                    <p className="text-[10px] text-[#D97706] dark:text-[#E5A93B]">{extendedSuite.reverseDcf.reason}</p>
                  )}
                </div>

                {/* 2. Owner Earnings */}
                <div className="p-3 rounded-md border border-[#E2E7F0] dark:border-[#232A3B] bg-[#F1F4F9]/60 dark:bg-[#0B0D13]/50 space-y-1">
                  <div className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">2. Buffett Owner Earnings</div>
                  {extendedSuite.ownerEarnings.status === 'VALID' ? (
                    <>
                      <div className="font-mono tabular-nums text-base font-bold text-[#4F5FEF] dark:text-[#8D9BFF]">
                        {formatIDR(extendedSuite.ownerEarnings.fairValueYieldAdjusted)}
                      </div>
                      <div className="text-[10px] font-mono text-[#475569] dark:text-[#8C95AA]">
                        OE/sh: {formatIDR(extendedSuite.ownerEarnings.ownerEarningsPerShare)} · 12x: {formatIDR(extendedSuite.ownerEarnings.impliedValueAt12x)}
                      </div>
                      <div
                        className={`text-[11px] font-mono font-semibold ${
                          (extendedSuite.ownerEarnings.upsidePct ?? 0) >= 0
                            ? 'text-[#0D946C] dark:text-[#1FD195]'
                            : 'text-[#D63C49] dark:text-[#F05A66]'
                        }`}
                      >
                        Upside: {formatPct(extendedSuite.ownerEarnings.upsidePct)}
                      </div>
                    </>
                  ) : (
                    <p className="text-[10px] text-[#475569] dark:text-[#8C95AA]">{extendedSuite.ownerEarnings.reason}</p>
                  )}
                </div>

                {/* 3. Residual Income */}
                <div className="p-3 rounded-md border border-[#E2E7F0] dark:border-[#232A3B] bg-[#F1F4F9]/60 dark:bg-[#0B0D13]/50 space-y-1">
                  <div className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">3. Ohlson Residual Income</div>
                  {extendedSuite.residualIncome.status === 'VALID' ? (
                    <>
                      <div className="font-mono tabular-nums text-base font-bold text-[#4F5FEF] dark:text-[#8D9BFF]">
                        {formatIDR(extendedSuite.residualIncome.fairValuePerShare)}
                      </div>
                      <div className="text-[10px] font-mono text-[#475569] dark:text-[#8C95AA]">
                        BVPS: {formatIDR(extendedSuite.residualIncome.bvps)} · PV RI 5Y: {formatIDR(extendedSuite.residualIncome.pvResidualIncome5y)}
                      </div>
                      <div
                        className={`text-[11px] font-mono font-semibold ${
                          (extendedSuite.residualIncome.upsidePct ?? 0) >= 0
                            ? 'text-[#0D946C] dark:text-[#1FD195]'
                            : 'text-[#D63C49] dark:text-[#F05A66]'
                        }`}
                      >
                        Upside: {formatPct(extendedSuite.residualIncome.upsidePct)}
                      </div>
                    </>
                  ) : (
                    <p className="text-[10px] text-[#475569] dark:text-[#8C95AA]">{extendedSuite.residualIncome.reason}</p>
                  )}
                </div>

                {/* 4. Benjamin Graham & Asset Floor */}
                <div className="p-3 rounded-md border border-[#E2E7F0] dark:border-[#232A3B] bg-[#F1F4F9]/60 dark:bg-[#0B0D13]/50 space-y-1">
                  <div className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">4. Graham &amp; Asset Floor</div>
                  {extendedSuite.grahamFloor.status === 'VALID' ? (
                    <>
                      <div className="font-mono tabular-nums text-base font-bold text-[#4F5FEF] dark:text-[#8D9BFF]">
                        {formatIDR(extendedSuite.grahamFloor.grahamNumber)}
                      </div>
                      <div className="text-[10px] font-mono text-[#475569] dark:text-[#8C95AA]">
                        BVPS: {formatIDR(extendedSuite.grahamFloor.bvps)} · PBV: {extendedSuite.grahamFloor.pbvRatio?.toFixed(2) ?? '—'}x
                      </div>
                      <div className="text-[10px] font-mono text-[#475569] dark:text-[#8C95AA]">
                        Net Cash/sh: {formatIDR(extendedSuite.grahamFloor.netCashPerShare)}
                      </div>
                    </>
                  ) : (
                    <p className="text-[10px] text-[#475569] dark:text-[#8C95AA]">{extendedSuite.grahamFloor.reason}</p>
                  )}
                </div>
              </div>

              {extendedSuite.grahamFloor.bankingCaveat && (
                <div className="p-2.5 rounded border border-[#D97706]/40 bg-[#D97706]/8 text-[10px] sm:text-[11px] text-[#0F172A] dark:text-[#F1F5F9]">
                  <strong>Catatan Sektor Keuangan:</strong> {extendedSuite.grahamFloor.bankingCaveat}
                </div>
              )}
              <div className="text-[10px] text-[#475569] dark:text-[#8C95AA]">
                {extendedSuite.methodologyNote}
              </div>
            </div>
          </Panel>

          {/* Peer Comparison */}
          <Panel>
            <SectionHeader title={`Perbandingan Valuasi Sektor (${detail?.asset?.sectorName ?? 'BEI'})`} />
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="wt-table-head">
                    <th className="text-left px-4 py-2.5 font-medium">Emiten</th>
                    <th className="text-right px-3 py-2.5 font-medium">Harga</th>
                    <th className="text-right px-3 py-2.5 font-medium">PER</th>
                    <th className="text-right px-3 py-2.5 font-medium">PBV</th>
                    <th className="text-right px-3 py-2.5 font-medium">ROE %</th>
                    <th className="text-right px-3 py-2.5 font-medium">DER</th>
                    <th className="text-right px-4 py-2.5 font-medium">Div Yield</th>
                  </tr>
                </thead>
                <tbody>
                  {peers.map((p) => (
                    <tr
                      key={p.symbol}
                      className={`wt-table-row ${
                        p.symbol === symbol ? 'bg-[#4F5FEF]/[0.06] dark:bg-[#6C7CFF]/[0.10]' : ''
                      }`}
                    >
                      <td className="px-4 py-2.5">
                        <Link
                          to={`/stocks/${p.symbol}`}
                          className="font-mono font-semibold text-[#4F5FEF] dark:text-[#6C7CFF] hover:underline"
                        >
                          {p.symbol}
                        </Link>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">{formatIDR(p.close)}</td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">{p.ratios?.per ? `${p.ratios.per.toFixed(1)}x` : '—'}</td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">{p.ratios?.pbv ? `${p.ratios.pbv.toFixed(2)}x` : '—'}</td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">{p.ratios?.roePct ? `${p.ratios.roePct.toFixed(1)}%` : '—'}</td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">{p.ratios?.der !== null && p.ratios?.der !== undefined ? `${p.ratios.der.toFixed(2)}x` : '—'}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#0D946C] dark:text-[#1FD195]">
                        {p.ratios?.dividendYieldPct ? `${p.ratios.dividendYieldPct.toFixed(2)}%` : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        </>
      )}
    </div>
  );
}

// Helper to render structured markdown headings & lists cleanly without raw <pre>
function StructuredAnalysisView({ content }: { content: string }) {
  const lines = content.split(/\r?\n/);
  return (
    <div className="space-y-2 text-xs leading-relaxed text-[#0F172A] dark:text-[#F1F5F9]">
      {lines.map((rawLine, idx) => {
        const line = rawLine.trim();
        if (!line) return <div key={idx} className="h-1" />;
        if (line.startsWith('### ')) {
          return (
            <h3
              key={idx}
              className="font-heading text-[13px] font-semibold text-[#4F5FEF] dark:text-[#8D9BFF] pt-2.5 pb-1 border-b border-[#E2E7F0] dark:border-[#232A3B]"
            >
              {line.replace(/^###\s+/, '')}
            </h3>
          );
        }
        if (line.startsWith('## ')) {
          return (
            <h2
              key={idx}
              className="font-heading text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9] pt-2"
            >
              {line.replace(/^##\s+/, '')}
            </h2>
          );
        }
        if (line.startsWith('- ') || line.startsWith('* ')) {
          return (
            <div key={idx} className="flex items-start gap-2 pl-2">
              <span className="text-[#6C7CFF] font-bold mt-0.5">•</span>
              <span className="text-[#334155] dark:text-[#CBD5E1]">{line.slice(2).replace(/\*\*/g, '')}</span>
            </div>
          );
        }
        return (
          <p key={idx} className="text-[#334155] dark:text-[#CBD5E1]">
            {line.replace(/\*\*/g, '')}
          </p>
        );
      })}
    </div>
  );
}

// 2. /research — Research Hub, Multi-Perspective, 13-Criteria Checklist & Financial Copilot
export function ResearchPage() {
  const { stocks, activePortfolio, overview, apiFetch, notify } = useTerminal();
  const [researchTab, setResearchTab] = useState<'report' | 'multi' | 'checklist' | 'copilot'>('report');
  const [reportType, setReportType] = useState<'STOCK_RESEARCH' | 'PORTFOLIO_REVIEW' | 'DAILY_COMMENTARY'>('STOCK_RESEARCH');
  const [symbol, setSymbol] = useState('BBCA');
  const [assumptions, setAssumptions] = useState('Horizon investasi 3-5 tahun, fokus pada ketahanan ROE, likuiditas, dan dividen.');
  const [generating, setGenerating] = useState(false);
  const [narrative, setNarrative] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  const handleGenerate = async () => {
    setGenerating(true);
    setAiError(null);
    try {
      const selectedStock = stocks.find((s) => s.symbol === symbol);
      const snapshot =
        reportType === 'STOCK_RESEARCH'
          ? {
              emiten: selectedStock,
              tanggalDataTerbaru: overview?.freshness.latestDate,
            }
          : reportType === 'PORTFOLIO_REVIEW'
            ? {
                portofolio: activePortfolio?.name,
                strategi: activePortfolio?.strategyType,
                summary: activePortfolio?.summary,
                jumlahTransaksi: activePortfolio?.transactions.length ?? 0,
                tanggalDataTerbaru: overview?.freshness.latestDate,
              }
            : {
                indeks: overview?.indices,
                usdIdr: overview?.usdIdr,
                topGainers: overview?.topGainers,
                topLosers: overview?.topLosers,
              };

      const res = await apiFetch<{ narrative: string; model: string }>('/api/ai/narrative', {
        method: 'POST',
        body: JSON.stringify({
          reportType,
          symbol: reportType === 'STOCK_RESEARCH' ? symbol : undefined,
          userAssumptions: assumptions,
          contextSnapshot: snapshot,
        }),
      });
      setNarrative(res.narrative);
      notify('success', 'Analisis narasi AI 9-bagian berhasil dibuat berdasarkan data terverifikasi.');
    } catch (err: unknown) {
      setAiError(err instanceof Error ? err.message : 'Gagal membuat narasi riset.');
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="AI Research Command Center & Checklist Kualitas"
        subtitle="Susun laporan analis 9-bagian, analisis sekuensial 6 lensa + tantangan adversarial, checklist kualitas 13 kriteria, dan tanya-jawab Copilot terverifikasi."
        actions={
          <SegmentedControl
            value={researchTab}
            onChange={setResearchTab}
            ariaLabel="Mode modul riset"
            options={[
              { value: 'report', label: 'Laporan 9-Bagian (A–I)' },
              { value: 'multi', label: 'Multi-Perspektif 6 Lensa' },
              { value: 'checklist', label: 'Checklist 13-Kriteria' },
              { value: 'copilot', label: 'Financial Copilot' },
            ]}
          />
        }
      />

      {researchTab === 'multi' && (
        <MultiPerspectivePanel stocks={stocks} symbol={symbol} onSelectSymbol={setSymbol} />
      )}

      {researchTab === 'checklist' && (
        <QualityChecklistPanel stocks={stocks} symbol={symbol} onSelectSymbol={setSymbol} />
      )}

      {researchTab === 'copilot' && (
        <FinancialCopilotPanel stocks={stocks} symbol={symbol} onSelectSymbol={setSymbol} />
      )}

      {researchTab === 'report' && (
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Panel>
          <SectionHeader title="Konfigurasi Laporan Riset" />
          <div className="p-4 space-y-3 text-xs">
            <div>
              <label htmlFor="res-type" className="block text-[11px] font-medium text-[#475569] dark:text-[#8C95AA] mb-1">
                Jenis Analisis
              </label>
              <select
                id="res-type"
                value={reportType}
                onChange={(e) => setReportType(e.target.value as typeof reportType)}
                className="wt-select w-full"
              >
                <option value="STOCK_RESEARCH">Riset Emiten Mendalam</option>
                <option value="PORTFOLIO_REVIEW">Tinjauan Risiko & Kinerja Portofolio</option>
                <option value="DAILY_COMMENTARY">Komentar Pasar Harian BEI</option>
              </select>
            </div>

            {reportType === 'STOCK_RESEARCH' && (
              <div>
                <label htmlFor="res-sym" className="block text-[11px] font-medium text-[#475569] dark:text-[#8C95AA] mb-1">
                  Emiten BEI
                </label>
                <select
                  id="res-sym"
                  value={symbol}
                  onChange={(e) => setSymbol(e.target.value)}
                  className="wt-select w-full"
                >
                  {stocks.map((s) => (
                    <option key={s.symbol} value={s.symbol}>
                      {s.symbol} — {s.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label htmlFor="res-assump" className="block text-[11px] font-medium text-[#475569] dark:text-[#8C95AA] mb-1">
                Asumsi & Fokus Pengguna
              </label>
              <textarea
                id="res-assump"
                rows={4}
                value={assumptions}
                onChange={(e) => setAssumptions(e.target.value)}
                className="wt-input !h-auto w-full py-2"
              />
            </div>

            <button
              type="button"
              onClick={handleGenerate}
              disabled={generating}
              className="wt-btn-primary w-full !h-9"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{generating ? 'Menyusun Laporan 9-Bagian...' : 'Buat Laporan Analis AI (A–I)'}</span>
            </button>
          </div>
        </Panel>

        <Panel className="lg:col-span-2">
          <SectionHeader
            title="Output Kerangka Analis Keuangan Institusional (9 Bagian A–I)"
            meta={['A. Ringkasan', 'B–E. Metrik & Risiko', 'F–H. Temuan & Skenario', 'I. Batasan & Disclaimer']}
          />
          <div className="p-4 text-xs leading-relaxed">
            {aiError && (
              <div className="p-3 rounded-md border border-[#D97706]/50 dark:border-[#E5A93B]/50 bg-[#D97706]/10 dark:bg-[#E5A93B]/10 text-[#0F172A] dark:text-[#F1F5F9] mb-3">
                {aiError}
              </div>
            )}
            {narrative ? (
              <StructuredAnalysisView content={narrative} />
            ) : (
              <div className="text-[#475569] dark:text-[#8C95AA] space-y-2">
                <p>
                  Pilih jenis analisis di sebelah kiri dan tekan tombol untuk menyusun laporan 9-bagian (A. Ringkasan Eksekutif hingga I. Asumsi &amp; Disclaimer) menggunakan model Gemini server-side yang dikunci hanya pada fakta di database PostgreSQL Anda.
                </p>
                <p>
                  Sementara itu, seluruh metrik kuantitatif, rasio historis 4 tahun, dan valuasi DCF/DDM emiten dapat langsung ditinjau di{' '}
                  <Link to={`/stocks/${symbol}`} className="text-[#4F5FEF] dark:text-[#6C7CFF] hover:underline font-medium">
                    Terminal Emiten {symbol}
                  </Link>{' '}
                  dan{' '}
                  <Link to={`/valuation?symbol=${symbol}`} className="text-[#4F5FEF] dark:text-[#6C7CFF] hover:underline font-medium">
                    Lab Valuasi
                  </Link>
                  .
                </p>
              </div>
            )}
          </div>
        </Panel>
      </div>
      )}
    </div>
  );
}
