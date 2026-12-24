/* URBANCARE owner-only background photos; independent of project and plan saves. */
(function(){
"use strict";
const $=id=>document.getElementById(id);
const api=()=>window.UCMapCloud;
const keyFor=projectId=>projectId?"project:"+projectId:"banner";
const validKey=key=>key==="banner"||/^project:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key||"");
const validImage=data=>typeof data==="string"&&data.length<=700000&&/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(data);
let accountId=null,epoch=0,revision=0,refreshTask=null,currentProject=null,dialog=null,dialogSequence=0;
let metadata=new Map(),cache=new Map(),pending=new Map();
const observer=typeof IntersectionObserver==="function"?new IntersectionObserver(entries=>{
 for(const e of entries)if(e.isIntersecting){observer.unobserve(e.target);void applyElement(e.target,true)}
},{rootMargin:"200px"}):null;
function imageStyle(el,data){
 if(!el)return;
 if(validImage(data)){el.style.setProperty("--uc-brand-image",'url("'+data+'")');el.classList.add("has-brand-image")}
 else{el.style.removeProperty("--uc-brand-image");el.classList.remove("has-brand-image")}
}
function closeDialog(force=false){
 if(dialog?.saving&&!force)return;
 dialogSequence++;dialog=null;$("brandImageDialog")?.classList.add("hidden");
 if($("brandImagePreview")){$("brandImagePreview").removeAttribute("src");$("brandImagePreview").hidden=true}
 if($("brandImageInput"))$("brandImageInput").value="";
}
function reset(){
 epoch++;revision++;accountId=null;refreshTask=null;currentProject=null;
 metadata.clear();cache.clear();pending.clear();observer?.disconnect();
 for(const el of document.querySelectorAll("[data-brand-image-key]"))imageStyle(el,null);
 const top=$("mapBrandHeader");if(top){top.dataset.brandImageKey="banner";top.classList.remove("client-project-header")}
 const title=document.querySelector("#projectWorkspace>.headerline");if(title)delete title.dataset.brandImageKey;
 for(const button of document.querySelectorAll(".brand-cover-edit"))button.remove();
 $("editBrandBanner")?.classList.add("hidden");$("editProjectCover")?.classList.add("hidden");
 closeDialog(true);
}
function syncAccount(){
 const id=api()?.isActive?.()?api()?.identity?.()?.id:null;
 if(!id){if(accountId)reset();return null}
 if(accountId!==id){reset();accountId=id}
 return id;
}
function updateControls(){
 $("editBrandBanner")?.classList.toggle("hidden",!api()?.canEditBrandImage?.());
 $("editProjectCover")?.classList.toggle("hidden",!currentProject||!api()?.canEditBrandImage?.(currentProject.id));
}
async function loadImage(key){
 const meta=metadata.get(key);
 if(!meta||!validKey(key))return null;
 const hit=cache.get(key);if(hit?.version===meta.updated_at)return hit.data;
 if(pending.has(key))return pending.get(key);
 const started=epoch,version=meta.updated_at;
 const request=(async()=>{
  try{
   const row=await api().getBrandImage(key);
   if(started!==epoch||metadata.get(key)?.updated_at!==version)return null;
   if(row&&validImage(row.image_data)){cache.set(key,{version:row.updated_at,data:row.image_data});return row.image_data}
   return null;
  }catch(e){return null}
 })();
 pending.set(key,request);
 try{return await request}finally{if(pending.get(key)===request)pending.delete(key)}
}
async function applyElement(el,visible=false){
 if(!el||!syncAccount()){imageStyle(el,null);return}
 const key=el.dataset.brandImageKey;if(!validKey(key)){imageStyle(el,null);return}
 const meta=metadata.get(key),hit=cache.get(key);
 if(!meta){imageStyle(el,null);return}
 if(hit?.version===meta.updated_at){imageStyle(el,hit.data);return}
 if(el.classList.contains("project-card")&&!visible&&observer){observer.observe(el);return}
 const start=epoch,data=await loadImage(key);
 if(start===epoch&&el.isConnected&&el.dataset.brandImageKey===key&&data)imageStyle(el,data);
}
// The shared top banner belongs to the Projects list. For an assigned client
// the active project's cover takes its place; the owner's layout is unchanged.
function setHeaderKey(el,key){
 if(!el)return;
 if(el.dataset.brandImageKey!==key)imageStyle(el,null);
 if(key)el.dataset.brandImageKey=key;else delete el.dataset.brandImageKey;
}
function reconcileHeaderKeys(){
 const client=!!currentProject&&api()?.role?.(currentProject.id)==="client";
 const top=$("mapBrandHeader"),title=document.querySelector("#projectWorkspace>.headerline");
 top?.classList.toggle("client-project-header",client);
 setHeaderKey(top,client?keyFor(currentProject.id):"banner");
 setHeaderKey(title,currentProject&&!client?keyFor(currentProject.id):null);
}
function applyHeaders(){
 reconcileHeaderKeys();
 for(const el of [$("mapBrandHeader"),document.querySelector("#projectWorkspace>.headerline")]){
  if(el?.dataset.brandImageKey)void applyElement(el);
 }
 updateControls();
}
function applyAll(){
 reconcileHeaderKeys();
 updateControls();
 for(const el of document.querySelectorAll("[data-brand-image-key]")){
  void applyElement(el);
  if(el.classList.contains("project-card")){
   const button=el.querySelector(".brand-cover-edit");
   if(button)button.textContent=metadata.has(el.dataset.brandImageKey)?"Edit cover photo":"Add cover photo";
  }
 }
}
async function refresh(){
 if(!syncAccount())return;
 updateControls();
 if(refreshTask)return refreshTask;
 const started=epoch,rev=revision;
 const task=(async()=>{
  try{
   const rows=await api().listBrandImages();
   if(started!==epoch||rev!==revision)return;
   const next=new Map(rows.filter(row=>validKey(row.image_key)).map(row=>[row.image_key,row]));
   for(const [key,entry] of cache)if(next.get(key)?.updated_at!==entry.version)cache.delete(key);
   metadata=next;applyAll();
  }catch(e){/* Decorative images must not prevent a project opening. */}
 })();
 refreshTask=task;
 try{await task}finally{if(refreshTask===task)refreshTask=null}
}
function decorateCard(card,p){
 if(!card||!p?.id)return;
 card.dataset.brandImageKey=keyFor(p.id);void applyElement(card);
 if(api()?.canEditBrandImage?.(p.id)){
  const edit=document.createElement("button");edit.type="button";edit.className="btn outline brand-cover-edit";
  edit.textContent=metadata.has(keyFor(p.id))?"Edit cover photo":"Add cover photo";
  edit.setAttribute("aria-label","Edit cover photo for "+(p.title||"project"));
  edit.onclick=e=>{e.stopPropagation();void openEditor(p.id,p.title||"Project")};
  card.append(edit);
 }
}
function decorateProject(p){
 if(!p?.id||!syncAccount())return;
 currentProject={id:p.id,title:p.title||"Project"};
 applyHeaders();
}
function decorateHome(){
 if(!syncAccount())return;
 currentProject=null;
 applyHeaders();
}
function showPreview(data){
 const img=$("brandImagePreview"),empty=$("brandImageEmpty");
 if(validImage(data)){img.src=data;img.hidden=false;empty.hidden=true}
 else{img.removeAttribute("src");img.hidden=true;empty.hidden=false}
}
function status(message){$("brandImageStatus").textContent=message||""}
function editingControls(){
 if(!dialog)return;
 $("brandImageInput").disabled=dialog.loading||dialog.saving;
 $("brandImageSave").disabled=dialog.loading||dialog.saving||!dialog.draft;
 $("brandImageRemove").classList.toggle("hidden",!dialog.existing);
 $("brandImageRemove").disabled=dialog.loading||dialog.saving;
 $("brandImageCancel").disabled=dialog.saving;
}
async function openEditor(projectId,title){
 if(!syncAccount()||!api()?.canEditBrandImage?.(projectId))return;
 const token=++dialogSequence;
 dialog={token,projectId:projectId||null,key:keyFor(projectId),existing:null,draft:null,loading:true,saving:false};
 const panel=$("brandImageDialog");panel.dataset.kind=projectId?"cover":"banner";
 $("brandImageHeading").textContent=projectId?"Project cover photo":"Workspace header photo";
 $("brandImageDescription").textContent=projectId?"Background for "+title+". Appears on the Projects card, in your project title area and in your client’s top header.":"Background behind the URBANCARE logo at the top of Maps & Tasks.";
 $("brandImageInput").value="";showPreview(null);status("Loading current photo…");panel.classList.remove("hidden");editingControls();
 try{
  const row=await api().getBrandImage(dialog.key);
  if(dialog?.token!==token)return;
  dialog.existing=validImage(row?.image_data)?row.image_data:null;
  showPreview(dialog.existing);status("");
 }catch(e){if(dialog?.token===token)status("Could not load the current photo. "+e.message)}
 finally{if(dialog?.token===token){dialog.loading=false;editingControls()}}
}
async function compressedPhoto(file,banner){
 if(!file||!["image/jpeg","image/png","image/webp"].includes(file.type))throw Error("Choose a JPG, PNG or WebP image.");
 if(file.size>25*1024*1024)throw Error("Choose a photo smaller than 25 MB.");
 const url=URL.createObjectURL(file),img=new Image();
 try{
  await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=()=>reject(Error("Could not open this image."));img.src=url});
  if(!img.naturalWidth||!img.naturalHeight||img.naturalWidth*img.naturalHeight>80000000)throw Error("This image is too large. Choose a smaller photo.");
  const canvas=document.createElement("canvas"),ctx=canvas.getContext("2d");
  if(!ctx)throw Error("Image processing is unavailable in this browser.");
  let max=banner?1900:1600;
  for(let attempt=0;attempt<5;attempt++){
   const scale=Math.min(1,max/Math.max(img.naturalWidth,img.naturalHeight));
   canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));
   canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
   ctx.fillStyle="#ffffff";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);
   for(const quality of [.84,.72,.60,.48]){
    const data=canvas.toDataURL("image/jpeg",quality);
    if(validImage(data))return data;
   }
   max=Math.floor(max*.78);
  }
  throw Error("The photo could not be reduced to the required size.");
 }finally{URL.revokeObjectURL(url)}
}
async function choosePhoto(event){
 if(!dialog||dialog.saving)return;
 const file=event.target.files?.[0];if(!file)return;
 const token=dialog.token;dialog.loading=true;dialog.draft=null;status("Preparing photo…");editingControls();
 try{
  const data=await compressedPhoto(file,!dialog.projectId);
  if(dialog?.token!==token)return;
  dialog.draft=data;showPreview(data);status("Ready to save.");
 }catch(e){if(dialog?.token===token){showPreview(dialog.existing);status(e.message)}}
 finally{if(dialog?.token===token){dialog.loading=false;editingControls()}}
}
async function savePhoto(event){
 event.preventDefault();
 if(!dialog?.draft||dialog.saving||!api()?.canEditBrandImage?.(dialog.projectId))return;
 const d=dialog;d.saving=true;editingControls();status("Saving photo…");
 try{
  const row=await api().putBrandImage(d.projectId,d.draft);
  if(dialog?.token!==d.token)return;
  revision++;metadata.set(d.key,row);cache.set(d.key,{version:row.updated_at,data:d.draft});applyAll();
  for(const card of document.querySelectorAll(".project-card[data-brand-image-key]"))if(card.dataset.brandImageKey===d.key){const b=card.querySelector(".brand-cover-edit");if(b)b.textContent="Edit cover photo"}
  closeDialog(true);
 }catch(e){if(dialog?.token===d.token){status(e.message);d.saving=false;editingControls()}}
}
async function removePhoto(){
 if(!dialog?.existing||dialog.saving||!api()?.canEditBrandImage?.(dialog.projectId))return;
 if(!confirm("Remove this background photo?"))return;
 const d=dialog;d.saving=true;editingControls();status("Removing photo…");
 try{
  await api().deleteBrandImage(d.projectId);
  if(dialog?.token!==d.token)return;
  revision++;metadata.delete(d.key);cache.delete(d.key);applyAll();
  for(const card of document.querySelectorAll(".project-card[data-brand-image-key]"))if(card.dataset.brandImageKey===d.key){const b=card.querySelector(".brand-cover-edit");if(b)b.textContent="Add cover photo"}
  closeDialog(true);
 }catch(e){if(dialog?.token===d.token){status(e.message);d.saving=false;editingControls()}}
}
function setup(){
 $("editBrandBanner")?.addEventListener("click",()=>void openEditor(null,"URBANCARE"));
 $("editProjectCover")?.addEventListener("click",()=>{if(currentProject)void openEditor(currentProject.id,currentProject.title)});
 $("brandImageCancel")?.addEventListener("click",()=>closeDialog());
 $("brandImageInput")?.addEventListener("change",choosePhoto);
 $("brandImageForm")?.addEventListener("submit",savePhoto);
 $("brandImageRemove")?.addEventListener("click",removePhoto);
 document.addEventListener("keydown",event=>{if(event.key==="Escape"&&dialog)closeDialog()});
 window.addEventListener("focus",()=>void refresh());
 window.setInterval(()=>{if(!document.hidden&&api()?.isActive?.())void refresh()},30000);
}
window.UCMapBranding={refresh,reset,decorateCard,decorateProject,decorateHome,beginCards:()=>observer?.disconnect()};
document.addEventListener("DOMContentLoaded",setup,{once:true});
})();
