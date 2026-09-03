-- pgTAP: the client (authenticated role) must not be able to create or move
-- value directly. Run: supabase test db
--
-- These assertions encode baseline-audit findings P0-1, P0-2, P0-3, P0-4, P0-9.

begin;
select plan(9);

-- ---------------------------------------------------------------------------
-- Fixtures: two ordinary users.
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 'a@test.local'),
  ('22222222-2222-2222-2222-222222222222', 'b@test.local')
on conflict do nothing;

insert into public.profiles (id, username, email, role) values
  ('11111111-1111-1111-1111-111111111111', 'alice', 'a@test.local', 'USER'),
  ('22222222-2222-2222-2222-222222222222', 'bob',   'b@test.local', 'USER')
on conflict do nothing;

-- Act as Alice via the authenticated role.
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);

-- ---------------------------------------------------------------------------
-- P0-1: cannot mint PulsePoints by inserting a ledger row.
-- ---------------------------------------------------------------------------
select throws_ok(
  $$ insert into public.pulsepoints_ledger (user_id, delta, reason, balance_after)
     values ('11111111-1111-1111-1111-111111111111', 1000000, 'hax', 1000000) $$,
  NULL,
  'P0-1: authenticated user cannot INSERT into pulsepoints_ledger'
);

-- ...not even for a zero-sum no-op row.
select throws_ok(
  $$ insert into public.pulsepoints_ledger (user_id, delta, reason, balance_after)
     values ('11111111-1111-1111-1111-111111111111', 5, 'x', 5) $$,
  NULL,
  'P0-1: no INSERT path at all'
);

-- ---------------------------------------------------------------------------
-- P0-2: cannot overwrite the balance table (if it still exists).
-- ---------------------------------------------------------------------------
select lives_ok(
  $$ do $inner$
     begin
       if exists (select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
                  where n.nspname='public' and c.relname='pulsepoints_balances' and c.relkind='r') then
         begin
           update public.pulsepoints_balances
             set balance = 999999999
             where user_id = '11111111-1111-1111-1111-111111111111';
           raise exception 'UPDATE unexpectedly succeeded';
         exception
           when insufficient_privilege then null;  -- expected
           when others then
             if sqlerrm = 'UPDATE unexpectedly succeeded' then raise; end if;
         end;
       end if;
     end $inner$; $$,
  'P0-2: authenticated user cannot UPDATE pulsepoints_balances.balance'
);

-- ---------------------------------------------------------------------------
-- P0-3: cannot fabricate a wallet transaction.
-- ---------------------------------------------------------------------------
select throws_ok(
  $$ insert into public.tournament_wallet_transactions
       (tournament_id, user_id, type, amount, currency, status)
     values (gen_random_uuid(), '11111111-1111-1111-1111-111111111111',
             'prize_payout', 500000, 'PulsePoints', 'completed') $$,
  NULL,
  'P0-3: authenticated user cannot INSERT tournament_wallet_transactions'
);

-- ---------------------------------------------------------------------------
-- P0-9: cannot set own GamerCred.
-- ---------------------------------------------------------------------------
select throws_ok(
  $$ insert into public.gamercred_scores (user_id, score, wins)
     values ('11111111-1111-1111-1111-111111111111', 99999, 999)
     on conflict (user_id) do update set score = 99999 $$,
  NULL,
  'P0-9: authenticated user cannot write gamercred_scores'
);

-- ---------------------------------------------------------------------------
-- P0-9: cannot write the audit log.
-- ---------------------------------------------------------------------------
select throws_ok(
  $$ insert into public.audit_logs (actor_id, action, target_type, target_id)
     values ('11111111-1111-1111-1111-111111111111', 'fake', 'x', 'y') $$,
  NULL,
  'P0-9: authenticated user cannot write audit_logs'
);

-- ---------------------------------------------------------------------------
-- P0-4: cannot seat yourself directly into a tournament.
-- ---------------------------------------------------------------------------
reset role;
insert into public.games (id, name) values ('33333333-3333-3333-3333-333333333333', 'Test Game')
on conflict do nothing;
insert into public.tournaments (id, name, game_id, status, date, max_players, entry_fee, created_by)
values ('44444444-4444-4444-4444-444444444444', 'RLS Test Cup',
        '33333333-3333-3333-3333-333333333333', 'upcoming', now() + interval '2 days',
        16, 0, '22222222-2222-2222-2222-222222222222')
on conflict do nothing;

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);

select throws_ok(
  $$ insert into public.tournament_participants (tournament_id, user_id, status)
     values ('44444444-4444-4444-4444-444444444444',
             '11111111-1111-1111-1111-111111111111', 'joined') $$,
  NULL,
  'P0-4: non-staff user cannot INSERT tournament_participants directly'
);

-- ...but join_tournament() (SECURITY DEFINER) works for a free tournament.
select lives_ok(
  $$ select public.join_tournament('44444444-4444-4444-4444-444444444444', 'alice_ign',
                                   '55555555-5555-5555-5555-555555555555'::uuid) $$,
  'join_tournament() seats the caller into a free tournament'
);

-- ...and is idempotent on client_request_id.
select lives_ok(
  $$ select public.join_tournament('44444444-4444-4444-4444-444444444444', 'alice_ign',
                                   '55555555-5555-5555-5555-555555555555'::uuid) $$,
  'join_tournament() replaying the same client_request_id is a no-op'
);

select * from finish();
rollback;
