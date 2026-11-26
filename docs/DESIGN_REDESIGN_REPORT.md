# Apple-inspired redesign — report

Branch: `design-apple-redesign`. Visual/UX only: no backend, RLS, auth or permission changes.

## A. Audit (before)
- Cyberpunk identity: Orbitron + Space Mono everywhere, cyan/purple/pink neon, glow shadows, particle canvas, floating hero decorations. 1,146 hardcoded palette classes, 243 `font-orbitron`, 1,063 hardcoded `slate-*`, 26 `gradient-text`.
- Admin shell: public navbar + footer rendered on top of the admin app (page title clipped under the fixed navbar); five different page-padding/width conventions across admin pages.
- Admin dashboard showed fabricated numbers (+12.5 %, +8.2 %, +15.3 %, "247 Active Sessions", "18 Matches Today"); "Ban User" quick action had no handler; "New Tournament" linked to a non-existent route (`/admin/tournaments/create` → 404).
- Off-scale Tailwind utilities that never generate (`text-white/18`, `bg-white/8`…) and low-contrast text (`/18`–`/40`).
- Tournaments hero: 80vh empty purple block with decorative floaters; four differently tinted stat tiles.
- Profile: saturated banner; translucent identity card letting "Change banner" bleed through.
- `AdminTournaments` crashed when `prize_pool` was numeric (`.replace is not a function`).

## B/D. Design system (tokens in `src/index.css`, `tailwind.config.js`)
- Type: system stack (SF Pro on Apple, Segoe/Roboto elsewhere); headings -0.02em, balanced wrap; tabular numerals; no web-font dependency (Orbitron/Space Mono links removed). `font-orbitron` kept as an alias so no page needed rewriting.
- Colour: neutral layered surfaces (background 6 % → card 10 % → muted/accent 14–18 %), one brand blue. `--primary` (#0071e3) for fills (white text 4.9:1); `--primary-text` (lighter) for brand-coloured text (AA on dark). `cyan`/`purple` scales now map to the brand blue, `pink` to red (semantic/live/danger), so 1,100+ legacy classes inherit the palette. Status colours unchanged.
- Radius 0.625 rem base; cards 1 rem. Elevation: `shadow-raised / float / overlay` (glows removed). Hairline `border` token everywhere.
- Components: buttons h-10, press feedback, one focus ring (`:focus-visible`), inputs h-10, dialogs scroll within `100dvh` with blur overlay, table headers small/muted, flat `.gaming-card` (no hover lift/glow), flat skeleton.
- Reduced motion already respected globally.

## C. Implemented (by area)
- Global: tokens, fonts, particle canvas removed, gradient/glow codemod (275 gradient buttons → `bg-primary`, tinted washes → neutral), slate→tokens, off-scale opacity fixes, `font-black`→semibold.
- Navbar: full-width translucent bar with hairline, no logo glow, quiet auth buttons.
- Admin: public chrome hidden on `/admin`; unified page container; sidebar/topbar restyled (subtle active state, removed meaningless "Live" chip); dashboard metric cards flat with real figures only; quick actions are a plain list that routes correctly.
- Tournaments: compact hero (only tall when a featured tournament has artwork), flat stat tiles.
- Profile: muted role banner, opaque identity card.
- Bug fixes found along the way: `prize_pool` numeric crash, dead Ban action, 404 route.

## E. Roles
The brief named SAM/AM/MD/URS; those do not exist here. Real roles (`src/lib/security/permissions.ts`): USER, MODERATOR, TOURNAMENT_HOST, ADMIN, SUPER_ADMIN. Navigation/permissions untouched; the admin quick actions already filter by `hasPermission`.

## F/G. Validation
Playwright + Chromium against the running app with the repo's Supabase mock (no live backend): 15 guest, 4 member, 15 admin routes × desktop 1440 / tablet 820 / mobile 390 = 103 captures before and after. Horizontal overflow: none. Console/page errors: only the `prize_pool` crash before (fixed). Existing suite: tsc, eslint (0 errors), vitest 20/20, e2e 99/99 incl. axe WCAG 2.1 AA on 9 public + 5 signed-in/admin pages, production build.

## J. Remaining / not done
- Not every page was individually hand-polished. Hand-designed: navbar, admin shell/dashboard, Tournaments hero/stats, Profile. All others inherit the system but were only reviewed via screenshots of a subset (Home, Sign-in, Tournament detail, Admin Users, Profile).
- Still to do: Home hero decorative blobs, colourful per-metric numbers on Admin Users, admin tables → card layout on mobile, per-game gradient art and level-tier colours (kept deliberately), `.light` tokens exist but the app is dark-only (`ThemeContext` forces dark) — no light theme shipped.
- Interaction states (dialogs, dropdown flows, error/loading toasts) were checked only through the existing e2e tests, not exhaustively by hand. No testing with real Supabase credentials or real data.
- Admin `/admin/tournaments/create` linked elsewhere? Only the dashboard link was fixed.
