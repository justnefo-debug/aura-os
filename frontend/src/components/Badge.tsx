import type { HudMode } from '../types';

interface BadgeProps {
  mode: HudMode;
}

export function Badge({ mode }: BadgeProps) {
  const modeStyle =
    mode === 'OFFLINE'
      ? 'border-amber-300 bg-amber-500/95 text-slate-950 shadow-[0_0_16px_rgba(245,158,11,0.45)]'
      : mode === 'MOCK'
        ? 'border-cyan-400/60 bg-cyan-500/15 text-cyan-200'
        : 'border-emerald-400/60 bg-emerald-500/15 text-emerald-200';

  const dotStyle =
    mode === 'OFFLINE'
      ? 'bg-slate-950 animate-pulse'
      : mode === 'MOCK'
        ? 'bg-cyan-300'
        : 'bg-emerald-400';

  const label = mode === 'OFFLINE' ? 'OFFLINE MODE' : mode;

  return (
    <div className="flex items-center gap-3">
      <div
        role="status"
        aria-live="polite"
        className={`inline-flex items-center gap-2 rounded-md border px-3 py-1.5 text-xs font-extrabold tracking-wider ${modeStyle}`}
      >
        <span className={`h-2 w-2 rounded-full ${dotStyle}`} aria-hidden="true" />
        <span>{label}</span>
      </div>

      <div className="hidden sm:inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900/90 px-2.5 py-1.5 text-xs text-slate-300">
        <span className="text-slate-400">Toggle</span>
        <kbd className="rounded border border-slate-600 bg-slate-800 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-100">
          Ctrl+Shift+Space
        </kbd>
      </div>
    </div>
  );
}
