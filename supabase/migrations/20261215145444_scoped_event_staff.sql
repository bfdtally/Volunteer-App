create table private.event_staff_assignments (
  event_id uuid not null references public.events(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  role text not null check (role in ('lead', 'check_in')),
  primary key (event_id, profile_id)
);
alter table private.event_staff_assignments enable row level security;
create index on private.event_staff_assignments(profile_id);

create function private.event_staff_role(event_key uuid)
returns text language sql stable security definer set search_path = '' as $$
  select role from private.event_staff_assignments
  where event_id = event_key and profile_id = private.current_profile_id()
$$;

create function private.manage_event_staff(event_key uuid, staff_email text, staff_role text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  org uuid;
  person uuid;
  admin boolean;
begin
  select organization_id into org from public.events where id = event_key;
  admin := private.has_org_role(org, array['owner','administrator']::public.member_role[]);
  if auth.uid() is null or org is null or
     (not admin and private.event_staff_role(event_key) is distinct from 'lead') then
    raise exception 'Event staff access denied';
  end if;
  if staff_role is null or staff_role not in ('lead','check_in','revoke') then
    raise exception 'Invalid staff role';
  end if;
  select p.id into person from public.profiles p join auth.users u on u.id = p.auth_user_id
  where lower(u.email) = lower(trim(staff_email)) and u.email_confirmed_at is not null;
  if person is null then raise exception 'Enter the email of a verified VolunteerHQ account'; end if;
  if not admin then
    if staff_role = 'lead' then raise exception 'Only workspace admins can assign a lead'; end if;
    -- Check the target role under the same lock as all assignment writes.
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(event_key::text, 91));
  if not admin and (private.event_staff_role(event_key) is distinct from 'lead' or exists (
    select 1 from private.event_staff_assignments where event_id = event_key and profile_id = person and role = 'lead'
  )) then raise exception 'Only workspace admins can change a lead'; end if;
  if staff_role = 'revoke' then
    delete from private.event_staff_assignments where event_id = event_key and profile_id = person;
  else
    if exists (select 1 from public.organization_members where organization_id = org and user_id = person and status = 'active') then
      raise exception 'This account already has workspace-wide access';
    end if;
    insert into private.event_staff_assignments(event_id, profile_id, role)
    values (event_key, person, staff_role)
    on conflict (event_id, profile_id) do update set role = excluded.role;
  end if;
end
$$;

create function private.my_event_staff_access()
returns table(event_id uuid, name text, role text, event_date date)
language sql stable security definer set search_path = '' as $$
  select e.id, e.name, a.role, e.date from private.event_staff_assignments a
  join public.events e on e.id = a.event_id
  where a.profile_id = private.current_profile_id()
  order by e.date, e.id
$$;

create function private.staff_event_roster(event_key uuid, search_name text)
returns table(registration_id uuid, first_name text, last_name text, position_id uuid,
  position_name text, checked_in boolean, email text)
language plpgsql stable security definer set search_path = '' as $$
declare
  role_name text := private.event_staff_role(event_key);
  can_lead boolean;
begin
  select (role_name = 'lead') is true or private.has_org_role(e.organization_id, array['owner','administrator']::public.member_role[])
  into can_lead from public.events e where e.id = event_key;
  if auth.uid() is null or (can_lead is not true and role_name is distinct from 'check_in') then
    raise exception 'Event roster access denied';
  end if;
  if not can_lead and length(trim(coalesce(search_name, ''))) < 2 then return; end if;
  return query
  select r.id, v.first_name, v.last_name, p.id, p.name,
    exists(select 1 from public.attendance_sessions a where a.event_id = event_key and a.registration_id = r.id and a.status = 'open' and a.checked_out_at is null),
    case when can_lead then v.email end
  from public.registrations r
  join public.volunteers v on v.id = r.volunteer_id and v.organization_id = r.organization_id
  left join public.volunteer_positions p on p.id = r.position_id and p.event_id = r.event_id
  where r.event_id = event_key and r.status = 'registered'
    and strpos(lower(v.first_name || ' ' || v.last_name), lower(trim(coalesce(search_name, '')))) > 0
  order by v.last_name, v.first_name, r.id
  limit case when can_lead then 1000 else 20 end;
end
$$;

create function private.staff_event_positions(event_key uuid)
returns table(id uuid, name text) language sql stable security definer set search_path = '' as $$
  select p.id, p.name from public.volunteer_positions p join public.events e on e.id = p.event_id
  where p.event_id = event_key and p.active and
    (private.event_staff_role(event_key) = 'lead' or private.has_org_role(e.organization_id, array['owner','administrator']::public.member_role[]))
  order by p.name, p.id
$$;

create function private.staff_assign_position(event_key uuid, registration_key uuid, position_key uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not exists (
    select 1 from public.events e where e.id = event_key
      and e.status not in ('finalized','archived','cancelled')
      and (private.event_staff_role(event_key) = 'lead' or private.has_org_role(e.organization_id, array['owner','administrator']::public.member_role[]))
  ) then raise exception 'Event assignment access denied'; end if;
  if position_key is not null and not exists (
    select 1 from public.volunteer_positions where id = position_key and event_id = event_key and active
  ) then raise exception 'Position does not belong to this event'; end if;
  update public.registrations set position_id = position_key, updated_at = now()
  where id = registration_key and event_id = event_key and status = 'registered';
  if not found then raise exception 'Active registration not found'; end if;
end
$$;

create function private.scan_staff_credential_impl(
  event_id uuid,
  secure_token text,
  scan_mode text default 'checkin',
  device_session text default null,
  manual_registration uuid default null
)
returns table (
  action text,
  registration_id uuid,
  volunteer_first_name text,
  volunteer_last_name text,
  attendance_session_id uuid,
  occurred_at timestamptz,
  message text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  ev public.events;
  reg public.registrations;
  volunteer public.volunteers;
  active_session public.attendance_sessions;
  actor uuid;
  token_fingerprint text;
  happened_at timestamptz := statement_timestamp();
begin
  if (select auth.uid()) is null then
    raise exception 'Authentication is required';
  end if;

  if scan_staff_credential_impl.scan_mode is null or scan_staff_credential_impl.scan_mode not in ('checkin', 'checkout') then
    raise exception 'Scan mode must be checkin or checkout';
  end if;

  select * into ev
  from public.events e
  where e.id = scan_staff_credential_impl.event_id
    and (private.has_org_role(e.organization_id, null) or
      (private.event_staff_role(e.id) is not null and e.status not in ('finalized','archived','cancelled')));

  if ev.id is null then
    raise exception 'Event not found or access denied';
  end if;

  actor := private.current_profile_id();
  token_fingerprint := encode(
    extensions.digest(scan_staff_credential_impl.secure_token, 'sha256'),
    'hex'
  );

  select r.* into reg
  from public.registrations r
  where r.event_id = ev.id
    and (case when manual_registration is null then r.qr_token_hash = token_fingerprint else r.id = manual_registration end)
  limit 1;

  if reg.id is null then
    insert into public.scan_events(
      organization_id, event_id, result, device_session, raw_token_fingerprint
    ) values (
      ev.organization_id, ev.id, 'invalid', left(scan_staff_credential_impl.device_session, 100), token_fingerprint
    );
    return query select 'invalid'::text, null::uuid, null::text, null::text,
      null::uuid, happened_at, 'This QR code is not registered for this opportunity.'::text;
    return;
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(reg.id::text, 0));
  select * into volunteer from public.volunteers v where v.id = reg.volunteer_id;

  if reg.status <> 'registered' then
    insert into public.scan_events(
      organization_id, event_id, registration_id, result, device_session, raw_token_fingerprint
    ) values (
      ev.organization_id, ev.id, reg.id, 'blocked', left(scan_staff_credential_impl.device_session, 100), token_fingerprint
    );
    return query select 'blocked'::text, reg.id, volunteer.first_name, volunteer.last_name,
      null::uuid, happened_at, 'This registration is not active.'::text;
    return;
  end if;

  select * into active_session
  from public.attendance_sessions s
  where s.event_id = ev.id
    and s.registration_id = reg.id
    and s.status = 'open'
    and s.checked_out_at is null
  order by s.checked_in_at desc
  limit 1
  for update;

  if scan_staff_credential_impl.scan_mode = 'checkin' then
    if active_session.id is not null then
      insert into public.scan_events(
        organization_id, event_id, registration_id, result, device_session, raw_token_fingerprint
      ) values (
        ev.organization_id, ev.id, reg.id, 'duplicate_ignored', left(scan_staff_credential_impl.device_session, 100), token_fingerprint
      );
      return query select 'already_checked_in'::text, reg.id, volunteer.first_name, volunteer.last_name,
        active_session.id, active_session.checked_in_at,
        (volunteer.first_name || ' ' || volunteer.last_name || ' is already checked in.')::text;
      return;
    end if;

    insert into public.attendance_sessions(
      organization_id, event_id, registration_id, checked_in_at,
      check_in_method, checked_in_by, status
    ) values (
      ev.organization_id, ev.id, reg.id, happened_at,
      case when manual_registration is null then 'usb_qr_scanner' else 'manual' end, actor, 'open'
    ) returning id into attendance_session_id;

    insert into public.scan_events(
      organization_id, event_id, registration_id, result, device_session, raw_token_fingerprint
    ) values (
      ev.organization_id, ev.id, reg.id, 'checkin', left(scan_staff_credential_impl.device_session, 100), token_fingerprint
    );

    return query select 'checked_in'::text, reg.id, volunteer.first_name, volunteer.last_name,
      attendance_session_id, happened_at,
      (volunteer.first_name || ' ' || volunteer.last_name || ' checked in.')::text;
    return;
  end if;

  if active_session.id is null then
    insert into public.scan_events(
      organization_id, event_id, registration_id, result, device_session, raw_token_fingerprint
    ) values (
      ev.organization_id, ev.id, reg.id, 'blocked', left(scan_staff_credential_impl.device_session, 100), token_fingerprint
    );
    return query select 'not_checked_in'::text, reg.id, volunteer.first_name, volunteer.last_name,
      null::uuid, happened_at,
      (volunteer.first_name || ' ' || volunteer.last_name || ' is not currently checked in.')::text;
    return;
  end if;

  update public.attendance_sessions
  set checked_out_at = happened_at,
      check_out_method = case when manual_registration is null then 'usb_qr_scanner' else 'manual' end,
      checked_out_by = actor,
      status = 'closed'
  where id = active_session.id;

  insert into public.scan_events(
    organization_id, event_id, registration_id, result, device_session, raw_token_fingerprint
  ) values (
    ev.organization_id, ev.id, reg.id, 'checkout', left(scan_staff_credential_impl.device_session, 100), token_fingerprint
  );

  return query select 'checked_out'::text, reg.id, volunteer.first_name, volunteer.last_name,
    active_session.id, happened_at,
    (volunteer.first_name || ' ' || volunteer.last_name || ' checked out.')::text;
end
$$;


-- Keep the existing organizer QR endpoint and share its attendance logic with the station.
create or replace function private.scan_event_credential_impl(event_id uuid, secure_token text, scan_mode text default 'checkin', device_session text default null)
returns table(action text, registration_id uuid, volunteer_first_name text, volunteer_last_name text,
  attendance_session_id uuid, occurred_at timestamptz, message text)
language sql security definer set search_path = '' as $$
  select * from private.scan_staff_credential_impl(event_id, secure_token, scan_mode, device_session, null)
$$;

create function public.staff_manual_attendance(event_key uuid, registration_key uuid, scan_mode text, station text)
returns table(action text, registration_id uuid, volunteer_first_name text, volunteer_last_name text,
  attendance_session_id uuid, occurred_at timestamptz, message text)
language sql security invoker set search_path = '' as $$
  select * from private.scan_staff_credential_impl(event_key, null, scan_mode, station, registration_key)
  where registration_key is not null
$$;

create function public.my_event_staff_access()
returns table(event_id uuid, name text, role text, event_date date)
language sql stable security invoker set search_path = '' as $$
  select * from private.my_event_staff_access()
$$;

create function public.manage_event_staff(event_key uuid, staff_email text, staff_role text)
returns void language sql security invoker set search_path = '' as $$
  select private.manage_event_staff(event_key, staff_email, staff_role)
$$;

create function public.staff_event_roster(event_key uuid, search_name text default '')
returns table(registration_id uuid, first_name text, last_name text, position_id uuid,
  position_name text, checked_in boolean, email text)
language sql stable security invoker set search_path = '' as $$
  select * from private.staff_event_roster(event_key, search_name)
$$;

create function public.staff_event_positions(event_key uuid)
returns table(id uuid, name text) language sql stable security invoker set search_path = '' as $$
  select * from private.staff_event_positions(event_key)
$$;

create function public.staff_assign_position(event_key uuid, registration_key uuid, position_key uuid)
returns void language sql security invoker set search_path = '' as $$
  select private.staff_assign_position(event_key, registration_key, position_key)
$$;

revoke all on function private.event_staff_role(uuid) from public, anon, authenticated;
revoke all on function private.scan_staff_credential_impl(uuid,text,text,text,uuid) from public, anon, authenticated;
grant execute on function private.scan_staff_credential_impl(uuid,text,text,text,uuid) to authenticated;
do $$
declare schema_name text; signature text;
begin
  foreach schema_name in array array['public','private'] loop
    foreach signature in array array['my_event_staff_access()', 'manage_event_staff(uuid,text,text)',
      'staff_event_roster(uuid,text)', 'staff_event_positions(uuid)', 'staff_assign_position(uuid,uuid,uuid)'] loop
      execute format('revoke all on function %I.%s from public, anon, authenticated', schema_name, signature);
      execute format('grant execute on function %I.%s to authenticated', schema_name, signature);
    end loop;
  end loop;
end
$$;
revoke all on function public.staff_manual_attendance(uuid,uuid,text,text) from public, anon, authenticated;
grant execute on function public.staff_manual_attendance(uuid,uuid,text,text) to authenticated;

-- The survey remains the signup source. Prepare a private, idempotent event for organizers.
create function public.prepare_stem_day_2027(org_key uuid)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  event_key uuid;
begin
  if auth.uid() is null or not private.has_org_role(org_key, array['owner','administrator']::public.member_role[]) then
    raise exception 'Workspace administrator access required';
  end if;
  insert into public.events (
    organization_id, name, slug, description, date, end_date, start_time, end_time, timezone,
    location, visibility, status, opportunity_type, attendance_mode, availability_mode, created_by,
    participant_registration_enabled, allow_walk_ins
  ) values (
    org_key, 'FAMU STEM Day 2027', 'famu-stem-day-2027',
    'Volunteer preparation March 2–5. Main event March 6. Signup is managed in Qualtrics. Confirm rooms and station locations with event organizers.',
    date '2027-03-02', date '2027-03-06', time '13:00', time '15:30', 'America/New_York',
    'FAMU campus', 'private', 'draft', 'multi_day', 'event_checkin', 'scheduled',
    private.current_profile_id(), false, false
  ) on conflict (organization_id, slug) do nothing returning id into event_key;

  if event_key is null then
    select id into event_key from public.events where organization_id = org_key and slug = 'famu-stem-day-2027';
    return event_key;
  end if;
  insert into public.event_occurrences (organization_id,event_id,starts_at,ends_at,location,instructions)
  select org_key,event_key,
    ts.start_local at time zone 'America/New_York',
    ts.end_local at time zone 'America/New_York',
    'FAMU campus', ts.label
  from (values
    (timestamp '2027-03-02 13:00',timestamp '2027-03-02 17:00','Participant Bag Packing'),
    (timestamp '2027-03-03 13:00',timestamp '2027-03-03 17:00','Participant Bag Packing'),
    (timestamp '2027-03-04 13:00',timestamp '2027-03-04 17:00','Group Bag Packing'),
    (timestamp '2027-03-05 15:00',timestamp '2027-03-05 19:00','Event Pre-Set Up'),
    (timestamp '2027-03-06 06:30',timestamp '2027-03-06 15:30','STEM Day Main Event')
  ) as ts(start_local,end_local,label);
  insert into public.volunteer_positions (event_id,name,description,start_time,end_time) values
    (event_key,'Registration & Check-in','Welcome arriving volunteers and participants.',null,null),
    (event_key,'Welcome, Hospitality & General Event Support','Greet guests and help them find activities.',null,null),
    (event_key,'School & Bus Arrival and Parking Lot Assistance','Direct buses, cars and arriving school groups.',null,null),
    (event_key,'Bag Distribution','Distribute event bags, schedules and materials.',null,null),
    (event_key,'Student Group Leaders','Escort student groups through their scheduled rotations.',time '08:00',time '13:00'),
    (event_key,'Exhibitor Support','Assist exhibitors with directions and logistics.',null,null),
    (event_key,'STEM Activity & Demo Support','Assist presenters with activities and demonstrations.',null,null),
    (event_key,'Photography & Media Support','Capture approved event highlights.',null,null),
    (event_key,'Event Breakdown & Cleanup','Pack materials and restore the venue.',null,null);
  return event_key;
end
$$;
revoke all on function public.prepare_stem_day_2027(uuid) from public, anon, authenticated;
grant execute on function public.prepare_stem_day_2027(uuid) to authenticated;
