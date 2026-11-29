import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import * as d3 from 'd3';
import { ArrowUpRight, ArrowDownRight, X } from 'lucide-react';
import { useTerminal, type StockSummary } from '../../context/TerminalContext.tsx';
import { Panel, SectionHeader, TableSkeleton, EmptyState, SegmentedControl } from '../ui/TerminalPrimitives.tsx';
import { formatCompactIDR, formatIDR, formatPct } from '../../lib/finance.ts';
import { getHeatmapTilePalette } from '../../lib/heatmap.ts';
import {
  buildSectorDistributionMatrix,
  getDistributionCellPalette,
  type SectorDistributionCell,
  type SectorPerformanceRow,
  type SectorSortKey,
} from '../../lib/sectorHeatmap.ts';

type HeatmapViewMode = 'distribution' | 'treemap';

interface HoveredCellState {
  cell: SectorDistributionCell;
  x: number;
  y: number;
}

interface HoveredSectorTileState {
  sector: SectorPerformanceRow;
  x: number;
  y: number;
}

const SORT_LABELS: Record<SectorSortKey, string> = {
  weightedChangePct: 'Bobot Kap.',
  avgChangePct: 'Rata-rata',
  breadthRatio: 'Breadth Naik',
  totalMarketCap: 'Kapitalisasi',
};

export function SectorDistributionHeatmap({
  stocks,
  loading = false,
}: {
  stocks: StockSummary[];
  loading?: boolean;
}) {
  const { theme } = useTerminal();
  const isDark = theme === 'dark';

  const [viewMode, setViewMode] = useState<HeatmapViewMode>('distribution');
  const [sortBy, setSortBy] = useState<SectorSortKey>('weightedChangePct');
  const [selectedSectorCode, setSelectedSectorCode] = useState<string | null>(null);
  const [selectedBucketKey, setSelectedBucketKey] = useState<string | null>(null);
  const [hoveredCell, setHoveredCell] = useState<HoveredCellState | null>(null);
  const [hoveredTile, setHoveredTile] = useState<HoveredSectorTileState | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState<number>(1060);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const update = () => {
      const w = Math.max(240, Math.floor(el.clientWidth));
      setContainerWidth((prev) => (prev === w ? prev : w));
    };

    update();
    const obs = new ResizeObserver(update);
    obs.observe(el);
    return () => obs.disconnect();
  }, [stocks.length, loading, viewMode]);

  const matrix = useMemo(
    () => buildSectorDistributionMatrix(stocks, sortBy),
    [stocks, sortBy]
  );

  // Dimensions for D3 Distribution Matrix SVG (860px min ensures 0 label collisions on mobile scroll)
  const isCompactWidth = containerWidth < 860;
  const svgWidth = isCompactWidth ? 860 : containerWidth;
  const margin = { top: 44, right: 154, bottom: 34, left: 196 };
  const rowHeight = 36;
  const matrixSvgHeight = margin.top + Math.max(1, matrix.sectors.length) * rowHeight + margin.bottom;
  const innerWidth = Math.max(460, svgWidth - margin.left - margin.right);
  const innerHeight = Math.max(120, matrixSvgHeight - margin.top - margin.bottom);

  const matrixScales = useMemo(() => {
    const xScale = d3
      .scaleBand<string>()
      .domain(matrix.buckets.map((b) => b.key))
      .range([0, innerWidth])
      .paddingInner(0.08)
      .paddingOuter(0.02);

    const yScale = d3
      .scaleBand<string>()
      .domain(matrix.sectors.map((s) => s.sectorCode))
      .range([0, innerHeight])
      .paddingInner(0.14)
      .paddingOuter(0.06);

    return { xScale, yScale };
  }, [matrix.buckets, matrix.sectors, innerWidth, innerHeight]);

  // Layout for D3 Sector Treemap SVG (dampened power scaling keeps all 11 sectors readable)
  const treemapHeight = containerWidth < 640 ? 330 : 390;
  const treemapWidth = containerWidth;
  const treemapNodes = useMemo(() => {
    if (matrix.sectors.length === 0) return [];
    type TreemapNodeDatum =
      | { kind: 'root'; children: Array<{ kind: 'sector'; sector: SectorPerformanceRow; value: number }> }
      | { kind: 'sector'; sector: SectorPerformanceRow; value: number };

    const rootDatum: TreemapNodeDatum = {
      kind: 'root',
      children: matrix.sectors.map((sec) => ({
        kind: 'sector' as const,
        sector: sec,
        value: Math.max(Math.pow(Math.max(sec.totalMarketCap, 1), 0.45), 1),
      })),
    };

    const root = d3
      .hierarchy<TreemapNodeDatum>(rootDatum)
      .sum((d) => (d.kind === 'sector' ? d.value : 0))
      .sort((a, b) => (b.value ?? 0) - (a.value ?? 0));

    const laidOut = d3
      .treemap<TreemapNodeDatum>()
      .tile(d3.treemapSquarify.ratio(1.3))
      .size([treemapWidth, treemapHeight])
      .paddingOuter(4)
      .paddingInner(3)(root);

    return laidOut.leaves() as Array<
      d3.HierarchyRectangularNode<{ kind: 'sector'; sector: SectorPerformanceRow; value: number }>
    >;
  }, [matrix.sectors, treemapWidth, treemapHeight]);

  const activeSector = useMemo(
    () =>
      selectedSectorCode
        ? matrix.sectors.find((s) => s.sectorCode === selectedSectorCode) ?? null
        : null,
    [matrix.sectors, selectedSectorCode]
  );

  const activeCell = useMemo(() => {
    if (!activeSector || !selectedBucketKey) return null;
    return activeSector.cells.find((c) => c.bucketKey === selectedBucketKey) ?? null;
  }, [activeSector, selectedBucketKey]);

  const cellTooltipStyle = useMemo(() => {
    if (!hoveredCell) return undefined;
    const tooltipW = 264;
    const tooltipH = 180;
    const preferRight = hoveredCell.x + 14 + tooltipW <= containerWidth;
    const left = preferRight ? hoveredCell.x + 14 : Math.max(8, hoveredCell.x - tooltipW - 14);
    const preferBelow = hoveredCell.y + 14 + tooltipH <= matrixSvgHeight;
    const top = preferBelow ? hoveredCell.y + 14 : Math.max(8, hoveredCell.y - tooltipH - 14);
    return { left: `${left}px`, top: `${top}px`, width: `${tooltipW}px` };
  }, [hoveredCell, containerWidth, matrixSvgHeight]);

  const tileTooltipStyle = useMemo(() => {
    if (!hoveredTile) return undefined;
    const tooltipW = 264;
    const tooltipH = 165;
    const preferRight = hoveredTile.x + 14 + tooltipW <= treemapWidth;
    const left = preferRight ? hoveredTile.x + 14 : Math.max(8, hoveredTile.x - tooltipW - 14);
    const preferBelow = hoveredTile.y + 14 + tooltipH <= treemapHeight;
    const top = preferBelow ? hoveredTile.y + 14 : Math.max(8, hoveredTile.y - tooltipH - 14);
    return { left: `${left}px`, top: `${top}px`, width: `${tooltipW}px` };
  }, [hoveredTile, treemapWidth, treemapHeight]);

  const handleCellHover = (e: React.MouseEvent<SVGGElement>, cell: SectorDistributionCell) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    setHoveredCell({
      cell,
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    });
  };

  const handleTileHover = (e: React.MouseEvent<SVGGElement>, sector: SectorPerformanceRow) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    setHoveredTile({
      sector,
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    });
  };

  const handleSelectCell = (cell: SectorDistributionCell) => {
    if (selectedSectorCode === cell.sectorCode && selectedBucketKey === cell.bucketKey) {
      setSelectedSectorCode(null);
      setSelectedBucketKey(null);
    } else {
      setSelectedSectorCode(cell.sectorCode);
      setSelectedBucketKey(cell.bucketKey);
    }
  };

  const handleSelectSectorRow = (sectorCode: string) => {
    if (selectedSectorCode === sectorCode && !selectedBucketKey) {
      setSelectedSectorCode(null);
    } else {
      setSelectedSectorCode(sectorCode);
      setSelectedBucketKey(null);
    }
  };

  return (
    <Panel testId="markets-sectoral-heatmap">
      <SectionHeader
        title="Sectoral Performance Heatmap — Sebaran Gain & Loss Harian"
        meta={[
          `${matrix.sectors.length} Sektor IDX-IC`,
          `${matrix.totalStocks} Emiten`,
          `${matrix.totalGainers} Naik · ${matrix.totalUnchanged} Tetap · ${matrix.totalLosers} Turun`,
          `Rata-rata Tertimbang ${formatPct(matrix.overallWeightedChangePct)}`,
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {viewMode === 'distribution' && (
              <div className="flex items-center gap-1.5 text-xs">
                <label htmlFor="sector-heatmap-sort" className="text-[#475569] dark:text-[#8C95AA] whitespace-nowrap">
                  Urutkan:
                </label>
                <select
                  id="sector-heatmap-sort"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SectorSortKey)}
                  className="wt-select"
                >
                  {(Object.keys(SORT_LABELS) as SectorSortKey[]).map((key) => (
                    <option key={key} value={key}>
                      {SORT_LABELS[key]}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <SegmentedControl
              value={viewMode}
              onChange={(next) => {
                setViewMode(next);
                if (next === 'distribution') setHoveredTile(null);
                else setHoveredCell(null);
              }}
              ariaLabel="Mode tampilan peta panas sektor"
              options={[
                { value: 'distribution', label: 'Distribusi Return' },
                { value: 'treemap', label: 'Treemap Sektor' },
              ]}
            />
          </div>
        }
      />

      <div className="p-3 space-y-3">
        {loading && stocks.length === 0 ? (
          <TableSkeleton rows={7} cols={6} />
        ) : matrix.sectors.length === 0 ? (
          <EmptyState
            title="Data Sektor BEI Belum Tersedia"
            description="Sinkronkan data pasar BEI untuk menampilkan peta panas kinerja dan distribusi gain/loss sektoral."
          />
        ) : (
          <>
            <div
              ref={containerRef}
              className="relative w-full overflow-x-auto rounded-md border border-[#E2E7F0] dark:border-[#232A3B] bg-[#F1F4F9] dark:bg-[#0B0D13]"
              onMouseLeave={() => {
                setHoveredCell(null);
                setHoveredTile(null);
              }}
            >
              {viewMode === 'distribution' ? (
                <svg
                  width={svgWidth}
                  height={matrixSvgHeight}
                  viewBox={`0 0 ${svgWidth} ${matrixSvgHeight}`}
                  className="block select-none"
                  role="img"
                  aria-label="Peta panas D3 distribusi gain dan loss harian seluruh sektor industri BEI"
                  data-testid="sector-distribution-svg"
                >
                  {/* Column Headers (7 Return Distribution Buckets) */}
                  <g transform={`translate(${margin.left}, 0)`}>
                    {matrix.buckets.map((b) => {
                      const bx = matrixScales.xScale(b.key) ?? 0;
                      const bw = matrixScales.xScale.bandwidth();
                      const totalInBucket = matrix.bucketTotals[b.key] ?? 0;
                      const headerColor =
                        b.polarity === 'neg'
                          ? isDark ? '#F05A66' : '#D63C49'
                          : b.polarity === 'pos'
                            ? isDark ? '#1FD195' : '#0D946C'
                            : isDark
                              ? '#8C95AA'
                              : '#475569';
                      return (
                        <g key={b.key} transform={`translate(${bx}, 0)`}>
                          <text
                            x={bw / 2}
                            y={18}
                            textAnchor="middle"
                            fontSize={10.5}
                            fontWeight={700}
                            fontFamily='"JetBrains Mono", monospace'
                            fill={headerColor}
                          >
                            {b.shortLabel}
                          </text>
                          <text
                            x={bw / 2}
                            y={32}
                            textAnchor="middle"
                            fontSize={9.5}
                            fontFamily='"Plus Jakarta Sans", sans-serif'
                            fill={isDark ? '#8C95AA' : '#475569'}
                          >
                            {totalInBucket} emiten
                          </text>
                        </g>
                      );
                    })}
                  </g>

                  {/* Right Summary Headers */}
                  <text
                    x={margin.left + innerWidth + 46}
                    y={18}
                    textAnchor="middle"
                    fontSize={10}
                    fontWeight={600}
                    fontFamily='"Plus Jakarta Sans", sans-serif'
                    fill={isDark ? '#8C95AA' : '#475569'}
                  >
                    Return Sektor
                  </text>
                  <text
                    x={margin.left + innerWidth + 118}
                    y={18}
                    textAnchor="middle"
                    fontSize={10}
                    fontWeight={600}
                    fontFamily='"Plus Jakarta Sans", sans-serif'
                    fill={isDark ? '#8C95AA' : '#475569'}
                  >
                    Naik / Turun
                  </text>
                  <text
                    x={12}
                    y={18}
                    fontSize={10.5}
                    fontWeight={600}
                    fontFamily='"Plus Jakarta Sans", sans-serif'
                    fill={isDark ? '#8C95AA' : '#475569'}
                  >
                    Sektor Industri IDX-IC
                  </text>

                  {/* Hairline Header Divider */}
                  <line
                    x1={10}
                    x2={svgWidth - 10}
                    y1={margin.top - 4}
                    y2={margin.top - 4}
                    stroke={isDark ? '#232A3B' : '#E2E7F0'}
                    strokeWidth={1}
                  />

                  {/* Sector Rows + D3 Heatmap Cells */}
                  <g transform={`translate(0, ${margin.top})`}>
                    {matrix.sectors.map((sec) => {
                      const ry = matrixScales.yScale(sec.sectorCode) ?? 0;
                      const rh = matrixScales.yScale.bandwidth();
                      const isRowSelected = selectedSectorCode === sec.sectorCode;
                      const summaryPalette = getHeatmapTilePalette(sec.weightedChangePct, isDark);
                      const breadthWidth = 54;
                      const upW = sec.stockCount > 0 ? (sec.gainers / sec.stockCount) * breadthWidth : 0;
                      const flatW = sec.stockCount > 0 ? (sec.unchanged / sec.stockCount) * breadthWidth : 0;
                      const downW = Math.max(0, breadthWidth - upW - flatW);

                      return (
                        <g key={sec.sectorCode} data-testid={`sector-dist-row-${sec.sectorCode}`}>
                          {/* Subtle Selected Row Highlight */}
                          {isRowSelected && (
                            <rect
                              x={4}
                              y={ry - 2}
                              width={svgWidth - 8}
                              height={rh + 4}
                              rx={3}
                              fill={isDark ? 'rgba(57,120,232,0.12)' : 'rgba(57,120,232,0.08)'}
                              stroke="#6C7CFF"
                              strokeWidth={1}
                            />
                          )}

                          {/* Clickable Sector Label on Y-axis */}
                          <g
                            role="button"
                            tabIndex={0}
                            className="cursor-pointer"
                            aria-label={`Pilih sektor ${sec.sectorName}`}
                            onClick={() => handleSelectSectorRow(sec.sectorCode)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                handleSelectSectorRow(sec.sectorCode);
                              }
                            }}
                          >
                            <text
                              x={12}
                              y={ry + rh / 2 + 1}
                              fontSize={11.5}
                              fontWeight={600}
                              fontFamily='"Plus Jakarta Sans", sans-serif'
                              fill={isDark ? '#F1F5F9' : '#0F172A'}
                            >
                              {sec.sectorName.length > 23
                                ? `${sec.sectorName.slice(0, 22)}…`
                                : sec.sectorName}
                            </text>
                            <text
                              x={12}
                              y={ry + rh / 2 + 13}
                              fontSize={9.5}
                              fontFamily='"JetBrains Mono", monospace'
                              fill={isDark ? '#8C95AA' : '#475569'}
                            >
                              {sec.stockCount} emiten · {formatCompactIDR(sec.totalMarketCap)}
                            </text>
                          </g>

                          {/* 7 Distribution Bucket Cells */}
                          <g transform={`translate(${margin.left}, ${ry})`}>
                            {sec.cells.map((cell) => {
                              const cx = matrixScales.xScale(cell.bucketKey) ?? 0;
                              const cw = matrixScales.xScale.bandwidth();
                              const pal = getDistributionCellPalette(
                                cell.polarity,
                                cell.sharePct,
                                cell.count,
                                isDark
                              );
                              const isCellHovered =
                                hoveredCell?.cell.sectorCode === cell.sectorCode &&
                                hoveredCell?.cell.bucketKey === cell.bucketKey;
                              const isCellSelected =
                                selectedSectorCode === cell.sectorCode &&
                                selectedBucketKey === cell.bucketKey;
                              const tickerLine =
                                cell.stocks.length > 0
                                  ? cell.stocks
                                      .slice(0, cw >= 78 ? 2 : 1)
                                      .map((st) => st.symbol)
                                      .join(', ') + (cell.stocks.length > (cw >= 78 ? 2 : 1) ? '+' : '')
                                  : '';

                              return (
                                <g
                                  key={cell.bucketKey}
                                  role="button"
                                  tabIndex={cell.count > 0 ? 0 : -1}
                                  data-testid={`dist-cell-${cell.sectorCode}-${cell.bucketKey}`}
                                  aria-label={`${sec.sectorName}, ${cell.bucketLabel}: ${cell.count} emiten`}
                                  className={cell.count > 0 ? 'cursor-pointer' : 'cursor-default'}
                                  onMouseEnter={(e) => {
                                    if (cell.count > 0) handleCellHover(e, cell);
                                  }}
                                  onMouseMove={(e) => {
                                    if (cell.count > 0) handleCellHover(e, cell);
                                  }}
                                  onClick={() => {
                                    if (cell.count > 0) handleSelectCell(cell);
                                    else handleSelectSectorRow(sec.sectorCode);
                                  }}
                                  onKeyDown={(e) => {
                                    if ((e.key === 'Enter' || e.key === ' ') && cell.count > 0) {
                                      e.preventDefault();
                                      handleSelectCell(cell);
                                    }
                                  }}
                                >
                                  <rect
                                    x={cx}
                                    y={0}
                                    width={cw}
                                    height={rh}
                                    rx={3}
                                    fill={pal.fill}
                                    stroke={isCellSelected || isCellHovered ? '#6C7CFF' : pal.stroke}
                                    strokeWidth={isCellSelected || isCellHovered ? 1.8 : 1}
                                  />
                                  {cell.count > 0 ? (
                                    <>
                                      <text
                                        x={cx + cw / 2}
                                        y={rh / 2 - (cw >= 58 ? 1 : -3)}
                                        textAnchor="middle"
                                        fontSize={11}
                                        fontWeight={700}
                                        fontFamily='"JetBrains Mono", monospace'
                                        fill={pal.textPrimary}
                                        pointerEvents="none"
                                      >
                                        {cell.count}
                                      </text>
                                      {cw >= 58 && (
                                        <text
                                          x={cx + cw / 2}
                                          y={rh / 2 + 11}
                                          textAnchor="middle"
                                          fontSize={8.5}
                                          fontFamily='"JetBrains Mono", monospace'
                                          fill={pal.textSecondary}
                                          pointerEvents="none"
                                        >
                                          {tickerLine}
                                        </text>
                                      )}
                                    </>
                                  ) : (
                                    <text
                                      x={cx + cw / 2}
                                      y={rh / 2 + 3.5}
                                      textAnchor="middle"
                                      fontSize={10}
                                      fontFamily='"JetBrains Mono", monospace'
                                      fill={pal.textPrimary}
                                      pointerEvents="none"
                                    >
                                      —
                                    </text>
                                  )}
                                </g>
                              );
                            })}
                          </g>

                          {/* Weighted Sector Daily Return Pill-Free Heat Cell */}
                          <g transform={`translate(${margin.left + innerWidth + 10}, ${ry + 2})`}>
                            <rect
                              x={0}
                              y={0}
                              width={72}
                              height={rh - 4}
                              rx={3}
                              fill={summaryPalette.fill}
                              stroke={summaryPalette.stroke}
                              strokeWidth={1}
                            />
                            <text
                              x={36}
                              y={(rh - 4) / 2 + 3.5}
                              textAnchor="middle"
                              fontSize={10.5}
                              fontWeight={700}
                              fontFamily='"JetBrains Mono", monospace'
                              fill={summaryPalette.textPrimary}
                            >
                              {formatPct(sortBy === 'avgChangePct' ? sec.avgChangePct : sec.weightedChangePct)}
                            </text>
                          </g>

                          {/* Mini Breadth Proportion Bar (Gainers vs Unchanged vs Losers) */}
                          <g transform={`translate(${margin.left + innerWidth + 91}, ${ry + rh / 2 - 4})`}>
                            <rect
                              x={0}
                              y={0}
                              width={breadthWidth}
                              height={6}
                              rx={2}
                              fill={isDark ? '#1B2D44' : '#E2E7F0'}
                            />
                            {upW > 0 && (
                              <rect x={0} y={0} width={upW} height={6} rx={1.5} fill="#1FD195" />
                            )}
                            {downW > 0 && (
                              <rect
                                x={upW + flatW}
                                y={0}
                                width={downW}
                                height={6}
                                rx={1.5}
                                fill="#F05A66"
                              />
                            )}
                            <text
                              x={breadthWidth / 2}
                              y={17}
                              textAnchor="middle"
                              fontSize={9}
                              fontFamily='"JetBrains Mono", monospace'
                              fill={isDark ? '#8C95AA' : '#52657D'}
                            >
                              {sec.gainers}↑ · {sec.losers}↓
                            </text>
                          </g>
                        </g>
                      );
                    })}
                  </g>

                  {/* Bottom Distribution Summary Axis */}
                  <g transform={`translate(${margin.left}, ${matrixSvgHeight - 12})`}>
                    {matrix.buckets.map((b) => {
                      const bx = matrixScales.xScale(b.key) ?? 0;
                      const bw = matrixScales.xScale.bandwidth();
                      const count = matrix.bucketTotals[b.key] ?? 0;
                      const pct = matrix.totalStocks > 0 ? Math.round((count / matrix.totalStocks) * 100) : 0;
                      return (
                        <text
                          key={b.key}
                          x={bx + bw / 2}
                          y={0}
                          textAnchor="middle"
                          fontSize={9.5}
                          fontFamily='"JetBrains Mono", monospace'
                          fill={isDark ? '#7B8FA6' : '#64748B'}
                        >
                          {pct}% pasar
                        </text>
                      );
                    })}
                  </g>
                </svg>
              ) : (
                <svg
                  width={treemapWidth}
                  height={treemapHeight}
                  viewBox={`0 0 ${treemapWidth} ${treemapHeight}`}
                  className="block select-none"
                  role="img"
                  aria-label="Treemap kinerja harian seluruh sektor industri Bursa Efek Indonesia"
                  data-testid="sector-treemap-svg"
                >
                  {treemapNodes.map((node) => {
                    const sec = node.data.sector;
                    const w = Math.max(0, node.x1 - node.x0);
                    const h = Math.max(0, node.y1 - node.y0);
                    if (w < 4 || h < 4) return null;

                    const pal = getHeatmapTilePalette(sec.weightedChangePct, isDark);
                    const isSelected = selectedSectorCode === sec.sectorCode;
                    const isHovered = hoveredTile?.sector.sectorCode === sec.sectorCode;
                    const cx = node.x0 + w / 2;
                    const cy = node.y0 + h / 2;

                    const showFullName = w >= 120 && h >= 44;
                    const showShortCode = w >= 48 && h >= 24;
                    const showPct = w >= 74 && h >= 48;
                    const showBreadth = w >= 125 && h >= 72;

                    return (
                      <g
                        key={sec.sectorCode}
                        role="button"
                        tabIndex={0}
                        data-testid={`sector-tile-${sec.sectorCode}`}
                        aria-label={`${sec.sectorName}: ${formatPct(sec.weightedChangePct)}, ${sec.gainers} naik, ${sec.losers} turun`}
                        className="cursor-pointer"
                        onMouseEnter={(e) => handleTileHover(e, sec)}
                        onMouseMove={(e) => handleTileHover(e, sec)}
                        onClick={() => handleSelectSectorRow(sec.sectorCode)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            handleSelectSectorRow(sec.sectorCode);
                          }
                        }}
                      >
                        <rect
                          x={node.x0}
                          y={node.y0}
                          width={w}
                          height={h}
                          rx={3}
                          fill={pal.fill}
                          stroke={isSelected || isHovered ? '#6C7CFF' : pal.stroke}
                          strokeWidth={isSelected || isHovered ? 2.2 : 1}
                        />
                        {showShortCode && (
                          <text
                            x={cx}
                            y={showBreadth ? cy - 12 : showPct ? cy - 5 : cy + 4}
                            textAnchor="middle"
                            fontSize={w >= 170 && h >= 85 ? 13 : 11}
                            fontWeight={700}
                            fontFamily='"Plus Jakarta Sans", sans-serif'
                            fill={pal.textPrimary}
                            pointerEvents="none"
                          >
                            {showFullName
                              ? sec.sectorName.length > 22
                                ? `${sec.sectorName.slice(0, 21)}…`
                                : sec.sectorName
                              : sec.sectorCode.replace(/^IDX/, '')}
                          </text>
                        )}
                        {showPct && (
                          <text
                            x={cx}
                            y={showBreadth ? cy + 6 : cy + 12}
                            textAnchor="middle"
                            fontSize={w >= 150 ? 13 : 11}
                            fontWeight={700}
                            fontFamily='"JetBrains Mono", monospace'
                            fill={pal.textPrimary}
                            pointerEvents="none"
                          >
                            {formatPct(sec.weightedChangePct)}
                          </text>
                        )}
                        {showBreadth && (
                          <text
                            x={cx}
                            y={cy + 22}
                            textAnchor="middle"
                            fontSize={10}
                            fontFamily='"JetBrains Mono", monospace'
                            fill={pal.textSecondary}
                            pointerEvents="none"
                          >
                            {sec.gainers} Naik · {sec.losers} Turun ({sec.stockCount})
                          </text>
                        )}
                      </g>
                    );
                  })}
                </svg>
              )}

              {/* Hover Tooltip for Distribution Matrix Cell */}
              {viewMode === 'distribution' && hoveredCell && (
                <div
                  style={cellTooltipStyle}
                  className="pointer-events-none absolute z-20 rounded-md border border-[#CBD5E1] dark:border-[#323C54] bg-white/95 dark:bg-[#10131C]/95 backdrop-blur-sm p-2.5 shadow-lg text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#0F172A] dark:text-[#F1F5F9] truncate">
                      {hoveredCell.cell.sectorName}
                    </span>
                    <span className="font-mono tabular-nums text-[11px] font-semibold text-[#4F5FEF] dark:text-[#6C7CFF] shrink-0">
                      {hoveredCell.cell.count} emiten
                    </span>
                  </div>
                  <div className="text-[11px] text-[#475569] dark:text-[#8C95AA] mt-0.5">
                    Rentang harian: <strong>{hoveredCell.cell.bucketLabel}</strong> ({hoveredCell.cell.sharePct.toFixed(0)}% sektor)
                  </div>
                  <div className="mt-2 pt-1.5 border-t border-[#E2E7F0] dark:border-[#232A3B] space-y-1 text-[11px]">
                    {hoveredCell.cell.stocks.slice(0, 5).map((st) => (
                      <div key={st.symbol} className="flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                          {st.symbol}
                        </span>
                        <span className="font-mono tabular-nums text-[#475569] dark:text-[#8C95AA]">
                          {formatIDR(st.close)}
                        </span>
                        <span
                          className={`font-mono tabular-nums font-semibold ${
                            st.changePct >= 0
                              ? 'text-[#0D946C] dark:text-[#1FD195]'
                              : 'text-[#D63C49] dark:text-[#F05A66]'
                          }`}
                        >
                          {formatPct(st.changePct)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Hover Tooltip for Treemap Sector Tile */}
              {viewMode === 'treemap' && hoveredTile && (
                <div
                  style={tileTooltipStyle}
                  className="pointer-events-none absolute z-20 rounded-md border border-[#CBD5E1] dark:border-[#323C54] bg-white/95 dark:bg-[#10131C]/95 backdrop-blur-sm p-2.5 shadow-lg text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#0F172A] dark:text-[#F1F5F9] truncate">
                      {hoveredTile.sector.sectorName}
                    </span>
                    <span
                      className={`font-mono tabular-nums font-semibold ${
                        hoveredTile.sector.weightedChangePct >= 0
                          ? 'text-[#0D946C] dark:text-[#1FD195]'
                          : 'text-[#D63C49] dark:text-[#F05A66]'
                      }`}
                    >
                      {formatPct(hoveredTile.sector.weightedChangePct)}
                    </span>
                  </div>
                  <div className="mt-2 pt-1.5 border-t border-[#E2E7F0] dark:border-[#232A3B] grid grid-cols-2 gap-x-2 gap-y-1 text-[11px]">
                    <span className="text-[#475569] dark:text-[#8C95AA]">Rata-rata Sederhana</span>
                    <span className="text-right font-mono tabular-nums">
                      {formatPct(hoveredTile.sector.avgChangePct)}
                    </span>
                    <span className="text-[#475569] dark:text-[#8C95AA]">Breadth (Naik/Tetap/Turun)</span>
                    <span className="text-right font-mono tabular-nums">
                      {hoveredTile.sector.gainers} / {hoveredTile.sector.unchanged} / {hoveredTile.sector.losers}
                    </span>
                    <span className="text-[#475569] dark:text-[#8C95AA]">Kapitalisasi</span>
                    <span className="text-right font-mono tabular-nums">
                      {formatCompactIDR(hoveredTile.sector.totalMarketCap)}
                    </span>
                    {hoveredTile.sector.topGainer && (
                      <>
                        <span className="text-[#475569] dark:text-[#8C95AA]">Terkuat</span>
                        <span className="text-right font-mono tabular-nums text-[#0D946C] dark:text-[#1FD195]">
                          {hoveredTile.sector.topGainer.symbol} {formatPct(hoveredTile.sector.topGainer.changePct)}
                        </span>
                      </>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Selected Sector / Bucket Drilldown Bar */}
            {activeSector && (
              <div
                data-testid="sector-heatmap-drilldown"
                className="p-3 rounded-md border border-[#E2E7F0] dark:border-[#232A3B] bg-[#F1F4F9] dark:bg-[#0B0D13] space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-heading font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                      {activeSector.sectorName}
                    </span>
                    <span className="text-[#475569] dark:text-[#8C95AA]" aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      Tertimbang{' '}
                      <strong
                        className={
                          activeSector.weightedChangePct >= 0
                            ? 'text-[#0D946C] dark:text-[#1FD195]'
                            : 'text-[#D63C49] dark:text-[#F05A66]'
                        }
                      >
                        {formatPct(activeSector.weightedChangePct)}
                      </strong>
                    </span>
                    {activeCell && (
                      <>
                        <span className="text-[#475569] dark:text-[#8C95AA]" aria-hidden="true">·</span>
                        <span className="text-[#4F5FEF] dark:text-[#6C7CFF] font-medium">
                          Rentang {activeCell.bucketLabel} ({activeCell.count} emiten)
                        </span>
                      </>
                    )}
                  </div>
                  <div className="flex items-center gap-3">
                    <Link
                      to="/sectors"
                      className="text-xs font-medium text-[#4F5FEF] dark:text-[#6C7CFF] hover:underline whitespace-nowrap"
                    >
                      Buka Intelijen Sektor →
                    </Link>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedSectorCode(null);
                        setSelectedBucketKey(null);
                      }}
                      className="text-xs text-[#475569] dark:text-[#8C95AA] hover:text-[#0F172A] dark:hover:text-[#F1F5F9] inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>Tutup</span>
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {(activeCell
                    ? activeCell.stocks
                    : activeSector.cells.flatMap((c) => c.stocks).sort((a, b) => b.changePct - a.changePct)
                  ).map((st) => (
                    <Link
                      key={st.symbol}
                      to={`/stocks/${st.symbol}`}
                      className="px-2.5 py-1.5 rounded border border-[#E2E7F0] dark:border-[#232A3B] bg-white dark:bg-[#141824] hover:border-[#4F5FEF] dark:hover:border-[#6C7CFF] text-xs flex items-center gap-2 transition-colors"
                    >
                      <span className="font-mono font-semibold text-[#4F5FEF] dark:text-[#6C7CFF]">{st.symbol}</span>
                      <span className="font-mono tabular-nums text-[#475569] dark:text-[#8C95AA]">
                        {formatIDR(st.close)}
                      </span>
                      <span
                        className={`font-mono tabular-nums font-semibold inline-flex items-center ${
                          st.changePct >= 0
                            ? 'text-[#0D946C] dark:text-[#1FD195]'
                            : 'text-[#D63C49] dark:text-[#F05A66]'
                        }`}
                      >
                        {st.changePct >= 0 ? (
                          <ArrowUpRight className="w-3 h-3" />
                        ) : (
                          <ArrowDownRight className="w-3 h-3" />
                        )}
                        {formatPct(st.changePct)}
                      </span>
                    </Link>
                  ))}
                </div>
              </div>
            )}

            {/* Legend & Interaction Note */}
            <div className="flex flex-wrap items-center justify-between gap-3 text-[11px] text-[#475569] dark:text-[#8C95AA]">
              <div className="flex flex-wrap items-center gap-3">
                <span>Intensitas warna:</span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block w-3 h-2.5 rounded-sm bg-[#C93647]" aria-hidden="true" />
                  <span>Dominan Turun</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block w-3 h-2.5 rounded-sm bg-[#64748B]" aria-hidden="true" />
                  <span>Stagnan (±0.25%)</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block w-3 h-2.5 rounded-sm bg-[#0F9F77]" aria-hidden="true" />
                  <span>Dominan Naik</span>
                </span>
              </div>
              <span>
                {viewMode === 'treemap'
                  ? 'Klik blok sektor untuk melihat detail emiten (ukuran proporsional terhadap bobot kapitalisasi teredam)'
                  : isCompactWidth
                    ? 'Geser matriks ke samping untuk melihat seluruh rentang · Klik sel untuk detail emiten'
                    : 'Klik sel atau nama sektor untuk melihat daftar emiten di rentang kinerja tersebut'}
              </span>
            </div>
          </>
        )}
      </div>
    </Panel>
  );
}
