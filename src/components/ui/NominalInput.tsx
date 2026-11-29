import React, { useRef, useState, useEffect, useLayoutEffect } from 'react';
import {
  formatDotNumber,
  parseDotNumber,
  computeFormattedCaretPosition,
  type NominalFormatOptions,
} from '../../lib/nominalInput.ts';

export interface NominalInputProps
  extends Omit<
    React.InputHTMLAttributes<HTMLInputElement>,
    'type' | 'value' | 'onChange' | 'inputMode'
  > {
  value: number | string | null | undefined;
  onValueChange: (numericValue: number | null, rawNumericString: string) => void;
  allowDecimal?: boolean;
  allowNegative?: boolean;
  maxDecimals?: number;
  min?: number;
  max?: number;
}

export function NominalInput({
  value,
  onValueChange,
  allowDecimal = false,
  allowNegative = false,
  maxDecimals = 4,
  min,
  max,
  onBlur,
  onFocus,
  className = '',
  ...rest
}: NominalInputProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const pendingCaretRef = useRef<number | null>(null);
  const isFocusedRef = useRef(false);

  const opts: NominalFormatOptions = { allowDecimal, allowNegative, maxDecimals };

  const formatExternal = (val: number | string | null | undefined): string => {
    if (val === null || val === undefined || val === '') return '';
    return formatDotNumber(val, opts);
  };

  const [displayValue, setDisplayValue] = useState<string>(() => formatExternal(value));

  useEffect(() => {
    const nextFormatted = formatExternal(value);
    setDisplayValue((prev) => {
      if (!isFocusedRef.current) return nextFormatted;
      // When focused, avoid clobbering trailing comma like "1.000,"
      const prevParsed = parseDotNumber(prev, opts);
      const nextParsed = parseDotNumber(nextFormatted, opts);
      if (
        prevParsed.numericValue === nextParsed.numericValue &&
        allowDecimal &&
        prev.endsWith(',')
      ) {
        return prev;
      }
      if (prev === nextFormatted) return prev;
      return nextFormatted;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, allowDecimal, allowNegative, maxDecimals]);

  useLayoutEffect(() => {
    if (pendingCaretRef.current !== null && inputRef.current) {
      const pos = Math.min(pendingCaretRef.current, inputRef.current.value.length);
      try {
        inputRef.current.setSelectionRange(pos, pos);
      } catch {
        // ignore selection errors on unsupported elements
      }
      pendingCaretRef.current = null;
    }
  }, [displayValue]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    const caret = e.target.selectionStart ?? raw.length;
    const parsed = parseDotNumber(raw, opts);

    pendingCaretRef.current = computeFormattedCaretPosition(raw, caret, parsed.displayValue);
    setDisplayValue(parsed.displayValue);
    onValueChange(parsed.numericValue, parsed.rawNumericString);
  };

  const handleBlur = (e: React.FocusEvent<HTMLInputElement>) => {
    isFocusedRef.current = false;
    const parsed = parseDotNumber(displayValue, opts);
    if (parsed.numericValue !== null) {
      let clamped = parsed.numericValue;
      if (typeof min === 'number' && clamped < min) clamped = min;
      if (typeof max === 'number' && clamped > max) clamped = max;
      if (clamped !== parsed.numericValue) {
        const clampedDisplay = formatDotNumber(clamped, opts);
        setDisplayValue(clampedDisplay);
        onValueChange(clamped, String(clamped));
      } else {
        setDisplayValue(formatDotNumber(parsed.numericValue, opts));
      }
    } else {
      setDisplayValue('');
    }
    onBlur?.(e);
  };

  const handleFocus = (e: React.FocusEvent<HTMLInputElement>) => {
    isFocusedRef.current = true;
    onFocus?.(e);
  };

  return (
    <input
      ref={inputRef}
      type="text"
      inputMode={allowDecimal ? 'decimal' : 'numeric'}
      autoComplete="off"
      value={displayValue}
      onChange={handleChange}
      onBlur={handleBlur}
      onFocus={handleFocus}
      className={className}
      {...rest}
    />
  );
}
