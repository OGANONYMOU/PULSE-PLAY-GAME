#!/bin/zsh
# Rebuild local replica = production baseline. Usage: reset.sh [migration files...] (applied in order)
cd /Users/mac/PULSE-PLAY-GAME; export DOCKER_HOST=unix://$HOME/.colima/default/docker.sock
adm(){ docker exec -i -e PGPASSWORD=pp-local-only pp-db psql -h 127.0.0.1 -U supabase_admin -d postgres -q "$@"; }
adm -c "drop schema public cascade; create schema public; grant usage on schema public to anon, authenticated, service_role; alter default privileges in schema public grant all on tables to anon, authenticated, service_role; alter default privileges in schema public grant all on sequences to anon, authenticated, service_role; alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;" 2>&1 | grep -iv "notice\|detail\|^drop cascades" 
adm -c "drop policy if exists \"Anyone can upload avatars\" on storage.objects" >/dev/null 2>&1
adm < supabase/audit/.work/baseline.sql 2>&1 | grep -i "error" | grep -v "already exists" | head -5
adm -c "create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();" 2>&1 | grep -i error
adm -c "insert into public.profiles(id,username,email,role) select id, replace(split_part(email,'@',1),'-','_'), email, case email when 'sam@test.local' then 'SUPER_ADMIN' when 'am@test.local' then 'ADMIN' when 'md@test.local' then 'MODERATOR' else 'USER' end from auth.users where email like '%@test.local' on conflict do nothing; update public.profiles set phone='+111-secret' where email='urs-victim@test.local';" 2>&1 | grep -i error
for f in "$@"; do echo "-- applying $f"; adm -v ON_ERROR_STOP=1 < "$f" 2>&1 | grep -iE "error|fatal" | head -8; done
adm -c "insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values ('avatars','avatars',true,null,null),('clips','clips',true,104857600,array['video/mp4','video/webm','video/quicktime','video/x-msvideo','image/jpeg','image/png','image/webp']) on conflict do nothing" >/dev/null 2>&1
adm -c "notify pgrst, 'reload schema'" >/dev/null
sleep 2; echo reset-done
