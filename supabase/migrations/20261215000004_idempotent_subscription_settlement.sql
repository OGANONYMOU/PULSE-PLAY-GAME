begin;

alter table public.user_subscriptions
  add column if not exists payment_order_id uuid
  references public.payment_orders(id);

create unique index if not exists user_subscriptions_payment_order_id_uidx
  on public.user_subscriptions (payment_order_id);

commit;
