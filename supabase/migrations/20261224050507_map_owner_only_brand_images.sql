-- Small, compressed decorative images; separate from editable project documents.
create table public.map_brand_images (
 image_key text primary key,
 project_id uuid unique references public.map_projects(id) on delete cascade,
 image_data text not null,
 updated_at timestamptz not null default now(),
 constraint map_brand_image_scope check (
  (image_key = 'banner' and project_id is null) or
  (project_id is not null and image_key = 'project:' || project_id::text)
 ),
 constraint map_brand_image_jpeg check (
  octet_length(image_data) between 28 and 700000 and
  image_data ~ '^data:image/jpeg;base64,[A-Za-z0-9+/]+={0,2}$'
 )
);
alter table public.map_brand_images enable row level security;
revoke all on public.map_brand_images from public, anon;
grant select, insert, update, delete on public.map_brand_images to authenticated;
grant select, insert, update, delete on public.map_brand_images to service_role;

-- Project visibility is checked through the existing RLS-protected map projects.
-- The global banner is visible only to the owner and people with an accessible project.
create policy "map brand images read" on public.map_brand_images
 for select to authenticated using (
  (project_id is null and (
   exists(select 1 from public.map_workspace_owners w where w.user_id=(select auth.uid())) or
   exists(select 1 from public.map_projects p)
  )) or
  (project_id is not null and exists(select 1 from public.map_projects p where p.id=map_brand_images.project_id))
 );
create policy "map brand images owner insert" on public.map_brand_images
 for insert to authenticated with check (
  exists(select 1 from public.map_workspace_owners w where w.user_id=(select auth.uid())) and
  (project_id is null or exists(select 1 from public.map_projects p where p.id=map_brand_images.project_id and p.owner_id=(select auth.uid())))
 );
create policy "map brand images owner update" on public.map_brand_images
 for update to authenticated using (
  exists(select 1 from public.map_workspace_owners w where w.user_id=(select auth.uid())) and
  (project_id is null or exists(select 1 from public.map_projects p where p.id=map_brand_images.project_id and p.owner_id=(select auth.uid())))
 ) with check (
  exists(select 1 from public.map_workspace_owners w where w.user_id=(select auth.uid())) and
  (project_id is null or exists(select 1 from public.map_projects p where p.id=map_brand_images.project_id and p.owner_id=(select auth.uid())))
 );
create policy "map brand images owner delete" on public.map_brand_images
 for delete to authenticated using (
  exists(select 1 from public.map_workspace_owners w where w.user_id=(select auth.uid())) and
  (project_id is null or exists(select 1 from public.map_projects p where p.id=map_brand_images.project_id and p.owner_id=(select auth.uid())))
 );
