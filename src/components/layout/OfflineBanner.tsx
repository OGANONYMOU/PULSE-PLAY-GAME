import React, { useEffect, useState } from 'react';
import { WifiOff, Wifi } from 'lucide-react';

/**
 * Mobile-first connection resilience banner.
 * Notifies players immediately when cellular/Wi-Fi drops so they don't lose
 * match room messages or proof uploads silently.
 */
export function OfflineBanner(): React.ReactElement | null {
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [justReconnected, setJustReconnected] = useState(false);

  useEffect(() => {
    let reconnectTimer: number | undefined;
    const handleOffline = () => {
      setIsOnline(false);
      setJustReconnected(false);
    };
    const handleOnline = () => {
      setIsOnline(true);
      setJustReconnected(true);
      reconnectTimer = window.setTimeout(() => setJustReconnected(false), 3500);
    };

    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
    };
  }, []);

  if (isOnline && !justReconnected) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed bottom-20 sm:bottom-4 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full border shadow-lg backdrop-blur-md flex items-center gap-2 text-xs font-medium transition-all ${
        isOnline
          ? 'bg-emerald-950/90 border-emerald-500/40 text-emerald-200'
          : 'bg-amber-950/95 border-amber-500/50 text-amber-200'
      }`}
    >
      {isOnline ? (
        <>
          <Wifi className="w-3.5 h-3.5 text-emerald-400" />
          <span>Back online — syncing live match updates</span>
        </>
      ) : (
        <>
          <WifiOff className="w-3.5 h-3.5 text-amber-400" />
          <span>You&apos;re offline — proof uploads &amp; chat will resume when reconnected</span>
        </>
      )}
    </div>
  );
}
