import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { fetchJson } from '../lib/apiClient.ts';
import {
  type CostBasisMethod,
  type LedgerTransaction,
  type LedgerReconciliationResult,
} from '../lib/finance.ts';
import type {
  AlertRuleDirection,
  AlertRuleMetric,
  PortfolioAlertRule,
  PortfolioNotificationEvent,
} from '../lib/portfolioAlerts.ts';
import {
  WORKSPACE_USERS_STORAGE_KEY,
  ACTIVE_WORKSPACE_USER_STORAGE_KEY,
  WORKSPACE_ID_REGEX,
  type WorkspaceUser,
  normalizeWorkspaceUsersList,
  generateWorkspaceUserId,
  sanitizeWorkspaceUserId,
  sanitizeWorkspaceUserName,
} from '../lib/workspaceUsers.ts';

export type { WorkspaceUser };

export interface StockSummary {
  id: string;
  symbol: string;
  yahooSymbol: string;
  name: string;
  board: string;
  listingDate: string | null;
  listingStatus: string;
  isSyariah: boolean;
  indicesMembership: string[];
  sectorCode: string;
  sectorName: string;
  industryName: string;
  sharesOutstanding: number;
  close: number;
  prevClose: number;
  changePct: number;
  volume: number;
  tradingValue: number;
  marketCap: number | null;
  priceDate: string | null;
  sourceProvider: string;
  high52w: number | null;
  low52w: number | null;
  beta1y: number | null;
  ratios: {
    asOfDate: string;
    per: number | null;
    pbv: number | null;
    peg: number | null;
    evEbitda: number | null;
    roePct: number | null;
    roaPct: number | null;
    roicPct: number | null;
    der: number | null;
    currentRatio: number | null;
    grossMarginPct: number | null;
    operatingMarginPct: number | null;
    netMarginPct: number | null;
    revenueGrowthPct: number | null;
    epsGrowthPct: number | null;
    netIncomeGrowthPct: number | null;
    dividendYieldPct: number | null;
    payoutRatioPct: number | null;
    eps: number | null;
    bvps: number | null;
    freeCashFlow: number | null;
  } | null;
  technicals: {
    rsi14: number | null;
    sma20: number | null;
    sma50: number | null;
    sma200: number | null;
    macd: number | null;
    macdSignal: number | null;
    goldenCross: boolean;
    deathCross: boolean;
    volumeBreakout: boolean;
    momentum20dPct: number | null;
  };
}

export interface BrokerAccount {
  id: string;
  portfolioId: string;
  brokerName: string;
  accountCode: string | null;
  rdnBank: string | null;
  buyFeePct: string;
  sellFeePct: string;
}

export interface PortfolioRecord {
  id: string;
  name: string;
  description: string | null;
  strategyType: string;
  baseCurrency: string;
  costBasisMethod: CostBasisMethod;
  benchmarkSymbol: string;
  isDefault: boolean;
  notes: string | null;
  accounts: BrokerAccount[];
  targets: Array<{ symbol: string; targetWeightPct: number }>;
  transactions: LedgerTransaction[];
  summary: LedgerReconciliationResult;
}

export interface MarketOverview {
  indices: Array<{
    symbol: string;
    name: string;
    description: string | null;
    close: number;
    prevClose: number;
    change: number;
    changePct: number;
    priceDate: string | null;
    sourceProvider: string;
    sparkline: Array<{ date: string; close: number }>;
  }>;
  usdIdr: { rate: number; date: string; sourceProvider: string } | null;
  topGainers: Array<{ symbol: string; name: string; sector: string; close: number; changePct: number; tradingValue: number }>;
  topLosers: Array<{ symbol: string; name: string; sector: string; close: number; changePct: number; tradingValue: number }>;
  mostActive: Array<{ symbol: string; name: string; sector: string; close: number; changePct: number; tradingValue: number }>;
  freshness: { latestDate: string | null; isStale: boolean; daysOld: number; lastSyncedAt?: string | null };
}

export interface WatchlistRecord {
  id: string;
  name: string;
  description: string | null;
  items: Array<{
    id: string;
    symbol: string;
    name: string;
    targetBuyPrice: number | null;
    targetSellPrice: number | null;
    note: string | null;
  }>;
}

export interface ThesisRecord {
  id: string;
  symbol: string | null;
  portfolioId: string | null;
  title: string;
  conviction: 'HIGH' | 'MEDIUM' | 'LOW';
  horizon: string;
  targetPrice: number | null;
  entryRationale: string;
  exitRationale: string | null;
  riskFactors: string;
  catalysts: string | null;
  status: string;
  createdAt: string;
}

export interface NoteRecord {
  id: string;
  symbol: string | null;
  portfolioId: string | null;
  title: string;
  category: string;
  content: string;
  tags: string[];
  createdAt: string;
}

export interface UserSettingsData {
  costBasisMethod: CostBasisMethod;
  allowShortPositions: boolean;
  defaultBuyFeePct: number;
  defaultSellFeePct: number;
  dividendTaxPct: number;
  riskMaxVolatilityPct: number;
  riskMaxSingleStockPct: number;
  riskMaxSectorPct: number;
  riskMaxDrawdownPct: number;
}

interface ToastMessage {
  id: string;
  type: 'info' | 'success' | 'error';
  text: string;
}

interface TerminalContextValue {
  theme: 'dark' | 'light';
  toggleTheme: () => void;
  workspaceUser: WorkspaceUser;
  workspaceUsers: WorkspaceUser[];
  switchWorkspaceUser: (userId: string) => void;
  createWorkspaceUser: (name: string, customId?: string) => WorkspaceUser;
  renameWorkspaceUser: (userId: string, newName: string) => void;
  deleteWorkspaceUser: (userId: string) => void;
  isAuthenticated: boolean;
  authLoading: boolean;
  apiFetch: <T = unknown>(url: string, init?: RequestInit) => Promise<T>;
  stocks: StockSummary[];
  overview: MarketOverview | null;
  marketLoading: boolean;
  syncingLive: boolean;
  lastSyncedAt: string | null;
  refreshMarket: (opts?: { silent?: boolean }) => Promise<void>;
  syncLiveMarket: () => Promise<void>;
  portfolios: PortfolioRecord[];
  activePortfolioId: string;
  setActivePortfolioId: (id: string) => void;
  activePortfolio: PortfolioRecord | null;
  refreshPortfolios: (opts?: { throwOnError?: boolean }) => Promise<void>;
  addTransaction: (input: {
    portfolioId: string;
    accountId?: string | null;
    symbol?: string | null;
    txType: LedgerTransaction['txType'];
    txDate: string;
    units: number;
    price: number;
    feeAmount: number;
    taxAmount: number;
    splitRatio?: number | null;
    notes?: string | null;
  }) => Promise<void>;
  deleteTransaction: (txId: string) => Promise<void>;
  createPortfolio: (input: {
    name: string;
    description?: string;
    strategyType: string;
    costBasisMethod: CostBasisMethod;
    initialCash?: number;
  }) => Promise<void>;
  deletePortfolio: (portfolioId: string) => Promise<void>;
  createBrokerAccount: (input: {
    portfolioId: string;
    brokerName: string;
    accountCode?: string;
    rdnBank?: string;
    buyFeePct: number;
    sellFeePct: number;
  }) => Promise<void>;
  savePortfolioTargets: (portfolioId: string, targets: Array<{ symbol: string; targetWeightPct: number }>) => Promise<void>;
  watchlists: WatchlistRecord[];
  alerts: Array<{ id: string; symbol: string; conditionType: string; thresholdValue: number; isActive: boolean }>;
  refreshWatchlists: () => Promise<void>;
  addWatchlistItem: (watchlistId: string, symbol: string, targetBuyPrice?: number, note?: string) => Promise<void>;
  removeWatchlistItem: (watchlistId: string, itemId: string) => Promise<void>;
  createAlert: (symbol: string, conditionType: string, thresholdValue: number) => Promise<void>;
  deleteAlert: (alertId: string) => Promise<void>;
  theses: ThesisRecord[];
  notes: NoteRecord[];
  refreshJournal: () => Promise<void>;
  createThesis: (input: Omit<ThesisRecord, 'id' | 'status' | 'createdAt'>) => Promise<void>;
  createNote: (input: { symbol?: string | null; title: string; category: string; content: string; tags: string[] }) => Promise<void>;
  settings: UserSettingsData;
  updateSettings: (patch: Partial<UserSettingsData>) => Promise<void>;
  lastBacktestResult: Record<string, unknown> | null;
  setLastBacktestResult: (res: Record<string, unknown> | null) => void;
  portfolioAlertRules: PortfolioAlertRule[];
  portfolioNotifications: PortfolioNotificationEvent[];
  unreadNotificationCount: number;
  realtimeConnected: boolean;
  refreshPortfolioAlerts: () => Promise<void>;
  createPortfolioAlertRule: (input: {
    portfolioId: string;
    symbol: string;
    direction: AlertRuleDirection;
    metric: AlertRuleMetric;
    thresholdValue: number;
    cooldownMinutes?: number;
    note?: string;
  }) => Promise<PortfolioAlertRule>;
  updatePortfolioAlertRule: (
    ruleId: string,
    patch: { isActive?: boolean; thresholdValue?: number; cooldownMinutes?: number; resetTrigger?: boolean }
  ) => Promise<void>;
  deletePortfolioAlertRule: (ruleId: string) => Promise<void>;
  evaluatePortfolioAlertsNow: (portfolioId?: string) => Promise<number>;
  markNotificationRead: (notificationId: string) => Promise<void>;
  markAllNotificationsRead: (portfolioId?: string) => Promise<void>;
  deletePortfolioNotification: (notificationId: string) => Promise<void>;
  notify: (type: 'info' | 'success' | 'error', text: string) => void;
  toasts: ToastMessage[];
  dismissToast: (id: string) => void;
}

const DEFAULT_SETTINGS: UserSettingsData = {
  costBasisMethod: 'AVG_COST',
  allowShortPositions: false,
  defaultBuyFeePct: 0.0015,
  defaultSellFeePct: 0.0025,
  dividendTaxPct: 0.1,
  riskMaxVolatilityPct: 25,
  riskMaxSingleStockPct: 25,
  riskMaxSectorPct: 40,
  riskMaxDrawdownPct: 20,
};

function readStorage<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeStorage<T>(key: string, value: T): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore quota errors
  }
}

function initWorkspaceUsers(): { users: WorkspaceUser[]; activeId: string } {
  const rawUsers = readStorage<unknown>(WORKSPACE_USERS_STORAGE_KEY, null);
  const rawActiveId = readStorage<unknown>(ACTIVE_WORKSPACE_USER_STORAGE_KEY, null);
  const { users, activeUser } = normalizeWorkspaceUsersList(rawUsers, rawActiveId);
  writeStorage(WORKSPACE_USERS_STORAGE_KEY, users);
  writeStorage(ACTIVE_WORKSPACE_USER_STORAGE_KEY, activeUser.id);
  return { users, activeId: activeUser.id };
}

const TerminalContext = createContext<TerminalContextValue | null>(null);

export function TerminalProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<'dark' | 'light'>(() => readStorage('wt_theme_v1', 'dark'));

  const initialWorkspace = useMemo(() => initWorkspaceUsers(), []);
  const [workspaceUsers, setWorkspaceUsers] = useState<WorkspaceUser[]>(initialWorkspace.users);
  const [activeWorkspaceUserId, setActiveWorkspaceUserId] = useState<string>(initialWorkspace.activeId);

  const workspaceUser = useMemo(
    () => workspaceUsers.find((u) => u.id === activeWorkspaceUserId) ?? workspaceUsers[0],
    [workspaceUsers, activeWorkspaceUserId]
  );

  const activeUserRef = useRef<WorkspaceUser>(workspaceUser);
  activeUserRef.current = workspaceUser;

  const [authLoading, setAuthLoading] = useState(true);
  const [stocks, setStocks] = useState<StockSummary[]>([]);
  const [overview, setOverview] = useState<MarketOverview | null>(null);
  const [marketLoading, setMarketLoading] = useState(true);
  const [syncingLive, setSyncingLive] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);

  const [dbPortfolios, setDbPortfolios] = useState<PortfolioRecord[]>([]);
  const [activePortfolioId, setActivePortfolioId] = useState<string>(() =>
    readStorage(`wt_active_portfolio_${initialWorkspace.activeId}`, '')
  );
  const [watchlists, setWatchlists] = useState<WatchlistRecord[]>([]);
  const [alerts, setAlerts] = useState<Array<{ id: string; symbol: string; conditionType: string; thresholdValue: number; isActive: boolean }>>([]);
  const [theses, setTheses] = useState<ThesisRecord[]>([]);
  const [notes, setNotes] = useState<NoteRecord[]>([]);
  const [settings, setSettings] = useState<UserSettingsData>(DEFAULT_SETTINGS);
  const [lastBacktestResult, setLastBacktestResult] = useState<Record<string, unknown> | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const [dbPortfolioAlertRules, setDbPortfolioAlertRules] = useState<PortfolioAlertRule[]>([]);
  const [dbPortfolioNotifications, setDbPortfolioNotifications] = useState<PortfolioNotificationEvent[]>([]);
  const [realtimeConnected, setRealtimeConnected] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const seenNotifIdsRef = useRef<Set<string>>(new Set());

  const notify = useCallback((type: 'info' | 'success' | 'error', text: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { id, type, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
    writeStorage('wt_theme_v1', theme);
  }, [theme]);

  useEffect(() => {
    writeStorage(WORKSPACE_USERS_STORAGE_KEY, workspaceUsers);
  }, [workspaceUsers]);

  useEffect(() => {
    writeStorage(ACTIVE_WORKSPACE_USER_STORAGE_KEY, workspaceUser.id);
  }, [workspaceUser.id]);

  useEffect(() => {
    if (activePortfolioId) {
      writeStorage(`wt_active_portfolio_${workspaceUser.id}`, activePortfolioId);
    }
  }, [activePortfolioId, workspaceUser.id]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const apiFetch = useCallback(
    async <T = unknown>(url: string, init: RequestInit = {}): Promise<T> => {
      const headers = new Headers(init.headers);
      if (!headers.has('Content-Type') && init.body) {
        headers.set('Content-Type', 'application/json');
      }
      const current = activeUserRef.current;
      headers.set('X-Workspace-User', current.id);
      headers.set('X-Workspace-Name', encodeURIComponent(current.name));
      return fetchJson<T>(url, { ...init, headers });
    },
    []
  );

  const refreshMarket = useCallback(async (opts?: { silent?: boolean }) => {
    if (!opts?.silent) setMarketLoading(true);
    try {
      const [ov, st] = await Promise.all([
        fetchJson<MarketOverview>('/api/market/overview'),
        fetchJson<{ stocks: StockSummary[]; freshness?: { lastSyncedAt?: string | null } }>('/api/market/stocks'),
      ]);
      if (ov && ov.indices) setOverview(ov);
      if (st && st.stocks) setStocks(st.stocks);
      const syncedAt = ov?.freshness?.lastSyncedAt ?? st?.freshness?.lastSyncedAt ?? null;
      if (syncedAt) setLastSyncedAt(syncedAt);
    } catch (err) {
      console.error('Failed loading market data:', err);
    } finally {
      if (!opts?.silent) setMarketLoading(false);
    }
  }, []);

  const syncLiveMarket = useCallback(async () => {
    setSyncingLive(true);
    try {
      const res = await fetchJson<{ status?: string; updatedSymbols?: string[] }>('/api/market/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      await refreshMarket({ silent: true });
      const count = Array.isArray(res?.updatedSymbols) ? res.updatedSymbols.length : 0;
      notify('success', `Data live BEI tersinkronisasi (${res?.status ?? 'OK'}): ${count} instrumen diperbarui.`);
    } catch {
      notify('error', 'Gagal menyinkronkan data live BEI.');
    } finally {
      setSyncingLive(false);
    }
  }, [refreshMarket, notify]);

  useEffect(() => {
    refreshMarket();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        refreshMarket({ silent: true });
      }
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [refreshMarket]);

  const refreshPortfolios = useCallback(
    async (opts?: { throwOnError?: boolean }) => {
      try {
        const data = await apiFetch<{ portfolios: PortfolioRecord[] }>('/api/portfolios');
        setDbPortfolios(data.portfolios);
        if (data.portfolios.length > 0) {
          setActivePortfolioId((prev) =>
            data.portfolios.some((p) => p.id === prev) ? prev : data.portfolios[0].id
          );
        }
      } catch (err) {
        console.error('Failed loading portfolios:', err);
        if (opts?.throwOnError) throw err;
        notify('error', err instanceof Error ? err.message : 'Gagal memuat portofolio dari Cloud SQL.');
      }
    },
    [apiFetch, notify]
  );

  const refreshWatchlists = useCallback(async () => {
    try {
      const data = await apiFetch<{ watchlists: WatchlistRecord[]; alerts: typeof alerts }>('/api/watchlists');
      setWatchlists(data.watchlists);
      setAlerts(data.alerts);
    } catch (err) {
      console.error('Failed loading watchlists:', err);
    }
  }, [apiFetch]);

  const refreshJournal = useCallback(async () => {
    try {
      const data = await apiFetch<{ theses: ThesisRecord[]; notes: NoteRecord[] }>('/api/journal');
      setTheses(data.theses);
      setNotes(data.notes);
    } catch (err) {
      console.error('Failed loading journal:', err);
    }
  }, [apiFetch]);

  const refreshPortfolioAlerts = useCallback(async () => {
    try {
      const data = await apiFetch<{
        rules: PortfolioAlertRule[];
        notifications: PortfolioNotificationEvent[];
      }>('/api/portfolio-alerts');
      setDbPortfolioAlertRules(data.rules ?? []);
      setDbPortfolioNotifications(data.notifications ?? []);
      for (const n of data.notifications ?? []) {
        seenNotifIdsRef.current.add(n.id);
      }
    } catch (err) {
      console.error('Failed loading portfolio alerts:', err);
    }
  }, [apiFetch]);

  // Load isolated workspace data from PostgreSQL whenever active workspace user changes
  useEffect(() => {
    let active = true;
    setAuthLoading(true);
    setDbPortfolios([]);
    setWatchlists([]);
    setAlerts([]);
    setTheses([]);
    setNotes([]);
    setDbPortfolioAlertRules([]);
    setDbPortfolioNotifications([]);
    setLastBacktestResult(null);
    seenNotifIdsRef.current.clear();

    const savedPortId = readStorage<string>(`wt_active_portfolio_${workspaceUser.id}`, '');
    setActivePortfolioId(savedPortId);

    Promise.allSettled([
      refreshPortfolios(),
      refreshWatchlists(),
      refreshJournal(),
      refreshPortfolioAlerts(),
      apiFetch<{ settings?: Record<string, unknown>; preferences?: { theme?: 'dark' | 'light' } }>('/api/settings')
        .then((res) => {
          if (!active) return;
          if (res.settings) {
            setSettings({
              costBasisMethod: (res.settings.costBasisMethod as CostBasisMethod) || 'AVG_COST',
              allowShortPositions: Boolean(res.settings.allowShortPositions),
              defaultBuyFeePct: Number(res.settings.defaultBuyFeePct ?? 0.0015),
              defaultSellFeePct: Number(res.settings.defaultSellFeePct ?? 0.0025),
              dividendTaxPct: Number(res.settings.dividendTaxPct ?? 0.1),
              riskMaxVolatilityPct: Number(res.settings.riskMaxVolatilityPct ?? 25),
              riskMaxSingleStockPct: Number(res.settings.riskMaxSingleStockPct ?? 25),
              riskMaxSectorPct: Number(res.settings.riskMaxSectorPct ?? 40),
              riskMaxDrawdownPct: Number(res.settings.riskMaxDrawdownPct ?? 20),
            });
          } else {
            setSettings(DEFAULT_SETTINGS);
          }
        }),
    ]).finally(() => {
      if (active) setAuthLoading(false);
    });

    return () => {
      active = false;
    };
  }, [workspaceUser.id, refreshPortfolios, refreshWatchlists, refreshJournal, refreshPortfolioAlerts, apiFetch]);

  const portfolios = dbPortfolios;

  useEffect(() => {
    if (portfolios.length > 0 && !portfolios.some((p) => p.id === activePortfolioId)) {
      setActivePortfolioId(portfolios[0].id);
    }
  }, [portfolios, activePortfolioId]);

  const activePortfolio = useMemo(
    () => portfolios.find((p) => p.id === activePortfolioId) ?? portfolios[0] ?? null,
    [portfolios, activePortfolioId]
  );

  const ingestTriggeredNotifications = useCallback(
    (incoming: PortfolioNotificationEvent[], updatedRules?: PortfolioAlertRule[]) => {
      if (incoming.length > 0) {
        setDbPortfolioNotifications((prev) => {
          const existingIds = new Set(prev.map((x) => x.id));
          const fresh = incoming.filter((n) => !existingIds.has(n.id));
          if (fresh.length === 0) return prev;
          return [...fresh, ...prev].slice(0, 120);
        });
        for (const n of incoming) {
          if (!seenNotifIdsRef.current.has(n.id)) {
            seenNotifIdsRef.current.add(n.id);
            notify(n.severity === 'positive' ? 'success' : 'error', `${n.title}: ${n.message}`);
          }
        }
      }
      if (updatedRules && updatedRules.length > 0) {
        const mapById = new Map(updatedRules.map((r) => [r.id, r]));
        setDbPortfolioAlertRules((prev) => prev.map((r) => mapById.get(r.id) ?? r));
      }
    },
    [notify]
  );

  const ingestRef = useRef(ingestTriggeredNotifications);
  const refreshMarketRef = useRef(refreshMarket);
  const refreshPortfolioAlertsRef = useRef(refreshPortfolioAlerts);

  useEffect(() => {
    ingestRef.current = ingestTriggeredNotifications;
  }, [ingestTriggeredNotifications]);
  useEffect(() => {
    refreshMarketRef.current = refreshMarket;
  }, [refreshMarket]);
  useEffect(() => {
    refreshPortfolioAlertsRef.current = refreshPortfolioAlerts;
  }, [refreshPortfolioAlerts]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let cancelled = false;
    let reconnectTimer: number | null = null;
    let attempt = 0;

    const connect = () => {
      if (cancelled) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws/notifications`);
      wsRef.current = ws;

      ws.onopen = () => {
        attempt = 0;
        setRealtimeConnected(true);
        const cur = activeUserRef.current;
        ws.send(
          JSON.stringify({
            type: 'auth:workspace',
            userId: cur.id,
            displayName: cur.name,
          })
        );
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as Record<string, unknown>;
          if (msg.type === 'notification:triggered' && Array.isArray(msg.notifications)) {
            ingestRef.current(
              msg.notifications as PortfolioNotificationEvent[],
              Array.isArray(msg.updatedRules) ? (msg.updatedRules as PortfolioAlertRule[]) : undefined
            );
          } else if (msg.type === 'market:synced') {
            refreshMarketRef.current({ silent: true });
            refreshPortfolioAlertsRef.current();
          } else if (msg.type === 'auth:ok') {
            refreshPortfolioAlertsRef.current();
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onclose = () => {
        setRealtimeConnected(false);
        if (wsRef.current === ws) wsRef.current = null;
        if (!cancelled) {
          const delay = Math.min(15_000, 1000 * Math.pow(2, attempt));
          attempt++;
          reconnectTimer = window.setTimeout(connect, delay);
        }
      };

      ws.onerror = () => {
        // close handler schedules reconnect
      };
    };

    connect();

    return () => {
      cancelled = true;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      setRealtimeConnected(false);
    };
  }, []);

  useEffect(() => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    ws.send(
      JSON.stringify({
        type: 'auth:workspace',
        userId: workspaceUser.id,
        displayName: workspaceUser.name,
      })
    );
  }, [workspaceUser.id, workspaceUser.name]);

  const switchWorkspaceUser = useCallback(
    (userId: string) => {
      const target = workspaceUsers.find((u) => u.id === userId);
      if (!target || target.id === activeUserRef.current.id) return;
      activeUserRef.current = target;
      setActiveWorkspaceUserId(target.id);
      notify('info', `Beralih ke workspace user "${target.name}".`);
    },
    [workspaceUsers, notify]
  );

  const createWorkspaceUser = useCallback(
    (name: string, customId?: string): WorkspaceUser => {
      const cleanName = sanitizeWorkspaceUserName(name, 'User Baru');
      let id = customId ? sanitizeWorkspaceUserId(customId) : '';
      if (!id || !WORKSPACE_ID_REGEX.test(id)) {
        id = generateWorkspaceUserId();
      }
      const existing = workspaceUsers.find((u) => u.id === id);
      if (existing) {
        activeUserRef.current = existing;
        setActiveWorkspaceUserId(existing.id);
        notify('info', `Workspace "${existing.name}" (${existing.id}) diaktifkan.`);
        return existing;
      }
      const newUser: WorkspaceUser = {
        id,
        name: cleanName,
        createdAt: new Date().toISOString(),
      };
      activeUserRef.current = newUser;
      setWorkspaceUsers((prev) => [...prev, newUser]);
      setActiveWorkspaceUserId(newUser.id);
      notify('success', `User baru "${newUser.name}" dibuat & tersinkron ke Cloud SQL.`);
      return newUser;
    },
    [workspaceUsers, notify]
  );

  const renameWorkspaceUser = useCallback(
    (userId: string, newName: string) => {
      const cleanName = sanitizeWorkspaceUserName(newName, '');
      if (!cleanName) return;
      setWorkspaceUsers((prev) =>
        prev.map((u) => (u.id === userId ? { ...u, name: cleanName } : u))
      );
      if (activeUserRef.current.id === userId) {
        activeUserRef.current = { ...activeUserRef.current, name: cleanName };
      }
      notify('success', `Nama user diperbarui menjadi "${cleanName}".`);
    },
    [notify]
  );

  const deleteWorkspaceUser = useCallback(
    (userId: string) => {
      if (workspaceUsers.length <= 1) {
        notify('error', 'Minimal harus ada 1 user aktif.');
        return;
      }
      const remaining = workspaceUsers.filter((u) => u.id !== userId);
      setWorkspaceUsers(remaining);
      if (activeUserRef.current.id === userId) {
        activeUserRef.current = remaining[0];
        setActiveWorkspaceUserId(remaining[0].id);
      }
      notify('info', 'Profil user dihapus dari daftar perangkat ini.');
    },
    [workspaceUsers, notify]
  );

  const addTransaction: TerminalContextValue['addTransaction'] = useCallback(
    async (input) => {
      await apiFetch('/api/transactions', { method: 'POST', body: JSON.stringify(input) });
      await refreshPortfolios();
      notify('success', `Transaksi ${input.txType} ${input.symbol ?? ''} berhasil disimpan ke PostgreSQL.`);
    },
    [apiFetch, refreshPortfolios, notify]
  );

  const deleteTransaction = useCallback(
    async (txId: string) => {
      await apiFetch(`/api/transactions/${txId}`, { method: 'DELETE' });
      await refreshPortfolios();
      notify('success', 'Transaksi dihapus dan posisi direkonsiliasi ulang.');
    },
    [apiFetch, refreshPortfolios, notify]
  );

  const createPortfolio: TerminalContextValue['createPortfolio'] = useCallback(
    async (input) => {
      const cleanName = input.name.trim();
      if (cleanName.length < 2) {
        const err = new Error('Nama portofolio minimal 2 karakter.');
        notify('error', err.message);
        throw err;
      }
      const cleanDesc = input.description?.trim() || undefined;
      const initialCash =
        input.initialCash && Number.isFinite(input.initialCash) && input.initialCash > 0
          ? input.initialCash
          : 0;

      try {
        const created = await apiFetch<{ id: string }>('/api/portfolios', {
          method: 'POST',
          body: JSON.stringify({
            name: cleanName,
            description: cleanDesc,
            strategyType: input.strategyType,
            costBasisMethod: input.costBasisMethod,
            initialCash: initialCash > 0 ? initialCash : undefined,
          }),
        });
        await refreshPortfolios({ throwOnError: true });
        setActivePortfolioId(created.id);
        notify('success', `Portofolio "${cleanName}" berhasil dibuat di Cloud SQL.`);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Gagal membuat portofolio baru.';
        notify('error', msg);
        throw err;
      }
    },
    [apiFetch, refreshPortfolios, notify]
  );

  const deletePortfolio = useCallback(
    async (portfolioId: string) => {
      try {
        await apiFetch(`/api/portfolios/${portfolioId}`, { method: 'DELETE' });
        await refreshPortfolios({ throwOnError: true });
        notify('info', 'Portofolio berhasil dihapus.');
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Gagal menghapus portofolio.';
        notify('error', msg);
        throw err;
      }
    },
    [apiFetch, refreshPortfolios, notify]
  );

  const createBrokerAccount: TerminalContextValue['createBrokerAccount'] = useCallback(
    async (input) => {
      await apiFetch('/api/accounts', { method: 'POST', body: JSON.stringify(input) });
      await refreshPortfolios();
      notify('success', `Akun sekuritas ${input.brokerName} ditambahkan.`);
    },
    [apiFetch, refreshPortfolios, notify]
  );

  const savePortfolioTargets = useCallback(
    async (portfolioId: string, targets: Array<{ symbol: string; targetWeightPct: number }>) => {
      await apiFetch(`/api/portfolios/${portfolioId}/targets`, {
        method: 'PUT',
        body: JSON.stringify({ targets }),
      });
      await refreshPortfolios();
      notify('success', 'Target bobot rebalancing diperbarui.');
    },
    [apiFetch, refreshPortfolios, notify]
  );

  const addWatchlistItem = useCallback(
    async (watchlistId: string, symbol: string, targetBuyPrice?: number, note?: string) => {
      const sym = symbol.toUpperCase();
      await apiFetch(`/api/watchlists/${watchlistId}/items`, {
        method: 'POST',
        body: JSON.stringify({ symbol: sym, targetBuyPrice, note }),
      });
      await refreshWatchlists();
      notify('success', `${sym} ditambahkan ke watchlist.`);
    },
    [apiFetch, refreshWatchlists, notify]
  );

  const removeWatchlistItem = useCallback(
    async (watchlistId: string, itemId: string) => {
      await apiFetch(`/api/watchlists/${watchlistId}/items/${itemId}`, { method: 'DELETE' });
      await refreshWatchlists();
      notify('info', 'Item dihapus dari watchlist.');
    },
    [apiFetch, refreshWatchlists, notify]
  );

  const createAlert = useCallback(
    async (symbol: string, conditionType: string, thresholdValue: number) => {
      const sym = symbol.toUpperCase();
      await apiFetch('/api/alerts', {
        method: 'POST',
        body: JSON.stringify({ symbol: sym, conditionType, thresholdValue }),
      });
      await refreshWatchlists();
      notify('success', `Alert harga ${sym} dibuat.`);
    },
    [apiFetch, refreshWatchlists, notify]
  );

  const deleteAlert = useCallback(
    async (alertId: string) => {
      await apiFetch(`/api/alerts/${alertId}`, { method: 'DELETE' });
      await refreshWatchlists();
      notify('info', 'Alert dihapus.');
    },
    [apiFetch, refreshWatchlists, notify]
  );

  const createThesis: TerminalContextValue['createThesis'] = useCallback(
    async (input) => {
      await apiFetch('/api/journal/theses', { method: 'POST', body: JSON.stringify(input) });
      await refreshJournal();
      notify('success', 'Tesis investasi disimpan.');
    },
    [apiFetch, refreshJournal, notify]
  );

  const createNote: TerminalContextValue['createNote'] = useCallback(
    async (input) => {
      await apiFetch('/api/journal/notes', { method: 'POST', body: JSON.stringify(input) });
      await refreshJournal();
      notify('success', 'Catatan riset disimpan.');
    },
    [apiFetch, refreshJournal, notify]
  );

  const updateSettings = useCallback(
    async (patch: Partial<UserSettingsData>) => {
      setSettings((prev) => ({ ...prev, ...patch }));
      await apiFetch('/api/settings', { method: 'PATCH', body: JSON.stringify(patch) });
      notify('success', 'Pengaturan diperbarui.');
    },
    [apiFetch, notify]
  );

  const createPortfolioAlertRule: TerminalContextValue['createPortfolioAlertRule'] = useCallback(
    async (input) => {
      const cleanSymbol = input.symbol.trim().toUpperCase();
      const res = await apiFetch<{
        rule: PortfolioAlertRule;
        triggeredNotifications: PortfolioNotificationEvent[];
      }>('/api/portfolio-alerts', {
        method: 'POST',
        body: JSON.stringify({
          ...input,
          symbol: cleanSymbol,
        }),
      });
      await refreshPortfolioAlerts();
      if (res.triggeredNotifications?.length) {
        ingestTriggeredNotifications(res.triggeredNotifications);
      } else {
        notify('success', `Aturan alert ${cleanSymbol} diaktifkan.`);
      }
      return res.rule;
    },
    [apiFetch, refreshPortfolioAlerts, ingestTriggeredNotifications, notify]
  );

  const updatePortfolioAlertRule: TerminalContextValue['updatePortfolioAlertRule'] = useCallback(
    async (ruleId, patch) => {
      const res = await apiFetch<{
        rule: PortfolioAlertRule;
        triggeredNotifications: PortfolioNotificationEvent[];
      }>(`/api/portfolio-alerts/${ruleId}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      await refreshPortfolioAlerts();
      if (res.triggeredNotifications?.length) {
        ingestTriggeredNotifications(res.triggeredNotifications);
      }
      notify('info', 'Status aturan alert diperbarui.');
    },
    [apiFetch, refreshPortfolioAlerts, ingestTriggeredNotifications, notify]
  );

  const deletePortfolioAlertRule = useCallback(
    async (ruleId: string) => {
      await apiFetch(`/api/portfolio-alerts/${ruleId}`, { method: 'DELETE' });
      await refreshPortfolioAlerts();
      notify('info', 'Aturan alert dihapus.');
    },
    [apiFetch, refreshPortfolioAlerts, notify]
  );

  const evaluatePortfolioAlertsNow = useCallback(
    async (portfolioId?: string): Promise<number> => {
      const res = await apiFetch<{ notifications: PortfolioNotificationEvent[] }>('/api/portfolio-alerts/evaluate', {
        method: 'POST',
        body: JSON.stringify({ portfolioId }),
      });
      await refreshPortfolioAlerts();
      if (res.notifications?.length) {
        ingestTriggeredNotifications(res.notifications);
      } else {
        notify('info', 'Evaluasi selesai: belum ada posisi yang melewati ambang batas.');
      }
      return res.notifications?.length ?? 0;
    },
    [apiFetch, refreshPortfolioAlerts, ingestTriggeredNotifications, notify]
  );

  const markNotificationRead = useCallback(
    async (notificationId: string) => {
      const readAt = new Date().toISOString();
      setDbPortfolioNotifications((prev) =>
        prev.map((n) => (n.id === notificationId ? { ...n, isRead: true, readAt } : n))
      );
      await apiFetch(`/api/portfolio-notifications/${notificationId}/read`, { method: 'PATCH' });
    },
    [apiFetch]
  );

  const markAllNotificationsRead = useCallback(
    async (portfolioId?: string) => {
      const readAt = new Date().toISOString();
      setDbPortfolioNotifications((prev) =>
        prev.map((n) => (!portfolioId || n.portfolioId === portfolioId ? { ...n, isRead: true, readAt } : n))
      );
      await apiFetch('/api/portfolio-notifications/read-all', {
        method: 'POST',
        body: JSON.stringify({ portfolioId }),
      });
      notify('info', 'Semua notifikasi ditandai sudah dibaca.');
    },
    [apiFetch, notify]
  );

  const deletePortfolioNotification = useCallback(
    async (notificationId: string) => {
      setDbPortfolioNotifications((prev) => prev.filter((n) => n.id !== notificationId));
      await apiFetch(`/api/portfolio-notifications/${notificationId}`, { method: 'DELETE' });
    },
    [apiFetch]
  );

  const portfolioAlertRules = dbPortfolioAlertRules;
  const portfolioNotifications = dbPortfolioNotifications;
  const unreadNotificationCount = useMemo(
    () => portfolioNotifications.filter((n) => !n.isRead).length,
    [portfolioNotifications]
  );

  return (
    <TerminalContext.Provider
      value={{
        theme,
        toggleTheme,
        workspaceUser,
        workspaceUsers,
        switchWorkspaceUser,
        createWorkspaceUser,
        renameWorkspaceUser,
        deleteWorkspaceUser,
        isAuthenticated: true,
        authLoading,
        apiFetch,
        stocks,
        overview,
        marketLoading,
        syncingLive,
        lastSyncedAt,
        refreshMarket,
        syncLiveMarket,
        portfolios,
        activePortfolioId,
        setActivePortfolioId,
        activePortfolio,
        refreshPortfolios,
        addTransaction,
        deleteTransaction,
        createPortfolio,
        deletePortfolio,
        createBrokerAccount,
        savePortfolioTargets,
        watchlists,
        alerts,
        refreshWatchlists,
        addWatchlistItem,
        removeWatchlistItem,
        createAlert,
        deleteAlert,
        theses,
        notes,
        refreshJournal,
        createThesis,
        createNote,
        settings,
        updateSettings,
        lastBacktestResult,
        setLastBacktestResult,
        portfolioAlertRules,
        portfolioNotifications,
        unreadNotificationCount,
        realtimeConnected,
        refreshPortfolioAlerts,
        createPortfolioAlertRule,
        updatePortfolioAlertRule,
        deletePortfolioAlertRule,
        evaluatePortfolioAlertsNow,
        markNotificationRead,
        markAllNotificationsRead,
        deletePortfolioNotification,
        notify,
        toasts,
        dismissToast,
      }}
    >
      {children}
    </TerminalContext.Provider>
  );
}

export function useTerminal() {
  const ctx = useContext(TerminalContext);
  if (!ctx) throw new Error('useTerminal must be used within TerminalProvider');
  return ctx;
}
