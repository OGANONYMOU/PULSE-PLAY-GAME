-- pgTAP: join_tournament() behaviour — capacity, paid gate, balance, idempotency.
-- Run: supabase test db

begin;
select plan(8);

insert into auth.users (id, email) values
  ('a1000000-0000-0000-0000-000000000001','j1@t.local'),
  ('a1000000-0000-0000-0000-000000000002','j2@t.local'),
  ('a1000000-0000-0000-0000-000000000003','j3@t.local')
on conflict do nothing;
insert into public.profiles (id, username, email, role) values
  ('a1000000-0000-0000-0000-000000000001','j1','j1@t.local','USER'),
  ('a1000000-0000-0000-0000-000000000002','j2','j2@t.local','USER'),
  ('a1000000-0000-0000-0000-000000000003','j3','j3@t.local','USER')
on conflict do nothing;

insert into public.games (id, name) values ('c1000000-0000-0000-0000-000000000001','G')
on conflict do nothing;

-- FREE, capacity 2
insert into public.tournaments (id, name, game_id, status, date, max_players, entry_fee, created_by)
values ('b1000000-0000-0000-0000-000000000001','Free 2-slot','c1000000-0000-0000-0000-000000000001',
        'upcoming', now() + interval '2 days', 2, 0, 'a1000000-0000-0000-0000-000000000003')
on conflict do nothing;
-- PAID, entry_fee 100
insert into public.tournaments (id, name, game_id, status, date, max_players, entry_fee, created_by)
values ('b1000000-0000-0000-0000-000000000002','Paid','c1000000-0000-0000-0000-000000000001',
        'upcoming', now() + interval '2 days', 8, 100, 'a1000000-0000-0000-0000-000000000003')
on conflict do nothing;
-- FREE, capacity 4 — for the idempotency test
insert into public.tournaments (id, name, game_id, status, date, max_players, entry_fee, created_by)
values ('b1000000-0000-0000-0000-000000000003','Free idem','c1000000-0000-0000-0000-000000000001',
        'upcoming', now() + interval '2 days', 4, 0, 'a1000000-0000-0000-0000-000000000003')
on conflict do nothing;

create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub',p,'role','authenticated')::text, true);
end $$;

set local role authenticated;

select pg_temp.as_user('a1000000-0000-0000-0000-000000000001');
select lives_ok($$ select public.join_tournament('b1000000-0000-0000-0000-000000000001','j1',gen_random_uuid()) $$,
  'free join #1 succeeds');

select pg_temp.as_user('a1000000-0000-0000-0000-000000000002');
select lives_ok($$ select public.join_tournament('b1000000-0000-0000-0000-000000000001','j2',gen_random_uuid()) $$,
  'free join #2 succeeds (capacity reached)');

select pg_temp.as_user('a1000000-0000-0000-0000-000000000003');
select throws_like($$ select public.join_tournament('b1000000-0000-0000-0000-000000000001','j3',gen_random_uuid()) $$,
  '%full%', 'join #3 rejected: tournament is full');

select pg_temp.as_user('a1000000-0000-0000-0000-000000000001');
select throws_like($$ select public.join_tournament('b1000000-0000-0000-0000-000000000001','j1',gen_random_uuid()) $$,
  '%already registered%', 'same user cannot join twice');

select pg_temp.as_user('a1000000-0000-0000-0000-000000000001');
select throws_like($$ select public.join_tournament('b1000000-0000-0000-0000-000000000002','j1',gen_random_uuid()) $$,
  '%temporarily unavailable%', 'paid join blocked by kill switch (flags default off)');

reset role;
update public.platform_flags set enabled = true where key in ('real_money_enabled','paid_registration_enabled');
set local role authenticated;

select pg_temp.as_user('a1000000-0000-0000-0000-000000000001');
select throws_like($$ select public.join_tournament('b1000000-0000-0000-0000-000000000002','j1',gen_random_uuid()) $$,
  '%insufficient%', 'paid join blocked: insufficient PulsePoints');

-- idempotency: same client_request_id twice -> one seat only
select pg_temp.as_user('a1000000-0000-0000-0000-000000000002');
select lives_ok($$
  select public.join_tournament('b1000000-0000-0000-0000-000000000003','j2','77777777-0000-0000-0000-000000000007'::uuid);
  select public.join_tournament('b1000000-0000-0000-0000-000000000003','j2','77777777-0000-0000-0000-000000000007'::uuid);
$$, 'replaying the same client_request_id does not throw');

select is(
  (select count(*)::int from public.tournament_participants
   where tournament_id = 'b1000000-0000-0000-0000-000000000003'
     and user_id = 'a1000000-0000-0000-0000-000000000002'),
  1,
  'idempotent replay produced exactly one participant row'
);

select * from finish();
rollback;
