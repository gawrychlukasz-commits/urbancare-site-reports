
create table public.map_activity_history (
 id bigint generated always as identity primary key,
 owner_id uuid not null, project_id uuid, project_title text not null default '', site text not null default '',
 plan_id text, plan_name text, task_id text, task_number text, task_title text,
 actor_id uuid, actor_name text not null default '', actor_email text not null default '', actor_role text not null,
 category text not null, action text not null, details text not null default '',
 occurred_at timestamptz not null default clock_timestamp(),
 search_text text generated always as (lower(project_title || ' ' || site || ' ' || coalesce(plan_name,'') || ' ' || coalesce(task_number,'') || ' ' || coalesce(task_title,'') || ' ' || actor_name || ' ' || actor_email || ' ' || actor_role || ' ' || category || ' ' || action || ' ' || details)) stored
);
alter table public.map_activity_history enable row level security;
revoke all on public.map_activity_history from public, anon, authenticated;
grant select on public.map_activity_history to authenticated;
create policy "Workspace owner reads own activity history" on public.map_activity_history for select to authenticated using (owner_id=(select auth.uid()) and exists(select 1 from public.map_workspace_owners w where w.user_id=(select auth.uid())));
create index map_activity_owner_date on public.map_activity_history(owner_id,occurred_at desc,id desc);
create index map_activity_project_actor_date on public.map_activity_history(project_id,actor_id,occurred_at desc) where category='Access';
create or replace function urbancare_private.audit_array(j jsonb) returns jsonb language sql immutable set search_path='' as $$
 select case when jsonb_typeof(j)='array' then j else '[]'::jsonb end
$$;
create or replace function urbancare_private.audit_clip(s text, lim integer default 300) returns text language sql immutable set search_path='' as $$
 select case when s is null then '' when s ~* '^(data:|blob:|https?://)' then '[reference omitted]' else left(s,lim) end
$$;
create or replace function urbancare_private.audit_fields(a jsonb,b jsonb,excluded text[]) returns text language sql immutable set search_path='' as $$
 select coalesce(string_agg(k,', ' order by k),'') from (
 select key as k from jsonb_each(case when jsonb_typeof(a)='object' then a else '{}'::jsonb end)
 union select key from jsonb_each(case when jsonb_typeof(b)='object' then b else '{}'::jsonb end)
 ) q where not(k=any(excluded)) and (a->k is distinct from b->k)
$$;
create or replace function urbancare_private.audit_emit(p public.map_projects, category_name text, action_name text, detail text default '', pl jsonb default null, t jsonb default null, explicit_actor uuid default null) returns void language plpgsql security definer set search_path='' as $$
declare uid uuid:=coalesce(explicit_actor,auth.uid()); nm text; em text; ar text;
begin
 if p.owner_id is null then return; end if;
 if uid is not null then
  select u.email,coalesce(u.raw_user_meta_data->>'name','') into em,nm from auth.users u where u.id=uid;
  if uid=p.owner_id then ar:='Owner'; else
   select m.role,coalesce(nullif(m.full_name,''),nm),coalesce(nullif(m.email,''),em) into ar,nm,em from public.map_project_members m where m.project_id=p.id and m.user_id=uid;
   ar:=coalesce(ar,'Authenticated account');
  end if;
 else ar:='System'; nm:='System / server'; end if;
 insert into public.map_activity_history(owner_id,project_id,project_title,site,plan_id,plan_name,task_id,task_number,task_title,actor_id,actor_name,actor_email,actor_role,category,action,details)
 values(p.owner_id,p.id,urbancare_private.audit_clip(p.title,250),urbancare_private.audit_clip(p.site,250),pl->>'id',urbancare_private.audit_clip(pl->>'name',250),t->>'id',urbancare_private.audit_clip(t->>'number',30),urbancare_private.audit_clip(t->>'title',250),uid,urbancare_private.audit_clip(nm,150),urbancare_private.audit_clip(em,254),ar,category_name,action_name,urbancare_private.audit_clip(detail,1500));
end $$;
create or replace function urbancare_private.audit_map_tasks(p public.map_projects, oldplan jsonb, newplan jsonb) returns void language plpgsql security definer set search_path='' as $$
declare a jsonb; b jsonb; pl jsonb:=coalesce(newplan,oldplan); x record; y record; changed text; k text; label text; av text; bv text;
begin
 for x in select o.v as ov,n.v as nv from jsonb_array_elements(urbancare_private.audit_array(oldplan->'tasks')) o(v) full join jsonb_array_elements(urbancare_private.audit_array(newplan->'tasks')) n(v) on o.v->>'id'=n.v->>'id' loop
  a:=x.ov;b:=x.nv;
  if a is null then perform urbancare_private.audit_emit(p,'Tasks',case when b->>'status'='new_request' then 'Maintenance request submitted' else 'Task created' end,'Status: '||coalesce(b->>'status','—'),pl,b);continue; end if;
  if b is null then perform urbancare_private.audit_emit(p,'Tasks','Task deleted','Previous status: '||coalesce(a->>'status','—'),pl,a);continue; end if;
  if a=b then continue; end if;
  if a->'status' is distinct from b->'status' then perform urbancare_private.audit_emit(p,'FM workflow','Status changed',coalesce(a->>'status','—')||' → '||coalesce(b->>'status','—'),pl,b); end if;
  if a->'x' is distinct from b->'x' or a->'y' is distinct from b->'y' then
   perform urbancare_private.audit_emit(p,'Tasks','Pin moved','Plan coordinates (relative): ('||coalesce(a->>'x','—')||', '||coalesce(a->>'y','—')||') → ('||coalesce(b->>'x','—')||', '||coalesce(b->>'y','—')||')',pl,b);
  end if;
  if a->'assignedTrade' is distinct from b->'assignedTrade' or a->'assignedContractor' is distinct from b->'assignedContractor' then
   perform urbancare_private.audit_emit(p,'FM workflow','Trade assignment changed',coalesce(nullif(a->>'assignedTrade',''),'Unassigned')||' → '||coalesce(nullif(b->>'assignedTrade',''),'Unassigned'),pl,b);
  end if;
  if a->'scheduledDate' is distinct from b->'scheduledDate' or a->'scheduledTime' is distinct from b->'scheduledTime' then
   perform urbancare_private.audit_emit(p,'FM workflow','Schedule changed',trim(coalesce(a->>'scheduledDate','')||' '||coalesce(a->>'scheduledTime',''))||' → '||trim(coalesce(b->>'scheduledDate','')||' '||coalesce(b->>'scheduledTime','')),pl,b);
  end if;
  foreach k in array array['title','number','priority','category'] loop
   if a->k is distinct from b->k then perform urbancare_private.audit_emit(p,'Tasks',initcap(k)||' changed',urbancare_private.audit_clip(a->>k)||' → '||urbancare_private.audit_clip(b->>k),pl,b); end if;
  end loop;
  if a->'notes' is distinct from b->'notes' then perform urbancare_private.audit_emit(p,'Tasks','Task details edited','Observations / scope updated.',pl,b); end if;
  if a->'photo' is distinct from b->'photo' then perform urbancare_private.audit_emit(p,'Photos & comments','Task photograph changed','Photograph added, replaced or removed.',pl,b); end if;
  if coalesce(a->'checklist','[]'::jsonb) is distinct from coalesce(b->'checklist','[]'::jsonb) then perform urbancare_private.audit_emit(p,'Tasks','Checklist changed','Checklist items or completion updated.',pl,b); end if;
  for y in select o.v as ov,n.v as nv from jsonb_array_elements(urbancare_private.audit_array(a->'activity')) o(v) full join jsonb_array_elements(urbancare_private.audit_array(b->'activity')) n(v) on o.v->>'id'=n.v->>'id' loop
   if y.ov is not distinct from y.nv then continue; end if;
   label:=case coalesce(y.nv,y.ov)->>'type' when 'note' then 'Comment' when 'photo' then 'Photo' when 'file' then 'File' when 'video' then 'Video' when 'link' then 'Link' else 'Activity item' end;
   perform urbancare_private.audit_emit(p,'Photos & comments',label||case when y.ov is null then ' added' when y.nv is null then ' removed' else ' updated' end,case when label='Comment' then urbancare_private.audit_clip(coalesce(y.nv,y.ov)->>'text',450) else urbancare_private.audit_clip(coalesce(coalesce(y.nv,y.ov)->>'fileName',coalesce(y.nv,y.ov)->>'text'),180) end,pl,b);
  end loop;
  changed:=urbancare_private.audit_fields(a,b,array['id','updated','updatedAt','status','x','y','assignedTrade','assignedContractor','scheduledDate','scheduledTime','title','number','priority','category','notes','photo','checklist','activity']);
  if changed<>'' then perform urbancare_private.audit_emit(p,'Tasks','Task attributes updated','Fields: '||changed,pl,b);end if;
 end loop;
end $$;
create or replace function urbancare_private.audit_map_project() returns trigger language plpgsql security definer set search_path='' as $$
declare p public.map_projects; a jsonb; b jsonb; x record; changed text; oldmarks jsonb; newmarks jsonb;
begin
 if tg_op='DELETE' then p:=old;a:=old.doc;
 elsif tg_op='INSERT' then p:=new;b:=new.doc;
 else p:=new;a:=old.doc;b:=new.doc;end if;
 if tg_op='INSERT' then perform urbancare_private.audit_emit(p,'Projects','Project created');
 elsif tg_op='DELETE' then perform urbancare_private.audit_emit(p,'Projects','Project deleted');
 else
  changed:=urbancare_private.audit_fields(a,b,array['id','updated','updatedAt','created','createdAt','activePlan','activePlanId','selectedPlanId','plans','tasks','marks','image','version']);
  if changed<>'' or old.title is distinct from new.title or old.site is distinct from new.site or old.client is distinct from new.client or old.service is distinct from new.service or old.project_status is distinct from new.project_status then
   perform urbancare_private.audit_emit(p,'Projects','Project information updated',case when changed<>'' then 'Fields: '||changed else 'Project title, site, client, service or status changed.' end);
  end if;
 end if;
 for x in select o.v as ov,n.v as nv from jsonb_array_elements(urbancare_private.audit_array(a->'plans')) o(v) full join jsonb_array_elements(urbancare_private.audit_array(b->'plans')) n(v) on o.v->>'id'=n.v->>'id' loop
  if x.ov is null then perform urbancare_private.audit_emit(p,'Plans','Plan added','',x.nv);
  elsif x.nv is null then perform urbancare_private.audit_emit(p,'Plans','Plan deleted','',x.ov);
  else
   if x.ov->'name' is distinct from x.nv->'name' then perform urbancare_private.audit_emit(p,'Plans','Plan renamed',urbancare_private.audit_clip(x.ov->>'name')||' → '||urbancare_private.audit_clip(x.nv->>'name'),x.nv);end if;
   if x.ov->'image' is distinct from x.nv->'image' then perform urbancare_private.audit_emit(p,'Plans','Plan image changed','',x.nv);end if;
   oldmarks:=urbancare_private.audit_array(x.ov->'marks');newmarks:=urbancare_private.audit_array(x.nv->'marks');
   if oldmarks is distinct from newmarks then perform urbancare_private.audit_emit(p,'Plans',case when jsonb_array_length(oldmarks)<jsonb_array_length(newmarks) then 'Plan markup added' when jsonb_array_length(oldmarks)>jsonb_array_length(newmarks) then 'Plan markup erased' else 'Plan markup edited' end,'Markups: '||jsonb_array_length(oldmarks)||' → '||jsonb_array_length(newmarks),x.nv);end if;
   changed:=urbancare_private.audit_fields(x.ov,x.nv,array['id','name','image','tasks','marks','updated','updatedAt']);
   if changed<>'' then perform urbancare_private.audit_emit(p,'Plans','Plan attributes updated','Fields: '||changed,x.nv);end if;
  end if;
  perform urbancare_private.audit_map_tasks(p,x.ov,x.nv);
 end loop;
 return null;
end $$;
create trigger map_project_activity_history after insert or update or delete on public.map_projects for each row execute function urbancare_private.audit_map_project();
create or replace function urbancare_private.audit_map_member() returns trigger language plpgsql security definer set search_path='' as $$
declare p public.map_projects; m public.map_project_members; uid uuid:=auth.uid(); actor_context text;
begin
 if tg_op='DELETE' then m:=old;else m:=new;end if;
 select * into p from public.map_projects where id=m.project_id;
 if not found then return null;end if;
 if auth.role()='service_role' then actor_context:=nullif(current_setting('urbancare.audit_actor',true),'');if actor_context is not null then uid:=actor_context::uuid;end if;end if;
 if tg_op='INSERT' then perform urbancare_private.audit_emit(p,'Access','Project access granted',m.full_name||' ('||m.email||') · '||m.role,null,null,uid);
 elsif tg_op='DELETE' then perform urbancare_private.audit_emit(p,'Access','Project access revoked',m.full_name||' ('||m.email||') · '||m.role,null,null,uid);
 else
  if old.role is distinct from new.role then perform urbancare_private.audit_emit(p,'Access','Project role changed',m.full_name||' ('||m.email||') · '||old.role||' → '||new.role,null,null,uid);end if;
  if old.invitation_sent_at is distinct from new.invitation_sent_at and new.invitation_sent_at is not null then perform urbancare_private.audit_emit(p,'Access','Invitation email accepted',m.full_name||' ('||m.email||')',null,null,uid);end if;
  if (old.full_name,old.email,old.phone) is distinct from (new.full_name,new.email,new.phone) then perform urbancare_private.audit_emit(p,'Access','Member details updated',m.full_name||' ('||m.email||')',null,null,uid);end if;
 end if;return null;
end $$;
create trigger map_member_activity_history after insert or update or delete on public.map_project_members for each row execute function urbancare_private.audit_map_member();
-- Server-only entrypoint: preserve the verified initiating actor in the same transaction as the member change.
create or replace function urbancare_private.audited_member_change(pid uuid, actor uuid, target uuid, op text, attrs jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare p public.map_projects; actor_role text; target_role text; next_role text:=attrs->>'role'; m public.map_project_members;
begin
 if auth.role() is distinct from 'service_role' then raise exception 'Service access required';end if;
 select * into p from public.map_projects where id=pid for update;
 if not found or target=p.owner_id then raise exception 'Invalid project or member';end if;
 if actor=p.owner_id then actor_role:='owner';else select role into actor_role from public.map_project_members where project_id=pid and user_id=actor;end if;
 if coalesce(actor_role,'') not in ('owner','admin') then raise exception 'Access denied';end if;
 select role into target_role from public.map_project_members where project_id=pid and user_id=target;
 if op in ('role','reset') and actor_role<>'owner' then raise exception 'Owner required';end if;
 if op in ('role','remove','reset') and target_role='admin' and actor_role<>'owner' then raise exception 'Owner required';end if;
 if op in ('add','role') and (next_role is null or next_role not in ('admin','user','client') or (next_role='admin' and actor_role<>'owner')) then raise exception 'Invalid role';end if;
 perform set_config('urbancare.audit_actor',actor::text,true);
 case op when 'add' then insert into public.map_project_members(project_id,user_id,full_name,email,phone,role) values(pid,target,attrs->>'name',attrs->>'email',attrs->>'phone',next_role);
 when 'role' then update public.map_project_members set role=next_role where project_id=pid and user_id=target;
 when 'remove' then delete from public.map_project_members where project_id=pid and user_id=target;
 when 'invite' then update public.map_project_members set invitation_sent_at=(attrs->>'sentAt')::timestamptz where project_id=pid and user_id=target;
 when 'reset' then select * into m from public.map_project_members where project_id=pid and user_id=target; if found then perform urbancare_private.audit_emit(p,'Access','Temporary password reset',m.full_name||' ('||m.email||')',null,null,actor);end if;
 else raise exception 'Unknown operation';end case;
 perform set_config('urbancare.audit_actor','',true);
end $$;
create or replace function public.audited_map_member_change(pid uuid, actor uuid, target uuid, op text, attrs jsonb default '{}'::jsonb) returns void language sql security invoker set search_path='' as $$select urbancare_private.audited_member_change(pid,actor,target,op,attrs)$$;
create or replace function urbancare_private.record_map_project_view(pid uuid) returns void language plpgsql security definer set search_path='' as $$
declare p public.map_projects; uid uuid:=auth.uid();
begin
 if uid is null then raise exception 'Sign in required';end if;
 select * into p from public.map_projects where id=pid and (owner_id=uid or exists(select 1 from public.map_project_members m where m.project_id=pid and m.user_id=uid));
 if not found then raise exception 'Project not available';end if;
 if not exists(select 1 from public.map_activity_history h where h.project_id=pid and h.actor_id=uid and h.category='Access' and h.action='Project opened' and h.occurred_at>clock_timestamp()-interval '1 minute') then perform urbancare_private.audit_emit(p,'Access','Project opened');end if;
end $$;
create or replace function public.record_map_project_view(pid uuid) returns void language sql security invoker set search_path='' as $$select urbancare_private.record_map_project_view(pid)$$;
create or replace function urbancare_private.audit_notification() returns trigger language plpgsql security definer set search_path='' as $$
declare p public.map_projects; t jsonb; pl jsonb;
begin
 select * into p from public.map_projects where id=new.project_id;if not found then return null;end if;
 t:=jsonb_build_object('id',new.task_id,'number',new.task_number,'title',new.task_title);pl:=jsonb_build_object('name',new.plan_name);
 if tg_op='INSERT' then perform urbancare_private.audit_emit(p,'Notifications','Request notification queued','Awaiting email service',pl,t,new.requester_id);
 elsif old.sent_at is distinct from new.sent_at and new.sent_at is not null then perform urbancare_private.audit_emit(p,'Notifications','Request email accepted','Email accepted by provider',pl,t);end if;
 return null;
end $$;
create trigger map_request_activity_history after insert or update on public.map_request_notifications for each row execute function urbancare_private.audit_notification();
create or replace function urbancare_private.audit_report() returns trigger language plpgsql security definer set search_path='' as $$
declare p public.map_projects; r public.site_reports;
begin
 if tg_op='DELETE' then r:=old;else r:=new;end if;
 if r.source<>'map_tasks' or r.project_id is null then return null;end if;
 select * into p from public.map_projects where id::text=r.project_id and owner_id=r.owner_id;if not found then return null;end if;
 if tg_op='UPDATE' and (old.title,old.report_status,old.pdf_path,old.metadata) is not distinct from (new.title,new.report_status,new.pdf_path,new.metadata) then return null;end if;
 perform urbancare_private.audit_emit(p,'Reports',case tg_op when 'INSERT' then 'Report published' when 'DELETE' then 'Report removed' else 'Report updated' end,coalesce(r.report_number,'')||' · '||coalesce(r.title,''));return null;
end $$;
create trigger map_report_activity_history after insert or update or delete on public.site_reports for each row execute function urbancare_private.audit_report();
revoke all on function urbancare_private.audit_array(jsonb),urbancare_private.audit_clip(text,integer),urbancare_private.audit_fields(jsonb,jsonb,text[]),urbancare_private.audit_emit(public.map_projects,text,text,text,jsonb,jsonb,uuid),urbancare_private.audit_map_tasks(public.map_projects,jsonb,jsonb),urbancare_private.audit_map_project(),urbancare_private.audit_map_member(),urbancare_private.audit_notification(),urbancare_private.audit_report(),urbancare_private.audited_member_change(uuid,uuid,uuid,text,jsonb),urbancare_private.record_map_project_view(uuid) from public,anon,authenticated,service_role;
revoke all on function public.audited_map_member_change(uuid,uuid,uuid,text,jsonb),public.record_map_project_view(uuid) from public,anon,authenticated,service_role;
grant usage on schema urbancare_private to service_role,authenticated;
grant execute on function urbancare_private.audited_member_change(uuid,uuid,uuid,text,jsonb),public.audited_map_member_change(uuid,uuid,uuid,text,jsonb) to service_role;
grant execute on function urbancare_private.record_map_project_view(uuid),public.record_map_project_view(uuid) to authenticated;
