/* URBANCARE Map & Tasks — live shared project storage.
   Authenticated Supabase, optimistic concurrency, private image/file bucket.
   IndexedDB is retained only as an emergency recovery journal. Online projects are authoritative.
*/
(function(){
"use strict";
const supabaseUrl="https://ysztlxvekbnqoikkvuii.supabase.co";
const publishableKey="sb_publishable_HJyktcNs6Cil-rzOckfBAQ_HxrsV_Ji";
const bucket="map-project-files";
let client=null,user=null,active=false,loading=false,workspaceOwner=false,importingLocal=false,recoveryScanned=false,checking=false,refreshing=false,needsRetry=false,authListenerAttached=false,accessReloading=false;const conflicts=new Set(),contentKnown=new Map();
const versions=new Map(),mediaCache=new Map(),writes=new Map(),roles=new Map(),owners=new Map(),notifyLast=new Map(),notifying=new Set();
const $=id=>document.getElementById(id);
const clean=v=>String(v??"").trim();
const hasContent=p=>!!(p&&((clean(p.title)&&clean(p.title).toLowerCase()!=="untitled project")||[p.client,p.site,p.projectCode,p.projectNotes,p.image].some(v=>clean(v))||["plans","tasks","marks","folders","assets","forms"].some(k=>Array.isArray(p[k])&&p[k].length)));
const summaryEmpty=r=>!r.plan_count&&!r.task_count&&!clean(r.client)&&!clean(r.site)&&(!clean(r.title)||clean(r.title).toLowerCase()==="untitled project");
const allowedBackup=p=>!!(p&&!p.__recovery&&(!p.__accountId?workspaceOwner:p.__accountId===user?.id));
const updateLabel=(message,level="normal")=>{
 const status=$("mapCloudStatus");if(status){status.textContent=message;status.dataset.state=level}
 const email=$("mapAccountEmail");if(email){email.textContent=active?user?.email||"Signed in":"";email.classList.toggle("hidden",!active)}
 $("mapCloudSignOut")?.classList.toggle("hidden",!active);
 updateReportsNavigation();
 for(const id of ["homeNewProject","newProject","importProject"])if($(id))$(id).disabled=!active||!workspaceOwner;
};
function showGate(title,hint,signIn=false){
 window.UCMapBranding?.reset();
 document.body.classList.add("map-auth-locked");
 $("projectHome")?.classList.add("hidden");$("projectWorkspace")?.classList.add("hidden");
 $("mapLoginGate")?.classList.remove("hidden");$("mapLoginTitle").textContent=title;$("mapLoginHint").textContent=hint;
 $("mapCloudConnect")?.classList.toggle("hidden",!signIn);$("mapForgotPassword")?.classList.toggle("hidden",!signIn);$("mapRetry")?.classList.toggle("hidden",signIn);
}
function unlock(){document.body.classList.remove("map-auth-locked");$("mapLoginGate")?.classList.add("hidden");showHome()}
function requireSession(){if(!active||!client||!user||accessReloading)throw Error("Sign in to access your projects.")}
// Auth storage is shared across tabs. Never leave one account's project visible
// after the underlying Supabase session switches to another account or is revoked.
function lockAndReload(message){
 if(accessReloading)return;
 accessReloading=true;active=false;workspaceOwner=false;user=null;
 roles.clear();owners.clear();versions.clear();mediaCache.clear();contentKnown.clear();conflicts.clear();notifyLast.clear();
 clearTimeout(saveTimer);saveTimer=null;project=null;
 for(const id of ["taskModal","projectReportBuilder","createProjectDialog","peopleAddDialog","peopleCredentials","peopleOwnPasswordDialog","clientRequestDialog"])$(id)?.classList.add("hidden");
 updateLabel(message,"error");showGate("Access changed",message);
 setTimeout(()=>window.location.reload(),0);
}
function attachAuthListener(){
 if(authListenerAttached)return;
 authListenerAttached=true;
 client.auth.onAuthStateChange((_event,session)=>{
  if(active&&user&&session?.user?.id!==user.id)lockAndReload("Your sign-in has changed. Reloading your authorised projects.");
 });
}
async function ready(){
 if(!client)client=await window.UCCloud?.init?.();
 if(!client)throw Error("Website sign-in service unavailable");
 attachAuthListener();
 const {data:session,error:sessionError}=await client.auth.getSession();
 if(sessionError)throw Error(sessionError.message);
 if(!session?.session)return false;
 const {data,error}=await client.auth.getUser();
 if(error)throw Error(error.message);
 user=data?.user||null;return !!user;
}
async function initialize(){
 if(loading)return false;loading=true;
 try{
  updateLabel("Loading projects…");showGate("Loading projects…","Opening your projects.");
  if(!await ready()){active=false;workspaceOwner=false;user=null;updateLabel("");showGate("Sign in","Use your URBANCARE account on your phone or computer.",true);needsRetry=false;return false}
  active=true;needsRetry=false;
  await reloadProjects();unlock();updateLabel("Up to date","saved");queueMicrotask(()=>void recoverDeviceProjects());
  if(typeof openRequestedLink==="function")queueMicrotask(()=>void openRequestedLink());return true;
 }catch(error){active=false;needsRetry=true;updateLabel(error.message,"error");showGate("Unable to load projects",error.message+" — the website will retry automatically.");return false}
 finally{loading=false}
}
async function connect(){
 if(active)return true;
 if(!window.UCCloud?.connect)return alert("Sign-in service unavailable. Refresh and try again.");
 await window.UCCloud.connect({map:true});
 return initialize();
}
function localAll(){
 return new Promise((resolve,reject)=>{
  if(!db)return resolve([]);const req=db.transaction("projects").objectStore("projects").getAll();
  req.onsuccess=()=>resolve(req.result||[]);req.onerror=()=>reject(req.error);
 });
}
function localGet(id){
 return new Promise((resolve,reject)=>{
  if(!db)return resolve(null);const req=db.transaction("projects").objectStore("projects").get(id);
  req.onsuccess=()=>resolve(req.result||null);req.onerror=()=>reject(req.error);
 });
}
function localPut(p){
 return new Promise((resolve,reject)=>{
  if(!db)return reject(Error("Device recovery storage unavailable"));
  const tx=db.transaction("projects","readwrite"),timer=setTimeout(()=>{try{tx.abort()}catch(e){}reject(Error("Device recovery storage timed out"))},4000);
  const finish=(error)=>{clearTimeout(timer);error?reject(error):resolve()};
  tx.oncomplete=()=>finish();tx.onerror=()=>finish(tx.error||Error("Recovery failed"));tx.onabort=()=>finish(tx.error||Error("Recovery interrupted"));
  tx.objectStore("projects").put({...p,__accountId:user?.id});
 });
}
async function preserveRecovery(p,reason){
 requireSession();const copy=JSON.parse(JSON.stringify(p));
 await localPut({id:"recovery:"+user.id+":"+p.id,__recovery:true,__localOnly:true,originalProject:copy,reason,updated:Date.now()});
 await recoveryButton();
}
async function recoveryButton(){
 const records=await localAll().catch(()=>[]);
 $("mapRecoveryExport")?.classList.toggle("hidden",!active||!records.some(p=>p.__recovery&&p.__accountId===user?.id));
}
async function exportRecovery(){
 const records=(await localAll()).filter(p=>p.__recovery&&p.__accountId===user?.id).map(p=>p.originalProject);
 if(!records.length)return alert("No recovery copies are available.");
 const payload=records.length===1?{urbancareTrialVersion:1,project:records[0]}:{urbancareRecoveryVersion:1,projects:records};
 const url=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:"application/json"}));
 const a=document.createElement("a");a.href=url;a.download="URBANCARE_Recovery_"+new Date().toISOString().slice(0,10)+".json";a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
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
 const cacheKey=projectId+':'+value;if(mediaCache.has(cacheKey))return mediaCache.get(cacheKey);
 const {bytes,mime}=dataBytes(value);
 if(bytes.byteLength>50*1024*1024)throw Error("File exceeds 50 MB cloud limit");
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),n=>n.toString(16).padStart(2,"0")).join("");
 const ownerId=owners.get(projectId)||user.id;
 const path=ownerId+"/"+projectId+"/"+hash+"."+extension(mime);
 const {error}=await client.storage.from(bucket).upload(path,new Blob([bytes],{type:mime}),{contentType:mime,upsert:false});
 if(error&&!/already exists|duplicate|409|conflict/i.test(String(error.message||"")+" "+String(error.statusCode||"")))throw Error("Attachment upload failed: "+error.message);
 mediaCache.set(cacheKey,{_uc_media:path});return {_uc_media:path};
}
async function remoteValue(value,projectId){
 const traverse=async(node)=>{
  if(typeof node==="string"&&/^data:[^,]+,/.test(node))return fileReference(node,projectId);
  if(Array.isArray(node))return Promise.all(node.map(traverse));
  if(node&&typeof node==="object"){
   if(node._uc_media)return node;
   for(const key of Object.keys(node))node[key]=await traverse(node[key]);
  }
  return node;
 };
 return traverse(JSON.parse(JSON.stringify(value)));
}
async function remoteDocument(p){
 const value=JSON.parse(JSON.stringify(p));
 for(const key of ["__cloudVersion","__cloudOnly","__localOnly","__cloudPending","__cloudDirty","__accountId","__recovery"])delete value[key];
 if(value.plans?.length){value.image="";value.tasks=[];value.marks=[]}
 return remoteValue(value,p.id);
}
// A restricted member may change tasks, not the underlying drawing, settings or
// old activity. Keep the exact server representation (including legacy inline
// images) for immutable data and upload only new task/activity attachments.
async function restrictedDocument(p,base,access,accountId){
 const value=JSON.parse(JSON.stringify(base));
 if(!Array.isArray(value.plans)||!Array.isArray(p.plans)||value.plans.length!==p.plans.length)throw Error("The plan structure has changed. Reopen the project before saving.");
 for(let i=0;i<value.plans.length;i++){
  const stored=value.plans[i],draft=p.plans[i];
  if(!stored.id||stored.id!==draft.id)throw Error("The plan structure has changed. Reopen the project before saving.");
  const before=stored.tasks||[],after=draft.tasks||[];
  if(!Array.isArray(before)||!Array.isArray(after)||after.length<before.length)throw Error("Existing tasks cannot be removed.");
  const merged=[];
  for(let j=0;j<after.length;j++){
   const next=after[j];
   if(j>=before.length){merged.push(await remoteValue(next,p.id));continue}
   const old=before[j];
   if(!next||old.id!==next.id)throw Error("Existing tasks cannot be removed or reordered.");
   const task=JSON.parse(JSON.stringify(old)),oldActivity=old.activity||[],newActivity=next.activity||[];
   if(!Array.isArray(oldActivity)||!Array.isArray(newActivity)||newActivity.length<oldActivity.length||oldActivity.some((entry,k)=>entry.id!==newActivity[k]?.id))throw Error("Previous task activity cannot be removed or reordered.");
   if(access==="client"&&old.status==="new_request"&&old.requesterId===accountId){task.x=next.x;task.y=next.y;}
   if(newActivity.length>oldActivity.length)task.activity=[...oldActivity,...await remoteValue(newActivity.slice(oldActivity.length),p.id)];
   merged.push(task);
  }
  stored.tasks=merged;
 }
 return value;
}
function toDataUri(blob){
 return new Promise((resolve,reject)=>{
  const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=()=>reject(Error("Unable to read downloaded attachment"));
  r.readAsDataURL(blob);
 });
}
async function hydrate(data,projectId){
 const visit=async(node)=>{
  if(Array.isArray(node))return Promise.all(node.map(visit));
  if(node&&typeof node==="object"){
   if(typeof node._uc_media==="string"){
    const path=node._uc_media;
    if(mediaCache.has(path))return mediaCache.get(path);
    const {data:file,error}=await client.storage.from(bucket).download(path);
    if(error)throw Error("Cannot download project photograph or file: "+error.message);
    const uri=await toDataUri(file);
    mediaCache.set(path,uri);if(path.split('/')[1]===projectId)mediaCache.set(projectId+':'+uri,{_uc_media:path});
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
function role(projectId){if(!active)return 'none';if(owners.get(projectId)===user?.id)return 'owner';return roles.get(projectId)||'none'}
function canAdmin(projectId){return ['owner','admin'].includes(role(projectId))}
// Only a verified team account can navigate to the legacy report builder.
// A client project stays restricted even for an account with a different role elsewhere.
function canViewClassicReports(){
 if(!active||!user)return false;
 if(inProject()&&role(project.id)==='client')return false;
 return workspaceOwner||[...roles.values()].some(r=>r==='admin'||r==='user')||[...owners.values()].some(id=>id===user.id);
}
function updateReportsNavigation(){
 const allowed=canViewClassicReports();
 document.body.classList.toggle('uc-reports-restricted',!allowed);
 $("backToReports")?.classList.toggle("hidden",!allowed);
}
function identity(){return user?{id:user.id,email:String(user.email||"").toLowerCase()}:null}
// Branding is deliberately separate from the project document and editable by the workspace owner only.
function canEditBrandImage(projectId=null){return !!(active&&workspaceOwner&&(!projectId||role(projectId)==='owner'))}
function brandImageKey(projectId){return projectId?"project:"+projectId:"banner"}
async function listBrandImages(){
 requireSession();
 const {data,error}=await client.from("map_brand_images").select("image_key,project_id,updated_at");
 if(error)throw Error(error.message);return data||[];
}
async function getBrandImage(key){
 requireSession();
 const {data,error}=await client.from("map_brand_images").select("image_key,image_data,updated_at").eq("image_key",key).maybeSingle();
 if(error)throw Error(error.message);return data||null;
}
async function putBrandImage(projectId,image){
 requireSession();if(!canEditBrandImage(projectId))throw Error("Only the workspace owner can change background photos.");
 if(typeof image!=="string"||image.length>700000||!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(image))throw Error("Invalid background photo.");
 const row={image_key:brandImageKey(projectId),project_id:projectId||null,image_data:image,updated_at:new Date().toISOString()};
 const {data,error}=await client.from("map_brand_images").upsert(row,{onConflict:"image_key"}).select("image_key,project_id,updated_at").single();
 if(error)throw Error(error.message);return data;
}
async function deleteBrandImage(projectId){
 requireSession();if(!canEditBrandImage(projectId))throw Error("Only the workspace owner can remove background photos.");
 const key=brandImageKey(projectId);
 const {data,error}=await client.from("map_brand_images").delete().eq("image_key",key).select("image_key").maybeSingle();
 if(error)throw Error(error.message);if(!data)throw Error("Photo was not removed. Refresh and check your access.");
 return key;
}
async function listRows(){
 const {data,error}=await client.from("map_projects").select("id,owner_id,title,client,site,service,project_status,plan_count,task_count,version,updated_at,created_at,favorite:doc->>favorite").order("updated_at",{ascending:false}).limit(500);
 if(error)throw Error("Unable to load projects: "+error.message);
 return (data||[]).filter(r=>r.owner_id===user?.id||roles.has(r.id));
}
function remember(rows){for(const r of rows){versions.set(r.id,r.version);owners.set(r.id,r.owner_id);if(!summaryEmpty(r))contentKnown.set(r.id,true)}}
async function rowFor(id){
 const {data,error}=await client.from("map_projects").select("doc,version,owner_id").eq("id",id).single();
 if(error)throw Error("Unable to open project: "+error.message);
 if(!data?.doc||data.doc.id!==id)throw Error("Invalid project record");
 if(data.owner_id!==user?.id&&!roles.has(id))throw Error("This project is not available to the signed-in account.");
 owners.set(id,data.owner_id);versions.set(id,data.version);contentKnown.set(id,hasContent(data.doc));return data;
}
function normalize(p){if(typeof migratePlans==="function")migratePlans(p);else p.plans=p.plans||[];return p}
async function recoverOne(backup,row){
 if(!allowedBackup(backup)||!hasContent(backup)||backup.__localOnly&&!backup.__cloudPending)return false;
 if(row.owner_id===user.id&&!hasContent(row.doc)){
  const copy=normalize(JSON.parse(JSON.stringify(backup)));copy.__cloudVersion=row.version;await put(copy);return true;
 }
 if(backup.__cloudPending){
  if(Number(backup.__cloudVersion)===Number(row.version)){const copy=normalize(JSON.parse(JSON.stringify(backup)));await put(copy);return true}
  // Preserve, but never replay, changes based on an outdated version.
  await preserveRecovery(backup,"Newer online version; device draft retained");
 }
 return false;
}
function summaryRows(rows){return rows.map(row=>({id:row.id,title:row.title,client:row.client,site:row.site,service:row.service,projectStatus:row.project_status,plans:[],tasks:[],marks:[],cloudPlanCount:row.plan_count,cloudTaskCount:row.task_count,__cloudOnly:true,favorite:row.favorite===true||row.favorite==='true',updated:Date.parse(row.updated_at)||0,created:Date.parse(row.created_at)||0}))}
async function allProjects(){
 requireSession();await refreshWorkspaceOwner();await refreshRoles();
 const rows=await listRows();remember(rows);void window.UCMapBranding?.refresh();return summaryRows(rows);
}
// Recovery is independent of the online project list. It runs only at home and never blocks sign-in.
async function recoverDeviceProjects(){
 if(!active||!db||recoveryScanned||importingLocal||writes.size||inProject())return;
 importingLocal=true;let changed=false,failed=false;const account=user.id;
 try{
  const rows=await listRows();remember(rows);
  const existing=new Map(rows.map(r=>[r.id,r])),local=await localAll();
  for(const p of local){
   if(!active||user?.id!==account||inProject()){failed=true;break}
   if(!allowedBackup(p)||!hasContent(p)||p.__localOnly&&!p.__cloudPending)continue;
   const meta=existing.get(p.id);
   try{
    if(meta&&(p.__cloudPending||workspaceOwner&&meta.owner_id===account&&summaryEmpty(meta))){
     const row=await rowFor(p.id);const recovered=await recoverOne(p,row);changed=changed||recovered;
     if(!recovered&&p.__cloudPending&&Number(p.__cloudVersion)!==Number(row.version)){
      const latest=await hydrate(row.doc,p.id);latest.__cloudVersion=row.version;latest.__cloudPending=false;await localPut(latest);
     }
    }else if(!meta&&workspaceOwner&&!Number.isInteger(p.__cloudVersion)&&!p.__localOnly){
     const copy=normalize(JSON.parse(JSON.stringify(p)));copy.__cloudVersion=0;await put(copy);changed=true;
    }else if(!meta&&workspaceOwner&&p.__cloudPending){
     await preserveRecovery(p,"Unsubmitted project; original online record unavailable");
    }else if(meta&&workspaceOwner&&meta.owner_id===account&&Number(p.updated)>Date.parse(meta.updated_at)+1000&&Number(p.__cloudVersion)!==Number(meta.version)){
     // Do not replace an existing online project with a newer-looking legacy device copy.
     await preserveRecovery(p,"Older device version with later local changes");
    }
   }catch(error){failed=true;console.warn("Recovery deferred",error.message)}
  }
  recoveryScanned=!failed;
  if(changed&&!inProject())await refreshScreen();
  await recoveryButton();
 }catch(error){console.warn("Recovery scan deferred",error.message);recoveryScanned=false}
 finally{importingLocal=false}
}
function recoveryReady(){if(active){void recoveryButton();void recoverDeviceProjects()}}
async function open(id){
 requireSession();await refreshRoles();let row=await rowFor(id);
 const backup=await Promise.race([localGet(id).catch(()=>null),new Promise(resolve=>setTimeout(()=>resolve(null),1500))]);
 const restored=await recoverOne(backup,row);if(restored)row=await rowFor(id);
 const document=normalize(await hydrate(row.doc,id));
 if(!document?.id||!Array.isArray(document.plans))throw Error("Invalid project structure");
 // Don't replace the only intact copy with an empty online document.
 if(allowedBackup(backup)&&hasContent(backup)&&!restored&&(!hasContent(document)||Number(backup.updated)>Number(document.updated||0)+1000&&Number(backup.__cloudVersion)!==Number(row.version)))await preserveRecovery(backup,"Intact device copy retained").catch(e=>console.warn(e.message));
 document.__cloudVersion=row.version;document.__cloudPending=false;versions.set(id,row.version);contentKnown.set(id,hasContent(document));conflicts.delete(id);
 $("mapConflictReload")?.classList.add("hidden");await localPut(document).catch(()=>{});void notifyRequests(id);void client.rpc("record_map_project_view",{pid:id}).then(({error})=>{if(error)console.warn("Project opening audit unavailable",error.code)}).catch(()=>{});return document;
}
async function putImpl(p){
 requireSession();
 if(contentKnown.get(p.id)&&!hasContent(p))throw Error("Existing project protected from an empty overwrite.");
 if(!Array.isArray(p.plans))throw Error("Invalid project");

 // Mark the browser backup as pending until cloud acknowledges this exact version.
 p.__cloudPending=true;
 try{await localPut(p)}catch(error){updateLabel("Device backup unavailable; saving to cloud: "+error.message)}
 try{
  const original=Number.isInteger(p.__cloudVersion)?p.__cloudVersion:0;
  const access=role(p.id),restricted=access==='user'||access==='client';
  if(access==='none'&&(owners.has(p.id)||!workspaceOwner))throw Error('Your access to this project has been removed.');
  const base=restricted?await rowFor(p.id):null;
  const stale=restricted&&Number(base.version)!==original;
  const doc=stale?null:restricted?await restrictedDocument(p,base.doc,access,user.id):await remoteDocument(p);
  const {data,error}=stale?{data:-1,error:null}:access==='client'
   ?await saveClientDocument(p.id,original,doc)
   :restricted?await client.rpc('member_save_map_project',{p_id:p.id,p_expected_version:original,p_doc:doc})
   :await client.rpc('save_map_project',{
    p_id:p.id,p_expected_version:original,p_doc:doc,
    p_title:p.title||'Untitled project',p_client:p.client||'',p_site:p.site||'',
    p_service:p.service||'',p_status:p.projectStatus||'current',
    p_plan_count:p.plans?.length||0,p_task_count:(p.plans||[]).reduce((sum,x)=>sum+(x.tasks?.length||0),0)
   });
  if(error)throw Error("Cloud save failed: "+error.message);
  if(data===-1||data===null){
   conflicts.add(p.id);
   try{await preserveRecovery(p,"Concurrent online edit")}catch(e){console.warn("Recovery storage unavailable",e.message)}
   $("mapConflictReload")?.classList.remove("hidden");const err=Error("Another device saved a newer version. Export your draft or open the latest version.");err.code="VERSION_CONFLICT";throw err;
  }
  versions.set(p.id,Number(data));contentKnown.set(p.id,hasContent(p));conflicts.delete(p.id);
  if(!owners.has(p.id)&&workspaceOwner)owners.set(p.id,user.id);
  p.__cloudVersion=Number(data);
  p.__cloudPending=false;
  try{await localPut(p)}catch(error){/* Cloud save succeeded; local device storage may be full. */}
  updateLabel("Saved","saved");
  return data;
 }catch(err){
  if(!project||project.id!==p.id)recoveryScanned=false;updateLabel("Not saved — "+err.message,"error");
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
 requireSession();
 if(!canAdmin(id))throw Error('Only a project Admin can delete this project');
 const {error}=await client.from("map_projects").delete().eq("id",id);
 if(error)throw Error("Cloud deletion failed: "+error.message);
 versions.delete(id);contentKnown.delete(id);owners.delete(id);const backup=await localGet(id).catch(()=>null);if(backup){backup.__localOnly=true;await localPut(backup).catch(()=>{})}
}
async function ensureProject(id){
 requireSession();const {data,error}=await client.from("map_projects").select("id").eq("id",id).maybeSingle();
 if(error||!data)throw Error("This project is not available online. Return to Projects and reopen it.");return true;
}
function inProject(){return typeof project!=="undefined"&&project&&!$("projectWorkspace")?.classList.contains("hidden")}
async function refreshScreen(){
 if(!active||loading||refreshing||inProject())return;
 refreshing=true;try{await reloadProjects();if(recoveryScanned)updateLabel("Up to date","saved")}catch(e){updateLabel("Unable to refresh projects — retrying automatically","error")}finally{refreshing=false}
}
// Requests are queued transactionally in the database; the browser only asks the
// authenticated notification endpoint to deliver already-saved requests.
async function saveClientDocument(id,expectedVersion,doc){
 const {data,error}=await client.functions.invoke("map-request-notify",{body:{action:"save",projectId:id,expectedVersion,doc}});
 if(error){let message=error.message;try{const info=await error.context?.json?.();message=info?.error||message}catch(e){}return {data:null,error:{message}}}
 if(!data?.ok||!Number.isInteger(data.version))return {data:null,error:{message:data?.error||"Request save was not confirmed"}};
 return {data:data.version,error:null};
}
async function notifyRequests(id,afterSave=false){
 if(!active||!["client","admin","owner"].includes(role(id))||notifying.has(id))return;
 if(Date.now()-(notifyLast.get(id)||0)<(afterSave?1000:60000))return;
 notifyLast.set(id,Date.now());notifying.add(id);
 try{await client.functions.invoke("map-request-notify",{body:{projectId:id}})}
 catch(e){console.warn("Request alert queued for retry")}
 finally{notifying.delete(id)}
}
async function listVerifiedContractors(id){
 requireSession();if(!canAdmin(id))throw Error("Only the project owner or admin can select a referral contractor.");
 const account=user.id;
 const {data,error}=await client.rpc("list_verified_contractors_for_project",{p_project_id:id});
 if(!active||user?.id!==account||!canAdmin(id))throw Error("Project access changed.");
 if(error)throw Error(error.message);
 if(!Array.isArray(data))throw Error("Invalid contractor directory response.");
 return data;
}
async function publishedReports(id){
 requireSession();
 const {data,error}=await client.from("site_reports").select("id,title,report_number,report_date,task_count,pdf_path,created_at").eq("project_id",id).eq("source","map_tasks").eq("report_status","final").not("pdf_path","is",null).order("created_at",{ascending:false}).limit(200);
 if(error)throw Error(error.message);return data||[];
}
async function downloadReport(id,path,filename){
 requireSession();if(typeof path!=="string"||path.split("/")[1]!==id)throw Error("Invalid project report");
 const {data,error}=await client.storage.from("site-report-pdfs").download(path);if(error)throw Error(error.message);
 const url=URL.createObjectURL(data),a=document.createElement("a");a.href=url;a.download=String(filename||"URBANCARE_Report").replace(/[^a-z0-9_-]/gi,"_").slice(0,90)+".pdf";a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
}
async function checkRemote(){
 if(!active||!inProject()||checking||writes.size||document.hidden)return;
 checking=true;
 try{
  const id=project.id,work=window.UCMapWork;
  const {data,error}=await client.from("map_projects").select("version").eq("id",id).maybeSingle();
  if(error){updateLabel("Connection interrupted — retrying automatically","error");return}
  if(!data){lockAndReload("This project is no longer available to your account.");return}
  if(!active||!inProject()||project.id!==id)return;
  void notifyRequests(id);
  if(conflicts.has(id))return;
  if(work?.isDirty?.()){if(!work?.isSaving?.())await work?.retrySave?.().catch(()=>{});return}
  if(!inProject()||project.id!==id||work?.isDirty?.()||work?.isSaving?.())return;
  if(Number(data.version)!==Number(project.__cloudVersion)){
   if(document.body.classList.contains("task-modal-open")){updateLabel("New edits available — close this task to load them");return}
   if(await work?.reloadCurrent?.())updateLabel("Up to date","saved");
  }else updateLabel("Saved","saved");
 }finally{checking=false}
}
async function signOut(){
 if(!client||!active)return;
 if(inProject()){try{await save()}catch(e){if(!confirm("Latest changes are not saved online. Export your project if needed. Sign out anyway?"))return}}
 await window.UCCloud.signOut();active=false;workspaceOwner=false;user=null;recoveryScanned=false;needsRetry=false;
 roles.clear();owners.clear();versions.clear();mediaCache.clear();contentKnown.clear();conflicts.clear();notifyLast.clear();notifying.clear();project=null;
 $("mapRecoveryExport")?.classList.add("hidden");$("mapConflictReload")?.classList.add("hidden");
 for(const id of ["taskModal","projectReportBuilder","createProjectDialog","peopleAddDialog","peopleCredentials","peopleOwnPasswordDialog","clientRequestDialog"])$(id)?.classList.add("hidden");
 document.body.classList.remove("task-modal-open","plan-open","plan-focus","plan-mobile-task-list","mobile-menu-open","uc-client","uc-member-restricted");
 updateLabel("");showGate("Sign in","Use your URBANCARE account to open your projects.",true);
}
async function openLatest(){
 if(!inProject()||!conflicts.has(project.id))return;
 try{await preserveRecovery(project,"Latest conflicting edits");const id=project.id;await window.UCMapWork.discardAndReload(id);conflicts.delete(id);$("mapConflictReload")?.classList.add("hidden");updateLabel("Latest version opened. Recovery copy retained.","saved")}
 catch(e){alert("Could not safely open latest version: "+e.message)}
}
function tick(){
 if(document.hidden||loading)return;
 if(needsRetry){void initialize();return}
 if(!active)return;
 if(inProject())checkRemote().catch(e=>updateLabel(e.message,"error"));else {void refreshScreen();void recoverDeviceProjects()}
}
function setup(){
 $("mapCloudConnect")?.addEventListener("click",()=>connect().catch(e=>alert(e.message)));
 $("mapRetry")?.addEventListener("click",()=>void initialize());
 $("mapCloudSignOut")?.addEventListener("click",()=>{if(confirm("Sign out of URBANCARE Map & Tasks on this device?"))signOut().catch(e=>alert(e.message))});
 $("mapRecoveryExport")?.addEventListener("click",()=>exportRecovery().catch(e=>alert(e.message)));
 $("mapConflictReload")?.addEventListener("click",()=>void openLatest());
 document.addEventListener("visibilitychange",()=>{if(!document.hidden)tick()});
 window.addEventListener("online",tick);window.addEventListener("focus",tick);
 window.addEventListener("offline",()=>updateLabel("Offline — reconnect to save changes","error"));
 window.setInterval(tick,8000);
}
async function changeOwnPassword(newPassword){
 if(!active||!client)throw Error('Sign in before changing your password');
 if(typeof newPassword!=='string'||newPassword.length<12)throw Error('Use a password at least 12 characters long');
 const {error}=await client.auth.updateUser({password:newPassword});
 if(error)throw Error(error.message);
 return true;
}
async function callUserAdmin(payload){
 if(!active||!client)throw Error('Sign in to manage project users');
 const {data,error}=await client.functions.invoke(payload.action==='invite'?'map-project-invite':'map-project-users',{body:payload});
 if(error){let message=error.message;try{const info=await error.context?.json?.();message=info?.error||message}catch(e){}throw Error(message)}
 if(data?.error)throw Error(data.error);
 return data;
}
window.UCMapCloud={initialize,recoveryReady,connect,isActive:()=>active,allProjects,open,put,remove,ensureProject,refreshScreen,setup,role,canAdmin,canViewClassicReports,updateReportsNavigation,identity,canEditBrandImage,listBrandImages,getBrandImage,putBrandImage,deleteBrandImage,publishedReports,downloadReport,listVerifiedContractors,canCreate:()=>active&&workspaceOwner,getVersion:id=>versions.get(id),changeOwnPassword,signOut,callUserAdmin,setStatus:updateLabel,isConflict:id=>conflicts.has(id),preserveRecovery};
})();