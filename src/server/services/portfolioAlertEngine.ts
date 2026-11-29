import crypto from 'node:crypto';
import type { Server as HttpServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  assets,
  portfolios,
  transactions,
  userSettings,
  portfolioAlertRules,
  portfolioNotifications,
} from '../../db/schema.ts';
import { adminAuth } from '../../lib/firebase-admin.ts';
import { getOrCreateUser } from '../../db/users.ts';
import { WORKSPACE_ID_REGEX } from '../../lib/workspaceUsers.ts';
import { provisionWorkspaceUser } from '../../middleware/auth.ts';
import {
  reconcilePortfolioLedger,
  type CostBasisMethod,
  type LedgerTransaction,
  type TxType,
} from '../../lib/finance.ts';
import {
  evaluatePortfolioAlertRules,
  type AlertRuleDirection,
  type AlertRuleMetric,
  type AlertSeverity,
  type HoldingAlertSnapshot,
  type PortfolioAlertRule,
  type PortfolioNotificationEvent,
} from '../../lib/portfolioAlerts.ts';
import {
  getLatestPricesMap,
  ensureLivePricesFresh,
  registerMarketSyncListener,
} from '../../services/marketData/syncService.ts';

interface ConnectedClient {
  id: string;
  ws: WebSocket;
  userId: string | null;
  previewRules: PortfolioAlertRule[];
  previewHoldingsByPortfolio: Record<string, HoldingAlertSnapshot[]>;
  isAlive: boolean;
}

const clients = new Map<string, ConnectedClient>();
let wssInstance: WebSocketServer | null = null;
let monitorTimer: NodeJS.Timeout | null = null;

function sendJson(ws: WebSocket, payload: Record<string, unknown>) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

export function pushNotificationsToUser(userId: string, notifications: PortfolioNotificationEvent[]) {
  if (notifications.length === 0) return;
  for (const client of clients.values()) {
    if (client.userId === userId) {
      sendJson(client.ws, {
        type: 'notification:triggered',
        notifications,
        timestamp: new Date().toISOString(),
      });
    }
  }
}

export function broadcastMarketSynced(info?: { latestDate: string | null; updatedSymbols?: string[] }) {
  const payload = {
    type: 'market:synced',
    latestDate: info?.latestDate ?? null,
    updatedSymbols: info?.updatedSymbols ?? [],
    timestamp: new Date().toISOString(),
  };
  for (const client of clients.values()) {
    sendJson(client.ws, payload);
  }
}

function mapRuleRow(
  row: typeof portfolioAlertRules.$inferSelect,
  symbol: string
): PortfolioAlertRule {
  return {
    id: row.id,
    portfolioId: row.portfolioId,
    symbol,
    direction: row.direction as AlertRuleDirection,
    metric: row.metric as AlertRuleMetric,
    thresholdValue: Number(row.thresholdValue),
    cooldownMinutes: row.cooldownMinutes,
    isActive: row.isActive,
    lastTriggeredAt: row.lastTriggeredAt ? row.lastTriggeredAt.toISOString() : null,
    lastEvaluatedAt: row.lastEvaluatedAt ? row.lastEvaluatedAt.toISOString() : null,
    note: row.note ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

function mapNotificationRow(row: typeof portfolioNotifications.$inferSelect): PortfolioNotificationEvent {
  return {
    id: row.id,
    portfolioId: row.portfolioId,
    ruleId: row.ruleId,
    symbol: row.symbol,
    direction: row.direction as AlertRuleDirection,
    metric: row.metric as AlertRuleMetric,
    thresholdValue: Number(row.thresholdValue),
    observedPrice: Number(row.observedPrice),
    observedPnlPct: row.observedPnlPct !== null ? Number(row.observedPnlPct) : null,
    severity: row.severity as AlertSeverity,
    title: row.title,
    message: row.message,
    isRead: row.isRead,
    readAt: row.readAt ? row.readAt.toISOString() : null,
    triggeredAt: row.triggeredAt.toISOString(),
  };
}

export async function getUserPortfolioAlertsBundle(userId: string, portfolioId?: string) {
  const ruleFilters = portfolioId
    ? and(eq(portfolioAlertRules.userId, userId), eq(portfolioAlertRules.portfolioId, portfolioId))
    : eq(portfolioAlertRules.userId, userId);

  const notifFilters = portfolioId
    ? and(eq(portfolioNotifications.userId, userId), eq(portfolioNotifications.portfolioId, portfolioId))
    : eq(portfolioNotifications.userId, userId);

  const [ruleRows, notifRows] = await Promise.all([
    db
      .select({ rule: portfolioAlertRules, symbol: assets.symbol })
      .from(portfolioAlertRules)
      .innerJoin(assets, eq(portfolioAlertRules.assetId, assets.id))
      .where(ruleFilters)
      .orderBy(desc(portfolioAlertRules.createdAt)),
    db
      .select()
      .from(portfolioNotifications)
      .where(notifFilters)
      .orderBy(desc(portfolioNotifications.triggeredAt))
      .limit(100),
  ]);

  const rules = ruleRows.map((r) => mapRuleRow(r.rule, r.symbol));
  const notifications = notifRows.map(mapNotificationRow);
  const unreadCount = notifications.filter((n) => !n.isRead).length;

  return { rules, notifications, unreadCount };
}

export async function evaluateUserPortfolioAlerts(
  userId: string,
  opts?: {
    portfolioId?: string;
    priceOverrides?: Record<string, number>;
    broadcast?: boolean;
  }
): Promise<{
  notifications: PortfolioNotificationEvent[];
  evaluatedRulesCount: number;
}> {
  const activeRuleRows = await db
    .select({ rule: portfolioAlertRules, symbol: assets.symbol, assetId: assets.id })
    .from(portfolioAlertRules)
    .innerJoin(assets, eq(portfolioAlertRules.assetId, assets.id))
    .where(
      opts?.portfolioId
        ? and(
            eq(portfolioAlertRules.userId, userId),
            eq(portfolioAlertRules.portfolioId, opts.portfolioId),
            eq(portfolioAlertRules.isActive, true)
          )
        : and(eq(portfolioAlertRules.userId, userId), eq(portfolioAlertRules.isActive, true))
    );

  if (activeRuleRows.length === 0) {
    return { notifications: [], evaluatedRulesCount: 0 };
  }

  const targetPortfolioIds = Array.from(new Set(activeRuleRows.map((r) => r.rule.portfolioId)));

  const [userPortRows, txRows, settingsRows, latestPricesRes] = await Promise.all([
    db
      .select()
      .from(portfolios)
      .where(and(eq(portfolios.userId, userId), inArray(portfolios.id, targetPortfolioIds))),
    db
      .select({ tx: transactions, symbol: assets.symbol })
      .from(transactions)
      .leftJoin(assets, eq(transactions.assetId, assets.id))
      .where(and(eq(transactions.userId, userId), inArray(transactions.portfolioId, targetPortfolioIds))),
    db.select().from(userSettings).where(eq(userSettings.userId, userId)).limit(1),
    getLatestPricesMap(),
  ]);

  const priceMap: Record<string, number> = {};
  for (const [sym, info] of Object.entries(latestPricesRes.prices)) {
    priceMap[sym] = info.close;
  }
  if (opts?.priceOverrides) {
    for (const [sym, px] of Object.entries(opts.priceOverrides)) {
      if (Number.isFinite(px) && px > 0) {
        priceMap[sym.toUpperCase()] = px;
      }
    }
  }

  const allowShort = settingsRows[0]?.allowShortPositions ?? false;
  const nowMs = Date.now();
  const nowDate = new Date(nowMs);
  const allTriggered: PortfolioNotificationEvent[] = [];

  for (const port of userPortRows) {
    const pTxs: LedgerTransaction[] = txRows
      .filter((r) => r.tx.portfolioId === port.id)
      .map((r) => ({
        id: r.tx.id,
        symbol: r.symbol,
        txType: r.tx.txType as TxType,
        txDate: r.tx.txDate.toISOString(),
        units: Number(r.tx.units),
        price: Number(r.tx.price),
        feeAmount: Number(r.tx.feeAmount),
        taxAmount: Number(r.tx.taxAmount),
        splitRatio: r.tx.splitRatio ? Number(r.tx.splitRatio) : null,
      }));

    const summary = reconcilePortfolioLedger(
      pTxs,
      priceMap,
      (port.costBasisMethod as CostBasisMethod) || 'AVG_COST',
      allowShort
    );

    const holdings: HoldingAlertSnapshot[] = summary.holdings.map((h) => ({
      symbol: h.symbol,
      assetName: h.assetName,
      units: h.units,
      avgCost: h.avgCost,
      marketPrice: h.marketPrice,
      unrealizedPnl: h.unrealizedPnl,
      unrealizedPnlPct: h.unrealizedPnlPct,
    }));

    const portRules = activeRuleRows
      .filter((r) => r.rule.portfolioId === port.id)
      .map((r) => mapRuleRow(r.rule, r.symbol));

    const ruleMetaById = new Map(activeRuleRows.map((r) => [r.rule.id, r]));
    const evalRes = evaluatePortfolioAlertRules(portRules, holdings, nowMs, () => crypto.randomUUID());

    // Persist evaluation timestamp on evaluated rules
    const triggeredSet = new Set(evalRes.triggeredRuleIds);
    const nonTriggeredIds = portRules.map((r) => r.id).filter((id) => !triggeredSet.has(id));
    if (nonTriggeredIds.length > 0) {
      await db
        .update(portfolioAlertRules)
        .set({ lastEvaluatedAt: nowDate, updatedAt: nowDate })
        .where(inArray(portfolioAlertRules.id, nonTriggeredIds));
    }

    for (const notif of evalRes.notifications) {
      const meta = ruleMetaById.get(notif.ruleId);
      if (!meta) continue;

      await db
        .update(portfolioAlertRules)
        .set({
          lastTriggeredAt: nowDate,
          lastEvaluatedAt: nowDate,
          updatedAt: nowDate,
        })
        .where(eq(portfolioAlertRules.id, notif.ruleId));

      const [inserted] = await db
        .insert(portfolioNotifications)
        .values({
          id: notif.id,
          userId,
          portfolioId: notif.portfolioId,
          ruleId: notif.ruleId,
          assetId: meta.assetId,
          symbol: notif.symbol,
          direction: notif.direction,
          metric: notif.metric,
          thresholdValue: notif.thresholdValue.toFixed(4),
          observedPrice: notif.observedPrice.toFixed(4),
          observedPnlPct: notif.observedPnlPct !== null ? notif.observedPnlPct.toFixed(4) : null,
          severity: notif.severity,
          title: notif.title,
          message: notif.message,
          isRead: false,
          triggeredAt: nowDate,
        })
        .returning();

      allTriggered.push(mapNotificationRow(inserted));
    }
  }

  if (opts?.broadcast !== false && allTriggered.length > 0) {
    pushNotificationsToUser(userId, allTriggered);
  }

  return {
    notifications: allTriggered,
    evaluatedRulesCount: activeRuleRows.length,
  };
}

export async function evaluatePreviewRulesWithLivePrices(
  rules: PortfolioAlertRule[],
  holdingsByPortfolio: Record<string, HoldingAlertSnapshot[]>,
  priceOverrides?: Record<string, number>
): Promise<{
  notifications: PortfolioNotificationEvent[];
  updatedRules: PortfolioAlertRule[];
}> {
  if (rules.length === 0) {
    return { notifications: [], updatedRules: [] };
  }

  const { prices } = await getLatestPricesMap();
  const liveMap: Record<string, number> = {};
  for (const [sym, info] of Object.entries(prices)) {
    liveMap[sym] = info.close;
  }
  if (priceOverrides) {
    for (const [sym, px] of Object.entries(priceOverrides)) {
      if (Number.isFinite(px) && px > 0) {
        liveMap[sym.toUpperCase()] = px;
      }
    }
  }

  const nowMs = Date.now();
  const portfolioIds = Array.from(new Set(rules.map((r) => r.portfolioId)));
  const allNotifications: PortfolioNotificationEvent[] = [];
  const updatedRuleById = new Map<string, PortfolioAlertRule>();

  for (const pid of portfolioIds) {
    const rawHoldings = holdingsByPortfolio[pid] ?? [];
    const liveHoldings: HoldingAlertSnapshot[] = rawHoldings.map((h) => {
      const livePx = liveMap[h.symbol.toUpperCase()] ?? h.marketPrice;
      if (livePx !== null && Number.isFinite(livePx) && livePx > 0 && h.units > 0) {
        const costTotal = h.units * h.avgCost;
        const mktVal = h.units * livePx;
        const unrl = mktVal - costTotal;
        const unrlPct = costTotal > 0 ? (unrl / costTotal) * 100 : null;
        return {
          ...h,
          marketPrice: livePx,
          unrealizedPnl: unrl,
          unrealizedPnlPct: unrlPct,
        };
      }
      return h;
    });

    const pRules = rules.filter((r) => r.portfolioId === pid);
    const res = evaluatePortfolioAlertRules(pRules, liveHoldings, nowMs, () => `pv-notif-${crypto.randomUUID()}`);
    allNotifications.push(...res.notifications);
    for (const ur of res.updatedRules) {
      updatedRuleById.set(ur.id, ur);
    }
  }

  return {
    notifications: allNotifications,
    updatedRules: rules.map((r) => updatedRuleById.get(r.id) ?? r),
  };
}

export async function evaluateAllPortfolioAlertsAndNotify(syncInfo?: {
  latestDate: string | null;
  updatedSymbols?: string[];
}) {
  try {
    // 1. Evaluate all authenticated users with active DB rules
    const activeUsers = await db
      .selectDistinct({ userId: portfolioAlertRules.userId })
      .from(portfolioAlertRules)
      .where(eq(portfolioAlertRules.isActive, true));

    for (const row of activeUsers) {
      await evaluateUserPortfolioAlerts(row.userId, { broadcast: true }).catch((err) => {
        console.warn('Error evaluating user portfolio alerts:', err);
      });
    }

    // 2. Evaluate all connected preview WebSocket clients against fresh live prices
    for (const client of clients.values()) {
      if (!client.userId && client.previewRules.length > 0) {
        const res = await evaluatePreviewRulesWithLivePrices(
          client.previewRules,
          client.previewHoldingsByPortfolio
        );
        client.previewRules = res.updatedRules;
        if (res.notifications.length > 0) {
          sendJson(client.ws, {
            type: 'notification:triggered',
            notifications: res.notifications,
            updatedRules: res.updatedRules,
            timestamp: new Date().toISOString(),
          });
        }
      }
    }

    if (syncInfo) {
      broadcastMarketSynced(syncInfo);
    }
  } catch (err) {
    console.warn('Portfolio alert evaluation cycle error:', err instanceof Error ? err.message : err);
  }
}

let listenerRegistered = false;
function ensureSyncListenerRegistered() {
  if (listenerRegistered) return;
  listenerRegistered = true;
  registerMarketSyncListener((info) => {
    void evaluateAllPortfolioAlertsAndNotify(info);
  });
}

const registeredServers = new WeakSet<HttpServer>();

export function registerNotificationSocketServer(httpServer: HttpServer) {
  ensureSyncListenerRegistered();
  const wss = wssInstance ?? new WebSocketServer({ noServer: true });
  const isNewWss = !wssInstance;
  wssInstance = wss;

  if (!registeredServers.has(httpServer)) {
    registeredServers.add(httpServer);
    httpServer.on('upgrade', (req, socket, head) => {
      const pathname = (req.url || '').split('?')[0];
      if (pathname === '/ws/notifications') {
        wss.handleUpgrade(req, socket, head, (ws) => {
          wss.emit('connection', ws, req);
        });
      }
    });
  }

  if (!isNewWss) return wss;

  wss.on('connection', (ws) => {
    const clientId = crypto.randomUUID();
    const client: ConnectedClient = {
      id: clientId,
      ws,
      userId: null,
      previewRules: [],
      previewHoldingsByPortfolio: {},
      isAlive: true,
    };
    clients.set(clientId, client);

    sendJson(ws, {
      type: 'connected',
      clientId,
      timestamp: new Date().toISOString(),
    });

    ws.on('pong', () => {
      client.isAlive = true;
    });

    ws.on('message', async (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as Record<string, unknown>;

        if (msg.type === 'ping') {
          sendJson(ws, { type: 'pong', timestamp: new Date().toISOString() });
          return;
        }

        if (msg.type === 'auth' && typeof msg.token === 'string') {
          try {
            const decoded = await adminAuth.verifyIdToken(msg.token);
            const email = decoded.email || '';
            const authorizedEmail = process.env.AUTHORIZED_USER_EMAIL?.trim().toLowerCase();
            if (authorizedEmail && email.toLowerCase() !== authorizedEmail) {
              sendJson(ws, { type: 'auth:error', message: 'Akses ditolak.' });
              return;
            }
            const dbUser = await getOrCreateUser(decoded.uid, email, decoded.name);
            client.userId = dbUser.id;
            client.previewRules = [];
            client.previewHoldingsByPortfolio = {};
            sendJson(ws, { type: 'auth:ok', userId: dbUser.id });
            await evaluateUserPortfolioAlerts(dbUser.id, { broadcast: true });
          } catch {
            sendJson(ws, { type: 'auth:error', message: 'Token autentikasi tidak valid.' });
          }
          return;
        }

        if (msg.type === 'auth:workspace' && typeof msg.userId === 'string') {
          const workspaceId = msg.userId.trim();
          if (!WORKSPACE_ID_REGEX.test(workspaceId)) {
            sendJson(ws, { type: 'auth:error', message: 'ID pengguna workspace tidak valid.' });
            return;
          }
          try {
            const displayName = typeof msg.displayName === 'string' ? msg.displayName : undefined;
            const dbUser = await provisionWorkspaceUser(workspaceId, displayName);
            client.userId = dbUser.id;
            client.previewRules = [];
            client.previewHoldingsByPortfolio = {};
            sendJson(ws, { type: 'auth:ok', userId: dbUser.id });
            await evaluateUserPortfolioAlerts(dbUser.id, { broadcast: true });
          } catch {
            sendJson(ws, { type: 'auth:error', message: 'Gagal menghubungkan workspace pengguna.' });
          }
          return;
        }

        if (msg.type === 'auth:logout') {
          client.userId = null;
          return;
        }

        if (
          (msg.type === 'preview:sync' || msg.type === 'preview:evaluate') &&
          Array.isArray(msg.rules) &&
          msg.holdingsByPortfolio &&
          typeof msg.holdingsByPortfolio === 'object'
        ) {
          client.previewRules = msg.rules as PortfolioAlertRule[];
          client.previewHoldingsByPortfolio = msg.holdingsByPortfolio as Record<
            string,
            HoldingAlertSnapshot[]
          >;

          const res = await evaluatePreviewRulesWithLivePrices(
            client.previewRules,
            client.previewHoldingsByPortfolio
          );
          client.previewRules = res.updatedRules;
          if (res.notifications.length > 0) {
            sendJson(ws, {
              type: 'notification:triggered',
              notifications: res.notifications,
              updatedRules: res.updatedRules,
              timestamp: new Date().toISOString(),
            });
          } else if (msg.type === 'preview:evaluate') {
            sendJson(ws, {
              type: 'evaluation:complete',
              triggeredCount: 0,
              timestamp: new Date().toISOString(),
            });
          }
        }
      } catch {
        // ignore malformed frames
      }
    });

    ws.on('close', () => {
      clients.delete(clientId);
    });
  });

  if (!monitorTimer) {
    monitorTimer = setInterval(() => {
      for (const [id, client] of clients.entries()) {
        if (!client.isAlive) {
          client.ws.terminate();
          clients.delete(id);
          continue;
        }
        client.isAlive = false;
        if (client.ws.readyState === WebSocket.OPEN) {
          client.ws.ping();
        }
      }

      if (clients.size > 0) {
        ensureLivePricesFresh().catch(() => {});
      }
    }, 30_000);
    monitorTimer.unref();
  }

  return wss;
}
