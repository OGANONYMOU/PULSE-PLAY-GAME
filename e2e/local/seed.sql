insert into auth.users(id, email, raw_user_meta_data)
select ('00000000-0000-4000-8000-00000000000' || n)::uuid, name || '@local.test', jsonb_build_object('username', name)
from unnest(array['player1','player2','player3','player4','moderator','admin','superadmin']) with ordinality u(name, n)
on conflict do nothing;
update public.profiles p set username = split_part(p.email,'@',1),
  role = case split_part(p.email,'@',1) when 'moderator' then 'MODERATOR' when 'admin' then 'ADMIN' when 'superadmin' then 'SUPER_ADMIN' else 'USER' end;
insert into public.finance_settings(id) values (1) on conflict do nothing;
insert into public.games(id, name, description, category, icon) values ('20000000-0000-4000-8000-000000000001','Free Fire','Battle royale','Battle Royale','🔥') on conflict do nothing;
insert into public.reward_shop_items(slug,title,description,category,game_tag,cost_pp,min_gamercred,stock_count,is_active,requires_delivery_id,delivery_id_label)
values ('coins','100 Coins','Test item','game_topup','efootball',5,0,10,true,true,'Player ID') on conflict do nothing;
insert into public.tournaments(id,name,game_id,status,date,prize_pool,max_players,duration,entry_fee,prize_amount,created_by)
values ('30000000-0000-4000-8000-000000000001','Local Cup','20000000-0000-4000-8000-000000000001','upcoming',now()+interval '2 days','₦5,000',4,'2h',200,5000,'00000000-0000-4000-8000-000000000007') on conflict do nothing;
insert into public.tournaments(id,name,game_id,status,date,prize_pool,max_players,duration,entry_fee,prize_amount,requires_check_in,created_by)
values ('30000000-0000-4000-8000-000000000002','Dispute Cup','20000000-0000-4000-8000-000000000001','upcoming',now()+interval '2 days','0',4,'2h',0,0,false,'00000000-0000-4000-8000-000000000007') on conflict do nothing;
