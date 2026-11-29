import * as XLSX from 'xlsx';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { PortfolioRecord } from '../context/TerminalContext.tsx';
import { formatIDR, formatPct } from './finance.ts';

import { analyzePortfolioCashFlowAndLiquidity, REGULATORY_DISCLOSURES } from './wealthIntelligence.ts';

export function exportToCSV(filename: string, headers: string[], rows: Array<Array<string | number | null | undefined>>) {
  const escape = (v: string | number | null | undefined) => {
    const s = v === null || v === undefined ? '' : String(v);
    if (s.includes(',') || s.includes('"') || s.includes('\n')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function exportPortfolioExcel(portfolio: PortfolioRecord, filename = 'WealthTerminal_Laporan_Portofolio.xlsx') {
  const wb = XLSX.utils.book_new();
  const cf = analyzePortfolioCashFlowAndLiquidity(portfolio.transactions, portfolio.summary);

  const summaryRows = [
    { Metrik: 'Nama Portofolio', Nilai: portfolio.name },
    { Metrik: 'Mata Uang Dasar', Nilai: 'IDR (Rupiah Indonesia)' },
    { Metrik: 'Metode Cost Basis', Nilai: portfolio.costBasisMethod },
    { Metrik: 'Nilai Total Portofolio (IDR)', Nilai: Math.round(portfolio.summary.totalValue) },
    { Metrik: 'Nilai Ekuitas Saham (IDR)', Nilai: Math.round(portfolio.summary.equityValue) },
    { Metrik: 'Saldo Kas RDN (IDR)', Nilai: Math.round(portfolio.summary.cashBalance) },
    { Metrik: 'Rasio Likuiditas Kas (%)', Nilai: cf.cashRatioPct !== null ? Number(cf.cashRatioPct.toFixed(2)) : null },
    { Metrik: 'Modal Disetor Bersih (IDR)', Nilai: Math.round(portfolio.summary.netExternalCashflow) },
    { Metrik: 'Unrealized P/L (IDR)', Nilai: Math.round(portfolio.summary.unrealizedPnl) },
    { Metrik: 'Realized P/L (IDR)', Nilai: Math.round(portfolio.summary.realizedPnl) },
    { Metrik: 'Pendapatan Dividen Bersih (IDR)', Nilai: Math.round(portfolio.summary.dividendIncome) },
    { Metrik: 'Total Biaya Broker & Pajak (IDR)', Nilai: Math.round(cf.totalFeesAndTaxes) },
    { Metrik: 'Fee Drag terhadap Modal (%)', Nilai: cf.feeDragOfCapitalPct !== null ? Number(cf.feeDragOfCapitalPct.toFixed(2)) : null },
    { Metrik: 'Total Return (%)', Nilai: portfolio.summary.totalReturnPct !== null ? Number(portfolio.summary.totalReturnPct.toFixed(2)) : null },
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryRows), 'Ringkasan');

  const holdingsRows = portfolio.summary.holdings.map((h) => ({
    Kode: h.symbol,
    Emiten: h.assetName,
    Sektor: h.sectorName,
    Lot: Number(h.lots.toFixed(2)),
    Lembar: Math.round(h.units),
    'Harga Rata-rata (IDR)': Number(h.avgCost.toFixed(2)),
    'Harga Pasar (IDR)': h.marketPrice ?? null,
    'Nilai Pasar (IDR)': h.marketValue !== null ? Math.round(h.marketValue) : null,
    'Unrealized P/L (IDR)': h.unrealizedPnl !== null ? Math.round(h.unrealizedPnl) : null,
    'Return (%)': h.unrealizedPnlPct !== null ? Number(h.unrealizedPnlPct.toFixed(2)) : null,
    'Dividen Diterima (IDR)': Math.round(h.dividendReceived),
    'Bobot (%)': h.weightPct !== null ? Number(h.weightPct.toFixed(2)) : null,
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(holdingsRows), 'Kepemilikan');

  const txRows = portfolio.transactions.map((t) => ({
    Tanggal: t.txDate.slice(0, 10),
    Tipe: t.txType,
    Kode: t.symbol ?? '-',
    Unit: t.units,
    'Harga/Nominal': t.price,
    Biaya: t.feeAmount,
    Pajak: t.taxAmount,
    Catatan: t.notes ?? '',
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(txRows), 'Transaksi');

  const cfRows = cf.monthlySeries.map((m) => ({
    Bulan: m.month,
    'Setoran RDN (IDR)': Math.round(m.deposits),
    'Penarikan RDN (IDR)': Math.round(m.withdrawals),
    'Pembelian Saham (IDR)': Math.round(m.buys),
    'Penjualan Saham (IDR)': Math.round(m.sells),
    'Dividen & Bunga (IDR)': Math.round(m.dividendsAndInterest),
    'Biaya & Pajak (IDR)': Math.round(m.feesAndTaxes),
    'Arus Modal Bersih (IDR)': Math.round(m.netExternalFlow),
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(cfRows), 'ArusKas_Bulanan');

  XLSX.writeFile(wb, filename);
}

export function exportWorkbookSheets(
  sheets: Array<{ name: string; rows: Array<Record<string, unknown>> }>,
  filename: string
) {
  const wb = XLSX.utils.book_new();
  for (const s of sheets) {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(s.rows), s.name.slice(0, 31));
  }
  XLSX.writeFile(wb, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
}

export function exportPortfolioPDF(
  portfolio: PortfolioRecord,
  riskStats: {
    volatilityPct: number;
    sharpe: number | null;
    maxDrawdownPct: number;
    beta: number | null;
  },
  latestPriceDate: string | null
) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const cf = analyzePortfolioCashFlowAndLiquidity(portfolio.transactions, portfolio.summary);

  doc.setFillColor(16, 34, 56);
  doc.rect(0, 0, 210, 28, 'F');
  doc.setTextColor(232, 238, 245);
  doc.setFontSize(16);
  doc.text('WEALTHTERMINAL — LAPORAN INVESTASI PERSONAL', 14, 13);
  doc.setFontSize(8.5);
  doc.setTextColor(145, 161, 181);
  doc.text(
    `Portofolio: ${portfolio.name} · Mata Uang: IDR · Metode: ${portfolio.costBasisMethod} · Data Pasar: ${latestPriceDate ?? '-'}`,
    14,
    21
  );

  doc.setTextColor(23, 38, 58);
  doc.setFontSize(11);
  doc.text('1. Ringkasan Eksekutif & Risiko', 14, 38);

  autoTable(doc, {
    startY: 42,
    head: [['Metrik Utama', 'Nilai (IDR / %)', 'Metrik Risiko & Arus Kas', 'Nilai']],
    body: [
      ['Total Nilai Portofolio', formatIDR(portfolio.summary.totalValue), 'Volatilitas Tahunan', formatPct(riskStats.volatilityPct, 2, false)],
      ['Nilai Ekuitas Saham', formatIDR(portfolio.summary.equityValue), 'Sharpe Ratio', riskStats.sharpe !== null ? riskStats.sharpe.toFixed(2) : '—'],
      ['Saldo Kas RDN', `${formatIDR(portfolio.summary.cashBalance)} (${cf.cashRatioPct !== null ? cf.cashRatioPct.toFixed(1) : '0'}%)`, 'Max Drawdown', formatPct(riskStats.maxDrawdownPct, 2, false)],
      ['Unrealized P/L', formatIDR(portfolio.summary.unrealizedPnl, true), 'Beta vs IHSG', riskStats.beta !== null ? riskStats.beta.toFixed(2) : '—'],
      ['Realized P/L', formatIDR(portfolio.summary.realizedPnl, true), 'Pendapatan Dividen', formatIDR(portfolio.summary.dividendIncome)],
      ['Total Return (%)', formatPct(portfolio.summary.totalReturnPct), 'Total Biaya & Pajak', `${formatIDR(cf.totalFeesAndTaxes)} (${cf.feeDragOfCapitalPct !== null ? cf.feeDragOfCapitalPct.toFixed(2) : '0'}%)`],
    ],
    theme: 'grid',
    headStyles: { fillColor: [20, 34, 53], textColor: [232, 238, 245], fontSize: 8 },
    bodyStyles: { fontSize: 8 },
  });

  const afterSummaryY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 100;
  doc.setFontSize(11);
  doc.text('2. Komposisi Kepemilikan Saham (IDX)', 14, afterSummaryY + 10);

  autoTable(doc, {
    startY: afterSummaryY + 14,
    head: [['Kode', 'Lot', 'Avg Cost', 'Harga Pasar', 'Nilai Pasar', 'Unrealized P/L', 'Bobot']],
    body: portfolio.summary.holdings.map((h) => [
      h.symbol,
      h.lots.toFixed(0),
      formatIDR(h.avgCost),
      formatIDR(h.marketPrice),
      formatIDR(h.marketValue),
      `${formatIDR(h.unrealizedPnl, true)} (${formatPct(h.unrealizedPnlPct)})`,
      formatPct(h.weightPct, 1, false),
    ]),
    theme: 'striped',
    headStyles: { fillColor: [20, 34, 53], textColor: [232, 238, 245], fontSize: 8 },
    bodyStyles: { fontSize: 8 },
  });

  const afterHoldingsY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 180;
  const noteY = Math.min(266, afterHoldingsY + 10);
  doc.setFontSize(8);
  doc.setTextColor(82, 101, 125);
  const splitNotice = doc.splitTextToSize(
    `Metodologi & Pengungkapan: ${REGULATORY_DISCLOSURES.nonAdvisoryNotice} ${REGULATORY_DISCLOSURES.dataScopeNotice}`,
    182
  );
  doc.text(splitNotice, 14, noteY);

  doc.save(`WealthTerminal_${portfolio.name.replace(/\s+/g, '_')}.pdf`);
}
