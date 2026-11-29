import React, { useMemo, useState } from 'react';
import {
  ShieldAlert,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Sparkles,
  Send,
  Layers,
  MessageSquareText,
} from 'lucide-react';
import { useTerminal, type StockSummary } from '../../context/TerminalContext.tsx';
import { Panel, SectionHeader } from '../ui/TerminalPrimitives.tsx';
import { evaluateInvestmentQualityChecklist } from '../../lib/quantExpansion.ts';

function MarkdownSectionRenderer({ content, highlightAdversarial = false }: { content: string; highlightAdversarial?: boolean }) {
  const lines = content.split(/\r?\n/);
  let inAdversarial = false;

  return (
    <div className="space-y-1.5 text-[11px] sm:text-xs leading-relaxed text-[#0F172A] dark:text-[#F1F5F9]">
      {lines.map((rawLine, idx) => {
        const line = rawLine.trim();
        if (!line) return <div key={idx} className="h-1" />;
        if (line.startsWith('### ')) {
          const heading = line.replace(/^###\s+/, '');
          inAdversarial = highlightAdversarial && heading.toUpperCase().includes('WHAT COULD MAKE THIS ANALYSIS WRONG');
          return (
            <h3
              key={idx}
              className={`font-heading text-xs sm:text-[13px] font-semibold pt-2.5 pb-1 border-b ${
                inAdversarial
                  ? 'text-[#D63C49] dark:text-[#F05A66] border-[#D63C49]/40 dark:border-[#F05A66]/40'
                  : 'text-[#4F5FEF] dark:text-[#8D9BFF] border-[#E2E7F0] dark:border-[#232A3B]'
              }`}
            >
              {heading}
            </h3>
          );
        }
        if (line.startsWith('## ')) {
          return (
            <h2 key={idx} className="font-heading text-xs sm:text-sm font-semibold pt-2 text-[#0F172A] dark:text-[#F1F5F9]">
              {line.replace(/^##\s+/, '')}
            </h2>
          );
        }
        if (line.startsWith('- ') || line.startsWith('* ')) {
          return (
            <div key={idx} className="flex items-start gap-2 pl-1.5">
              <span className={inAdversarial ? 'text-[#D63C49] font-bold' : 'text-[#6C7CFF] font-bold'}>•</span>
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

// 1. 13-Criteria Investment Quality Checklist (Strict Non-Inflating Scorecard)
export function QualityChecklistPanel({
  stocks,
  symbol,
  onSelectSymbol,
}: {
  stocks: StockSummary[];
  symbol: string;
  onSelectSymbol: (sym: string) => void;
}) {
  const selectedStock = useMemo(
    () => stocks.find((s) => s.symbol === symbol) ?? stocks[0] ?? null,
    [stocks, symbol]
  );

  const checklist = useMemo(
    () => (selectedStock ? evaluateInvestmentQualityChecklist(selectedStock) : null),
    [selectedStock]
  );

  if (!selectedStock || !checklist) {
    return (
      <Panel className="p-4 text-xs text-[#475569] dark:text-[#8C95AA]">
        Memuat semesta emiten BEI untuk evaluasi kualitas 13-kriteria...
      </Panel>
    );
  }

  const verdictColor =
    checklist.verdict === 'PASS'
      ? 'bg-[#0D946C]/12 text-[#0D946C] dark:text-[#1FD195] border-[#0D946C]/35'
      : checklist.verdict === 'REJECT'
        ? 'bg-[#D63C49]/12 text-[#D63C49] dark:text-[#F05A66] border-[#D63C49]/35'
        : 'bg-[#D97706]/12 text-[#D97706] dark:text-[#E5A93B] border-[#D97706]/35';

  return (
    <Panel testId="quality-checklist-panel">
      <SectionHeader
        title={`Checklist Kualitas & Disiplin Valuasi (13 Kriteria) — ${selectedStock.symbol}`}
        meta={[
          `Memenuhi: ${checklist.passedCount}/13`,
          `Waspada: ${checklist.warningCount}`,
          `Gagal: ${checklist.failedCount}`,
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Pilih emiten checklist kualitas"
              value={selectedStock.symbol}
              onChange={(e) => onSelectSymbol(e.target.value)}
              className="wt-select"
            >
              {stocks.map((s) => (
                <option key={s.symbol} value={s.symbol}>
                  {s.symbol} — {s.name}
                </option>
              ))}
            </select>
            <span className={`px-2 py-1 rounded border font-mono text-[11px] font-semibold ${verdictColor}`}>
              VERDICT: {checklist.verdict}
            </span>
          </div>
        }
      />

      <div className="p-3 sm:p-4 space-y-3">
        <div className="p-2.5 sm:p-3 rounded-md border border-[#D97706]/40 dark:border-[#E5A93B]/40 bg-[#D97706]/8 dark:bg-[#E5A93B]/10 flex items-start gap-2 text-[11px] sm:text-xs">
          <ShieldAlert className="w-4 h-4 text-[#D97706] dark:text-[#E5A93B] shrink-0 mt-0.5" />
          <div>
            <strong className="text-[#0F172A] dark:text-[#F1F5F9]">Catatan Kontrarian &amp; Kehati-hatian:</strong>{' '}
            <span className="text-[#475569] dark:text-[#CBD5E1]">{checklist.contrarianWarning}</span>
          </div>
        </div>

        <div className="overflow-x-auto rounded-md border border-[#E2E7F0] dark:border-[#232A3B]">
          <table className="w-full text-[11px] sm:text-xs">
            <thead>
              <tr className="wt-table-head">
                <th className="text-left px-3 py-2 font-medium">Kriteria Evaluasi</th>
                <th className="text-left px-2.5 py-2 font-medium">Kategori</th>
                <th className="text-right px-2.5 py-2 font-medium">Nilai Aktual</th>
                <th className="text-left px-2.5 py-2 font-medium hidden md:table-cell">Aturan Benchmark</th>
                <th className="text-right px-3 py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {checklist.criteria.map((c) => (
                <tr key={c.id} className="wt-table-row">
                  <td className="px-3 py-2">
                    <div className="font-medium text-[#0F172A] dark:text-[#F1F5F9]">{c.title}</div>
                    <div className="text-[10px] text-[#475569] dark:text-[#8C95AA]">{c.rationale}</div>
                  </td>
                  <td className="px-2.5 py-2 font-mono text-[10px] text-[#475569] dark:text-[#8C95AA]">
                    {c.category}
                  </td>
                  <td className="px-2.5 py-2 text-right font-mono tabular-nums font-medium">
                    {c.actualFormatted}
                  </td>
                  <td className="px-2.5 py-2 text-[10px] text-[#475569] dark:text-[#8C95AA] hidden md:table-cell">
                    {c.benchmarkRule}
                  </td>
                  <td className="px-3 py-2 text-right font-mono font-semibold whitespace-nowrap">
                    {c.status === 'MEMENUHI' && (
                      <span className="inline-flex items-center gap-1 text-[#0D946C] dark:text-[#1FD195]">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        PASS
                      </span>
                    )}
                    {c.status === 'PERLU_WASPADA' && (
                      <span className="inline-flex items-center gap-1 text-[#D97706] dark:text-[#E5A93B]">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        WASPADA
                      </span>
                    )}
                    {c.status === 'GAGAL' && (
                      <span className="inline-flex items-center gap-1 text-[#D63C49] dark:text-[#F05A66]">
                        <XCircle className="w-3.5 h-3.5" />
                        GAGAL
                      </span>
                    )}
                    {c.status === 'DATA_TERBATAS' && (
                      <span className="text-[#475569] dark:text-[#8C95AA]">TERBATAS</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Panel>
  );
}

// 2. Multi-Perspective AI Research Workflow (6 Lenses + Adversarial Challenge)
export function MultiPerspectivePanel({
  stocks,
  symbol,
  onSelectSymbol,
}: {
  stocks: StockSummary[];
  symbol: string;
  onSelectSymbol: (sym: string) => void;
}) {
  const { activePortfolio, apiFetch, notify } = useTerminal();
  const [userFocus, setUserFocus] = useState(
    'Fokus pada ketahanan margin, risiko suku bunga/valas, kewajaran valuasi, dan sinyal pembatalan tesis.'
  );
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    symbol: string;
    model: string;
    generatedAt: string;
    analysis: string;
  } | null>(null);

  const handleRun = async () => {
    setRunning(true);
    setError(null);
    try {
      const res = await apiFetch<{
        symbol: string;
        model: string;
        generatedAt: string;
        analysis: string;
      }>('/api/ai/multi-perspective', {
        method: 'POST',
        body: JSON.stringify({
          symbol,
          userFocus,
          portfolioSummary: activePortfolio
            ? {
                name: activePortfolio.name,
                totalValueIDR: activePortfolio.summary.totalValue,
                cashBalanceIDR: activePortfolio.summary.cashBalance,
              }
            : undefined,
        }),
      });
      setResult(res);
      notify('success', `Analisis Multi-Perspektif 6 Lensa untuk ${res.symbol} selesai disusun.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal menjalankan riset multi-perspektif.');
    } finally {
      setRunning(false);
    }
  };

  const WORKFLOW_LENSES = [
    '1. Fundamental',
    '2. Kualitas Bisnis',
    '3. Valuasi',
    '4. Bear Case & Risiko',
    '5. Makro & Sektor',
    '6. Tata Kelola',
    '7. Sintesis Utama',
    '8. Tantangan Adversarial',
  ];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 sm:gap-4" data-testid="multi-perspective-panel">
      <Panel>
        <SectionHeader title="Alur Sekuensial 6 Lensa + Adversarial" meta={['Grounded PostgreSQL']} />
        <div className="p-3 sm:p-4 space-y-3 text-[11px] sm:text-xs">
          <div>
            <label htmlFor="mp-sym" className="block text-[11px] font-medium text-[#475569] dark:text-[#8C95AA] mb-1">
              Emiten BEI Target
            </label>
            <select
              id="mp-sym"
              value={symbol}
              onChange={(e) => onSelectSymbol(e.target.value)}
              className="wt-select w-full"
            >
              {stocks.map((s) => (
                <option key={s.symbol} value={s.symbol}>
                  {s.symbol} — {s.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="mp-focus" className="block text-[11px] font-medium text-[#475569] dark:text-[#8C95AA] mb-1">
              Fokus Pertanyaan Komite Riset
            </label>
            <textarea
              id="mp-focus"
              rows={3}
              value={userFocus}
              onChange={(e) => setUserFocus(e.target.value)}
              className="wt-input !h-auto w-full py-1.5"
            />
          </div>

          <div className="p-2.5 rounded-md border border-[#E2E7F0] dark:border-[#232A3B] bg-[#F1F4F9] dark:bg-[#0B0D13] space-y-1.5">
            <div className="font-medium text-[#0F172A] dark:text-[#F1F5F9] flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-[#6C7CFF]" />
              <span>Tahapan Evaluasi Sekuensial</span>
            </div>
            <div className="grid grid-cols-2 gap-1 text-[10px] text-[#475569] dark:text-[#8C95AA]">
              {WORKFLOW_LENSES.map((l) => (
                <div key={l} className="truncate">
                  • {l}
                </div>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={handleRun}
            disabled={running}
            className="wt-btn-primary w-full"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{running ? 'Menjalankan 6 Lensa Riset...' : `Jalankan Analisis 6 Lensa (${symbol})`}</span>
          </button>
        </div>
      </Panel>

      <Panel className="lg:col-span-2">
        <SectionHeader
          title={
            result
              ? `Laporan Komite Riset Multi-Perspektif — ${result.symbol}`
              : 'Hasil Komite Riset & Tantangan Adversarial'
          }
          meta={result ? [`Model: ${result.model}`, 'Sekuensial (Non-OJK)'] : ['Wajib Sertakan Sinyal Pembatalan']}
        />
        <div className="p-3 sm:p-4">
          {error && (
            <div className="p-3 rounded-md border border-[#D97706]/50 bg-[#D97706]/10 text-[11px] sm:text-xs mb-3">
              {error}
            </div>
          )}
          {result ? (
            <MarkdownSectionRenderer content={result.analysis} highlightAdversarial />
          ) : (
            <div className="text-[11px] sm:text-xs text-[#475569] dark:text-[#8C95AA] space-y-2 leading-relaxed">
              <p>
                Fitur ini mensimulasikan alur kerja komite riset berurutan dari 6 perspektif terpisah (Fundamental, Kualitas Bisnis, Valuasi, Kasus Pesimis, Makro/Sektor, dan Tata Kelola) sebelum menyusun sintesis akhir dan bagian kritis{' '}
                <strong className="text-[#D63C49] dark:text-[#F05A66]">"WHAT COULD MAKE THIS ANALYSIS WRONG?"</strong>.
              </p>
              <p>
                Seluruh angka harga, PER, PBV, ROE, arus kas bebas, dan struktur pemegang saham diambil langsung dari PostgreSQL server-side agar analisis tidak mengarang data.
              </p>
            </div>
          )}
        </div>
      </Panel>
    </div>
  );
}

// 3. Grounded Financial Copilot Q&A Panel
export function FinancialCopilotPanel({
  stocks,
  symbol,
  onSelectSymbol,
}: {
  stocks: StockSummary[];
  symbol: string;
  onSelectSymbol: (sym: string) => void;
}) {
  const { activePortfolio, apiFetch } = useTerminal();
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<
    Array<{ id: string; question: string; symbol: string; answer: string; model: string }>
  >([]);

  const quickPrompts = [
    `Apakah valuasi ${symbol} (PER & PBV) saat ini wajar dibanding kualitas ROE & dividennya?`,
    `Apa risiko utama jika saya memusatkan bobot terlalu besar di ${symbol} saat suku bunga ketat?`,
    `Bandingkan posisi kas & risiko konsentrasi portofolio saya saat ini berdasarkan data terakhir.`,
  ];

  const handleAsk = async (qOverride?: string) => {
    const qText = (qOverride ?? question).trim();
    if (qText.length < 3) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ answer: string; model: string }>('/api/ai/copilot', {
        method: 'POST',
        body: JSON.stringify({
          question: qText,
          symbol,
          portfolioContext: activePortfolio
            ? {
                name: activePortfolio.name,
                totalValueIDR: activePortfolio.summary.totalValue,
                equityValueIDR: activePortfolio.summary.equityValue,
                cashBalanceIDR: activePortfolio.summary.cashBalance,
                unrealizedPnlIDR: activePortfolio.summary.unrealizedPnl,
                holdingsCount: activePortfolio.summary.holdings.length,
                topHoldings: activePortfolio.summary.holdings.slice(0, 5).map((h) => ({
                  symbol: h.symbol,
                  weightPct: h.weightPct,
                  unrealizedPnlPct: h.unrealizedPnlPct,
                })),
              }
            : undefined,
        }),
      });
      setHistory((prev) => [
        { id: String(Date.now()), question: qText, symbol, answer: res.answer, model: res.model },
        ...prev,
      ]);
      if (!qOverride) setQuestion('');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal menghubungi Financial Copilot.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Panel testId="financial-copilot-panel">
      <SectionHeader
        title="Financial Copilot Terverifikasi (Tanya-Jawab Berbasis Data DB & Portofolio)"
        meta={[`Fokus: ${symbol}`, activePortfolio?.name ?? 'Portofolio Aktif']}
        actions={
          <select
            aria-label="Emiten fokus copilot"
            value={symbol}
            onChange={(e) => onSelectSymbol(e.target.value)}
            className="wt-select"
          >
            {stocks.map((s) => (
              <option key={s.symbol} value={s.symbol}>
                Fokus: {s.symbol}
              </option>
            ))}
          </select>
        }
      />

      <div className="p-3 sm:p-4 space-y-3">
        <div className="flex flex-wrap gap-1.5">
          {quickPrompts.map((qp) => (
            <button
              key={qp}
              type="button"
              disabled={loading}
              onClick={() => handleAsk(qp)}
              className="text-left px-2.5 py-1 rounded border border-[#E2E7F0] dark:border-[#232A3B] bg-[#F1F4F9] dark:bg-[#0B0D13] hover:border-[#6C7CFF] text-[10px] sm:text-[11px] text-[#334155] dark:text-[#CBD5E1] transition-colors"
            >
              {qp}
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleAsk();
          }}
          className="flex flex-col sm:flex-row gap-2"
        >
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder={`Tanyakan tentang valuasi, ROE, risiko, atau portofolio (${symbol})...`}
            aria-label="Pertanyaan Financial Copilot"
            className="wt-input flex-1"
          />
          <button type="submit" disabled={loading || question.trim().length < 3} className="wt-btn-primary">
            <Send className="w-3.5 h-3.5" />
            <span>{loading ? 'Menganalisis...' : 'Kirim Pertanyaan'}</span>
          </button>
        </form>

        {error && (
          <div className="p-2.5 rounded-md border border-[#D97706]/50 bg-[#D97706]/10 text-[11px] sm:text-xs">
            {error}
          </div>
        )}

        {history.length === 0 ? (
          <div className="p-4 rounded-md border border-dashed border-[#CBD5E1] dark:border-[#323C54] text-center text-[11px] sm:text-xs text-[#475569] dark:text-[#8C95AA]">
            <MessageSquareText className="w-5 h-5 mx-auto mb-1.5 opacity-60" />
            Pilih pertanyaan cepat di atas atau ajukan pertanyaan analitik. Jawaban disusun terstruktur (Kesimpulan, Bukti Data, Asumsi &amp; Risiko, serta Keterbatasan Data).
          </div>
        ) : (
          <div className="space-y-3">
            {history.map((item) => (
              <div
                key={item.id}
                className="p-3 rounded-md border border-[#E2E7F0] dark:border-[#232A3B] bg-[#F1F4F9]/60 dark:bg-[#0B0D13]/50 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E7F0] dark:border-[#232A3B] pb-1.5">
                  <div className="font-semibold text-xs text-[#0F172A] dark:text-[#F1F5F9]">
                    Q ({item.symbol}): {item.question}
                  </div>
                  <span className="font-mono text-[10px] text-[#475569] dark:text-[#8C95AA]">
                    {item.model}
                  </span>
                </div>
                <MarkdownSectionRenderer content={item.answer} />
              </div>
            ))}
          </div>
        )}
      </div>
    </Panel>
  );
}
