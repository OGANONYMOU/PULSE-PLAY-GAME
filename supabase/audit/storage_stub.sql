-- Only for the bare Postgres image. The real Storage service creates these (and more) itself.
create table if not exists storage.buckets (id text primary key, name text unique not null, owner uuid, public boolean default false, file_size_limit bigint, allowed_mime_types text[], created_at timestamptz default now(), updated_at timestamptz default now());
create table if not exists storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id), name text, owner uuid, metadata jsonb, path_tokens text[] generated always as (string_to_array(name,'/')) stored, created_at timestamptz default now(), updated_at timestamptz default now(), unique(bucket_id,name));
alter table storage.objects enable row level security;
create or replace function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name,'/'))[1:array_length(string_to_array(name,'/'),1)-1] $$;
create or replace function storage.filename(name text) returns text language sql immutable as $$ select (string_to_array(name,'/'))[array_length(string_to_array(name,'/'),1)] $$;
grant usage on schema storage to anon, authenticated, service_role;
grant select,insert,update,delete on storage.objects, storage.buckets to anon, authenticated, service_role;
