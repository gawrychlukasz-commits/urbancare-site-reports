-- Limit password reset requests without storing raw email addresses or tokens.
create schema if not exists urbancare_internal;
revoke all on schema urbancare_internal from public, anon, authenticated;
grant usage on schema urbancare_internal to service_role;
create table urbancare_internal.report_password_reset_attempts (
  email_key text not null check (email_key ~ '^[0-9a-f]{64}$'),
  ip_key text not null check (ip_key ~ '^[0-9a-f]{64}$'),
  requested_at timestamptz not null default now()
);
alter table urbancare_internal.report_password_reset_attempts enable row level security;
revoke all on table urbancare_internal.report_password_reset_attempts from public, anon, authenticated;
grant select, insert, delete on table urbancare_internal.report_password_reset_attempts to service_role;
create index report_password_reset_time_idx on urbancare_internal.report_password_reset_attempts(requested_at);
create index report_password_reset_email_idx on urbancare_internal.report_password_reset_attempts(email_key,requested_at);
create index report_password_reset_ip_idx on urbancare_internal.report_password_reset_attempts(ip_key,requested_at);
create function public.reserve_report_password_reset(p_email_key text,p_ip_key text)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  t timestamptz := clock_timestamp();
begin
  if current_user <> 'service_role' or p_email_key is null or p_ip_key is null or p_email_key !~ '^[0-9a-f]{64}$' or p_ip_key !~ '^[0-9a-f]{64}$' then
    return false;
  end if;
  -- Serialize reservations, including simultaneous requests from separate edge instances.
  perform pg_catalog.pg_advisory_xact_lock(6220261226);
  delete from urbancare_internal.report_password_reset_attempts where requested_at < t - interval '24 hours';
  if exists (select 1 from urbancare_internal.report_password_reset_attempts where email_key=p_email_key and requested_at > t-interval '2 minutes')
    or (select count(*) from urbancare_internal.report_password_reset_attempts where email_key=p_email_key and requested_at > t-interval '1 hour') >= 3
    or (select count(*) from urbancare_internal.report_password_reset_attempts where email_key=p_email_key) >= 5
    or (select count(*) from urbancare_internal.report_password_reset_attempts where ip_key=p_ip_key and requested_at > t-interval '1 hour') >= 12
    or (select count(*) from urbancare_internal.report_password_reset_attempts where requested_at > t-interval '1 hour') >= 30
    or (select count(*) from urbancare_internal.report_password_reset_attempts) >= 70 then
    return false;
  end if;
  insert into urbancare_internal.report_password_reset_attempts(email_key,ip_key,requested_at) values(p_email_key,p_ip_key,t);
  return true;
end;
$$;
revoke all on function public.reserve_report_password_reset(text,text) from public, anon, authenticated;
grant execute on function public.reserve_report_password_reset(text,text) to service_role;
