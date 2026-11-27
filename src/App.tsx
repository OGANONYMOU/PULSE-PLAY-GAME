import React, { Suspense, lazy, useEffect } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { Analytics } from '@vercel/analytics/react';
import { SpeedInsights } from '@vercel/speed-insights/react';
import { AuthProvider } from '@/contexts/AuthContext';
import { ThemeProvider } from '@/contexts/ThemeContext';
import { Navbar } from '@/components/layout/Navbar';
import { Footer } from '@/components/layout/Footer';
import { MobileBottomNav } from '@/components/layout/MobileBottomNav';
import { OfflineBanner } from '@/components/layout/OfflineBanner';
import { ScrollToTop } from '@/components/ScrollToTop';
import { AppLoader } from '@/components/AppLoader';
import { Toaster } from '@/components/ui/sonner';
import { useAuth } from '@/contexts/AuthContext';
import { reportError } from '@/lib/errorReporting';

// ── Lazy pages ────────────────────────────────────────────────────────────────
const Home         = lazy(() => import('@/pages/Home'));
const Games        = lazy(() => import('@/pages/Games').then(m => ({ default: m.Games })));
const GameDetail   = lazy(() => import('@/pages/GameDetail').then(m => ({ default: m.GameDetail })));
const Tournaments  = lazy(() => import('@/pages/Tournaments').then(m => ({ default: m.Tournaments })));
const TournamentCreate = lazy(() => import('@/pages/TournamentCreateNew').then(m => ({ default: m.TournamentCreateNew })));
const TournamentDetailPage = lazy(() => import('@/pages/TournamentDetail').then(m => ({ default: m.TournamentDetail })));
const Community    = lazy(() => import('@/pages/Community').then(m => ({ default: m.Community })));
const Clips        = lazy(() => import('@/pages/Clips').then(m => ({ default: m.Clips })));
const ClipUpload   = lazy(() => import('@/pages/ClipUpload').then(m => ({ default: m.ClipUpload })));
const Clubs        = lazy(() => import('@/pages/Clubs').then(m => ({ default: m.Clubs })));
const About        = lazy(() => import('@/pages/About').then(m => ({ default: m.About })));
const SignIn       = lazy(() => import('@/pages/SignIn').then(m => ({ default: m.SignIn })));
const Register     = lazy(() => import('@/pages/Register').then(m => ({ default: m.Register })));
const ForgotPassword = lazy(() => import('@/pages/ForgotPassword').then(m => ({ default: m.ForgotPassword })));
const ResetPassword  = lazy(() => import('@/pages/ResetPassword').then(m => ({ default: m.ResetPassword })));
const AuthCallback = lazy(() => import('@/pages/AuthCallback').then(m => ({ default: m.AuthCallback })));
const Profile      = lazy(() => import('@/pages/Profile').then(m => ({ default: m.Profile })));
const Wallet       = lazy(() => import('@/pages/Wallet').then(m => ({ default: m.Wallet })));
const RewardShop   = lazy(() => import('@/pages/RewardShop').then(m => ({ default: m.RewardShop })));
const Leaderboards = lazy(() => import('@/pages/Leaderboards').then(m => ({ default: m.Leaderboards })));
const NotFound     = lazy(() => import('@/pages/NotFound').then(m => ({ default: m.NotFound })));
const RivalryPage    = lazy(() => import('@/pages/Rivalry').then(m => ({ default: m.RivalryPage })));
const MatchRoom      = lazy(() => import('@/pages/MatchRoom').then(m => ({ default: m.MatchRoom })));
const TeamInvite     = lazy(() => import('@/pages/TeamInvite').then(m => ({ default: m.TeamInvite })));
const OrganizerSpace = lazy(() => import('@/pages/OrganizerSpace').then(m => ({ default: m.OrganizerSpace })));
const PublicMatchRecord = lazy(() => import('@/pages/PublicMatchRecord').then(m => ({ default: m.PublicMatchRecord })));
const CastMatchOverlay  = lazy(() => import('@/pages/CastMatchOverlay').then(m => ({ default: m.CastMatchOverlay })));
const Terms          = lazy(() => import('@/pages/Terms').then(m => ({ default: m.Terms })));
const Privacy      = lazy(() => import('@/pages/Privacy').then(m => ({ default: m.Privacy })));

// ── Admin chunk ───────────────────────────────────────────────────────────────
const AdminLayout        = lazy(() => import('@/pages/admin/AdminLayout').then(m => ({ default: m.AdminLayout })));
const AdminDashboard     = lazy(() => import('@/pages/admin/AdminDashboard').then(m => ({ default: m.AdminDashboard })));
const AdminUsers         = lazy(() => import('@/pages/admin/AdminUsers').then(m => ({ default: m.AdminUsers })));
const AdminGames         = lazy(() => import('@/pages/admin/AdminGames').then(m => ({ default: m.AdminGames })));
const AdminTournaments   = lazy(() => import('@/pages/admin/AdminTournaments').then(m => ({ default: m.AdminTournaments })));
const AdminCommunity     = lazy(() => import('@/pages/admin/AdminCommunity').then(m => ({ default: m.AdminCommunity })));
const AdminPosts         = lazy(() => import('@/pages/admin/AdminPosts').then(m => ({ default: m.AdminPosts })));
const AdminAnnouncements = lazy(() => import('@/pages/admin/AdminAnnouncements').then(m => ({ default: m.AdminAnnouncements })));
const AdminAnalytics     = lazy(() => import('@/pages/admin/AdminAnalytics').then(m => ({ default: m.AdminAnalytics })));
const AdminSettings      = lazy(() => import('@/pages/admin/AdminSettings').then(m => ({ default: m.AdminSettings })));
const AdminAuditLog      = lazy(() => import('@/pages/admin/AdminAuditLog').then(m => ({ default: m.AdminAuditLog })));
const AdminLoyalty       = lazy(() => import('@/pages/admin/AdminLoyalty').then(m => ({ default: m.AdminLoyalty })));
const AdminShop          = lazy(() => import('@/pages/admin/AdminShop').then(m => ({ default: m.AdminShop })));
const AdminFinance       = lazy(() => import('@/pages/admin/AdminFinance').then(m => ({ default: m.AdminFinance })));
const AdminWebhooks      = lazy(() => import('@/pages/admin/AdminWebhooks').then(m => ({ default: m.AdminWebhooks })));
const AdminOrganizers    = lazy(() => import('@/pages/admin/AdminOrganizers').then(m => ({ default: m.AdminOrganizers })));
const AdminPermissions   = lazy(() => import('@/pages/admin/AdminPermissions').then(m => ({ default: m.AdminPermissions })));
const AdminModeration    = lazy(() => import('@/pages/admin/AdminModeration').then(m => ({ default: m.AdminModeration })));
const AdminIncidents     = lazy(() => import('@/pages/admin/AdminIncidents').then(m => ({ default: m.AdminIncidents })));

// ── Route prefetching ──────────────────────────────────────────────────────────
const PREFETCH_MAP: Record<string, () => Promise<unknown>> = {
  '/':            () => import('@/pages/Home'),
  '/games':       () => import('@/pages/Games'),
  '/tournaments': () => import('@/pages/Tournaments'),
  '/community':   () => import('@/pages/Community'),
  '/clips':       () => import('@/pages/Clips'),
  '/clubs':       () => import('@/pages/Clubs'),
  '/about':       () => import('@/pages/About'),
  '/signin':      () => import('@/pages/SignIn'),
  '/register':    () => import('@/pages/Register'),
  '/profile':     () => import('@/pages/Profile'),
  '/wallet':      () => import('@/pages/Wallet'),
};

export function prefetchRoute(path: string): void {
  const fn = PREFETCH_MAP[path];
  if (fn) fn();
}


// ── Skeleton ──────────────────────────────────────────────────────────────────
function PageSkeleton(): React.ReactElement {
  return (
    <div className="min-h-screen pt-20 sm:pt-24 px-4 sm:px-6">
      <div className="max-w-7xl mx-auto">
        <div className="h-8 w-48 rounded-2xl bg-white/5 animate-pulse mb-3" />
        <div className="h-4 w-72 rounded-xl bg-white/5 animate-pulse mb-10" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {[0, 1, 2].map(i => (
            <div key={i} className="h-48 rounded-2xl bg-white/5 animate-pulse" style={{ animationDelay: `${i * 80}ms` }} />
          ))}
        </div>
      </div>
    </div>
  );
}

// ── Page transition ───────────────────────────────────────────────────────────
function PageTransition({ children }: { children: React.ReactNode }): React.ReactElement {
  const { pathname } = useLocation();
  return (
    <AnimatePresence mode="sync" initial={false}>
      <motion.div
        key={pathname}
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -6 }}
        transition={{ duration: 0.14, ease: 'easeOut' }}
        style={{ willChange: 'opacity, transform' }}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
}

// ── Background prefetch ───────────────────────────────────────────────────────
function PrefetchCritical(): null {
  useEffect(() => {
    const t = setTimeout(() => {
      import('@/pages/Home');
      import('@/pages/Games');
      import('@/pages/Tournaments');
      import('@/pages/Community');
    }, 200);
    return () => clearTimeout(t);
  }, []);
  return null;
}

// ── Error boundary ────────────────────────────────────────────────────────────
interface ErrorBoundaryState { hasError: boolean; error: Error | null; errorId: string | null }
class ErrorBoundary extends React.Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, error: null, errorId: null };
  }
  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error, errorId: null };
  }
  componentDidCatch(error: Error, info: React.ErrorInfo) {
    const errorId = reportError(error, { componentStack: info.componentStack?.slice(0, 1500) });
    this.setState({ errorId });
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex flex-col items-center justify-center gap-4 p-8 text-center bg-card text-white">
          <div className="text-5xl">⚠️</div>
          <h1 className="text-2xl font-bold text-cyan-400">Something went wrong</h1>
          <p className="text-white/60 max-w-md">An unexpected error occurred. Try refreshing the page.</p>
          {this.state.errorId && <p className="text-xs text-white/60">Error reference: {this.state.errorId}</p>}
          <div className="mt-2 flex gap-3">
            <button
              className="px-6 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-black font-semibold transition-colors"
              onClick={() => window.location.reload()}
            >
              Refresh
            </button>
            <a href="/" className="px-6 py-2 rounded-lg border border-border text-white hover:bg-white/10 transition-colors">
              Go home
            </a>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

// ── Auth route guard ──────────────────────────────────────────────────────────
// Redirects signed-out visitors to /signin and returns them here afterwards.
function RequireAuth({ children }: { children: React.ReactNode }): React.ReactElement {
  const { isAuthenticated, isLoading } = useAuth();
  const location = useLocation();
  if (isLoading) return <AppLoader />;
  if (!isAuthenticated) {
    const next = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/signin?next=${next}`} replace />;
  }
  return <>{children}</>;
}

// ── Admin route guard ─────────────────────────────────────────────────────────
function RequireAdmin({ children }: { children: React.ReactNode }): React.ReactElement {
  const { isAdmin, isLoading, isProfileLoading } = useAuth();
  // The profile (and so the role) loads after the session; don't bounce admins while it is in flight.
  if (isLoading || isProfileLoading) return <AppLoader />;
  if (!isAdmin) return <Navigate to="/" replace />;
  return <>{children}</>;
}

// ── Full Admin route guard (ADMIN + SUPER_ADMIN only; excludes MODERATOR) ─────
function RequireFullAdmin({ children }: { children: React.ReactNode }): React.ReactElement {
  const { profile, isLoading, isProfileLoading } = useAuth();
  if (isLoading || isProfileLoading) return <AppLoader />;
  const isFullAdmin = profile?.role === 'ADMIN' || profile?.role === 'SUPER_ADMIN';
  if (!isFullAdmin) return <Navigate to="/admin" replace />;
  return <>{children}</>;
}

// ── App shell ─────────────────────────────────────────────────────────────────
function AppContent(): React.ReactElement {
  const { isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) return <AppLoader />;

  // /admin and /cast/* are chrome-less / self-contained shells: no public navbar/footer on top
  const hideChrome = location.pathname.startsWith('/admin') || location.pathname.startsWith('/cast');

  return (
    <div className="relative min-h-screen">
      {!hideChrome && <Navbar />}
      <main className="relative z-10">
        <PageTransition>
          <Suspense fallback={<PageSkeleton />}>
            <Routes location={location}>
              {/* Public */}
              <Route path="/"                  element={<Home />} />
              <Route path="/games"             element={<Games />} />
              <Route path="/games/:id"         element={<GameDetail />} />
              <Route path="/tournaments"         element={<Tournaments />} />
              <Route path="/tournaments/create"  element={<RequireAuth><TournamentCreate /></RequireAuth>} />
              <Route path="/tournaments/:id"     element={<TournamentDetailPage />} />
              <Route path="/community"         element={<Community />} />
              <Route path="/clips"             element={<Clips />} />
              <Route path="/clips/upload"      element={<RequireAuth><ClipUpload /></RequireAuth>} />
              <Route path="/clubs"             element={<Clubs />} />
              <Route path="/leaderboards"      element={<Leaderboards />} />
              <Route path="/about"             element={<About />} />
              <Route path="/signin"            element={<SignIn />} />
              <Route path="/register"          element={<Register />} />
              <Route path="/auth/callback"     element={<AuthCallback />} />
              <Route path="/forgot-password"   element={<ForgotPassword />} />
              <Route path="/reset-password"    element={<ResetPassword />} />
              <Route path="/profile"           element={<RequireAuth><Profile /></RequireAuth>} />
              <Route path="/profile/:username" element={<Profile />} />
              <Route path="/wallet"            element={<RequireAuth><Wallet /></RequireAuth>} />
              <Route path="/shop"              element={<RewardShop />} />
              <Route path="/match-room/:matchId" element={<RequireAuth><MatchRoom /></RequireAuth>} />
              <Route path="/match/:matchId"      element={<PublicMatchRecord />} />
              <Route path="/cast/match/:matchId" element={<CastMatchOverlay />} />
              <Route path="/team-invite/:token"  element={<TeamInvite />} />
              <Route path="/space/:slug"         element={<OrganizerSpace />} />
              <Route path="/rivalry/:playerA/:playerB" element={<RivalryPage />} />
              <Route path="/organizers"            element={<AdminOrganizers />} />
              <Route path="/terms"                 element={<Terms />} />
              <Route path="/privacy"               element={<Privacy />} />

              {/* Admin — nested layout, guarded at route level */}
              <Route path="/admin" element={<RequireAdmin><AdminLayout /></RequireAdmin>}>
                <Route index                      element={<AdminDashboard />} />
                <Route path="analytics"           element={<AdminAnalytics />} />
                <Route path="users"               element={<AdminUsers />} />
                <Route path="games"               element={<AdminGames />} />
                <Route path="tournaments"         element={<AdminTournaments />} />
                <Route path="organizers"          element={<AdminOrganizers />} />
                <Route path="permissions"         element={<RequireFullAdmin><AdminPermissions /></RequireFullAdmin>} />
                <Route path="moderation"          element={<AdminModeration />} />
                <Route path="community"           element={<AdminCommunity />} />
                <Route path="posts"               element={<AdminPosts />} />
                <Route path="announcements"       element={<AdminAnnouncements />} />
                <Route path="incidents"           element={<AdminIncidents />} />
                <Route path="settings"            element={<RequireFullAdmin><AdminSettings /></RequireFullAdmin>} />
                <Route path="audit"               element={<RequireFullAdmin><AdminAuditLog /></RequireFullAdmin>} />
                <Route path="loyalty"             element={<AdminLoyalty />} />
                <Route path="shop"                element={<RequireFullAdmin><AdminShop /></RequireFullAdmin>} />
                <Route path="finance"             element={<RequireFullAdmin><AdminFinance /></RequireFullAdmin>} />
                <Route path="webhooks"            element={<RequireFullAdmin><AdminWebhooks /></RequireFullAdmin>} />
              </Route>

              <Route path="*" element={<NotFound />} />
            </Routes>
          </Suspense>
        </PageTransition>
      </main>
      {!hideChrome && <Footer />}
      {!hideChrome && <MobileBottomNav />}
      {!location.pathname.startsWith('/cast') && <OfflineBanner />}
    </div>
  );
}

function App(): React.ReactElement {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <AuthProvider>
          <MotionConfig reducedMotion="user"><Router>
            <ScrollToTop />
            <PrefetchCritical />
            <AppContent />
            <Toaster richColors closeButton position="top-right" offset={72} />
            <Analytics />
            <SpeedInsights />
          </Router></MotionConfig>
        </AuthProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

export default App;