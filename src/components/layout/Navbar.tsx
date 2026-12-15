import React, { useState, useEffect } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Menu, X, User, LogOut, Shield, Bell, CheckCheck, Trophy, MessageSquare, Star, Zap, Info, Wallet as WalletIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useAuth } from '@/contexts/AuthContext';
import { prefetchRoute } from '@/lib/prefetchRoute';
import { useNotifications } from '@/hooks/useNotifications';
import { useWallet } from '@/hooks/useWallet';
import { formatDistanceToNow } from 'date-fns';
import type { Notification } from '@/hooks/useNotifications';

function notifIcon(type: string) {
  if (type.includes('tournament')) return <Trophy className="w-3.5 h-3.5 text-yellow-400" />;
  if (type.includes('comment') || type.includes('reply')) return <MessageSquare className="w-3.5 h-3.5 text-cyan-400" />;
  if (type.includes('level') || type.includes('xp')) return <Zap className="w-3.5 h-3.5 text-purple-400" />;
  if (type.includes('like') || type.includes('react')) return <Star className="w-3.5 h-3.5 text-pink-400" />;
  return <Info className="w-3.5 h-3.5 text-white/50" />;
}

function NotificationPanel({
  notifications,
  unreadCount,
  onMarkRead,
  onNavigate,
}: {
  notifications: Notification[];
  unreadCount: number;
  onMarkRead: (id?: string) => void;
  onNavigate: () => void;
}) {
  return (
    <div className="w-80 max-h-[420px] flex flex-col">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-border flex-shrink-0">
        <div className="flex items-center gap-2">
          <Bell className="w-4 h-4 text-cyan-400" />
          <span className="font-bold text-sm text-white">Notifications</span>
          {unreadCount > 0 && (
            <span className="bg-cyan-500 text-black text-[11px] font-bold px-1.5 py-0.5 rounded-full leading-none">
              {unreadCount}
            </span>
          )}
        </div>
        {unreadCount > 0 && (
          <button
            onClick={() => onMarkRead()}
            className="text-[11px] text-cyan-400 hover:text-cyan-300 flex items-center gap-1 transition-colors"
          >
            <CheckCheck className="w-3 h-3" />
            Mark all read
          </button>
        )}
      </div>

      {/* List */}
      <div className="overflow-y-auto flex-1">
        {notifications.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-10 text-center px-4">
            <Bell className="w-8 h-8 text-white/50 mb-3" />
            <p className="text-sm text-white/60">No notifications yet</p>
            <p className="text-xs text-white/60 mt-1">You're all caught up!</p>
          </div>
        ) : (
          notifications.map(n => (
            <button
              key={n.id}
              onClick={() => { onMarkRead(n.id); onNavigate(); }}
              className={`w-full text-left flex items-start gap-3 px-4 py-3 hover:bg-white/5 transition-colors border-b border-border last:border-0 ${!n.is_read ? 'bg-cyan-500/5' : ''}`}
            >
              <div className={`mt-0.5 w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0 ${!n.is_read ? 'bg-cyan-500/20' : 'bg-white/5'}`}>
                {notifIcon(n.type)}
              </div>
              <div className="flex-1 min-w-0">
                <p className={`text-xs font-semibold leading-tight ${!n.is_read ? 'text-white' : 'text-white/60'}`}>
                  {n.title}
                </p>
                <p className="text-[11px] text-white/60 mt-0.5 leading-snug line-clamp-2">{n.body}</p>
                <p className="text-[11px] text-white/60 mt-1">
                  {formatDistanceToNow(new Date(n.created_at), { addSuffix: true })}
                </p>
              </div>
              {!n.is_read && (
                <div className="w-1.5 h-1.5 rounded-full bg-cyan-400 mt-1.5 flex-shrink-0" />
              )}
            </button>
          ))
        )}
      </div>
    </div>
  );
}

const navLinks = [
  { href: '/',            label: 'Home' },
  { href: '/games',       label: 'Games' },
  { href: '/community',   label: 'Community' },
  { href: '/tournaments', label: 'Tournaments' },
  { href: '/about',       label: 'About' },
];

export function Navbar(): React.ReactElement {
  const [scrolled, setScrolled]         = useState(false);
  const [notifOpen, setNotifOpen]       = useState(false);
  const { profile, isAuthenticated, isAdmin, signOut } = useAuth();
  const location  = useLocation();
  // Remember the path the menu was opened on: navigating elsewhere closes it, no effect needed.
  const [openedAt, setOpenedAt]         = useState<string | null>(null);
  const mobileOpen = openedAt === location.pathname;
  const setMobileOpen = (next: boolean | ((v: boolean) => boolean)) =>
    setOpenedAt((cur) => ((typeof next === 'function' ? next(cur === location.pathname) : next) ? location.pathname : null));
  const navigate  = useNavigate();
  const { notifications, unreadCount, markRead } = useNotifications();
  const { balance: ppBalance } = useWallet(profile?.id);


  useEffect(() => {
    const fn = () => setScrolled(window.scrollY > 12);
    window.addEventListener('scroll', fn, { passive: true });
    return () => window.removeEventListener('scroll', fn);
  }, []);

  // Prevent body scroll when mobile menu is open
  useEffect(() => {
    if (mobileOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => { document.body.style.overflow = ''; };
  }, [mobileOpen]);

  const handleSignOut = async () => { setMobileOpen(false); await signOut(); };

  const avatarSrc = profile?.avatar_url
    ?? `https://api.dicebear.com/7.x/initials/svg?seed=${profile?.username ?? 'U'}&backgroundColor=0f172a`;

  return (
    <header className="fixed top-0 left-0 right-0 z-50">
      <nav>
        <div className={`bg-background/80 backdrop-blur-xl backdrop-saturate-150 border-b px-4 sm:px-6 py-3 transition-colors duration-300 ${scrolled ? 'border-border' : 'border-transparent'}`}>
          <div className="flex items-center justify-between gap-2 sm:gap-4">

            {/* Logo */}
            <Link to="/" aria-label="PulsePlay Home" className="flex items-center gap-2.5 group flex-shrink-0 min-h-[44px] min-w-[44px]">
              <div className="relative w-9 h-9 rounded-xl overflow-hidden border border-white/15 bg-card flex-shrink-0 transition-transform duration-200 group-hover:scale-105">
                <img src="/pulseplay-logo-256.jpg" alt="" className="w-full h-full object-cover object-center" />
              </div>
              <span className="text-base sm:text-lg font-semibold tracking-tight text-foreground select-none">
                PulsePlay
              </span>
            </Link>

            {/* Desktop nav links - hidden on mobile (use bottom nav) */}
            <div className="hidden lg:flex items-center gap-5 xl:gap-7">
              {navLinks.map((link) => (
                <Link
                  key={link.href}
                  to={link.href}
                  onMouseEnter={() => prefetchRoute(link.href)}
                  className={`nav-link py-2.5 ${location.pathname === link.href ? 'active' : ''}`}
                >
                  {link.label}
                </Link>
              ))}
            </div>

            <div className="flex-1 lg:hidden" />

            {/* Right actions */}
            <div className="flex items-center gap-1.5 sm:gap-2">

              {isAuthenticated ? (
                <>
                  {/* Wallet balance */}
                  <Link
                    to="/wallet"
                    aria-label={`Wallet: ${ppBalance.toLocaleString()} PP`}
                    className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full h-11 sm:h-9 px-2.5 sm:px-3 border border-border hover:bg-accent transition-colors text-xs font-medium tabular-nums text-foreground"
                  >
                    <WalletIcon className="w-3.5 h-3.5 text-cyan-400" />
                    {ppBalance.toLocaleString()} PP
                  </Link>

                  {/* Bell — desktop only */}
                  <Popover open={notifOpen} onOpenChange={(o) => { setNotifOpen(o); }}>
                    <PopoverTrigger asChild>
                      <Button
                        variant="ghost" size="icon"
                        className="hidden sm:flex rounded-full w-9 h-9 hover:bg-accent relative"
                        aria-label="Notifications"
                      >
                        <Bell className="w-4 h-4 text-white/60" />
                        {unreadCount > 0 && (
                          <span className="absolute top-1 right-1 min-w-[14px] h-3.5 px-0.5 flex items-center justify-center rounded-full bg-primary text-white text-[11px] font-bold leading-none">
                            {unreadCount > 9 ? '9+' : unreadCount}
                          </span>
                        )}
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent
                      align="end"
                      sideOffset={8}
                      className="p-0 w-80 bg-popover/95 backdrop-blur-xl border-border rounded-xl overflow-hidden shadow-float"
                    >
                      <NotificationPanel
                        notifications={notifications}
                        unreadCount={unreadCount}
                        onMarkRead={markRead}
                        onNavigate={() => { setNotifOpen(false); navigate('/profile'); }}
                      />
                    </PopoverContent>
                  </Popover>

                  {/* Avatar dropdown */}
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button type="button" aria-label="Account menu" className="h-11 w-11 rounded-full flex items-center justify-center flex-shrink-0 hover:bg-accent/50 transition-colors">
                        <Avatar className="h-9 w-9 border border-border">
                          <AvatarImage src={avatarSrc} alt={profile?.username ?? "Your avatar"} />
                          <AvatarFallback className="bg-primary text-white text-xs font-bold">
                            {profile?.username?.[0]?.toUpperCase() ?? 'U'}
                          </AvatarFallback>
                        </Avatar>
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent className="w-52 sm:w-56 bg-popover/95 backdrop-blur-xl border-border shadow-float" align="end" forceMount>
                      <div className="flex items-center gap-3 p-3">
                        <Avatar className="h-9 w-9 flex-shrink-0">
                          <AvatarImage src={avatarSrc} alt="" />
                          <AvatarFallback className="bg-primary text-white text-xs">
                            {profile?.username?.[0]?.toUpperCase() ?? 'U'}
                          </AvatarFallback>
                        </Avatar>
                        <div className="flex flex-col min-w-0">
                          <p className="text-sm font-bold text-white truncate">{profile?.username}</p>
                          <p className="text-xs text-white/60 truncate">{profile?.email}</p>
                        </div>
                      </div>
                      <DropdownMenuSeparator className="bg-white/10" />
                      {isAdmin && (
                        <DropdownMenuItem asChild>
                          <Link to="/admin" className="cursor-pointer text-cyan-400 focus:text-cyan-300 focus:bg-cyan-500/10">
                            <Shield className="mr-2 h-4 w-4" />Admin Panel
                          </Link>
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuItem asChild>
                        <Link to="/profile" className="cursor-pointer focus:bg-white/10">
                          <User className="mr-2 h-4 w-4" />Profile
                        </Link>
                      </DropdownMenuItem>
                      <DropdownMenuItem asChild>
                        <Link to="/wallet" className="cursor-pointer focus:bg-white/10">
                          <WalletIcon className="mr-2 h-4 w-4" />Wallet
                        </Link>
                      </DropdownMenuItem>
                      <DropdownMenuSeparator className="bg-white/10" />
                      <DropdownMenuItem
                        onClick={handleSignOut}
                        className="cursor-pointer text-red-400 focus:text-red-300 focus:bg-red-500/10"
                      >
                        <LogOut className="mr-2 h-4 w-4" />Sign Out
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </>
              ) : (
                /* Desktop auth buttons — visible from md upward */
                <div className="hidden md:flex items-center gap-2">
                  <Button asChild variant="ghost" size="sm"
                    className="text-muted-foreground hover:text-foreground text-sm font-medium h-10 px-4">
                    <Link to="/signin">Sign In</Link>
                  </Button>
                  <Button asChild size="sm"
                    className="rounded-full text-sm font-medium px-5 h-10">
                    <Link to="/register">Join Free</Link>
                  </Button>
                </div>
              )}

              {/* Hamburger — shown below lg */}
              <Button
                variant="ghost" size="icon"
                className="lg:hidden w-11 h-11 border border-border hover:bg-white/10 rounded-xl flex-shrink-0"
                onClick={() => setMobileOpen(v => !v)}
                aria-label="Toggle menu"
                aria-expanded={mobileOpen}
              >
                {mobileOpen ? <X className="w-4 h-4 sm:w-5 sm:h-5" /> : <Menu className="w-4 h-4 sm:w-5 sm:h-5" />}
              </Button>
            </div>
          </div>
        </div>

        {/* Mobile menu — full-width overlay panel */}
        <AnimatePresence>
          {mobileOpen && (
            <>
              {/* Backdrop */}
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="fixed inset-0 top-[60px] bg-black/50 z-40 lg:hidden"
                onClick={() => setMobileOpen(false)}
              />
              {/* Panel */}
              <motion.div
                initial={{ opacity: 0, y: -8, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -8, scale: 0.98 }}
                transition={{ duration: 0.18 }}
                className="lg:hidden mt-2 relative z-50"
              >
                <div className="bg-popover/95 backdrop-blur-xl rounded-xl p-3 border border-border shadow-float mx-2 sm:mx-3">
                  {/* Nav links */}
                  <nav className="space-y-1">
                    {navLinks.map((link) => (
                      <Link
                        key={link.href}
                        to={link.href}
                        className={`flex items-center px-4 py-3 rounded-xl text-sm font-medium transition-all ${
                          location.pathname === link.href
                            ? 'bg-cyan-500/10 text-cyan-400 border border-cyan-500/20'
                            : 'text-white/60 hover:bg-white/5 hover:text-white'
                        }`}
                      >
                        {link.label}
                      </Link>
                    ))}
                  </nav>

                  {/* Auth section */}
                  <div className="mt-2 pt-2 border-t border-border">
                    {!isAuthenticated ? (
                      <div className="flex gap-2">
                        <Button asChild variant="outline" size="sm"
                          className="flex-1 border-border text-white hover:bg-white/10 text-xs font-bold uppercase h-10">
                          <Link to="/signin">Sign In</Link>
                        </Button>
                        <Button asChild size="sm"
                          className="flex-1 bg-primary text-white text-xs font-bold uppercase h-10">
                          <Link to="/register">Join Free</Link>
                        </Button>
                      </div>
                    ) : (
                      <div className="space-y-1">
                        {/* User info strip */}
                        <div className="flex items-center gap-3 px-4 py-2.5 rounded-xl bg-white/[0.04]">
                          <Avatar className="h-8 w-8 flex-shrink-0">
                            <AvatarImage src={avatarSrc} alt="" />
                            <AvatarFallback className="bg-primary text-white text-xs font-bold">
                              {profile?.username?.[0]?.toUpperCase() ?? 'U'}
                            </AvatarFallback>
                          </Avatar>
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-white truncate">{profile?.username}</p>
                            <p className="text-[11px] text-white/60 truncate">{profile?.email}</p>
                          </div>
                        </div>
                        {isAdmin && (
                          <Link to="/admin" className="flex items-center gap-3 px-4 py-3 rounded-xl text-sm text-cyan-400 hover:bg-cyan-500/10 transition-all">
                            <Shield className="w-4 h-4 flex-shrink-0" />Admin Panel
                          </Link>
                        )}
                        <Link to="/profile" className="flex items-center gap-3 px-4 py-3 rounded-xl text-sm text-white/60 hover:bg-white/5 hover:text-white transition-all">
                          <User className="w-4 h-4 flex-shrink-0" />Profile
                        </Link>
                        <button
                          onClick={handleSignOut}
                          className="flex items-center gap-3 px-4 py-3 rounded-xl text-sm text-red-400 hover:bg-red-500/10 transition-all w-full text-left"
                        >
                          <LogOut className="w-4 h-4 flex-shrink-0" />Sign Out
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </motion.div>
            </>
          )}
        </AnimatePresence>
      </nav>
    </header>
  );
}