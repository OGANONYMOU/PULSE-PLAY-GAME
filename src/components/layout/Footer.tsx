import { Link } from 'react-router-dom';

const footerLinks = [
  {
    title: 'Platform',
    links: [
      { label: 'Games',       href: '/games' },
      { label: 'Tournaments', href: '/tournaments' },
      { label: 'Community',   href: '/community' },
    ],
  },
  {
    title: 'Company',
    links: [
      { label: 'About Us', href: '/about' },
      { label: 'Clips',    href: '/clips' },
      { label: 'Clubs',    href: '/clubs' },
      { label: 'Leaderboards', href: '/leaderboards' },
    ],
  },
  {
    title: 'Legal',
    links: [
      { label: 'Terms of Service', href: '/terms' },
      { label: 'Privacy Policy',   href: '/privacy' },
      { label: 'Contact Us',       href: '/about' },
    ],
  },
];

export function Footer() {
  return (
    <footer className="relative mt-16 sm:mt-20 border-t border-border/50">

      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 sm:py-14 relative">
        {/* Main grid */}
        <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-5 gap-8 sm:gap-10">

          {/* Brand — full width on mobile, 2 cols on lg */}
          <div className="col-span-2 lg:col-span-2">
            <Link to="/" className="inline-flex items-center gap-3 group mb-4">
              <div className="w-10 h-10 rounded-xl overflow-hidden border border-white/15 bg-card flex-shrink-0">
                <img src="/pulseplay-logo-256.jpg" alt="" className="w-full h-full object-cover object-center" />
              </div>
              <span className="font-orbitron text-lg font-bold text-foreground">PulsePlay</span>
            </Link>
            <p className="text-muted-foreground text-sm max-w-xs leading-relaxed">
              Nigeria's ultimate mobile gaming community. Compete in tournaments, connect with players, and win real prizes.
            </p>
          </div>

          {/* Link columns — each takes 1 col, wrapping naturally on mobile */}
          {footerLinks.map((section) => (
            <div key={section.title}>
              <h2 className="font-orbitron font-bold text-xs uppercase tracking-wider mb-3 text-foreground">
                {section.title}
              </h2>
              <ul className="space-y-2.5">
                {section.links.map((link) => (
                  <li key={link.label}>
                    <Link
                      to={link.href}
                      className="text-muted-foreground text-sm hover:text-cyan-400 transition-colors"
                    >
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        {/* Bottom bar */}
        <div className="mt-10 sm:mt-12 pt-6 border-t border-border/30 flex flex-col sm:flex-row items-center justify-between gap-3">
          <p className="text-muted-foreground text-xs sm:text-sm text-center sm:text-left">
            © {new Date().getFullYear()} PulsePlay. All rights reserved.
          </p>
          <div className="flex items-center gap-2 text-muted-foreground text-xs sm:text-sm">
            <span className="w-2 h-2 rounded-full bg-green-500 animate-pulse flex-shrink-0" />
            All systems operational
          </div>
        </div>
        <p className="text-muted-foreground text-[11px] text-center sm:text-left mt-3">
          18+ to participate in cash tournaments. PulsePlay is not affiliated with or endorsed by the publishers of the games featured on this platform.
        </p>
      </div>
    </footer>
  );
}