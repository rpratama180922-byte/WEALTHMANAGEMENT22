import { Router } from 'express';
import { eq, desc, asc, inArray, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  assets,
  sectors,
  industries,
  marketPrices,
  marketIndices,
  indexPrices,
  fxRates,
  companyProfiles,
  shareholders,
  financialPeriods,
  financialStatements,
  financialStatementItems,
  financialRatios,
  dividends,
  corporateActions,
  marketStatistics,
  dataProviders,
  dataSyncJobs,
  dataSyncLogs,
  dataQualityIssues,
} from '../../db/schema.ts';
import {
  ensureMarketMasterSeeded,
  ensureLivePricesFresh,
  getLatestPricesMap,
  DataSynchronizationService,
} from '../../services/marketData/syncService.ts';
import { DataValidationService } from '../../services/marketData/validation.ts';
import { yahooChartFetch } from '../../services/marketData/providers.ts';
import { computeSMA, computeRSI, computeMACD } from '../../lib/finance.ts';
import {
  buildIndonesianEconomicCalendar,
  enrichCalendarWithSectorPerformance,
} from '../../lib/economicCalendar.ts';

export const marketRouter = Router();

marketRouter.get('/overview', async (_req, res) => {
  try {
    await ensureLivePricesFresh();
    const { prices, latestDate } = await getLatestPricesMap();

    const idxRows = await db.select().from(marketIndices);
    const indicesSummary = [];
    let lastSyncedMs = 0;
    for (const idx of idxRows) {
      const bars = await db
        .select()
        .from(indexPrices)
        .where(eq(indexPrices.indexId, idx.id))
        .orderBy(desc(indexPrices.priceDate))
        .limit(60);
      const latest = bars[0];
      const prev = bars[1] ?? latest;
      if (latest?.fetchedAt) {
        const ms = new Date(latest.fetchedAt).getTime();
        if (ms > lastSyncedMs) lastSyncedMs = ms;
      }
      const close = latest ? Number(latest.close) : 0;
      const prevClose = prev ? Number(prev.close) : close;
      const change = close - prevClose;
      const changePct = prevClose > 0 ? (change / prevClose) * 100 : 0;
      indicesSummary.push({
        symbol: idx.symbol,
        name: idx.name,
        description: idx.description,
        close,
        prevClose,
        change,
        changePct,
        priceDate: latest?.priceDate ?? null,
        sourceProvider: latest?.sourceProvider ?? 'IDX_REFERENCE_BASELINE',
        sparkline: [...bars].reverse().map((b) => ({ date: b.priceDate, close: Number(b.close) })),
      });
    }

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
        const tradingValue = p.close * p.volume;
        return {
          symbol: a.symbol,
          name: a.name,
          sector: a.sectorId ? secMap.get(a.sectorId) ?? 'Lainnya' : 'Lainnya',
          close: p.close,
          prevClose: p.prevClose,
          changePct,
          volume: p.volume,
          tradingValue,
          priceDate: p.priceDate,
          sourceProvider: p.sourceProvider,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    const topGainers = [...movers].sort((a, b) => b.changePct - a.changePct).slice(0, 5);
    const topLosers = [...movers].sort((a, b) => a.changePct - b.changePct).slice(0, 5);
    const mostActive = [...movers].sort((a, b) => b.tradingValue - a.tradingValue).slice(0, 5);

    const staleness = DataValidationService.checkStaleness(latestDate);

    res.json({
      indices: indicesSummary,
      usdIdr: latestFx
        ? { rate: Number(latestFx.rate), date: latestFx.rateDate, sourceProvider: latestFx.sourceProvider }
        : null,
      topGainers,
      topLosers,
      mostActive,
      freshness: {
        latestDate,
        isStale: staleness.isStale,
        daysOld: staleness.daysOld,
        lastSyncedAt: lastSyncedMs > 0 ? new Date(lastSyncedMs).toISOString() : null,
      },
    });
  } catch (error) {
    console.error('Error in GET /api/market/overview:', error);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Gagal memuat ringkasan pasar BEI.' });
  }
});

marketRouter.get('/indices/:symbol/history', async (req, res) => {
  try {
    await ensureLivePricesFresh();
    const symbol = decodeURIComponent(req.params.symbol);
    const [idx] = await db.select().from(marketIndices).where(eq(marketIndices.symbol, symbol)).limit(1);
    if (!idx) {
      return res.status(404).json({ error: 'NOT_FOUND', message: `Indeks ${symbol} tidak ditemukan.` });
    }
    const bars = await db
      .select()
      .from(indexPrices)
      .where(eq(indexPrices.indexId, idx.id))
      .orderBy(asc(indexPrices.priceDate));

    res.json({
      index: idx,
      bars: bars.map((b) => ({
        date: b.priceDate,
        open: Number(b.open),
        high: Number(b.high),
        low: Number(b.low),
        close: Number(b.close),
        volume: Number(b.volume),
        sourceProvider: b.sourceProvider,
      })),
    });
  } catch (error) {
    console.error('Error in GET /api/market/indices/:symbol/history:', error);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Gagal memuat histori indeks.' });
  }
});

marketRouter.get('/stocks', async (_req, res) => {
  try {
    await ensureLivePricesFresh();
    const { prices, latestDate } = await getLatestPricesMap();
    const assetRows = await db.select().from(assets).orderBy(asc(assets.symbol));
    const sectorRows = await db.select().from(sectors);
    const industryRows = await db.select().from(industries);
    const secMap = new Map(sectorRows.map((s) => [s.id, s]));
    const indMap = new Map(industryRows.map((i) => [i.id, i]));

    // Latest FY period
    const periods = await db.select().from(financialPeriods).orderBy(desc(financialPeriods.fiscalYear));
    const latestPeriod = periods[0];

    const ratiosRows = latestPeriod
      ? await db.select().from(financialRatios).where(eq(financialRatios.periodId, latestPeriod.id))
      : [];
    const ratioMap = new Map(ratiosRows.map((r) => [r.assetId, r]));

    const statsRows = await db.select().from(marketStatistics).orderBy(asc(marketStatistics.statDate));
    const statMap = new Map(statsRows.map((s) => [s.assetId, s]));

    // Latest annual DPS per asset for live dividend yield calculation
    const allDivRows = await db.select().from(dividends).orderBy(desc(dividends.fiscalYear));
    const latestDpsByAsset = new Map<string, { year: number; totalDps: number }>();
    for (const d of allDivRows) {
      const existing = latestDpsByAsset.get(d.assetId);
      if (!existing) {
        latestDpsByAsset.set(d.assetId, { year: d.fiscalYear, totalDps: Number(d.dps) });
      } else if (d.fiscalYear === existing.year) {
        existing.totalDps += Number(d.dps);
      }
    }

    // Compute technical screener signals & empirical 1Y Beta vs IHSG from trading bars
    const [ihsgIdx] = await db
      .select()
      .from(marketIndices)
      .where(eq(marketIndices.symbol, '^JKSE'))
      .limit(1);

    const ihsgRetByDate = new Map<string, number>();
    if (ihsgIdx) {
      const ihsgBars = await db
        .select({ priceDate: indexPrices.priceDate, close: indexPrices.close })
        .from(indexPrices)
        .where(eq(indexPrices.indexId, ihsgIdx.id))
        .orderBy(asc(indexPrices.priceDate));
      for (let i = 1; i < ihsgBars.length; i++) {
        const c0 = Number(ihsgBars[i - 1].close);
        const c1 = Number(ihsgBars[i].close);
        if (c0 > 0 && c1 > 0) {
          ihsgRetByDate.set(ihsgBars[i].priceDate, c1 / c0 - 1);
        }
      }
    }

    const priceHistRows = await db
      .select({
        assetId: marketPrices.assetId,
        priceDate: marketPrices.priceDate,
        close: marketPrices.close,
        volume: marketPrices.volume,
      })
      .from(marketPrices)
      .orderBy(asc(marketPrices.priceDate));

    const closesByAsset = new Map<string, number[]>();
    const datesByAsset = new Map<string, string[]>();
    const volsByAsset = new Map<string, number[]>();
    for (const r of priceHistRows) {
      let cArr = closesByAsset.get(r.assetId);
      let dArr = datesByAsset.get(r.assetId);
      let vArr = volsByAsset.get(r.assetId);
      if (!cArr) {
        cArr = [];
        dArr = [];
        vArr = [];
        closesByAsset.set(r.assetId, cArr);
        datesByAsset.set(r.assetId, dArr);
        volsByAsset.set(r.assetId, vArr);
      }
      cArr.push(Number(r.close));
      dArr!.push(r.priceDate);
      vArr!.push(Number(r.volume));
    }

    const computeEmpiricalBeta1y = (dates: string[], closes: number[]): number | null => {
      if (dates.length < 25 || ihsgRetByDate.size < 25) return null;
      const start = Math.max(1, dates.length - 252);
      const pairs: Array<[number, number]> = [];
      for (let i = start; i < dates.length; i++) {
        const c0 = closes[i - 1];
        const c1 = closes[i];
        const bRet = ihsgRetByDate.get(dates[i]);
        if (c0 > 0 && c1 > 0 && bRet !== undefined) {
          pairs.push([c1 / c0 - 1, bRet]);
        }
      }
      if (pairs.length < 20) return null;
      const n = pairs.length;
      const meanS = pairs.reduce((s, p) => s + p[0], 0) / n;
      const meanB = pairs.reduce((s, p) => s + p[1], 0) / n;
      let cov = 0;
      let varB = 0;
      for (const [rs, rb] of pairs) {
        const ds = rs - meanS;
        const db = rb - meanB;
        cov += ds * db;
        varB += db * db;
      }
      if (varB <= 1e-12) return null;
      return Number((cov / varB).toFixed(2));
    };

    const stocks = assetRows.map((a) => {
      const p = prices[a.symbol];
      const sec = a.sectorId ? secMap.get(a.sectorId) : null;
      const ind = a.industryId ? indMap.get(a.industryId) : null;
      const rat = ratioMap.get(a.id);
      const stat = statMap.get(a.id);
      const closes = closesByAsset.get(a.id) ?? [];
      const dates = datesByAsset.get(a.id) ?? [];
      const vols = volsByAsset.get(a.id) ?? [];

      const sma20Arr = computeSMA(closes, 20);
      const sma50Arr = computeSMA(closes, 50);
      const sma200Arr = computeSMA(closes, 200);
      const rsiArr = computeRSI(closes, 14);
      const macdRes = computeMACD(closes, 12, 26, 9);

      const lastIdx = closes.length - 1;
      const sma20 = lastIdx >= 0 ? sma20Arr[lastIdx] : null;
      const sma50 = lastIdx >= 0 ? sma50Arr[lastIdx] : null;
      const sma200 = lastIdx >= 0 ? sma200Arr[lastIdx] : null;
      const rsi14 = lastIdx >= 0 ? rsiArr[lastIdx] : null;
      const macdVal = lastIdx >= 0 ? macdRes.macd[lastIdx] : null;
      const macdSig = lastIdx >= 0 ? macdRes.signal[lastIdx] : null;

      const avgVol20 = vols.length >= 20 ? vols.slice(-20).reduce((s, v) => s + v, 0) / 20 : null;
      const latestVol = p?.volume ?? 0;
      const volumeBreakout = avgVol20 !== null && avgVol20 > 0 ? latestVol > avgVol20 * 1.4 : false;
      const mom20Pct = closes.length >= 21 ? ((closes[lastIdx] / closes[lastIdx - 20]) - 1) * 100 : null;

      const close = p?.close ?? 0;
      const prevClose = p?.prevClose ?? close;
      const changePct = prevClose > 0 ? ((close - prevClose) / prevClose) * 100 : 0;
      const shares = a.sharesOutstanding ? Number(a.sharesOutstanding) : 0;
      const marketCap = close > 0 && shares > 0 ? close * shares : stat?.marketCap ? Number(stat.marketCap) : null;

      // Recalculate live valuation multiples when live price diverges from baseline
      const eps = rat?.eps ? Number(rat.eps) : null;
      const bvps = rat?.bvps ? Number(rat.bvps) : null;
      const per = eps && eps > 0 && close > 0 ? close / eps : rat?.per ? Number(rat.per) : null;
      const pbv = bvps && bvps > 0 && close > 0 ? close / bvps : rat?.pbv ? Number(rat.pbv) : null;
      const latestDps = latestDpsByAsset.get(a.id)?.totalDps ?? null;
      const liveDivYieldPct =
        latestDps !== null && latestDps > 0 && close > 0
          ? Number(((latestDps / close) * 100).toFixed(4))
          : rat?.dividendYieldPct
            ? Number(rat.dividendYieldPct)
            : null;
      const high52wLive =
        stat?.high52w !== undefined && stat?.high52w !== null
          ? Math.max(Number(stat.high52w), close)
          : close > 0
            ? close
            : null;
      const low52wLive =
        stat?.low52w !== undefined && stat?.low52w !== null
          ? close > 0
            ? Math.min(Number(stat.low52w), close)
            : Number(stat.low52w)
          : close > 0
            ? close
            : null;

      return {
        id: a.id,
        symbol: a.symbol,
        yahooSymbol: a.yahooSymbol,
        name: a.name,
        board: a.board,
        listingDate: a.listingDate,
        listingStatus: a.listingStatus,
        isSyariah: a.isSyariah,
        indicesMembership: a.indicesMembership ?? [],
        sectorCode: sec?.code ?? 'OTHER',
        sectorName: sec?.nameId ?? 'Lainnya',
        industryName: ind?.nameId ?? 'Lainnya',
        sharesOutstanding: shares,
        close,
        prevClose,
        changePct,
        volume: latestVol,
        tradingValue: close * latestVol,
        marketCap,
        priceDate: p?.priceDate ?? null,
        sourceProvider: p?.sourceProvider ?? 'IDX_REFERENCE_BASELINE',
        high52w: high52wLive,
        low52w: low52wLive,
        beta1y: stat?.beta1y ? Number(stat.beta1y) : computeEmpiricalBeta1y(dates, closes),
        ratios: rat
          ? {
              asOfDate: rat.asOfDate,
              per,
              pbv,
              peg: rat.peg ? Number(rat.peg) : null,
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
              epsGrowthPct: rat.epsGrowthPct ? Number(rat.epsGrowthPct) : null,
              netIncomeGrowthPct: rat.netIncomeGrowthPct ? Number(rat.netIncomeGrowthPct) : null,
              dividendYieldPct: liveDivYieldPct,
              payoutRatioPct: rat.payoutRatioPct ? Number(rat.payoutRatioPct) : null,
              eps,
              bvps,
              freeCashFlow: rat.freeCashFlow ? Number(rat.freeCashFlow) : null,
            }
          : null,
        technicals: {
          rsi14,
          sma20,
          sma50,
          sma200,
          macd: macdVal,
          macdSignal: macdSig,
          goldenCross: sma50 !== null && sma200 !== null ? sma50 > sma200 : false,
          deathCross: sma50 !== null && sma200 !== null ? sma50 < sma200 : false,
          volumeBreakout,
          momentum20dPct: mom20Pct,
        },
      };
    });

    const latestFetchedMs = Object.values(prices).reduce((maxMs, item) => {
      const ms = item.fetchedAt ? new Date(item.fetchedAt).getTime() : 0;
      return ms > maxMs ? ms : maxMs;
    }, 0);

    res.json({
      stocks,
      latestDate,
      freshness: {
        ...DataValidationService.checkStaleness(latestDate),
        lastSyncedAt: latestFetchedMs > 0 ? new Date(latestFetchedMs).toISOString() : null,
      },
    });
  } catch (error) {
    console.error('Error in GET /api/market/stocks:', error);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Gagal memuat daftar saham BEI.' });
  }
});

marketRouter.get('/stocks/:symbol', async (req, res) => {
  try {
    await ensureLivePricesFresh();
    const symbol = req.params.symbol.toUpperCase().replace(/\.JK$/i, '');
    const [asset] = await db.select().from(assets).where(eq(assets.symbol, symbol)).limit(1);
    if (!asset) {
      return res.status(404).json({ error: 'NOT_FOUND', message: `Emiten ${symbol} tidak ditemukan di katalog BEI.` });
    }

    const [sector] = asset.sectorId
      ? await db.select().from(sectors).where(eq(sectors.id, asset.sectorId)).limit(1)
      : [null];
    const [industry] = asset.industryId
      ? await db.select().from(industries).where(eq(industries.id, asset.industryId)).limit(1)
      : [null];
    const [profile] = await db.select().from(companyProfiles).where(eq(companyProfiles.assetId, asset.id)).limit(1);
    const shareholderRows = await db.select().from(shareholders).where(eq(shareholders.assetId, asset.id));

    const periods = await db.select().from(financialPeriods).orderBy(asc(financialPeriods.fiscalYear));
    const periodMap = new Map(periods.map((p) => [p.id, p]));

    const stmts = await db.select().from(financialStatements).where(eq(financialStatements.assetId, asset.id));
    const stmtIds = stmts.map((s) => s.id);
    const items = stmtIds.length
      ? await db.select().from(financialStatementItems).where(inArray(financialStatementItems.statementId, stmtIds))
      : [];

    const itemsByStmt = new Map<string, typeof items>();
    for (const it of items) {
      const arr = itemsByStmt.get(it.statementId) ?? [];
      arr.push(it);
      itemsByStmt.set(it.statementId, arr);
    }

    const statementsFormatted = stmts.map((s) => {
      const p = periodMap.get(s.periodId);
      return {
        id: s.id,
        statementType: s.statementType,
        fiscalYear: p?.fiscalYear ?? 0,
        periodLabel: p?.label ?? '',
        periodEndDate: p?.periodEndDate ?? '',
        publicationDate: s.publicationDate,
        sourceProvider: s.sourceProvider,
        isAudited: s.isAudited,
        items: (itemsByStmt.get(s.id) ?? [])
          .sort((a, b) => a.displayOrder - b.displayOrder)
          .map((it) => ({
            lineCode: it.lineCode,
            lineName: it.lineName,
            amount: Number(it.amount),
          })),
      };
    });

    const ratiosRows = await db.select().from(financialRatios).where(eq(financialRatios.assetId, asset.id));
    const ratiosFormatted = ratiosRows
      .map((r) => ({
        fiscalYear: periodMap.get(r.periodId)?.fiscalYear ?? 0,
        periodLabel: periodMap.get(r.periodId)?.label ?? '',
        asOfDate: r.asOfDate,
        per: r.per ? Number(r.per) : null,
        pbv: r.pbv ? Number(r.pbv) : null,
        evEbitda: r.evEbitda ? Number(r.evEbitda) : null,
        roePct: r.roePct ? Number(r.roePct) : null,
        roaPct: r.roaPct ? Number(r.roaPct) : null,
        roicPct: r.roicPct ? Number(r.roicPct) : null,
        der: r.der ? Number(r.der) : null,
        currentRatio: r.currentRatio ? Number(r.currentRatio) : null,
        grossMarginPct: r.grossMarginPct ? Number(r.grossMarginPct) : null,
        operatingMarginPct: r.operatingMarginPct ? Number(r.operatingMarginPct) : null,
        netMarginPct: r.netMarginPct ? Number(r.netMarginPct) : null,
        revenueGrowthPct: r.revenueGrowthPct ? Number(r.revenueGrowthPct) : null,
        netIncomeGrowthPct: r.netIncomeGrowthPct ? Number(r.netIncomeGrowthPct) : null,
        dividendYieldPct: r.dividendYieldPct ? Number(r.dividendYieldPct) : null,
        payoutRatioPct: r.payoutRatioPct ? Number(r.payoutRatioPct) : null,
        eps: r.eps ? Number(r.eps) : null,
        bvps: r.bvps ? Number(r.bvps) : null,
        freeCashFlow: r.freeCashFlow ? Number(r.freeCashFlow) : null,
        sourceProvider: r.sourceProvider,
      }))
      .sort((a, b) => a.fiscalYear - b.fiscalYear);

    const divRows = await db
      .select()
      .from(dividends)
      .where(eq(dividends.assetId, asset.id))
      .orderBy(desc(dividends.exDate));

    const caRows = await db
      .select()
      .from(corporateActions)
      .where(eq(corporateActions.assetId, asset.id))
      .orderBy(desc(corporateActions.effectiveDate));

    const priceRows = await db
      .select()
      .from(marketPrices)
      .where(eq(marketPrices.assetId, asset.id))
      .orderBy(asc(marketPrices.priceDate));

    const [stat] = await db
      .select()
      .from(marketStatistics)
      .where(eq(marketStatistics.assetId, asset.id))
      .orderBy(desc(marketStatistics.statDate))
      .limit(1);

    const latestPriceRow = priceRows[priceRows.length - 1];
    const liveClose = latestPriceRow ? Number(latestPriceRow.close) : 0;
    const latestDivYear = divRows.length > 0 ? divRows[0].fiscalYear : null;
    const latestYearDps =
      latestDivYear !== null
        ? divRows.filter((d) => d.fiscalYear === latestDivYear).reduce((sum, d) => sum + Number(d.dps), 0)
        : 0;

    if (ratiosFormatted.length > 0 && liveClose > 0) {
      const latestRatio = ratiosFormatted[ratiosFormatted.length - 1];
      if (latestRatio.eps && latestRatio.eps > 0) {
        latestRatio.per = Number((liveClose / latestRatio.eps).toFixed(4));
      }
      if (latestRatio.bvps && latestRatio.bvps > 0) {
        latestRatio.pbv = Number((liveClose / latestRatio.bvps).toFixed(4));
      }
      if (latestYearDps > 0) {
        latestRatio.dividendYieldPct = Number(((latestYearDps / liveClose) * 100).toFixed(4));
      }
    }

    const shares = asset.sharesOutstanding ? Number(asset.sharesOutstanding) : 0;
    const liveMarketCap = liveClose > 0 && shares > 0 ? liveClose * shares : stat?.marketCap ? Number(stat.marketCap) : null;

    res.json({
      asset: {
        ...asset,
        sharesOutstanding: asset.sharesOutstanding ? Number(asset.sharesOutstanding) : null,
        sectorName: sector?.nameId ?? 'Lainnya',
        sectorCode: sector?.code ?? 'OTHER',
        industryName: industry?.nameId ?? 'Lainnya',
      },
      profile: profile ?? null,
      shareholders: shareholderRows.map((s) => ({
        ...s,
        shares: Number(s.shares),
        ownershipPct: Number(s.ownershipPct),
      })),
      statements: statementsFormatted,
      ratios: ratiosFormatted,
      dividends: divRows.map((d) => ({ ...d, dps: Number(d.dps) })),
      corporateActions: caRows,
      statistics: stat
        ? {
            ...stat,
            marketCap: liveMarketCap,
            high52w: stat.high52w ? Number(stat.high52w) : null,
            low52w: stat.low52w ? Number(stat.low52w) : null,
            beta1y: stat.beta1y ? Number(stat.beta1y) : null,
          }
        : null,
      prices: priceRows.map((p) => ({
        date: p.priceDate,
        open: Number(p.open),
        high: Number(p.high),
        low: Number(p.low),
        close: Number(p.close),
        adjClose: Number(p.adjClose),
        volume: Number(p.volume),
        sourceProvider: p.sourceProvider,
      })),
    });
  } catch (error) {
    console.error('Error in GET /api/market/stocks/:symbol:', error);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Gagal memuat detail emiten.' });
  }
});

marketRouter.get('/dividends', async (_req, res) => {
  try {
    await ensureMarketMasterSeeded();
    const divRows = await db
      .select({
        id: dividends.id,
        fiscalYear: dividends.fiscalYear,
        dividendType: dividends.dividendType,
        dps: dividends.dps,
        cumDate: dividends.cumDate,
        exDate: dividends.exDate,
        recordingDate: dividends.recordingDate,
        paymentDate: dividends.paymentDate,
        sourceProvider: dividends.sourceProvider,
        symbol: assets.symbol,
        companyName: assets.name,
      })
      .from(dividends)
      .innerJoin(assets, eq(dividends.assetId, assets.id))
      .orderBy(desc(dividends.exDate));

    const caRows = await db
      .select({
        id: corporateActions.id,
        actionType: corporateActions.actionType,
        effectiveDate: corporateActions.effectiveDate,
        ratioNumerator: corporateActions.ratioNumerator,
        ratioDenominator: corporateActions.ratioDenominator,
        description: corporateActions.description,
        sourceProvider: corporateActions.sourceProvider,
        symbol: assets.symbol,
        companyName: assets.name,
      })
      .from(corporateActions)
      .innerJoin(assets, eq(corporateActions.assetId, assets.id))
      .orderBy(desc(corporateActions.effectiveDate));

    const { prices } = await getLatestPricesMap();

    res.json({
      dividends: divRows.map((d) => {
        const curPrice = prices[d.symbol]?.close ?? null;
        const dps = Number(d.dps);
        const yieldPct = curPrice && curPrice > 0 ? (dps / curPrice) * 100 : null;
        return { ...d, dps, currentPrice: curPrice, yieldPct };
      }),
      corporateActions: caRows,
    });
  } catch (error) {
    console.error('Error in GET /api/market/dividends:', error);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Gagal memuat kalender dividen & aksi korporasi.' });
  }
});

marketRouter.get('/sectors', async (_req, res) => {
  try {
    await ensureLivePricesFresh();
    const { prices } = await getLatestPricesMap();
    const sectorRows = await db.select().from(sectors);
    const assetRows = await db.select().from(assets);
    const periods = await db.select().from(financialPeriods).orderBy(desc(financialPeriods.fiscalYear));
    const latestPeriod = periods[0];
    const ratioRows = latestPeriod
      ? await db.select().from(financialRatios).where(eq(financialRatios.periodId, latestPeriod.id))
      : [];
    const ratioMap = new Map(ratioRows.map((r) => [r.assetId, r]));

    // 1M & YTD price returns per asset
    const allPrices = await db
      .select({ assetId: marketPrices.assetId, priceDate: marketPrices.priceDate, close: marketPrices.close })
      .from(marketPrices)
      .orderBy(asc(marketPrices.priceDate));

    const priceArrByAsset = new Map<string, Array<{ date: string; close: number }>>();
    for (const pr of allPrices) {
      let arr = priceArrByAsset.get(pr.assetId);
      if (!arr) {
        arr = [];
        priceArrByAsset.set(pr.assetId, arr);
      }
      arr.push({ date: pr.priceDate, close: Number(pr.close) });
    }

    const allDivs = await db.select().from(dividends).orderBy(desc(dividends.fiscalYear));
    const dpsMap = new Map<string, { year: number; total: number }>();
    for (const d of allDivs) {
      const cur = dpsMap.get(d.assetId);
      if (!cur) dpsMap.set(d.assetId, { year: d.fiscalYear, total: Number(d.dps) });
      else if (d.fiscalYear === cur.year) cur.total += Number(d.dps);
    }

    const sectorAnalytics = sectorRows.map((sec) => {
      const members = assetRows.filter((a) => a.sectorId === sec.id);
      let totalMarketCap = 0;
      let totalTradingValue = 0;
      const pers: number[] = [];
      const pbvs: number[] = [];
      const roes: number[] = [];
      const divYields: number[] = [];
      const revGrowths: number[] = [];
      const earGrowths: number[] = [];

      const stockPerf = members.map((m) => {
        const p = prices[m.symbol];
        const close = p?.close ?? 0;
        const prevClose = p?.prevClose ?? close;
        const dailyPct = prevClose > 0 ? ((close - prevClose) / prevClose) * 100 : 0;
        const shares = m.sharesOutstanding ? Number(m.sharesOutstanding) : 0;
        const mcap = close * shares;
        totalMarketCap += mcap;
        totalTradingValue += close * (p?.volume ?? 0);

        const rat = ratioMap.get(m.id);
        const eps = rat?.eps ? Number(rat.eps) : null;
        const bvps = rat?.bvps ? Number(rat.bvps) : null;
        const livePer = eps && eps > 0 && close > 0 ? close / eps : rat?.per ? Number(rat.per) : null;
        const livePbv = bvps && bvps > 0 && close > 0 ? close / bvps : rat?.pbv ? Number(rat.pbv) : null;
        const dps = dpsMap.get(m.id)?.total ?? null;
        const liveDivYield = dps && dps > 0 && close > 0 ? (dps / close) * 100 : rat?.dividendYieldPct ? Number(rat.dividendYieldPct) : null;

        if (livePer && livePer > 0 && livePer < 120) pers.push(livePer);
        if (livePbv && livePbv > 0) pbvs.push(livePbv);
        if (rat?.roePct) roes.push(Number(rat.roePct));
        if (liveDivYield && liveDivYield > 0) divYields.push(liveDivYield);
        if (rat?.revenueGrowthPct) revGrowths.push(Number(rat.revenueGrowthPct));
        if (rat?.netIncomeGrowthPct) earGrowths.push(Number(rat.netIncomeGrowthPct));

        const hist = priceArrByAsset.get(m.id) ?? [];
        const len = hist.length;
        const ret1M = len >= 22 && hist[len - 22].close > 0 ? ((hist[len - 1].close / hist[len - 22].close) - 1) * 100 : 0;
        const ret3M = len >= 65 && hist[len - 65].close > 0 ? ((hist[len - 1].close / hist[len - 65].close) - 1) * 100 : 0;
        const ret1Y = len >= 252 && hist[len - 252].close > 0 ? ((hist[len - 1].close / hist[len - 252].close) - 1) * 100 : ret3M;

        return {
          symbol: m.symbol,
          name: m.name,
          close,
          dailyPct,
          ret1M,
          ret3M,
          ret1Y,
          marketCap: mcap,
        };
      });

      const avg = (arr: number[]) => (arr.length ? arr.reduce((s, v) => s + v, 0) / arr.length : null);
      const sortedBy1M = [...stockPerf].sort((a, b) => b.ret1M - a.ret1M);

      return {
        code: sec.code,
        name: sec.name,
        nameId: sec.nameId,
        stockCount: members.length,
        totalMarketCap,
        totalTradingValue,
        avgDailyPct: avg(stockPerf.map((s) => s.dailyPct)) ?? 0,
        avg1MPct: avg(stockPerf.map((s) => s.ret1M)) ?? 0,
        avg3MPct: avg(stockPerf.map((s) => s.ret3M)) ?? 0,
        avg1YPct: avg(stockPerf.map((s) => s.ret1Y)) ?? 0,
        avgPer: avg(pers),
        avgPbv: avg(pbvs),
        avgRoePct: avg(roes),
        avgDividendYieldPct: avg(divYields),
        avgRevenueGrowthPct: avg(revGrowths),
        avgEarningsGrowthPct: avg(earGrowths),
        topPerformer: sortedBy1M[0] ?? null,
        weakPerformer: sortedBy1M[sortedBy1M.length - 1] ?? null,
        stocks: stockPerf,
      };
    });

    res.json({ sectors: sectorAnalytics });
  } catch (error) {
    console.error('Error in GET /api/market/sectors:', error);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Gagal memuat intelijen sektor BEI.' });
  }
});

marketRouter.get('/data-ops', async (_req, res) => {
  try {
    await ensureMarketMasterSeeded();
    const providers = await db.select().from(dataProviders).orderBy(asc(dataProviders.priority));
    const jobs = await db.select().from(dataSyncJobs).orderBy(desc(dataSyncJobs.startedAt)).limit(20);
    const logs = await db.select().from(dataSyncLogs).orderBy(desc(dataSyncLogs.createdAt)).limit(40);
    const issues = await db
      .select({
        id: dataQualityIssues.id,
        providerCode: dataQualityIssues.providerCode,
        issueType: dataQualityIssues.issueType,
        severity: dataQualityIssues.severity,
        description: dataQualityIssues.description,
        detectedAt: dataQualityIssues.detectedAt,
        resolvedAt: dataQualityIssues.resolvedAt,
        symbol: assets.symbol,
      })
      .from(dataQualityIssues)
      .leftJoin(assets, eq(dataQualityIssues.assetId, assets.id))
      .where(isNull(dataQualityIssues.resolvedAt))
      .orderBy(desc(dataQualityIssues.detectedAt))
      .limit(30);

    const { latestDate } = await getLatestPricesMap();
    res.json({
      providers,
      jobs,
      logs,
      issues,
      freshness: DataValidationService.checkStaleness(latestDate),
      latestDate,
    });
  } catch (error) {
    console.error('Error in GET /api/market/data-ops:', error);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Gagal memuat status sinkronisasi data.' });
  }
});

const syncSchema = z.object({
  symbols: z.array(z.string().min(2).max(12)).max(30).optional(),
});

marketRouter.post('/sync', async (req, res) => {
  try {
    const parsed = syncSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Parameter sinkronisasi tidak valid.' });
    }
    const syncService = new DataSynchronizationService();
    const result = await syncService.syncLivePrices(parsed.data.symbols);
    res.json(result);
  } catch (error) {
    console.error('Error in POST /api/market/sync:', error);
    res.status(500).json({ error: 'SYNC_FAILED', message: 'Sinkronisasi data pasar gagal dijalankan.' });
  }
});

marketRouter.get('/economic-calendar', async (_req, res) => {
  try {
    await ensureMarketMasterSeeded();
    let { prices, latestDate } = await getLatestPricesMap();
    if (Object.keys(prices).length === 0) {
      await ensureLivePricesFresh();
      ({ prices, latestDate } = await getLatestPricesMap());
    }

    const [assetRows, sectorRows, latestFxRows] = await Promise.all([
      db.select().from(assets),
      db.select().from(sectors),
      db
        .select()
        .from(fxRates)
        .where(eq(fxRates.baseCurrency, 'USD'))
        .orderBy(desc(fxRates.rateDate))
        .limit(1),
    ]);

    const secMap = new Map(sectorRows.map((s) => [s.id, s.nameId]));
    const snapshots = assetRows
      .map((a) => {
        const p = prices[a.symbol];
        if (!p || p.prevClose <= 0) return null;
        return {
          symbol: a.symbol,
          sectorName: a.sectorId ? secMap.get(a.sectorId) ?? 'Lainnya' : 'Lainnya',
          changePct: ((p.close - p.prevClose) / p.prevClose) * 100,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    const referenceDate = latestDate || new Date().toISOString().slice(0, 10);
    const baseEvents = buildIndonesianEconomicCalendar(referenceDate);
    const events = enrichCalendarWithSectorPerformance(baseEvents, snapshots);

    const upcomingCount = events.filter((e) => e.status !== 'SUDAH_RILIS').length;
    const highImpactUpcomingCount = events.filter(
      (e) => e.status !== 'SUDAH_RILIS' && e.impactLevel === 'HIGH'
    ).length;
    const releasedCount = events.filter((e) => e.status === 'SUDAH_RILIS').length;
    const latestFx = latestFxRows[0] ?? null;

    res.json({
      referenceDate,
      usdIdr: latestFx
        ? { rate: Number(latestFx.rate), date: latestFx.rateDate, sourceProvider: latestFx.sourceProvider }
        : null,
      events,
      summary: {
        total: events.length,
        upcomingCount,
        highImpactUpcomingCount,
        releasedCount,
      },
    });
  } catch (error) {
    console.error('Error in GET /api/market/economic-calendar:', error);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Gagal memuat kalender ekonomi Indonesia.' });
  }
});

interface GlobalMacroQuote {
  symbol: string;
  label: string;
  category: 'GLOBAL_INDEX' | 'FX' | 'COMMODITY';
  unit: string;
  price: number | null;
  prevClose: number | null;
  changePct: number | null;
  priceDate: string | null;
  source: 'YAHOO_FINANCE';
  isDelayed: true;
  status: 'OK' | 'UNAVAILABLE';
}

const GLOBAL_MACRO_SYMBOLS: Array<{
  symbol: string;
  label: string;
  category: GlobalMacroQuote['category'];
  unit: string;
}> = [
  { symbol: '^GSPC', label: 'S&P 500 (AS)', category: 'GLOBAL_INDEX', unit: 'pts' },
  { symbol: '^IXIC', label: 'Nasdaq Composite', category: 'GLOBAL_INDEX', unit: 'pts' },
  { symbol: '^HSI', label: 'Hang Seng (HK)', category: 'GLOBAL_INDEX', unit: 'pts' },
  { symbol: '^N225', label: 'Nikkei 225 (JP)', category: 'GLOBAL_INDEX', unit: 'pts' },
  { symbol: '^STI', label: 'Straits Times (SG)', category: 'GLOBAL_INDEX', unit: 'pts' },
  { symbol: 'USDIDR=X', label: 'USD / IDR', category: 'FX', unit: 'IDR' },
  { symbol: 'EURUSD=X', label: 'EUR / USD', category: 'FX', unit: 'USD' },
  { symbol: 'SGDIDR=X', label: 'SGD / IDR', category: 'FX', unit: 'IDR' },
  { symbol: 'JPY=X', label: 'USD / JPY', category: 'FX', unit: 'JPY' },
  { symbol: 'GC=F', label: 'Emas Berjangka (Gold)', category: 'COMMODITY', unit: 'USD/oz' },
  { symbol: 'CL=F', label: 'Minyak WTI Crude', category: 'COMMODITY', unit: 'USD/bbl' },
  { symbol: 'BZ=F', label: 'Minyak Brent Crude', category: 'COMMODITY', unit: 'USD/bbl' },
];

let globalMacroCache: {
  expiresAt: number;
  payload: {
    quotes: GlobalMacroQuote[];
    fetchedAt: string;
    availableCount: number;
    totalCount: number;
  };
} | null = null;

async function fetchSingleGlobalMacroQuote(item: (typeof GLOBAL_MACRO_SYMBOLS)[number]): Promise<GlobalMacroQuote> {
  try {
    const path = `/v8/finance/chart/${encodeURIComponent(item.symbol)}?range=5d&interval=1d`;
    const res = await yahooChartFetch(path, 4500);
    if (!res.ok) {
      return {
        ...item,
        price: null,
        prevClose: null,
        changePct: null,
        priceDate: null,
        source: 'YAHOO_FINANCE',
        isDelayed: true,
        status: 'UNAVAILABLE',
      };
    }
    const json = (await res.json()) as {
      chart?: {
        result?: Array<{
          meta?: {
            regularMarketPrice?: number;
            chartPreviousClose?: number;
            previousClose?: number;
            regularMarketTime?: number;
          };
          timestamp?: number[];
          indicators?: { quote?: Array<{ close?: Array<number | null> }> };
        }>;
      };
    };
    const r = json.chart?.result?.[0];
    const closes = (r?.indicators?.quote?.[0]?.close ?? []).filter((v): v is number => typeof v === 'number' && v > 0);
    const metaPrice = r?.meta?.regularMarketPrice;
    const price = typeof metaPrice === 'number' && metaPrice > 0 ? metaPrice : closes[closes.length - 1] ?? null;
    const prevClose =
      closes.length >= 2
        ? closes[closes.length - 2]
        : typeof r?.meta?.chartPreviousClose === 'number' && r.meta.chartPreviousClose > 0
          ? r.meta.chartPreviousClose
          : typeof r?.meta?.previousClose === 'number' && r.meta.previousClose > 0
            ? r.meta.previousClose
            : price;
    const changePct =
      price !== null && prevClose !== null && prevClose > 0
        ? Number((((price - prevClose) / prevClose) * 100).toFixed(2))
        : null;
    const ts = r?.meta?.regularMarketTime ?? r?.timestamp?.[r.timestamp.length - 1];
    const priceDate = typeof ts === 'number' ? new Date(ts * 1000).toISOString().slice(0, 10) : null;

    if (price === null) {
      return {
        ...item,
        price: null,
        prevClose: null,
        changePct: null,
        priceDate: null,
        source: 'YAHOO_FINANCE',
        isDelayed: true,
        status: 'UNAVAILABLE',
      };
    }

    return {
      ...item,
      price: Number(price.toFixed(item.category === 'FX' && item.unit === 'USD' ? 4 : 2)),
      prevClose: prevClose !== null ? Number(prevClose.toFixed(4)) : null,
      changePct,
      priceDate,
      source: 'YAHOO_FINANCE',
      isDelayed: true,
      status: 'OK',
    };
  } catch {
    return {
      ...item,
      price: null,
      prevClose: null,
      changePct: null,
      priceDate: null,
      source: 'YAHOO_FINANCE',
      isDelayed: true,
      status: 'UNAVAILABLE',
    };
  }
}

marketRouter.get('/global-macro', async (req, res) => {
  try {
    const force = req.query.refresh === '1';
    if (!force && globalMacroCache && globalMacroCache.expiresAt > Date.now()) {
      return res.json({ ...globalMacroCache.payload, cached: true });
    }

    const settled = await Promise.allSettled(
      GLOBAL_MACRO_SYMBOLS.map((item) => fetchSingleGlobalMacroQuote(item))
    );
    const quotes: GlobalMacroQuote[] = settled.map((s, idx) =>
      s.status === 'fulfilled'
        ? s.value
        : {
            ...GLOBAL_MACRO_SYMBOLS[idx],
            price: null,
            prevClose: null,
            changePct: null,
            priceDate: null,
            source: 'YAHOO_FINANCE',
            isDelayed: true,
            status: 'UNAVAILABLE',
          }
    );

    const payload = {
      quotes,
      fetchedAt: new Date().toISOString(),
      availableCount: quotes.filter((q) => q.status === 'OK').length,
      totalCount: quotes.length,
    };

    globalMacroCache = {
      expiresAt: Date.now() + 5 * 60 * 1000,
      payload,
    };

    res.json({ ...payload, cached: false });
  } catch (error) {
    console.error('Error in GET /api/market/global-macro:', error);
    res.status(500).json({ error: 'INTERNAL_ERROR', message: 'Gagal memuat data pasar global & valas.' });
  }
});

