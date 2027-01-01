
create or replace function urbancare_private.audit_brand_image() returns trigger language plpgsql security definer set search_path='' as $$
declare p public.map_projects; r public.map_brand_images; uid uuid:=auth.uid();
begin
 if tg_op='DELETE' then r:=old;else r:=new;end if;
 if tg_op='UPDATE' and old.image_data is not distinct from new.image_data then return null;end if;
 if r.project_id is not null then
  select * into p from public.map_projects where id=r.project_id;
  if not found then return null;end if;
 else
  if uid is null or not exists(select 1 from public.map_workspace_owners where user_id=uid) then return null;end if;
  p.owner_id:=uid;p.title:='Workspace';p.site:='';
 end if;
 perform urbancare_private.audit_emit(p,'Projects',case when r.project_id is null then 'Workspace header photo ' else 'Project cover photo ' end||case tg_op when 'INSERT' then 'added' when 'DELETE' then 'removed' else 'updated' end,'Photo contents not stored in activity history.');return null;
end $$;
revoke all on function urbancare_private.audit_brand_image() from public,anon,authenticated,service_role;
create trigger map_brand_activity_history after insert or update or delete on public.map_brand_images for each row execute function urbancare_private.audit_brand_image();
