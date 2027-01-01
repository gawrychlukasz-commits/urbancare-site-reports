
create schema if not exists urbancare_private;
revoke all on schema urbancare_private from public, anon;
grant usage on schema urbancare_private to authenticated;
create table public.contractors (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 business_name text not null check (length(btrim(business_name)) between 1 and 180),
 legal_name text not null default '', abn text not null default '',
 contact_name text not null default '', email text not null default '', phone text not null default '',
 trade text not null default '', service_scope text not null default '', service_area text not null default '',
 website text not null default '',
 licence_status text not null default 'unknown' check (licence_status in ('unknown','required','not_required')),
 licence_number text not null default '', licence_class text not null default '', licence_expiry date, licence_reason text not null default '',
 pl_insurer text not null default '', pl_policy text not null default '', pl_limit numeric(14,2), pl_expiry date,
 wc_status text not null default 'unknown' check (wc_status in ('unknown','covered','not_required')),
 wc_reference text not null default '', wc_expiry date, wc_reason text not null default '',
 evidence_reference text not null default '', notes text not null default '',
 identity_checked boolean not null default false, licence_checked boolean not null default false,
 insurance_checked boolean not null default false, workers_comp_checked boolean not null default false,
 referral_confirmed boolean not null default false, contact_share_allowed boolean not null default false,
 is_active boolean not null default true, is_verified boolean not null default false,
 verified_at timestamptz, verified_until date, verified_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 check (pl_limit is null or pl_limit > 0), check (abn='' or abn ~ '^[0-9]{11}$')
);
alter table public.contractors enable row level security;
revoke all on public.contractors from public, anon, authenticated;
grant select, insert, update on public.contractors to authenticated;
create policy "Workspace owner reads own contractors" on public.contractors for select to authenticated
using (owner_id=(select auth.uid()) and exists (select 1 from public.map_workspace_owners w where w.user_id=(select auth.uid())));
create policy "Workspace owner inserts own contractors" on public.contractors for insert to authenticated
with check (owner_id=(select auth.uid()) and exists (select 1 from public.map_workspace_owners w where w.user_id=(select auth.uid())));
create policy "Workspace owner updates own contractors" on public.contractors for update to authenticated
using (owner_id=(select auth.uid()) and exists (select 1 from public.map_workspace_owners w where w.user_id=(select auth.uid())))
with check (owner_id=(select auth.uid()) and exists (select 1 from public.map_workspace_owners w where w.user_id=(select auth.uid())));
create index contractors_owner_active_idx on public.contractors(owner_id,is_active,is_verified,verified_until);
create unique index contractors_owner_abn_trade_idx on public.contractors(owner_id,abn,lower(btrim(trade))) where abn<>'' and trade<>'';
create or replace function urbancare_private.contractor_verify_guard() returns trigger
language plpgsql set search_path='' as $$
declare today date := (now() at time zone 'Australia/Sydney')::date;
 missing text[] := array[]::text[];
 total int;
 explicit_review boolean;
begin
 new.updated_at:=now();
 new.abn:=regexp_replace(coalesce(new.abn,''),'\s','','g');
 if tg_op='UPDATE' then
   if new.owner_id is distinct from old.owner_id or new.id is distinct from old.id then raise exception 'Contractor identity cannot be changed'; end if;
   explicit_review:=new.is_verified and (not old.is_verified or new.verified_at is null);
   if not explicit_review and (to_jsonb(new)-array['updated_at','verified_at','verified_until','verified_by','is_verified']) is distinct from (to_jsonb(old)-array['updated_at','verified_at','verified_until','verified_by','is_verified']) then new.is_verified:=false; end if;
   if new.is_verified and not explicit_review then
     new.verified_at:=old.verified_at;new.verified_until:=old.verified_until;new.verified_by:=old.verified_by;
     return new;
   end if;
 else
   explicit_review:=new.is_verified;
 end if;
 if not new.is_verified or not new.is_active then new.is_verified:=false;new.verified_at:=null;new.verified_until:=null;new.verified_by:=null;return new;end if;
 if btrim(new.legal_name)='' then missing:=array_append(missing,'legal business name');end if;
 if new.abn !~ '^[0-9]{11}$' then missing:=array_append(missing,'valid ABN');
 else
   select sum((substring(new.abn,i,1)::int-case when i=1 then 1 else 0 end)*(array[10,1,3,5,7,9,11,13,15,17,19])[i]) into total from generate_series(1,11) i;
   if total%89<>0 then missing:=array_append(missing,'valid ABN');end if;
 end if;
 if btrim(new.contact_name)='' or btrim(new.phone)='' or new.email !~* '^[^[:space:]@,;<>]+@[^[:space:]@,;<>]+\.[^[:space:]@,;<>]+$' then missing:=array_append(missing,'business contact, phone and email');end if;
 if btrim(new.trade)='' or btrim(new.service_scope)='' or btrim(new.service_area)='' then missing:=array_append(missing,'trade, scope and service area');end if;
 if new.licence_status='unknown' or (new.licence_status='required' and (btrim(new.licence_number)='' or btrim(new.licence_class)='' or new.licence_expiry is null or new.licence_expiry<today)) or (new.licence_status='not_required' and btrim(new.licence_reason)='') then missing:=array_append(missing,'licence evidence or reason not required');end if;
 if btrim(new.pl_insurer)='' or btrim(new.pl_policy)='' or new.pl_limit is null or new.pl_limit<=0 or new.pl_expiry is null or new.pl_expiry<today then missing:=array_append(missing,'current public liability evidence');end if;
 if new.wc_status='unknown' or (new.wc_status='covered' and (btrim(new.wc_reference)='' or new.wc_expiry is null or new.wc_expiry<today)) or (new.wc_status='not_required' and btrim(new.wc_reason)='') then missing:=array_append(missing,'workers compensation evidence or exemption reason');end if;
 if btrim(new.evidence_reference)='' then missing:=array_append(missing,'evidence reference');end if;
 if not (new.identity_checked and new.licence_checked and new.insurance_checked and new.workers_comp_checked and new.referral_confirmed and new.contact_share_allowed) then missing:=array_append(missing,'all review confirmations');end if;
 if cardinality(missing)>0 then raise exception 'Cannot verify: %', array_to_string(missing,', ');end if;
 new.verified_at:=now();new.verified_by:=new.owner_id;
 new.verified_until:=least(today+365,new.pl_expiry,case when new.licence_status='required' then new.licence_expiry else today+365 end,case when new.wc_status='covered' then new.wc_expiry else today+365 end);
 return new;
end $$;
revoke all on function urbancare_private.contractor_verify_guard() from public,anon,authenticated;
create trigger contractor_verify_guard before insert or update on public.contractors for each row execute function urbancare_private.contractor_verify_guard();

create or replace function urbancare_private.contractor_snapshot(c public.contractors) returns jsonb
language sql immutable set search_path='' as $$
 select jsonb_build_object('id',c.id,'name',c.business_name,'trade',c.trade,'scope',c.service_scope,'contact',c.contact_name,'phone',c.phone,'email',c.email)
$$;
revoke all on function urbancare_private.contractor_snapshot(public.contractors) from public,anon,authenticated;
create or replace function urbancare_private.verified_contractors_for_project(p_project_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare own uuid; caller uuid:=auth.uid();
begin
 if caller is null then raise exception 'Sign in required' using errcode='42501';end if;
 select owner_id into own from public.map_projects where id=p_project_id;
 if own is null or (own<>caller and not exists(select 1 from public.map_project_members m where m.project_id=p_project_id and m.user_id=caller and m.role='admin')) then raise exception 'No contractor directory access for this project' using errcode='42501';end if;
 return coalesce((select jsonb_agg(urbancare_private.contractor_snapshot(c) order by c.business_name,c.trade) from public.contractors c where c.owner_id=own and c.is_active and c.is_verified and c.verified_until >= (now() at time zone 'Australia/Sydney')::date),'[]'::jsonb);
end $$;
revoke all on function urbancare_private.verified_contractors_for_project(uuid) from public,anon;
grant execute on function urbancare_private.verified_contractors_for_project(uuid) to authenticated;
create or replace function public.list_verified_contractors_for_project(p_project_id uuid) returns jsonb
language sql stable security invoker set search_path='' as $$ select urbancare_private.verified_contractors_for_project(p_project_id) $$;
revoke all on function public.list_verified_contractors_for_project(uuid) from public,anon;
grant execute on function public.list_verified_contractors_for_project(uuid) to authenticated;

create or replace function urbancare_private.enforce_verified_trade_assignment() returns trigger
language plpgsql security definer set search_path='' as $$
declare nt jsonb; ot jsonb; selected_id text; snapshot jsonb;
begin
 if tg_op='UPDATE' and new.doc is not distinct from old.doc then return new;end if;
 if jsonb_typeof(new.doc->'plans') is distinct from 'array' then return new;end if;
 for nt in select task from jsonb_array_elements(new.doc->'plans') plan cross join lateral jsonb_array_elements(case when jsonb_typeof(plan->'tasks')='array' then plan->'tasks' else '[]'::jsonb end) task
 where coalesce(task->>'requesterId','')<>'' and task->>'status' in ('trade_assigned','scheduled','done')
 loop
   ot:=null;
   if tg_op='UPDATE' and jsonb_typeof(old.doc->'plans')='array' then
     select task into ot from jsonb_array_elements(old.doc->'plans') plan cross join lateral jsonb_array_elements(case when jsonb_typeof(plan->'tasks')='array' then plan->'tasks' else '[]'::jsonb end) task where task->>'id'=nt->>'id' limit 1;
   end if;
   -- Preserve historical assignments (including legacy free-text) and allow scheduling/completion
   -- without re-selecting. A new or changed assignment must be eligible at the time of assignment.
   if coalesce(ot->>'status','') in ('trade_assigned','scheduled','done','progress','inprogress','complete','completed','closed') and nt->'assignedContractor' is not distinct from ot->'assignedContractor' and nt->>'assignedTrade' is not distinct from ot->>'assignedTrade' then continue;end if;
   selected_id:=nt->'assignedContractor'->>'id';
   if selected_id is null or selected_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'Select a verified contractor from BPL before assigning a trade';end if;
   select urbancare_private.contractor_snapshot(c) into snapshot from public.contractors c where c.id=selected_id::uuid and c.owner_id=new.owner_id and c.is_active and c.is_verified and c.verified_until >= (now() at time zone 'Australia/Sydney')::date;
   if snapshot is null then raise exception 'This contractor is not currently verified and available for this project. Refresh the list.';end if;
   if nt->'assignedContractor' is distinct from snapshot or nt->>'assignedTrade' is distinct from snapshot->>'name' then raise exception 'Contractor details have changed. Refresh the verified list and select again.';end if;
 end loop;
 return new;
end $$;
revoke all on function urbancare_private.enforce_verified_trade_assignment() from public,anon,authenticated;
create trigger enforce_verified_trade_assignment before insert or update of doc on public.map_projects for each row execute function urbancare_private.enforce_verified_trade_assignment();
