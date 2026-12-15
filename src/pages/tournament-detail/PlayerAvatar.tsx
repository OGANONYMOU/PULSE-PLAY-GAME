import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';

// ── Avatar helper ──────────────────────────────────────────────────────────
export function PlayerAvatar({ username, url, size = 'sm' }: { username: string; url?: string | null; size?: 'sm' | 'md' | 'lg' }) {
  const cls = size === 'lg' ? 'h-12 w-12' : size === 'md' ? 'h-9 w-9' : 'h-7 w-7';
  return (
    <Avatar className={`${cls} flex-shrink-0`}>
      <AvatarImage src={url ?? undefined} alt="" />
      <AvatarFallback className="bg-primary text-white font-orbitron font-black text-xs">
        {username[0]?.toUpperCase()}
      </AvatarFallback>
    </Avatar>
  );
}

// ── Match action drawer ────────────────────────────────────────────────────
