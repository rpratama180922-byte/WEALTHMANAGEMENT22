import React, { useEffect, useState } from 'react';
import { Globe, RefreshCw } from 'lucide-react';
import { Panel, SectionHeader, TableSkeleton } from '../ui/TerminalPrimitives.tsx';
import { formatPct } from '../../lib/finance.ts';

interface GlobalMacroQuote {
  symbol: string;
  label: string;
  category: 'GLOBAL_INDEX' | 'FX' | 'COMMODITY';
  unit: string;
  price: number | null;
  prevClose: number | null;
  changePct: number | null;
  priceDate: string | null;
  source: 'YAHOO_FINANCE';
  isDelayed: boolean;
  status: 'OK' | 'UNAVAILABLE';
}

export function GlobalMacroPulsePanel() {
  const [quotes, setQuotes] = useState<GlobalMacroQuote[]>([]);
  const [fetchedAt, setFetchedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadQuotes = async (force = false) => {
    if (force) setRefreshing(true);
    else setLoading(true);
    try {
      const res = await fetch(`/api/market/global-macro${force ? '?refresh=1' : ''}`);
      const data = await res.json();
      if (Array.isArray(data.quotes)) {
        setQuotes(data.quotes);
        setFetchedAt(data.fetchedAt ?? null);
      }
    } catch {
      // Keep existing quotes if network transiently fails
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadQuotes(false);
  }, []);

  const groups: Array<{ key: GlobalMacroQuote['category']; title: string }> = [
    { key: 'GLOBAL_INDEX', title: 'Indeks Ekuitas Global' },
    { key: 'FX', title: 'Kurs Valas Utama (FX)' },
    { key: 'COMMODITY', title: 'Komoditas & Energi' },
  ];

  const fetchedTimeLabel = fetchedAt
    ? new Date(fetchedAt).toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Asia/Jakarta',
      }) + ' WIB'
    : '—';

  return (
    <Panel testId="global-macro-panel">
      <SectionHeader
        title="Pasar Global, Kurs Valas & Komoditas (Cross-Asset Macro Pulse)"
        meta={['Yahoo Finance Delayed', `Update ${fetchedTimeLabel}`]}
        actions={
          <button
            type="button"
            onClick={() => loadQuotes(true)}
            disabled={refreshing}
            className="wt-btn-secondary"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>{refreshing ? 'Memuat...' : 'Segarkan Global'}</span>
          </button>
        }
      />

      {loading && quotes.length === 0 ? (
        <TableSkeleton rows={3} cols={3} />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 divide-y lg:divide-y-0 lg:divide-x divide-[#E2E7F0] dark:divide-[#232A3B]">
          {groups.map((grp) => {
            const rows = quotes.filter((q) => q.category === grp.key);
            return (
              <div key={grp.key} className="p-3 sm:p-4 space-y-2">
                <div className="flex items-center gap-1.5 text-[11px] sm:text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                  <Globe className="w-3.5 h-3.5 text-[#6C7CFF]" />
                  <span>{grp.title}</span>
                </div>
                <div className="divide-y divide-[#E2E7F0]/70 dark:divide-[#232A3B]/70">
                  {rows.map((q) => (
                    <div
                      key={q.symbol}
                      className="py-1.5 flex items-center justify-between gap-2 text-[11px] sm:text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-[#0F172A] dark:text-[#F1F5F9] truncate">
                          {q.label}
                        </div>
                        <div className="font-mono text-[10px] text-[#475569] dark:text-[#8C95AA]">
                          {q.symbol} · {q.unit}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        {q.status === 'OK' && q.price !== null ? (
                          <>
                            <div className="font-mono tabular-nums font-semibold">
                              {q.price.toLocaleString('id-ID', {
                                minimumFractionDigits: q.unit === 'USD' ? 4 : 2,
                                maximumFractionDigits: q.unit === 'USD' ? 4 : 2,
                              })}
                            </div>
                            <div
                              className={`font-mono tabular-nums text-[10px] ${
                                (q.changePct ?? 0) >= 0
                                  ? 'text-[#0D946C] dark:text-[#1FD195]'
                                  : 'text-[#D63C49] dark:text-[#F05A66]'
                              }`}
                            >
                              {formatPct(q.changePct)}
                            </div>
                          </>
                        ) : (
                          <div className="font-mono text-[10px] text-[#475569] dark:text-[#8C95AA]">
                            Tidak tersedia
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Panel>
  );
}
