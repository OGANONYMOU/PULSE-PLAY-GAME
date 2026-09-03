-- ============================================================================
-- Phase 12 (cont.) — tighten tournament_participants staff writes
-- ----------------------------------------------------------------------------
-- Adversarial finding (P1): the Phase 1 `tp_staff_write` policy is FOR ALL, so
-- a tournament organizer could INSERT arbitrary participant rows into their own
-- PAID tournament — seating friends without charging the entry fee.
--
-- Fix: staff keep UPDATE/DELETE (bracket seeding, disqualification, status) on
-- any tournament, but INSERT is only allowed for FREE tournaments. Paid-entry
-- seating must go through join_tournament() (which charges the fee).
--
-- AUTHORED, NOT APPLIED.
-- ============================================================================

drop policy if exists "tp_staff_write" on public.tournament_participants;

create policy "tp_staff_modify"
  on public.tournament_participants for update
  using (
    public.is_platform_admin(auth.uid())
    or exists (select 1 from public.tournament_staff s
               where s.tournament_id = tournament_participants.tournament_id and s.user_id = auth.uid())
    or exists (select 1 from public.tournaments t
               where t.id = tournament_participants.tournament_id
                 and coalesce(t.created_by, t.organizer_id) = auth.uid())
  )
  with check (
    public.is_platform_admin(auth.uid())
    or exists (select 1 from public.tournament_staff s
               where s.tournament_id = tournament_participants.tournament_id and s.user_id = auth.uid())
    or exists (select 1 from public.tournaments t
               where t.id = tournament_participants.tournament_id
                 and coalesce(t.created_by, t.organizer_id) = auth.uid())
  );

create policy "tp_staff_delete"
  on public.tournament_participants for delete
  using (
    public.is_platform_admin(auth.uid())
    or exists (select 1 from public.tournament_staff s
               where s.tournament_id = tournament_participants.tournament_id and s.user_id = auth.uid())
    or exists (select 1 from public.tournaments t
               where t.id = tournament_participants.tournament_id
                 and coalesce(t.created_by, t.organizer_id) = auth.uid())
  );

-- INSERT: staff/admin, but ONLY for free tournaments. Paid seating => RPC.
create policy "tp_staff_insert_free_only"
  on public.tournament_participants for insert
  with check (
    exists (
      select 1 from public.tournaments t
      where t.id = tournament_participants.tournament_id
        and coalesce(t.entry_fee, 0) = 0
        and (
          public.is_platform_admin(auth.uid())
          or coalesce(t.created_by, t.organizer_id) = auth.uid()
          or exists (select 1 from public.tournament_staff s
                     where s.tournament_id = t.id and s.user_id = auth.uid())
        )
    )
  );
