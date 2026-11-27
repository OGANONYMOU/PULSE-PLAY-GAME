import React, { useMemo, useState } from 'react';
import { CheckCircle2, AlertTriangle, XCircle, ChevronDown, ChevronUp, ShieldCheck } from 'lucide-react';
import { scanTournamentProblems, type TournamentScanInput } from '@/lib/tournament/problemScanner';

interface HostChecklistBarProps {
  tournament: TournamentScanInput;
}

/**
 * HostChecklistBar — automated pre-launch problem scanner for tournament organizers.
 * Surfaces configuration blockers (inverted check-in, prize > fees, unseeded bracket)
 * before players hit friction.
 */
export function HostChecklistBar({ tournament }: HostChecklistBarProps): React.ReactElement {
  const [expanded, setExpanded] = useState(false);
  const report = useMemo(() => scanTournamentProblems(tournament), [tournament]);

  const errors = report.issues.filter((i) => i.severity === 'error');
  const warnings = report.issues.filter((i) => i.severity === 'warning');

  return (
    <div
      className={`rounded-2xl border p-4 transition-colors ${
        errors.length > 0
          ? 'bg-rose-500/10 border-rose-500/40'
          : warnings.length > 0
            ? 'bg-amber-500/10 border-amber-500/35'
            : 'bg-emerald-500/10 border-emerald-500/35'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div
            className={`w-9 h-9 rounded-xl flex items-center justify-center ${
              errors.length > 0
                ? 'bg-rose-500/20 text-rose-300'
                : warnings.length > 0
                  ? 'bg-amber-500/20 text-amber-300'
                  : 'bg-emerald-500/20 text-emerald-300'
            }`}
          >
            {errors.length > 0 ? (
              <XCircle className="w-5 h-5" />
            ) : warnings.length > 0 ? (
              <AlertTriangle className="w-5 h-5" />
            ) : (
              <ShieldCheck className="w-5 h-5" />
            )}
          </div>
          <div>
            <p className="font-orbitron text-xs sm:text-sm font-bold text-white">
              Host Readiness: {report.readinessScore}%{' '}
              <span className="text-white/60 font-sans font-normal">
                · {report.readyToLaunch ? 'Ready to run' : `${errors.length} blocker(s) found`}
              </span>
            </p>
            <p className="text-[11px] text-white/65">
              {report.issues.length === 0
                ? 'All tournament checks passed — rules, schedule, and economy look clean.'
                : `${errors.length} error(s), ${warnings.length} warning(s) detected by pre-launch scanner.`}
            </p>
          </div>
        </div>

        {report.issues.length > 0 && (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="text-xs font-semibold text-white/80 hover:text-white inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white/5 border border-white/10"
          >
            {expanded ? 'Hide checks' : 'Inspect issues'}
            {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        )}
      </div>

      {expanded && report.issues.length > 0 && (
        <ul className="mt-3 pt-3 border-t border-white/10 space-y-2">
          {report.issues.map((issue) => (
            <li key={issue.code} className="flex items-start gap-2 text-xs">
              {issue.severity === 'error' ? (
                <XCircle className="w-4 h-4 text-rose-400 flex-shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-amber-400 flex-shrink-0 mt-0.5" />
              )}
              <div>
                <p className="font-semibold text-white">{issue.message}</p>
                <p className="text-white/60">{issue.fixHint}</p>
              </div>
            </li>
          ))}
        </ul>
      )}

      {report.issues.length === 0 && (
        <div className="sr-only">
          <CheckCircle2 className="w-4 h-4" />
        </div>
      )}
    </div>
  );
}
