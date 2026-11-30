import { Link } from 'react-router-dom';
import {
  ArrowUpRight,
  BarChart3,
  CandlestickChart,
  Database,
  FlaskConical,
  ShieldAlert,
  BookOpen,
} from 'lucide-react';
import { useTerminal } from '../context/TerminalContext.tsx';
import { formatIDR, formatPct } from '../lib/finance.ts';
import { MetricStrip, PageHeader, Panel, SectionHeader } from '../components/ui/TerminalPrimitives.tsx';

const WORKSPACES = [
  {
    to: '/data-center',
    title: 'Market data',
    description: 'Status sinkronisasi, freshness, dan kualitas data BEI.',
    icon: Database,
    action: 'Buka data center',
  },
  {
    to: '/technical',
    title: 'Indicator research',
    description: 'Analisis teknikal dan indikator kuantitatif pada instrumen BEI.',
    icon: CandlestickChart,
    action: 'Buka indikator',
  },
  {
    to: '/backtest',
    title: 'Backtesting lab',
    description: 'Uji strategi pada histori pasar dengan biaya dan risiko simulasi.',
    icon: FlaskConical,
    action: 'Rancang backtest',
  },
  {
    to: '/risk',
    title: 'Risk analytics',
    description: 'Ukur volatilitas, drawdown, konsentrasi, dan skenario risiko.',
    icon: ShieldAlert,
    action: 'Analisis risiko',
  },
  {
    to: '/journal',
    title: 'Research journal',
    description: 'Simpan tesis, catatan riset, dan keputusan investasi.',
    icon: BookOpen,
    action: 'Buka jurnal',
  },
];

export function QuantResearchPage() {
  const { activePortfolio, stocks } = useTerminal();
  const summary = activePortfolio?.summary;
  const holdingsCount = summary?.holdings.filter((holding) => holding.units > 0).length ?? 0;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Quantitative Research"
        subtitle="Workspace riset BEI yang menghubungkan data pasar terverifikasi, indikator kausal, backtest, dan analisis risiko."
        meta={['IDX', 'IDR', 'Research workspace']}
      />

      <MetricStrip
        columns={4}
        items={[
          { label: 'Instrumen pasar', value: stocks.length.toLocaleString('id-ID'), subValue: 'Katalog saham BEI' },
          { label: 'Posisi portofolio', value: holdingsCount.toLocaleString('id-ID'), subValue: activePortfolio?.name ?? 'Pilih portofolio' },
          { label: 'Nilai portofolio', value: formatIDR(summary?.totalValue), subValue: `Return ${formatPct(summary?.totalReturnPct)}` },
          { label: 'Backtest engine', value: 'Python', subValue: 'Versioned, historical simulation' },
        ]}
      />

      <section aria-labelledby="quant-workspaces-title">
        <div className="mb-2 flex items-center justify-between gap-3">
          <div>
            <h2 id="quant-workspaces-title" className="font-heading text-sm font-semibold">Research workspaces</h2>
            <p className="mt-0.5 text-[11px] text-[#475569] dark:text-[#8C95AA]">
              Modul yang sudah tersedia di WealthTerminal.
            </p>
          </div>
          <BarChart3 className="h-4 w-4 text-[#4F5FEF] dark:text-[#8D9BFF]" aria-hidden="true" />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {WORKSPACES.map((workspace) => {
            const Icon = workspace.icon;
            return (
              <Link
                key={workspace.to}
                to={workspace.to}
                className="group rounded-xl border border-[#E2E7F0] bg-white p-4 transition-colors hover:border-[#4F5FEF]/50 hover:bg-[#F8F9FF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6C7CFF]/50 dark:border-[#232A3B] dark:bg-[#141824] dark:hover:border-[#6C7CFF]/50 dark:hover:bg-[#1B2030]"
              >
                <div className="flex items-start justify-between gap-3">
                  <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#E2E7F0] bg-[#F5F7FA] text-[#4F5FEF] dark:border-[#323C54] dark:bg-[#10131C] dark:text-[#8D9BFF]">
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <ArrowUpRight className="h-4 w-4 text-[#64748B] transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 dark:text-[#8C95AA]" aria-hidden="true" />
                </div>
                <h3 className="mt-3 font-heading text-[13px] font-semibold">{workspace.title}</h3>
                <p className="mt-1 min-h-9 text-[11px] leading-relaxed text-[#475569] dark:text-[#8C95AA]">
                  {workspace.description}
                </p>
                <span className="mt-3 inline-flex text-[11px] font-semibold text-[#4F5FEF] dark:text-[#8D9BFF]">
                  {workspace.action}
                </span>
              </Link>
            );
          })}
        </div>
      </section>

      <Panel>
        <SectionHeader title="Research foundation" meta={['Implemented capabilities']} />
        <div className="grid gap-px bg-[#E2E7F0] dark:bg-[#232A3B] sm:grid-cols-2 xl:grid-cols-4">
          {[
            ['Data provenance', 'Market bars preserve source, import, adjusted close, and quality status.'],
            ['Causal indicators', '18 indicators expose warm-up periods and preserve nulls for unavailable inputs.'],
            ['Reproducible runs', 'Backtests capture parameters, engine version, equity curve, trades, and metrics.'],
            ['Ownership controls', 'Imports and research records are tied to the authenticated workspace user.'],
          ].map(([title, detail]) => (
            <div key={title} className="bg-white p-3.5 dark:bg-[#141824]">
              <h3 className="text-[11px] font-semibold">{title}</h3>
              <p className="mt-1 text-[10.5px] leading-relaxed text-[#475569] dark:text-[#8C95AA]">{detail}</p>
            </div>
          ))}
        </div>
      </Panel>

      <p className="text-[10.5px] leading-relaxed text-[#64748B] dark:text-[#8C95AA]">
        Paper trading dan parameter optimization yang terorkestrasi belum diaktifkan. Tidak ada simulasi atau order yang ditampilkan sebagai fitur aktif sebelum jalur eksekusinya tersedia.
      </p>
    </div>
  );
}
