import { useEffect, useState } from 'react';
import type { PendingConfirmation } from '../types';

interface ConfirmModalProps {
  pending: PendingConfirmation;
  onRespond: (approve: boolean) => Promise<void>;
}

const TOTAL_COUNTDOWN_S = 60;

export function ConfirmModal({ pending, onRespond }: ConfirmModalProps) {
  const [secondsLeft, setSecondsLeft] = useState<number>(() =>
    Math.max(0, Math.ceil((pending.expiresAt - Date.now()) / 1000))
  );
  const [submitting, setSubmitting] = useState<'approve' | 'deny' | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setError(null);
    setSubmitting(null);
    const update = () => {
      const remaining = Math.max(0, Math.ceil((pending.expiresAt - Date.now()) / 1000));
      setSecondsLeft(remaining);
    };
    update();
    const timer = window.setInterval(update, 250);
    return () => {
      window.clearInterval(timer);
    };
  }, [pending.actionId, pending.expiresAt]);

  async function handleDecision(approve: boolean) {
    if (submitting !== null || secondsLeft <= 0) return;
    setSubmitting(approve ? 'approve' : 'deny');
    setError(null);
    try {
      await onRespond(approve);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setSubmitting(null);
    }
  }

  const pct = Math.max(0, Math.min(100, (secondsLeft / TOTAL_COUNTDOWN_S) * 100));
  const urgent = secondsLeft <= 15;
  const expired = secondsLeft <= 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="aura-confirm-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-xl rounded-2xl border-2 border-amber-400 bg-slate-900 shadow-[0_0_50px_rgba(245,158,11,0.28)]">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-amber-400/40 bg-amber-500/15 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="h-3 w-3 rounded-full bg-amber-400 animate-pulse" aria-hidden="true" />
            <h2
              id="aura-confirm-title"
              className="text-base font-extrabold uppercase tracking-wider text-amber-200"
            >
              Safety Gate · Approval Required
            </h2>
          </div>
          <span
            className={`rounded-md border px-2.5 py-1 font-mono text-sm font-extrabold tabular-nums ${
              urgent
                ? 'border-rose-400 bg-rose-500/25 text-rose-100'
                : 'border-amber-400/70 bg-slate-950/70 text-amber-200'
            }`}
          >
            {expired ? 'EXPIRED' : `${secondsLeft}s`}
          </span>
        </div>

        {/* Countdown bar */}
        <div className="h-1.5 w-full bg-slate-800">
          <div
            className={`h-full transition-all duration-200 ${urgent ? 'bg-rose-400' : 'bg-amber-400'}`}
            style={{ width: `${pct}%` }}
          />
        </div>

        {/* Action details */}
        <div className="space-y-4 px-5 py-5">
          <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-slate-700 bg-slate-950/80 p-3">
              <dt className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Tool
              </dt>
              <dd className="mt-1 font-mono text-base font-bold text-amber-300">
                {pending.tool}
              </dd>
            </div>

            <div className="rounded-lg border border-slate-700 bg-slate-950/80 p-3">
              <dt className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Target PID
              </dt>
              <dd className="mt-1 font-mono text-base font-bold text-white">
                {pending.pid !== null ? pending.pid : 'N/A'}
              </dd>
            </div>

            <div className="rounded-lg border border-slate-700 bg-slate-950/80 p-3 sm:col-span-2">
              <dt className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Process / Command Name
              </dt>
              <dd className="mt-1 font-mono text-base font-bold text-white">
                {pending.name}
              </dd>
            </div>

            <div className="rounded-lg border border-slate-700 bg-slate-950/80 p-3 sm:col-span-2">
              <dt className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Reason
              </dt>
              <dd className="mt-1 text-sm leading-relaxed text-slate-100">
                {pending.reason}
              </dd>
            </div>
          </dl>

          <p className="text-xs text-slate-400">
            Timeout or Deny blocks this <span className="font-mono text-slate-200">{pending.tool}</span>{' '}
            target for the remainder of the run. On Approve, PID safety guards run again before execution.
          </p>

          {error && (
            <p
              role="alert"
              className="rounded-lg border border-rose-500/60 bg-rose-500/20 px-3 py-2 font-mono text-xs text-rose-100"
            >
              {error}
            </p>
          )}
        </div>

        {/* Actions */}
        <div className="flex items-center justify-end gap-3 border-t border-slate-800 bg-slate-950/50 px-5 py-4">
          <button
            type="button"
            disabled={submitting !== null || expired}
            onClick={() => {
              void handleDecision(false);
            }}
            className="min-w-[120px] rounded-lg border-2 border-slate-500 bg-slate-800 px-5 py-2.5 text-sm font-extrabold uppercase tracking-wider text-white transition hover:border-slate-300 hover:bg-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-300 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting === 'deny' ? 'Denying...' : 'Deny'}
          </button>

          <button
            type="button"
            disabled={submitting !== null || expired}
            onClick={() => {
              void handleDecision(true);
            }}
            className="min-w-[120px] rounded-lg border-2 border-rose-300 bg-rose-600 px-5 py-2.5 text-sm font-extrabold uppercase tracking-wider text-white transition hover:bg-rose-500 focus:outline-none focus:ring-2 focus:ring-rose-300 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting === 'approve' ? 'Approving...' : 'Approve'}
          </button>
        </div>
      </div>
    </div>
  );
}
