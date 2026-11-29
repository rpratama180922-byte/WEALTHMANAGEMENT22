import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Calendar,
  TrendingUp,
  AlertTriangle,
  Minus,
  ArrowUpRight,
  Clock,
  CheckCircle2,
  X,
} from 'lucide-react';
import { Panel, SectionHeader, EmptyState } from '../ui/TerminalPrimitives.tsx';
import { useTerminal } from '../../context/TerminalContext.tsx';
import { formatPct } from '../../lib/finance.ts';
import {
  ECONOMIC_CATEGORY_LABELS,
  buildIndonesianEconomicCalendar,
  enrichCalendarWithSectorPerformance,
  filterEconomicEvents,
  formatIndonesianDateShort,
  describeRelativeDay,
  type EconomicCalendarEvent,
  type EconomicCategory,
  type ImpactLevel,
  type SectorImpactDirection,
} from '../../lib/economicCalendar.ts';

interface EconomicCalendarResponse {
  referenceDate: string;
  usdIdr: { rate: number; date: string; sourceProvider: string } | null;
  events: EconomicCalendarEvent[];
  summary: {
    total: number;
    upcomingCount: number;
    highImpactUpcomingCount: number;
    releasedCount: number;
  };
}

interface EconomicCalendarProps {
  selectedSector?: string;
  onSelectSector?: (sector: string) => void;
  heatmapRef?: React.RefObject<HTMLDivElement | null>;
}

const CATEGORY_OPTIONS: Array<{ value: EconomicCategory | 'ALL'; label: string }> = [
  { value: 'ALL', label: 'Semua Topik' },
  { value: 'SUKU_BUNGA', label: ECONOMIC_CATEGORY_LABELS.SUKU_BUNGA },
  { value: 'INFLASI_DAYA_BELI', label: ECONOMIC_CATEGORY_LABELS.INFLASI_DAYA_BELI },
  { value: 'PERDAGANGAN_KURS', label: ECONOMIC_CATEGORY_LABELS.PERDAGANGAN_KURS },
  { value: 'FISKAL_PDB', label: ECONOMIC_CATEGORY_LABELS.FISKAL_PDB },
  { value: 'INDEKS_BEI', label: ECONOMIC_CATEGORY_LABELS.INDEKS_BEI },
];

const WINDOW_OPTIONS: Array<{ value: 'ALL' | 'UPCOMING' | 'RELEASED'; label: string }> = [
  { value: 'ALL', label: 'Semua Jadwal' },
  { value: 'UPCOMING', label: 'Akan Datang' },
  { value: 'RELEASED', label: 'Sudah Rilis' },
];

function directionMeta(direction: SectorImpactDirection): {
  label: string;
  textClass: string;
  Icon: typeof TrendingUp;
} {
  if (direction === 'POSITIF') {
    return {
      label: 'Potensi Positif',
      textClass: 'text-[#1FD195]',
      Icon: TrendingUp,
    };
  }
  if (direction === 'WASPADA') {
    return {
      label: 'Perlu Waspada',
      textClass: 'text-[#F05A66]',
      Icon: AlertTriangle,
    };
  }
  return {
    label: 'Netral / Campuran',
    textClass: 'text-[#E5A93B]',
    Icon: Minus,
  };
}

export function EconomicCalendar({
  selectedSector = 'ALL',
  onSelectSector,
  heatmapRef,
}: EconomicCalendarProps) {
  const { stocks, overview } = useTerminal();

  const [calendarData, setCalendarData] = useState<EconomicCalendarResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [timeWindow, setTimeWindow] = useState<'ALL' | 'UPCOMING' | 'RELEASED'>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<EconomicCategory | 'ALL'>('ALL');
  const [highImpactOnly, setHighImpactOnly] = useState<boolean>(false);
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);

  const syncKey = overview?.freshness?.latestDate ?? overview?.freshness?.lastSyncedAt ?? '';

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetch('/api/market/economic-calendar')
      .then(async (r) => {
        if (!r.ok) throw new Error('HTTP error');
        return (await r.json()) as EconomicCalendarResponse;
      })
      .then((data) => {
        if (!active) return;
        setCalendarData(data);
      })
      .catch(() => {
        if (!active) return;
        // Fallback enrichment from already-loaded market context if transient error occurs
        const refDate = overview?.freshness?.latestDate || new Date().toISOString().slice(0, 10);
        const base = buildIndonesianEconomicCalendar(refDate);
        const enriched = enrichCalendarWithSectorPerformance(
          base,
          stocks.map((s) => ({ symbol: s.symbol, sectorName: s.sectorName, changePct: s.changePct }))
        );
        setCalendarData({
          referenceDate: refDate,
          usdIdr: overview?.usdIdr ?? null,
          events: enriched,
          summary: {
            total: enriched.length,
            upcomingCount: enriched.filter((e) => e.status !== 'SUDAH_RILIS').length,
            highImpactUpcomingCount: enriched.filter(
              (e) => e.status !== 'SUDAH_RILIS' && e.impactLevel === 'HIGH'
            ).length,
            releasedCount: enriched.filter((e) => e.status === 'SUDAH_RILIS').length,
          },
        });
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [syncKey]);

  const rawEvents = useMemo(() => {
    if (calendarData?.events?.length) {
      // Ensure live sector moves stay synced with latest client stock snapshot too
      if (stocks.length > 0) {
        return enrichCalendarWithSectorPerformance(
          calendarData.events,
          stocks.map((s) => ({ symbol: s.symbol, sectorName: s.sectorName, changePct: s.changePct }))
        );
      }
      return calendarData.events;
    }
    return [];
  }, [calendarData, stocks]);

  const filteredEvents = useMemo(() => {
    const impactFilter: ImpactLevel | 'ALL' = highImpactOnly ? 'HIGH' : 'ALL';
    return filterEconomicEvents(rawEvents, {
      window: timeWindow,
      category: categoryFilter,
      impact: impactFilter,
      sectorName: selectedSector !== 'ALL' ? selectedSector : 'ALL',
    });
  }, [rawEvents, timeWindow, categoryFilter, highImpactOnly, selectedSector]);

  // Keep selected event aligned to filtered list (prefer first upcoming event by default)
  useEffect(() => {
    if (filteredEvents.length === 0) {
      setSelectedEventId(null);
      return;
    }
    if (!selectedEventId || !filteredEvents.some((e) => e.id === selectedEventId)) {
      const nextUpcoming = filteredEvents.find((e) => e.status !== 'SUDAH_RILIS') ?? filteredEvents[0];
      setSelectedEventId(nextUpcoming.id);
    }
  }, [filteredEvents, selectedEventId]);

  const activeEvent = useMemo(
    () => filteredEvents.find((e) => e.id === selectedEventId) ?? filteredEvents[0] ?? null,
    [filteredEvents, selectedEventId]
  );

  const resetFilters = () => {
    setTimeWindow('ALL');
    setCategoryFilter('ALL');
    setHighImpactOnly(false);
    if (selectedSector !== 'ALL' && onSelectSector) {
      onSelectSector('ALL');
    }
  };

  const handleHighlightHeatmap = (sectorName: string) => {
    if (!onSelectSector) return;
    const next = selectedSector === sectorName ? 'ALL' : sectorName;
    onSelectSector(next);
    if (next !== 'ALL' && heatmapRef?.current) {
      heatmapRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  };

  const summary = calendarData?.summary;
  const metaItems: string[] = [];
  if (summary) {
    metaItems.push(`${summary.upcomingCount} Agenda Mendatang`);
    metaItems.push(`${summary.highImpactUpcomingCount} Dampak Tinggi`);
  }
  if (calendarData?.referenceDate) {
    metaItems.push(`Acuan Bursa ${calendarData.referenceDate}`);
  }

  return (
    <Panel className="overflow-hidden" testId="economic-calendar">
      <SectionHeader
        title="Economic Calendar — Agenda Penting & Efeknya ke Saham"
        meta={metaItems.length > 0 ? metaItems : ['Jadwal Ekonomi Indonesia · Bahasa Simpel']}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div
              className="wt-segmented"
              role="group"
              aria-label="Filter Waktu Kalender Ekonomi"
            >
              {WINDOW_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={timeWindow === opt.value}
                  onClick={() => setTimeWindow(opt.value)}
                  className={`h-7 px-2.5 rounded text-xs font-medium transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6C7CFF]/40 ${
                    timeWindow === opt.value
                      ? 'bg-[#4F5FEF] dark:bg-[#6C7CFF] text-white'
                      : 'text-[#475569] dark:text-[#8C95AA] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setHighImpactOnly((v) => !v)}
              aria-pressed={highImpactOnly}
              className={`h-8 px-3 rounded-md border text-xs font-medium transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6C7CFF]/40 ${
                highImpactOnly
                  ? 'border-[#F05A66] bg-[#F05A66]/10 text-[#D63C49] dark:text-[#F05A66]'
                  : 'border-[#E2E7F0] dark:border-[#232A3B] bg-white dark:bg-[#141824] text-[#475569] dark:text-[#8C95AA] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]'
              }`}
            >
              Dampak Tinggi Saja
            </button>
          </div>
        }
      />

      {/* Category Filter Strip + Active Sector Context */}
      <div className="px-4 py-2.5 border-b border-[#E2E7F0] dark:border-[#232A3B] bg-[#F1F4F9] dark:bg-[#10131C] flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Kategori Ekonomi">
          {CATEGORY_OPTIONS.map((cat) => (
            <button
              key={cat.value}
              type="button"
              aria-pressed={categoryFilter === cat.value}
              onClick={() => setCategoryFilter(cat.value)}
              className={`h-7 px-2.5 rounded-md text-xs font-medium transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6C7CFF]/40 ${
                categoryFilter === cat.value
                  ? 'bg-[#0F172A] dark:bg-[#6C7CFF] text-white'
                  : 'bg-white dark:bg-[#141824] border border-[#E2E7F0] dark:border-[#232A3B] text-[#475569] dark:text-[#8C95AA] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>

        {selectedSector !== 'ALL' && onSelectSector && (
          <div className="flex items-center gap-2 text-xs text-[#4F5FEF] dark:text-[#8D9BFF]">
            <span>
              Filter Sektor Aktif: <strong>{selectedSector}</strong>
            </span>
            <button
              type="button"
              onClick={() => onSelectSector('ALL')}
              className="inline-flex items-center gap-1 text-[11px] text-[#475569] dark:text-[#8C95AA] hover:text-[#0F172A] dark:hover:text-[#F1F5F9] whitespace-nowrap shrink-0"
            >
              <X className="w-3 h-3" />
              <span>Hapus Filter Sektor</span>
            </button>
          </div>
        )}
      </div>

      {loading && rawEvents.length === 0 ? (
        <div className="p-4 space-y-3" aria-busy="true" aria-label="Memuat Kalender Ekonomi Indonesia">
          <div className="h-5 w-1/3 rounded bg-[#E2E7F0] dark:bg-[#1B2030] animate-pulse" />
          <div className="h-10 w-full rounded bg-[#E2E7F0] dark:bg-[#1B2030] animate-pulse" />
          <div className="h-10 w-full rounded bg-[#E2E7F0] dark:bg-[#1B2030] animate-pulse" />
          <div className="h-10 w-full rounded bg-[#E2E7F0] dark:bg-[#1B2030] animate-pulse" />
        </div>
      ) : filteredEvents.length === 0 ? (
        <div className="p-6">
          <EmptyState
            title="Tidak Ada Agenda Ekonomi Sesuai Filter"
            description="Ubah filter waktu, topik, atau hapus filter sektor untuk melihat seluruh jadwal rilis ekonomi Indonesia dan global."
            actionLabel="Tampilkan Semua Jadwal"
            onAction={resetFilters}
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[#E2E7F0] dark:divide-[#232A3B]">
          {/* Left: Chronological Event Schedule (Mobile Card List + Desktop Table) */}
          <div className="lg:col-span-7 min-w-0">
            {/* Mobile Compact List (<640px) */}
            <div className="sm:hidden divide-y divide-[#E2E7F0]/70 dark:divide-[#232A3B]/70">
              {filteredEvents.map((ev) => {
                const isSelected = activeEvent?.id === ev.id;
                const relLabel = describeRelativeDay(ev.daysFromRef);
                const isReleased = ev.status === 'SUDAH_RILIS';
                return (
                  <button
                    key={ev.id}
                    type="button"
                    onClick={() => setSelectedEventId(ev.id)}
                    aria-pressed={isSelected}
                    className={`w-full text-left px-3.5 py-3 space-y-1.5 transition-colors duration-150 ${
                      isSelected
                        ? 'bg-[#6C7CFF]/[0.09] dark:bg-[#6C7CFF]/[0.16]'
                        : 'hover:bg-[#F1F4F9] dark:hover:bg-[#1B2030]/70'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <div className="flex items-center gap-1.5 text-[#475569] dark:text-[#8C95AA]">
                        {isReleased ? (
                          <CheckCircle2 className="w-3 h-3 text-[#1FD195] shrink-0" />
                        ) : (
                          <Clock className="w-3 h-3 text-[#6C7CFF] shrink-0" />
                        )}
                        <span className="font-mono tabular-nums font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                          {formatIndonesianDateShort(ev.date)}
                        </span>
                        <span>({relLabel})</span>
                      </div>
                      <span
                        className={
                          ev.impactLevel === 'HIGH'
                            ? 'font-semibold text-[#D63C49] dark:text-[#F05A66]'
                            : 'font-medium text-[#D97706] dark:text-[#E5A93B]'
                        }
                      >
                        {ev.impactLevel === 'HIGH' ? 'Dampak Tinggi' : 'Dampak Sedang'}
                      </span>
                    </div>

                    <div className="text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] leading-snug">
                      {ev.title}
                    </div>

                    <div className="text-[11px] text-[#475569] dark:text-[#8C95AA]">
                      {ev.institution} · {ev.categoryLabel} · {ev.timeWib}
                    </div>

                    <div className="grid grid-cols-3 gap-2 pt-1 text-[11px] font-mono tabular-nums">
                      <div>
                        <span className="text-[#475569] dark:text-[#8C95AA] font-sans">Sblm: </span>
                        <span>{ev.previousValue}</span>
                      </div>
                      <div>
                        <span className="text-[#475569] dark:text-[#8C95AA] font-sans">Prk: </span>
                        <span>{ev.forecastValue}</span>
                      </div>
                      <div>
                        <span className="text-[#475569] dark:text-[#8C95AA] font-sans">Akt: </span>
                        <span className={ev.actualValue ? 'font-semibold text-[#0D946C] dark:text-[#1FD195]' : 'text-[#475569] dark:text-[#8C95AA]'}>
                          {ev.actualValue ?? 'Menunggu'}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Desktop High-Density Table (>=640px) */}
            <div className="hidden sm:block overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="wt-table-head">
                    <th className="text-left px-3 py-2 font-medium whitespace-nowrap">Tanggal</th>
                    <th className="text-left px-3 py-2 font-medium">Agenda Ekonomi</th>
                    <th className="text-right px-2.5 py-2 font-medium whitespace-nowrap">Sblm</th>
                    <th className="text-right px-2.5 py-2 font-medium whitespace-nowrap">Prk</th>
                    <th className="text-right px-3 py-2 font-medium whitespace-nowrap">Aktual</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredEvents.map((ev) => {
                    const isSelected = activeEvent?.id === ev.id;
                    const relLabel = describeRelativeDay(ev.daysFromRef);
                    const isReleased = ev.status === 'SUDAH_RILIS';
                    return (
                      <tr
                        key={ev.id}
                        onClick={() => setSelectedEventId(ev.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setSelectedEventId(ev.id);
                          }
                        }}
                        tabIndex={0}
                        role="button"
                        aria-pressed={isSelected}
                        data-testid={`calendar-row-${ev.id}`}
                        className={`border-b last:border-b-0 border-[#E2E7F0]/65 dark:border-[#232A3B]/65 cursor-pointer transition-colors duration-120 ${
                          isSelected
                            ? 'bg-[#6C7CFF]/[0.09] dark:bg-[#6C7CFF]/[0.16]'
                            : 'hover:bg-[#F1F4F9] dark:hover:bg-[#1B2030]/70'
                        }`}
                      >
                        <td className="px-3 py-2.5 align-top whitespace-nowrap">
                          <div className="font-mono tabular-nums font-semibold text-[#17263A] dark:text-[#F1F5F9]">
                            {formatIndonesianDateShort(ev.date)}
                          </div>
                          <div className="text-[11px] text-[#52657D] dark:text-[#8C95AA] flex items-center gap-1 mt-0.5">
                            {isReleased ? (
                              <CheckCircle2 className="w-3 h-3 text-[#1FD195] shrink-0" />
                            ) : (
                              <Clock className="w-3 h-3 text-[#6C7CFF] shrink-0" />
                            )}
                            <span>{relLabel}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono">{ev.timeWib}</span>
                          </div>
                        </td>

                        <td className="px-3 py-2.5 align-top">
                          <div className="font-semibold text-[#17263A] dark:text-[#F1F5F9] leading-snug">
                            {ev.title}
                          </div>
                          <div className="text-[11px] text-[#52657D] dark:text-[#8C95AA] flex flex-wrap items-center gap-x-1.5 gap-y-0.5 mt-0.5">
                            <span className="whitespace-nowrap">{ev.institution}</span>
                            <span aria-hidden="true">·</span>
                            <span className="whitespace-nowrap">{ev.categoryLabel}</span>
                            <span aria-hidden="true">·</span>
                            <span
                              className={`whitespace-nowrap ${
                                ev.impactLevel === 'HIGH'
                                  ? 'font-semibold text-[#F05A66]'
                                  : 'font-medium text-[#E5A93B]'
                              }`}
                            >
                              {ev.impactLevel === 'HIGH' ? 'Dampak Tinggi' : 'Dampak Sedang'}
                            </span>
                          </div>
                          <div className="text-[11px] text-[#52657D] dark:text-[#8C95AA] mt-1">
                            Sektor utama:{' '}
                            <span className="text-[#2C3E55] dark:text-[#CBD5E1]">
                              {ev.sectorImpacts.map((s) => s.sectorName).join(', ')}
                            </span>
                          </div>
                        </td>

                        <td className="px-2.5 py-2.5 align-top text-right font-mono tabular-nums text-[#52657D] dark:text-[#8C95AA] whitespace-nowrap">
                          {ev.previousValue}
                        </td>

                        <td className="px-2.5 py-2.5 align-top text-right font-mono tabular-nums text-[#17263A] dark:text-[#F1F5F9] whitespace-nowrap">
                          {ev.forecastValue}
                        </td>

                        <td className="px-3 py-2.5 align-top text-right font-mono tabular-nums whitespace-nowrap">
                          {ev.actualValue ? (
                            <span className="font-semibold text-[#1FD195]">{ev.actualValue}</span>
                          ) : (
                            <span className="text-[#52657D] dark:text-[#8C95AA]">Menunggu</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Right: Plain-Language Explanation & IDX Sector Impact Drawer */}
          <div className="lg:col-span-5 p-4 flex flex-col justify-between gap-4" data-testid="calendar-detail-pane">
            {activeEvent && (
              <div className="space-y-4">
                {/* Event Detail Header */}
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#52657D] dark:text-[#8C95AA]">
                    <Calendar className="w-3.5 h-3.5 text-[#6C7CFF] shrink-0" />
                    <span className="font-semibold text-[#17263A] dark:text-[#F1F5F9]">
                      {formatIndonesianDateShort(activeEvent.date)} ({describeRelativeDay(activeEvent.daysFromRef)})
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{activeEvent.institution}</span>
                    <span aria-hidden="true">·</span>
                    <span
                      className={
                        activeEvent.impactLevel === 'HIGH'
                          ? 'font-semibold text-[#F05A66]'
                          : 'font-medium text-[#E5A93B]'
                      }
                    >
                      {activeEvent.impactLevel === 'HIGH' ? 'Dampak Tinggi' : 'Dampak Sedang'}
                    </span>
                  </div>

                  <h3 className="font-heading text-sm font-bold text-[#17263A] dark:text-[#F1F5F9] leading-snug">
                    {activeEvent.title}
                  </h3>
                </div>

                {/* Hairline 3-column Data Strip */}
                <div className="grid grid-cols-3 border border-[#E2E7F0] dark:border-[#232A3B] rounded-md divide-x divide-[#E2E7F0] dark:divide-[#232A3B] bg-[#F1F4F9] dark:bg-[#10131C]">
                  <div className="px-3 py-2">
                    <div className="text-[11px] text-[#475569] dark:text-[#8C95AA]">Sebelumnya</div>
                    <div className="font-mono tabular-nums text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] mt-0.5">
                      {activeEvent.previousValue}
                    </div>
                  </div>
                  <div className="px-3 py-2">
                    <div className="text-[11px] text-[#475569] dark:text-[#8C95AA]">Perkiraan Pasar</div>
                    <div className="font-mono tabular-nums text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] mt-0.5">
                      {activeEvent.forecastValue}
                    </div>
                  </div>
                  <div className="px-3 py-2">
                    <div className="text-[11px] text-[#475569] dark:text-[#8C95AA]">Aktual</div>
                    <div
                      className={`font-mono tabular-nums text-xs font-semibold mt-0.5 ${
                        activeEvent.actualValue ? 'text-[#0D946C] dark:text-[#1FD195]' : 'text-[#475569] dark:text-[#8C95AA]'
                      }`}
                    >
                      {activeEvent.actualValue ?? 'Belum Rilis'}
                    </div>
                  </div>
                </div>

                {/* Plain Indonesian Explanation */}
                <div className="space-y-2 text-xs">
                  <div>
                    <div className="font-semibold text-[#0F172A] dark:text-[#F1F5F9] mb-1">
                      Apa Artinya? (Bahasa Sederhana)
                    </div>
                    <p className="leading-relaxed text-[#334155] dark:text-[#CBD5E1]">
                      {activeEvent.simpleSummary}
                    </p>
                  </div>
                  <div className="pt-2 border-t border-[#E2E7F0]/75 dark:border-[#232A3B]/75">
                    <span className="font-semibold text-[#4F5FEF] dark:text-[#8D9BFF]">Tips Pantau Investor: </span>
                    <span className="text-[#334155] dark:text-[#CBD5E1] leading-relaxed">
                      {activeEvent.watchTipSimple}
                    </span>
                  </div>
                </div>

                {/* Sector Impacts Breakdown */}
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                    Sektor Saham BEI yang Terdampak
                  </div>

                  <div className="divide-y divide-[#E2E7F0]/75 dark:divide-[#232A3B]/75 border-t border-[#E2E7F0] dark:border-[#232A3B]">
                    {activeEvent.sectorImpacts.map((si) => {
                      const meta = directionMeta(si.direction);
                      const DirIcon = meta.Icon;
                      const isSectorFiltered = selectedSector === si.sectorName;
                      return (
                        <div key={si.sectorCode} className="py-2.5 space-y-1.5">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                              <span className="text-xs font-semibold text-[#17263A] dark:text-[#F1F5F9]">
                                {si.sectorName}
                              </span>
                              <span className={`inline-flex items-center gap-1 text-[11px] font-semibold whitespace-nowrap ${meta.textClass}`}>
                                <DirIcon className="w-3 h-3 shrink-0" />
                                <span>{meta.label}</span>
                              </span>
                            </div>

                            {typeof si.liveAvgChangePct === 'number' && (
                              <span
                                className={`text-[11px] font-mono tabular-nums font-semibold whitespace-nowrap shrink-0 ${
                                  si.liveAvgChangePct >= 0 ? 'text-[#1FD195]' : 'text-[#F05A66]'
                                }`}
                              >
                                Sektor {formatPct(si.liveAvgChangePct)}
                              </span>
                            )}
                          </div>

                          <p className="text-xs leading-relaxed text-[#52657D] dark:text-[#8C95AA]">
                            {si.reasonSimple}
                          </p>

                          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11px]">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[#52657D] dark:text-[#8C95AA]">Contoh saham:</span>
                              {si.exampleSymbols.map((sym, idx) => (
                                <React.Fragment key={sym}>
                                  {idx > 0 && <span className="text-[#52657D]/60" aria-hidden="true">·</span>}
                                  <Link
                                    to={`/stocks/${sym}`}
                                    className="font-mono font-semibold text-[#6C7CFF] hover:underline"
                                  >
                                    {sym}
                                  </Link>
                                </React.Fragment>
                              ))}
                            </div>

                            {onSelectSector && (
                              <button
                                type="button"
                                onClick={() => handleHighlightHeatmap(si.sectorName)}
                                className={`inline-flex items-center gap-1 font-medium whitespace-nowrap shrink-0 ${
                                  isSectorFiltered
                                    ? 'text-[#1FD195] font-semibold'
                                    : 'text-[#6C7CFF] hover:underline'
                                }`}
                              >
                                <span>
                                  {isSectorFiltered ? 'Sedang Disorot (Reset)' : 'Sorot di Peta Panas'}
                                </span>
                                <ArrowUpRight className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            <div className="pt-2 border-t border-[#D6E0EB] dark:border-[#26384D] text-[11px] text-[#52657D] dark:text-[#8C95AA] flex flex-wrap items-center justify-between gap-2">
              <span>Sumber acuan: Bank Indonesia, BPS, Kemenkeu, BEI &amp; The Fed</span>
              {calendarData?.usdIdr && (
                <span className="font-mono tabular-nums">
                  Kurs acuan: Rp {calendarData.usdIdr.rate.toLocaleString('id-ID', { maximumFractionDigits: 0 })}
                </span>
              )}
            </div>
          </div>
        </div>
      )}
    </Panel>
  );
}
