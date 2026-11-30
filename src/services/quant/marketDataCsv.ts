export interface CsvMarketBar {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  adjClose: number;
  volume: number;
}

export interface CsvRejectedRow {
  line: number;
  reason: string;
}

export interface CsvMarketDataResult {
  bars: CsvMarketBar[];
  rejectedRows: CsvRejectedRow[];
  rowsTotal: number;
}

export class CsvMarketDataError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CsvMarketDataError';
  }
}

function parseCsvRows(csv: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;

  for (let i = 0; i < csv.length; i++) {
    const char = csv[i];
    if (char === '"') {
      if (quoted && csv[i + 1] === '"') {
        field += '"';
        i++;
      } else if (quoted || field.length === 0) {
        quoted = !quoted;
      } else {
        throw new CsvMarketDataError(`Tanda kutip tidak valid pada karakter ${i + 1}.`);
      }
    } else if (!quoted && char === ',') {
      row.push(field.trim());
      field = '';
    } else if (!quoted && (char === '\n' || char === '\r')) {
      if (char === '\r' && csv[i + 1] === '\n') i++;
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      field = '';
    } else {
      field += char;
    }
  }

  if (quoted) throw new CsvMarketDataError('CSV berisi tanda kutip yang tidak berpasangan.');
  row.push(field.trim());
  if (row.some((cell) => cell.length > 0)) rows.push(row);
  return rows;
}

function normalizeHeader(value: string): string {
  return value.trim().replace(/^\uFEFF/, '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function parseFiniteNumber(value: string): number | null {
  if (!value || !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value)) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function parseMarketDataCsv(csv: string, maxRows = 10_000): CsvMarketDataResult {
  if (!csv.trim()) throw new CsvMarketDataError('CSV kosong.');
  if (!Number.isInteger(maxRows) || maxRows < 1) throw new CsvMarketDataError('Batas jumlah bar tidak valid.');

  const rows = parseCsvRows(csv.replace(/^\uFEFF/, ''));
  if (rows.length < 2) throw new CsvMarketDataError('CSV harus berisi header dan minimal satu bar.');

  const aliases: Record<string, string> = {
    timestamp: 'date',
    adjustedclose: 'adjclose',
  };
  const headers = rows[0].map((header) => aliases[normalizeHeader(header)] ?? normalizeHeader(header));
  const required = ['date', 'open', 'high', 'low', 'close', 'adjclose', 'volume'];
  const indexes = new Map<string, number>();
  headers.forEach((header, index) => {
    if (indexes.has(header)) throw new CsvMarketDataError(`Kolom "${header}" muncul lebih dari sekali.`);
    indexes.set(header, index);
  });
  const missing = required.filter((header) => !indexes.has(header));
  if (missing.length > 0) {
    throw new CsvMarketDataError(`Kolom wajib tidak ditemukan: ${missing.join(', ')}.`);
  }

  const dataRows = rows.slice(1);
  if (dataRows.length > maxRows) {
    throw new CsvMarketDataError(`CSV melebihi batas ${maxRows.toLocaleString('id-ID')} bar.`);
  }

  const bars: CsvMarketBar[] = [];
  const rejectedRows: CsvRejectedRow[] = [];

  dataRows.forEach((cells, index) => {
    const line = index + 2;
    if (cells.length !== headers.length) {
      rejectedRows.push({ line, reason: 'Jumlah kolom tidak sesuai header.' });
      return;
    }

    const date = cells[indexes.get('date')!];
    if (!isCalendarDate(date)) {
      rejectedRows.push({ line, reason: 'Tanggal harus berupa tanggal kalender YYYY-MM-DD yang valid.' });
      return;
    }

    const values = ['open', 'high', 'low', 'close', 'adjclose', 'volume'].map((key) =>
      parseFiniteNumber(cells[indexes.get(key)!])
    );
    if (values.some((value) => value === null)) {
      rejectedRows.push({ line, reason: 'Harga dan volume harus berupa angka finite tanpa pemisah ribuan.' });
      return;
    }

    const [open, high, low, close, adjClose, volume] = values as number[];
    bars.push({ date, open, high, low, close, adjClose, volume });
  });

  return { bars, rejectedRows, rowsTotal: dataRows.length };
}
