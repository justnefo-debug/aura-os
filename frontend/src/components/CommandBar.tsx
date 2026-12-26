import { useState, type FormEvent } from 'react';
import { VIVA_PRESETS } from '../types';
import { ChristmasTreeArt, GiftBoxArt, PlayTriangleIcon, SantaHatOverlay } from './FestiveArt';

interface CommandBarProps {
  isRunning: boolean;
  isSubmitting: boolean;
  bridgeAvailable: boolean;
  submitError: string | null;
  onSubmit: (goal: string) => Promise<void>;
}

const PRESET_TAGS = ['ch.5', 'ch.6', 'ch.7', 'ch.8'] as const;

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
    <footer className="relative z-20 flex shrink-0 flex-col gap-2.5">
      {/* Viva presets row */}
      <div className="flex flex-wrap items-center gap-2 lg:flex-nowrap">
        <div className="inline-flex shrink-0 items-center gap-1.5 pr-1">
          <GiftBoxArt variant="mini" className="h-6 w-6 drop-shadow-[0_2px_4px_rgba(0,0,0,0.5)]" />
          <span className="text-[11.5px] font-extrabold uppercase tracking-wider text-[#FFF0D8]">
            Presets
          </span>
        </div>

        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 lg:flex-nowrap">
          {VIVA_PRESETS.map((preset, idx) => (
            <button
              key={preset}
              type="button"
              disabled={locked}
              onClick={() => {
                void handlePreset(preset);
              }}
              className="inline-flex min-w-0 items-center gap-1.5 rounded-full border border-[#E8CFA3]/42 bg-[#0A1838]/86 px-3 py-1.5 text-left text-xs font-medium text-[#FFF0D8] shadow-[0_4px_12px_rgba(2,7,20,0.45)] transition hover:border-[#FFAA22]/80 hover:bg-[#11264F]/95 hover:text-white focus:outline-none focus:ring-2 focus:ring-[#FFAA22]/60 disabled:cursor-not-allowed disabled:opacity-45 lg:flex-1"
            >
              <span
                className="h-2 w-2 shrink-0 rounded-full bg-[#2EE59D] shadow-[0_0_6px_rgba(46,229,157,0.75)]"
                aria-hidden="true"
              />
              <span className="shrink-0 font-mono text-[11px] font-bold text-[#6EE7B7]">
                {PRESET_TAGS[idx]}
              </span>
              <span className="truncate">{preset}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Diagnostic goal input row */}
      <form onSubmit={(e) => void handleSubmit(e)} className="relative flex items-center gap-3">
        <label htmlFor="aura-goal-input" className="sr-only">
          Diagnostic goal
        </label>

        <div className="relative flex-1">
          <ChristmasTreeArt className="pointer-events-none absolute -bottom-0.5 -left-2 z-20 h-[56px] w-[44px] drop-shadow-[0_4px_8px_rgba(2,7,20,0.65)]" />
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
            className="w-full rounded-xl border border-[#E8CFA3]/45 bg-[#091532]/90 py-3 pr-4 pl-11 text-sm text-[#FFF0D8] shadow-[inset_0_2px_8px_rgba(2,7,20,0.65),0_6px_18px_rgba(2,7,20,0.5)] placeholder:text-[#8FA2C7] focus:border-[#FFAA22]/85 focus:outline-none focus:ring-2 focus:ring-[#FFAA22]/35 disabled:cursor-not-allowed disabled:opacity-65"
          />
        </div>

        <div className="relative shrink-0">
          <button
            type="submit"
            disabled={locked || !goal.trim()}
            className="inline-flex min-w-[144px] items-center justify-center gap-2 rounded-xl border border-[#FF9AA3]/60 bg-gradient-to-b from-[#EC3344] to-[#C11625] px-6 py-3 text-sm font-extrabold tracking-wide text-white shadow-[0_6px_22px_rgba(217,35,50,0.48),inset_0_1px_0_rgba(255,255,255,0.28)] transition hover:from-[#F63F50] hover:to-[#CE1B2B] focus:outline-none focus:ring-2 focus:ring-[#FFD19C]/75 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isRunning || isSubmitting ? (
              <>
                <span
                  className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/40 border-t-white"
                  aria-hidden="true"
                />
                <span>{isSubmitting ? 'Sending' : 'Running'}</span>
              </>
            ) : (
              <>
                <PlayTriangleIcon className="h-3.5 w-3.5" />
                <span>Run Goal</span>
              </>
            )}
          </button>
          <SantaHatOverlay className="pointer-events-none absolute -top-5 -right-2.5 z-30 h-9 w-11 drop-shadow-[0_3px_5px_rgba(2,7,20,0.55)]" />
        </div>
      </form>

      {submitError && (
        <p
          role="alert"
          className="rounded-lg border border-[#D92332]/70 bg-[#3B101C]/90 px-3 py-1.5 font-mono text-xs text-[#FFE4E6]"
        >
          {submitError}
        </p>
      )}
    </footer>
  );
}
