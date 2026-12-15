-- Bind the private lookup at definition time so opening a credential does not
-- require anonymous USAGE on the private schema.
create or replace function public.get_registration_credential(secure_token text)
returns table (
  registration_id uuid,
  registration_status public.registration_status,
  volunteer_first_name text,
  volunteer_last_name text,
  event_name text,
  event_slug text,
  event_date date,
  event_start_time time,
  event_end_time time,
  event_location text,
  event_logo_url text,
  event_primary_color text,
  event_secondary_color text,
  selected_occurrences jsonb
)
language sql security invoker set search_path = ''
begin atomic
  select * from private.get_registration_credential_impl(secure_token);
end;
