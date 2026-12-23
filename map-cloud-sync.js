/* URBANCARE Map & Tasks — live shared project storage.
   Authenticated Supabase, optimistic concurrency, private image/file bucket.
   Local IndexedDB is retained as an independent safety backup.
*/
(function(){
"use strict";
const supabaseUrl="https://ysztlxvekbnqoikkvuii.supabase.co";
const publishableKey="sb_publishable_HJyktcNs6Cil-rzOckfBAQ_HxrsV_Ji";
const bucket="map-project-files";
let client=null,user=null,active=false,loading=false,workspaceOwner=false,localAuthorized=false,importingLocal=false;
const versions=new Map(),mediaCache=new Map(),writes=new Map(),roles=new Map(),owners=new Map();
const $=id=>document.getElementById(id);
const updateLabel=(message,level)=>{
 const bar=$("mapCloudStatus"),state=$("mapCloudMode");
 if(bar)bar.textContent=message;
 if(state){state.textContent=active?"● CLOUD WORKSPACE":"○ LOCAL DEVICE";state.dataset.mode=active?"cloud":"local"}
 const button=$("mapCloudConnect");
 if(button)button.textContent=active?"Cloud: "+(user?.email||"Connected"):"Connect cloud";
 $("mapCloudUploadLocal")?.classList.toggle("hidden",!active||!workspaceOwner);
 if($("homeNewProject"))$("homeNewProject").disabled=active&&!workspaceOwner;
 $("mapCloudSyncNow")?.classList.toggle("hidden",!active);
 $("mapCloudLocalMode")?.classList.add("hidden");
 $("mapCloudReturn")?.classList.toggle("hidden",active||!user);
 $("mapCloudSignOut")?.classList.toggle("hidden",!active);
};
async function ready(){
 if(!window.supabase?.createClient){updateLabel("Cloud connection library unavailable; local data retained.");return false}
 if(!client)client=window.supabase.createClient(supabaseUrl,publishableKey,{auth:{autoRefreshToken:true,persistSession:true,detectSessionInUrl:false}});
 const {data,error}=await client.auth.getUser();
 if(error){updateLabel("Cloud sign-in required. Local backups remain available.");return false}
 user=data?.user||null;return !!user;
}
async function initialize(){
 if(loading)return false;loading=true;
 try{
  if(!await ready()){active=false;updateLabel("Local projects only. Connect cloud to work across phone and computer.");return false}
  active=true;localAuthorized=false;
  localStorage.setItem("uc-map-managed-account","yes");
  updateLabel("Cloud connected. Projects and attachments sync with Supabase.");
  return true;
 }finally{loading=false}
}
async function connect(){
 if(!await initialize()){
  if(!window.UCCloud?.connect){alert("Login service unavailable. Refresh this page and try again.");return false}
  await window.UCCloud.connect();
  if(!await initialize())return false;
 }
 await window.UCMapCloud.refreshScreen();
 return true;
}
function localAll(){
 return new Promise((resolve,reject)=>{
  const req=db.transaction("projects").objectStore("projects").getAll();
  req.onsuccess=()=>resolve(req.result||[]);req.onerror=()=>reject(req.error);
 });
}
function localGet(id){
 return new Promise((resolve,reject)=>{
  const req=db.transaction("projects").objectStore("projects").get(id);
  req.onsuccess=()=>resolve(req.result||null);req.onerror=()=>reject(req.error);
 });
}
function localPut(p){
 return new Promise((resolve,reject)=>{
  const req=db.transaction("projects","readwrite").objectStore("projects").put(p);
  req.onsuccess=resolve;req.onerror=()=>reject(req.error);
 });
}
function localDelete(id){
 return new Promise((resolve,reject)=>{
  const req=db.transaction("projects","readwrite").objectStore("projects").delete(id);
  req.onsuccess=resolve;req.onerror=()=>reject(req.error);
 });
}
function dataBytes(dataUrl){
 const match=/^data:([^;,]+)?(;base64)?,([\s\S]*)$/.exec(dataUrl);
 if(!match)throw Error("Invalid attachment content");
 const mime=match[1]||"application/octet-stream";
 const bytes=match[2]?Uint8Array.from(atob(match[3]),ch=>ch.charCodeAt(0)):new TextEncoder().encode(decodeURIComponent(match[3]));
 return {bytes,mime};
}
function extension(mime){
 const common={"image/jpeg":"jpg","image/png":"png","image/webp":"webp","application/pdf":"pdf","video/mp4":"mp4","video/quicktime":"mov","video/webm":"webm","text/plain":"txt","application/zip":"zip"};
 return common[mime]||"bin";
}
async function fileReference(value,projectId){
 if(mediaCache.has(value))return mediaCache.get(value);
 const {bytes,mime}=dataBytes(value);
 if(bytes.byteLength>50*1024*1024)throw Error("File exceeds 50 MB cloud limit");
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),n=>n.toString(16).padStart(2,"0")).join("");
 const ownerId=owners.get(projectId)||user.id;
 const path=ownerId+"/"+projectId+"/"+hash+"."+extension(mime);
 const {error}=await client.storage.from(bucket).upload(path,new Blob([bytes],{type:mime}),{contentType:mime,upsert:false});
 if(error&&!/already exists|duplicate|409|conflict/i.test(String(error.message||"")+" "+String(error.statusCode||"")))throw Error("Attachment upload failed: "+error.message);
 mediaCache.set(value,{_uc_media:path});return {_uc_media:path};
}
async function remoteDocument(p){
 const value=JSON.parse(JSON.stringify(p));
 delete value.__cloudVersion;delete value.__cloudOnly;delete value.__localOnly;delete value.__cloudPending;
 const traverse=async(node)=>{
  if(typeof node==="string"&&/^data:[^,]+,/.test(node))return fileReference(node,p.id);
  if(Array.isArray(node))return Promise.all(node.map(traverse));
  if(node&&typeof node==="object"){
   if(node._uc_media)return node;
   for(const key of Object.keys(node))node[key]=await traverse(node[key]);
  }
  return node;
 };
 return traverse(value);
}
function toDataUri(blob){
 return new Promise((resolve,reject)=>{
  const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=()=>reject(Error("Unable to read downloaded attachment"));
  r.readAsDataURL(blob);
 });
}
async function hydrate(data){
 const visit=async(node)=>{
  if(Array.isArray(node))return Promise.all(node.map(visit));
  if(node&&typeof node==="object"){
   if(typeof node._uc_media==="string"){
    const path=node._uc_media;
    if(mediaCache.has(path))return mediaCache.get(path);
    const {data:file,error}=await client.storage.from(bucket).download(path);
    if(error)throw Error("Cannot download project photograph or file: "+error.message);
    const uri=await toDataUri(file);
    mediaCache.set(path,uri);mediaCache.set(uri,{_uc_media:path});
    return uri;
   }
   for(const key of Object.keys(node))node[key]=await visit(node[key]);
  }
  return node;
 };
 return visit(data);
}
async function refreshWorkspaceOwner(){
 if(!active||!user){workspaceOwner=false;return}
 const {data,error}=await client.from('map_workspace_owners').select('user_id').eq('user_id',user.id).maybeSingle();
 if(error)throw Error('Cannot verify workspace rights: '+error.message);
 workspaceOwner=!!data;
}
async function refreshRoles(){
 if(!active||!user)return;
 const {data,error}=await client.from('map_project_members').select('project_id,role').eq('user_id',user.id);
 if(error)throw Error('Cannot check project role: '+error.message);
 roles.clear();for(const m of data||[])roles.set(m.project_id,m.role);
}
function role(projectId){if(!active)return 'local';if(owners.get(projectId)===user?.id)return 'owner';return roles.get(projectId)||'none'}
function canAdmin(projectId){return ['owner','admin'].includes(role(projectId))}
async function allProjects(){
 if(!active){if(localStorage.getItem("uc-map-managed-account")==="yes"&&!localAuthorized)return [];return localAll()}
 await refreshWorkspaceOwner();
 await refreshRoles();
 updateLabel('Cloud connected · project-specific access enabled');
 const {data,error}=await client.from("map_projects").select("id,owner_id,title,client,site,service,project_status,plan_count,task_count,version,updated_at").order("updated_at",{ascending:false}).limit(500);
 if(error)throw Error("Unable to list shared projects: "+error.message);
 if(workspaceOwner&&!importingLocal){
   importingLocal=true;
   try{
    const existing=new Set((data||[]).map(row=>row.id));
    const local=await localAll().catch(()=>[]);
    const candidates=local.filter(p=>p?.id&&!existing.has(p.id)&&!Number.isInteger(p.__cloudVersion)&&
      (p.plans?.length||p.image||p.tasks?.length||p.client?.trim()||p.site?.trim()||(p.title?.trim()&&p.title!=='Untitled project'))
      &&!p.__localOnly);
    let imported=0,errors=[];
    for(const p of candidates){
     try{
      if(!Array.isArray(p.plans))p.plans=[];
      if(!p.plans.length&&(p.image||p.tasks?.length||p.marks?.length)){
       p.plans.push({id:crypto.randomUUID(),name:'Original site image',image:p.image||'',tasks:p.tasks||[],marks:p.marks||[],folderId:null});
      }
      await put(p);imported++;
     }catch(e){errors.push((p.title||p.id)+': '+e.message)}
    }
    if(imported){
     updateLabel(imported+' existing device project(s) uploaded automatically ✓');
     const reloaded=await client.from("map_projects").select("id,owner_id,title,client,site,service,project_status,plan_count,task_count,version,updated_at").order("updated_at",{ascending:false}).limit(500);
     if(reloaded.error)throw Error(reloaded.error.message);
     data.splice(0,data.length,...reloaded.data);
    }
    if(errors.length){updateLabel('Some local projects still need recovery: '+errors[0]);console.warn('Local project migration not completed',errors)}
   }finally{importingLocal=false}
 }
 return (data||[]).map(row=>{
  versions.set(row.id,row.version);owners.set(row.id,row.owner_id);
  return{id:row.id,title:row.title,client:row.client,site:row.site,service:row.service,projectStatus:row.project_status,
   plans:[],tasks:[],marks:[],cloudPlanCount:row.plan_count,cloudTaskCount:row.task_count,__cloudOnly:true,
   updated:Date.parse(row.updated_at)||0,created:0};
 });
}
async function open(id){
 if(!active)return null;
 const backup=await localGet(id).catch(()=>null);
 const {data,error}=await client.from("map_projects").select("doc,version,owner_id").eq("id",id).single();
 if(error&&backup?.__cloudPending){
  updateLabel("Cloud unreachable — unsynced work is preserved locally. Reconnect before switching devices.");
  return backup;
 }
 if(backup?.__cloudPending&&data){
  if(Number(backup.__cloudVersion)===Number(data.version)){
   // An interrupted save can be resumed only if no other device changed this project.
   try{await put(backup);updateLabel("Recovered on-device changes uploaded to cloud ✓")}
   catch(e){updateLabel("Unsynced device work is safe locally: "+e.message);return backup}
   const newer=await client.from("map_projects").select("doc,version,owner_id").eq("id",id).single();
   if(!newer.error&&newer.data){data.doc=newer.data.doc;data.version=newer.data.version}
  }else{
   updateLabel("This device has unsynced edits but the cloud project changed elsewhere. Export your local backup before reconciling.");
   return backup;
  }
 }
 if(data?.owner_id)owners.set(id,data.owner_id);
 if(error)throw Error("Unable to open shared project: "+error.message);
 const document=await hydrate(data.doc);
 if(!document?.id||!Array.isArray(document.plans))throw Error("Shared project has invalid structure");
 document.__cloudVersion=data.version;
 versions.set(id,data.version);
 try{await localPut(document)}catch(error){updateLabel("Cloud project loaded. Device backup unavailable: "+error.message)}
 return document;
}
async function putImpl(p){
 if(!active)return localPut(p);
 // Mark the browser backup as pending until cloud acknowledges this exact version.
 p.__cloudPending=true;
 try{await localPut(p)}catch(error){updateLabel("Device backup unavailable; saving to cloud: "+error.message)}
 try{
  const original=Number.isInteger(p.__cloudVersion)?p.__cloudVersion:(versions.get(p.id)||0);
  const doc=await remoteDocument(p);
  const restricted=role(p.id)==='user';
  if(role(p.id)==='none'&&owners.has(p.id))throw Error('Your access to this project has been removed.');
  const {data,error}=restricted
   ?await client.rpc('member_save_map_project',{p_id:p.id,p_expected_version:original,p_doc:doc})
   :await client.rpc('save_map_project',{
    p_id:p.id,p_expected_version:original,p_doc:doc,
    p_title:p.title||'Untitled project',p_client:p.client||'',p_site:p.site||'',
    p_service:p.service||'',p_status:p.projectStatus||'current',
    p_plan_count:p.plans?.length||0,p_task_count:(p.plans||[]).reduce((sum,x)=>sum+(x.tasks?.length||0),0)
   });
  if(error)throw Error("Cloud save failed: "+error.message);
  if(data===-1||data===null)throw Error("SAVE CONFLICT: this project changed on another device. Your edits are preserved locally. Export a backup, then reload the project before continuing.");
  versions.set(p.id,Number(data));
  if(!owners.has(p.id)&&workspaceOwner)owners.set(p.id,user.id);
  p.__cloudVersion=Number(data);
  p.__cloudPending=false;
  try{await localPut(p)}catch(error){/* Cloud save succeeded; local device storage may be full. */}
  updateLabel("Cloud saved ✓  "+new Date().toLocaleTimeString("en-AU",{hour:"2-digit",minute:"2-digit"}));
  return data;
 }catch(err){
  updateLabel("Cloud sync failed — local safety copy retained. "+err.message,"error");
  throw err;
 }
}
async function put(p){
 const id=p.id;
 const old=writes.get(id)||Promise.resolve();
 const next=old.catch(()=>{}).then(()=>putImpl(p));
 writes.set(id,next);
 try{return await next}finally{if(writes.get(id)===next)writes.delete(id)}
}
async function remove(id){
 if(!active)return localDelete(id);
 if(!canAdmin(id))throw Error('Only a project Admin can delete this project');
 const {error}=await client.from("map_projects").delete().eq("id",id);
 if(error)throw Error("Cloud deletion failed: "+error.message);
 versions.delete(id);
 // Deliberately keep the local backup to avoid accidental permanent loss.
}
async function ensureProject(id){
 if(!active)throw Error("Connect to cloud first.");
 const {data,error}=await client.from('map_projects').select('id').eq('id',id).maybeSingle();
 if(error)throw Error('Could not verify shared project: '+error.message);
 if(data)return true;
 if(!workspaceOwner)throw Error('This project is not yet in the cloud. Ask the URBANCARE owner to upload it.');
 const current=(typeof project!=='undefined'&&project?.id===id)?project:await localGet(id);
 if(!current)throw Error('Cannot find this project on this device.');
 if(typeof collect==='function'&&typeof project!=='undefined'&&project?.id===id)collect();
 if(!Array.isArray(current.plans))current.plans=[];
 if(!current.plans.length&&(current.image||current.tasks?.length||current.marks?.length))
   current.plans.push({id:crypto.randomUUID(),name:'Original site image',image:current.image||'',tasks:current.tasks||[],marks:current.marks||[],folderId:null});
 await put(current);
 owners.set(id,user.id);
 updateLabel('Project published to cloud ✓');
 return true;
}
async function uploadLocal(){
 if(!active){alert("Connect cloud first.");return}
 const local=await localAll();
 const {data,error}=await client.from("map_projects").select("id,version").limit(500);
 if(error)throw Error("Cannot verify existing cloud projects: "+error.message);
 const cloud=new Set((data||[]).map(x=>x.id));
 if(!workspaceOwner)throw Error('Only the URBANCARE workspace owner can upload new projects');
 const eligible=local.filter(p=>p?.id&&(Array.isArray(p.plans)||p.image||Array.isArray(p.tasks))&&!cloud.has(p.id));
 if(!eligible.length){alert("No unuploaded local projects found on this device.");return}
 if(!confirm("Upload "+eligible.length+" local project(s) to the secure cloud workspace? This keeps all local backups. Existing cloud projects will not be replaced."))return;
 const button=$("mapCloudUploadLocal");if(button)button.disabled=true;
 let done=0;const failed=[];
 try{
  for(const p of eligible){
   updateLabel("Uploading project "+(done+1)+"/"+eligible.length+": "+(p.title||"Untitled"));
   versions.delete(p.id);
   if(typeof migratePlans==="function")migratePlans(p);
   try{await put(p);done++}catch(e){failed.push((p.title||p.id)+": "+e.message)}
  }
  if(done)await window.UCMapCloud.refreshScreen();
  alert(done+" project(s) uploaded to cloud."+ (failed.length?"\nNot uploaded:\n"+failed.join("\n"):"")+"\nLocal backups were not deleted.");
 }finally{if(button)button.disabled=false}
}
async function refreshScreen(){
 if(!active)return;
 if(typeof project!=="undefined"&&project&&!document.getElementById("projectWorkspace").classList.contains("hidden")){
  // Leave open edits intact; refresh listing and check revisions after returning to Projects.
  updateLabel("Cloud connected. Return to Projects to refresh the shared list.");
  return;
 }
 await reloadProjects();
 updateLabel("Cloud connected · shared projects up to date");
}
async function syncNow(){
 if(!active)throw Error("Connect cloud first");
 if(typeof project!=="undefined"&&project&&!document.getElementById("projectWorkspace").classList.contains("hidden")){
  await save();updateLabel("Latest project changes saved to cloud ✓");
 }else await refreshScreen();
}
async function checkRemote(){
 if(!active||typeof project==="undefined"||!project||document.getElementById("projectWorkspace").classList.contains("hidden")||writes.has(project.id))return;
 const {data,error}=await client.from("map_projects").select("version").eq("id",project.id).maybeSingle();
 if(error||!data)return;
 if(Number(data.version)!==Number(project.__cloudVersion)){
  const work=window.UCMapWork;
  if(work?.isDirty?.()||document.body.classList.contains('task-modal-open')){
   updateLabel("New changes from another device. Finish your edits and reopen the project; don't overwrite until reconciled.");
   return;
  }
  if(work?.reloadCurrent){await work.reloadCurrent();updateLabel("Latest changes loaded from your other device ✓")}
  else updateLabel("Another device updated this project. Return to Projects and reopen it.");
 }
}
async function localMode(){
 if(!workspaceOwner)throw Error('Only the URBANCARE owner can access device backup mode.');
 if(active&&typeof project!=="undefined"&&project){try{await save()}catch(error){/* Offline: pending local backup is retained; let user switch to it. */}}
 active=false;localAuthorized=true;
 project=null;
 await reloadProjects();
 showHome();
 updateLabel("LOCAL BACKUP MODE. Changes here do not appear on other devices.");
}
async function signOut(){
 if(!client)return;
 await client.auth.signOut();
 try{await window.UCCloud?.signOut?.()}catch(e){/* Project sign-out has already revoked its own session. */}
 active=false;workspaceOwner=false;localAuthorized=false;user=null;
 roles.clear();owners.clear();versions.clear();
 project=null;
 await reloadProjects();showHome();
 updateLabel("Signed out. Sign in again to access cloud projects.");
}
async function cloudMode(){
 if(!active&&typeof project!=="undefined"&&project&&!document.getElementById("projectWorkspace").classList.contains("hidden"))await save();
 if(!await initialize())return connect();
 project=null;await reloadProjects();showHome();
}
function setup(){
 $("mapCloudConnect")?.addEventListener("click",async()=>{
  try{
   if(active){if(confirm("Cloud is already connected. Refresh the shared project list?"))await cloudMode();}
   else await connect();
  }catch(error){alert("Cloud connection failed: "+error.message)}
 });
 $("mapCloudUploadLocal")?.addEventListener("click",()=>uploadLocal().catch(e=>alert("Upload failed: "+e.message)));
 $("mapCloudLocalMode")?.addEventListener("click",()=>localMode().catch(e=>alert(e.message)));
 $("mapCloudSignOut")?.addEventListener("click",()=>{if(confirm("Sign out of URBANCARE Map & Tasks on this device?"))signOut().catch(e=>alert(e.message))});
 $("mapCloudSyncNow")?.addEventListener("click",()=>syncNow().catch(e=>alert("Cloud sync failed: "+e.message)));
 document.addEventListener("visibilitychange",()=>{if(!document.hidden){checkRemote().catch(()=>{});if(active&&document.getElementById("projectWorkspace")?.classList.contains("hidden"))refreshScreen().catch(()=>{})}});
 window.addEventListener("online",()=>{if(active){checkRemote().catch(()=>{});if(document.getElementById("projectWorkspace")?.classList.contains("hidden"))refreshScreen().catch(()=>{})}});
 window.setInterval(()=>{if(active&&!document.hidden){if(document.getElementById("projectWorkspace")?.classList.contains("hidden"))refreshScreen().catch(()=>{});else checkRemote().catch(()=>{})}},45000);
 $("mapCloudReturn")?.addEventListener("click",()=>cloudMode().catch(e=>alert(e.message)));
}
async function changeOwnPassword(newPassword){
 if(!active||!client)throw Error('Sign in before changing your password');
 if(typeof newPassword!=='string'||newPassword.length<12)throw Error('Use a password at least 12 characters long');
 const {error}=await client.auth.updateUser({password:newPassword});
 if(error)throw Error(error.message);
 return true;
}
async function callUserAdmin(payload){
 if(!active||!client)throw Error('Connect to the cloud workspace');
 const {data,error}=await client.functions.invoke('map-project-users',{body:payload});
 if(error){let message=error.message;try{const info=await error.context?.json?.();message=info?.error||message}catch(e){}throw Error(message)}
 if(data?.error)throw Error(data.error);
 return data;
}
window.UCMapCloud={initialize,connect,isActive:()=>active,allProjects,open,put,remove,uploadLocal,ensureProject,refreshScreen,localMode,cloudMode,syncNow,setup,role,canAdmin,canCreate:()=>!active||workspaceOwner,getVersion:id=>versions.get(id),changeOwnPassword,signOut,callUserAdmin};
})();