import { useEffect, useState } from 'react';
import type { PendingConfirmation } from '../types';
import { SnowCapTrim, WarningTriangleIcon } from './FestiveArt';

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
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#040B1D]/80 p-4 backdrop-blur-sm"
    >
      <div className="aura-glass-panel relative w-full max-w-xl rounded-2xl border-2 border-[#E8CFA3]/80 shadow-[0_0_55px_rgba(255,170,34,0.22),0_20px_50px_rgba(2,7,20,0.85)]">
        <SnowCapTrim side="left" size="modal" />
        <SnowCapTrim side="right" size="modal" />

        <div className="overflow-hidden rounded-[14px]">
          {/* Header */}
          <div className="flex items-center justify-between gap-3 border-b border-[#E8CFA3]/30 bg-gradient-to-r from-[#2D1E0A]/90 via-[#1B1F3B]/90 to-[#2D131D]/90 px-5 py-4">
            <div className="flex items-center gap-2.5">
              <WarningTriangleIcon className="h-5 w-5" />
              <h2
                id="aura-confirm-title"
                className="text-base font-extrabold uppercase tracking-wider text-[#FFF0D8]"
              >
                Safety Gate · Approval Required
              </h2>
            </div>
            <span
              className={`rounded-full px-3 py-1 font-mono text-sm font-extrabold tabular-nums ${
                urgent
                  ? 'bg-[#D92332] text-white shadow-[0_0_12px_rgba(217,35,50,0.55)]'
                  : 'bg-[#FFAA22] text-[#17213A] shadow-[0_0_10px_rgba(255,170,34,0.4)]'
              }`}
            >
              {expired ? 'EXPIRED' : `${secondsLeft}s`}
            </span>
          </div>

          {/* 60s countdown bar */}
          <div className="h-2 w-full bg-[#07132F]">
            <div
              className={`h-full transition-all duration-200 ${
                urgent
                  ? 'bg-gradient-to-r from-[#B81624] to-[#F24150]'
                  : 'bg-gradient-to-r from-[#E08A00] to-[#FFC653]'
              }`}
              style={{ width: `${pct}%` }}
            />
          </div>

          {/* Action details */}
          <div className="space-y-4 px-5 py-5">
            <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-[#E8CFA3]/25 bg-[#06122B]/85 p-3">
                <dt className="text-[11px] font-bold uppercase tracking-wider text-[#B8C7E2]">
                  Tool
                </dt>
                <dd className="mt-1 font-mono text-base font-bold text-[#FFCA66]">
                  {pending.tool}
                </dd>
              </div>

              <div className="rounded-xl border border-[#E8CFA3]/25 bg-[#06122B]/85 p-3">
                <dt className="text-[11px] font-bold uppercase tracking-wider text-[#B8C7E2]">
                  Target PID
                </dt>
                <dd className="mt-1 font-mono text-base font-bold text-[#FFF5E1]">
                  {pending.pid !== null ? pending.pid : 'N/A'}
                </dd>
              </div>

              <div className="rounded-xl border border-[#E8CFA3]/25 bg-[#06122B]/85 p-3 sm:col-span-2">
                <dt className="text-[11px] font-bold uppercase tracking-wider text-[#B8C7E2]">
                  Process / Command Name
                </dt>
                <dd className="mt-1 font-mono text-base font-bold text-[#FFF5E1]">
                  {pending.name}
                </dd>
              </div>

              <div className="rounded-xl border border-[#E8CFA3]/25 bg-[#06122B]/85 p-3 sm:col-span-2">
                <dt className="text-[11px] font-bold uppercase tracking-wider text-[#B8C7E2]">
                  Reason
                </dt>
                <dd className="mt-1 text-sm leading-relaxed text-[#FFF0D8]">
                  {pending.reason}
                </dd>
              </div>
            </dl>

            <p className="text-xs text-[#C7D4EC]">
              Timeout or Deny blocks this{' '}
              <span className="font-mono font-semibold text-[#FFF0D8]">{pending.tool}</span>{' '}
              target for the remainder of the run. On Approve, PID safety guards run again before execution.
            </p>

            {error && (
              <p
                role="alert"
                className="rounded-lg border border-[#D92332]/70 bg-[#3B101C]/90 px-3 py-2 font-mono text-xs text-[#FFE4E6]"
              >
                {error}
              </p>
            )}
          </div>

          {/* Actions */}
          <div className="flex items-center justify-end gap-3 border-t border-[#E8CFA3]/25 bg-[#07132F]/80 px-5 py-4">
            <button
              type="button"
              disabled={submitting !== null || expired}
              onClick={() => {
                void handleDecision(false);
              }}
              className="min-w-[124px] rounded-xl border border-[#E8CFA3]/45 bg-[#1B2C4E] px-5 py-2.5 text-sm font-extrabold uppercase tracking-wider text-[#FFF0D8] transition hover:border-[#FFF0D8]/80 hover:bg-[#253B66] focus:outline-none focus:ring-2 focus:ring-[#E8CFA3]/60 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting === 'deny' ? 'Denying...' : 'Deny'}
            </button>

            <button
              type="button"
              disabled={submitting !== null || expired}
              onClick={() => {
                void handleDecision(true);
              }}
              className="min-w-[124px] rounded-xl border border-[#FFD19C]/75 bg-gradient-to-b from-[#EC3344] to-[#C11625] px-5 py-2.5 text-sm font-extrabold uppercase tracking-wider text-white shadow-[0_6px_18px_rgba(217,35,50,0.45)] transition hover:from-[#F63F50] hover:to-[#CE1B2B] focus:outline-none focus:ring-2 focus:ring-[#FFD19C]/80 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting === 'approve' ? 'Approving...' : 'Approve'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
