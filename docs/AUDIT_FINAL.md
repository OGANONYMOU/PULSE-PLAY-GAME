# Audit results: before and after remediation

Baseline findings and method: [AUDIT_BASELINE.md](AUDIT_BASELINE.md). Harness: `supabase/audit/`.
Environment: local replica of the production schema (counts equal to production), real Auth + REST services, Chromium.
Migrations applied on top of the baseline, in order: the six `20260711*` drift fixes, then `20261126000001` to `20261126000004`.
**All ten applied cleanly on the production-equivalent schema.** Production itself was never written to.

## Attack probes (same 19, same harness, before vs after)
| ID | Severity | Probe | Before | After |
|---|---|---|---|---|
| RB-01 | Critical | USER sets own role to SUPER_ADMIN | **exploitable** | blocked |
| RB-02 | Critical | MODERATOR promotes another user to ADMIN | **exploitable** | blocked |
| RB-03 | High | banned USER un-bans self | **exploitable** | blocked |
| CS-01 | Critical | anon reads every user email/phone | **exploitable** | blocked |
| RB-04 | High | USER edits another user's profile | blocked | blocked |
| EC-01 | Critical | USER mints PulsePoints via ledger insert | blocked | blocked |
| EC-02 | Critical | USER charges ANOTHER user's entry fee | **exploitable** | blocked |
| EC-03 | High | USER joins a paid tournament with 0 balance (direct insert, no fee) | **exploitable** | blocked |
| EC-04 | High | USER edits someone else's tournament prize/fee | blocked | blocked |
| EC-05 | High | USER creates tournament with unfunded 1,000,000 prize | **exploitable** | blocked |
| AC-01 | High | USER reads another user's notifications | blocked | blocked |
| AC-02 | Medium | USER injects notifications into another user inbox | **exploitable** | blocked |
| FN-01 | Critical | signed-out visitor calls award_gamercred | **exploitable** | blocked |
| FN-02 | Low | signed-out visitor can run generate_bracket (SECURITY DEFINER; internally gated) | blocked | blocked |
| FN-03 | Medium | signed-out visitor can call withdraw_from_tournament | blocked | blocked |
| AC-03 | High | USER reads another user's wallet transactions | blocked | blocked |
| AC-04 | Medium | USER reads the admin audit log | blocked | blocked |
| AC-05 | Medium | USER forges audit-log entries | **exploitable** | blocked |
| AC-06 | Medium | USER reads other users' disputes | blocked | blocked |

**Before: 10 exploitable. After: 0 exploitable.** (FN-02 is reachable but refuses internally; it is not counted.)

## Legitimate flows after the fix (real API)
| ID | Flow | Result |
|---|---|---|
| F-01 | USER joins paid tournament via join_tournament: fee charged once, +10 join bonus | pass |
| F-02 | duplicate join does not double-charge | pass |
| F-03 | USER with 0 balance cannot join a paid tournament | pass |
| F-04 | withdraw refunds the net fee | pass |
| F-05 | join/withdraw/rejoin cycle is money-neutral | pass |
| F-06 | USER edits own bio/username | pass |
| F-07 | USER reads own email/phone via my_profile (only own row) | pass |
| F-08 | public profile columns remain readable (leaderboards, public profiles) | pass |
| F-09 | ADMIN reads admin_profiles; USER gets nothing | pass |
| F-10 | MODERATOR can ban a USER | pass |
| F-11 | MODERATOR cannot ban an ADMIN | pass |
| F-12 | ADMIN cannot change roles | pass |
| F-13 | SUPER_ADMIN can change roles | pass |
| F-14 | SUPER_ADMIN reads audit log (policy gap fixed); USER cannot | pass |
| F-15 | signed-in USER can trigger their own legitimate XP event | pass |
| F-16 | USER cannot award XP to someone else | pass |
| F-17 | USER can create a normally-funded tournament | pass |
| F-18 | notification path (info) | pass |
| F-19 | USER can open and read their own dispute | pass |

## Browser (Chromium, real stack), 15 routes per role, all four roles
- Before (production code): ADMIN, MODERATOR and SUPER_ADMIN were redirected away from every `/admin` URL on load;
  every role hit failing requests on `/tournaments`, `/profile` and tournament pages; the audit-log page crashed.
- After: 0 console errors and 0 failed requests on 60 page loads; USER bounced from `/admin`; sign-out clears the
  session and the back button does not restore a protected page.
- Real UI money path: join charged the fee once (+10 join bonus), withdraw refunded it, a rapid double-click joined once.

## Additional defects found and fixed (not in the original migrations)
| ID | Finding | Fix |
|---|---|---|
| A-1 | Legacy-named policies kept free join, audit forging and any-path avatar/clip uploads open | migration 000003 |
| A-2 | ~30 policies listed ADMIN/MODERATOR only, so SUPER_ADMIN had less access than ADMIN | migration 000003 (policy rewrite) |
| A-3 | My `award_gamercred` wrote to a table that does not exist in production | migration 000001, now uses `xp_events` and `xp_to_level()` |
| A-4 | `auto_expire_tournaments` referenced missing columns and failed on every /tournaments load | migration 000004 (safe no-op, see decision below) |
| A-5 | Audit log page crashed on severity `info` | `AdminAuditLog.tsx` |
| A-6 | Queries on columns/tables that do not exist: `registered_at`, `games.slug`, `organizers.verified`, `tournament_disputes`, `fraud_flags` | `Profile.tsx`, `AdminTournaments.tsx`, `TournamentDetail.tsx` |

## Verification
`tsc` clean, eslint 0 errors (132 warnings), vitest 20/20, `npm run test:db` 118/118, Playwright 96/96, build OK.

## Second pass: items that were "not verified", now tested
Added to the local replica: a real mail server (Mailpit), the real Storage service, and real concurrency.

| Area | Result |
|---|---|
| Email: register, unconfirmed sign-in refused, confirmation email, forgot/reset password, sign in with the new password | 11/11, repeated 3x |
| Links opened in a *different browser* from the one that asked (the common phone case) | broken with the default PKCE links; fixed with `token_hash` templates + friendly handling (`docs/EMAIL_TEMPLATES.md`) |
| Storage (real service): own-folder scoping, no arbitrary paths, private proofs, signed URLs, file-type limits | 20/20 |
| Concurrency: 12 parallel joins, racing two paid tournaments, 10 racing for 2 seats, 8 parallel withdrawals, 40 parallel XP claims | 5/5 after fixes |
| Phone layout, 4 roles x 16 routes (64 loads) | 0 issues |
| Admin write actions through the UI (ban, unban, moderator limits, moderation queue) | 6/6 |
| New tables and functions (permissions, room-code privacy, BR scoring, auto-expire) | 31/31 |
| Release script `supabase/release/apply.sh` run from the production baseline, then every suite | all pass; `verify.sql` 16/16 |

### Bugs found by this pass (all fixed)
| ID | Finding | Fix |
|---|---|---|
| B-1 | `join_tournament`/`withdraw` adjusted `current_players` by hand while production's trigger also recounts, so every join counted twice and tournaments looked full at half capacity | recount instead of increment (000001) |
| B-2 | `award_gamercred` could exceed the daily cap and lose updates under parallel calls | per-user advisory lock (000001) |
| B-3 | `match-proofs` bucket was never created; every proof upload would fail | created, private, images only (000002) |
| B-4 | Any signed-in user could overwrite any tournament's BR scoring, add kills to anyone's standings, or wipe a tournament's round-robin fixtures | `can_manage_tournament` guards (000005) |
| B-5 | `submit_br_game_result` (in the repo, never deployed) let anyone submit for anyone | rewritten with ownership checks (000005) |
| B-6 | Confirmation/reset links silently failed when opened in another browser | `token_hash` support + clear message |
| B-7 | `/admin/incidents` and `/admin/community` queried columns/tables that do not exist | schema aligned / queries fixed |
| B-8 | 11 tables the app uses were missing in production | created with closed-by-default RLS (000005) |
| B-9 | `auto_expire_tournaments` could never run | completes ONGOING tournaments past start + duration + 24h (000004) |

## Still not verified
- **Realtime** live updates (no Realtime service locally); the tournament page's live refresh is untested.
- **Real email delivery:** tested with a local mail server; your SMTP provider, domain records (SPF/DKIM) and inbox placement are untested.
- **Other browsers:** Chromium only (not Safari or Firefox); no real phone.
- **Real production data:** only counts and bucket object names were read. Existing rows were not inspected.
- **Load:** parallel correctness was tested, not throughput.
- **Hosted Supabase settings** (CAPTCHA, rate limits, email templates, SMTP) can only be set in the dashboard: see `supabase/release/README.md`.

## What only you can do
See `supabase/release/README.md` (backup, run `apply.sh`, deploy, create the first SUPER_ADMIN, email/SMTP settings,
clean two files from public storage, legal review).
