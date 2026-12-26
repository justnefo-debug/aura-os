import type { HudMode } from '../types';
import { EqualizerBars } from './FestiveArt';

interface BadgeProps {
  mode: HudMode;
  telemetryTimestamp: number | null;
}

function formatUpdatedAt(timestampSec: number): string {
  return new Date(timestampSec * 1000).toLocaleTimeString('en-GB', { hour12: false });
}

export function Badge({ mode, telemetryTimestamp }: BadgeProps) {
  const modePillClass =
    mode === 'OFFLINE'
      ? 'border border-[#FFAA22]/90 bg-[#FFAA22] px-2.5 py-0.5 text-[#17213A] shadow-[0_0_16px_rgba(255,170,34,0.45)]'
      : mode === 'MOCK'
        ? 'text-[#7DD3FC]'
        : 'text-[#FFF0D8]';

  const modeDotClass =
    mode === 'OFFLINE'
      ? 'bg-[#17213A] animate-pulse'
      : mode === 'MOCK'
        ? 'bg-[#38BDF8] shadow-[0_0_8px_rgba(56,189,248,0.7)]'
        : 'bg-[#2EE59D] shadow-[0_0_10px_rgba(46,229,157,0.8)]';

  const label = mode === 'OFFLINE' ? 'OFFLINE MODE' : mode;

  return (
    <div className="flex flex-wrap items-center gap-2.5">
      {/* Combined telemetry + live mode pill */}
      <div className="aura-header-pill inline-flex items-center gap-3.5 rounded-full px-4 py-1.5 text-xs">
        <div className="inline-flex items-center gap-2 font-mono text-[#E7EEF9]">
          <span
            className={`h-2.5 w-2.5 rounded-full ${
              telemetryTimestamp !== null
                ? 'bg-[#2EE59D] shadow-[0_0_9px_rgba(46,229,157,0.75)]'
                : 'bg-[#FFAA22] animate-pulse shadow-[0_0_8px_rgba(255,170,34,0.65)]'
            }`}
            aria-hidden="true"
          />
          <span className="tabular-nums">
            {telemetryTimestamp !== null
              ? `Telemetry ${formatUpdatedAt(telemetryTimestamp)}`
              : 'Waiting for telemetry'}
          </span>
        </div>

        <span className="h-4 w-px bg-[#E8CFA3]/30" aria-hidden="true" />

        <div
          role="status"
          aria-live="polite"
          className={`inline-flex items-center gap-2 rounded-full font-extrabold tracking-wider ${modePillClass}`}
        >
          <span className={`h-2.5 w-2.5 rounded-full ${modeDotClass}`} aria-hidden="true" />
          <span>{label}</span>
          {mode === 'LIVE' && <EqualizerBars />}
        </div>
      </div>

      {/* Hotkey hint pill */}
      <div className="aura-header-pill hidden items-center gap-2 rounded-full px-3.5 py-1.5 text-xs sm:inline-flex">
        <span className="text-[#C7D4EC]">Toggle</span>
        <kbd className="font-mono text-[11px] font-bold tracking-tight text-[#FFF0D8]">
          Ctrl+Shift+Space
        </kbd>
      </div>
    </div>
  );
}
