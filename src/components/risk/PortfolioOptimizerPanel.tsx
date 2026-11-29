import React, { useMemo, useState } from 'react';
import { Sliders, AlertTriangle } from 'lucide-react';
import {
  Panel,
  SectionHeader,
  EChartBox,
  TableSkeleton,
} from '../ui/TerminalPrimitives.tsx';
import {
  computePortfolioOptimization,
  type PortfolioOptimizationStrategy,
} from '../../lib/quantExpansion.ts';

interface HoldingSummaryLike {
  symbol: string;
  assetName: string;
  weightPct: number | null;
}

export function PortfolioOptimizerPanel({
  holdings,
  stockHistories,
  rfRatePct,
  loading,
}: {
  holdings: HoldingSummaryLike[];
  stockHistories: Record<string, Array<{ date: string; close: number }>>;
  rfRatePct: number;
  loading: boolean;
}) {
  const [selectedStrategyId, setSelectedStrategyId] =
    useState<PortfolioOptimizationStrategy['id']>('MAX_SHARPE');

  const optimization = useMemo(() => {
    const active = holdings.slice(0, 10);
    if (active.length < 2) {
      return computePortfolioOptimization({
        symbols: active.map((h) => h.symbol),
        currentWeightsPct: active.map((h) => h.weightPct ?? 0),
        dailyReturnsBySymbol: {},
        riskFreeRateAnnual: rfRatePct / 100,
      });
    }

    const dailyReturnsBySymbol: Record<string, number[]> = {};
    for (const h of active) {
      const bars = stockHistories[h.symbol] ?? [];
      const rets: number[] = [];
      for (let i = 1; i < bars.length; i++) {
        const c0 = bars[i - 1].close;
        const c1 = bars[i].close;
        if (c0 > 0 && c1 > 0) rets.push(c1 / c0 - 1);
      }
      dailyReturnsBySymbol[h.symbol] = rets;
    }

    return computePortfolioOptimization({
      symbols: active.map((h) => h.symbol),
      currentWeightsPct: active.map((h) => h.weightPct ?? 0),
      dailyReturnsBySymbol,
      riskFreeRateAnnual: rfRatePct / 100,
    });
  }, [holdings, stockHistories, rfRatePct]);

  const activeStrategy = useMemo(() => {
    return (
      optimization.strategies.find((s) => s.id === selectedStrategyId) ??
      optimization.strategies[0] ??
      null
    );
  }, [optimization.strategies, selectedStrategyId]);

  const currentStrategy = useMemo(
    () => optimization.strategies.find((s) => s.id === 'CURRENT') ?? null,
    [optimization.strategies]
  );

  const frontierOption = useMemo(() => {
    if (!optimization.available) return {};
    const frontierPts = optimization.frontier.map((p) => [p.volatilityPct, p.expectedReturnPct]);
    const highlightPts = optimization.strategies.map((s) => ({
      name: s.label,
      value: [s.annualVolatilityPct, s.expectedReturnPct],
      itemStyle: {
        color:
          s.id === 'CURRENT'
            ? '#E5A93B'
            : s.id === 'MAX_SHARPE'
              ? '#1FD195'
              : s.id === 'MIN_VARIANCE'
                ? '#6C7CFF'
                : s.id === 'RISK_PARITY'
                  ? '#22D3EE'
                  : '#94A3B8',
      },
    }));

    return {
      tooltip: {
        trigger: 'item',
        formatter: (p: { seriesName?: string; name?: string; value?: number[] }) => {
          const val = p.value ?? [];
          const title = p.name || p.seriesName || 'Titik Frontier';
          return `${title}<br/>Volatilitas: ${Number(val[0] ?? 0).toFixed(2)}%<br/>Exp. Return: ${Number(val[1] ?? 0).toFixed(2)}%`;
        },
      },
      legend: { data: ['Efficient Frontier', 'Strategi Alokasi'], top: 0, textStyle: { fontSize: 10 } },
      grid: { left: 48, right: 20, top: 32, bottom: 36 },
      xAxis: {
        type: 'value',
        name: 'Volatilitas (%)',
        nameLocation: 'middle',
        nameGap: 22,
        scale: true,
      },
      yAxis: {
        type: 'value',
        name: 'Exp. Return (%)',
        scale: true,
      },
      series: [
        {
          name: 'Efficient Frontier',
          type: 'line',
          smooth: true,
          data: frontierPts,
          symbolSize: 5,
          lineStyle: { color: '#6C7CFF', width: 2 },
          itemStyle: { color: '#6C7CFF' },
        },
        {
          name: 'Strategi Alokasi',
          type: 'scatter',
          symbolSize: 11,
          data: highlightPts,
        },
      ],
    };
  }, [optimization]);

  return (
    <Panel testId="portfolio-optimizer-panel">
      <SectionHeader
        title="Portfolio Optimizer & Efficient Frontier (Mean-Variance & Risk Parity)"
        meta={[
          optimization.available ? `${optimization.observations} Hari Bursa` : 'Simulasi Alokasi',
          `Risk-Free ${rfRatePct.toFixed(1)}%`,
        ]}
        actions={
          optimization.available ? (
            <div className="flex items-center gap-1.5 text-[11px] sm:text-xs">
              <Sliders className="w-3.5 h-3.5 text-[#6C7CFF]" />
              <select
                aria-label="Pilih strategi target optimasi"
                value={selectedStrategyId}
                onChange={(e) => setSelectedStrategyId(e.target.value as PortfolioOptimizationStrategy['id'])}
                className="wt-select"
              >
                {optimization.strategies
                  .filter((s) => s.id !== 'CURRENT')
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      Target: {s.label}
                    </option>
                  ))}
              </select>
            </div>
          ) : undefined
        }
      />

      {loading ? (
        <TableSkeleton rows={5} cols={4} />
      ) : !optimization.available ? (
        <div className="p-4 text-[11px] sm:text-xs text-[#475569] dark:text-[#8C95AA]">
          {optimization.reason}
        </div>
      ) : (
        <div className="p-3 sm:p-4 space-y-3 sm:space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 sm:gap-4">
            {/* Efficient Frontier Chart */}
            <div className="rounded-md border border-[#E2E7F0] dark:border-[#232A3B] p-2.5 sm:p-3 bg-[#F1F4F9]/50 dark:bg-[#0B0D13]/40">
              <div className="text-[11px] sm:text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] mb-1">
                Kurva Efficient Frontier &amp; Posisi Bobot Aktual
              </div>
              <EChartBox option={frontierOption} height={240} testId="efficient-frontier-chart" />
            </div>

            {/* Strategy Metrics Comparison */}
            <div className="overflow-x-auto rounded-md border border-[#E2E7F0] dark:border-[#232A3B]">
              <table className="w-full text-[11px] sm:text-xs">
                <thead>
                  <tr className="wt-table-head">
                    <th className="text-left px-2.5 py-2 font-medium">Strategi Alokasi</th>
                    <th className="text-right px-2.5 py-2 font-medium">Exp. Return</th>
                    <th className="text-right px-2.5 py-2 font-medium">Volatilitas</th>
                    <th className="text-right px-2.5 py-2 font-medium">Sharpe</th>
                  </tr>
                </thead>
                <tbody>
                  {optimization.strategies.map((s) => {
                    const isSelected = s.id === selectedStrategyId;
                    return (
                      <tr
                        key={s.id}
                        className={`wt-table-row ${
                          isSelected ? 'bg-[#4F5FEF]/[0.07] dark:bg-[#6C7CFF]/[0.12]' : ''
                        }`}
                      >
                        <td className="px-2.5 py-2">
                          <div className="font-medium text-[#0F172A] dark:text-[#F1F5F9]">{s.label}</div>
                          <div className="text-[10px] text-[#475569] dark:text-[#8C95AA] leading-snug">
                            {s.description}
                          </div>
                        </td>
                        <td
                          className={`px-2.5 py-2 text-right font-mono tabular-nums ${
                            s.expectedReturnPct >= 0
                              ? 'text-[#0D946C] dark:text-[#1FD195]'
                              : 'text-[#D63C49] dark:text-[#F05A66]'
                          }`}
                        >
                          {s.expectedReturnPct.toFixed(2)}%
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono tabular-nums">
                          {s.annualVolatilityPct.toFixed(2)}%
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono tabular-nums font-semibold">
                          {s.sharpeRatio !== null ? s.sharpeRatio.toFixed(2) : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Target Rebalance Weights Table */}
          {activeStrategy && currentStrategy && (
            <div className="overflow-x-auto rounded-md border border-[#E2E7F0] dark:border-[#232A3B]">
              <table className="w-full text-[11px] sm:text-xs">
                <thead>
                  <tr className="wt-table-head">
                    <th className="text-left px-3 py-2 font-medium">Emiten</th>
                    <th className="text-right px-2.5 py-2 font-medium">Exp. Return (Ann.)</th>
                    <th className="text-right px-2.5 py-2 font-medium">Volatilitas (Ann.)</th>
                    <th className="text-right px-2.5 py-2 font-medium">Bobot Aktual</th>
                    <th className="text-right px-2.5 py-2 font-medium">Target ({activeStrategy.label})</th>
                    <th className="text-right px-3 py-2 font-medium">Selisih Rebalance</th>
                  </tr>
                </thead>
                <tbody>
                  {optimization.assets.map((asset) => {
                    const curW = currentStrategy.weightsPct[asset.symbol] ?? 0;
                    const tgtW = activeStrategy.weightsPct[asset.symbol] ?? 0;
                    const delta = Number((tgtW - curW).toFixed(1));
                    return (
                      <tr key={asset.symbol} className="wt-table-row">
                        <td className="px-3 py-2 font-mono font-semibold text-[#4F5FEF] dark:text-[#8D9BFF]">
                          {asset.symbol}
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono tabular-nums">
                          {asset.expectedReturnPct.toFixed(1)}%
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono tabular-nums">
                          {asset.annualVolatilityPct.toFixed(1)}%
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono tabular-nums">
                          {curW.toFixed(1)}%
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono tabular-nums font-semibold">
                          {tgtW.toFixed(1)}%
                        </td>
                        <td
                          className={`px-3 py-2 text-right font-mono tabular-nums font-semibold ${
                            delta > 1
                              ? 'text-[#0D946C] dark:text-[#1FD195]'
                              : delta < -1
                                ? 'text-[#D63C49] dark:text-[#F05A66]'
                                : 'text-[#475569] dark:text-[#8C95AA]'
                          }`}
                        >
                          {delta > 0 ? `+${delta.toFixed(1)}%` : `${delta.toFixed(1)}%`}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <div className="p-2.5 rounded-md border border-[#E2E7F0] dark:border-[#232A3B] bg-[#F1F4F9] dark:bg-[#0B0D13] text-[10px] sm:text-[11px] text-[#475569] dark:text-[#8C95AA] flex items-start gap-2">
            <AlertTriangle className="w-3.5 h-3.5 text-[#D97706] dark:text-[#E5A93B] shrink-0 mt-0.5" />
            <span>{optimization.disclaimer}</span>
          </div>
        </div>
      )}
    </Panel>
  );
}
