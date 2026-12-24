-- Client role and a private, durable notification queue. No existing projects are rewritten.
alter table public.map_project_members drop constraint map_project_members_role_check;
alter table public.map_project_members add constraint map_project_members_role_check check (role in ('admin','user','client'));
create table if not exists public.map_request_notifications (
 project_id uuid not null references public.map_projects(id) on delete cascade,
 task_id uuid not null, requester_id uuid not null,
 requester_email text not null, project_title text not null, plan_name text not null,
 task_number integer not null, task_title text not null, task_details text not null,
 created_at timestamptz not null default now(), attempt_at timestamptz, sent_at timestamptz,
 provider_id text,
 primary key(project_id,task_id)
);
alter table public.map_request_notifications enable row level security;
revoke all on public.map_request_notifications from public,anon,authenticated;
grant select,update on public.map_request_notifications to service_role;
create index if not exists map_request_notifications_pending_idx on public.map_request_notifications(project_id,created_at) where sent_at is null;
-- Clients download completed reports but cannot publish official reports as URBANCARE.
alter policy "project member publish reports" on public.site_reports with check (
 source='map_tasks' and project_id ~* '^[0-9a-f-]{36}$' and exists (
 select 1 from public.map_projects p join public.map_project_members m on m.project_id=p.id
 where p.id::text=site_reports.project_id and p.owner_id=site_reports.owner_id
 and m.user_id=(select auth.uid()) and m.role in ('admin','user')
 )
);

-- Match the published PDF to the exact project, not merely to the same workspace owner.
alter policy "project member read published reports" on public.site_reports using (
 source='map_tasks' and project_id ~* '^[0-9a-f-]{36}$' and exists (
 select 1 from public.map_projects p join public.map_project_members m on m.project_id=p.id
 where p.id::text=site_reports.project_id and p.owner_id=site_reports.owner_id and m.user_id=(select auth.uid())
 )
);
alter policy "project member upload report PDF" on storage.objects with check (
 bucket_id='site-report-pdfs' and (storage.foldername(name))[2] ~* '^[0-9a-f-]{36}$'
 and exists(select 1 from public.map_projects p join public.map_project_members m on m.project_id=p.id
 where p.id::text=(storage.foldername(objects.name))[2] and p.owner_id::text=(storage.foldername(objects.name))[1]
 and m.user_id=(select auth.uid()) and m.role in ('admin','user'))
);
create or replace function public.client_save_map_project(p_id uuid,p_expected_version integer,p_doc jsonb)
returns integer language plpgsql security definer set search_path='' as $client_fn$
declare
 caller uuid := auth.uid(); caller_email text; owner uuid; project_title text; olddoc jsonb; oldvers integer;
 oldplans jsonb; newplans jsonb; oldplan jsonb; newplan jsonb;
 oldtasks jsonb; newtasks jsonb; ot jsonb; nt jsonb; oldact jsonb; newact jsonb; entry jsonb;
 pi integer; ti integer; ai integer; oldn integer; newn integer; olda integer; newa integer;
 max_number integer; total_count integer; can_move boolean; created_count integer := 0;
 media text; media_prefix text; entry_type text;
begin
 if caller is null then raise exception 'Sign in required' using errcode='42501';end if;
 select lower(m.email) into caller_email from public.map_project_members m
 where m.project_id=p_id and m.user_id=caller and m.role='client' for share;
 if not found or caller_email is null or caller_email='' then raise exception 'No Client access to project' using errcode='42501';end if;
 if jsonb_typeof(p_doc) is distinct from 'object' or pg_column_size(p_doc)>12000000
 or p_doc->>'id' is distinct from p_id::text then raise exception 'Invalid project document';end if;
 select doc,version,owner_id,title into olddoc,oldvers,owner,project_title from public.map_projects where id=p_id for update;
 if not found then raise exception 'Project not found';end if;
 if oldvers<>p_expected_version then return -1;end if;
 media_prefix:=owner::text||'/'||p_id::text||'/';
 if (p_doc - array['plans','updated','__cloudVersion','__cloudPending','image','tasks','marks'])
 is distinct from (olddoc - array['plans','updated','__cloudVersion','__cloudPending','image','tasks','marks'])
 then raise exception 'Client cannot edit project settings or records';end if;
 oldplans:=olddoc->'plans';newplans:=p_doc->'plans';
 if jsonb_typeof(oldplans) is distinct from 'array' or jsonb_typeof(newplans) is distinct from 'array'
 or jsonb_array_length(oldplans)<>jsonb_array_length(newplans) then raise exception 'Client cannot modify plans';end if;
 for pi in 0..jsonb_array_length(oldplans)-1 loop
  oldplan:=oldplans->pi;newplan:=newplans->pi;
  if (oldplan-'tasks') is distinct from (newplan-'tasks') then raise exception 'Client cannot edit plan drawings or marks';end if;
  oldtasks:=coalesce(oldplan->'tasks','[]'::jsonb);newtasks:=coalesce(newplan->'tasks','[]'::jsonb);
  if jsonb_typeof(oldtasks) is distinct from 'array' or jsonb_typeof(newtasks) is distinct from 'array' then raise exception 'Invalid task structure';end if;
  oldn:=jsonb_array_length(oldtasks);newn:=jsonb_array_length(newtasks);
  if newn<oldn then raise exception 'Client cannot remove tasks';end if;
  select coalesce(max(case when (x->>'number') ~ '^[0-9]{1,9}$' then (x->>'number')::integer else 0 end),0)
   into max_number from jsonb_array_elements(oldtasks) x;
  for ti in 0..newn-1 loop
   nt:=newtasks->ti;
   if jsonb_typeof(nt) is distinct from 'object' then raise exception 'Invalid task';end if;
   if ti<oldn then
    ot:=oldtasks->ti;
    can_move:=coalesce(ot->>'requesterId'=caller::text and ot->>'status'='new_request',false);
    if can_move then
     if (ot-array['activity','x','y']) is distinct from (nt-array['activity','x','y']) then raise exception 'Client cannot edit existing task details';end if;
    else
     if (ot-'activity') is distinct from (nt-'activity') then raise exception 'Client can only move their own new request pins';end if;
    end if;
    oldact:=coalesce(ot->'activity','[]'::jsonb);
   else
    can_move:=true;
    created_count:=created_count+1;
    if created_count>20 then raise exception 'Submit at most 20 new requests at a time';end if;
    if (nt-array['id','number','title','status','priority','category','notes','photo','x','y','requesterId','requesterEmail','created','activity'])<>'{}'::jsonb
     or coalesce(nt->>'id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or jsonb_typeof(nt->'number') is distinct from 'number' or (nt->>'number') is distinct from (max_number+ti-oldn+1)::text
     or jsonb_typeof(nt->'title') is distinct from 'string' or length(trim(nt->>'title')) not between 1 and 150
     or nt->>'status' is distinct from 'new_request' or nt->>'priority' is distinct from 'normal'
     or jsonb_typeof(nt->'category') is distinct from 'string' or length(nt->>'category')>200
     or jsonb_typeof(nt->'notes') is distinct from 'string' or length(nt->>'notes')>2000
     or nt->>'photo' is distinct from '' or nt->>'requesterId' is distinct from caller::text
     or lower(coalesce(nt->>'requesterEmail','')) is distinct from caller_email
     or jsonb_typeof(nt->'created') is distinct from 'number'
     then raise exception 'Invalid client maintenance request';end if;
    oldact:='[]'::jsonb;
    insert into public.map_request_notifications(project_id,task_id,requester_id,requester_email,project_title,plan_name,task_number,task_title,task_details)
    values(p_id,(nt->>'id')::uuid,caller,caller_email,project_title,left(coalesce(oldplan->>'name','Plan'),240),
      (nt->>'number')::integer,nt->>'title',nt->>'notes') on conflict(project_id,task_id) do nothing;
   end if;
   if can_move then
    if jsonb_typeof(nt->'x') is distinct from 'number' or jsonb_typeof(nt->'y') is distinct from 'number'
      or (nt->>'x')::numeric not between 0 and 1 or (nt->>'y')::numeric not between 0 and 1
      then raise exception 'Invalid pin location';end if;
   end if;
   newact:=coalesce(nt->'activity','[]'::jsonb);
   if jsonb_typeof(oldact) is distinct from 'array' or jsonb_typeof(newact) is distinct from 'array' then raise exception 'Invalid activity';end if;
   olda:=jsonb_array_length(oldact);newa:=jsonb_array_length(newact);
   if newa<olda or newa-olda>100 then raise exception 'Client cannot remove activity or append more than 100 entries';end if;
   if olda>0 and (select jsonb_agg(a.value order by a.ord) from jsonb_array_elements(newact) with ordinality a(value,ord) where a.ord<=olda) is distinct from oldact then
    raise exception 'Client cannot change previous comments or photos';end if;
   for ai in olda..newa-1 loop
    entry:=newact->ai;entry_type:=entry->>'type';
    if jsonb_typeof(entry) is distinct from 'object' or coalesce(entry->>'id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or jsonb_typeof(entry->'created') is distinct from 'number' or jsonb_typeof(entry->'text') is distinct from 'string'
     or entry->>'authorId' is distinct from caller::text or lower(coalesce(entry->>'authorEmail','')) is distinct from caller_email
     then raise exception 'Invalid activity identity';end if;
    if entry_type='note' then
     if (entry-array['id','type','text','created','authorId','authorEmail'])<>'{}'::jsonb or length(trim(entry->>'text')) not between 1 and 5000 then raise exception 'Invalid client comment';end if;
    elsif entry_type='photo' then
     media:=entry->'image'->>'_uc_media';
     if (entry-array['id','type','image','text','phase','created','authorId','authorEmail'])<>'{}'::jsonb
     or jsonb_typeof(entry->'image') is distinct from 'object' or (entry->'image'-'_uc_media')<>'{}'::jsonb
     or media is null or left(media,length(media_prefix))<>media_prefix
     or substring(media from length(media_prefix)+1) !~ '^[0-9a-f]{64}\.(jpg|jpeg|png|webp)$'
     or length(entry->>'text')>500 or coalesce(entry->>'phase','')<>''
     or not exists(select 1 from storage.objects o where o.bucket_id='map-project-files' and o.name=media and o.metadata->>'mimetype' in ('image/jpeg','image/png','image/webp'))
     then raise exception 'Client photo is not an uploaded project image';end if;
    else raise exception 'Client may add comments and photos only';end if;
    if exists(select 1 from jsonb_array_elements(newact) with ordinality a(value,ord) where a.ord<>ai+1 and a.value->>'id'=entry->>'id') then raise exception 'Duplicate activity ID';end if;
   end loop;
  end loop;
 end loop;
 if exists(select 1 from (select task->>'id' tid,count(*) c from jsonb_array_elements(newplans) pl cross join lateral jsonb_array_elements(coalesce(pl->'tasks','[]'::jsonb)) task group by 1 having count(*)>1 or task->>'id' is null) ids) then raise exception 'Duplicate or missing task ID';end if;
 if created_count>0 and (select count(*) from public.map_request_notifications n where n.project_id=p_id and n.requester_id=caller and n.created_at>now()-interval '1 hour')>50 then raise exception 'Request limit reached. Please contact URBANCARE for bulk requests.';end if;
 select coalesce(sum(jsonb_array_length(coalesce(pl->'tasks','[]'::jsonb))),0)::integer into total_count from jsonb_array_elements(newplans) pl;
 update public.map_projects set doc=jsonb_set(olddoc,'{plans}',newplans,true),task_count=total_count,version=version+1,updated_at=now() where id=p_id;
 return oldvers+1;
end;
$client_fn$;
revoke all on function public.client_save_map_project(uuid,integer,jsonb) from public,anon;
grant execute on function public.client_save_map_project(uuid,integer,jsonb) to authenticated;

CREATE OR REPLACE FUNCTION public.member_save_map_project(p_id uuid, p_expected_version integer, p_doc jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare olddoc jsonb; oldvers integer; oldplans jsonb; newplans jsonb;
oldplan jsonb;newplan jsonb;oldtasks jsonb;newtasks jsonb;ot jsonb;nt jsonb;
oldact jsonb;newact jsonb; pi integer;ti integer;oldn integer;newn integer;
total_count integer;
begin
 if (select auth.uid()) is null or not exists(select 1 from public.map_project_members m where m.project_id=p_id and m.user_id=(select auth.uid()) and m.role='user') then raise exception 'No User access to project' using errcode='42501';end if;
 if p_doc is null or pg_catalog.pg_column_size(p_doc)>12000000 then raise exception 'Invalid document or document too large';end if;
 select doc,version into olddoc,oldvers from public.map_projects where id=p_id for update;
 if not found then raise exception 'Project does not exist';end if;
 if oldvers<>p_expected_version then return -1;end if;
 if p_doc->>'id' is distinct from p_id::text then raise exception 'Project ID changed';end if;
 if (p_doc-'plans'-'updated'-'__cloudVersion'-'__cloudPending'-'image'-'tasks'-'marks') is distinct from (olddoc-'plans'-'updated'-'__cloudVersion'-'__cloudPending'-'image'-'tasks'-'marks')
 then raise exception 'User cannot edit project settings or other project records';end if;
 oldplans:=olddoc->'plans';newplans:=p_doc->'plans';
 if jsonb_typeof(oldplans)<>'array' or jsonb_typeof(newplans)<>'array' or jsonb_array_length(oldplans)<>jsonb_array_length(newplans)
 then raise exception 'User cannot modify plans';end if;
 for pi in 0..jsonb_array_length(oldplans)-1 loop
  oldplan:=oldplans->pi;newplan:=newplans->pi;
  if (oldplan-'tasks') is distinct from (newplan-'tasks') then raise exception 'User cannot edit plan drawings';end if;
  oldtasks:=coalesce(oldplan->'tasks','[]'::jsonb);newtasks:=coalesce(newplan->'tasks','[]'::jsonb);
  if jsonb_typeof(oldtasks)<>'array' or jsonb_typeof(newtasks)<>'array' then raise exception 'Invalid task structure';end if;
  oldn:=jsonb_array_length(oldtasks);newn:=jsonb_array_length(newtasks);
  if newn<oldn then raise exception 'User cannot remove tasks';end if;
  -- Only the client-specific writer may establish client-request identity or state.
  for ti in oldn..newn-1 loop
   nt:=newtasks->ti;
   if nt ? 'requesterId' or nt ? 'requesterEmail' or nt->>'status' in ('new_request','review','quote','scheduled') then
    raise exception 'Client requests must be submitted through the Client role';end if;
  end loop;
  for ti in 0..oldn-1 loop
   ot:=oldtasks->ti;nt:=newtasks->ti;
   if (ot-'activity') is distinct from (nt-'activity') then raise exception 'User cannot edit existing tasks';end if;
   oldact:=coalesce(ot->'activity','[]'::jsonb);newact:=coalesce(nt->'activity','[]'::jsonb);
   if jsonb_typeof(oldact)<>'array' or jsonb_typeof(newact)<>'array' or jsonb_array_length(newact)<jsonb_array_length(oldact)
   then raise exception 'User cannot remove activity';end if;
   if jsonb_array_length(oldact)>0 and (select jsonb_agg(a.value order by a.ord) from jsonb_array_elements(newact) with ordinality as a(value,ord) where a.ord<=jsonb_array_length(oldact)) is distinct from oldact
   then raise exception 'User cannot change existing comments or photos';end if;
  end loop;
 end loop;
 if exists(select 1 from (select task->>'id' as tid from jsonb_array_elements(newplans) pl, lateral jsonb_array_elements(coalesce(pl->'tasks','[]'::jsonb)) task) ids where tid is null)
 then raise exception 'Task ID missing';end if;
 if exists(select 1 from (select task->>'id' as tid,count(*) c from jsonb_array_elements(newplans) pl,lateral jsonb_array_elements(coalesce(pl->'tasks','[]'::jsonb)) task group by 1 having count(*)>1) dup)
 then raise exception 'Duplicate task IDs';end if;
 select coalesce(sum(jsonb_array_length(coalesce(pl->'tasks','[]'::jsonb))),0)::integer into total_count from jsonb_array_elements(newplans) pl;
 update public.map_projects set doc=jsonb_set(olddoc,'{plans}',newplans,true),task_count=total_count,version=version+1,updated_at=now() where id=p_id;
 return oldvers+1;
end;$function$
;
