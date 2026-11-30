import React, { useState, useMemo, useRef, useEffect } from 'react';
import { Link, NavLink, useNavigate, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  Briefcase,
  Layers,
  ArrowLeftRight,
  Globe,
  Building2,
  Filter,
  Sparkles,
  Calculator,
  CandlestickChart,
  Coins,
  PieChart,
  ShieldAlert,
  FlaskConical,
  Bookmark,
  BookOpen,
  FileSpreadsheet,
  Database,
  Settings,
  Search,
  Sun,
  Moon,
  User,
  UserPlus,
  Check,
  ChevronDown,
  Pencil,
  Trash2,
  Copy,
  Menu,
  X,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  AlertCircle,
  Info,
  RefreshCw,
} from 'lucide-react';
import { useTerminal } from '../../context/TerminalContext.tsx';
import { formatCompactIDR, formatIDR, formatPct } from '../../lib/finance.ts';
import {
  computeMarketStripSnapshot,
  formatCompactVolume,
  useDebouncedValue,
} from '../../lib/responsiveTerminal.ts';

interface NavGroup {
  label: string;
  items: Array<{
    to: string;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Ringkasan & Portofolio',
    items: [
      { to: '/dashboard', label: 'Dasbor', icon: LayoutDashboard },
      { to: '/portfolio', label: 'Portofolio', icon: Briefcase },
      { to: '/holdings', label: 'Kepemilikan', icon: Layers },
      { to: '/transactions', label: 'Transaksi', icon: ArrowLeftRight },
    ],
  },
  {
    label: 'Pasar & Emiten BEI',
    items: [
      { to: '/markets', label: 'Pasar BEI', icon: Globe },
      { to: '/stocks', label: 'Daftar Saham', icon: Building2 },
      { to: '/screener', label: 'Screener', icon: Filter },
      { to: '/dividends', label: 'Dividen & Aksi', icon: Coins },
      { to: '/sectors', label: 'Intelijen Sektor', icon: PieChart },
    ],
  },
  {
    label: 'Riset & Kuantitatif',
    items: [
      { to: '/quant', label: 'Quant Dashboard', icon: CandlestickChart },
      { to: '/research', label: 'Riset & AI', icon: Sparkles },
      { to: '/valuation', label: 'Lab Valuasi', icon: Calculator },
      { to: '/technical', label: 'Analisis Teknikal', icon: CandlestickChart },
      { to: '/risk', label: 'Analitik Risiko', icon: ShieldAlert },
      { to: '/backtest', label: 'Backtesting', icon: FlaskConical },
    ],
  },
  {
    label: 'Alat & Operasi',
    items: [
      { to: '/watchlists', label: 'Watchlist & Alert', icon: Bookmark },
      { to: '/journal', label: 'Jurnal Investasi', icon: BookOpen },
      { to: '/reports', label: 'Pusat Laporan', icon: FileSpreadsheet },
      { to: '/data-center', label: 'Operasi Data', icon: Database },
      { to: '/settings', label: 'Pengaturan', icon: Settings },
    ],
  },
];

const MOBILE_PRIMARY_ROUTES = new Set(['/dashboard', '/markets', '/watchlists', '/portfolio']);

export function TerminalShell({ children }: { children: React.ReactNode }) {
  const {
    theme,
    toggleTheme,
    workspaceUser,
    workspaceUsers,
    switchWorkspaceUser,
    createWorkspaceUser,
    renameWorkspaceUser,
    deleteWorkspaceUser,
    notify,
    stocks,
    portfolios,
    activePortfolioId,
    setActivePortfolioId,
    overview,
    syncingLive,
    syncLiveMarket,
    lastSyncedAt,
    toasts,
    dismissToast,
  } = useTerminal();

  const navigate = useNavigate();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearch = useDebouncedValue(searchQuery, 140);
  const [searchOpen, setSearchOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [newUserName, setNewUserName] = useState('');
  const [newUserId, setNewUserId] = useState('');
  const [showAddUser, setShowAddUser] = useState(false);
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [editingUserName, setEditingUserName] = useState('');
  const [dbStatus, setDbStatus] = useState<{
    state: 'checking' | 'connected' | 'error';
    latencyMs: number | null;
    checkedAt: string | null;
  }>({ state: 'checking', latencyMs: null, checkedAt: null });
  const searchWrapRef = useRef<HTMLDivElement | null>(null);
  const userMenuWrapRef = useRef<HTMLDivElement | null>(null);

  const checkDbConnectivity = async (signal?: AbortSignal) => {
    setDbStatus((prev) => ({ ...prev, state: 'checking' }));
    try {
      const res = await fetch('/api/health/db', { signal });
      const data = (await res.json().catch(() => ({}))) as {
        connected?: boolean;
        latencyMs?: number;
        checkedAt?: string;
      };
      if (res.ok && data.connected) {
        setDbStatus({
          state: 'connected',
          latencyMs: typeof data.latencyMs === 'number' ? data.latencyMs : null,
          checkedAt: data.checkedAt ?? null,
        });
      } else {
        setDbStatus({ state: 'error', latencyMs: null, checkedAt: data.checkedAt ?? null });
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setDbStatus({ state: 'error', latencyMs: null, checkedAt: null });
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    checkDbConnectivity(controller.signal);
    return () => controller.abort();
  }, []);

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (searchWrapRef.current && !searchWrapRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
      }
      if (userMenuWrapRef.current && !userMenuWrapRef.current.contains(e.target as Node)) {
        setUserMenuOpen(false);
        setEditingUserId(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const searchResults = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    if (!q) return stocks.slice(0, 6);
    return stocks
      .filter(
        (s) =>
          s.symbol.toLowerCase().includes(q) ||
          s.name.toLowerCase().includes(q) ||
          s.sectorName.toLowerCase().includes(q)
      )
      .slice(0, 8);
  }, [debouncedSearch, stocks]);

  const ihsg = overview?.indices.find((i) => i.symbol === '^JKSE');
  const marketStrip = useMemo(
    () => computeMarketStripSnapshot(overview, stocks),
    [overview, stocks]
  );

  const syncedTimeShort = lastSyncedAt
    ? new Date(lastSyncedAt).toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Asia/Jakarta',
      })
    : null;

  const isSecondaryMobileRoute = !MOBILE_PRIMARY_ROUTES.has(location.pathname);

  const userInitial = (workspaceUser.name || 'U').trim().charAt(0).toUpperCase();

  return (
    <div className="wt-dvh-shell flex bg-[#F5F7FA] dark:bg-[#0B0D13] text-[#0F172A] dark:text-[#F1F5F9]">
      {/* Mobile drawer overlay */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/60 backdrop-blur-[1px] lg:hidden transition-opacity duration-150"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Persistent Left Navigation Rail (Desktop) + Slide Drawer (Mobile) */}
      <aside
        className={`print:hidden fixed lg:sticky top-0 left-0 z-50 h-[100dvh] flex flex-col bg-white dark:bg-[#10131C] border-r border-[#E2E7F0] dark:border-[#232A3B] transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] wt-safe-top wt-safe-bottom ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        } ${collapsed ? 'w-[68px]' : 'w-[220px]'} shrink-0`}
        aria-label="Navigasi Utama"
      >
        {/* Brand Header */}
        <div className="h-12 sm:h-14 px-3.5 flex items-center justify-between border-b border-[#E2E7F0] dark:border-[#232A3B] shrink-0">
          <Link
            to="/dashboard"
            className="flex items-center gap-2.5 min-w-0 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6C7CFF]/50"
            aria-label="WealthTerminal Beranda"
          >
            <div className="w-8 h-8 rounded-lg bg-[#4F5FEF] dark:bg-[#6C7CFF] flex items-center justify-center shrink-0">
              <span className="font-heading font-semibold text-xs tracking-tight text-white">WT</span>
            </div>
            {!collapsed && (
              <div className="min-w-0">
                <div className="font-heading font-semibold text-[13.5px] leading-tight tracking-tight text-[#0F172A] dark:text-[#F1F5F9] truncate">
                  WealthTerminal
                </div>
                <div className="text-[10.5px] text-[#475569] dark:text-[#8C95AA] truncate">
                  IDX Wealth Intelligence
                </div>
              </div>
            )}
          </Link>
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? 'Perluas bilah sisi' : 'Ciutkan bilah sisi'}
            className="hidden lg:flex items-center justify-center w-7 h-7 rounded-md border border-[#E2E7F0] dark:border-[#232A3B] text-[#475569] dark:text-[#8C95AA] hover:text-[#0F172A] dark:hover:text-[#F1F5F9] hover:bg-[#F1F4F9] dark:hover:bg-[#1B2030] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6C7CFF]/40"
          >
            {collapsed ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronLeft className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            aria-label="Tutup menu navigasi"
            className="lg:hidden min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center rounded-md text-[#475569] dark:text-[#8C95AA] hover:bg-[#F1F4F9] dark:hover:bg-[#1B2030] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6C7CFF]/40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mobile Portfolio Switcher inside Drawer */}
        {!collapsed && portfolios.length > 0 && (
          <div className="sm:hidden px-3 py-2 border-b border-[#E2E7F0] dark:border-[#232A3B] bg-[#F1F4F9] dark:bg-[#0B0D13]">
            <label htmlFor="mobile-portfolio-select" className="block text-[10px] font-medium text-[#475569] dark:text-[#8C95AA] mb-1">
              Portofolio Aktif
            </label>
            <select
              id="mobile-portfolio-select"
              value={activePortfolioId}
              onChange={(e) => setActivePortfolioId(e.target.value)}
              className="wt-select w-full !h-9"
            >
              {portfolios.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* IHSG Live Benchmark Strip inside Sidebar */}
        {!collapsed && ihsg && (
          <div className="px-3.5 py-2.5 border-b border-[#E2E7F0] dark:border-[#232A3B] bg-[#F5F7FA] dark:bg-[#141824]/70">
            <div className="flex items-center justify-between text-[10.5px] gap-1">
              <span className="font-medium text-[#475569] dark:text-[#8C95AA]">IHSG (^JKSE)</span>
              <div className="flex items-center gap-1.5">
                <span
                  className={`font-mono tabular-nums font-semibold ${
                    ihsg.changePct >= 0
                      ? 'text-[#0D946C] dark:text-[#1FD195]'
                      : 'text-[#D63C49] dark:text-[#F05A66]'
                  }`}
                >
                  {formatPct(ihsg.changePct)}
                </span>
                <button
                  type="button"
                  onClick={() => syncLiveMarket()}
                  disabled={syncingLive}
                  aria-label="Sinkronkan data live BEI"
                  title="Sinkronkan harga live IHSG & saham BEI"
                  className="p-1 rounded text-[#475569] dark:text-[#8C95AA] hover:text-[#4F5FEF] dark:hover:text-[#8D9BFF] disabled:opacity-50 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6C7CFF]/40"
                >
                  <RefreshCw className={`w-3 h-3 ${syncingLive ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>
            <div className="flex items-center justify-between mt-0.5">
              <span className="font-mono tabular-nums text-[13px] font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                {ihsg.close.toLocaleString('id-ID', { maximumFractionDigits: 2 })}
              </span>
              <span className="font-mono tabular-nums text-[10px] text-[#475569] dark:text-[#8C95AA]">
                {ihsg.priceDate ?? '—'}
              </span>
            </div>
          </div>
        )}

        {/* Navigation Groups */}
        <nav className="flex-1 overflow-y-auto py-3 px-2.5 space-y-4">
          {NAV_GROUPS.map((group) => (
            <div key={group.label}>
              {!collapsed && (
                <div className="px-2.5 mb-1.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-[#64748B] dark:text-[#6B7489]">
                  {group.label}
                </div>
              )}
              <ul className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <li key={item.to}>
                      <NavLink
                        to={item.to}
                        title={collapsed ? item.label : undefined}
                        className={({ isActive }) =>
                          `flex items-center gap-2.5 px-2.5 min-h-[38px] lg:min-h-0 lg:h-8 rounded-lg text-xs font-medium transition-colors duration-150 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6C7CFF]/40 ${
                            isActive
                              ? 'bg-[#4F5FEF]/10 text-[#4F5FEF] dark:bg-[#6C7CFF]/15 dark:text-[#9AA6FF] border border-[#4F5FEF]/25 dark:border-[#6C7CFF]/30'
                              : 'text-[#475569] dark:text-[#8C95AA] hover:bg-[#F1F4F9] dark:hover:bg-[#1B2030] hover:text-[#0F172A] dark:hover:text-[#F1F5F9] border border-transparent'
                          }`
                        }
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        {!collapsed && <span className="truncate">{item.label}</span>}
                      </NavLink>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        {/* Bottom Workspace User Card */}
        {!collapsed && (
          <div className="px-3.5 py-2.5 border-t border-[#E2E7F0] dark:border-[#232A3B] flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-full bg-[#4F5FEF]/15 dark:bg-[#6C7CFF]/20 text-[#4F5FEF] dark:text-[#9AA6FF] font-heading font-semibold text-xs flex items-center justify-center shrink-0">
              {userInitial}
            </div>
            <div className="min-w-0 text-[11px] text-[#475569] dark:text-[#8C95AA]">
              <div className="font-medium text-[#0F172A] dark:text-[#F1F5F9] truncate">
                {workspaceUser.name}
              </div>
              <div className="font-mono text-[10px] truncate">
                Cloud SQL · {workspaceUser.id}
              </div>
            </div>
          </div>
        )}
      </aside>

      {/* Main Content Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Compact Sticky Single-Row Top Bar */}
        <header className="print:hidden sticky top-0 z-30 wt-safe-top bg-white/95 dark:bg-[#10131C]/95 backdrop-blur-sm border-b border-[#E2E7F0] dark:border-[#232A3B]">
          <div className="h-11 sm:h-12 px-2 sm:px-6 flex items-center justify-between gap-1.5 sm:gap-3">
            {/* Left Zone: Mobile toggle + Global Stock Search */}
            <div className="flex items-center gap-1.5 sm:gap-2.5 flex-1 min-w-0 max-w-md" ref={searchWrapRef}>
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                aria-label="Buka menu navigasi"
                className="lg:hidden min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg border border-[#E2E7F0] dark:border-[#232A3B] bg-[#F1F4F9] dark:bg-[#1B2030] text-[#475569] dark:text-[#8C95AA] shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6C7CFF]/40"
              >
                <Menu className="w-4 h-4" />
              </button>

              <div className="relative flex-1 min-w-0">
                <Search className="w-3.5 h-3.5 text-[#64748B] dark:text-[#8C95AA] absolute left-2 sm:left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <label htmlFor="global-stock-search" className="sr-only">
                  Cari emiten BEI berdasarkan ticker atau nama perusahaan
                </label>
                <input
                  id="global-stock-search"
                  type="text"
                  value={searchQuery}
                  onFocus={() => setSearchOpen(true)}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setSearchOpen(true);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && searchResults.length > 0) {
                      navigate(`/stocks/${searchResults[0].symbol}`);
                      setSearchOpen(false);
                      setSearchQuery('');
                    } else if (e.key === 'Escape') {
                      setSearchOpen(false);
                    }
                  }}
                  placeholder="Cari saham (BBCA...)"
                  className="wt-input w-full !h-8 pl-7 sm:pl-8 pr-2 sm:pr-3 placeholder:text-[#64748B] dark:placeholder:text-[#6B7489]"
                />

                {searchOpen && searchResults.length > 0 && (
                  <div className="absolute left-0 right-0 top-9 z-50 bg-white dark:bg-[#141824] border border-[#E2E7F0] dark:border-[#323C54] rounded-xl shadow-xl max-h-80 overflow-y-auto">
                    {searchResults.map((s) => (
                      <button
                        key={s.symbol}
                        type="button"
                        onClick={() => {
                          navigate(`/stocks/${s.symbol}`);
                          setSearchOpen(false);
                          setSearchQuery('');
                        }}
                        className="w-full px-3 py-2 flex items-center justify-between text-left hover:bg-[#F1F4F9] dark:hover:bg-[#1B2030] border-b last:border-b-0 border-[#E2E7F0]/70 dark:border-[#232A3B]/70 transition-colors duration-120"
                      >
                        <div className="min-w-0 pr-2">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs font-semibold text-[#4F5FEF] dark:text-[#8D9BFF]">
                              {s.symbol}
                            </span>
                            <span className="text-[11px] text-[#475569] dark:text-[#8C95AA] truncate">
                              {s.sectorName}
                            </span>
                          </div>
                          <div className="text-xs text-[#0F172A] dark:text-[#F1F5F9] truncate">{s.name}</div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-mono tabular-nums text-xs font-medium">{formatIDR(s.close)}</div>
                          <div
                            className={`font-mono tabular-nums text-[11px] ${
                              s.changePct >= 0
                                ? 'text-[#0D946C] dark:text-[#1FD195]'
                                : 'text-[#D63C49] dark:text-[#F05A66]'
                            }`}
                          >
                            {formatPct(s.changePct)}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Right Zone: DB Status + Active Portfolio Switcher + Theme + Workspace User */}
            <div className="flex items-center gap-1 sm:gap-2 shrink-0">
              <button
                type="button"
                data-testid="db-status-indicator"
                onClick={() => checkDbConnectivity()}
                title={
                  dbStatus.state === 'connected'
                    ? `Cloud SQL PostgreSQL terhubung (${dbStatus.latencyMs ?? 0} ms) — Klik untuk verifikasi ulang`
                    : dbStatus.state === 'error'
                      ? 'Koneksi Cloud SQL terputus — Klik untuk coba ulang'
                      : 'Memeriksa koneksi Cloud SQL PostgreSQL...'
                }
                aria-label={
                  dbStatus.state === 'connected'
                    ? `Status koneksi database Cloud SQL: Terhubung (${dbStatus.latencyMs ?? 0} ms)`
                    : dbStatus.state === 'error'
                      ? 'Status koneksi database Cloud SQL: Terputus'
                      : 'Status koneksi database Cloud SQL: Memeriksa'
                }
                className="wt-btn-secondary !h-8 !px-2 sm:!px-2.5"
              >
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    dbStatus.state === 'connected'
                      ? 'bg-[#1FD195]'
                      : dbStatus.state === 'error'
                        ? 'bg-[#F05A66]'
                        : 'bg-[#E5A93B] animate-pulse'
                  }`}
                  aria-hidden="true"
                />
                <span className="hidden md:inline">
                  {dbStatus.state === 'connected'
                    ? 'Connected'
                    : dbStatus.state === 'error'
                      ? 'DB Offline'
                      : 'Checking...'}
                </span>
                {dbStatus.state === 'connected' && dbStatus.latencyMs !== null && (
                  <span className="hidden xl:inline font-mono tabular-nums text-[10.5px] text-[#475569] dark:text-[#8C95AA]">
                    {dbStatus.latencyMs}ms
                  </span>
                )}
              </button>

              <div className="hidden sm:flex items-center gap-1.5">
                <label htmlFor="active-portfolio-select" className="sr-only">
                  Pilih portofolio aktif
                </label>
                <select
                  id="active-portfolio-select"
                  value={activePortfolioId}
                  onChange={(e) => setActivePortfolioId(e.target.value)}
                  className="wt-select max-w-[200px] lg:max-w-[240px]"
                >
                  {portfolios.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                onClick={toggleTheme}
                aria-label={theme === 'dark' ? 'Ubah ke mode terang' : 'Ubah ke mode gelap'}
                className="wt-btn-secondary !h-8 !w-8 !px-0"
              >
                {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              </button>

              <div className="relative" ref={userMenuWrapRef}>
                <button
                  type="button"
                  data-testid="workspace-user-switcher"
                  onClick={() => setUserMenuOpen((v) => !v)}
                  aria-expanded={userMenuOpen}
                  aria-label={`Profil user aktif: ${workspaceUser.name}`}
                  className="wt-btn-secondary !h-8 !px-2 sm:!px-2.5 max-w-[104px] sm:max-w-[180px]"
                >
                  <User className="w-3.5 h-3.5 text-[#4F5FEF] dark:text-[#8D9BFF] shrink-0" />
                  <span className="truncate text-[11px] sm:text-xs font-medium">{workspaceUser.name}</span>
                  <ChevronDown className="w-3 h-3 shrink-0 opacity-70" />
                </button>

                {userMenuOpen && (
                  <div
                    className="absolute right-0 top-10 z-50 w-[min(calc(100vw-1rem),20rem)] rounded-xl border border-[#E2E7F0] dark:border-[#323C54] bg-white dark:bg-[#141824] shadow-xl p-3 space-y-2.5 text-xs"
                    data-testid="workspace-user-menu"
                  >
                    <div className="flex items-center justify-between border-b border-[#E2E7F0] dark:border-[#232A3B] pb-2">
                      <div>
                        <div className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                          Workspace Per User
                        </div>
                        <div className="text-[10px] text-[#475569] dark:text-[#8C95AA]">
                          Data tersimpan terpisah per user tanpa login Google
                        </div>
                      </div>
                    </div>

                    <div className="space-y-1 max-h-52 overflow-y-auto">
                      {workspaceUsers.map((u) => {
                        const isActive = u.id === workspaceUser.id;
                        const isEditing = editingUserId === u.id;
                        return (
                          <div
                            key={u.id}
                            className={`flex items-center justify-between gap-1.5 p-2 rounded-lg border transition-colors ${
                              isActive
                                ? 'border-[#4F5FEF]/40 dark:border-[#6C7CFF]/45 bg-[#4F5FEF]/8 dark:bg-[#6C7CFF]/12'
                                : 'border-transparent hover:bg-[#F1F4F9] dark:hover:bg-[#1B2030]'
                            }`}
                          >
                            {isEditing ? (
                              <form
                                className="flex-1 flex items-center gap-1"
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  renameWorkspaceUser(u.id, editingUserName);
                                  setEditingUserId(null);
                                }}
                              >
                                <input
                                  type="text"
                                  autoFocus
                                  value={editingUserName}
                                  onChange={(e) => setEditingUserName(e.target.value)}
                                  aria-label="Ubah nama user"
                                  className="wt-input !h-7 flex-1 text-xs"
                                />
                                <button type="submit" className="wt-btn-primary !h-7 !px-2 text-[11px]">
                                  Simpan
                                </button>
                              </form>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    switchWorkspaceUser(u.id);
                                    setUserMenuOpen(false);
                                  }}
                                  className="flex-1 min-w-0 text-left flex items-center gap-2"
                                >
                                  <span
                                    className={`w-4 h-4 rounded-full flex items-center justify-center shrink-0 ${
                                      isActive
                                        ? 'bg-[#4F5FEF] dark:bg-[#6C7CFF] text-white'
                                        : 'bg-[#E2E7F0] dark:bg-[#232A3B] text-[#475569] dark:text-[#8C95AA]'
                                    }`}
                                  >
                                    {isActive ? <Check className="w-2.5 h-2.5" /> : <User className="w-2.5 h-2.5" />}
                                  </span>
                                  <div className="min-w-0">
                                    <div className="font-medium text-[#0F172A] dark:text-[#F1F5F9] truncate">
                                      {u.name}
                                    </div>
                                    <div className="font-mono text-[10px] text-[#475569] dark:text-[#8C95AA] truncate">
                                      {u.id}
                                    </div>
                                  </div>
                                </button>
                                <div className="flex items-center gap-0.5 shrink-0">
                                  <button
                                    type="button"
                                    title="Salin ID User"
                                    aria-label={`Salin ID ${u.name}`}
                                    onClick={() => {
                                      navigator.clipboard?.writeText(u.id).catch(() => {});
                                      notify('info', `ID User "${u.id}" disalin.`);
                                    }}
                                    className="p-1.5 rounded text-[#475569] dark:text-[#8C95AA] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]"
                                  >
                                    <Copy className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    title="Ubah Nama User"
                                    aria-label={`Ubah nama ${u.name}`}
                                    onClick={() => {
                                      setEditingUserId(u.id);
                                      setEditingUserName(u.name);
                                    }}
                                    className="p-1.5 rounded text-[#475569] dark:text-[#8C95AA] hover:text-[#4F5FEF] dark:hover:text-[#8D9BFF]"
                                  >
                                    <Pencil className="w-3 h-3" />
                                  </button>
                                  {workspaceUsers.length > 1 && (
                                    <button
                                      type="button"
                                      title="Hapus Profil User"
                                      aria-label={`Hapus ${u.name}`}
                                      onClick={() => deleteWorkspaceUser(u.id)}
                                      className="p-1.5 rounded text-[#475569] dark:text-[#8C95AA] hover:text-[#D63C49] dark:hover:text-[#F05A66]"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                    </button>
                                  )}
                                </div>
                              </>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {showAddUser ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (!newUserName.trim()) return;
                          createWorkspaceUser(newUserName, newUserId || undefined);
                          setNewUserName('');
                          setNewUserId('');
                          setShowAddUser(false);
                          setUserMenuOpen(false);
                        }}
                        className="pt-2 border-t border-[#E2E7F0] dark:border-[#232A3B] space-y-2"
                      >
                        <div>
                          <label htmlFor="new-ws-user-name" className="block text-[10px] font-medium text-[#475569] dark:text-[#8C95AA] mb-1">
                            Nama User Baru
                          </label>
                          <input
                            id="new-ws-user-name"
                            type="text"
                            required
                            minLength={2}
                            maxLength={60}
                            value={newUserName}
                            onChange={(e) => setNewUserName(e.target.value)}
                            placeholder="Contoh: Budi / Portofolio Keluarga"
                            className="wt-input w-full !h-8 text-xs"
                          />
                        </div>
                        <div>
                          <label htmlFor="new-ws-user-id" className="block text-[10px] font-medium text-[#475569] dark:text-[#8C95AA] mb-1">
                            ID User Kustom (Opsional, untuk muat ulang data lama)
                          </label>
                          <input
                            id="new-ws-user-id"
                            type="text"
                            maxLength={48}
                            value={newUserId}
                            onChange={(e) => setNewUserId(e.target.value)}
                            placeholder="Otomatis jika dikosongkan"
                            className="wt-input w-full !h-8 font-mono text-xs"
                          />
                        </div>
                        <div className="flex justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setShowAddUser(false)}
                            className="wt-btn-secondary !h-7 !px-2.5 text-[11px]"
                          >
                            Batal
                          </button>
                          <button type="submit" className="wt-btn-primary !h-7 !px-3 text-[11px]">
                            Buat &amp; Masuk
                          </button>
                        </div>
                      </form>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setShowAddUser(true)}
                        className="wt-btn-primary w-full !h-8 text-xs"
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        <span>Tambah / Muat User Lain</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </header>

        {/* Compact Market Overview Top Strip */}
        <div
          data-testid="market-overview-strip"
          aria-label="Strip Ringkasan Pasar BEI"
          className="print:hidden bg-[#F1F4F9] dark:bg-[#0B0D13] border-b border-[#E2E7F0] dark:border-[#232A3B] px-2.5 sm:px-6"
        >
          <div className="max-w-[1600px] mx-auto flex items-center justify-between gap-3 py-1.5 overflow-x-auto wt-no-scrollbar text-[10.5px] sm:text-[11px] font-mono tabular-nums whitespace-nowrap">
            <div className="flex items-center gap-2 sm:gap-3 shrink-0">
              <Link
                to="/markets"
                className="inline-flex items-center gap-1.5 hover:text-[#4F5FEF] dark:hover:text-[#8D9BFF] transition-colors"
              >
                <span className="font-semibold text-[#475569] dark:text-[#8C95AA]">IHSG</span>
                <span className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                  {marketStrip.ihsgClose !== null
                    ? marketStrip.ihsgClose.toLocaleString('id-ID', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })
                    : '—'}
                </span>
                <span
                  className={
                    (marketStrip.ihsgChangePct ?? 0) >= 0
                      ? 'text-[#0D946C] dark:text-[#1FD195] font-semibold'
                      : 'text-[#D63C49] dark:text-[#F05A66] font-semibold'
                  }
                >
                  {formatPct(marketStrip.ihsgChangePct)}
                </span>
              </Link>
              <span className="text-[#CBD5E1] dark:text-[#323C54]" aria-hidden="true">·</span>
              <span className="text-[#475569] dark:text-[#8C95AA]">
                Vol <strong className="text-[#0F172A] dark:text-[#F1F5F9] font-medium">{formatCompactVolume(marketStrip.totalVolume)}</strong>
              </span>
              <span className="text-[#CBD5E1] dark:text-[#323C54]" aria-hidden="true">·</span>
              <span className="text-[#475569] dark:text-[#8C95AA]">
                MCap <strong className="text-[#0F172A] dark:text-[#F1F5F9] font-medium">{formatCompactIDR(marketStrip.totalMarketCap)}</strong>
              </span>
              <span className="text-[#CBD5E1] dark:text-[#323C54]" aria-hidden="true">·</span>
              <span className="text-[#475569] dark:text-[#8C95AA]">
                A/D{' '}
                <strong className="text-[#0D946C] dark:text-[#1FD195] font-medium">{marketStrip.advancers}</strong>
                /
                <strong className="text-[#D63C49] dark:text-[#F05A66] font-medium">{marketStrip.decliners}</strong>
              </span>
            </div>

            <div className="flex items-center gap-2 sm:gap-2.5 shrink-0 text-[#475569] dark:text-[#8C95AA]">
              <span className="inline-flex items-center gap-1.5">
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    marketStrip.isMarketOpen ? 'bg-[#1FD195]' : 'bg-[#64748B] dark:bg-[#8C95AA]'
                  }`}
                  aria-hidden="true"
                />
                <span>{marketStrip.marketStatusLabel}</span>
              </span>
              <span className="text-[#CBD5E1] dark:text-[#323C54]" aria-hidden="true">·</span>
              <span>
                Upd {marketStrip.latestDate}
                {syncedTimeShort ? ` (${syncedTimeShort} WIB)` : ''}
              </span>
              <button
                type="button"
                onClick={() => syncLiveMarket()}
                disabled={syncingLive}
                aria-label="Segarkan data pasar BEI"
                title="Sinkronkan harga live BEI"
                className="inline-flex items-center gap-1 text-[#4F5FEF] dark:text-[#8D9BFF] hover:underline disabled:opacity-50"
              >
                <RefreshCw className={`w-3 h-3 ${syncingLive ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">{syncingLive ? 'Sync...' : 'Sync'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Main Scrollable Canvas */}
        <main className="flex-1 min-w-0 p-2.5 sm:p-5 lg:p-6 pb-[calc(4.5rem+env(safe-area-inset-bottom))] lg:pb-6 max-w-[1600px] w-full mx-auto space-y-3.5 sm:space-y-4 overflow-x-clip">
          {children}
        </main>
      </div>

      {/* Mobile Sticky Bottom Navigation Bar (5 Thumb-Zone Tabs) */}
      <nav
        aria-label="Navigasi Cepat Seluler"
        data-testid="mobile-bottom-nav"
        className="print:hidden lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-[#10131C]/95 backdrop-blur-md border-t border-[#E2E7F0] dark:border-[#232A3B] wt-safe-bottom"
      >
        <div className="grid grid-cols-5 h-14 items-center">
          {[
            { to: '/dashboard', label: 'Home', icon: LayoutDashboard },
            { to: '/markets', label: 'Pasar', icon: Globe },
            { to: '/watchlists', label: 'Watchlist', icon: Bookmark },
            { to: '/portfolio', label: 'Portofolio', icon: Briefcase },
          ].map((tab) => {
            const Icon = tab.icon;
            return (
              <NavLink
                key={tab.to}
                to={tab.to}
                className={({ isActive }) =>
                  `flex flex-col items-center justify-center h-full px-1 text-[10px] font-medium tracking-tight transition-colors ${
                    isActive
                      ? 'text-[#4F5FEF] dark:text-[#8D9BFF]'
                      : 'text-[#475569] dark:text-[#8C95AA] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    <Icon className="w-[18px] h-[18px]" />
                    <span className={`mt-0.5 truncate max-w-full ${isActive ? 'font-semibold' : ''}`}>
                      {tab.label}
                    </span>
                  </>
                )}
              </NavLink>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-label="Buka menu lainnya"
            className={`flex flex-col items-center justify-center h-full px-1 text-[10px] font-medium tracking-tight transition-colors ${
              isSecondaryMobileRoute || mobileOpen
                ? 'text-[#4F5FEF] dark:text-[#8D9BFF]'
                : 'text-[#475569] dark:text-[#8C95AA] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]'
            }`}
          >
            <Menu className="w-[18px] h-[18px]" />
            <span className="mt-0.5 truncate max-w-full">Lainnya</span>
          </button>
        </div>
      </nav>

      {/* Toast Container */}
      {toasts.length > 0 && (
        <div
          className="fixed bottom-[calc(4.25rem+env(safe-area-inset-bottom))] lg:bottom-4 right-2 sm:right-4 z-50 flex flex-col gap-2 max-w-sm w-[calc(100%-1rem)] sm:w-full pointer-events-none"
          aria-live="polite"
        >
          {toasts.map((t) => (
            <div
              key={t.id}
              className="pointer-events-auto flex items-start gap-2.5 p-3 rounded-xl border bg-white dark:bg-[#141824] border-[#E2E7F0] dark:border-[#323C54] shadow-xl text-xs"
            >
              {t.type === 'success' && <CheckCircle2 className="w-4 h-4 text-[#1FD195] shrink-0 mt-0.5" />}
              {t.type === 'error' && <AlertCircle className="w-4 h-4 text-[#F05A66] shrink-0 mt-0.5" />}
              {t.type === 'info' && <Info className="w-4 h-4 text-[#6C7CFF] shrink-0 mt-0.5" />}
              <div className="flex-1 text-[#0F172A] dark:text-[#F1F5F9] leading-relaxed">{t.text}</div>
              <button
                type="button"
                onClick={() => dismissToast(t.id)}
                aria-label="Tutup notifikasi"
                className="text-[#475569] dark:text-[#8C95AA] hover:text-[#0F172A] dark:hover:text-[#F1F5F9] rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6C7CFF]/40"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
