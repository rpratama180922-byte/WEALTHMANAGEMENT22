import { Router } from 'express';
import { spawn } from 'node:child_process';
import { eq, and, asc, desc } from 'drizzle-orm';
import { z } from 'zod';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { db } from '../../db/index.ts';
import {
  assets,
  sectors,
  assetMetadata,
  companyProfiles,
  shareholders,
  marketStatistics,
  marketPrices,
  marketIndices,
  indexPrices,
  fxRates,
  financialPeriods,
  financialRatios,
  financialStatements,
  dividends,
  backtestRuns,
  backtestMetrics,
  backtestEquityCurves,
  backtestTrades,
  backtestPositions,
  backtestLogs,
} from '../../db/schema.ts';
import { optionalAuth, requireAuth, type AuthRequest } from '../../middleware/auth.ts';
import {
  ensureMarketMasterSeeded,
  ensureLivePricesFresh,
  getLatestPricesMap,
} from '../../services/marketData/syncService.ts';
import {
  buildDailyBriefPrompt,
  extractGroundingSources,
  parseDailyBriefMarkdown,
  parseRssNewsItems,
  type DailyBriefMarketContext,
  type DailyBriefPayload,
  type MacroNewsHeadline,
} from '../../lib/dailyBrief.ts';

export const quantRouter = Router();

const runBacktestSchema = z.object({
  name: z.string().min(2).max(100).default('Simulasi Strategi BEI'),
  strategyType: z.enum([
    'BUY_AND_HOLD',
    'EQUAL_WEIGHT',
    'VALUE_INVESTING',
    'DIVIDEND_INVESTING',
    'MOMENTUM',
    'MA_CROSSOVER',
    'RSI_MEAN_REVERSION',
    'QUALITY_INVESTING',
    'MULTI_FACTOR',
    'CUSTOM',
  ]),
  universe: z.enum(['ALL_IDX', 'LQ45', 'IDX30', 'IDX80', 'BLUE_CHIP', 'SECTOR', 'CUSTOM']).default('LQ45'),
  sectorCode: z.string().optional(),
  customSymbols: z.array(z.string()).optional(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).default('2024-06-03'),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).default('2026-11-24'),
  initialCapital: z.number().min(1_000_000).max(100_000_000_000).default(100_000_000),
  monthlyContribution: z.number().min(0).max(1_000_000_000).default(0),
  rebalancingFrequency: z.enum(['MONTHLY', 'QUARTERLY', 'SEMI_ANNUAL', 'ANNUAL', 'NONE']).default('MONTHLY'),
  maxPositions: z.number().int().min(1).max(30).default(8),
  positionSizing: z.enum(['EQUAL', 'INV_VOL', 'SCORE_WEIGHTED']).default('EQUAL'),
  buyFeePct: z.number().min(0).max(0.05).default(0.0015),
  sellFeePct: z.number().min(0).max(0.05).default(0.0025),
  slippagePct: z.number().min(0).max(0.05).default(0.001),
  dividendReinvestment: z.boolean().default(true),
  walkForwardSplit: z.number().min(0.4).max(0.9).default(0.7),
  monteCarloRuns: z.number().int().min(50).max(500).default(200),
  seed: z.number().int().default(42),
  customWeights: z
    .object({
      value: z.number().min(0).max(1).default(0.35),
      momentum: z.number().min(0).max(1).default(0.30),
      quality: z.number().min(0).max(1).default(0.35),
    })
    .optional(),
});

function executePythonBacktest(payload: unknown): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const proc = spawn('python3', ['python/backtester.py'], {
      cwd: process.cwd(),
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      proc.kill('SIGKILL');
      reject(new Error('Eksekusi backtest Python melebihi batas waktu 25 detik.'));
    }, 25_000);

    proc.stdout.on('data', (d) => {
      stdout += d.toString();
    });
    proc.stderr.on('data', (d) => {
      stderr += d.toString();
    });
    proc.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    proc.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        reject(new Error(stderr || `Python backtester exited with code ${code}`));
        return;
      }
      try {
        resolve(JSON.parse(stdout) as Record<string, unknown>);
      } catch (e) {
        reject(new Error(`Gagal mem-parse output JSON Python: ${String(e)}`));
      }
    });

    proc.stdin.write(JSON.stringify(payload));
    proc.stdin.end();
  });
}

quantRouter.post('/backtest/run', requireAuth, async (req: AuthRequest, res) => {
  try {
    await ensureMarketMasterSeeded();
    const parsed = runBacktestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: parsed.error.issues[0]?.message || 'Parameter backtest tidak valid.',
      });
    }
    const params = parsed.data;

    // Load universe data from PostgreSQL
    const assetRows = await db.select().from(assets);
    const sectorRows = await db.select().from(sectors);
    const secMap = new Map(sectorRows.map((s) => [s.id, s]));
    const metaRows = await db.select().from(assetMetadata);
    const metaMap = new Map(metaRows.map((m) => [m.assetId, m]));

    const [ratioRows, statementRows] = await Promise.all([
      db
        .select({
          ratio: financialRatios,
        })
        .from(financialRatios)
        .innerJoin(financialPeriods, eq(financialRatios.periodId, financialPeriods.id))
        .orderBy(asc(financialPeriods.periodEndDate)),
      db
        .select({
          assetId: financialStatements.assetId,
          periodId: financialStatements.periodId,
          publicationDate: financialStatements.publicationDate,
        })
        .from(financialStatements),
    ]);
    const publicationByAssetPeriod = new Map<string, string>();
    for (const statement of statementRows) {
      const key = `${statement.assetId}:${statement.periodId}`;
      const previous = publicationByAssetPeriod.get(key);
      if (!previous || statement.publicationDate > previous) {
        publicationByAssetPeriod.set(key, statement.publicationDate);
      }
    }
    const fundamentalsHistoryByAsset = new Map<
      string,
      Array<{ availableDate: string; values: Record<string, number | null> }>
    >();
    for (const { ratio } of ratioRows) {
      const availableDate = publicationByAssetPeriod.get(`${ratio.assetId}:${ratio.periodId}`);
      if (!availableDate) continue;
      const history = fundamentalsHistoryByAsset.get(ratio.assetId) ?? [];
      history.push({
        availableDate,
        values: {
          per: ratio.per === null ? null : Number(ratio.per),
          pbv: ratio.pbv === null ? null : Number(ratio.pbv),
          roePct: ratio.roePct === null ? null : Number(ratio.roePct),
          dividendYieldPct: ratio.dividendYieldPct === null ? null : Number(ratio.dividendYieldPct),
          netMarginPct: ratio.netMarginPct === null ? null : Number(ratio.netMarginPct),
          der: ratio.der === null ? null : Number(ratio.der),
        },
      });
      fundamentalsHistoryByAsset.set(ratio.assetId, history);
    }

    const divRows = await db.select().from(dividends);
    const divByAsset = new Map<string, Array<{ exDate: string; dps: number }>>();
    for (const d of divRows) {
      const arr = divByAsset.get(d.assetId) ?? [];
      arr.push({ exDate: d.exDate, dps: Number(d.dps) });
      divByAsset.set(d.assetId, arr);
    }

    const priceRows = await db
      .select({
        assetId: marketPrices.assetId,
        priceDate: marketPrices.priceDate,
        close: marketPrices.close,
        volume: marketPrices.volume,
      })
      .from(marketPrices)
      .orderBy(asc(marketPrices.priceDate));

    const pricesByAsset = new Map<string, Array<{ date: string; close: number; volume: number }>>();
    for (const pr of priceRows) {
      const arr = pricesByAsset.get(pr.assetId) ?? [];
      arr.push({ date: pr.priceDate, close: Number(pr.close), volume: Number(pr.volume) });
      pricesByAsset.set(pr.assetId, arr);
    }

    let filteredAssets = assetRows;
    if (params.universe === 'SECTOR' && params.sectorCode) {
      filteredAssets = assetRows.filter((a) => secMap.get(a.sectorId || '')?.code === params.sectorCode);
    } else if (params.universe === 'CUSTOM' && params.customSymbols?.length) {
      const set = new Set(params.customSymbols.map((s) => s.toUpperCase()));
      filteredAssets = assetRows.filter((a) => set.has(a.symbol));
    }

    const pythonAssets = filteredAssets.map((a) => {
      const meta = metaMap.get(a.id);
      const histIdx = (meta?.extra as { historicalIndices?: Array<{ index: string; from: string; to: string | null }> } | null)
        ?.historicalIndices ?? [];
      return {
        symbol: a.symbol,
        sector: secMap.get(a.sectorId || '')?.nameId ?? 'Lainnya',
        listingDate: a.listingDate,
        delistingDate: a.delistingDate,
        indicesMembership: a.indicesMembership ?? [],
        historicalIndices: histIdx,
        fundamentalsHistory: fundamentalsHistoryByAsset.get(a.id) ?? [],
        dividends: divByAsset.get(a.id) ?? [],
        prices: pricesByAsset.get(a.id) ?? [],
      };
    });

    const [ihsg] = await db.select().from(marketIndices).where(eq(marketIndices.symbol, '^JKSE')).limit(1);
    const benchRows = ihsg
      ? await db.select().from(indexPrices).where(eq(indexPrices.indexId, ihsg.id)).orderBy(asc(indexPrices.priceDate))
      : [];

    const result = await executePythonBacktest({
      ...params,
      assets: pythonAssets,
      benchmarkPrices: benchRows.map((b) => ({ date: b.priceDate, close: Number(b.close) })),
    });

    let persistedId: string | null = null;
    if (req.dbUser) {
      const m = result.metrics as Record<string, number>;
      const [run] = await db
        .insert(backtestRuns)
        .values({
          userId: req.dbUser.id,
          name: params.name,
          strategyType: params.strategyType,
          universe: params.universe,
          startDate: params.startDate,
          endDate: params.endDate,
          initialCapital: params.initialCapital.toFixed(2),
          engineVersion: String(result.engineVersion || 'py-quant-1.0.0'),
          parameters: params,
          dataReferences: { benchmark: '^JKSE', assetCount: pythonAssets.length },
          status: 'COMPLETED',
        })
        .returning();

      persistedId = run.id;

      await db.insert(backtestMetrics).values({
        runId: run.id,
        totalReturnPct: m.totalReturnPct.toFixed(4),
        cagrPct: m.cagrPct.toFixed(4),
        annualReturnPct: m.annualReturnPct.toFixed(4),
        benchmarkReturnPct: m.benchmarkReturnPct.toFixed(4),
        excessReturnPct: m.excessReturnPct.toFixed(4),
        volatilityPct: m.volatilityPct.toFixed(4),
        sharpeRatio: m.sharpeRatio.toFixed(4),
        sortinoRatio: m.sortinoRatio.toFixed(4),
        maxDrawdownPct: m.maxDrawdownPct.toFixed(4),
        calmarRatio: m.calmarRatio.toFixed(4),
        winRatePct: m.winRatePct.toFixed(4),
        profitFactor: m.profitFactor.toFixed(4),
        numTrades: Math.round(m.numTrades),
        turnoverPct: m.turnoverPct.toFixed(4),
        extendedAnalytics: {
          monthlyReturns: result.monthlyReturns,
          annualReturns: result.annualReturns,
          rollingMetrics: result.rollingMetrics,
          sectorContribution: result.sectorContribution,
          walkForward: result.walkForward,
          monteCarlo: result.monteCarlo,
        },
      });

      const curve = (result.equityCurve as Array<{ date: string; portfolioValue: number; benchmarkValue: number; drawdownPct: number }>) ?? [];
      if (curve.length) {
        await db.insert(backtestEquityCurves).values(
          curve.map((c) => ({
            runId: run.id,
            curveDate: c.date,
            portfolioValue: c.portfolioValue.toFixed(2),
            benchmarkValue: c.benchmarkValue.toFixed(2),
            drawdownPct: c.drawdownPct.toFixed(4),
          }))
        );
      }

      const tradesList = (result.trades as Array<{ date: string; symbol: string; side: string; units: number; price: number; fee: number; pnl: number | null }>) ?? [];
      if (tradesList.length) {
        await db.insert(backtestTrades).values(
          tradesList.slice(0, 500).map((t) => ({
            runId: run.id,
            tradeDate: t.date,
            symbol: t.symbol,
            side: t.side,
            units: t.units.toFixed(4),
            price: t.price.toFixed(4),
            fee: t.fee.toFixed(4),
            pnl: t.pnl !== null && t.pnl !== undefined ? t.pnl.toFixed(4) : null,
          }))
        );
      }

      const posList = (result.finalPositions as Array<{ symbol: string; units: number; marketValue: number; weightPct: number }>) ?? [];
      if (posList.length) {
        await db.insert(backtestPositions).values(
          posList.map((p) => ({
            runId: run.id,
            symbol: p.symbol,
            units: p.units.toFixed(4),
            marketValue: p.marketValue.toFixed(2),
            weightPct: p.weightPct.toFixed(4),
          }))
        );
      }

      const logsList = (result.logs as Array<{ level: string; message: string }>) ?? [];
      if (logsList.length) {
        await db.insert(backtestLogs).values(
          logsList.map((l) => ({ runId: run.id, logLevel: l.level, message: l.message }))
        );
      }
    }

    res.json({
      id: persistedId ?? `preview-${Date.now()}`,
      persisted: Boolean(persistedId),
      name: params.name,
      strategyType: params.strategyType,
      universe: params.universe,
      startDate: params.startDate,
      endDate: params.endDate,
      initialCapital: params.initialCapital,
      parameters: params,
      ...result,
    });
  } catch (error) {
    console.error('Error in POST /api/backtest/run:', error);
    res.status(500).json({
      error: 'BACKTEST_ERROR',
      message: error instanceof Error ? error.message : 'Gagal menjalankan mesin backtesting Python.',
    });
  }
});

quantRouter.get('/backtests', requireAuth, async (req: AuthRequest, res) => {
  try {
    const runs = await db
      .select()
      .from(backtestRuns)
      .where(eq(backtestRuns.userId, req.dbUser!.id))
      .orderBy(desc(backtestRuns.createdAt));

    const metrics = await db.select().from(backtestMetrics);
    const metricMap = new Map(metrics.map((m) => [m.runId, m]));

    res.json({
      runs: runs.map((r) => ({
        ...r,
        initialCapital: Number(r.initialCapital),
        metrics: metricMap.get(r.id) ?? null,
      })),
    });
  } catch (error) {
    console.error('Error in GET /api/backtests:', error);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Gagal memuat riwayat backtest.' });
  }
});

quantRouter.get('/backtests/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const [run] = await db
      .select()
      .from(backtestRuns)
      .where(and(eq(backtestRuns.id, req.params.id), eq(backtestRuns.userId, req.dbUser!.id)))
      .limit(1);

    if (!run) {
      return res.status(404).json({ error: 'NOT_FOUND', message: 'Hasil backtest tidak ditemukan.' });
    }

    const [metric] = await db.select().from(backtestMetrics).where(eq(backtestMetrics.runId, run.id)).limit(1);
    const curve = await db
      .select()
      .from(backtestEquityCurves)
      .where(eq(backtestEquityCurves.runId, run.id))
      .orderBy(asc(backtestEquityCurves.curveDate));
    const trades = await db.select().from(backtestTrades).where(eq(backtestTrades.runId, run.id));
    const positions = await db.select().from(backtestPositions).where(eq(backtestPositions.runId, run.id));
    const logs = await db.select().from(backtestLogs).where(eq(backtestLogs.runId, run.id));

    const ext = (metric?.extendedAnalytics ?? {}) as Record<string, unknown>;

    res.json({
      id: run.id,
      persisted: true,
      name: run.name,
      strategyType: run.strategyType,
      universe: run.universe,
      startDate: run.startDate,
      endDate: run.endDate,
      initialCapital: Number(run.initialCapital),
      engineVersion: run.engineVersion,
      parameters: run.parameters,
      metrics: metric
        ? {
            totalReturnPct: Number(metric.totalReturnPct),
            cagrPct: Number(metric.cagrPct),
            annualReturnPct: Number(metric.annualReturnPct),
            benchmarkReturnPct: Number(metric.benchmarkReturnPct),
            excessReturnPct: Number(metric.excessReturnPct),
            volatilityPct: Number(metric.volatilityPct),
            sharpeRatio: Number(metric.sharpeRatio),
            sortinoRatio: Number(metric.sortinoRatio),
            maxDrawdownPct: Number(metric.maxDrawdownPct),
            calmarRatio: Number(metric.calmarRatio),
            winRatePct: Number(metric.winRatePct),
            profitFactor: Number(metric.profitFactor),
            numTrades: metric.numTrades,
            turnoverPct: Number(metric.turnoverPct),
          }
        : null,
      equityCurve: curve.map((c) => ({
        date: c.curveDate,
        portfolioValue: Number(c.portfolioValue),
        benchmarkValue: Number(c.benchmarkValue),
        drawdownPct: Number(c.drawdownPct),
      })),
      trades: trades.map((t) => ({
        date: t.tradeDate,
        symbol: t.symbol,
        side: t.side,
        units: Number(t.units),
        price: Number(t.price),
        fee: Number(t.fee),
        pnl: t.pnl ? Number(t.pnl) : null,
      })),
      finalPositions: positions.map((p) => ({
        symbol: p.symbol,
        units: Number(p.units),
        marketValue: Number(p.marketValue),
        weightPct: Number(p.weightPct),
      })),
      logs: logs.map((l) => ({ level: l.logLevel, message: l.message })),
      monthlyReturns: ext.monthlyReturns ?? [],
      annualReturns: ext.annualReturns ?? [],
      rollingMetrics: ext.rollingMetrics ?? [],
      sectorContribution: ext.sectorContribution ?? [],
      walkForward: ext.walkForward ?? null,
      monteCarlo: ext.monteCarlo ?? null,
      disclaimer:
        'Simulasi historis berbasis data masa lalu bukan jaminan kinerja masa depan. Hasil sudah memperhitungkan biaya transaksi BEI.',
    });
  } catch (error) {
    console.error('Error in GET /api/backtests/:id:', error);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Gagal memuat detail backtest.' });
  }
});

// Optional Server-Side Gemini AI Research Narrative
const narrativeSchema = z.object({
  reportType: z.enum([
    'DAILY_COMMENTARY',
    'PORTFOLIO_REVIEW',
    'STOCK_RESEARCH',
    'MONTHLY_REPORT',
    'QUARTERLY_REVIEW',
  ]),
  symbol: z.string().optional(),
  userAssumptions: z.string().max(500).optional(),
  contextSnapshot: z.record(z.string(), z.unknown()),
});

quantRouter.post('/ai/narrative', optionalAuth, async (req: AuthRequest, res) => {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return res.status(503).json({
      error: 'AI_NOT_CONFIGURED',
      message: 'Kunci API Gemini belum dikonfigurasi. Tambahkan GEMINI_API_KEY di panel Settings > Secrets untuk mengaktifkan asisten narasi riset.',
    });
  }

  const parsed = narrativeSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Parameter analisis AI tidak valid.' });
  }

  try {
    await ensureMarketMasterSeeded();
    const { latestDate } = await getLatestPricesMap();

    const systemInstruction = `Anda adalah Analis Riset & Strategis Keuangan Institusional Pasar Modal Indonesia (BEI/IDX) pada WealthTerminal.
ATURAN KETAT:
1. DILARANG KERAS mengarang angka, harga saham, laporan keuangan, pendapatan pribadi, utang eksternal, atau peristiwa pasar yang tidak ada dalam payload DATA TERVERIFIKASI. Jika suatu data tidak tersedia di payload, nyatakan secara eksplisit bahwa data tersebut belum tersedia.
2. Gunakan Bahasa Indonesia profesional dengan terminologi keuangan Indonesia & Inggris yang akurat, jelas, dan mudah dipahami investor serius.
3. Jangan pernah menyajikan analisis sebagai nasihat investasi yang menjamin keuntungan atau layanan berizin OJK.
4. Selalu susun jawaban persis dalam 9 bagian terstruktur (A–I) berikut:
   ### A. Ringkasan Eksekutif (Executive Summary)
   ### B. Gambaran Kondisi Keuangan (Financial Situation Overview)
   ### C. Metrik & Indikator Utama (Key Metrics & Indicators)
   ### D. Analisis Kinerja Historis (Historical Performance Analysis)
   ### E. Evaluasi Risiko (Risk Assessment)
   ### F. Temuan Kunci (Key Findings)
   ### G. Analisis Skenario (Scenario Analysis)
   ### H. Pertimbangan & Langkah Evaluasi Terukur (Recommended Considerations)
   (Untuk setiap poin pertimbangan di Bagian H, cantumkan secara ringkas: Dasar Bukti, Rasional, Manfaat Potensial, Risiko, Asumsi, serta Tingkat Ketidakpastian.)
   ### I. Asumsi, Keterbatasan Data & Disclaimer (Assumptions & Limitations)`;

    const prompt = `Buat laporan jenis: ${parsed.data.reportType}${parsed.data.symbol ? ` untuk emiten ${parsed.data.symbol}` : ''}.
Tanggal referensi data terbaru di database: ${latestDate ?? 'tidak tersedia'}.
Mata uang pelaporan standar: IDR.
Asumsi pengguna: ${parsed.data.userAssumptions || 'Tidak ada asumsi tambahan yang ditentukan pengguna.'}
Data Terverifikasi & Metrik Terkalkulasi (JSON):
${JSON.stringify(parsed.data.contextSnapshot, null, 2)}`;

    const result = await runGeminiTextWithFallback({
      apiKey,
      systemInstruction,
      prompt,
    });

    res.json({
      reportType: parsed.data.reportType,
      generatedAt: new Date().toISOString(),
      model: result.model,
      narrative: result.text,
    });
  } catch (error: unknown) {
    console.error('Gemini API error:', error);
    const mapped = formatGeminiErrorForUser(error);
    res.status(mapped.status).json({
      error: mapped.code,
      message: mapped.message,
    });
  }
});

// Daily Intelligence Brief (Gemini 4 Hydrogen + Google Search Grounding)
const DAILY_BRIEF_CACHE_TTL_MS = 60 * 60 * 1000;
const cachedDailyBriefs = new Map<string, { expiresAt: number; payload: DailyBriefPayload }>();
const inFlightDailyBriefs = new Map<string, Promise<DailyBriefPayload>>();

export function clearDailyBriefCacheForTest() {
  cachedDailyBriefs.clear();
  inFlightDailyBriefs.clear();
}

export function getConfiguredGeminiApiKey(): string | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return apiKey;
}

async function loadDailyBriefMarketContext(skipSyncWait = false): Promise<DailyBriefMarketContext> {
  if (skipSyncWait) {
    await ensureMarketMasterSeeded();
  } else {
    await ensureLivePricesFresh();
  }
  const { prices, latestDate } = await getLatestPricesMap();

  const idxRows = await db.select().from(marketIndices);
  const getIdxPerf = async (symbol: string) => {
    const idx = idxRows.find((r) => r.symbol === symbol);
    if (!idx) return null;
    const bars = await db
      .select()
      .from(indexPrices)
      .where(eq(indexPrices.indexId, idx.id))
      .orderBy(desc(indexPrices.priceDate))
      .limit(2);
    if (!bars.length) return null;
    const close = Number(bars[0].close);
    const prevClose = Number((bars[1] ?? bars[0]).close);
    const changePct = prevClose > 0 ? ((close - prevClose) / prevClose) * 100 : 0;
    return { close, changePct };
  };

  const [ihsg, lq45] = await Promise.all([getIdxPerf('^JKSE'), getIdxPerf('^JKLQ45')]);

  const [latestFx] = await db
    .select()
    .from(fxRates)
    .where(eq(fxRates.baseCurrency, 'USD'))
    .orderBy(desc(fxRates.rateDate))
    .limit(1);

  const allAssets = await db.select().from(assets);
  const sectorRows = await db.select().from(sectors);
  const secMap = new Map(sectorRows.map((s) => [s.id, s.nameId]));

  const movers = allAssets
    .map((a) => {
      const p = prices[a.symbol];
      if (!p) return null;
      const changePct = p.prevClose > 0 ? ((p.close - p.prevClose) / p.prevClose) * 100 : 0;
      return {
        symbol: a.symbol,
        name: a.name,
        sector: a.sectorId ? secMap.get(a.sectorId) ?? 'Lainnya' : 'Lainnya',
        changePct,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  return {
    latestDate,
    ihsg,
    lq45,
    usdIdr: latestFx ? { rate: Number(latestFx.rate), date: latestFx.rateDate } : null,
    topGainers: [...movers].sort((a, b) => b.changePct - a.changePct).slice(0, 3),
    topLosers: [...movers].sort((a, b) => a.changePct - b.changePct).slice(0, 3),
  };
}

export interface GeminiContentResponseLike {
  text?: string;
  candidates?: Array<{ groundingMetadata?: unknown }>;
}

async function fetchLiveIndonesianMacroNews(): Promise<MacroNewsHeadline[]> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4_000);
    const rssUrl =
      'https://news.google.com/rss/search?q=ekonomi+indonesia+OR+IHSG+OR+%22Bank+Indonesia%22+OR+Rupiah&hl=id&gl=ID&ceid=ID:id';
    const resp = await fetch(rssUrl, {
      signal: controller.signal,
      headers: { 'User-Agent': 'WealthTerminal/1.0' },
    });
    clearTimeout(timer);
    if (!resp.ok) return [];
    const xml = await resp.text();
    return parseRssNewsItems(xml, 5);
  } catch {
    return [];
  }
}

function sleepWithJitter(baseMs: number): Promise<void> {
  const jitter = Math.floor(Math.random() * Math.min(250, Math.max(50, baseMs * 0.25)));
  return new Promise((resolve) => setTimeout(resolve, baseMs + jitter));
}

function extractErrorStatus(err: unknown): number | null {
  if (err && typeof err === 'object') {
    const rec = err as { status?: unknown; code?: unknown };
    if (typeof rec.status === 'number') return rec.status;
    if (typeof rec.code === 'number') return rec.code;
  }
  return null;
}

function isTransientOrToolError(err: unknown): boolean {
  const status = extractErrorStatus(err);
  if (status !== null && [408, 429, 500, 502, 503, 504].includes(status)) {
    return true;
  }
  const msg = err instanceof Error ? err.message : String(err ?? '');
  const lower = msg.toLowerCase();
  return (
    msg.includes('408') ||
    msg.includes('429') ||
    msg.includes('500') ||
    msg.includes('502') ||
    msg.includes('503') ||
    msg.includes('504') ||
    lower.includes('deadline_exceeded') ||
    lower.includes('deadline expired') ||
    lower.includes('resource_exhausted') ||
    lower.includes('unavailable') ||
    lower.includes('high demand') ||
    lower.includes('quota') ||
    lower.includes('search') ||
    lower.includes('timeout') ||
    lower.includes('timed out') ||
    lower.includes('abort') ||
    lower.includes('econnreset') ||
    lower.includes('etimedout') ||
    lower.includes('fetch failed')
  );
}

function formatGeminiErrorForUser(err: unknown): { status: number; code: string; message: string } {
  const httpStatus = extractErrorStatus(err);
  const raw = err instanceof Error ? err.message : String(err ?? '');
  const lower = raw.toLowerCase();
  if (httpStatus === 429 || raw.includes('429') || lower.includes('resource_exhausted') || lower.includes('quota')) {
    return {
      status: 429,
      code: 'AI_RATE_LIMITED',
      message: 'Batas permintaan layanan Gemini AI sementara tercapai. Silakan coba muat ulang beberapa saat lagi.',
    };
  }
  if (
    httpStatus === 504 ||
    httpStatus === 408 ||
    raw.includes('504') ||
    raw.includes('408') ||
    lower.includes('deadline_exceeded') ||
    lower.includes('deadline expired') ||
    lower.includes('timeout') ||
    lower.includes('timed out') ||
    lower.includes('abort')
  ) {
    return {
      status: 504,
      code: 'AI_DEADLINE_EXCEEDED',
      message: 'Permintaan ke layanan Gemini AI melebihi batas waktu. Silakan klik Coba Lagi beberapa detik lagi.',
    };
  }
  if (httpStatus === 503 || raw.includes('503') || lower.includes('unavailable') || lower.includes('high demand')) {
    return {
      status: 503,
      code: 'AI_TEMPORARILY_UNAVAILABLE',
      message: 'Server layanan Gemini AI sedang padat sementara. Silakan klik Coba Lagi beberapa detik lagi.',
    };
  }
  return {
    status: 502,
    code: 'AI_PROVIDER_ERROR',
    message: 'Gagal menghubungi layanan Gemini AI saat ini. Silakan coba kembali sebentar lagi.',
  };
}

export async function generateDailyBriefWithDeps(
  ctx: DailyBriefMarketContext,
  options: {
    apiKey: string;
    focusHorizon?: string;
    generateContentFn?: (params: {
      model: string;
      contents: string;
      config: {
        systemInstruction: string;
        tools?: Array<{ googleSearch: Record<string, never> }>;
        thinkingConfig?: { thinkingLevel: ThinkingLevel };
      };
    }) => Promise<GeminiContentResponseLike>;
  }
): Promise<DailyBriefPayload> {
  const todayWib = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const liveNews =
    ctx.liveNews && ctx.liveNews.length > 0 ? ctx.liveNews : await fetchLiveIndonesianMacroNews();

  const { systemInstruction, prompt } = buildDailyBriefPrompt(
    { ...ctx, liveNews, focusHorizon: options.focusHorizon },
    todayWib
  );

  const runGemini = async (
    modelName: string,
    withSearchTool: boolean,
    timeoutMs: number
  ): Promise<GeminiContentResponseLike> => {
    const config: {
      systemInstruction: string;
      tools?: Array<{ googleSearch: Record<string, never> }>;
      thinkingConfig?: { thinkingLevel: ThinkingLevel };
    } = {
      systemInstruction,
      thinkingConfig: {
        thinkingLevel:
          modelName === 'gemini-4-hydrogen' ? ThinkingLevel.LOW : ThinkingLevel.MINIMAL,
      },
    };
    if (withSearchTool) {
      config.tools = [{ googleSearch: {} }];
    }

    if (options.generateContentFn) {
      return options.generateContentFn({
        model: modelName,
        contents: prompt,
        config,
      });
    }

    const ai = new GoogleGenAI({
      apiKey: options.apiKey,
      httpOptions: {
        timeout: timeoutMs,
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    return ai.models.generateContent({
      model: modelName,
      contents: prompt,
      config,
    });
  };

  const waitIfLive = async (ms: number) => {
    if (!options.generateContentFn) {
      await sleepWithJitter(ms);
    }
  };

  let usedModel = 'gemini-4-hydrogen';
  let response: GeminiContentResponseLike;

  try {
    response = await runGemini('gemini-4-hydrogen', true, 22_000);
  } catch (err1: unknown) {
    if (!isTransientOrToolError(err1)) throw err1;
    await waitIfLive(350);
    try {
      response = await runGemini('gemini-4-hydrogen', false, 24_000);
    } catch (err2: unknown) {
      if (!isTransientOrToolError(err2)) throw err2;
      await waitIfLive(650);
      usedModel = 'gemini-3.1-flash-lite';
      try {
        response = await runGemini('gemini-3.1-flash-lite', false, 32_000);
      } catch (err3: unknown) {
        if (!isTransientOrToolError(err3)) throw err3;
        await waitIfLive(1_000);
        response = await runGemini('gemini-3.1-flash-lite', false, 36_000);
      }
    }
  }

  const rawText = response.text?.trim() ?? '';
  if (!rawText) {
    throw new Error('Model Gemini tidak mengembalikan teks ringkasan.');
  }

  const parsed = parseDailyBriefMarkdown(rawText);
  const { sources, searchQueries } = extractGroundingSources(
    response.candidates?.[0]?.groundingMetadata,
    liveNews
  );

  return {
    ...parsed,
    generatedAt: new Date().toISOString(),
    model: usedModel,
    marketDate: ctx.latestDate,
    ihsgClose: ctx.ihsg?.close ?? null,
    ihsgChangePct: ctx.ihsg?.changePct ?? null,
    usdIdrRate: ctx.usdIdr?.rate ?? null,
    sources,
    searchQueries,
    cached: false,
  };
}

const dailyBriefRequestSchema = z.object({
  forceRefresh: z.boolean().optional().default(false),
  focusHorizon: z.string().max(240).optional(),
});

quantRouter.get('/ai/daily-brief', optionalAuth, async (_req: AuthRequest, res) => {
  try {
    const ctx = await loadDailyBriefMarketContext(true);
    const configured = Boolean(getConfiguredGeminiApiKey());
    const todayWib = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const cacheKey = `${todayWib}:${ctx.latestDate ?? ''}:default`;

    const cachedEntry = cachedDailyBriefs.get(cacheKey);
    const hasValidCache = Boolean(cachedEntry && cachedEntry.expiresAt > Date.now());

    res.json({
      configured,
      brief: hasValidCache ? { ...cachedEntry!.payload, cached: true } : null,
      marketSnapshot: {
        latestDate: ctx.latestDate,
        ihsg: ctx.ihsg,
        lq45: ctx.lq45,
        usdIdr: ctx.usdIdr,
      },
    });
  } catch (error) {
    console.error('Error in GET /api/ai/daily-brief:', error);
    res.status(500).json({
      error: 'INTERNAL_ERROR',
      message: 'Gagal memeriksa status Daily Intelligence Brief.',
    });
  }
});

quantRouter.post('/ai/daily-brief', optionalAuth, async (req: AuthRequest, res) => {
  const apiKey = getConfiguredGeminiApiKey();
  if (!apiKey) {
    return res.status(503).json({
      error: 'AI_NOT_CONFIGURED',
      message:
        'Kunci API Gemini belum dikonfigurasi. Aktifkan GEMINI_API_KEY di panel Settings > Secrets untuk membuat Daily Intelligence Brief.',
    });
  }

  const parsedBody = dailyBriefRequestSchema.safeParse(req.body ?? {});
  if (!parsedBody.success) {
    return res.status(400).json({
      error: 'VALIDATION_ERROR',
      message: 'Parameter permintaan Daily Intelligence Brief tidak valid.',
    });
  }

  const { forceRefresh, focusHorizon } = parsedBody.data;
  const trimmedFocus = focusHorizon?.trim() || '';

  try {
    const [ctx, liveNews] = await Promise.all([
      loadDailyBriefMarketContext(true),
      fetchLiveIndonesianMacroNews(),
    ]);
    const todayWib = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const cacheKey = `${todayWib}:${ctx.latestDate ?? ''}:${trimmedFocus || 'default'}`;

    const cachedEntry = cachedDailyBriefs.get(cacheKey);
    if (!forceRefresh && cachedEntry && cachedEntry.expiresAt > Date.now()) {
      return res.json({ ...cachedEntry.payload, cached: true });
    }

    let pending = !forceRefresh ? inFlightDailyBriefs.get(cacheKey) : undefined;
    if (!pending) {
      pending = generateDailyBriefWithDeps(
        { ...ctx, liveNews },
        {
          apiKey,
          focusHorizon: trimmedFocus || undefined,
        }
      ).finally(() => {
        if (inFlightDailyBriefs.get(cacheKey) === pending) {
          inFlightDailyBriefs.delete(cacheKey);
        }
      });
      inFlightDailyBriefs.set(cacheKey, pending);
    }

    const payload = await pending;
    cachedDailyBriefs.set(cacheKey, {
      expiresAt: Date.now() + DAILY_BRIEF_CACHE_TTL_MS,
      payload,
    });

    res.json(payload);
  } catch (error: unknown) {
    console.error('Gemini Daily Brief API error:', error);
    const mapped = formatGeminiErrorForUser(error);
    res.status(mapped.status).json({
      error: mapped.code,
      message: mapped.message,
    });
  }
});

export async function warmDailyBriefCache(): Promise<void> {
  const apiKey = getConfiguredGeminiApiKey();
  if (!apiKey) return;

  const [ctx, liveNews] = await Promise.all([
    loadDailyBriefMarketContext(true),
    fetchLiveIndonesianMacroNews(),
  ]);
  const todayWib = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const cacheKey = `${todayWib}:${ctx.latestDate ?? ''}:default`;

  const existing = cachedDailyBriefs.get(cacheKey);
  if (existing && existing.expiresAt > Date.now()) return;

  let pending = inFlightDailyBriefs.get(cacheKey);
  if (!pending) {
    pending = generateDailyBriefWithDeps({ ...ctx, liveNews }, { apiKey }).finally(() => {
      if (inFlightDailyBriefs.get(cacheKey) === pending) {
        inFlightDailyBriefs.delete(cacheKey);
      }
    });
    inFlightDailyBriefs.set(cacheKey, pending);
  }

  const payload = await pending;
  cachedDailyBriefs.set(cacheKey, {
    expiresAt: Date.now() + DAILY_BRIEF_CACHE_TTL_MS,
    payload,
  });
}

// Helper: Load verified PostgreSQL stock snapshot for grounded AI Multi-Perspective & Copilot
async function loadVerifiedStockSnapshotForAI(rawSymbol: string) {
  await ensureMarketMasterSeeded();
  const symbol = rawSymbol.toUpperCase().replace(/\.JK$/i, '').trim();
  const [asset] = await db.select().from(assets).where(eq(assets.symbol, symbol)).limit(1);
  if (!asset) return null;

  const { prices, latestDate } = await getLatestPricesMap();
  const livePrice = prices[asset.symbol];

  const [sector] = asset.sectorId
    ? await db.select().from(sectors).where(eq(sectors.id, asset.sectorId)).limit(1)
    : [null];
  const [profile] = await db
    .select()
    .from(companyProfiles)
    .where(eq(companyProfiles.assetId, asset.id))
    .limit(1);
  const [stat] = await db
    .select()
    .from(marketStatistics)
    .where(eq(marketStatistics.assetId, asset.id))
    .orderBy(desc(marketStatistics.statDate))
    .limit(1);

  const periods = await db.select().from(financialPeriods).orderBy(desc(financialPeriods.fiscalYear));
  const latestPeriod = periods[0];
  const [rat] = latestPeriod
    ? await db
        .select()
        .from(financialRatios)
        .where(and(eq(financialRatios.assetId, asset.id), eq(financialRatios.periodId, latestPeriod.id)))
        .limit(1)
    : [null];

  const divRows = await db
    .select()
    .from(dividends)
    .where(eq(dividends.assetId, asset.id))
    .orderBy(desc(dividends.fiscalYear))
    .limit(4);

  const holderRows = await db
    .select()
    .from(shareholders)
    .where(eq(shareholders.assetId, asset.id));

  const close = livePrice?.close ?? 0;
  const prevClose = livePrice?.prevClose ?? close;
  const changePct = prevClose > 0 ? Number((((close - prevClose) / prevClose) * 100).toFixed(2)) : 0;
  const shares = asset.sharesOutstanding ? Number(asset.sharesOutstanding) : null;
  const marketCap = close > 0 && shares ? close * shares : stat?.marketCap ? Number(stat.marketCap) : null;
  const eps = rat?.eps ? Number(rat.eps) : null;
  const bvps = rat?.bvps ? Number(rat.bvps) : null;
  const livePer = eps && eps > 0 && close > 0 ? Number((close / eps).toFixed(2)) : rat?.per ? Number(rat.per) : null;
  const livePbv = bvps && bvps > 0 && close > 0 ? Number((close / bvps).toFixed(2)) : rat?.pbv ? Number(rat.pbv) : null;

  const latestDivYear = divRows[0]?.fiscalYear ?? null;
  const latestYearDps =
    latestDivYear !== null
      ? divRows.filter((d) => d.fiscalYear === latestDivYear).reduce((sum, d) => sum + Number(d.dps), 0)
      : null;
  const liveDivYieldPct =
    latestYearDps && latestYearDps > 0 && close > 0
      ? Number(((latestYearDps / close) * 100).toFixed(2))
      : rat?.dividendYieldPct
        ? Number(rat.dividendYieldPct)
        : null;

  return {
    latestMarketDate: latestDate,
    symbol: asset.symbol,
    name: asset.name,
    sector: sector?.nameId ?? 'Lainnya',
    board: asset.board,
    isSyariah: asset.isSyariah,
    indices: asset.indicesMembership ?? [],
    price: {
      closeIDR: close,
      change1DPct: changePct,
      volumeShares: livePrice?.volume ?? 0,
      tradingValueIDR: Math.round(close * (livePrice?.volume ?? 0)),
      high52w: stat?.high52w ? Number(stat.high52w) : null,
      low52w: stat?.low52w ? Number(stat.low52w) : null,
      beta1y: stat?.beta1y ? Number(stat.beta1y) : null,
      marketCapIDR: marketCap,
    },
    fundamentals: rat
      ? {
          fiscalYear: latestPeriod?.fiscalYear ?? null,
          per: livePer,
          pbv: livePbv,
          evEbitda: rat.evEbitda ? Number(rat.evEbitda) : null,
          roePct: rat.roePct ? Number(rat.roePct) : null,
          roaPct: rat.roaPct ? Number(rat.roaPct) : null,
          roicPct: rat.roicPct ? Number(rat.roicPct) : null,
          der: rat.der ? Number(rat.der) : null,
          currentRatio: rat.currentRatio ? Number(rat.currentRatio) : null,
          grossMarginPct: rat.grossMarginPct ? Number(rat.grossMarginPct) : null,
          operatingMarginPct: rat.operatingMarginPct ? Number(rat.operatingMarginPct) : null,
          netMarginPct: rat.netMarginPct ? Number(rat.netMarginPct) : null,
          revenueGrowthPct: rat.revenueGrowthPct ? Number(rat.revenueGrowthPct) : null,
          netIncomeGrowthPct: rat.netIncomeGrowthPct ? Number(rat.netIncomeGrowthPct) : null,
          eps,
          bvps,
          freeCashFlowIDR: rat.freeCashFlow ? Number(rat.freeCashFlow) : null,
          dividendYieldPct: liveDivYieldPct,
          payoutRatioPct: rat.payoutRatioPct ? Number(rat.payoutRatioPct) : null,
        }
      : null,
    dividendsRecent: divRows.map((d) => ({
      fiscalYear: d.fiscalYear,
      type: d.dividendType,
      dpsIDR: Number(d.dps),
      exDate: d.exDate,
    })),
    shareholdersTop: holderRows.slice(0, 5).map((h) => ({
      name: h.holderName,
      type: h.holderType,
      ownershipPct: Number(h.ownershipPct),
      asOfDate: h.asOfDate,
    })),
    profileSummary: profile?.overview ?? null,
    competitiveLandscape: profile?.competitiveLandscape ?? null,
  };
}

async function runGeminiTextWithFallback(params: {
  apiKey: string;
  systemInstruction: string;
  prompt: string;
}): Promise<{ text: string; model: string }> {
  const execute = async (modelName: string, timeoutMs: number) => {
    const ai = new GoogleGenAI({
      apiKey: params.apiKey,
      httpOptions: {
        timeout: timeoutMs,
        headers: { 'User-Agent': 'aistudio-build' },
      },
    });
    return ai.models.generateContent({
      model: modelName,
      contents: params.prompt,
      config: {
        systemInstruction: params.systemInstruction,
        thinkingConfig: {
          thinkingLevel:
            modelName === 'gemini-4-hydrogen' ? ThinkingLevel.LOW : ThinkingLevel.MINIMAL,
        },
      },
    });
  };

  let usedModel = 'gemini-4-hydrogen';
  let response;
  try {
    response = await execute('gemini-4-hydrogen', 28_000);
  } catch (err1: unknown) {
    if (!isTransientOrToolError(err1)) throw err1;
    await sleepWithJitter(450);
    usedModel = 'gemini-3.1-flash-lite';
    try {
      response = await execute('gemini-3.1-flash-lite', 32_000);
    } catch (err2: unknown) {
      if (!isTransientOrToolError(err2)) throw err2;
      await sleepWithJitter(900);
      response = await execute('gemini-3.1-flash-lite', 36_000);
    }
  }

  return {
    text: response.text?.trim() || 'Tidak ada output analisis yang dihasilkan.',
    model: usedModel,
  };
}

const multiPerspectiveSchema = z.object({
  symbol: z.string().min(2).max(12),
  userFocus: z.string().max(400).optional(),
  portfolioSummary: z.record(z.string(), z.unknown()).optional(),
});

quantRouter.post('/ai/multi-perspective', optionalAuth, async (req: AuthRequest, res) => {
  const apiKey = getConfiguredGeminiApiKey();
  if (!apiKey) {
    return res.status(503).json({
      error: 'AI_NOT_CONFIGURED',
      message: 'Kunci API Gemini belum dikonfigurasi. Tambahkan GEMINI_API_KEY di Settings > Secrets untuk menjalankan Riset Multi-Perspektif.',
    });
  }

  const parsed = multiPerspectiveSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Parameter simbol emiten tidak valid.' });
  }

  try {
    const snapshot = await loadVerifiedStockSnapshotForAI(parsed.data.symbol);
    if (!snapshot) {
      return res.status(404).json({ error: 'NOT_FOUND', message: `Emiten ${parsed.data.symbol} tidak ditemukan.` });
    }

    const systemInstruction = `Anda adalah Komite Riset Institusional WealthTerminal (alur kerja sekuensial 6 perspektif + tantangan adversarial).
ATURAN KETAT:
1. JANGAN PERNAH mengarang angka, rasio, berita, atau target harga yang tidak berasal langsung dari payload DATA TERVERIFIKASI PostgreSQL. Jika suatu angka null/kosong, tulis secara eksplisit "belum tersedia di database".
2. Bersikap skeptis, objektif, dan berimbang; jangan berikan opini bullish membabi buta. Jangan menyajikan ini sebagai saran beli/jual berizin OJK.
3. Susun output dalam Bahasa Indonesia profesional dengan istilah keuangan teknis-sederhana menggunakan PERSIS 9 heading Markdown berikut:
### 1. Lensa Fundamental (Fundamental Analysis)
### 2. Lensa Kualitas Bisnis & Parit Ekonomi (Business Quality & Moat)
### 3. Lensa Valuasi & Margin of Safety (Valuation)
### 4. Lensa Risiko & Kasus Pesimis (Bear Case & Downside Risk)
### 5. Lensa Makro & Dinamika Sektor (Macro & Sector Regime)
### 6. Lensa Tata Kelola & Struktur Kepemilikan (Governance & Ownership)
### 7. Sintesis Komite Riset (Lead Synthesis)
### 8. WHAT COULD MAKE THIS ANALYSIS WRONG? (Tantangan Adversarial & Sinyal Pembatalan)
### 9. Keterbatasan Data & Disclaimer
Di Bagian 8, wajib cantumkan minimal 3 skenario spesifik yang dapat mematahkan tesis utama serta indikator kuantitatif pemicu invalidasi.`;

    const prompt = `Jalankan analisis multi-perspektif berurutan untuk emiten ${snapshot.symbol} (${snapshot.name}).
Fokus tambahan pengguna: ${parsed.data.userFocus || 'Evaluasi menyeluruh kualitas, valuasi, dan risiko penurunan.'}
Konteks Portofolio Aktif (opsional): ${parsed.data.portfolioSummary ? JSON.stringify(parsed.data.portfolioSummary) : 'Tidak disertakan'}
DATA TERVERIFIKASI POSTGRESQL (JSON):
${JSON.stringify(snapshot, null, 2)}`;

    const result = await runGeminiTextWithFallback({ apiKey, systemInstruction, prompt });

    res.json({
      symbol: snapshot.symbol,
      workflow: 'SEQUENTIAL_6_LENS_PLUS_ADVERSARIAL',
      generatedAt: new Date().toISOString(),
      model: result.model,
      analysis: result.text,
      verifiedSnapshot: {
        closeIDR: snapshot.price.closeIDR,
        per: snapshot.fundamentals?.per ?? null,
        pbv: snapshot.fundamentals?.pbv ?? null,
        roePct: snapshot.fundamentals?.roePct ?? null,
        latestMarketDate: snapshot.latestMarketDate,
      },
    });
  } catch (error: unknown) {
    console.error('Gemini Multi-Perspective API error:', error);
    const mapped = formatGeminiErrorForUser(error);
    res.status(mapped.status).json({ error: mapped.code, message: mapped.message });
  }
});

const copilotSchema = z.object({
  question: z.string().min(3).max(600),
  symbol: z.string().max(12).optional(),
  portfolioContext: z.record(z.string(), z.unknown()).optional(),
});

quantRouter.post('/ai/copilot', optionalAuth, async (req: AuthRequest, res) => {
  const apiKey = getConfiguredGeminiApiKey();
  if (!apiKey) {
    return res.status(503).json({
      error: 'AI_NOT_CONFIGURED',
      message: 'Kunci API Gemini belum dikonfigurasi. Tambahkan GEMINI_API_KEY di Settings > Secrets untuk memakai Financial Copilot.',
    });
  }

  const parsed = copilotSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Pertanyaan harus antara 3–600 karakter.' });
  }

  try {
    const marketCtx = await loadDailyBriefMarketContext(true);
    const stockCtx = parsed.data.symbol?.trim()
      ? await loadVerifiedStockSnapshotForAI(parsed.data.symbol)
      : null;

    const systemInstruction = `Anda adalah Financial Copilot terverifikasi di WealthTerminal untuk investor pasar modal Indonesia (BEI).
ATURAN KETAT:
1. HANYA gunakan angka yang benar-benar ada dalam payload DATA TERVERIFIKASI (database pasar BEI & ringkasan portofolio pengguna). Jika pengguna menanyakan data yang tidak ada, katakan dengan jujur bahwa data belum tersedia.
2. Dilarang mengarang harga, katalis fiktif, atau memberikan janji imbal hasil.
3. Jawab padat, presisi, menggunakan Bahasa Indonesia mix istilah Inggris sederhana, dengan PERSIS 4 bagian:
### Kesimpulan Langsung
### Bukti Data & Perhitungan
### Asumsi & Risiko
### Keterbatasan Data`;

    const prompt = `Pertanyaan Investor: ${parsed.data.question}

Konteks Pasar BEI Terverifikasi:
${JSON.stringify(marketCtx, null, 2)}

Data Emiten Fokus (${parsed.data.symbol || 'Tidak ada'}):
${stockCtx ? JSON.stringify(stockCtx, null, 2) : 'Tidak ada emiten spesifik dipilih.'}

Ringkasan Portofolio Pengguna:
${parsed.data.portfolioContext ? JSON.stringify(parsed.data.portfolioContext, null, 2) : 'Tidak disertakan.'}`;

    const result = await runGeminiTextWithFallback({ apiKey, systemInstruction, prompt });

    res.json({
      answer: result.text,
      model: result.model,
      symbol: stockCtx?.symbol ?? null,
      generatedAt: new Date().toISOString(),
    });
  } catch (error: unknown) {
    console.error('Gemini Copilot API error:', error);
    const mapped = formatGeminiErrorForUser(error);
    res.status(mapped.status).json({ error: mapped.code, message: mapped.message });
  }
});

