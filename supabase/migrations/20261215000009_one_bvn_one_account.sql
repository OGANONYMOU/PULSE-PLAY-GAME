-- One BVN may verify one account. Only a keyed fingerprint is stored, never the number.
alter table public.user_kyc_verifications add column if not exists bvn_hash text;
create unique index if not exists idx_kyc_one_bvn
  on public.user_kyc_verifications (bvn_hash) where status = 'verified';
notify pgrst, 'reload schema';
