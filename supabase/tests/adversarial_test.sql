-- pgTAP: regression tests for the Phase 12 adversarial fixes.
-- Run: supabase test db

begin;
select plan(7);

update public.platform_flags set enabled = true
  where key in ('real_money_enabled','use_double_entry','paid_registration_enabled');

insert into auth.users (id, email, email_confirmed_at) values
  ('c0000000-0000-0000-0000-00000000000a','att@t.local', now()),
  ('c0000000-0000-0000-0000-00000000000b','org2@t.local', now()),
  ('c0000000-0000-0000-0000-00000000000c','adm2@t.local', now())
on conflict do nothing;
insert into public.profiles (id, username, email, role) values
  ('c0000000-0000-0000-0000-00000000000a','att','att@t.local','USER'),
  ('c0000000-0000-0000-0000-00000000000b','org2','org2@t.local','USER'),
  ('c0000000-0000-0000-0000-00000000000c','adm2','adm2@t.local','ADMIN')
on conflict do nothing;
insert into public.games (id, name) values ('c0000000-0000-0000-0000-0000000000f1','G') on conflict do nothing;

insert into public.tournaments (id, name, game_id, status, date, max_players, entry_fee, created_by, financial_state)
values ('c0000000-0000-0000-0000-0000000000d1','Paid Adv','c0000000-0000-0000-0000-0000000000f1',
        'upcoming', now() + interval '2 days', 8, 100, 'c0000000-0000-0000-0000-00000000000b','settlement_pending')
on conflict do nothing;

-- 1. post_ledger_transaction rejects an unbalanced call with a clear error (not NULL).
select throws_like($$
  select public.post_ledger_transaction('admin_adjustment','adv-unbal',
    jsonb_build_array(
      jsonb_build_object('account_id',(select id from public.ledger_accounts where kind='admin_adjustment'),'direction','debit','amount_minor',10),
      jsonb_build_object('account_id',(select id from public.ledger_accounts where kind='platform_fee'),'direction','credit','amount_minor',9)),
    'adv:unbal','c0000000-0000-0000-0000-00000000000c'::uuid, jsonb_build_object('reason','x'))
$$, '%unbalanced%', 'post_ledger_transaction rejects unbalanced legs');

-- 2. a (kind, reference) collision is NOT swallowed as an idempotency race.
select lives_ok($$
  select public.post_ledger_transaction('admin_adjustment','adv-k1',
    jsonb_build_array(
      jsonb_build_object('account_id',(select id from public.ledger_accounts where kind='admin_adjustment'),'direction','debit','amount_minor',10),
      jsonb_build_object('account_id', public.get_or_create_user_account('c0000000-0000-0000-0000-00000000000a','user_available'),'direction','credit','amount_minor',10)),
    'adv:ref:reused','c0000000-0000-0000-0000-00000000000c'::uuid, jsonb_build_object('reason','x'))
$$, 'first txn with reference adv:ref:reused posts');
select throws_ok($$
  select public.post_ledger_transaction('admin_adjustment','adv-k2-different-idem',
    jsonb_build_array(
      jsonb_build_object('account_id',(select id from public.ledger_accounts where kind='admin_adjustment'),'direction','debit','amount_minor',10),
      jsonb_build_object('account_id', public.get_or_create_user_account('c0000000-0000-0000-0000-00000000000a','user_available'),'direction','credit','amount_minor',10)),
    'adv:ref:reused','c0000000-0000-0000-0000-00000000000c'::uuid, jsonb_build_object('reason','x'))
$$, '23505', NULL, 'reusing (kind,reference) with a new idempotency key RAISES (not a silent NULL)');

-- 3. settle_tournament: a random authenticated user cannot settle.
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"c0000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);
select throws_like($$ select public.settle_tournament('c0000000-0000-0000-0000-0000000000d1','adv-settle-1') $$,
  '%not authorized%', 'non-admin non-organizer cannot settle_tournament');

-- 4. organizer cannot self-enter their own PAID tournament.
select set_config('request.jwt.claims','{"sub":"c0000000-0000-0000-0000-00000000000b","role":"authenticated"}', true);
select throws_like($$ select public.join_tournament('c0000000-0000-0000-0000-0000000000d1','org2',gen_random_uuid()) $$,
  '%organizer cannot enter%', 'organizer self-entry into own paid tournament is rejected');

-- 5. staff/organizer cannot INSERT a participant into a PAID tournament directly.
select throws_ok($$
  insert into public.tournament_participants (tournament_id, user_id, status)
  values ('c0000000-0000-0000-0000-0000000000d1','c0000000-0000-0000-0000-00000000000a','joined')
$$, NULL, 'direct participant INSERT into a paid tournament is denied even for the organizer');

-- 6. platform_settings does not leak sensitive keys to authenticated.
select is(
  (select count(*)::int from public.platform_settings where key not in
     ('purchase','payout','platform','prize_distribution_default')),
  0,
  'authenticated only sees the 4 non-sensitive platform_settings rows');

select * from finish();
rollback;
