import { Router } from 'express';
import { and, asc, count, desc, eq, gte, ilike, lte, or } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  assets,
  corporateActions,
  dataProviders,
  dividends,
  indexPrices,
  marketBars,
  marketDataImports,
  marketIndices,
  marketInstruments,
  marketPrices,
} from '../../db/schema.ts';
import { requireAuth, type AuthRequest } from '../../middleware/auth.ts';
import { DataValidationService } from '../../services/marketData/validation.ts';
import {
  IDXOfficialReferenceProvider,
  YahooFinanceIDXProvider,
} from '../../services/marketData/providers.ts';
import { ensureQuantInstrumentCatalog, normalizeQuantSymbol } from '../../services/quant/marketDataCatalog.ts';
import {
  CsvMarketDataError,
  parseMarketDataCsv,
} from '../../services/quant/marketDataCsv.ts';

export const quantMarketDataRouter = Router();

const pageQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(500).default(100),
  search: z.string().trim().max(80).optional(),
});

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}, 'Tanggal harus berupa tanggal kalender yang valid.');

const marketDataQuerySchema = z.object({
  symbol: z.string().trim().min(1).max(20),
  timeframe: z.enum(['1d']).default('1d'),
  startDate: dateSchema.optional(),
  endDate: dateSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(1000).default(250),
});

const importSchema = z.object({
  symbol: z.string().trim().min(1).max(20).regex(/^[A-Za-z0-9.^-]+$/),
  csv: z.string().min(1).max(1_900_000),
  fileName: z.string().trim().max(160).optional(),
});

const symbolQuerySchema = z.object({
  symbol: z.string().trim().min(1).max(20).optional(),
  startDate: dateSchema.optional(),
  endDate: dateSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(500).default(100),
});

function isValidDateRange(startDate?: string, endDate?: string): boolean {
  return !startDate || !endDate || startDate <= endDate;
}

async function findInstrument(symbol: string) {
  const normalized = normalizeQuantSymbol(symbol);
  const instruments = await ensureQuantInstrumentCatalog();
  return instruments.find(
    (instrument) =>
      instrument.baseTicker.toUpperCase() === normalized ||
      instrument.symbol.toUpperCase() === symbol.trim().toUpperCase()
  ) ?? null;
}

function toNormalizedBars(
  rows: Array<{
    symbol: string;
    priceDate: string;
    open: string | number;
    high: string | number;
    low: string | number;
    close: string | number;
    adjClose: string | number;
    volume: string | number;
    sourceProvider: string;
  }>
) {
  return rows.map((row) => {
    const close = Number(row.close);
    const volume = Number(row.volume);
    return {
      symbol: row.symbol,
      priceDate: row.priceDate,
      open: Number(row.open),
      high: Number(row.high),
      low: Number(row.low),
      close,
      adjClose: Number(row.adjClose),
      volume,
      tradingValue: close * volume,
      sourceProvider: row.sourceProvider,
    };
  });
}

quantMarketDataRouter.get('/instruments', requireAuth, async (req: AuthRequest, res) => {
  const parsed = pageQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    return res.status(400).json({
      error: 'VALIDATION_ERROR',
      message: 'Parameter daftar instrumen tidak valid.',
    });
  }

  try {
    const { page, pageSize, search } = parsed.data;
    const instruments = await ensureQuantInstrumentCatalog();
    const filtered = search
      ? instruments.filter((instrument) =>
          `${instrument.baseTicker} ${instrument.name} ${instrument.sectorName ?? ''}`
            .toLowerCase()
            .includes(search.toLowerCase())
        )
      : instruments;
    const offset = (page - 1) * pageSize;
    res.json({
      instruments: filtered.slice(offset, offset + pageSize),
      pagination: { page, pageSize, total: filtered.length, totalPages: Math.ceil(filtered.length / pageSize) },
    });
  } catch (error) {
    console.error('Error in GET /api/quant/instruments:', error);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Gagal memuat katalog instrumen kuantitatif.' });
  }
});

quantMarketDataRouter.get('/market-data', requireAuth, async (req: AuthRequest, res) => {
  const parsed = marketDataQuerySchema.safeParse(req.query);
  if (!parsed.success || !isValidDateRange(parsed.data?.startDate, parsed.data?.endDate)) {
    return res.status(400).json({
      error: 'VALIDATION_ERROR',
      message: 'Parameter histori market data tidak valid.',
    });
  }

  try {
    const { symbol, timeframe, startDate, endDate, page, pageSize } = parsed.data;
    const instrument = await findInstrument(symbol);
    if (!instrument) {
      return res.status(404).json({ error: 'INSTRUMENT_NOT_FOUND', message: 'Instrumen tidak ditemukan.' });
    }

    const offset = (page - 1) * pageSize;
    const predicates = [
      eq(marketBars.instrumentId, instrument.id),
      eq(marketBars.timeframe, timeframe),
      ...(startDate ? [gte(marketBars.barDate, startDate)] : []),
      ...(endDate ? [lte(marketBars.barDate, endDate)] : []),
    ];
    const quantRows = await db
      .select({
        date: marketBars.barDate,
        timestamp: marketBars.barTimestamp,
        open: marketBars.open,
        high: marketBars.high,
        low: marketBars.low,
        close: marketBars.close,
        adjClose: marketBars.adjClose,
        volume: marketBars.volume,
        source: marketBars.dataSource,
        quality: marketBars.dataQualityStatus,
      })
      .from(marketBars)
      .where(and(...predicates))
      .orderBy(asc(marketBars.barTimestamp))
      .limit(pageSize)
      .offset(offset);

    if (quantRows.length > 0) {
      const [totalRow] = await db
        .select({ value: count() })
        .from(marketBars)
        .where(and(...predicates));
      const total = totalRow?.value ?? 0;
      return res.json({
        symbol: instrument.symbol,
        timeframe,
        bars: quantRows.map((row) => ({
          ...row,
          open: Number(row.open),
          high: Number(row.high),
          low: Number(row.low),
          close: Number(row.close),
          adjClose: Number(row.adjClose),
          volume: Number(row.volume),
        })),
        pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) },
      });
    }

    // The existing market_prices table remains the authoritative provider-synced daily history.
    if (timeframe === '1d' && instrument.assetId) {
      const legacyPredicates = [
        eq(marketPrices.assetId, instrument.assetId),
        ...(startDate ? [gte(marketPrices.priceDate, startDate)] : []),
        ...(endDate ? [lte(marketPrices.priceDate, endDate)] : []),
      ];
      const legacyRows = await db
        .select({
          date: marketPrices.priceDate,
          open: marketPrices.open,
          high: marketPrices.high,
          low: marketPrices.low,
          close: marketPrices.close,
          adjClose: marketPrices.adjClose,
          volume: marketPrices.volume,
          source: marketPrices.sourceProvider,
        })
        .from(marketPrices)
        .where(and(...legacyPredicates))
        .orderBy(asc(marketPrices.priceDate))
        .limit(pageSize)
        .offset(offset);
      const [totalRow] = await db
        .select({ value: count() })
        .from(marketPrices)
        .where(and(...legacyPredicates));
      const total = totalRow?.value ?? 0;
      return res.json({
        symbol: instrument.symbol,
        timeframe,
        bars: legacyRows.map((row) => ({
          ...row,
          timestamp: null,
          quality: 'VERIFIED',
          open: Number(row.open),
          high: Number(row.high),
          low: Number(row.low),
          close: Number(row.close),
          adjClose: Number(row.adjClose),
          volume: Number(row.volume),
        })),
        pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) },
      });
    }

    return res.json({
      symbol: instrument.symbol,
      timeframe,
      bars: [],
      pagination: { page, pageSize, total: 0, totalPages: 0 },
    });
  } catch (error) {
    console.error('Error in GET /api/quant/market-data:', error);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Gagal memuat histori market data.' });
  }
});

quantMarketDataRouter.get('/market-data/validate', requireAuth, async (req: AuthRequest, res) => {
  const parsed = z.object({ symbol: z.string().trim().min(1).max(20), timeframe: z.enum(['1d']).default('1d') })
    .safeParse(req.query);
  if (!parsed.success) {
    return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Parameter validasi market data tidak valid.' });
  }

  try {
    const instrument = await findInstrument(parsed.data.symbol);
    if (!instrument) {
      return res.status(404).json({ error: 'INSTRUMENT_NOT_FOUND', message: 'Instrumen tidak ditemukan.' });
    }
    const rows = await db
      .select({
        symbol: marketInstruments.baseTicker,
        priceDate: marketBars.barDate,
        open: marketBars.open,
        high: marketBars.high,
        low: marketBars.low,
        close: marketBars.close,
        adjClose: marketBars.adjClose,
        volume: marketBars.volume,
        sourceProvider: marketBars.dataSource,
      })
      .from(marketBars)
      .innerJoin(marketInstruments, eq(marketBars.instrumentId, marketInstruments.id))
      .where(and(eq(marketBars.instrumentId, instrument.id), eq(marketBars.timeframe, parsed.data.timeframe)))
      .orderBy(asc(marketBars.barTimestamp))
      .limit(5000);
    const outcome = DataValidationService.validateBars(toNormalizedBars(rows));
    res.json({
      symbol: instrument.symbol,
      checkedBars: rows.length,
      validBars: outcome.validBars.length,
      rejectedCount: outcome.rejectedCount,
      issues: outcome.issues,
    });
  } catch (error) {
    console.error('Error in GET /api/quant/market-data/validate:', error);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Gagal memvalidasi market data.' });
  }
});

quantMarketDataRouter.get('/market-data/providers', requireAuth, async (_req: AuthRequest, res) => {
  try {
    const providers = [
      new YahooFinanceIDXProvider(),
      new IDXOfficialReferenceProvider(),
    ];
    const health = await Promise.all(
      providers.map(async (provider) => {
        try {
          return {
            code: provider.code,
            name: provider.name,
            capabilities: provider.capabilities,
            ...(await provider.checkHealth()),
          };
        } catch (error) {
          return {
            code: provider.code,
            name: provider.name,
            capabilities: provider.capabilities,
            healthy: false,
            latencyMs: null,
            message: error instanceof Error ? error.message : 'Health check provider gagal.',
          };
        }
      })
    );
    const configuredProviders = await db.select().from(dataProviders);
    res.json({
      checkedAt: new Date().toISOString(),
      providers: health.map((provider) => ({
        ...provider,
        configuredStatus: configuredProviders.find((configured) => configured.code === provider.code)?.healthStatus ?? null,
      })),
    });
  } catch (error) {
    console.error('Error in GET /api/quant/market-data/providers:', error);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Gagal memeriksa status provider market data.' });
  }
});

quantMarketDataRouter.post('/market-data/import', requireAuth, async (req: AuthRequest, res) => {
  const parsed = importSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Format impor market data tidak valid.' });
  }

  try {
    const symbol = normalizeQuantSymbol(parsed.data.symbol);
    const instrument = await findInstrument(symbol);
    if (!instrument) {
      return res.status(404).json({
        error: 'INSTRUMENT_NOT_FOUND',
        message: 'Impor hanya dapat ditautkan ke instrumen yang sudah terdaftar.',
      });
    }

    let csvResult;
    try {
      csvResult = parseMarketDataCsv(parsed.data.csv);
    } catch (error) {
      if (error instanceof CsvMarketDataError) {
        return res.status(400).json({ error: 'CSV_INVALID', message: error.message });
      }
      throw error;
    }

    const normalizedBars = csvResult.bars.map((bar) => ({
      symbol: instrument.baseTicker,
      priceDate: bar.date,
      open: bar.open,
      high: bar.high,
      low: bar.low,
      close: bar.close,
      adjClose: bar.adjClose,
      volume: bar.volume,
      tradingValue: bar.close * bar.volume,
      sourceProvider: 'CSV_IMPORT',
    }));
    const validation = DataValidationService.validateBars(normalizedBars);
    const validBars = new Set(validation.validBars);
    const validInputBars = csvResult.bars.filter((_, index) => validBars.has(normalizedBars[index]));
    const rejectedCount = csvResult.rejectedRows.length + validation.rejectedCount;
    const fileName = parsed.data.fileName?.replace(/[\\/\r\n]/g, '_').slice(0, 160) ?? null;

    const result = await db.transaction(async (tx) => {
      const [importRecord] = await tx
        .insert(marketDataImports)
        .values({
          userId: req.dbUser!.id,
          instrumentId: instrument.id,
          symbol: instrument.baseTicker,
          timeframe: '1d',
          fileName,
          rowsTotal: csvResult.rowsTotal,
          rowsAccepted: 0,
          rowsRejected: rejectedCount,
          status: 'RUNNING',
        })
        .returning({ id: marketDataImports.id });

      const insertedBars = validInputBars.length > 0
        ? await tx
            .insert(marketBars)
            .values(
              validInputBars.map((bar) => ({
                instrumentId: instrument.id,
                importId: importRecord.id,
                timeframe: '1d',
                barTimestamp: new Date(`${bar.date}T16:00:00+07:00`),
                barDate: bar.date,
                open: bar.open.toFixed(4),
                high: bar.high.toFixed(4),
                low: bar.low.toFixed(4),
                close: bar.close.toFixed(4),
                adjClose: bar.adjClose.toFixed(4),
                volume: Math.round(bar.volume).toString(),
                tradingSession: 'IDX_REGULAR',
                dataSource: 'CSV_IMPORT',
                dataQualityStatus: 'IMPORTED',
              }))
            )
            .onConflictDoNothing()
            .returning({ id: marketBars.id })
        : [];
      const conflictCount = validInputBars.length - insertedBars.length;
      const finalRejectedCount = rejectedCount + conflictCount;
      const status = finalRejectedCount > 0
        ? insertedBars.length > 0 ? 'PARTIAL' : 'FAILED'
        : 'COMPLETED';
      await tx
        .update(marketDataImports)
        .set({
          rowsAccepted: insertedBars.length,
          rowsRejected: finalRejectedCount,
          status,
          validationSummary: {
            parserRejectedRows: csvResult.rejectedRows,
            validationIssues: validation.issues,
            duplicateExistingBars: conflictCount,
          },
        })
        .where(eq(marketDataImports.id, importRecord.id));

      return {
        id: importRecord.id,
        rowsTotal: csvResult.rowsTotal,
        rowsAccepted: insertedBars.length,
        rowsRejected: finalRejectedCount,
        duplicateExistingBars: conflictCount,
        status,
        parserRejectedRows: csvResult.rejectedRows,
        validationIssues: validation.issues,
      };
    });

    res.status(201).json(result);
  } catch (error) {
    console.error('Error in POST /api/quant/market-data/import:', error);
    res.status(500).json({ error: 'IMPORT_FAILED', message: 'Impor market data gagal disimpan.' });
  }
});

quantMarketDataRouter.get('/benchmarks', requireAuth, async (_req: AuthRequest, res) => {
  try {
    const indices = await db.select().from(marketIndices).orderBy(asc(marketIndices.symbol));
    const benchmarks = await Promise.all(
      indices.map(async (index) => {
        const [latest] = await db
          .select({
            date: indexPrices.priceDate,
            close: indexPrices.close,
            sourceProvider: indexPrices.sourceProvider,
          })
          .from(indexPrices)
          .where(eq(indexPrices.indexId, index.id))
          .orderBy(desc(indexPrices.priceDate))
          .limit(1);
        return {
          symbol: index.symbol,
          name: index.name,
          description: index.description,
          latest: latest ? { ...latest, close: Number(latest.close) } : null,
        };
      })
    );
    res.json({ benchmarks });
  } catch (error) {
    console.error('Error in GET /api/quant/benchmarks:', error);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Gagal memuat benchmark.' });
  }
});

quantMarketDataRouter.get('/corporate-actions', requireAuth, async (req: AuthRequest, res) => {
  const parsed = symbolQuerySchema.safeParse(req.query);
  if (!parsed.success || !isValidDateRange(parsed.data?.startDate, parsed.data?.endDate)) {
    return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Parameter corporate action tidak valid.' });
  }

  try {
    const { symbol, startDate, endDate, page, pageSize } = parsed.data;
    const offset = (page - 1) * pageSize;
    const predicates = [
      ...(symbol ? [eq(assets.symbol, normalizeQuantSymbol(symbol))] : []),
      ...(startDate ? [gte(corporateActions.effectiveDate, startDate)] : []),
      ...(endDate ? [lte(corporateActions.effectiveDate, endDate)] : []),
    ];
    const query = db
      .select({
        id: corporateActions.id,
        symbol: assets.symbol,
        actionType: corporateActions.actionType,
        announcementDate: corporateActions.announcementDate,
        effectiveDate: corporateActions.effectiveDate,
        ratioNumerator: corporateActions.ratioNumerator,
        ratioDenominator: corporateActions.ratioDenominator,
        exercisePrice: corporateActions.exercisePrice,
        description: corporateActions.description,
        sourceProvider: corporateActions.sourceProvider,
      })
      .from(corporateActions)
      .innerJoin(assets, eq(corporateActions.assetId, assets.id));
    const actions = await query
      .where(predicates.length ? and(...predicates) : undefined)
      .orderBy(desc(corporateActions.effectiveDate))
      .limit(pageSize)
      .offset(offset);
    const [totalRow] = await db
      .select({ value: count() })
      .from(corporateActions)
      .innerJoin(assets, eq(corporateActions.assetId, assets.id))
      .where(predicates.length ? and(...predicates) : undefined);
    const total = totalRow?.value ?? 0;
    res.json({
      actions: actions.map((action) => ({
        ...action,
        ratioNumerator: action.ratioNumerator === null ? null : Number(action.ratioNumerator),
        ratioDenominator: action.ratioDenominator === null ? null : Number(action.ratioDenominator),
        exercisePrice: action.exercisePrice === null ? null : Number(action.exercisePrice),
      })),
      pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) },
    });
  } catch (error) {
    console.error('Error in GET /api/quant/corporate-actions:', error);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Gagal memuat corporate action.' });
  }
});
