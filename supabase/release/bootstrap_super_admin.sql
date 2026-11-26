-- Run ONCE in the Supabase SQL editor (Dashboard -> SQL Editor), after the release, as the project owner.
-- The app deliberately has no way to create a SUPER_ADMIN: only an existing SUPER_ADMIN may change roles,
-- and the first one has to be created here. Replace the email with the account that should own the platform.
-- That person must already have signed up and confirmed their email.
update public.profiles
   set role = 'SUPER_ADMIN'
 where id = (select id from auth.users where email = 'REPLACE-WITH-YOUR-EMAIL@example.com');
-- Expect "UPDATE 1". "UPDATE 0" means the email has no account yet.
-- This runs as the database owner, so it is allowed by the profile guard (which only restricts API users).
select p.username, u.email, p.role from public.profiles p join auth.users u on u.id = p.id where p.role = 'SUPER_ADMIN';
