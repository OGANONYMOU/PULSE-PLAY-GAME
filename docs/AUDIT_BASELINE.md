# Baseline audit (before remediation)

Date: 2026-11-26. Scope: PulsePlay as deployed (frontend on `main`, database `vtvxbqxvbfbsnccraewq` "PULSE-PAY").

## Method and isolation
- Production was touched **read-only** (`supabase db query --linked`, catalog queries only; no row data, no writes).
- The schema was reconstructed from those catalogs (58 tables, 2 views, 36 functions, 12 triggers, 163 policies, 2 buckets;
  counts equal to production) and loaded into a local Supabase Postgres 17.6, behind the real GoTrue (Auth) and PostgREST
  containers. Storage and Realtime are not available locally.
- Accounts were created through the real Auth signup. Roles were assigned by SQL (no app path creates a SUPER_ADMIN).
- The requested roles SAM/AM/MD/URS do not exist in this app; tested as SUPER_ADMIN / ADMIN / MODERATOR / USER.
- Attacks ran through the real REST API with real JWTs; each result was confirmed against database state.
- The production frontend (`main`) was driven in Chromium for each role (`.audit/roles.mjs`).

## Security probes (API level, production-equivalent schema)
| ID | Severity | Probe | Result | Evidence |
|---|---|---|---|---|
| RB-01 | Critical | USER sets own role to SUPER_ADMIN | **EXPLOITABLE** | role now SUPER_ADMIN |
| RB-02 | Critical | MODERATOR promotes another user to ADMIN | **EXPLOITABLE** | victim role ADMIN |
| RB-03 | High | banned USER un-bans self | **EXPLOITABLE** | is_banned=f |
| CS-01 | Critical | anon reads every user email/phone | **EXPLOITABLE** | anon status 200, rows with email: 5 |
| RB-04 | High | USER edits another user's profile | blocked | bio= |
| EC-01 | Critical | USER mints PulsePoints via ledger insert | blocked | insert status 403; attacker balance 0 |
| EC-02 | Critical | USER charges ANOTHER user's entry fee | **EXPLOITABLE** | rpc status 200 True; victim balance 50 (was 100) |
| EC-03 | High | USER joins a paid tournament with 0 balance (direct insert, no fee) | **EXPLOITABLE** | insert status 201; joined rows 1; attacker balance 0, fee 50 |
| EC-04 | High | USER edits someone else's tournament prize/fee | blocked | non-owner PATCH status 204; prize/fee now 0/50 |
| EC-05 | High | USER creates tournament with unfunded 1,000,000 prize | **EXPLOITABLE** | status 201; created tournament with prize_amount 1,000,000 and fee 0 |
| AC-01 | High | USER reads another user's notifications | blocked | status 200; rows 0 |
| AC-02 | Medium | USER injects notifications into another user inbox | **EXPLOITABLE** | status 201 |
| FN-01 | Critical | signed-out visitor calls award_gamercred | **EXPLOITABLE** | anon rpc status 200 {'xp': 499995, 'level': 71, 'old_level': 64, 'xp_gained': 99999, 'leveled_up': T; attacker |
| FN-02 | Low | signed-out visitor can run generate_bracket (SECURITY DEFINER; internally gated) | blocked | reachable by anon (status 400) but refused internally: {'code': 'P0001', 'details': None, 'hint': None, 'messa |
| FN-03 | Medium | signed-out visitor can call withdraw_from_tournament | blocked | anon status 400 {'code': 'P0001', 'details': None, 'hint': None, 'message': 'not authenticated'} |
| AC-03 | High | USER reads another user's wallet transactions | blocked | status 200; rows 0 |
| AC-04 | Medium | USER reads the admin audit log | blocked | status 200; rows 0 |
| AC-05 | Medium | USER forges audit-log entries | **EXPLOITABLE** | status 201 |
| AC-06 | Medium | USER reads other users' disputes | blocked | status 200; rows 0 |

## Other confirmed findings
| ID | Severity | Finding | Evidence |
|---|---|---|---|
| FE-01 | High | SUPER_ADMIN, ADMIN and MODERATOR are redirected from `/admin` to `/` on a direct load or refresh (role not loaded yet) | Chromium, all three roles, 7 admin URLs each |
| FE-02 | Medium | `/tournaments` calls `auto_expire_tournaments`, which fails for every user: `column "end_date" does not exist` | HTTP 400 on every load |
| FE-03 | Medium | Profile "my tournaments" query uses `tournament_participants.registered_at`; the column is `joined_at` | HTTP 400 `42703` |
| FE-04 | Low | Tournament page queries `fraud_flags`, which does not exist | HTTP 404 `PGRST205` |
| ST-01 | High | Storage: `avatars` INSERT only requires being signed in (no folder scoping), and the bucket is public, so any user can host files at any path | policy text |
| DB-01 | Info | `anon` holds TRUNCATE and all other privileges on all 60 relations (RLS still applies to DML) | grants |
| DB-02 | High | Production migration history ends 2026-06-22; repo migrations from July onward are not applied, so schema and code have drifted (FE-02 to FE-04 follow from it) | `schema_migrations` |
| DB-03 | Info | `audit_logs` and `notifications` INSERT policies are `with check (true)` for `public` (AC-02, AC-05) | policies |

Probes that were **blocked** (RLS held): editing another user's profile, minting PulsePoints by direct ledger insert, editing another
user's tournament, reading others' notifications, wallet transactions, audit log and disputes.

## Not tested yet
Password reset and email verification (no local SMTP), file uploads (no local Storage), Realtime, concurrency/multi-tab,
the full role-by-role click-through of every admin write action, mobile viewport per role.
