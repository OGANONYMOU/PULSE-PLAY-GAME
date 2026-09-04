import { Info } from 'lucide-react';
import { useIsRealMoneyMode } from '@/lib/killSwitch';

/**
 * Shown on wallet / tournament surfaces whenever the platform is in PLAY_MONEY
 * mode (the default). Makes the economics honest: no cash value, no withdrawal.
 * Renders nothing once the server is authoritatively in REAL_MONEY mode.
 */
export function BetaModeNotice({ className = '' }: { className?: string }): React.ReactElement | null {
  const realMoney = useIsRealMoneyMode();
  if (realMoney) return null;
  return (
    <div className={`flex items-start gap-2 rounded-xl bg-cyan-500/10 border border-cyan-500/25 px-3 py-2 text-xs text-cyan-200/90 ${className}`}>
      <Info className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" />
      <span>
        <strong className="font-semibold">Beta.</strong> PulsePoints are play credits — they have
        no cash value, cannot be purchased or withdrawn, and tournament prizes are virtual until
        real-money mode is enabled.
      </span>
    </div>
  );
}
