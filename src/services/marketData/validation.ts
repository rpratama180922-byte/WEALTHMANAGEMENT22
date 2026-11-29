import type { NormalizedPriceBar, ProviderQuoteMeta, ValidationIssue, ValidationOutcome } from './types.ts';

export function formatJakartaDate(dt: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(dt);
}

export class DataNormalizationService {
  static normalizeBar(raw: {
    symbol: string;
    timestampSec: number;
    open: number | null;
    high: number | null;
    low: number | null;
    close: number | null;
    adjClose?: number | null;
    volume: number | null;
    sourceProvider: string;
  }): NormalizedPriceBar | null {
    if (
      raw.open === null ||
      raw.high === null ||
      raw.low === null ||
      raw.close === null ||
      !Number.isFinite(raw.open) ||
      !Number.isFinite(raw.high) ||
      !Number.isFinite(raw.low) ||
      !Number.isFinite(raw.close)
    ) {
      return null;
    }

    // Convert UTC epoch to Asia/Jakarta trading date (YYYY-MM-DD)
    const dt = new Date(raw.timestampSec * 1000);
    const jakartaDate = formatJakartaDate(dt);

    const close = Number(raw.close.toFixed(4));
    const adjClose = raw.adjClose !== null && raw.adjClose !== undefined && Number.isFinite(raw.adjClose)
      ? Number(raw.adjClose.toFixed(4))
      : close;
    const volume = raw.volume !== null && Number.isFinite(raw.volume) ? Math.max(0, Math.round(raw.volume)) : 0;

    return {
      symbol: raw.symbol.toUpperCase().replace(/\.JK$/i, ''),
      priceDate: jakartaDate,
      open: Number(raw.open.toFixed(4)),
      high: Number(raw.high.toFixed(4)),
      low: Number(raw.low.toFixed(4)),
      close,
      adjClose,
      volume,
      tradingValue: Number((close * volume).toFixed(2)),
      sourceProvider: raw.sourceProvider,
    };
  }

  static applyRealtimeMetaToBars(
    bars: NormalizedPriceBar[],
    symbol: string,
    meta?: ProviderQuoteMeta,
    sourceProvider = 'YAHOO_IDX'
  ): NormalizedPriceBar[] {
    if (!meta || !meta.regularMarketPrice || !Number.isFinite(meta.regularMarketPrice) || meta.regularMarketPrice <= 0) {
      return bars;
    }
    const cleanSymbol = symbol.toUpperCase().replace(/\.JK$/i, '');
    const livePrice = Number(meta.regularMarketPrice.toFixed(4));
    const marketDate =
      meta.regularMarketTime && Number.isFinite(meta.regularMarketTime)
        ? formatJakartaDate(new Date(meta.regularMarketTime * 1000))
        : bars[bars.length - 1]?.priceDate;

    if (!marketDate) return bars;

    const cloned = bars.map((b) => ({ ...b }));
    const idx = cloned.findIndex((b) => b.priceDate === marketDate);
    const dayHigh =
      meta.regularMarketDayHigh && Number.isFinite(meta.regularMarketDayHigh) && meta.regularMarketDayHigh > 0
        ? Number(meta.regularMarketDayHigh.toFixed(4))
        : livePrice;
    const dayLow =
      meta.regularMarketDayLow && Number.isFinite(meta.regularMarketDayLow) && meta.regularMarketDayLow > 0
        ? Number(meta.regularMarketDayLow.toFixed(4))
        : livePrice;
    const liveVol =
      meta.regularMarketVolume && Number.isFinite(meta.regularMarketVolume)
        ? Math.max(0, Math.round(meta.regularMarketVolume))
        : 0;

    if (idx >= 0) {
      const target = cloned[idx];
      const nextHigh = Number(Math.max(target.high, target.open, livePrice, dayHigh).toFixed(4));
      const nextLow = Number(Math.min(target.low, target.open, livePrice, dayLow).toFixed(4));
      const nextVol = Math.max(target.volume, liveVol);
      cloned[idx] = {
        ...target,
        high: nextHigh,
        low: nextLow,
        close: livePrice,
        adjClose: livePrice,
        volume: nextVol,
        tradingValue: Number((livePrice * nextVol).toFixed(2)),
        sourceProvider,
      };
    } else {
      cloned.push({
        symbol: cleanSymbol,
        priceDate: marketDate,
        open: livePrice,
        high: Number(Math.max(livePrice, dayHigh).toFixed(4)),
        low: Number(Math.min(livePrice, dayLow).toFixed(4)),
        close: livePrice,
        adjClose: livePrice,
        volume: liveVol,
        tradingValue: Number((livePrice * liveVol).toFixed(2)),
        sourceProvider,
      });
    }

    return cloned.sort((a, b) => a.priceDate.localeCompare(b.priceDate));
  }
}

export class DataValidationService {
  /**
   * Validates normalized OHLCV bars against IDX exchange constraints:
   * - No negative/zero prices
   * - High >= Low, High >= Open/Close, Low <= Open/Close
   * - No duplicate priceDates
   * - Outlier detection (>36% single-day jump beyond IDX ARA/ARB 35% ceiling)
   * - Future timestamp guard
   */
  static validateBars(bars: NormalizedPriceBar[], referenceNow = new Date()): ValidationOutcome {
    const validBars: NormalizedPriceBar[] = [];
    const issues: ValidationIssue[] = [];
    let rejectedCount = 0;

    const seenDates = new Set<string>();
    const sorted = [...bars].sort((a, b) => a.priceDate.localeCompare(b.priceDate));
    const maxAllowedDate = formatJakartaDate(new Date(referenceNow.getTime() + 86400000));

    let prevClose: number | null = null;

    for (const bar of sorted) {
      if (!bar.priceDate || !/^\d{4}-\d{2}-\d{2}$/.test(bar.priceDate) || bar.priceDate > maxAllowedDate) {
        issues.push({
          symbol: bar.symbol,
          priceDate: bar.priceDate,
          issueType: 'INVALID_TIMESTAMP',
          severity: 'CRITICAL',
          description: `Tanggal perdagangan tidak valid atau masa depan: ${bar.priceDate}`,
        });
        rejectedCount++;
        continue;
      }

      if (seenDates.has(bar.priceDate)) {
        issues.push({
          symbol: bar.symbol,
          priceDate: bar.priceDate,
          issueType: 'DUPLICATE',
          severity: 'WARNING',
          description: `Duplikasi data harga pada ${bar.priceDate} untuk ${bar.symbol}.`,
        });
        rejectedCount++;
        continue;
      }

      if (bar.open <= 0 || bar.high <= 0 || bar.low <= 0 || bar.close <= 0) {
        issues.push({
          symbol: bar.symbol,
          priceDate: bar.priceDate,
          issueType: 'INVALID_PRICE',
          severity: 'CRITICAL',
          description: `Harga nol atau negatif pada ${bar.priceDate} untuk ${bar.symbol}.`,
        });
        rejectedCount++;
        continue;
      }

      if (bar.high < bar.low || bar.high < Math.max(bar.open, bar.close) || bar.low > Math.min(bar.open, bar.close)) {
        issues.push({
          symbol: bar.symbol,
          priceDate: bar.priceDate,
          issueType: 'INVALID_PRICE',
          severity: 'WARNING',
          description: `Inkonsistensi OHLC (High < Low atau Close di luar High-Low) pada ${bar.priceDate}.`,
        });
        rejectedCount++;
        continue;
      }

      if (bar.volume < 0 || !Number.isFinite(bar.volume)) {
        issues.push({
          symbol: bar.symbol,
          priceDate: bar.priceDate,
          issueType: 'INVALID_VOLUME',
          severity: 'WARNING',
          description: `Volume perdagangan tidak valid pada ${bar.priceDate}.`,
        });
        rejectedCount++;
        continue;
      }

      if (prevClose !== null && prevClose > 0) {
        const pctMove = Math.abs(bar.close / prevClose - 1);
        if (pctMove > 0.36) {
          issues.push({
            symbol: bar.symbol,
            priceDate: bar.priceDate,
            issueType: 'OUTLIER',
            severity: 'WARNING',
            description: `Pergerakan harian ${(pctMove * 100).toFixed(1)}% melampaui batas ARA/ARB BEI (35%) pada ${bar.priceDate}; perlu verifikasi stock split.`,
          });
        }
      }

      seenDates.add(bar.priceDate);
      validBars.push(bar);
      prevClose = bar.close;
    }

    return { validBars, issues, rejectedCount };
  }

  static checkStaleness(latestPriceDate: string | null, referenceDate = new Date()): { isStale: boolean; daysOld: number } {
    if (!latestPriceDate) return { isStale: true, daysOld: 999 };
    const latestMs = new Date(`${latestPriceDate}T00:00:00Z`).getTime();
    const refMs = referenceDate.getTime();
    const daysOld = Math.max(0, Math.floor((refMs - latestMs) / 86400000));
    // More than 5 calendar days (accounts for weekends + public holidays) is considered stale
    return { isStale: daysOld > 5, daysOld };
  }
}
