-- Passwordless sign-in challenges are server-only, one active challenge per account.
-- No password, code, token or email address is stored in this table.
create table public.map_client_login_challenges (
 user_id uuid primary key references auth.users(id) on delete cascade,
 project_id uuid not null references public.map_projects(id) on delete cascade,
 challenge_id uuid not null unique,
 requested_at timestamptz not null,
 expires_at timestamptz not null,
 window_started_at timestamptz not null,
 requests_in_window integer not null check(requests_in_window between 1 and 5),
 attempts integer not null default 0 check(attempts between 0 and 5),
 ready_at timestamptz,
 used_at timestamptz
);
alter table public.map_client_login_challenges enable row level security;
revoke all on public.map_client_login_challenges from public,anon,authenticated;
grant select,insert,update,delete on public.map_client_login_challenges to service_role;

create or replace function public.reserve_map_client_login(p_project_id uuid,p_user_id uuid)
returns uuid language plpgsql security invoker set search_path='' as $reserve$
declare v_id uuid; v_now timestamptz:=now();
begin
 if not exists(select 1 from public.map_project_members m where m.project_id=p_project_id and m.user_id=p_user_id and m.role='client') then return null;end if;
 insert into public.map_client_login_challenges as c(user_id,project_id,challenge_id,requested_at,expires_at,window_started_at,requests_in_window,attempts)
 values(p_user_id,p_project_id,gen_random_uuid(),v_now,v_now+interval '10 minutes',v_now,1,0)
 on conflict(user_id) do update set
  project_id=excluded.project_id,challenge_id=excluded.challenge_id,requested_at=excluded.requested_at,
  expires_at=excluded.expires_at,
  window_started_at=case when c.window_started_at<=v_now-interval '1 hour' then v_now else c.window_started_at end,
  requests_in_window=case when c.window_started_at<=v_now-interval '1 hour' then 1 else c.requests_in_window+1 end,
  attempts=0,ready_at=null,used_at=null
 where c.requested_at<=v_now-interval '2 minutes'
  and (c.window_started_at<=v_now-interval '1 hour' or c.requests_in_window<5)
 returning challenge_id into v_id;
 return v_id;
end;
$reserve$;

create or replace function public.claim_map_client_login_attempt(p_project_id uuid,p_user_id uuid,p_challenge_id uuid)
returns boolean language plpgsql security invoker set search_path='' as $attempt$
begin
 update public.map_client_login_challenges c set attempts=c.attempts+1
 where c.project_id=p_project_id and c.user_id=p_user_id and c.challenge_id=p_challenge_id
  and c.ready_at is not null and c.used_at is null and c.expires_at>now() and c.attempts<5
  and exists(select 1 from public.map_project_members m where m.project_id=p_project_id and m.user_id=p_user_id and m.role='client');
 return found;
end;
$attempt$;

revoke all on function public.reserve_map_client_login(uuid,uuid) from public,anon,authenticated;
revoke all on function public.claim_map_client_login_attempt(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.reserve_map_client_login(uuid,uuid) to service_role;
grant execute on function public.claim_map_client_login_attempt(uuid,uuid,uuid) to service_role;
