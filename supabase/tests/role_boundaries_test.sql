-- pgTAP: MODERATOR is not ADMIN (baseline-audit P0-8, DB half).
-- Run: supabase test db

begin;
select plan(5);

insert into auth.users (id, email) values
  ('d0000000-0000-0000-0000-00000000000a','mod@t.local'),
  ('d0000000-0000-0000-0000-00000000000b','adm@t.local'),
  ('d0000000-0000-0000-0000-00000000000c','usr@t.local')
on conflict do nothing;
insert into public.profiles (id, username, email, role) values
  ('d0000000-0000-0000-0000-00000000000a','mod','mod@t.local','MODERATOR'),
  ('d0000000-0000-0000-0000-00000000000b','adm','adm@t.local','ADMIN'),
  ('d0000000-0000-0000-0000-00000000000c','usr','usr@t.local','USER')
on conflict do nothing;

-- is_platform_admin excludes MODERATOR
select ok( public.is_platform_admin('d0000000-0000-0000-0000-00000000000b'),
  'is_platform_admin(ADMIN) = true');
select ok( not public.is_platform_admin('d0000000-0000-0000-0000-00000000000a'),
  'is_platform_admin(MODERATOR) = false');
select ok( not public.is_platform_admin('d0000000-0000-0000-0000-00000000000c'),
  'is_platform_admin(USER) = false');

-- is_admin_or_moderator still includes MODERATOR (moderation surfaces rely on it)
select ok( public.is_admin_or_moderator('d0000000-0000-0000-0000-00000000000a'),
  'is_admin_or_moderator(MODERATOR) = true');

-- a MODERATOR cannot flip a platform flag (SUPER_ADMIN only)
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"d0000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);
select throws_ok(
  $$ select public.set_platform_flag('real_money_enabled', true) $$,
  '42501', NULL,
  'MODERATOR cannot call set_platform_flag()');

select * from finish();
rollback;
