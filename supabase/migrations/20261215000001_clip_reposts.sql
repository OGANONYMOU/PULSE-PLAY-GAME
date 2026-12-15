begin;

do $$
begin
  if to_regclass('public.clips') is null or to_regclass('public.clip_interactions') is null then
    return;
  end if;

  alter table public.clips
    add column if not exists reposts_count integer not null default 0;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'clip_interactions_type_check'
      and conrelid = 'public.clip_interactions'::regclass
  ) then
    alter table public.clip_interactions
      add constraint clip_interactions_type_check check (type in ('like', 'repost'));
  end if;

  create or replace function public.sync_clip_repost_count()
  returns trigger language plpgsql
  security definer
  set search_path = public, extensions, pg_temp as $f$
  declare v_clip uuid := coalesce(new.clip_id, old.clip_id);
  begin
    update public.clips
      set reposts_count = (
        select count(*)
        from public.clip_interactions
        where clip_id = v_clip and type = 'repost'
      )
      where id = v_clip;
    return null;
  end $f$;

  revoke all on function public.sync_clip_repost_count() from public, anon, authenticated;

  drop trigger if exists trg_sync_clip_repost_count on public.clip_interactions;
  create trigger trg_sync_clip_repost_count
    after insert or delete on public.clip_interactions
    for each row execute function public.sync_clip_repost_count();

  update public.clips c
    set reposts_count = (
      select count(*)
      from public.clip_interactions i
      where i.clip_id = c.id and i.type = 'repost'
    );

  alter table public.clips
    alter column reposts_count set default 0;
end $$;

commit;
