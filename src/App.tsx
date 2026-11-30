import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { TerminalProvider } from './context/TerminalContext.tsx';
import { TerminalShell } from './components/layout/TerminalShell.tsx';
import { TableSkeleton } from './components/ui/TerminalPrimitives.tsx';

const DashboardPage = lazy(() => import('./pages/DashboardPage.tsx').then((m) => ({ default: m.DashboardPage })));
const QuantResearchPage = lazy(() => import('./pages/QuantResearchPage.tsx').then((m) => ({ default: m.QuantResearchPage })));
const PortfolioListPage = lazy(() => import('./pages/PortfolioPages.tsx').then((m) => ({ default: m.PortfolioListPage })));
const PortfolioDetailPage = lazy(() => import('./pages/PortfolioPages.tsx').then((m) => ({ default: m.PortfolioDetailPage })));
const HoldingsPage = lazy(() => import('./pages/PortfolioPages.tsx').then((m) => ({ default: m.HoldingsPage })));
const TransactionsPage = lazy(() => import('./pages/PortfolioPages.tsx').then((m) => ({ default: m.TransactionsPage })));
const MarketsPage = lazy(() => import('./pages/MarketPages.tsx').then((m) => ({ default: m.MarketsPage })));
const StocksListPage = lazy(() => import('./pages/MarketPages.tsx').then((m) => ({ default: m.StocksListPage })));
const StockDetailPage = lazy(() => import('./pages/MarketPages.tsx').then((m) => ({ default: m.StockDetailPage })));
const ScreenerPage = lazy(() => import('./pages/ScreenerPage.tsx').then((m) => ({ default: m.ScreenerPage })));
const ResearchPage = lazy(() => import('./pages/ResearchAndValuationPages.tsx').then((m) => ({ default: m.ResearchPage })));
const ValuationPage = lazy(() => import('./pages/ResearchAndValuationPages.tsx').then((m) => ({ default: m.ValuationPage })));
const TechnicalPage = lazy(() => import('./pages/TechnicalPage.tsx').then((m) => ({ default: m.TechnicalPage })));
const DividendsPage = lazy(() => import('./pages/DividendsAndSectorsPages.tsx').then((m) => ({ default: m.DividendsPage })));
const SectorsPage = lazy(() => import('./pages/DividendsAndSectorsPages.tsx').then((m) => ({ default: m.SectorsPage })));
const RiskPage = lazy(() => import('./pages/RiskPage.tsx').then((m) => ({ default: m.RiskPage })));
const BacktestBuilderPage = lazy(() => import('./pages/BacktestPages.tsx').then((m) => ({ default: m.BacktestBuilderPage })));
const BacktestDetailPage = lazy(() => import('./pages/BacktestPages.tsx').then((m) => ({ default: m.BacktestDetailPage })));
const WatchlistsPage = lazy(() => import('./pages/WorkspaceToolsPages.tsx').then((m) => ({ default: m.WatchlistsPage })));
const JournalPage = lazy(() => import('./pages/WorkspaceToolsPages.tsx').then((m) => ({ default: m.JournalPage })));
const ReportsPage = lazy(() => import('./pages/WorkspaceToolsPages.tsx').then((m) => ({ default: m.ReportsPage })));
const DataCenterPage = lazy(() => import('./pages/WorkspaceToolsPages.tsx').then((m) => ({ default: m.DataCenterPage })));
const SettingsPage = lazy(() => import('./pages/WorkspaceToolsPages.tsx').then((m) => ({ default: m.SettingsPage })));

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class TerminalErrorBoundary extends React.Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(err: Error): ErrorBoundaryState {
    return { hasError: true, message: err?.message || 'Terjadi kendala saat memuat tampilan.' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="p-4 sm:p-6 bg-white dark:bg-[#141824] border border-[#E2E7F0] dark:border-[#232A3B] rounded-xl space-y-3 text-xs">
          <h2 className="font-heading text-sm font-semibold text-[#D63C49] dark:text-[#F05A66]">
            Gagal Memuat Modul Terminal
          </h2>
          <p className="text-[#475569] dark:text-[#8C95AA]">{this.state.message}</p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, message: '' })}
              className="wt-btn-primary"
            >
              Coba Lagi
            </button>
            <button
              type="button"
              onClick={() => window.location.assign('/dashboard')}
              className="wt-btn-secondary"
            >
              Kembali ke Dasbor
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function RouteFallback() {
  return (
    <div className="bg-white dark:bg-[#141824] border border-[#E2E7F0] dark:border-[#232A3B] rounded-xl">
      <TableSkeleton rows={6} cols={4} />
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <TerminalProvider>
        <TerminalShell>
          <TerminalErrorBoundary>
            <Suspense fallback={<RouteFallback />}>
              <Routes>
                <Route path="/" element={<Navigate to="/dashboard" replace />} />
                <Route path="/dashboard" element={<DashboardPage />} />
                <Route path="/quant" element={<QuantResearchPage />} />
                <Route path="/portfolio" element={<PortfolioListPage />} />
                <Route path="/portfolio/:id" element={<PortfolioDetailPage />} />
                <Route path="/holdings" element={<HoldingsPage />} />
                <Route path="/transactions" element={<TransactionsPage />} />
                <Route path="/markets" element={<MarketsPage />} />
                <Route path="/stocks" element={<StocksListPage />} />
                <Route path="/stocks/:symbol" element={<StockDetailPage />} />
                <Route path="/screener" element={<ScreenerPage />} />
                <Route path="/research" element={<ResearchPage />} />
                <Route path="/valuation" element={<ValuationPage />} />
                <Route path="/technical" element={<TechnicalPage />} />
                <Route path="/dividends" element={<DividendsPage />} />
                <Route path="/sectors" element={<SectorsPage />} />
                <Route path="/risk" element={<RiskPage />} />
                <Route path="/backtest" element={<BacktestBuilderPage />} />
                <Route path="/backtest/:id" element={<BacktestDetailPage />} />
                <Route path="/watchlists" element={<WatchlistsPage />} />
                <Route path="/journal" element={<JournalPage />} />
                <Route path="/reports" element={<ReportsPage />} />
                <Route path="/data-center" element={<DataCenterPage />} />
                <Route path="/settings" element={<SettingsPage />} />
                <Route path="*" element={<Navigate to="/dashboard" replace />} />
              </Routes>
            </Suspense>
          </TerminalErrorBoundary>
        </TerminalShell>
      </TerminalProvider>
    </BrowserRouter>
  );
}
