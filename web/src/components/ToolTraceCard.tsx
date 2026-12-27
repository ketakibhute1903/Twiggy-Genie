import React, { useState } from 'react';
import { ChevronDown, ChevronRight, ShieldAlert, Wrench, CheckCircle2, AlertCircle } from 'lucide-react';
import type { ToolTraceItem } from '../types';

export function ToolTraceCard({ trace }: { trace: ToolTraceItem }) {
  const [open, setOpen] = useState(false);

  const badgeStyle =
    trace.status === 'blocked'
      ? 'bg-rose-100 text-rose-800 border-rose-200'
      : trace.status === 'error'
        ? 'bg-amber-100 text-amber-800 border-amber-200'
        : 'bg-emerald-100 text-emerald-800 border-emerald-200';

  const Icon =
    trace.status === 'blocked'
      ? ShieldAlert
      : trace.status === 'error'
        ? AlertCircle
        : CheckCircle2;

  return (
    <div
      className={`rounded-xl border text-xs overflow-hidden transition ${
        trace.status === 'blocked'
          ? 'bg-rose-50/60 border-rose-200'
          : 'bg-zinc-50 border-zinc-200/90'
      }`}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full px-3 py-2 flex items-center gap-2 text-left hover:bg-black/[0.02] transition"
      >
        {open ? (
          <ChevronDown className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
        ) : (
          <ChevronRight className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
        )}
        <Wrench className="w-3 h-3 text-zinc-500 shrink-0" />
        <span className="font-mono font-semibold text-zinc-800 shrink-0">{trace.tool}</span>
        <span className={`px-1.5 py-0.5 rounded-md border text-[10px] font-bold uppercase flex items-center gap-1 shrink-0 ${badgeStyle}`}>
          <Icon className="w-2.5 h-2.5" />
          {trace.status === 'blocked' ? 'BLOCKED' : trace.status}
        </span>
        <span className="text-zinc-500 truncate flex-1">{trace.summary}</span>
        <span className="font-mono text-[10px] text-zinc-400 shrink-0">{trace.duration_ms}ms</span>
      </button>

      {open && (
        <div className="px-3 pb-2.5 pt-1 border-t border-zinc-200/70 space-y-2 bg-white/70">
          <div>
            <div className="text-[10px] font-bold uppercase text-zinc-400 mb-0.5">Arguments</div>
            <pre className="font-mono text-[11px] bg-zinc-900 text-zinc-100 rounded-lg p-2 overflow-x-auto max-h-36">
              {JSON.stringify(trace.args, null, 2)}
            </pre>
          </div>
          {trace.result !== undefined && (
            <div>
              <div className="text-[10px] font-bold uppercase text-zinc-400 mb-0.5">Output</div>
              <pre className="font-mono text-[11px] bg-zinc-900 text-emerald-200 rounded-lg p-2 overflow-x-auto max-h-48">
                {JSON.stringify(trace.result, null, 2)}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
