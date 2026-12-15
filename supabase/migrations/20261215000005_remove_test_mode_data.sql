-- Production is live-only: drop sandbox virtual accounts so the wallet never shows a fake bank account.
begin;
delete from public.user_virtual_accounts where mode <> 'live';
notify pgrst, 'reload schema';
commit;
