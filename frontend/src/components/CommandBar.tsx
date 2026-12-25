import { useState, type FormEvent } from 'react';
import { VIVA_PRESETS } from '../types';

interface CommandBarProps {
  isRunning: boolean;
  isSubmitting: boolean;
  bridgeAvailable: boolean;
  submitError: string | null;
  onSubmit: (goal: string) => Promise<void>;
}

const PRESET_TAGS = ['Ch.5', 'Ch.6', 'Ch.7', 'Ch.8'] as const;

export function CommandBar({
  isRunning,
  isSubmitting,
  bridgeAvailable,
  submitError,
  onSubmit,
}: CommandBarProps) {
  const [goal, setGoal] = useState('');
  const locked = isRunning || isSubmitting || !bridgeAvailable;

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const trimmed = goal.trim();
    if (!trimmed || locked) return;
    await onSubmit(trimmed);
    setGoal('');
  }

  async function handlePreset(preset: string) {
    if (locked) return;
    setGoal(preset);
    await onSubmit(preset);
    setGoal('');
  }

  return (
    <footer className="shrink-0 rounded-xl border border-slate-700/90 bg-slate-900/95 p-3.5">
      {/* Viva preset chips */}
      <div className="mb-2.5 flex flex-wrap items-center gap-2">
        <span className="mr-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">
          Presets
        </span>
        {VIVA_PRESETS.map((preset, idx) => (
          <button
            key={preset}
            type="button"
            disabled={locked}
            onClick={() => {
              void handlePreset(preset);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-600/90 bg-slate-800/90 px-2.5 py-1.5 text-left text-xs font-medium text-slate-100 transition hover:border-cyan-400/70 hover:bg-slate-800 hover:text-white focus:outline-none focus:ring-2 focus:ring-cyan-400/60 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <span className="font-mono text-[10px] font-bold text-cyan-300">
              {PRESET_TAGS[idx]}
            </span>
            <span>{preset}</span>
          </button>
        ))}
      </div>

      {/* Goal input form */}
      <form onSubmit={(e) => void handleSubmit(e)} className="flex items-center gap-2.5">
        <label htmlFor="aura-goal-input" className="sr-only">
          Diagnostic goal
        </label>
        <div className="relative flex-1">
          <input
            id="aura-goal-input"
            type="text"
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            disabled={locked}
            maxLength={2000}
            autoComplete="off"
            placeholder={
              !bridgeAvailable
                ? 'Electron IPC bridge unavailable (window.aura missing).'
                : isRunning
                  ? 'Agent run in progress — wait for completion before submitting another goal...'
                  : 'Enter an OS diagnostic goal and press Enter...'
            }
            className="w-full rounded-lg border border-slate-600 bg-slate-950 px-4 py-2.5 font-mono text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none focus:ring-2 focus:ring-cyan-400/40 disabled:cursor-not-allowed disabled:opacity-60"
          />
        </div>

        <button
          type="submit"
          disabled={locked || !goal.trim()}
          className="inline-flex min-w-[116px] items-center justify-center gap-2 rounded-lg border border-cyan-400/70 bg-cyan-500 px-4 py-2.5 text-sm font-bold text-slate-950 transition hover:bg-cyan-400 focus:outline-none focus:ring-2 focus:ring-cyan-300 disabled:cursor-not-allowed disabled:border-slate-700 disabled:bg-slate-800 disabled:text-slate-400"
        >
          {isRunning || isSubmitting ? (
            <>
              <span
                className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-slate-500 border-t-slate-200"
                aria-hidden="true"
              />
              <span>{isSubmitting ? 'Sending' : 'Running'}</span>
            </>
          ) : (
            <span>Run Goal</span>
          )}
        </button>
      </form>

      {submitError && (
        <p
          role="alert"
          className="mt-2 rounded border border-rose-500/50 bg-rose-500/15 px-3 py-1.5 font-mono text-xs text-rose-200"
        >
          {submitError}
        </p>
      )}
    </footer>
  );
}
