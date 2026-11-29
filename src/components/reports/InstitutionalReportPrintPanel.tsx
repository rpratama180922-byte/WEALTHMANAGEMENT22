import React, { useMemo, useState } from 'react';
import { Printer, FileCode2, FileText } from 'lucide-react';
import { useTerminal, type PortfolioRecord, type StockSummary } from '../../context/TerminalContext.tsx';
import { Panel, SectionHeader, SegmentedControl } from '../ui/TerminalPrimitives.tsx';
import { formatIDR, formatCompactIDR, formatPct } from '../../lib/finance.ts';
import { evaluateInvestmentQualityChecklist } from '../../lib/quantExpansion.ts';
import { REGULATORY_DISCLOSURES } from '../../lib/wealthIntelligence.ts';

function buildCompanyMarkdownReport(stock: StockSummary, latestDate: string | null): string {
  const checklist = evaluateInvestmentQualityChecklist(stock);
  const r = stock.ratios;
  return [
    `# LAPORAN RISET EMITEN INSTITUSIONAL — ${stock.symbol} (${stock.name})`,
    `Tanggal Referensi Data: ${latestDate ?? '—'} | Sektor: ${stock.sectorName} | Papan: ${stock.board}`,
    ``,
    `## 1. Ringkasan Eksekutif & Verdict Checklist`,
    `- Harga Penutupan: ${formatIDR(stock.close)} (${formatPct(stock.changePct)})`,
    `- Kapitalisasi Pasar: ${formatCompactIDR(stock.marketCap)}`,
    `- Verdict 13-Kriteria Kualitas: **${checklist.verdict}** (${checklist.passedCount}/13 Memenuhi, ${checklist.failedCount} Gagal)`,
    `- Catatan Kehati-hatian: ${checklist.contrarianWarning}`,
    ``,
    `## 2. Profil Bisnis & Keanggotaan Indeks`,
    `- Industri: ${stock.industryName} | Syariah ISSI: ${stock.isSyariah ? 'Ya' : 'Tidak'}`,
    `- Indeks: ${stock.indicesMembership.join(', ') || 'Non-Indeks Utama'}`,
    ``,
    `## 3. Metrik Valuasi & Profitabilitas Utama`,
    `- PER: ${r?.per ? `${r.per.toFixed(1)}x` : '—'} | PBV: ${r?.pbv ? `${r.pbv.toFixed(2)}x` : '—'} | EV/EBITDA: ${r?.evEbitda ? `${r.evEbitda.toFixed(1)}x` : '—'}`,
    `- ROE: ${r?.roePct ? `${r.roePct.toFixed(1)}%` : '—'} | ROIC: ${r?.roicPct ? `${r.roicPct.toFixed(1)}%` : '—'} | Net Margin: ${r?.netMarginPct ? `${r.netMarginPct.toFixed(1)}%` : '—'}`,
    `- DER: ${r?.der !== null && r?.der !== undefined ? `${r.der.toFixed(2)}x` : '—'} | Dividend Yield: ${r?.dividendYieldPct ? `${r.dividendYieldPct.toFixed(2)}%` : '—'}`,
    `- Free Cash Flow Tahunan: ${formatCompactIDR(r?.freeCashFlow)}`,
    ``,
    `## 4. Likuiditas & Sinyal Teknikal BEI`,
    `- Nilai Transaksi Harian: ${formatCompactIDR(stock.tradingValue)} | Beta 1Y: ${stock.beta1y?.toFixed(2) ?? '—'}`,
    `- RSI (14): ${stock.technicals.rsi14?.toFixed(1) ?? '—'} | Momentum 20H: ${stock.technicals.momentum20dPct ? `${stock.technicals.momentum20dPct.toFixed(1)}%` : '—'}`,
    ``,
    `## 5. Keterbatasan Data & Disclaimer`,
    `${REGULATORY_DISCLOSURES.nonAdvisoryNotice} ${REGULATORY_DISCLOSURES.currencyNotice}`,
  ].join('\n');
}

function buildPortfolioMarkdownReport(portfolio: PortfolioRecord, latestDate: string | null): string {
  const s = portfolio.summary;
  return [
    `# LAPORAN REVIEW PORTOFOLIO INSTITUSIONAL — ${portfolio.name}`,
    `Tanggal Referensi Data: ${latestDate ?? '—'} | Strategi: ${portfolio.strategyType} | Cost Basis: ${portfolio.costBasisMethod}`,
    ``,
    `## 1. Ringkasan Nilai & Modal`,
    `- Total Nilai Portofolio: ${formatIDR(s.totalValue)}`,
    `- Nilai Ekuitas Saham: ${formatIDR(s.equityValue)} | Kas RDN: ${formatIDR(s.cashBalance)}`,
    `- Modal Disetor Bersih: ${formatIDR(s.netExternalCashflow)}`,
    `- Unrealized P/L: ${formatIDR(s.unrealizedPnl, true)} | Total Return: ${formatPct(s.totalReturnPct)}`,
    ``,
    `## 2. Daftar Posisi Kepemilikan (${s.holdings.length} Emiten)`,
    ...s.holdings.map(
      (h) =>
        `- **${h.symbol}** (${h.sectorName}): ${h.lots} lot · Nilai ${formatIDR(h.marketValue)} · Bobot ${(h.weightPct ?? 0).toFixed(1)}% · P/L ${formatPct(h.unrealizedPnlPct)}`
    ),
    ``,
    `## 3. Pengungkapan & Kepatuhan`,
    `${REGULATORY_DISCLOSURES.nonAdvisoryNotice} ${REGULATORY_DISCLOSURES.currencyNotice}`,
  ].join('\n');
}

export function InstitutionalReportPrintPanel({
  portfolio,
  stocks,
  latestDate,
}: {
  portfolio: PortfolioRecord;
  stocks: StockSummary[];
  latestDate: string | null;
}) {
  const { notify } = useTerminal();
  const [reportScope, setReportScope] = useState<'PORTFOLIO' | 'COMPANY'>('COMPANY');
  const [selectedSymbol, setSelectedSymbol] = useState('BBCA');

  const stock = useMemo(
    () => stocks.find((s) => s.symbol === selectedSymbol) ?? stocks[0] ?? null,
    [stocks, selectedSymbol]
  );

  const checklist = useMemo(
    () => (stock ? evaluateInvestmentQualityChecklist(stock) : null),
    [stock]
  );

  const handleDownloadMarkdown = () => {
    const md =
      reportScope === 'COMPANY' && stock
        ? buildCompanyMarkdownReport(stock, latestDate)
        : buildPortfolioMarkdownReport(portfolio, latestDate);
    const filename =
      reportScope === 'COMPANY' && stock
        ? `Riset_Emiten_${stock.symbol}_${new Date().toISOString().slice(0, 10)}.md`
        : `Review_Portofolio_${portfolio.name.replace(/\s+/g, '_')}_${new Date().toISOString().slice(0, 10)}.md`;
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    notify('success', `Dokumen Markdown (${filename}) berhasil diunduh.`);
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <Panel testId="institutional-report-print-panel" className="print:border-0 print:shadow-none">
      <SectionHeader
        title="Pratinjau Cetak & Ekspor Laporan Riset Institusional (A4 Print / Markdown)"
        meta={['Bebas Halusinasi', `Data ${latestDate ?? '—'}`]}
        actions={
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <SegmentedControl
              value={reportScope}
              onChange={setReportScope}
              ariaLabel="Cakupan laporan cetak"
              options={[
                { value: 'COMPANY', label: 'Riset Emiten' },
                { value: 'PORTFOLIO', label: 'Review Portofolio' },
              ]}
            />
            {reportScope === 'COMPANY' && (
              <select
                aria-label="Pilih emiten laporan"
                value={selectedSymbol}
                onChange={(e) => setSelectedSymbol(e.target.value)}
                className="wt-select"
              >
                {stocks.map((s) => (
                  <option key={s.symbol} value={s.symbol}>
                    {s.symbol}
                  </option>
                ))}
              </select>
            )}
            <button type="button" onClick={handleDownloadMarkdown} className="wt-btn-secondary">
              <FileCode2 className="w-3.5 h-3.5" />
              <span>Unduh .md</span>
            </button>
            <button type="button" onClick={handlePrint} className="wt-btn-primary">
              <Printer className="w-3.5 h-3.5" />
              <span>Cetak / Save PDF</span>
            </button>
          </div>
        }
      />

      <div className="p-3 sm:p-5 space-y-3 text-[11px] sm:text-xs leading-relaxed">
        {reportScope === 'COMPANY' && stock && checklist ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2 pb-2 border-b border-[#E2E7F0] dark:border-[#232A3B]">
              <div>
                <div className="flex items-center gap-1.5 font-heading font-semibold text-sm text-[#0F172A] dark:text-[#F1F5F9]">
                  <FileText className="w-4 h-4 text-[#6C7CFF]" />
                  <span>Memo Riset Emiten: {stock.symbol} — {stock.name}</span>
                </div>
                <div className="text-[11px] text-[#475569] dark:text-[#8C95AA]">
                  Sektor {stock.sectorName} · {stock.industryName} · Papan {stock.board}
                </div>
              </div>
              <div className="text-right font-mono">
                <div className="text-sm font-semibold">{formatIDR(stock.close)}</div>
                <div className="text-[11px] text-[#475569] dark:text-[#8C95AA]">
                  Verdict Checklist: {checklist.verdict} ({checklist.passedCount}/13)
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div className="p-2.5 rounded border border-[#E2E7F0] dark:border-[#232A3B] bg-[#F1F4F9] dark:bg-[#0B0D13]">
                <div className="text-[10px] text-[#475569] dark:text-[#8C95AA]">PER / PBV</div>
                <div className="font-mono font-semibold mt-0.5">
                  {stock.ratios?.per ? `${stock.ratios.per.toFixed(1)}x` : '—'} /{' '}
                  {stock.ratios?.pbv ? `${stock.ratios.pbv.toFixed(2)}x` : '—'}
                </div>
              </div>
              <div className="p-2.5 rounded border border-[#E2E7F0] dark:border-[#232A3B] bg-[#F1F4F9] dark:bg-[#0B0D13]">
                <div className="text-[10px] text-[#475569] dark:text-[#8C95AA]">ROE / Net Margin</div>
                <div className="font-mono font-semibold mt-0.5">
                  {stock.ratios?.roePct ? `${stock.ratios.roePct.toFixed(1)}%` : '—'} /{' '}
                  {stock.ratios?.netMarginPct ? `${stock.ratios.netMarginPct.toFixed(1)}%` : '—'}
                </div>
              </div>
              <div className="p-2.5 rounded border border-[#E2E7F0] dark:border-[#232A3B] bg-[#F1F4F9] dark:bg-[#0B0D13]">
                <div className="text-[10px] text-[#475569] dark:text-[#8C95AA]">DER / Div Yield</div>
                <div className="font-mono font-semibold mt-0.5">
                  {stock.ratios?.der !== null && stock.ratios?.der !== undefined
                    ? `${stock.ratios.der.toFixed(2)}x`
                    : '—'}{' '}
                  / {stock.ratios?.dividendYieldPct ? `${stock.ratios.dividendYieldPct.toFixed(2)}%` : '—'}
                </div>
              </div>
              <div className="p-2.5 rounded border border-[#E2E7F0] dark:border-[#232A3B] bg-[#F1F4F9] dark:bg-[#0B0D13]">
                <div className="text-[10px] text-[#475569] dark:text-[#8C95AA]">Likuiditas &amp; Beta 1Y</div>
                <div className="font-mono font-semibold mt-0.5">
                  {formatCompactIDR(stock.tradingValue)} · β {stock.beta1y?.toFixed(2) ?? '—'}
                </div>
              </div>
            </div>

            <div className="text-[11px] text-[#475569] dark:text-[#CBD5E1]">
              <strong className="text-[#0F172A] dark:text-[#F1F5F9]">Peringatan Risiko Utama:</strong>{' '}
              {checklist.contrarianWarning}
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2 pb-2 border-b border-[#E2E7F0] dark:border-[#232A3B]">
              <div>
                <div className="font-heading font-semibold text-sm text-[#0F172A] dark:text-[#F1F5F9]">
                  Laporan Evaluasi Portofolio: {portfolio.name}
                </div>
                <div className="text-[11px] text-[#475569] dark:text-[#8C95AA]">
                  Strategi: {portfolio.strategyType} · Metode Modal: {portfolio.costBasisMethod}
                </div>
              </div>
              <div className="text-right font-mono">
                <div className="text-sm font-semibold">{formatIDR(portfolio.summary.totalValue)}</div>
                <div className="text-[11px] text-[#475569] dark:text-[#8C95AA]">
                  Total Return: {formatPct(portfolio.summary.totalReturnPct)}
                </div>
              </div>
            </div>

            <div className="overflow-x-auto rounded border border-[#E2E7F0] dark:border-[#232A3B]">
              <table className="w-full text-[11px] sm:text-xs">
                <thead>
                  <tr className="wt-table-head">
                    <th className="text-left px-3 py-1.5 font-medium">Emiten</th>
                    <th className="text-right px-2.5 py-1.5 font-medium">Lot</th>
                    <th className="text-right px-2.5 py-1.5 font-medium">Nilai Pasar</th>
                    <th className="text-right px-2.5 py-1.5 font-medium">Bobot</th>
                    <th className="text-right px-3 py-1.5 font-medium">Unrealized P/L</th>
                  </tr>
                </thead>
                <tbody>
                  {portfolio.summary.holdings.map((h) => (
                    <tr key={h.symbol} className="wt-table-row">
                      <td className="px-3 py-1.5 font-mono font-semibold">{h.symbol}</td>
                      <td className="px-2.5 py-1.5 text-right font-mono tabular-nums">{h.lots}</td>
                      <td className="px-2.5 py-1.5 text-right font-mono tabular-nums">
                        {formatIDR(h.marketValue)}
                      </td>
                      <td className="px-2.5 py-1.5 text-right font-mono tabular-nums">
                        {(h.weightPct ?? 0).toFixed(1)}%
                      </td>
                      <td
                        className={`px-3 py-1.5 text-right font-mono tabular-nums ${
                          (h.unrealizedPnl ?? 0) >= 0
                            ? 'text-[#0D946C] dark:text-[#1FD195]'
                            : 'text-[#D63C49] dark:text-[#F05A66]'
                        }`}
                      >
                        {formatPct(h.unrealizedPnlPct)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </Panel>
  );
}
