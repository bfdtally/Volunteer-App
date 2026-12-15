create table public.stem_day_guest_roster (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  workspace text not null check (workspace in ('exhibitors', 'faculty')),
  name text not null check (length(trim(name)) between 1 and 200),
  affiliation text not null default '' check (length(affiliation) <= 200),
  assignment text not null default '' check (length(assignment) <= 200),
  location text not null default '' check (length(location) <= 200),
  arrived_at timestamptz,
  arrived_by uuid references public.profiles(id) on delete set null
);
create index stem_day_guest_roster_event_workspace_name_idx
  on public.stem_day_guest_roster(event_id, workspace, name);
alter table public.stem_day_guest_roster enable row level security;
revoke all on public.stem_day_guest_roster from public, anon, authenticated;
grant select, insert(event_id, workspace, name, affiliation, assignment, location),
  update(name, affiliation, assignment, location) on public.stem_day_guest_roster to authenticated;

create function private.can_manage_stem_day_rosters(target_event uuid, require_active boolean)
returns boolean language sql stable security definer set search_path = '' as $$
  select (select auth.uid()) is not null and exists (
    select 1 from public.events e
    where e.id = target_event and e.slug = 'famu-stem-day-2027'
      and (not require_active or e.status not in ('finalized', 'archived', 'cancelled'))
      and (private.event_staff_role(e.id) = 'lead'
        or private.has_org_role(e.organization_id, array['owner','administrator']::public.member_role[]))
  )
$$;
revoke all on function private.can_manage_stem_day_rosters(uuid,boolean) from public, anon, authenticated;
grant execute on function private.can_manage_stem_day_rosters(uuid,boolean) to authenticated;

create policy stem_day_guest_roster_read on public.stem_day_guest_roster for select to authenticated
  using (private.can_manage_stem_day_rosters(event_id,false));
create policy stem_day_guest_roster_add on public.stem_day_guest_roster for insert to authenticated
  with check (private.can_manage_stem_day_rosters(event_id,true));
create policy stem_day_guest_roster_edit on public.stem_day_guest_roster for update to authenticated
  using (private.can_manage_stem_day_rosters(event_id,true))
  with check (private.can_manage_stem_day_rosters(event_id,true));

create function private.set_stem_day_guest_arrival(target_event uuid, target_workspace text, target_guest uuid, arrived boolean)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare arrival_time timestamptz;
begin
  if arrived is null or not private.can_manage_stem_day_rosters(target_event,true) then
    raise exception 'STEM Day attendance access denied';
  end if;
  update public.stem_day_guest_roster g
  set arrived_at = case when arrived then coalesce(g.arrived_at,now()) end,
      arrived_by = case when arrived then coalesce(g.arrived_by,private.current_profile_id()) end
  where g.id = target_guest and g.event_id = target_event and g.workspace = target_workspace
  returning g.arrived_at into arrival_time;
  if not found then raise exception 'Roster entry not found'; end if;
  return arrival_time;
end
$$;
create function public.set_stem_day_guest_arrival(target_event uuid, target_workspace text, target_guest uuid, arrived boolean)
returns timestamptz language sql security invoker set search_path = '' as $$
  select private.set_stem_day_guest_arrival(target_event,target_workspace,target_guest,arrived)
$$;
revoke all on function private.set_stem_day_guest_arrival(uuid,text,uuid,boolean) from public, anon, authenticated;
revoke all on function public.set_stem_day_guest_arrival(uuid,text,uuid,boolean) from public, anon, authenticated;
grant execute on function private.set_stem_day_guest_arrival(uuid,text,uuid,boolean) to authenticated;
grant execute on function public.set_stem_day_guest_arrival(uuid,text,uuid,boolean) to authenticated;

-- The assigned STEM Day lead can open the existing participant station.
-- Existing participant manager assignments still govern participant administration.
create or replace function private.has_participant_event_access(target_event uuid, require_manage boolean default false)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.is_platform_admin() or exists (
    select 1
    from public.events e
    join public.organization_members m on m.organization_id=e.organization_id and m.status='active'
    join public.profiles p on p.id=m.user_id and p.auth_user_id=(select auth.uid())
    left join public.event_participant_staff_assignments a on a.event_id=e.id and a.profile_id=p.id
    where e.id=target_event and (
      m.role in ('owner','administrator')
      or (m.role='event_coordinator' and (e.coordinator_id=p.id or a.profile_id is not null) and (not require_manage or coalesce(a.access_level,'manage')='manage'))
      or (m.role='check_in_staff' and a.profile_id is not null and not require_manage)
    )
  ) or (not require_manage and exists (
    select 1 from public.events e where e.id=target_event and e.slug='famu-stem-day-2027'
      and e.status not in ('finalized','archived','cancelled') and private.event_staff_role(e.id)='lead'
  ))
$$;

create policy stem_day_lead_event_read on public.events for select to authenticated
  using (slug='famu-stem-day-2027' and private.can_manage_stem_day_rosters(id,false));
