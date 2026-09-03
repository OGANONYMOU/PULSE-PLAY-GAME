-- pgTAP: double-entry ledger invariants (docs/architecture/financial-ledger.md §4).
-- Run: supabase test db

begin;
select plan(6);

insert into auth.users (id, email) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'l1@test.local')
on conflict do nothing;
insert into public.profiles (id, username, email, role) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'ledger_user', 'l1@test.local', 'USER')
on conflict do nothing;

-- I11: ledger tables are immutable.
select throws_ok(
  $$ update public.ledger_transactions set reference = 'tamper' where true $$,
  '0A000', NULL,
  'I11: ledger_transactions cannot be UPDATEd'
);

-- I1: an unbalanced transaction is rejected at commit (deferred constraint).
select throws_ok($$
  do $inner$
  declare v_txn uuid; v_user_acct uuid; v_ext uuid;
  begin
    select public.get_or_create_user_account('aaaaaaaa-0000-0000-0000-000000000001','user_available') into v_user_acct;
    select id into v_ext from public.ledger_accounts where kind='external_clearing';
    insert into public.ledger_transactions (kind, idempotency_key)
      values ('purchase_completed','unbalanced-1') returning id into v_txn;
    insert into public.ledger_entries (transaction_id, account_id, direction, amount_minor)
      values (v_txn, v_user_acct, 'credit', 100);
    insert into public.ledger_entries (transaction_id, account_id, direction, amount_minor)
      values (v_txn, v_ext, 'debit', 90);      -- 100 != 90
  end $inner$;
$$, NULL, 'I1: unbalanced transaction (100 credit vs 90 debit) is rejected');

-- I2: non-positive entry amounts are rejected.
select throws_ok($$
  do $inner$
  declare v_txn uuid; v_acct uuid;
  begin
    select public.get_or_create_user_account('aaaaaaaa-0000-0000-0000-000000000001','user_available') into v_acct;
    insert into public.ledger_transactions (kind, idempotency_key)
      values ('admin_adjustment','neg-1') returning id into v_txn;
    insert into public.ledger_entries (transaction_id, account_id, direction, amount_minor)
      values (v_txn, v_acct, 'credit', 0);
  end $inner$;
$$, '23514', NULL, 'I2: amount_minor = 0 violates the CHECK');

-- Happy path: a balanced purchase_completed posts and nets correctly.
select lives_ok($$
  select public.post_ledger_transaction(
    'purchase_completed',
    'happy-1',
    jsonb_build_array(
      jsonb_build_object('account_id', public.get_or_create_user_account('aaaaaaaa-0000-0000-0000-000000000001','user_available'),
                         'direction','credit','amount_minor',500),
      jsonb_build_object('account_id', (select id from public.ledger_accounts where kind='external_clearing'),
                         'direction','debit','amount_minor',500)
    )
  )
$$, 'balanced purchase_completed posts cleanly');

-- I5: replaying the idempotency key moves no additional value.
select lives_ok($$
  select public.post_ledger_transaction(
    'purchase_completed', 'happy-1',
    jsonb_build_array(
      jsonb_build_object('account_id', public.get_or_create_user_account('aaaaaaaa-0000-0000-0000-000000000001','user_available'),
                         'direction','credit','amount_minor',500),
      jsonb_build_object('account_id', (select id from public.ledger_accounts where kind='external_clearing'),
                         'direction','debit','amount_minor',500))
  )
$$, 'I5: replaying idempotency_key "happy-1" is a no-op');

select is(
  (select balance_minor from public.ledger_account_balances b
   join public.ledger_accounts a on a.id = b.account_id
   where a.kind = 'user_available' and a.owner_user_id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  500::bigint,
  'balance is 500 after one real post + one replay (not 1000)'
);

select * from finish();
rollback;
