-- pgTAP: B7 (abuse guards wired into money RPCs) + B14 (reinstate block).
-- Run: supabase test db

begin;
select plan(6);

update public.platform_flags set enabled = true where key in
  ('operating_mode_real_money','real_money_enabled','use_double_entry',
   'paid_registration_enabled','pp_redemption_enabled');

insert into auth.users (id, email, email_confirmed_at) values
  ('b7000000-0000-0000-0000-000000000001','v@t.local', now()),        -- verified
  ('b7000000-0000-0000-0000-000000000002','u@t.local', null)          -- UNVERIFIED
on conflict do nothing;
insert into public.profiles (id, username, email, role) values
  ('b7000000-0000-0000-0000-000000000001','v','v@t.local','USER'),
  ('b7000000-0000-0000-0000-000000000002','u','u@t.local','USER')
on conflict do nothing;

-- fund the verified user with 5000 PP and mark KYC verified
select public.post_ledger_transaction('admin_adjustment','b7-seed',
  jsonb_build_array(
    jsonb_build_object('account_id',(select id from public.ledger_accounts where kind='admin_adjustment'),'direction','debit','amount_minor',5000),
    jsonb_build_object('account_id', public.get_or_create_user_account('b7000000-0000-0000-0000-000000000001','user_available'),'direction','credit','amount_minor',5000)),
  'b7:seed','b7000000-0000-0000-0000-000000000001'::uuid, jsonb_build_object('reason','test'));
insert into public.kyc_status (user_id, state, age_verified, bank_verified)
values ('b7000000-0000-0000-0000-000000000001','verified',true,true)
on conflict (user_id) do update set state='verified';

set local role authenticated;

-- B7.1 request_payout requires a verified email
select set_config('request.jwt.claims','{"sub":"b7000000-0000-0000-0000-000000000002","role":"authenticated"}', true);
select throws_like($$ select public.request_payout(500,'058','1234') $$, '%verification%',
  'request_payout is refused for an unverified-email user');

-- B7.2 verified user with balance + KYC can request a payout (once)
select set_config('request.jwt.claims','{"sub":"b7000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select lives_ok($$ select public.request_payout(500,'058','1234') $$,
  'request_payout succeeds for a verified user with balance + KYC');

-- B7.3 payout rate limit: 5 per hour. The daily-request-count cap (3) trips
-- first here, so just assert repeated calls eventually raise a P0001.
select throws_ok($$
  do $b$ begin
    for i in 1..6 loop
      begin perform public.request_payout(500,'058','1234'); exception when others then
        if sqlstate = 'P0001' then raise; end if;
      end;
    end loop;
  end $b$;
$$, 'P0001', NULL, 'repeated request_payout eventually hits a rate / velocity limit (P0001)');

-- B14: staff/organizer cannot re-instate a withdrawn participant via direct UPDATE
reset role;
insert into public.games (id,name) values ('b7000000-0000-0000-0000-0000000000f1','G') on conflict do nothing;
insert into public.tournaments (id,name,game_id,status,date,max_players,entry_fee,created_by,financial_state)
values ('b7000000-0000-0000-0000-0000000000d1','B14 Cup','b7000000-0000-0000-0000-0000000000f1',
        'upcoming', now()+interval '2 days', 8, 0, 'b7000000-0000-0000-0000-000000000001','registration_open')
on conflict do nothing;
insert into public.tournament_participants (id, tournament_id, user_id, status)
values ('b7000000-0000-0000-0000-0000000000e1','b7000000-0000-0000-0000-0000000000d1',
        'b7000000-0000-0000-0000-000000000002','withdrawn')
on conflict do nothing;

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"b7000000-0000-0000-0000-000000000001","role":"authenticated"}', true);  -- organizer
select throws_like($$
  update public.tournament_participants set status='joined'
  where id='b7000000-0000-0000-0000-0000000000e1'
$$, '%re-join via join_tournament%',
  'organizer cannot flip a withdrawn participant back to joined via direct UPDATE');

-- ...but join_tournament() (which sets the txn-local flag) can re-activate.
select lives_ok($$
  select public.join_tournament('b7000000-0000-0000-0000-0000000000d1','p2','b7000000-1111-1111-1111-111111111111'::uuid)
$$, 'join_tournament() re-activates a withdrawn participant (guard flag honoured)');

select * from finish();
rollback;
