-- Phase 2: 3-Bucket Wallet Ledger & PulsePoints Digital Reward Shop
-- Idempotent migration: safe to apply multiple times.
begin;

-- ── 1. 3-Bucket Wallet Classification on pulsepoints_ledger ───────────────────
-- Separates non-withdrawable earned Credits, Entry Tokens, and Prize Balance
-- before real-money payout rails are enabled in Phase C.
alter table public.pulsepoints_ledger
  add column if not exists bucket text not null default 'credits';

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'pulsepoints_ledger_bucket_check'
  ) then
    alter table public.pulsepoints_ledger
      add constraint pulsepoints_ledger_bucket_check
      check (bucket in ('credits', 'entry_tokens', 'prize'));
  end if;
end $$;

update public.pulsepoints_ledger
   set bucket = 'prize'
 where bucket = 'credits'
   and ref_type in ('tournament_win', 'tournament_prize', 'tournament_payout', 'prize_payout');

update public.pulsepoints_ledger
   set bucket = 'entry_tokens'
 where bucket = 'credits'
   and ref_type in ('token_purchase', 'entry_token_deposit');

create index if not exists idx_pulsepoints_ledger_user_bucket
  on public.pulsepoints_ledger (user_id, bucket);

-- Read-only helper returning caller's 3-bucket balances
create or replace function public.get_wallet_buckets()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'credits_balance',      coalesce(sum(delta) filter (where bucket = 'credits'), 0),
    'entry_tokens_balance', coalesce(sum(delta) filter (where bucket = 'entry_tokens'), 0),
    'prize_balance',        coalesce(sum(delta) filter (where bucket = 'prize'), 0),
    'total_balance',        coalesce(sum(delta), 0)
  )
  from public.pulsepoints_ledger
  where user_id = auth.uid()
$$;

revoke all on function public.get_wallet_buckets() from public, anon;
grant execute on function public.get_wallet_buckets() to authenticated, service_role;

-- ── 2. Digital Reward Shop Catalog ────────────────────────────────────────────
create table if not exists public.reward_shop_items (
  id                   uuid        primary key default gen_random_uuid(),
  slug                 text        not null unique,
  title                text        not null,
  description          text        not null default '',
  category             text        not null check (category in ('game_topup', 'airtime_data', 'entry_ticket', 'cosmetic')),
  game_tag             text        not null default 'PulsePlay',
  cost_pp              int         not null check (cost_pp > 0),
  min_gamercred        int         not null default 800 check (min_gamercred >= 0),
  stock_count          int         null check (stock_count is null or stock_count >= 0),
  is_active            boolean     not null default true,
  requires_delivery_id boolean     not null default true,
  delivery_id_label    text        not null default 'In-Game Player ID / Phone',
  created_at           timestamptz not null default now()
);

alter table public.reward_shop_items enable row level security;

drop policy if exists "Anyone can browse active reward shop items" on public.reward_shop_items;
create policy "Anyone can browse active reward shop items"
  on public.reward_shop_items
  for select
  using (is_active = true or public.is_staff());

drop policy if exists "Staff manage reward shop catalog" on public.reward_shop_items;
create policy "Staff manage reward shop catalog"
  on public.reward_shop_items
  for all
  to authenticated
  using (public.is_staff())
  with check (public.is_staff());

-- Seed starter digital rewards (idempotent)
insert into public.reward_shop_items
  (slug, title, description, category, game_tag, cost_pp, min_gamercred, stock_count, requires_delivery_id, delivery_id_label)
values
  ('pubg-60-uc',       'PUBG Mobile 60 UC',          'Official 60 UC top-up delivered to your PUBG Mobile Character ID.',             'game_topup',   'PUBG Mobile',     1500, 800, 50,   true,  'PUBG Mobile Character ID'),
  ('freefire-100-dia', 'Free Fire 100 Diamonds',     '100 Diamonds top-up sent directly to your Free Fire UID.',                      'game_topup',   'Free Fire',       1400, 800, 50,   true,  'Free Fire Player UID'),
  ('codm-80-cp',       'CODM 80 CP Voucher',         '80 Call of Duty Points digital voucher code for CODM.',                         'game_topup',   'CODM',            1600, 800, 40,   true,  'CODM OpenID / Email'),
  ('ng-airtime-1000',  '₦1,000 Airtime / Data PIN',  'Instant Nigerian mobile airtime/data recharge (MTN, Airtel, Glo, 9mobile).',     'airtime_data', 'Nigeria Airtime', 1000, 800, 100,  true,  'Nigerian Phone Number & Network'),
  ('pulse-vip-ticket', 'PulsePlay VIP Entry Ticket', 'Single-use entry pass for featured community tournaments.',                     'entry_ticket', 'PulsePlay',       500,  0,   null, false, 'PulsePlay Account')
on conflict (slug) do nothing;

-- ── 3. Reward Redemptions (strictly RPC-mutated) ──────────────────────────────
create table if not exists public.reward_redemptions (
  id              uuid        primary key default gen_random_uuid(),
  item_id         uuid        not null references public.reward_shop_items(id) on delete restrict,
  user_id         uuid        not null references public.profiles(id) on delete cascade,
  cost_pp         int         not null check (cost_pp > 0),
  delivery_target text        not null default '',
  status          text        not null default 'pending'
                              check (status in ('pending', 'fulfilled', 'rejected', 'refunded')),
  voucher_code    text        null,
  admin_notes     text        null,
  fulfilled_by    uuid        null references public.profiles(id),
  fulfilled_at    timestamptz null,
  created_at      timestamptz not null default now()
);

create index if not exists idx_reward_redemptions_user_created
  on public.reward_redemptions (user_id, created_at desc);
create index if not exists idx_reward_redemptions_status
  on public.reward_redemptions (status, created_at asc);

alter table public.reward_redemptions enable row level security;

drop policy if exists "Users view own redemptions and staff view all" on public.reward_redemptions;
create policy "Users view own redemptions and staff view all"
  on public.reward_redemptions
  for select
  to authenticated
  using (auth.uid() = user_id or public.is_staff());

-- No direct INSERT/UPDATE/DELETE policies for normal users; all writes go through RPCs.

-- ── 4. Atomic Redemption RPC (balance + GamerCred + stock + rate-limit) ───────
create or replace function public.redeem_reward_item(
  p_item_id         uuid,
  p_delivery_target text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid        uuid := auth.uid();
  v_item       public.reward_shop_items%rowtype;
  v_banned     boolean;
  v_gamercred  int;
  v_balance    numeric;
  v_recent     int;
  v_redemption uuid;
  v_target     text := trim(coalesce(p_delivery_target, ''));
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select coalesce(is_banned, false), coalesce(gamercred_score, 0)
    into v_banned, v_gamercred
    from public.profiles
   where id = v_uid;

  if v_banned then
    raise exception 'Banned accounts cannot redeem rewards' using errcode = '42501';
  end if;

  -- Lock item row to prevent overselling stock
  select * into v_item
    from public.reward_shop_items
   where id = p_item_id
   for update;

  if not found or not v_item.is_active then
    raise exception 'Reward item is unavailable' using errcode = '22023';
  end if;

  if v_item.stock_count is not null and v_item.stock_count <= 0 then
    raise exception 'Reward item is out of stock' using errcode = '23514';
  end if;

  if v_item.requires_delivery_id and length(v_target) < 3 then
    raise exception 'Please provide a valid %', v_item.delivery_id_label using errcode = '22023';
  end if;

  if v_gamercred < v_item.min_gamercred then
    raise exception 'GamerCred score % required (you have %)', v_item.min_gamercred, v_gamercred
      using errcode = '42501';
  end if;

  -- Daily anti-farming rate limit (max 3 redemptions / 24h)
  select count(*) into v_recent
    from public.reward_redemptions
   where user_id = v_uid
     and created_at > now() - interval '24 hours';

  if v_recent >= 3 then
    raise exception 'Daily redemption limit reached (max 3 per 24 hours)' using errcode = '23514';
  end if;

  -- Serialize per-user wallet debits
  perform pg_advisory_xact_lock(hashtext('wallet:' || v_uid::text));

  select coalesce(sum(delta), 0) into v_balance
    from public.pulsepoints_ledger
   where user_id = v_uid;

  if v_balance < v_item.cost_pp then
    raise exception 'Insufficient PulsePoints (need %, have %)', v_item.cost_pp, v_balance
      using errcode = '23514';
  end if;

  if v_item.stock_count is not null then
    update public.reward_shop_items
       set stock_count = stock_count - 1
     where id = v_item.id;
  end if;

  insert into public.reward_redemptions (item_id, user_id, cost_pp, delivery_target, status)
  values (v_item.id, v_uid, v_item.cost_pp, v_target, 'pending')
  returning id into v_redemption;

  insert into public.pulsepoints_ledger (user_id, delta, reason, ref_type, ref_id, balance_after, bucket)
  values (v_uid, -v_item.cost_pp, 'Redeemed: ' || v_item.title, 'shop_redemption', v_redemption,
          v_balance - v_item.cost_pp, 'credits');

  return jsonb_build_object(
    'redemption_id', v_redemption,
    'cost_pp',       v_item.cost_pp,
    'balance_after', v_balance - v_item.cost_pp,
    'status',        'pending'
  );
end;
$$;

revoke all on function public.redeem_reward_item(uuid, text) from public, anon;
grant execute on function public.redeem_reward_item(uuid, text) to authenticated, service_role;

-- ── 5. Staff Fulfillment / Refund RPC ─────────────────────────────────────────
create or replace function public.fulfill_reward_redemption(
  p_redemption_id uuid,
  p_action        text,
  p_voucher_code  text default null,
  p_admin_notes   text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid   uuid := auth.uid();
  v_row   public.reward_redemptions%rowtype;
  v_bal   numeric;
begin
  if not public.is_staff() then
    raise exception 'Staff privileges required' using errcode = '42501';
  end if;

  if p_action not in ('fulfill', 'reject') then
    raise exception 'Invalid action: %', p_action using errcode = '22023';
  end if;

  select * into v_row
    from public.reward_redemptions
   where id = p_redemption_id
   for update;

  if not found then
    raise exception 'Redemption not found' using errcode = '22023';
  end if;

  if v_row.status <> 'pending' then
    raise exception 'Redemption already processed (%)' , v_row.status using errcode = '23514';
  end if;

  if p_action = 'fulfill' then
    update public.reward_redemptions
       set status       = 'fulfilled',
           voucher_code = nullif(trim(coalesce(p_voucher_code, '')), ''),
           admin_notes  = nullif(trim(coalesce(p_admin_notes, '')), ''),
           fulfilled_by = v_uid,
           fulfilled_at = now()
     where id = v_row.id;

    return jsonb_build_object('redemption_id', v_row.id, 'status', 'fulfilled');
  else
    -- Reject & atomically refund PulsePoints + restore stock
    update public.reward_redemptions
       set status       = 'refunded',
           admin_notes  = nullif(trim(coalesce(p_admin_notes, '')), ''),
           fulfilled_by = v_uid,
           fulfilled_at = now()
     where id = v_row.id;

    update public.reward_shop_items
       set stock_count = stock_count + 1
     where id = v_row.item_id
       and stock_count is not null;

    select coalesce(sum(delta), 0) into v_bal
      from public.pulsepoints_ledger
     where user_id = v_row.user_id;

    insert into public.pulsepoints_ledger (user_id, delta, reason, ref_type, ref_id, balance_after, bucket)
    values (v_row.user_id, v_row.cost_pp, 'Shop redemption refunded', 'shop_refund', v_row.id,
            v_bal + v_row.cost_pp, 'credits');

    return jsonb_build_object('redemption_id', v_row.id, 'status', 'refunded', 'refunded_pp', v_row.cost_pp);
  end if;
end;
$$;

revoke all on function public.fulfill_reward_redemption(uuid, text, text, text) from public, anon;
grant execute on function public.fulfill_reward_redemption(uuid, text, text, text) to authenticated, service_role;

commit;
