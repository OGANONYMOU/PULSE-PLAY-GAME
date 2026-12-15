import React from 'react';
import { Gamepad2, LayoutGrid } from 'lucide-react';
import { resolveGameImage } from '@/lib/gameImages';
import { cn } from '@/lib/utils';

export interface QuickRailGame {
  id: string;
  name: string;
  icon?: string | null;
  image_url?: string | null;
}

interface GameQuickRailProps {
  games: QuickRailGame[];
  selectedGameId: string;
  onSelect: (gameId: string) => void;
  className?: string;
}

/**
 * Challengermode-inspired 1-click Game Quick-Filter Strip/Rail.
 * Lets competitors jump between eFootball, CODM, PUBG, Free Fire, etc. in 1 tap.
 */
export function GameQuickRail({ games, selectedGameId, onSelect, className }: GameQuickRailProps): React.ReactElement {
  return (
    <div
      role="tablist"
      aria-label="Filter by game"
      className={cn('flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none', className)}
    >
      <button
        type="button"
        role="tab"
        aria-selected={selectedGameId === 'all'}
        onClick={() => onSelect('all')}
        className={cn(
          'flex items-center gap-2 px-3.5 min-h-[44px] rounded-xl border text-xs font-semibold whitespace-nowrap transition-all flex-shrink-0',
          selectedGameId === 'all'
            ? 'bg-primary text-white border-primary shadow-raised'
            : 'bg-card border-border text-muted-foreground hover:text-foreground hover:border-foreground/30',
        )}
      >
        <LayoutGrid className="w-4 h-4" />
        All Games
      </button>

      {games.map((g) => {
        const img = resolveGameImage(g.name, g.image_url);
        const active = selectedGameId === g.id;
        return (
          <button
            key={g.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onSelect(g.id)}
            className={cn(
              'flex items-center gap-2.5 pl-1.5 pr-3.5 min-h-[44px] rounded-xl border text-xs font-semibold whitespace-nowrap transition-all flex-shrink-0',
              active
                ? 'bg-primary/15 text-white border-primary ring-1 ring-primary/40'
                : 'bg-card border-border text-muted-foreground hover:text-foreground hover:border-foreground/30',
            )}
          >
            <div className="w-7 h-7 rounded-lg overflow-hidden bg-muted flex items-center justify-center flex-shrink-0">
              {img ? (
                <img src={img} alt="" className="w-full h-full object-cover" />
              ) : g.icon ? (
                <span className="text-sm leading-none">{g.icon}</span>
              ) : (
                <Gamepad2 className="w-3.5 h-3.5 text-muted-foreground" />
              )}
            </div>
            <span>{g.name}</span>
          </button>
        );
      })}
    </div>
  );
}
