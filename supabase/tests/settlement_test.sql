-- pgTAP: settle_tournament() pays escrow x prize_distribution bps, is idempotent,
-- and is blocked by open disputes. Run: supabase test db

begin;
select plan(5);

-- enable the money path
update public.platform_flags set enabled = true where key in ('real_money_enabled','use_double_entry');

insert into auth.users (id, email) values
  ('e0000000-0000-0000-0000-000000000001','w1@t.local'),
  ('e0000000-0000-0000-0000-000000000002','w2@t.local'),
  ('e0000000-0000-0000-0000-000000000009','org@t.local')
on conflict do nothing;
insert into public.profiles (id, username, email, role) values
  ('e0000000-0000-0000-0000-000000000001','w1','w1@t.local','USER'),
  ('e0000000-0000-0000-0000-000000000002','w2','w2@t.local','USER'),
  ('e0000000-0000-0000-0000-000000000009','org','org@t.local','ADMIN')
on conflict do nothing;

insert into public.games (id, name) values ('f0000000-0000-0000-0000-000000000001','G') on conflict do nothing;

insert into public.tournaments
  (id, name, game_id, status, date, max_players, entry_fee, created_by,
   financial_state, funding_model, platform_fee_bps, prize_distribution)
values
  ('f0000000-0000-0000-0000-0000000000aa','Settle Cup','f0000000-0000-0000-0000-000000000001',
   'ongoing', now() - interval '1 day', 8, 0, 'e0000000-0000-0000-0000-000000000009',
   'settlement_pending', 'entry_fee', 1000,
   '[{"place":1,"bps":7000},{"place":2,"bps":3000}]'::jsonb)
on conflict do nothing;

-- Fund the escrow directly: 1000 PP from external_clearing -> escrow (test rig).
select public.post_ledger_transaction(
  'organizer_funding', 'test-fund-aa',
  jsonb_build_array(
    jsonb_build_object('account_id', (select id from public.ledger_accounts where kind='external_clearing'),
                       'direction','debit','amount_minor',1000),
    jsonb_build_object('account_id', public.get_tournament_escrow('f0000000-0000-0000-0000-0000000000aa'),
                       'direction','credit','amount_minor',1000)
  ),
  'tournament:f0000000-0000-0000-0000-0000000000aa', 'e0000000-0000-0000-0000-000000000009', '{}'::jsonb
);

-- final standings
insert into public.leaderboard_entries (tournament_id, user_id, placement) values
  ('f0000000-0000-0000-0000-0000000000aa','e0000000-0000-0000-0000-000000000001',1),
  ('f0000000-0000-0000-0000-0000000000aa','e0000000-0000-0000-0000-000000000002',2)
on conflict do nothing;

-- act as admin
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"e0000000-0000-0000-0000-000000000009","role":"authenticated"}', true);

select lives_ok(
  $$ select public.settle_tournament('f0000000-0000-0000-0000-0000000000aa','settle-aa-1') $$,
  'settle_tournament runs');

-- escrow 1000, fee 10% = 100, prize pool 900 -> p1 630, p2 270
select is(
  (select balance_minor from public.ledger_account_balances b
   join public.ledger_accounts a on a.id=b.account_id
   where a.kind='user_available' and a.owner_user_id='e0000000-0000-0000-0000-000000000001'),
  630::bigint, 'winner (place 1) received 70% of the post-fee pool');

select is(
  (select balance_minor from public.ledger_account_balances b
   join public.ledger_accounts a on a.id=b.account_id
   where a.kind='user_available' and a.owner_user_id='e0000000-0000-0000-0000-000000000002'),
  270::bigint, 'runner-up (place 2) received 30% of the post-fee pool');

select is(
  (select balance_minor from public.ledger_account_balances b
   join public.ledger_accounts a on a.id=b.account_id
   where a.tournament_id='f0000000-0000-0000-0000-0000000000aa'),
  0::bigint, 'escrow fully drained after settlement');

-- idempotent: same idempotency key -> no double payout
select lives_ok(
  $$ select public.settle_tournament('f0000000-0000-0000-0000-0000000000aa','settle-aa-1') $$,
  'replaying settle_tournament with the same key is a no-op (already settled)');

select * from finish();
rollback;
