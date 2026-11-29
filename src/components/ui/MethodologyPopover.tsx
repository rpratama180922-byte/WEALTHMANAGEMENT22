import React, { useState, useRef, useEffect } from 'react';
import { Info, X } from 'lucide-react';
import { METRIC_METHODOLOGY_CATALOG } from '../../lib/wealthIntelligence.ts';

export function MethodologyPopover({
  metricId,
  label,
}: {
  metricId: string;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const doc = METRIC_METHODOLOGY_CATALOG.find((m) => m.id === metricId);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  if (!doc) return null;

  return (
    <div ref={wrapRef} className="relative inline-flex items-center">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={`Penjelasan metodologi ${doc.term}`}
        className="inline-flex items-center gap-1 text-[11px] text-[#475569] dark:text-[#8C95AA] hover:text-[#4F5FEF] dark:hover:text-[#8D9BFF] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6C7CFF]/40 rounded px-1 py-0.5"
      >
        <Info className="w-3.5 h-3.5 shrink-0" />
        {label && <span>{label}</span>}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={`Metodologi ${doc.term}`}
          className="absolute right-0 top-full mt-1.5 z-40 w-80 sm:w-96 rounded-lg bg-white dark:bg-[#10131C] border border-[#CBD5E1] dark:border-[#323C54] shadow-lg p-3.5 text-xs text-left space-y-2"
        >
          <div className="flex items-start justify-between gap-2 pb-1.5 border-b border-[#E2E7F0] dark:border-[#232A3B]">
            <div>
              <div className="font-heading font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                {doc.term}
              </div>
              <div className="text-[10px] font-mono text-[#475569] dark:text-[#8C95AA]">
                {doc.englishTerm}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Tutup penjelasan"
              className="p-0.5 text-[#475569] dark:text-[#8C95AA] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <p className="text-[#0F172A] dark:text-[#F1F5F9] leading-relaxed">{doc.plainSummary}</p>
          <div className="px-2.5 py-1.5 rounded bg-[#F1F4F9] dark:bg-[#141824] border border-[#E2E7F0] dark:border-[#232A3B] font-mono text-[11px] text-[#4F5FEF] dark:text-[#8D9BFF] break-words">
            {doc.formula}
          </div>
          <div className="text-[11px] text-[#475569] dark:text-[#8C95AA] space-y-1">
            <div>
              <strong className="text-[#0F172A] dark:text-[#F1F5F9]">Input:</strong> {doc.inputs}
            </div>
            <div>
              <strong className="text-[#0F172A] dark:text-[#F1F5F9]">Keterbatasan:</strong> {doc.limitations}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
