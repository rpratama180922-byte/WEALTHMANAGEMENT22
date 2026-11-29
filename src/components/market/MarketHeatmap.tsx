import React, { useMemo, useState, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import * as d3 from 'd3';
import { RotateCcw } from 'lucide-react';
import { useTerminal, type StockSummary } from '../../context/TerminalContext.tsx';
import { Panel, SectionHeader, TableSkeleton, EmptyState, SegmentedControl } from '../ui/TerminalPrimitives.tsx';
import { formatIDR, formatCompactIDR, formatPct } from '../../lib/finance.ts';
import {
  buildHeatmapHierarchyData,
  getHeatmapTilePalette,
  type HeatmapRootData,
  type HeatmapSectorGroup,
  type HeatmapSizeMetric,
  type HeatmapStockLeaf,
} from '../../lib/heatmap.ts';

type AnyHeatmapNode = HeatmapRootData | HeatmapSectorGroup | HeatmapStockLeaf;

interface HoveredStockState {
  stock: HeatmapStockLeaf;
  x: number;
  y: number;
}

export function MarketHeatmap({
  stocks,
  loading = false,
  sectorFilter: controlledSectorFilter,
  onSectorFilterChange,
}: {
  stocks: StockSummary[];
  loading?: boolean;
  sectorFilter?: string;
  onSectorFilterChange?: (sector: string) => void;
}) {
  const { theme } = useTerminal();
  const navigate = useNavigate();
  const isDark = theme === 'dark';

  const [sizeBy, setSizeBy] = useState<HeatmapSizeMetric>('marketCap');
  const [internalSectorFilter, setInternalSectorFilter] = useState<string>('ALL');
  const sectorFilter = controlledSectorFilter ?? internalSectorFilter;
  const setSectorFilter = (next: string | ((prev: string) => string)) => {
    const resolved = typeof next === 'function' ? next(sectorFilter) : next;
    if (onSectorFilterChange) onSectorFilterChange(resolved);
    else setInternalSectorFilter(resolved);
  };
  const [hovered, setHovered] = useState<HoveredStockState | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const [dims, setDims] = useState<{ width: number; height: number }>({ width: 1100, height: 420 });

  const hasData = stocks.length > 0;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateDims = () => {
      const w = Math.max(240, Math.floor(el.clientWidth));
      const h = w < 640 ? 340 : 420;
      setDims((prev) => (prev.width === w && prev.height === h ? prev : { width: w, height: h }));
    };

    updateDims();
    const obs = new ResizeObserver(updateDims);
    obs.observe(el);
    return () => obs.disconnect();
  }, [hasData, loading, sectorFilter]);

  const allSectors = useMemo(() => {
    const set = new Set(stocks.map((s) => s.sectorName));
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [stocks]);

  const hierarchyData = useMemo(
    () => buildHeatmapHierarchyData(stocks, sizeBy, sectorFilter),
    [stocks, sizeBy, sectorFilter]
  );

  const layout = useMemo(() => {
    if (hierarchyData.sectors.length === 0) {
      return { sectorNodes: [], leafNodes: [] };
    }

    const root = d3
      .hierarchy<AnyHeatmapNode>(hierarchyData)
      .sum((d) => (d.kind === 'stock' ? d.sizeValue : 0))
      .sort((a, b) => (b.value ?? 0) - (a.value ?? 0));

    const treemap = d3
      .treemap<AnyHeatmapNode>()
      .tile(d3.treemapSquarify.ratio(1.28))
      .size([dims.width, dims.height])
      .paddingOuter(4)
      .paddingTop(22)
      .paddingInner(2);

    const laidOut = treemap(root);
    const sectorNodes = (laidOut.children ?? []) as Array<d3.HierarchyRectangularNode<HeatmapSectorGroup>>;
    const leafNodes = laidOut.leaves() as Array<d3.HierarchyRectangularNode<HeatmapStockLeaf>>;

    return { sectorNodes, leafNodes };
  }, [hierarchyData, dims.width, dims.height]);

  const tooltipStyle = useMemo(() => {
    if (!hovered) return undefined;
    const tooltipW = 248;
    const tooltipH = 156;
    const preferRight = hovered.x + 14 + tooltipW <= dims.width;
    const left = preferRight ? hovered.x + 14 : Math.max(8, hovered.x - tooltipW - 14);
    const preferBelow = hovered.y + 14 + tooltipH <= dims.height;
    const top = preferBelow ? hovered.y + 14 : Math.max(8, hovered.y - tooltipH - 14);
    return { left: `${left}px`, top: `${top}px`, width: `${tooltipW}px` };
  }, [hovered, dims.width, dims.height]);

  const handleMouseMoveStock = (e: React.MouseEvent<SVGGElement>, stock: HeatmapStockLeaf) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    setHovered({
      stock,
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    });
  };

  return (
    <Panel>
      <SectionHeader
        title="Sector Heatmap — Peta Pergerakan Saham BEI"
        meta={[
          `${hierarchyData.sectors.length} Sektor`,
          `${layout.leafNodes.length} Emiten`,
          `${hierarchyData.gainers} Naik · ${hierarchyData.unchanged} Tetap · ${hierarchyData.losers} Turun`,
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {sectorFilter !== 'ALL' && (
              <button
                type="button"
                onClick={() => setSectorFilter('ALL')}
                className="wt-btn-secondary"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Semua Sektor</span>
              </button>
            )}

            <label htmlFor="heatmap-sector-filter" className="sr-only">
              Filter sektor heatmap BEI
            </label>
            <select
              id="heatmap-sector-filter"
              value={sectorFilter}
              onChange={(e) => setSectorFilter(e.target.value)}
              className="wt-select max-w-[190px]"
            >
              <option value="ALL">Semua Sektor IDX-IC</option>
              {allSectors.map((sec) => (
                <option key={sec} value={sec}>
                  {sec}
                </option>
              ))}
            </select>

            <SegmentedControl
              value={sizeBy}
              onChange={setSizeBy}
              ariaLabel="Basis ukuran kotak heatmap"
              options={[
                { value: 'marketCap', label: 'Kapitalisasi' },
                { value: 'tradingValue', label: 'Nilai Transaksi' },
              ]}
            />
          </div>
        }
      />

      <div className="p-3 space-y-3">
        {loading && stocks.length === 0 ? (
          <TableSkeleton rows={6} cols={5} />
        ) : layout.leafNodes.length === 0 ? (
          <EmptyState
            title="Data Heatmap Tidak Tersedia"
            description="Belum ada data emiten pada sektor yang dipilih untuk ditampilkan pada peta panas."
            actionLabel={sectorFilter !== 'ALL' ? 'Tampilkan Semua Sektor' : undefined}
            onAction={sectorFilter !== 'ALL' ? () => setSectorFilter('ALL') : undefined}
          />
        ) : (
          <>
            <div
              ref={containerRef}
              data-testid="market-heatmap-container"
              className="relative w-full overflow-hidden rounded-md border border-[#E2E7F0] dark:border-[#232A3B] bg-[#F1F4F9] dark:bg-[#0B0D13]"
              onMouseLeave={() => setHovered(null)}
            >
              <svg
                width={dims.width}
                height={dims.height}
                viewBox={`0 0 ${dims.width} ${dims.height}`}
                className="block select-none"
                role="img"
                aria-label="Peta panas kinerja sektor dan saham Bursa Efek Indonesia"
                data-testid="market-heatmap-svg"
              >
                {/* Sector groups */}
                <defs>
                  {layout.sectorNodes.map((secNode, idx) => {
                    const sw = Math.max(0, secNode.x1 - secNode.x0);
                    const pctReserve = sw >= 120 ? 52 : 6;
                    return (
                      <clipPath key={`clip-${secNode.data.sectorCode}-${idx}`} id={`heatmap-sec-clip-${idx}`}>
                        <rect
                          x={secNode.x0 + 4}
                          y={secNode.y0 + 1}
                          width={Math.max(0, sw - 8 - pctReserve)}
                          height={20}
                        />
                      </clipPath>
                    );
                  })}
                </defs>
                {layout.sectorNodes.map((secNode, idx) => {
                  const sw = Math.max(0, secNode.x1 - secNode.x0);
                  const sh = Math.max(0, secNode.y1 - secNode.y0);
                  const secData = secNode.data;
                  const canShowTitle = sw >= 56 && sh >= 26;
                  const secPerfText = formatPct(secData.weightedChangePct, 2);
                  const isPos = secData.weightedChangePct >= 0;

                  return (
                    <g key={secData.name} data-sector={secData.sectorCode}>
                      <rect
                        x={secNode.x0}
                        y={secNode.y0}
                        width={sw}
                        height={sh}
                        rx={3}
                        fill={isDark ? '#101C2D' : '#EEF2F7'}
                        stroke={isDark ? '#26384D' : '#CBD5E1'}
                        strokeWidth={1}
                      />
                      {canShowTitle && (
                        <g
                          role="button"
                          tabIndex={0}
                          aria-label={`Filter sektor ${secData.name} (${secPerfText})`}
                          className="cursor-pointer"
                          onClick={() =>
                            setSectorFilter((prev) => (prev === secData.name ? 'ALL' : secData.name))
                          }
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setSectorFilter((prev) => (prev === secData.name ? 'ALL' : secData.name));
                            }
                          }}
                        >
                          <rect
                            x={secNode.x0 + 1}
                            y={secNode.y0 + 1}
                            width={Math.max(0, sw - 2)}
                            height={20}
                            fill={isDark ? '#15243A' : '#E4EAF2'}
                          />
                          <text
                            x={secNode.x0 + 6}
                            y={secNode.y0 + 14}
                            fontSize={10.5}
                            fontWeight={600}
                            fontFamily='"Plus Jakarta Sans", sans-serif'
                            fill={isDark ? '#D5DFEC' : '#17263A'}
                            clipPath={`url(#heatmap-sec-clip-${idx})`}
                          >
                            {sw >= 155
                              ? secData.name
                              : secData.sectorCode.replace(/^IDX/, '')}
                          </text>
                          {sw >= 120 && (
                            <text
                              x={secNode.x1 - 6}
                              y={secNode.y0 + 14}
                              textAnchor="end"
                              fontSize={10}
                              fontWeight={600}
                              fontFamily='"JetBrains Mono", monospace'
                              fill={
                                Math.abs(secData.weightedChangePct) < 0.01
                                  ? isDark
                                    ? '#8C95AA'
                                    : '#52657D'
                                  : isPos
                                    ? '#1FD195'
                                    : '#F05A66'
                              }
                            >
                              {secPerfText}
                            </text>
                          )}
                        </g>
                      )}
                    </g>
                  );
                })}

                {/* Stock leaf tiles */}
                {layout.leafNodes.map((leaf) => {
                  const s = leaf.data;
                  const w = Math.max(0, leaf.x1 - leaf.x0);
                  const h = Math.max(0, leaf.y1 - leaf.y0);
                  if (w < 2 || h < 2) return null;

                  const palette = getHeatmapTilePalette(s.changePct, isDark);
                  const isHovered = hovered?.stock.symbol === s.symbol;
                  const cx = leaf.x0 + w / 2;
                  const cy = leaf.y0 + h / 2;

                  const showTicker = w >= 28 && h >= 17;
                  const showPct = w >= 52 && h >= 36;
                  const showPrice = w >= 92 && h >= 58;
                  const tickerSize = w >= 120 && h >= 72 ? 14 : w >= 72 && h >= 44 ? 12 : w >= 38 ? 10 : 8.5;

                  return (
                    <g
                      key={s.symbol}
                      role="button"
                      tabIndex={0}
                      data-testid={`heatmap-tile-${s.symbol}`}
                      aria-label={`${s.symbol} ${s.name}, ${formatIDR(s.close)}, ${formatPct(s.changePct)}`}
                      className="cursor-pointer focus:outline-none"
                      onMouseEnter={(e) => handleMouseMoveStock(e, s)}
                      onMouseMove={(e) => handleMouseMoveStock(e, s)}
                      onClick={() => navigate(`/stocks/${s.symbol}`)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          navigate(`/stocks/${s.symbol}`);
                        }
                      }}
                    >
                      <rect
                        x={leaf.x0}
                        y={leaf.y0}
                        width={w}
                        height={h}
                        rx={2}
                        fill={palette.fill}
                        stroke={isHovered ? '#6C7CFF' : palette.stroke}
                        strokeWidth={isHovered ? 2 : 1}
                        opacity={hovered && !isHovered ? 0.9 : 1}
                      />

                      {showTicker && (
                        <text
                          x={cx}
                          y={showPrice ? cy - 8 : showPct ? cy - 3 : cy + 3.5}
                          textAnchor="middle"
                          fontSize={tickerSize}
                          fontWeight={700}
                          fontFamily='"JetBrains Mono", monospace'
                          fill={palette.textPrimary}
                          pointerEvents="none"
                        >
                          {s.symbol}
                        </text>
                      )}

                      {showPct && (
                        <text
                          x={cx}
                          y={showPrice ? cy + 8 : cy + 11}
                          textAnchor="middle"
                          fontSize={w >= 100 && h >= 64 ? 11.5 : 10}
                          fontWeight={600}
                          fontFamily='"JetBrains Mono", monospace'
                          fill={palette.textPrimary}
                          pointerEvents="none"
                        >
                          {formatPct(s.changePct)}
                        </text>
                      )}

                      {showPrice && (
                        <text
                          x={cx}
                          y={cy + 23}
                          textAnchor="middle"
                          fontSize={10}
                          fontFamily='"JetBrains Mono", monospace'
                          fill={palette.textSecondary}
                          pointerEvents="none"
                        >
                          {formatIDR(s.close)}
                        </text>
                      )}
                    </g>
                  );
                })}
              </svg>

              {/* Floating Hover Inspector Tooltip */}
              {hovered && (
                <div
                  style={tooltipStyle}
                  className="pointer-events-none absolute z-20 rounded-md border border-[#E2E7F0] dark:border-[#323C54] bg-white/95 dark:bg-[#10131C]/95 backdrop-blur-sm p-2.5 shadow-lg text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-bold text-[#4F5FEF] dark:text-[#6C7CFF]">{hovered.stock.symbol}</span>
                    <span
                      className={`font-mono tabular-nums font-semibold ${
                        hovered.stock.changePct >= 0 ? 'text-[#0D946C] dark:text-[#1FD195]' : 'text-[#D63C49] dark:text-[#F05A66]'
                      }`}
                    >
                      {formatPct(hovered.stock.changePct)}
                    </span>
                  </div>
                  <div className="text-[11px] font-medium text-[#0F172A] dark:text-[#F1F5F9] truncate mt-0.5">
                    {hovered.stock.name}
                  </div>
                  <div className="text-[10px] text-[#475569] dark:text-[#8C95AA] truncate">
                    {hovered.stock.sectorName}
                  </div>
                  <div className="mt-2 pt-1.5 border-t border-[#E2E7F0] dark:border-[#232A3B] grid grid-cols-2 gap-x-2 gap-y-1 text-[11px]">
                    <span className="text-[#475569] dark:text-[#8C95AA]">Harga</span>
                    <span className="text-right font-mono tabular-nums font-medium">
                      {formatIDR(hovered.stock.close)}
                    </span>
                    <span className="text-[#475569] dark:text-[#8C95AA]">Kapitalisasi</span>
                    <span className="text-right font-mono tabular-nums">
                      {formatCompactIDR(hovered.stock.marketCap)}
                    </span>
                    <span className="text-[#475569] dark:text-[#8C95AA]">Nilai Transaksi</span>
                    <span className="text-right font-mono tabular-nums">
                      {formatCompactIDR(hovered.stock.tradingValue)}
                    </span>
                    {hovered.stock.per !== null && (
                      <>
                        <span className="text-[#475569] dark:text-[#8C95AA]">PER</span>
                        <span className="text-right font-mono tabular-nums">
                          {hovered.stock.per.toFixed(1)}x
                        </span>
                      </>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Color Scale Legend & Interaction Hint */}
            <div className="flex flex-wrap items-center justify-between gap-3 text-[11px] text-[#475569] dark:text-[#8C95AA]">
              <div className="flex items-center gap-2">
                <span>Kinerja Harian:</span>
                <div className="flex items-center gap-1 font-mono tabular-nums">
                  <span>-4%</span>
                  <div
                    className="h-2.5 w-36 rounded-sm border border-[#E2E7F0] dark:border-[#232A3B]"
                    style={{
                      background: isDark
                        ? 'linear-gradient(90deg, #9B1C2E 0%, #C93B47 28%, #243449 50%, #168567 72%, #0F6A52 100%)'
                        : 'linear-gradient(90deg, #B42318 0%, #D9434E 28%, #E2E7F0 50%, #1C9C77 72%, #0D7557 100%)',
                    }}
                    aria-hidden="true"
                  />
                  <span>+4%</span>
                </div>
              </div>
              <span>
                Klik kotak saham untuk detail emiten · Klik tajuk sektor untuk memperbesar sektor
              </span>
            </div>
          </>
        )}
      </div>
    </Panel>
  );
}
