import { Router } from 'express';
import { eq, and, desc, asc, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  portfolios,
  investmentAccounts,
  transactions,
  cashMovements,
  portfolioTargets,
  assets,
  sectors,
  watchlists,
  watchlistItems,
  alerts,
  customScreeners,
  investmentTheses,
  researchNotes,
  userSettings,
  userPreferences,
  auditLogs,
  portfolioAlertRules,
  portfolioNotifications,
} from '../../db/schema.ts';
import { requireAuth, type AuthRequest } from '../../middleware/auth.ts';
import { getLatestPricesMap } from '../../services/marketData/syncService.ts';
import {
  getUserPortfolioAlertsBundle,
  evaluateUserPortfolioAlerts,
  evaluatePreviewRulesWithLivePrices,
} from '../services/portfolioAlertEngine.ts';
import {
  reconcilePortfolioLedger,
  LedgerValidationError,
  type CostBasisMethod,
  type LedgerTransaction,
  type TxType,
} from '../../lib/finance.ts';

export const portfolioRouter = Router();

async function loadUserPortfolioBundle(userId: string) {
  const userPortfolios = await db
    .select()
    .from(portfolios)
    .where(eq(portfolios.userId, userId))
    .orderBy(asc(portfolios.createdAt));

  const userAccounts = await db
    .select()
    .from(investmentAccounts)
    .where(eq(investmentAccounts.userId, userId));

  const txRows = await db
    .select({
      tx: transactions,
      symbol: assets.symbol,
      assetName: assets.name,
      sectorId: assets.sectorId,
    })
    .from(transactions)
    .leftJoin(assets, eq(transactions.assetId, assets.id))
    .where(eq(transactions.userId, userId))
    .orderBy(asc(transactions.txDate), asc(transactions.createdAt));

  const secRows = await db.select().from(sectors);
  const secMap = new Map(secRows.map((s) => [s.id, s.nameId]));

  const [settingsRow] = await db
    .select()
    .from(userSettings)
    .where(eq(userSettings.userId, userId))
    .limit(1);

  const { prices, latestDate } = await getLatestPricesMap();
  const priceMap: Record<string, number> = {};
  for (const [sym, info] of Object.entries(prices)) {
    priceMap[sym] = info.close;
  }

  const userPortfolioIds = userPortfolios.map((p) => p.id);
  const targetRows =
    userPortfolioIds.length > 0
      ? await db.select().from(portfolioTargets).where(inArray(portfolioTargets.portfolioId, userPortfolioIds))
      : [];
  const assetRows = await db.select().from(assets);
  const assetById = new Map(assetRows.map((a) => [a.id, a]));

  const allowShort = settingsRow?.allowShortPositions ?? false;

  const enrichedPortfolios = userPortfolios.map((p) => {
    const pTxs: LedgerTransaction[] = txRows
      .filter((r) => r.tx.portfolioId === p.id)
      .map((r) => ({
        id: r.tx.id,
        symbol: r.symbol,
        assetName: r.assetName,
        sectorName: r.sectorId ? secMap.get(r.sectorId) ?? 'Lainnya' : 'Lainnya',
        txType: r.tx.txType as TxType,
        txDate: r.tx.txDate.toISOString(),
        units: Number(r.tx.units),
        price: Number(r.tx.price),
        feeAmount: Number(r.tx.feeAmount),
        taxAmount: Number(r.tx.taxAmount),
        splitRatio: r.tx.splitRatio ? Number(r.tx.splitRatio) : null,
        notes: r.tx.notes,
      }));

    const summary = reconcilePortfolioLedger(
      pTxs,
      priceMap,
      (p.costBasisMethod as CostBasisMethod) || 'AVG_COST',
      allowShort
    );

    const accounts = userAccounts.filter((a) => a.portfolioId === p.id);
    const targets = targetRows
      .filter((t) => t.portfolioId === p.id)
      .map((t) => ({
        symbol: assetById.get(t.assetId)?.symbol ?? '',
        targetWeightPct: Number(t.targetWeightPct),
      }))
      .filter((t) => t.symbol);

    return {
      ...p,
      accounts,
      targets,
      summary,
      transactions: pTxs,
    };
  });

  return {
    portfolios: enrichedPortfolios,
    accounts: userAccounts,
    latestDate,
    prices,
  };
}

portfolioRouter.get('/portfolios', requireAuth, async (req: AuthRequest, res) => {
  try {
    const bundle = await loadUserPortfolioBundle(req.dbUser!.id);
    res.json(bundle);
  } catch (error) {
    console.error('Error in GET /api/portfolios:', error);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Gagal memuat data portofolio.' });
  }
});

const createPortfolioSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Nama portofolio minimal 2 karakter.')
    .max(80, 'Nama portofolio maksimal 80 karakter.'),
  description: z.string().trim().max(400).optional().nullable(),
  strategyType: z.string().trim().min(2).max(40).default('CORE_VALUE'),
  costBasisMethod: z.enum(['AVG_COST', 'FIFO']).default('AVG_COST'),
  benchmarkSymbol: z.string().trim().default('^JKSE'),
  notes: z.string().trim().max(1000).optional().nullable(),
  initialCash: z.number().min(0).max(1_000_000_000_000).optional(),
});

portfolioRouter.post('/portfolios', requireAuth, async (req: AuthRequest, res) => {
  try {
    const parsed = createPortfolioSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: parsed.error.issues[0]?.message || 'Data portofolio tidak valid.',
      });
    }

    const cleanDescription = parsed.data.description ? parsed.data.description : null;
    const cleanNotes = parsed.data.notes ? parsed.data.notes : null;

    const [created] = await db
      .insert(portfolios)
      .values({
        userId: req.dbUser!.id,
        name: parsed.data.name,
        description: cleanDescription,
        strategyType: parsed.data.strategyType,
        costBasisMethod: parsed.data.costBasisMethod,
        benchmarkSymbol: parsed.data.benchmarkSymbol,
        notes: cleanNotes,
      })
      .returning();

    if (parsed.data.initialCash && parsed.data.initialCash > 0) {
      const cashAmt = parsed.data.initialCash;
      const now = new Date();
      const [depTx] = await db
        .insert(transactions)
        .values({
          userId: req.dbUser!.id,
          portfolioId: created.id,
          accountId: null,
          assetId: null,
          txType: 'DEPOSIT',
          txDate: now,
          units: '1.0000',
          price: cashAmt.toFixed(4),
          grossAmount: cashAmt.toFixed(4),
          feeAmount: '0.0000',
          taxAmount: '0.0000',
          netAmount: cashAmt.toFixed(4),
          notes: 'Setoran modal awal portofolio',
        })
        .returning();

      await db.insert(cashMovements).values({
        portfolioId: created.id,
        accountId: null,
        transactionId: depTx.id,
        movementType: 'CREDIT',
        amount: cashAmt.toFixed(4),
        movementDate: now,
        description: 'Setoran modal awal portofolio',
      });
    }

    try {
      await db.insert(auditLogs).values({
        userId: req.dbUser!.id,
        action: 'CREATE_PORTFOLIO',
        entityType: 'portfolio',
        entityId: created.id,
        metadata: { name: created.name, initialCash: parsed.data.initialCash ?? 0 },
      });
    } catch (auditErr) {
      console.warn('Non-fatal audit log insert error on CREATE_PORTFOLIO:', auditErr);
    }

    res.status(201).json(created);
  } catch (error) {
    console.error('Error in POST /api/portfolios:', error);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Gagal membuat portofolio di database.' });
  }
});

portfolioRouter.delete('/portfolios/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const portId = req.params.id;
    if (!z.string().uuid().safeParse(portId).success) {
      return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'ID portofolio tidak valid.' });
    }
    const allUserPorts = await db
      .select({ id: portfolios.id })
      .from(portfolios)
      .where(eq(portfolios.userId, req.dbUser!.id));
    const target = allUserPorts.find((p) => p.id === portId);
    if (!target) {
      return res.status(404).json({ error: 'NOT_FOUND', message: 'Portofolio tidak ditemukan.' });
    }
    if (allUserPorts.length <= 1) {
      return res.status(400).json({
        error: 'LAST_PORTFOLIO',
        message: 'Tidak dapat menghapus satu-satunya portofolio aktif. Buat portofolio lain terlebih dahulu.',
      });
    }
    await db
      .delete(portfolios)
      .where(and(eq(portfolios.id, portId), eq(portfolios.userId, req.dbUser!.id)));
    res.json({ ok: true });
  } catch (error) {
    console.error('Error in DELETE /api/portfolios/:id:', error);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Gagal menghapus portofolio.' });
  }
});

portfolioRouter.put('/portfolios/:id/targets', requireAuth, async (req: AuthRequest, res) => {
  try {
    const portId = req.params.id;
    const [port] = await db
      .select()
      .from(portfolios)
      .where(and(eq(portfolios.id, portId), eq(portfolios.userId, req.dbUser!.id)))
      .limit(1);
    if (!port) {
      return res.status(404).json({ error: 'NOT_FOUND', message: 'Portofolio tidak ditemukan.' });
    }
    const schema = z.object({
      targets: z.array(z.object({ symbol: z.string().min(2), targetWeightPct: z.number().min(0).max(100) })),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Target alokasi tidak valid.' });
    }
    const assetRows = await db.select().from(assets);
    const symMap = new Map(assetRows.map((a) => [a.symbol, a.id]));

    await db.delete(portfolioTargets).where(eq(portfolioTargets.portfolioId, port.id));
    for (const t of parsed.data.targets) {
      const aid = symMap.get(t.symbol.toUpperCase());
      if (aid && t.targetWeightPct > 0) {
        await db.insert(portfolioTargets).values({
          portfolioId: port.id,
          assetId: aid,
          targetWeightPct: t.targetWeightPct.toFixed(4),
        });
      }
    }
    res.json({ ok: true });
  } catch (error) {
    console.error('Error in PUT /api/portfolios/:id/targets:', error);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Gagal menyimpan target alokasi.' });
  }
});

const createAccountSchema = z.object({
  portfolioId: z.string().uuid(),
  brokerName: z.string().min(2).max(80),
  accountCode: z.string().max(40).optional(),
  rdnBank: z.string().max(40).optional(),
  buyFeePct: z.number().min(0).max(0.05).default(0.0015),
  sellFeePct: z.number().min(0).max(0.05).default(0.0025),
});

portfolioRouter.post('/accounts', requireAuth, async (req: AuthRequest, res) => {
  try {
    const parsed = createAccountSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Data akun broker tidak valid.' });
    }
    const [port] = await db
      .select()
      .from(portfolios)
      .where(and(eq(portfolios.id, parsed.data.portfolioId), eq(portfolios.userId, req.dbUser!.id)))
      .limit(1);
    if (!port) {
      return res.status(404).json({ error: 'NOT_FOUND', message: 'Portofolio tidak ditemukan.' });
    }
    const [acc] = await db
      .insert(investmentAccounts)
      .values({
        userId: req.dbUser!.id,
        portfolioId: port.id,
        brokerName: parsed.data.brokerName,
        accountCode: parsed.data.accountCode ?? null,
        rdnBank: parsed.data.rdnBank ?? null,
        buyFeePct: parsed.data.buyFeePct.toFixed(6),
        sellFeePct: parsed.data.sellFeePct.toFixed(6),
      })
      .returning();
    res.status(201).json(acc);
  } catch (error) {
    console.error('Error in POST /api/accounts:', error);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Gagal menambah akun broker.' });
  }
});

const createTxSchema = z.object({
  portfolioId: z.string().uuid(),
  accountId: z.string().uuid().optional().nullable(),
  symbol: z.string().max(12).optional().nullable(),
  txType: z.enum([
    'BUY',
    'SELL',
    'DEPOSIT',
    'WITHDRAWAL',
    'DIVIDEND',
    'INTEREST',
    'FEE',
    'TAX',
    'STOCK_SPLIT',
    'REVERSE_SPLIT',
    'RIGHTS_ISSUE',
    'BONUS_SHARES',
    'TRANSFER_IN',
    'TRANSFER_OUT',
  ]),
  txDate: z.string(),
  units: z.number().min(0).default(0),
  price: z.number().min(0).default(0),
  feeAmount: z.number().min(0).default(0),
  taxAmount: z.number().min(0).default(0),
  splitRatio: z.number().positive().optional().nullable(),
  notes: z.string().max(500).optional().nullable(),
});

portfolioRouter.post('/transactions', requireAuth, async (req: AuthRequest, res) => {
  try {
    const parsed = createTxSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: parsed.error.issues[0]?.message || 'Input transaksi tidak valid.',
      });
    }

    const data = parsed.data;
    const [port] = await db
      .select()
      .from(portfolios)
      .where(and(eq(portfolios.id, data.portfolioId), eq(portfolios.userId, req.dbUser!.id)))
      .limit(1);
    if (!port) {
      return res.status(404).json({ error: 'NOT_FOUND', message: 'Portofolio tidak ditemukan.' });
    }

    let assetId: string | null = null;
    let resolvedSymbol: string | null = null;
    if (data.symbol && data.symbol.trim()) {
      const sym = data.symbol.trim().toUpperCase();
      const [asset] = await db.select().from(assets).where(eq(assets.symbol, sym)).limit(1);
      if (!asset) {
        return res.status(400).json({ error: 'INVALID_SYMBOL', message: `Saham ${sym} tidak terdaftar di katalog BEI.` });
      }
      assetId = asset.id;
      resolvedSymbol = asset.symbol;
    }

    // Validate chronological ledger integrity BEFORE saving (prevents overselling)
    const existingRows = await db
      .select({ tx: transactions, symbol: assets.symbol })
      .from(transactions)
      .leftJoin(assets, eq(transactions.assetId, assets.id))
      .where(eq(transactions.portfolioId, port.id));

    const [settingsRow] = await db
      .select()
      .from(userSettings)
      .where(eq(userSettings.userId, req.dbUser!.id))
      .limit(1);

    const candidateTxs: LedgerTransaction[] = [
      ...existingRows.map((r) => ({
        id: r.tx.id,
        symbol: r.symbol,
        txType: r.tx.txType as TxType,
        txDate: r.tx.txDate.toISOString(),
        units: Number(r.tx.units),
        price: Number(r.tx.price),
        feeAmount: Number(r.tx.feeAmount),
        taxAmount: Number(r.tx.taxAmount),
        splitRatio: r.tx.splitRatio ? Number(r.tx.splitRatio) : null,
      })),
      {
        id: 'zzz-candidate',
        symbol: resolvedSymbol,
        txType: data.txType,
        txDate: new Date(data.txDate).toISOString(),
        units: data.units,
        price: data.price,
        feeAmount: data.feeAmount,
        taxAmount: data.taxAmount,
        splitRatio: data.splitRatio ?? null,
      },
    ];

    reconcilePortfolioLedger(
      candidateTxs,
      {},
      (port.costBasisMethod as CostBasisMethod) || 'AVG_COST',
      settingsRow?.allowShortPositions ?? false
    );

    const gross = data.units > 0 ? data.units * data.price : data.price;
    const net =
      data.txType === 'BUY' || data.txType === 'RIGHTS_ISSUE'
        ? gross + data.feeAmount + data.taxAmount
        : gross - data.feeAmount - data.taxAmount;

    const [inserted] = await db
      .insert(transactions)
      .values({
        userId: req.dbUser!.id,
        portfolioId: port.id,
        accountId: data.accountId ?? null,
        assetId,
        txType: data.txType,
        txDate: new Date(data.txDate),
        units: data.units.toFixed(4),
        price: data.price.toFixed(4),
        grossAmount: gross.toFixed(4),
        feeAmount: data.feeAmount.toFixed(4),
        taxAmount: data.taxAmount.toFixed(4),
        netAmount: net.toFixed(4),
        splitRatio: data.splitRatio ? data.splitRatio.toFixed(6) : null,
        notes: data.notes ?? null,
      })
      .returning();

    if (['DEPOSIT', 'WITHDRAWAL', 'BUY', 'SELL', 'DIVIDEND', 'INTEREST', 'FEE', 'TAX'].includes(data.txType)) {
      const isCredit = ['DEPOSIT', 'SELL', 'DIVIDEND', 'INTEREST'].includes(data.txType);
      await db.insert(cashMovements).values({
        portfolioId: port.id,
        accountId: data.accountId ?? null,
        transactionId: inserted.id,
        movementType: isCredit ? 'CREDIT' : 'DEBIT',
        amount: Math.abs(net).toFixed(4),
        movementDate: new Date(data.txDate),
        description: `${data.txType}${resolvedSymbol ? ` ${resolvedSymbol}` : ''}`,
      });
    }

    await db.insert(auditLogs).values({
      userId: req.dbUser!.id,
      action: 'CREATE_TRANSACTION',
      entityType: 'transaction',
      entityId: inserted.id,
      metadata: { txType: data.txType, symbol: resolvedSymbol, units: data.units, price: data.price },
    });

    evaluateUserPortfolioAlerts(req.dbUser!.id, { portfolioId: port.id, broadcast: true }).catch(() => {});

    res.status(201).json(inserted);
  } catch (error) {
    if (error instanceof LedgerValidationError) {
      return res.status(400).json({ error: error.code, message: error.message });
    }
    console.error('Error in POST /api/transactions:', error);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Gagal menyimpan transaksi.' });
  }
});

portfolioRouter.delete('/transactions/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = req.params.id;
    const [existing] = await db
      .select()
      .from(transactions)
      .where(and(eq(transactions.id, id), eq(transactions.userId, req.dbUser!.id)))
      .limit(1);

    if (!existing) {
      return res.status(404).json({ error: 'NOT_FOUND', message: 'Transaksi tidak ditemukan.' });
    }

    // Verify remaining ledger stays valid without negative holdings
    const remainingRows = await db
      .select({ tx: transactions, symbol: assets.symbol })
      .from(transactions)
      .leftJoin(assets, eq(transactions.assetId, assets.id))
      .where(eq(transactions.portfolioId, existing.portfolioId));

    const filtered: LedgerTransaction[] = remainingRows
      .filter((r) => r.tx.id !== id)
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

    reconcilePortfolioLedger(filtered, {}, 'AVG_COST', false);

    await db.delete(transactions).where(and(eq(transactions.id, id), eq(transactions.userId, req.dbUser!.id)));
    res.json({ ok: true });
  } catch (error) {
    if (error instanceof LedgerValidationError) {
      return res.status(400).json({
        error: error.code,
        message: `Penghapusan transaksi dibatalkan karena akan membuat posisi negatif: ${error.message}`,
      });
    }
    console.error('Error in DELETE /api/transactions/:id:', error);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Gagal menghapus transaksi.' });
  }
});

// Watchlists, Alerts, Screeners, Journal, Settings
portfolioRouter.get('/watchlists', requireAuth, async (req: AuthRequest, res) => {
  try {
    const wls = await db.select().from(watchlists).where(eq(watchlists.userId, req.dbUser!.id));
    const items = await db
      .select({
        item: watchlistItems,
        symbol: assets.symbol,
        name: assets.name,
      })
      .from(watchlistItems)
      .innerJoin(assets, eq(watchlistItems.assetId, assets.id));
    const userAlerts = await db
      .select({ alert: alerts, symbol: assets.symbol })
      .from(alerts)
      .innerJoin(assets, eq(alerts.assetId, assets.id))
      .where(eq(alerts.userId, req.dbUser!.id));

    res.json({
      watchlists: wls.map((w) => ({
        ...w,
        items: items
          .filter((i) => i.item.watchlistId === w.id)
          .map((i) => ({
            ...i.item,
            symbol: i.symbol,
            name: i.name,
            targetBuyPrice: i.item.targetBuyPrice ? Number(i.item.targetBuyPrice) : null,
            targetSellPrice: i.item.targetSellPrice ? Number(i.item.targetSellPrice) : null,
          })),
      })),
      alerts: userAlerts.map((a) => ({
        ...a.alert,
        symbol: a.symbol,
        thresholdValue: Number(a.alert.thresholdValue),
      })),
    });
  } catch (error) {
    console.error('Error in GET /api/watchlists:', error);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Gagal memuat watchlist.' });
  }
});

portfolioRouter.post('/watchlists/:id/items', requireAuth, async (req: AuthRequest, res) => {
  try {
    const wlId = req.params.id;
    const [wl] = await db
      .select()
      .from(watchlists)
      .where(and(eq(watchlists.id, wlId), eq(watchlists.userId, req.dbUser!.id)))
      .limit(1);
    if (!wl) return res.status(404).json({ error: 'NOT_FOUND', message: 'Watchlist tidak ditemukan.' });

    const symbol = String(req.body?.symbol || '').toUpperCase();
    const [asset] = await db.select().from(assets).where(eq(assets.symbol, symbol)).limit(1);
    if (!asset) return res.status(400).json({ error: 'INVALID_SYMBOL', message: 'Saham tidak ditemukan.' });

    const [created] = await db
      .insert(watchlistItems)
      .values({
        watchlistId: wl.id,
        assetId: asset.id,
        targetBuyPrice: req.body?.targetBuyPrice ? String(req.body.targetBuyPrice) : null,
        targetSellPrice: req.body?.targetSellPrice ? String(req.body.targetSellPrice) : null,
        note: req.body?.note ?? null,
      })
      .onConflictDoNothing()
      .returning();

    res.status(201).json(created ?? { ok: true });
  } catch (error) {
    console.error('Error in POST /api/watchlists/:id/items:', error);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Gagal menambah saham ke watchlist.' });
  }
});

portfolioRouter.delete('/watchlists/:id/items/:itemId', requireAuth, async (req: AuthRequest, res) => {
  try {
    const [wl] = await db
      .select()
      .from(watchlists)
      .where(and(eq(watchlists.id, req.params.id), eq(watchlists.userId, req.dbUser!.id)))
      .limit(1);
    if (!wl) return res.status(404).json({ error: 'NOT_FOUND', message: 'Watchlist tidak ditemukan.' });
    await db.delete(watchlistItems).where(and(eq(watchlistItems.id, req.params.itemId), eq(watchlistItems.watchlistId, wl.id)));
    res.json({ ok: true });
  } catch (error) {
    console.error('Error in DELETE /api/watchlists item:', error);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Gagal menghapus item watchlist.' });
  }
});

portfolioRouter.post('/alerts', requireAuth, async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      symbol: z.string().min(2).max(12),
      conditionType: z.enum(['PRICE_ABOVE', 'PRICE_BELOW', 'RSI_BELOW', 'RSI_ABOVE']),
      thresholdValue: z.number().positive(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Parameter alert tidak valid.' });
    const [asset] = await db.select().from(assets).where(eq(assets.symbol, parsed.data.symbol.toUpperCase())).limit(1);
    if (!asset) return res.status(404).json({ error: 'NOT_FOUND', message: 'Saham tidak ditemukan.' });
    const [created] = await db
      .insert(alerts)
      .values({
        userId: req.dbUser!.id,
        assetId: asset.id,
        conditionType: parsed.data.conditionType,
        thresholdValue: parsed.data.thresholdValue.toFixed(4),
      })
      .returning();
    res.status(201).json(created);
  } catch (error) {
    console.error('Error in POST /api/alerts:', error);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Gagal membuat alert harga.' });
  }
});

portfolioRouter.delete('/alerts/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    await db.delete(alerts).where(and(eq(alerts.id, req.params.id), eq(alerts.userId, req.dbUser!.id)));
    res.json({ ok: true });
  } catch (error) {
    console.error('Error in DELETE /api/alerts/:id:', error);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Gagal menghapus alert.' });
  }
});

portfolioRouter.get('/screeners', requireAuth, async (req: AuthRequest, res) => {
  try {
    const rows = await db.select().from(customScreeners).where(eq(customScreeners.userId, req.dbUser!.id));
    res.json({ screeners: rows });
  } catch (error) {
    console.error('Error in GET /api/screeners:', error);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Gagal memuat screener tersimpan.' });
  }
});

portfolioRouter.post('/screeners', requireAuth, async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      name: z.string().min(2).max(80),
      description: z.string().max(300).optional(),
      logicOperator: z.enum(['AND', 'OR']).default('AND'),
      conditions: z.array(z.record(z.string(), z.unknown())),
      customFormula: z.string().max(300).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Konfigurasi screener tidak valid.' });
    const [created] = await db
      .insert(customScreeners)
      .values({ userId: req.dbUser!.id, ...parsed.data })
      .returning();
    res.status(201).json(created);
  } catch (error) {
    console.error('Error in POST /api/screeners:', error);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Gagal menyimpan screener.' });
  }
});

portfolioRouter.get('/journal', requireAuth, async (req: AuthRequest, res) => {
  try {
    const theses = await db
      .select({ thesis: investmentTheses, symbol: assets.symbol })
      .from(investmentTheses)
      .leftJoin(assets, eq(investmentTheses.assetId, assets.id))
      .where(eq(investmentTheses.userId, req.dbUser!.id))
      .orderBy(desc(investmentTheses.updatedAt));

    const notes = await db
      .select({ note: researchNotes, symbol: assets.symbol })
      .from(researchNotes)
      .leftJoin(assets, eq(researchNotes.assetId, assets.id))
      .where(eq(researchNotes.userId, req.dbUser!.id))
      .orderBy(desc(researchNotes.updatedAt));

    res.json({
      theses: theses.map((t) => ({
        ...t.thesis,
        symbol: t.symbol,
        targetPrice: t.thesis.targetPrice ? Number(t.thesis.targetPrice) : null,
      })),
      notes: notes.map((n) => ({ ...n.note, symbol: n.symbol })),
    });
  } catch (error) {
    console.error('Error in GET /api/journal:', error);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Gagal memuat jurnal investasi.' });
  }
});

portfolioRouter.post('/journal/theses', requireAuth, async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      symbol: z.string().optional().nullable(),
      portfolioId: z.string().uuid().optional().nullable(),
      title: z.string().min(3).max(160),
      conviction: z.enum(['HIGH', 'MEDIUM', 'LOW']).default('MEDIUM'),
      horizon: z.string().min(1).max(60).default('1-3 Tahun'),
      targetPrice: z.number().positive().optional().nullable(),
      entryRationale: z.string().min(3),
      exitRationale: z.string().optional().nullable(),
      riskFactors: z.string().min(3),
      catalysts: z.string().optional().nullable(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Data tesis tidak lengkap.' });

    let assetId: string | null = null;
    if (parsed.data.symbol) {
      const [a] = await db.select().from(assets).where(eq(assets.symbol, parsed.data.symbol.toUpperCase())).limit(1);
      assetId = a?.id ?? null;
    }

    const [created] = await db
      .insert(investmentTheses)
      .values({
        userId: req.dbUser!.id,
        assetId,
        portfolioId: parsed.data.portfolioId ?? null,
        title: parsed.data.title,
        conviction: parsed.data.conviction,
        horizon: parsed.data.horizon,
        targetPrice: parsed.data.targetPrice ? String(parsed.data.targetPrice) : null,
        entryRationale: parsed.data.entryRationale,
        exitRationale: parsed.data.exitRationale ?? null,
        riskFactors: parsed.data.riskFactors,
        catalysts: parsed.data.catalysts ?? null,
      })
      .returning();

    res.status(201).json(created);
  } catch (error) {
    console.error('Error in POST /api/journal/theses:', error);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Gagal menyimpan tesis investasi.' });
  }
});

portfolioRouter.post('/journal/notes', requireAuth, async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      symbol: z.string().optional().nullable(),
      portfolioId: z.string().uuid().optional().nullable(),
      title: z.string().min(2).max(160),
      category: z.enum(['RESEARCH', 'ENTRY', 'EXIT', 'POST_MORTEM', 'CATALYST']).default('RESEARCH'),
      content: z.string().min(3),
      tags: z.array(z.string()).default([]),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Catatan jurnal tidak valid.' });

    let assetId: string | null = null;
    if (parsed.data.symbol) {
      const [a] = await db.select().from(assets).where(eq(assets.symbol, parsed.data.symbol.toUpperCase())).limit(1);
      assetId = a?.id ?? null;
    }

    const [created] = await db
      .insert(researchNotes)
      .values({
        userId: req.dbUser!.id,
        assetId,
        portfolioId: parsed.data.portfolioId ?? null,
        title: parsed.data.title,
        category: parsed.data.category,
        content: parsed.data.content,
        tags: parsed.data.tags,
      })
      .returning();
    res.status(201).json(created);
  } catch (error) {
    console.error('Error in POST /api/journal/notes:', error);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Gagal menyimpan catatan riset.' });
  }
});

portfolioRouter.get('/settings', requireAuth, async (req: AuthRequest, res) => {
  try {
    const [settings] = await db.select().from(userSettings).where(eq(userSettings.userId, req.dbUser!.id)).limit(1);
    const [prefs] = await db.select().from(userPreferences).where(eq(userPreferences.userId, req.dbUser!.id)).limit(1);
    res.json({ settings, preferences: prefs });
  } catch (error) {
    console.error('Error in GET /api/settings:', error);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Gagal memuat pengaturan.' });
  }
});

portfolioRouter.patch('/settings', requireAuth, async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      costBasisMethod: z.enum(['AVG_COST', 'FIFO']).optional(),
      allowShortPositions: z.boolean().optional(),
      defaultBuyFeePct: z.number().min(0).max(0.05).optional(),
      defaultSellFeePct: z.number().min(0).max(0.05).optional(),
      dividendTaxPct: z.number().min(0).max(0.3).optional(),
      riskMaxVolatilityPct: z.number().min(1).max(100).optional(),
      riskMaxSingleStockPct: z.number().min(5).max(100).optional(),
      riskMaxSectorPct: z.number().min(10).max(100).optional(),
      riskMaxDrawdownPct: z.number().min(5).max(90).optional(),
      theme: z.enum(['dark', 'light']).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Pengaturan tidak valid.' });

    const d = parsed.data;
    await db
      .update(userSettings)
      .set({
        ...(d.costBasisMethod ? { costBasisMethod: d.costBasisMethod } : {}),
        ...(d.allowShortPositions !== undefined ? { allowShortPositions: d.allowShortPositions } : {}),
        ...(d.defaultBuyFeePct !== undefined ? { defaultBuyFeePct: d.defaultBuyFeePct.toFixed(6) } : {}),
        ...(d.defaultSellFeePct !== undefined ? { defaultSellFeePct: d.defaultSellFeePct.toFixed(6) } : {}),
        ...(d.dividendTaxPct !== undefined ? { dividendTaxPct: d.dividendTaxPct.toFixed(6) } : {}),
        ...(d.riskMaxVolatilityPct !== undefined ? { riskMaxVolatilityPct: d.riskMaxVolatilityPct.toFixed(4) } : {}),
        ...(d.riskMaxSingleStockPct !== undefined ? { riskMaxSingleStockPct: d.riskMaxSingleStockPct.toFixed(4) } : {}),
        ...(d.riskMaxSectorPct !== undefined ? { riskMaxSectorPct: d.riskMaxSectorPct.toFixed(4) } : {}),
        ...(d.riskMaxDrawdownPct !== undefined ? { riskMaxDrawdownPct: d.riskMaxDrawdownPct.toFixed(4) } : {}),
        updatedAt: new Date(),
      })
      .where(eq(userSettings.userId, req.dbUser!.id));

    if (d.theme) {
      await db
        .update(userPreferences)
        .set({ theme: d.theme, updatedAt: new Date() })
        .where(eq(userPreferences.userId, req.dbUser!.id));
    }

    res.json({ ok: true });
  } catch (error) {
    console.error('Error in PATCH /api/settings:', error);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Gagal memperbarui pengaturan.' });
  }
});

portfolioRouter.get('/backup/export', requireAuth, async (req: AuthRequest, res) => {
  try {
    const bundle = await loadUserPortfolioBundle(req.dbUser!.id);
    const theses = await db.select().from(investmentTheses).where(eq(investmentTheses.userId, req.dbUser!.id));
    const notes = await db.select().from(researchNotes).where(eq(researchNotes.userId, req.dbUser!.id));
    const wls = await db.select().from(watchlists).where(eq(watchlists.userId, req.dbUser!.id));
    res.json({
      exportedAt: new Date().toISOString(),
      user: { email: req.dbUser!.email },
      portfolios: bundle.portfolios,
      theses,
      notes,
      watchlists: wls,
    });
  } catch (error) {
    console.error('Error in GET /api/backup/export:', error);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Gagal mengekspor cadangan data.' });
  }
});

// ============================================================================
// REAL-TIME PORTFOLIO HOLDING ALERT RULES & NOTIFICATIONS
// ============================================================================

const createPortfolioAlertSchema = z
  .object({
    portfolioId: z.string().uuid('ID portofolio tidak valid.'),
    symbol: z.string().trim().min(2).max(12),
    direction: z.enum(['DROP_BELOW', 'TARGET_PROFIT_ABOVE']),
    metric: z.enum(['PRICE', 'PNL_PCT']),
    thresholdValue: z.number().finite(),
    cooldownMinutes: z.number().int().min(0).max(10080).default(60),
    note: z.string().trim().max(240).optional().nullable(),
  })
  .refine(
    (d) => (d.metric === 'PRICE' ? d.thresholdValue > 0 : d.thresholdValue >= -99.9 && d.thresholdValue <= 10000),
    { message: 'Nilai ambang harga harus positif atau persentase P/L antara -99.9% hingga +10000%.' }
  );

portfolioRouter.get('/portfolio-alerts', requireAuth, async (req: AuthRequest, res) => {
  try {
    const portfolioId =
      typeof req.query.portfolioId === 'string' && z.string().uuid().safeParse(req.query.portfolioId).success
        ? req.query.portfolioId
        : undefined;
    const bundle = await getUserPortfolioAlertsBundle(req.dbUser!.id, portfolioId);
    res.json(bundle);
  } catch (error) {
    console.error('Error in GET /api/portfolio-alerts:', error);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Gagal memuat aturan notifikasi portofolio.' });
  }
});

portfolioRouter.post('/portfolio-alerts', requireAuth, async (req: AuthRequest, res) => {
  try {
    const parsed = createPortfolioAlertSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: parsed.error.issues[0]?.message || 'Konfigurasi alert portofolio tidak valid.',
      });
    }

    const d = parsed.data;
    const [port] = await db
      .select()
      .from(portfolios)
      .where(and(eq(portfolios.id, d.portfolioId), eq(portfolios.userId, req.dbUser!.id)))
      .limit(1);
    if (!port) {
      return res.status(404).json({ error: 'NOT_FOUND', message: 'Portofolio tidak ditemukan.' });
    }

    const cleanSym = d.symbol.toUpperCase();
    const [asset] = await db.select().from(assets).where(eq(assets.symbol, cleanSym)).limit(1);
    if (!asset) {
      return res.status(404).json({ error: 'NOT_FOUND', message: `Emiten ${cleanSym} tidak terdaftar.` });
    }

    const [created] = await db
      .insert(portfolioAlertRules)
      .values({
        userId: req.dbUser!.id,
        portfolioId: port.id,
        assetId: asset.id,
        direction: d.direction,
        metric: d.metric,
        thresholdValue: d.thresholdValue.toFixed(4),
        cooldownMinutes: d.cooldownMinutes,
        isActive: true,
        note: d.note ?? null,
      })
      .returning();

    const evalRes = await evaluateUserPortfolioAlerts(req.dbUser!.id, {
      portfolioId: port.id,
      broadcast: true,
    });

    const [latestRule] = await db
      .select()
      .from(portfolioAlertRules)
      .where(eq(portfolioAlertRules.id, created.id))
      .limit(1);

    const ruleRow = latestRule ?? created;
    res.status(201).json({
      rule: {
        id: ruleRow.id,
        portfolioId: ruleRow.portfolioId,
        symbol: cleanSym,
        direction: ruleRow.direction,
        metric: ruleRow.metric,
        thresholdValue: Number(ruleRow.thresholdValue),
        cooldownMinutes: ruleRow.cooldownMinutes,
        isActive: ruleRow.isActive,
        lastTriggeredAt: ruleRow.lastTriggeredAt ? ruleRow.lastTriggeredAt.toISOString() : null,
        lastEvaluatedAt: ruleRow.lastEvaluatedAt ? ruleRow.lastEvaluatedAt.toISOString() : null,
        note: ruleRow.note ?? null,
        createdAt: ruleRow.createdAt.toISOString(),
      },
      triggeredNotifications: evalRes.notifications.filter((n) => n.ruleId === created.id),
    });
  } catch (error) {
    console.error('Error in POST /api/portfolio-alerts:', error);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Gagal membuat aturan alert portofolio.' });
  }
});

const patchPortfolioAlertSchema = z.object({
  isActive: z.boolean().optional(),
  thresholdValue: z.number().finite().optional(),
  cooldownMinutes: z.number().int().min(0).max(10080).optional(),
  note: z.string().trim().max(240).optional().nullable(),
  resetTrigger: z.boolean().optional(),
});

portfolioRouter.patch('/portfolio-alerts/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = req.params.id;
    if (!z.string().uuid().safeParse(id).success) {
      return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'ID aturan alert tidak valid.' });
    }
    const parsed = patchPortfolioAlertSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Pembaruan aturan alert tidak valid.' });
    }

    const [existing] = await db
      .select({ rule: portfolioAlertRules, symbol: assets.symbol })
      .from(portfolioAlertRules)
      .innerJoin(assets, eq(portfolioAlertRules.assetId, assets.id))
      .where(and(eq(portfolioAlertRules.id, id), eq(portfolioAlertRules.userId, req.dbUser!.id)))
      .limit(1);

    if (!existing) {
      return res.status(404).json({ error: 'NOT_FOUND', message: 'Aturan alert tidak ditemukan.' });
    }

    const d = parsed.data;
    if (d.thresholdValue !== undefined) {
      const valid =
        existing.rule.metric === 'PRICE'
          ? d.thresholdValue > 0
          : d.thresholdValue >= -99.9 && d.thresholdValue <= 10000;
      if (!valid) {
        return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Nilai ambang tidak valid.' });
      }
    }

    const shouldResetTrigger = d.resetTrigger === true || d.thresholdValue !== undefined || d.isActive === true;

    const [updated] = await db
      .update(portfolioAlertRules)
      .set({
        ...(d.isActive !== undefined ? { isActive: d.isActive } : {}),
        ...(d.thresholdValue !== undefined ? { thresholdValue: d.thresholdValue.toFixed(4) } : {}),
        ...(d.cooldownMinutes !== undefined ? { cooldownMinutes: d.cooldownMinutes } : {}),
        ...(d.note !== undefined ? { note: d.note } : {}),
        ...(shouldResetTrigger ? { lastTriggeredAt: null } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(portfolioAlertRules.id, id), eq(portfolioAlertRules.userId, req.dbUser!.id)))
      .returning();

    let triggeredNotifications: Awaited<ReturnType<typeof evaluateUserPortfolioAlerts>>['notifications'] = [];
    if (updated.isActive) {
      const evalRes = await evaluateUserPortfolioAlerts(req.dbUser!.id, {
        portfolioId: updated.portfolioId,
        broadcast: true,
      });
      triggeredNotifications = evalRes.notifications.filter((n) => n.ruleId === updated.id);
    }

    const [refreshed] = await db
      .select()
      .from(portfolioAlertRules)
      .where(eq(portfolioAlertRules.id, id))
      .limit(1);
    const finalRow = refreshed ?? updated;

    res.json({
      rule: {
        id: finalRow.id,
        portfolioId: finalRow.portfolioId,
        symbol: existing.symbol,
        direction: finalRow.direction,
        metric: finalRow.metric,
        thresholdValue: Number(finalRow.thresholdValue),
        cooldownMinutes: finalRow.cooldownMinutes,
        isActive: finalRow.isActive,
        lastTriggeredAt: finalRow.lastTriggeredAt ? finalRow.lastTriggeredAt.toISOString() : null,
        lastEvaluatedAt: finalRow.lastEvaluatedAt ? finalRow.lastEvaluatedAt.toISOString() : null,
        note: finalRow.note ?? null,
        createdAt: finalRow.createdAt.toISOString(),
      },
      triggeredNotifications,
    });
  } catch (error) {
    console.error('Error in PATCH /api/portfolio-alerts/:id:', error);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Gagal memperbarui aturan alert.' });
  }
});

portfolioRouter.delete('/portfolio-alerts/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = req.params.id;
    if (!z.string().uuid().safeParse(id).success) {
      return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'ID aturan alert tidak valid.' });
    }
    await db
      .delete(portfolioAlertRules)
      .where(and(eq(portfolioAlertRules.id, id), eq(portfolioAlertRules.userId, req.dbUser!.id)));
    res.json({ ok: true });
  } catch (error) {
    console.error('Error in DELETE /api/portfolio-alerts/:id:', error);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Gagal menghapus aturan alert.' });
  }
});

portfolioRouter.post('/portfolio-alerts/evaluate', requireAuth, async (req: AuthRequest, res) => {
  try {
    const schema = z.object({
      portfolioId: z.string().uuid().optional(),
      priceOverrides: z.record(z.string(), z.number().positive()).optional(),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Parameter evaluasi tidak valid.' });
    }
    const result = await evaluateUserPortfolioAlerts(req.dbUser!.id, {
      portfolioId: parsed.data.portfolioId,
      priceOverrides: parsed.data.priceOverrides,
      broadcast: true,
    });
    res.json(result);
  } catch (error) {
    console.error('Error in POST /api/portfolio-alerts/evaluate:', error);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Gagal mengevaluasi aturan alert portofolio.' });
  }
});

portfolioRouter.post('/portfolio-alerts/preview-evaluate', async (req, res) => {
  try {
    const schema = z.object({
      rules: z.array(
        z.object({
          id: z.string(),
          portfolioId: z.string(),
          symbol: z.string(),
          direction: z.enum(['DROP_BELOW', 'TARGET_PROFIT_ABOVE']),
          metric: z.enum(['PRICE', 'PNL_PCT']),
          thresholdValue: z.number().finite(),
          cooldownMinutes: z.number().int().min(0).default(60),
          isActive: z.boolean(),
          lastTriggeredAt: z.string().nullable(),
          lastEvaluatedAt: z.string().nullable(),
          note: z.string().nullable().optional(),
          createdAt: z.string(),
        })
      ),
      holdingsByPortfolio: z.record(
        z.string(),
        z.array(
          z.object({
            symbol: z.string(),
            assetName: z.string().optional(),
            units: z.number(),
            avgCost: z.number(),
            marketPrice: z.number().nullable(),
            unrealizedPnl: z.number().nullable(),
            unrealizedPnlPct: z.number().nullable(),
          })
        )
      ),
      priceOverrides: z.record(z.string(), z.number().positive()).optional(),
    });

    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Payload evaluasi pratinjau tidak valid.' });
    }

    const result = await evaluatePreviewRulesWithLivePrices(
      parsed.data.rules.map((r) => ({ ...r, note: r.note ?? null })),
      parsed.data.holdingsByPortfolio,
      parsed.data.priceOverrides
    );
    res.json(result);
  } catch (error) {
    console.error('Error in POST /api/portfolio-alerts/preview-evaluate:', error);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Gagal mengevaluasi alert pratinjau.' });
  }
});

portfolioRouter.patch('/portfolio-notifications/:id/read', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = req.params.id;
    if (!z.string().uuid().safeParse(id).success) {
      return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'ID notifikasi tidak valid.' });
    }
    const now = new Date();
    await db
      .update(portfolioNotifications)
      .set({ isRead: true, readAt: now })
      .where(and(eq(portfolioNotifications.id, id), eq(portfolioNotifications.userId, req.dbUser!.id)));
    res.json({ ok: true, readAt: now.toISOString() });
  } catch (error) {
    console.error('Error in PATCH /api/portfolio-notifications/:id/read:', error);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Gagal menandai notifikasi dibaca.' });
  }
});

portfolioRouter.post('/portfolio-notifications/read-all', requireAuth, async (req: AuthRequest, res) => {
  try {
    const portfolioId =
      typeof req.body?.portfolioId === 'string' && z.string().uuid().safeParse(req.body.portfolioId).success
        ? req.body.portfolioId
        : undefined;
    const now = new Date();
    await db
      .update(portfolioNotifications)
      .set({ isRead: true, readAt: now })
      .where(
        portfolioId
          ? and(
              eq(portfolioNotifications.userId, req.dbUser!.id),
              eq(portfolioNotifications.portfolioId, portfolioId),
              eq(portfolioNotifications.isRead, false)
            )
          : and(eq(portfolioNotifications.userId, req.dbUser!.id), eq(portfolioNotifications.isRead, false))
      );
    res.json({ ok: true, readAt: now.toISOString() });
  } catch (error) {
    console.error('Error in POST /api/portfolio-notifications/read-all:', error);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Gagal menandai semua notifikasi dibaca.' });
  }
});

portfolioRouter.delete('/portfolio-notifications/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = req.params.id;
    if (!z.string().uuid().safeParse(id).success) {
      return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'ID notifikasi tidak valid.' });
    }
    await db
      .delete(portfolioNotifications)
      .where(and(eq(portfolioNotifications.id, id), eq(portfolioNotifications.userId, req.dbUser!.id)));
    res.json({ ok: true });
  } catch (error) {
    console.error('Error in DELETE /api/portfolio-notifications/:id:', error);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Gagal menghapus notifikasi.' });
  }
});
