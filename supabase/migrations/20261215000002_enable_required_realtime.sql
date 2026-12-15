begin;

alter publication supabase_realtime add table
  public.audit_logs,
  public.system_alerts,
  public.notifications,
  public.tournament_participants,
  public.matches,
  public.tournament_rounds,
  public.tournament_posts,
  public.tournament_fixtures,
  public.tournament_standings,
  public.disputes,
  public.match_room_messages,
  public.incidents,
  public.content_reports;

commit;
