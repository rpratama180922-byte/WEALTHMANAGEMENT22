import React, { useState, useEffect, useMemo } from 'react';
import { ShieldAlert, CheckCircle2 } from 'lucide-react';
import { useTerminal } from '../context/TerminalContext.tsx';
import { fetchJson } from '../lib/apiClient.ts';
import { Panel, SectionHeader, PageHeader, MetricStrip, EChartBox, EmptyState } from '../components/ui/TerminalPrimitives.tsx';
import { MethodologyPopover } from '../components/ui/MethodologyPopover.tsx';
import { RiskIntelligenceMatrix } from '../components/intelligence/PortfolioIntelligencePanels.tsx';
import {
  InstitutionalStressSuitePanel,
  LiquidityResiliencePanel,
} from '../components/intelligence/InstitutionalDepthPanels.tsx';
import { calculateRiskMetrics, formatIDR, formatPct } from '../lib/finance.ts';
import { VolatilityAnalysisCard } from '../components/risk/VolatilityAnalysisCard.tsx';
import { PortfolioOptimizerPanel } from '../components/risk/PortfolioOptimizerPanel.tsx';

export function RiskPage() {
  const { activePortfolio, stocks, settings } = useTerminal();
  const [ihsgPrices, setIhsgPrices] = useState<Array<{ date: string; close: number }>>([]);
  const [stockHistories, setStockHistories] = useState<Record<string, Array<{ date: string; close: number }>>>({});
  const [historiesLoading, setHistoriesLoading] = useState(true);
  const [rfRatePct, setRfRatePct] = useState(6.0);

  const holdings = useMemo(
    () => (activePortfolio?.summary.holdings ?? []).filter((h) => h.units > 0 && (h.weightPct ?? 0) > 0),
    [activePortfolio]
  );

  useEffect(() => {
    fetchJson<{ bars?: Array<{ date: string; close: number }> }>('/api/market/indices/%5EJKSE/history')
      .then((d) => {
        if (d.bars) setIhsgPrices(d.bars);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    let active = true;
    if (holdings.length === 0) {
      setStockHistories({});
      setHistoriesLoading(false);
      return;
    }
    setHistoriesLoading(true);
    Promise.all(
      holdings.slice(0, 10).map((h) =>
        fetchJson<{ prices?: Array<{ date: string; close: number }> }>(`/api/market/stocks/${h.symbol}`)
          .then((d) => ({ sym: h.symbol, prices: d.prices ?? [] }))
          .catch(() => ({ sym: h.symbol, prices: [] }))
      )
    )
      .then((res) => {
        if (!active) return;
        const map: Record<string, Array<{ date: string; close: number }>> = {};
        for (const r of res) map[r.sym] = r.prices;
        setStockHistories(map);
      })
      .finally(() => {
        if (active) setHistoriesLoading(false);
      });
    return () => {
      active = false;
    };
  }, [holdings]);

  const { portReturns, benchReturns, symReturnsMap, dates } = useMemo(() => {
    if (ihsgPrices.length < 10 || holdings.length === 0) {
      return { portReturns: [] as number[], benchReturns: [] as number[], symReturnsMap: {} as Record<string, number[]>, dates: [] as string[] };
    }
    const totalWeight = holdings.reduce((s, h) => s + (h.weightPct ?? 0), 0) || 100;
    const priceBySymDate: Record<string, Map<string, number>> = {};
    for (const h of holdings) {
      const m = new Map<string, number>();
      for (const p of stockHistories[h.symbol] ?? []) m.set(p.date, p.close);
      priceBySymDate[h.symbol] = m;
    }

    const pRets: number[] = [];
    const bRets: number[] = [];
    const symRets: Record<string, number[]> = {};
    for (const h of holdings) symRets[h.symbol] = [];
    const dList: string[] = [];

    for (let i = 1; i < ihsgPrices.length; i++) {
      const prevDate = ihsgPrices[i - 1].date;
      const curDate = ihsgPrices[i].date;
      const bRet = ihsgPrices[i - 1].close > 0 ? ihsgPrices[i].close / ihsgPrices[i - 1].close - 1 : 0;

      let portDaily = 0;
      for (const h of holdings) {
        const w = (h.weightPct ?? 0) / totalWeight;
        const p0 = priceBySymDate[h.symbol]?.get(prevDate);
        const p1 = priceBySymDate[h.symbol]?.get(curDate);
        const r = p0 && p1 && p0 > 0 ? p1 / p0 - 1 : 0;
        portDaily += w * r;
        symRets[h.symbol].push(r);
      }
      pRets.push(portDaily);
      bRets.push(bRet);
      dList.push(curDate);
    }

    return { portReturns: pRets, benchReturns: bRets, symReturnsMap: symRets, dates: dList };
  }, [ihsgPrices, holdings, stockHistories]);

  const risk = useMemo(
    () => calculateRiskMetrics(portReturns, benchReturns, rfRatePct / 100),
    [portReturns, benchReturns, rfRatePct]
  );

  // Concentration HHI & Top sector weight
  const hhi = useMemo(() => {
    return holdings.reduce((s, h) => s + Math.pow((h.weightPct ?? 0) / 100, 2), 0);
  }, [holdings]);

  const maxStockWeight = useMemo(
    () => holdings.reduce((m, h) => Math.max(m, h.weightPct ?? 0), 0),
    [holdings]
  );

  const maxSectorWeight = useMemo(() => {
    const secMap = new Map<string, number>();
    for (const h of holdings) {
      secMap.set(h.sectorName, (secMap.get(h.sectorName) ?? 0) + (h.weightPct ?? 0));
    }
    return Math.max(0, ...Array.from(secMap.values()));
  }, [holdings]);

  // Pairwise correlation matrix across top 6 holdings
  const corrSymbols = holdings.slice(0, 6).map((h) => h.symbol);
  const corrPairs = useMemo(() => {
    const pearson = (a: number[], b: number[]) => {
      const n = Math.min(a.length, b.length);
      if (n < 5) return 0;
      const ma = a.reduce((s, v) => s + v, 0) / n;
      const mb = b.reduce((s, v) => s + v, 0) / n;
      let num = 0;
      let da = 0;
      let db = 0;
      for (let i = 0; i < n; i++) {
        const xa = a[i] - ma;
        const xb = b[i] - mb;
        num += xa * xb;
        da += xa * xa;
        db += xb * xb;
      }
      return da > 0 && db > 0 ? num / Math.sqrt(da * db) : 0;
    };

    const data: Array<[number, number, number]> = [];
    for (let i = 0; i < corrSymbols.length; i++) {
      for (let j = 0; j < corrSymbols.length; j++) {
        const c = pearson(symReturnsMap[corrSymbols[i]] ?? [], symReturnsMap[corrSymbols[j]] ?? []);
        data.push([i, j, Number(c.toFixed(2))]);
      }
    }
    return data;
  }, [corrSymbols, symReturnsMap]);

  const heatmapOption = useMemo(
    () => ({
      tooltip: { position: 'top' },
      grid: { left: 60, right: 20, top: 20, bottom: 45 },
      xAxis: { type: 'category', data: corrSymbols, splitArea: { show: true } },
      yAxis: { type: 'category', data: corrSymbols, splitArea: { show: true } },
      visualMap: {
        min: -1,
        max: 1,
        calculable: false,
        orient: 'horizontal',
        left: 'center',
        bottom: 0,
        inRange: { color: ['#F05A66', '#1B2030', '#1FD195'] },
      },
      series: [
        {
          name: 'Korelasi',
          type: 'heatmap',
          data: corrPairs,
          label: { show: true },
        },
      ],
    }),
    [corrSymbols, corrPairs]
  );

  const ddOption = useMemo(
    () => ({
      tooltip: { trigger: 'axis' },
      grid: { left: 48, right: 20, top: 20, bottom: 28 },
      xAxis: { type: 'category', data: dates },
      yAxis: { type: 'value', max: 0 },
      series: [
        {
          name: 'Drawdown (%)',
          type: 'line',
          data: risk.drawdownSeries.map((v) => Number(v.toFixed(2))),
          showSymbol: false,
          lineStyle: { color: '#F05A66', width: 1.5 },
          areaStyle: { color: 'rgba(225, 91, 100, 0.2)' },
        },
      ],
    }),
    [dates, risk.drawdownSeries]
  );

  const equityVal = activePortfolio?.summary.equityValue ?? 0;
  const betaEff = risk.beta ?? 1;

  const stressScenarios = [
    { name: 'Koreksi IHSG -10%', shockPct: -10 * betaEff },
    { name: 'Krisis Pasar IHSG -20%', shockPct: -20 * betaEff },
    { name: 'Kenaikan BI Rate +100 bps (Proksi Sensitivitas Keuangan)', shockPct: -4.2 * betaEff },
    { name: 'Depresiasi Rupiah USD/IDR +10%', shockPct: -3.5 * betaEff },
  ];

  const thresholdChecks = [
    {
      label: 'Volatilitas Tahunan',
      actual: `${risk.annualizedVolatilityPct.toFixed(2)}%`,
      limit: `Maks ${settings.riskMaxVolatilityPct}%`,
      ok: risk.annualizedVolatilityPct <= settings.riskMaxVolatilityPct,
    },
    {
      label: 'Konsentrasi Saham Tunggal',
      actual: `${maxStockWeight.toFixed(1)}%`,
      limit: `Maks ${settings.riskMaxSingleStockPct}%`,
      ok: maxStockWeight <= settings.riskMaxSingleStockPct,
    },
    {
      label: 'Konsentrasi Sektor Tunggal',
      actual: `${maxSectorWeight.toFixed(1)}%`,
      limit: `Maks ${settings.riskMaxSectorPct}%`,
      ok: maxSectorWeight <= settings.riskMaxSectorPct,
    },
    {
      label: 'Maximum Drawdown Historis',
      actual: `${Math.abs(risk.maxDrawdownPct).toFixed(2)}%`,
      limit: `Maks ${settings.riskMaxDrawdownPct}%`,
      ok: Math.abs(risk.maxDrawdownPct) <= settings.riskMaxDrawdownPct,
    },
  ];

  if (holdings.length === 0) {
    return (
      <EmptyState
        title="Belum Ada Posisi Saham untuk Dianalisis"
        description="Catat transaksi BUY di portofolio Anda untuk mengaktifkan kalkulasi volatilitas, Beta, Sharpe, VaR, dan korelasi."
      />
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Risk Check — Jaga Ketahanan & Keamanan Portfolio"
        subtitle={`Ukur seberapa tahan portfolio Anda saat market bergejolak dan pastikan aset tidak terlalu menumpuk di satu saham (${risk.observations} hari bursa).`}
        actions={
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <MethodologyPopover metricId="sharpe_sortino" label="Rumus Sharpe/Sortino" />
            <MethodologyPopover metricId="var_cvar" label="VaR & CVaR" />
            <div className="flex items-center gap-2">
              <label htmlFor="risk-rf" className="font-medium text-[#475569] dark:text-[#8C95AA]">
                Risk-Free Rate (BI Rate %):
              </label>
              <input
                id="risk-rf"
                type="number"
                step="0.25"
                min="0"
                max="15"
                value={rfRatePct}
                onChange={(e) => setRfRatePct(Number(e.target.value))}
                className="wt-input w-20 font-mono"
              />
            </div>
          </div>
        }
      />

      {/* Primary Risk KPIs */}
      <MetricStrip
        columns={6}
        items={[
          { label: 'Volatilitas Tahunan', value: `${risk.annualizedVolatilityPct.toFixed(2)}%` },
          {
            label: 'Beta vs IHSG',
            value: risk.beta !== null ? risk.beta.toFixed(2) : '—',
            subValue: `Korelasi: ${risk.correlation?.toFixed(2) ?? '—'}`,
          },
          {
            label: 'Sharpe / Sortino',
            value: `${risk.sharpeRatio?.toFixed(2) ?? '—'} / ${risk.sortinoRatio?.toFixed(2) ?? '—'}`,
          },
          {
            label: 'Max Drawdown',
            value: formatPct(risk.maxDrawdownPct),
            tone: 'negative',
            subValue: `Calmar: ${risk.calmarRatio?.toFixed(2) ?? '—'}`,
          },
          {
            label: 'Historical VaR 95% (1H)',
            value: formatPct(risk.historicalVar95Pct),
            tone: 'negative',
            subValue: `CVaR 95%: ${formatPct(risk.cvar95Pct)}`,
          },
          {
            label: 'Alpha / Info Ratio',
            value: formatPct(risk.alphaPct),
            subValue: `IR: ${risk.informationRatio?.toFixed(2) ?? '—'}`,
          },
        ]}
      />

      {/* Threshold Alerts + Concentration */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Panel>
          <SectionHeader title="Pemantauan Batas Risiko Konfigurasi" meta={['Sesuai Pengaturan di /settings']} />
          <div className="divide-y divide-[#E2E7F0] dark:divide-[#232A3B] text-xs">
            {thresholdChecks.map((tc) => (
              <div
                key={tc.label}
                className="flex items-center justify-between px-4 py-3"
              >
                <div className="flex items-center gap-2.5">
                  {tc.ok ? (
                    <CheckCircle2 className="w-4 h-4 text-[#0D946C] dark:text-[#1FD195] shrink-0" />
                  ) : (
                    <ShieldAlert className="w-4 h-4 text-[#D63C49] dark:text-[#F05A66] shrink-0" />
                  )}
                  <div>
                    <div className="font-medium text-[#0F172A] dark:text-[#F1F5F9]">{tc.label}</div>
                    <div className="text-[11px] text-[#475569] dark:text-[#8C95AA]">{tc.limit}</div>
                  </div>
                </div>
                <div className={`font-mono tabular-nums font-semibold ${tc.ok ? 'text-[#0D946C] dark:text-[#1FD195]' : 'text-[#D63C49] dark:text-[#F05A66]'}`}>
                  {tc.actual}
                </div>
              </div>
            ))}
            <div className="px-4 py-2.5 text-[11px] text-[#475569] dark:text-[#8C95AA] flex justify-between bg-[#F1F4F9]/60 dark:bg-[#0B0D13]/40">
              <span>Indeks Konsentrasi Herfindahl-Hirschman (HHI):</span>
              <span className="font-mono font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                {hhi.toFixed(3)} ({hhi > 0.25 ? 'Terkonsentrasi Tinggi' : hhi > 0.15 ? 'Moderat' : 'Terdiversifikasi Baik'})
              </span>
            </div>
          </div>
        </Panel>

        <Panel>
          <SectionHeader title="Simulasi Stress-Testing Skenario Makro" meta={[`Beta Portofolio = ${betaEff.toFixed(2)}`]} />
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="wt-table-head">
                  <th className="text-left px-4 py-2.5 font-medium">Skenario Tekanan</th>
                  <th className="text-right px-3 py-2.5 font-medium">Estimasi Dampak (%)</th>
                  <th className="text-right px-4 py-2.5 font-medium">Dampak Nilai Ekuitas (IDR)</th>
                </tr>
              </thead>
              <tbody>
                {stressScenarios.map((sc) => {
                  const idrImpact = equityVal * (sc.shockPct / 100);
                  return (
                    <tr key={sc.name} className="wt-table-row">
                      <td className="px-4 py-2.5">{sc.name}</td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[#D63C49] dark:text-[#F05A66]">
                        {formatPct(sc.shockPct)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#D63C49] dark:text-[#F05A66]">
                        {formatIDR(idrImpact, true)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="px-4 py-2 border-t border-[#E2E7F0] dark:border-[#232A3B] text-[11px] text-[#475569] dark:text-[#8C95AA]">
            Metodologi: Sensitivitas historis berbasis bobot kepemilikan saat ini terhadap deret return harian {dates[0] ?? '—'} s/d {dates[dates.length - 1] ?? '—'}.
          </div>
        </Panel>
      </div>

      {/* Volatility Analysis: 30-Day & 90-Day Rolling Volatility (Recharts) */}
      <VolatilityAnalysisCard
        holdings={holdings}
        stockHistories={stockHistories}
        ihsgPrices={ihsgPrices}
        portfolioReturns={portReturns}
        portfolioDates={dates}
        maxVolatilityLimitPct={settings.riskMaxVolatilityPct}
        loading={historiesLoading}
      />

      {/* Multi-Dimensional Risk Intelligence (IDX Liquidity, Credit/DER & Macro Sensitivity) */}
      <RiskIntelligenceMatrix portfolio={activePortfolio} stocks={stocks} />

      {/* Institutional Multi-Scenario Stress Suite (Historical vs Hypothetical) */}
      <InstitutionalStressSuitePanel
        portfolio={activePortfolio}
        stocks={stocks}
        portfolioBeta={risk.beta}
      />

      {/* Tiered Liquidity & Emergency Runway Resilience */}
      <LiquidityResiliencePanel portfolio={activePortfolio} stocks={stocks} />

      {/* Mean-Variance, Min-Variance, Max Sharpe, Risk Parity & Efficient Frontier Optimizer */}
      <PortfolioOptimizerPanel
        holdings={holdings}
        stockHistories={stockHistories}
        rfRatePct={rfRatePct}
        loading={historiesLoading}
      />

      {/* Charts: Correlation Matrix & Historical Drawdown */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Panel>
          <SectionHeader title="Matriks Korelasi Antar Saham Portofolio" meta={['Return Harian Pearson']} />
          <div className="p-3">
            <EChartBox option={heatmapOption} height={310} testId="risk-correlation-chart" />
          </div>
        </Panel>

        <Panel>
          <SectionHeader title="Kurva Drawdown Portofolio (%)" meta={[`VaR 99%: ${formatPct(risk.historicalVar99Pct)}`]} />
          <div className="p-3">
            <EChartBox option={ddOption} height={310} testId="risk-drawdown-chart" />
          </div>
        </Panel>
      </div>
    </div>
  );
}
