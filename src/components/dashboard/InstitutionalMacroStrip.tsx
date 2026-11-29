import React from 'react';
import { Link } from 'react-router-dom';
import { RefreshCw, ArrowUpRight, ArrowDownRight } from 'lucide-react';
import { useTerminal } from '../../context/TerminalContext.tsx';
import { formatPct } from '../../lib/finance.ts';

function MiniSparkline({
  points,
  positive,
}: {
  points: Array<{ date: string; close: number }>;
  positive: boolean;
}) {
  if (points.length < 2) {
    return <div className="w-16 h-6" aria-hidden="true" />;
  }
  const vals = points.map((p) => p.close);
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const span = max - min || 1;
  const w = 64;
  const h = 24;

  const d = vals
    .map((v, i) => {
      const x = (i / (vals.length - 1)) * w;
      const y = h - 2 - ((v - min) / span) * (h - 4);
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="shrink-0" aria-hidden="true">
      <path
        d={d}
        fill="none"
        stroke={positive ? '#1FD195' : '#F05A66'}
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function InstitutionalMacroStrip() {
  const { overview, syncingLive, syncLiveMarket, lastSyncedAt } = useTerminal();

  const indices = overview?.indices ?? [];
  const usdIdr = overview?.usdIdr ?? null;
  const latestDate = overview?.freshness?.latestDate ?? '—';

  const syncTimeLabel = lastSyncedAt
    ? new Date(lastSyncedAt).toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
      })
    : null;

  return (
    <section
      aria-label="Ringkasan Indeks dan Makro BEI"
      data-testid="institutional-macro-strip"
      className="bg-white dark:bg-[#141824] border border-[#E2E7F0] dark:border-[#232A3B] rounded-xl overflow-hidden"
    >
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 divide-y sm:divide-y-0 sm:divide-x divide-[#E2E7F0] dark:divide-[#232A3B]">
        {indices.slice(0, 4).map((idx) => {
          const isPos = idx.changePct >= 0;
          return (
            <Link
              key={idx.symbol}
              to="/markets"
              className="px-3.5 py-2.5 flex items-center justify-between gap-2 hover:bg-[#F1F4F9] dark:hover:bg-[#1B2030] transition-colors duration-150 min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#6C7CFF]/40"
            >
              <div className="min-w-0">
                <div className="text-[11px] font-medium text-[#475569] dark:text-[#8C95AA] truncate">
                  {idx.symbol === '^JKSE' ? 'IHSG (^JKSE)' : idx.symbol}
                </div>
                <div className="font-mono tabular-nums text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9] mt-0.5">
                  {idx.close.toLocaleString('id-ID', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </div>
                <div
                  className={`font-mono tabular-nums text-[11px] font-medium flex items-center gap-0.5 ${
                    isPos ? 'text-[#0D946C] dark:text-[#1FD195]' : 'text-[#D63C49] dark:text-[#F05A66]'
                  }`}
                >
                  {isPos ? (
                    <ArrowUpRight className="w-3 h-3 shrink-0" />
                  ) : (
                    <ArrowDownRight className="w-3 h-3 shrink-0" />
                  )}
                  <span>{formatPct(idx.changePct)}</span>
                </div>
              </div>
              <MiniSparkline points={idx.sparkline.slice(-20)} positive={isPos} />
            </Link>
          );
        })}

        {/* USD/IDR FX Cell */}
        <div className="px-3.5 py-2.5 flex flex-col justify-center min-w-0">
          <div className="text-[11px] font-medium text-[#475569] dark:text-[#8C95AA]">
            Kurs USD/IDR
          </div>
          <div className="font-mono tabular-nums text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9] mt-0.5">
            {usdIdr ? `Rp ${usdIdr.rate.toLocaleString('id-ID', { maximumFractionDigits: 0 })}` : '—'}
          </div>
          <div className="text-[11px] font-mono tabular-nums text-[#475569] dark:text-[#8C95AA] truncate">
            {usdIdr?.date ?? latestDate}
          </div>
        </div>

        {/* Live Market Sync Control */}
        <div className="px-3.5 py-2.5 flex items-center justify-between gap-2 min-w-0 bg-[#F1F4F9] dark:bg-[#10131C]">
          <div className="min-w-0">
            <div className="text-[11px] font-medium text-[#475569] dark:text-[#8C95AA]">
              Sesi BEI
            </div>
            <div className="font-mono tabular-nums text-[11px] font-semibold text-[#0F172A] dark:text-[#F1F5F9] mt-0.5 whitespace-nowrap">
              {latestDate}
            </div>
            <div className="text-[10px] text-[#475569] dark:text-[#8C95AA] whitespace-nowrap">
              {syncTimeLabel ? `Sync ${syncTimeLabel}` : 'PostgreSQL'}
            </div>
          </div>
          <button
            type="button"
            onClick={() => syncLiveMarket()}
            disabled={syncingLive}
            aria-label="Perbarui data live pasar BEI"
            className="wt-btn-secondary h-7 px-2 text-[11px]"
          >
            <RefreshCw className={`w-3 h-3 ${syncingLive ? 'animate-spin' : ''}`} />
            <span>{syncingLive ? 'Sync...' : 'Sync'}</span>
          </button>
        </div>
      </div>
    </section>
  );
}
