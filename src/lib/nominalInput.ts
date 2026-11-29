export interface NominalFormatOptions {
  allowDecimal?: boolean;
  allowNegative?: boolean;
  maxDecimals?: number;
}

/**
 * Formats a numeric value or raw numeric string with Indonesian dot thousand separators
 * (e.g. 10000000 -> "10.000.000", and when allowDecimal=true, 1250.5 -> "1.250,5").
 */
export function formatDotNumber(
  value: number | string | null | undefined,
  options: NominalFormatOptions = {}
): string {
  if (value === null || value === undefined || value === '') return '';

  const { allowDecimal = false, allowNegative = false, maxDecimals = 4 } = options;

  let rawStr: string;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return '';
    rawStr = String(value);
    if (allowDecimal && rawStr.includes('.')) {
      rawStr = rawStr.replace('.', ',');
    }
  } else {
    rawStr = value.trim();
    if (!rawStr) return '';
  }

  const isNegative = allowNegative && rawStr.startsWith('-');
  // Strip currency prefix / spaces / dots if string already formatted
  const stripped = rawStr.replace(/^-/, '').replace(/[^\d,]/g, '');

  if (!allowDecimal) {
    const digitsOnly = rawStr.replace(/[^\d]/g, '');
    if (!digitsOnly) return isNegative ? '-' : '';
    const trimmedLeading = digitsOnly.replace(/^0+(?=\d)/, '');
    const grouped = trimmedLeading.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return isNegative ? `-${grouped}` : grouped;
  }

  const commaIdx = stripped.indexOf(',');
  const hasTrailingComma = commaIdx !== -1;
  const intPartRaw = commaIdx === -1 ? stripped : stripped.slice(0, commaIdx);
  const decPartRaw = commaIdx === -1 ? '' : stripped.slice(commaIdx + 1).replace(/,/g, '').slice(0, maxDecimals);

  const intClean = intPartRaw ? intPartRaw.replace(/^0+(?=\d)/, '') : hasTrailingComma ? '0' : '';
  if (!intClean && !hasTrailingComma) {
    return isNegative ? '-' : '';
  }

  const intGrouped = intClean.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const suffix = hasTrailingComma ? `,${decPartRaw}` : '';
  return `${isNegative ? '-' : ''}${intGrouped}${suffix}`;
}

/**
 * Parses a dot-formatted input string back into a canonical numeric string (using JS '.' decimal)
 * and a finite number (or null when empty/invalid).
 */
export function parseDotNumber(
  rawInput: string,
  options: NominalFormatOptions = {}
): { rawNumericString: string; numericValue: number | null; displayValue: string } {
  const { allowDecimal = false, allowNegative = false, maxDecimals = 4 } = options;
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { rawNumericString: '', numericValue: null, displayValue: '' };
  }

  const isNegative = allowNegative && trimmed.startsWith('-');
  const body = trimmed.replace(/^-/, '');

  if (!allowDecimal) {
    const digits = body.replace(/[^\d]/g, '');
    if (!digits) {
      return {
        rawNumericString: isNegative ? '-' : '',
        numericValue: null,
        displayValue: isNegative ? '-' : '',
      };
    }
    const cleanDigits = digits.replace(/^0+(?=\d)/, '');
    const canonical = `${isNegative ? '-' : ''}${cleanDigits}`;
    const num = Number(canonical);
    return {
      rawNumericString: canonical,
      numericValue: Number.isFinite(num) ? num : null,
      displayValue: formatDotNumber(canonical, { allowDecimal: false, allowNegative }),
    };
  }

  // With decimals: comma ',' is the decimal separator; '.' is thousand separator.
  // Special heuristic: if there is NO comma and exactly one '.' followed by 1-2 digits at the end
  // (e.g. pasted "250.5" or typed when value came from JS float), treat '.' as decimal.
  let normalized = body;
  if (!normalized.includes(',')) {
    const singleDotMatch = normalized.match(/^(\d+)\.(\d{1,2})$/);
    if (singleDotMatch) {
      normalized = `${singleDotMatch[1]},${singleDotMatch[2]}`;
    }
  }

  const cleaned = normalized.replace(/[^\d,]/g, '');
  const commaIdx = cleaned.indexOf(',');
  const intDigits = (commaIdx === -1 ? cleaned : cleaned.slice(0, commaIdx)).replace(/^0+(?=\d)/, '');
  const decDigits = commaIdx === -1 ? '' : cleaned.slice(commaIdx + 1).replace(/,/g, '').slice(0, maxDecimals);
  const hasComma = commaIdx !== -1;

  if (!intDigits && !hasComma) {
    return {
      rawNumericString: isNegative ? '-' : '',
      numericValue: null,
      displayValue: isNegative ? '-' : '',
    };
  }

  const finalInt = intDigits || '0';
  const canonical = `${isNegative ? '-' : ''}${finalInt}${hasComma && decDigits ? `.${decDigits}` : ''}`;
  const num = Number(canonical);
  const displayValue = formatDotNumber(`${isNegative ? '-' : ''}${finalInt}${hasComma ? `,${decDigits}` : ''}`, {
    allowDecimal: true,
    allowNegative,
    maxDecimals,
  });

  return {
    rawNumericString: canonical,
    numericValue: Number.isFinite(num) ? num : null,
    displayValue,
  };
}

/**
 * Computes the caret position in the newly formatted string by preserving the count
 * of significant tokens (digits, comma, leading minus) before the cursor.
 */
export function computeFormattedCaretPosition(
  rawBeforeChange: string,
  caretBeforeFormat: number,
  formattedValue: string
): number {
  const leftSlice = rawBeforeChange.slice(0, Math.max(0, caretBeforeFormat));
  let significantCount = 0;
  for (const ch of leftSlice) {
    if ((ch >= '0' && ch <= '9') || ch === ',' || ch === '-') {
      significantCount++;
    }
  }

  if (significantCount === 0) return 0;

  let seen = 0;
  for (let i = 0; i < formattedValue.length; i++) {
    const ch = formattedValue[i];
    if ((ch >= '0' && ch <= '9') || ch === ',' || ch === '-') {
      seen++;
      if (seen >= significantCount) {
        return i + 1;
      }
    }
  }
  return formattedValue.length;
}
