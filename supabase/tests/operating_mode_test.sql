-- pgTAP: operating-mode double gate + defect-3 accounting equation.
-- Run: supabase test db

begin;
select plan(9);

-- ── double gate: pp_purchase_enabled requires operating_mode AND real_money AND key
update public.platform_flags set enabled = true  where key = 'real_money_enabled';
update public.platform_flags set enabled = true  where key = 'pp_purchase_enabled';
update public.platform_flags set enabled = false where key = 'operating_mode_real_money';

select is(public.platform_flag('pp_purchase_enabled'), false,
  'pp_purchase_enabled is FALSE while operating_mode_real_money is off (even with real_money_enabled + key on)');

select throws_like($$ select public.require_real_money_mode() $$, '%PLAY_MONEY%',
  'require_real_money_mode() raises in PLAY_MONEY mode');

update public.platform_flags set enabled = true where key = 'operating_mode_real_money';
select is(public.platform_flag('pp_purchase_enabled'), true,
  'pp_purchase_enabled becomes TRUE once all three gates are on');
select lives_ok($$ select public.require_real_money_mode() $$,
  'require_real_money_mode() passes in REAL_MONEY mode');

-- ── trg_tournaments_block_paid
insert into auth.users (id, email) values ('f1000000-0000-0000-0000-000000000001','om@t.local') on conflict do nothing;
insert into public.profiles (id, username, email, role) values
  ('f1000000-0000-0000-0000-000000000001','om','om@t.local','USER') on conflict do nothing;
insert into public.games (id, name) values ('f1000000-0000-0000-0000-0000000000f1','G') on conflict do nothing;

update public.platform_flags set enabled = false where key = 'operating_mode_real_money';
select throws_like($$
  insert into public.tournaments (id, name, game_id, status, date, max_players, entry_fee, created_by)
  values ('f1000000-0000-0000-0000-0000000000d1','Paid PM','f1000000-0000-0000-0000-0000000000f1',
          'upcoming', now() + interval '2 days', 8, 100, 'f1000000-0000-0000-0000-000000000001')
$$, '%PLAY_MONEY%', 'paid tournament INSERT is blocked in PLAY_MONEY mode');

select lives_ok($$
  insert into public.tournaments (id, name, game_id, status, date, max_players, entry_fee, created_by)
  values ('f1000000-0000-0000-0000-0000000000d2','Free PM','f1000000-0000-0000-0000-0000000000f1',
          'upcoming', now() + interval '2 days', 8, 0, 'f1000000-0000-0000-0000-000000000001')
$$, 'free tournament INSERT is allowed in PLAY_MONEY mode');

-- ── Defect 3: paid join funds escrow exactly (accounting equation)
update public.platform_flags set enabled = true where key in
  ('operating_mode_real_money','real_money_enabled','use_double_entry','paid_registration_enabled');

insert into auth.users (id, email, email_confirmed_at) values
  ('f1000000-0000-0000-0000-000000000002','p1@t.local', now()) on conflict do nothing;
insert into public.profiles (id, username, email, role) values
  ('f1000000-0000-0000-0000-000000000002','p1','p1@t.local','USER') on conflict do nothing;

-- give p1 300 PP via a controlled opening-balance transaction
select public.post_ledger_transaction('admin_adjustment','om-seed-p1',
  jsonb_build_array(
    jsonb_build_object('account_id',(select id from public.ledger_accounts where kind='admin_adjustment'),'direction','debit','amount_minor',300),
    jsonb_build_object('account_id', public.get_or_create_user_account('f1000000-0000-0000-0000-000000000002','user_available'),'direction','credit','amount_minor',300)),
  'om:seed:p1','f1000000-0000-0000-0000-000000000001'::uuid, jsonb_build_object('reason','test seed'));

insert into public.tournaments (id, name, game_id, status, date, max_players, entry_fee, created_by, financial_state)
values ('f1000000-0000-0000-0000-0000000000d3','Paid RM','f1000000-0000-0000-0000-0000000000f1',
        'upcoming', now() + interval '2 days', 8, 100, 'f1000000-0000-0000-0000-000000000001','registration_open')
on conflict do nothing;

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"f1000000-0000-0000-0000-000000000002","role":"authenticated"}', true);
select lives_ok($$ select public.join_tournament('f1000000-0000-0000-0000-0000000000d3','p1','aaaaaaaa-1111-1111-1111-111111111111'::uuid) $$,
  'paid join succeeds in REAL_MONEY mode with sufficient balance');
reset role;

select is(
  (select balance_minor from public.ledger_account_balances b join public.ledger_accounts a on a.id=b.account_id
   where a.kind='user_available' and a.owner_user_id='f1000000-0000-0000-0000-000000000002'),
  200::bigint, 'defect 3: user_available decreased by exactly the 100 PP entry fee');
select is(
  (select balance_minor from public.ledger_account_balances where tournament_id='f1000000-0000-0000-0000-0000000000d3'),
  100::bigint, 'defect 3: tournament_escrow increased by exactly 100 PP (no value lost or created)');

select * from finish();
rollback;
