/* Shared owner-only URBANCARE site-report archive for Reports and Map & Tasks.
   PDF objects remain in private Storage; never expose privileged keys. */
(function(){
"use strict";
const URL="https://ysztlxvekbnqoikkvuii.supabase.co";
const KEY="sb_publishable_HJyktcNs6Cil-rzOckfBAQ_HxrsV_Ji";
let client=null,user=null,ready=null,checkingLegacyUser=null;
const status=(message)=>{for(const el of document.querySelectorAll("[data-cloud-status]"))el.textContent=message};
// The original Reports app is not part of the client portal.
// Check actual project membership; never redirect the owner or other project team members.
async function redirectClientOnlyAccount(){
 if(!client||!user||!document.getElementById("connectReportCloud")||document.getElementById("mapLoginGate"))return false;
 const accountId=user.id;
 if(checkingLegacyUser===accountId)return false;
 checkingLegacyUser=accountId;
 try{
  const [owner,members,owned]=await Promise.all([
   client.from("map_workspace_owners").select("user_id").eq("user_id",accountId).maybeSingle(),
   client.from("map_project_members").select("project_id,role").eq("user_id",accountId),
   client.from("map_projects").select("id").eq("owner_id",accountId).limit(1)
  ]);
  if(owner.error||members.error||owned.error||user?.id!==accountId)return false;
  const roles=(members.data||[]).map(m=>m.role);
  const isClientOnly=roles.includes("client")&&!roles.some(role=>role==="admin"||role==="user")&&!owner.data&&!(owned.data||[]).length;
  if(isClientOnly){window.location.replace("./map-tasks.html");return true}
  return false;
 }catch(e){console.warn("Could not verify Reports navigation rights");return false}
 finally{if(checkingLegacyUser===accountId)checkingLegacyUser=null}
}
function init(){
 if(ready)return ready;
 ready=(async()=>{
  if(!window.supabase?.createClient){status("Website connection unavailable");return null}
  client=window.supabase.createClient(URL,KEY,{auth:{autoRefreshToken:true,persistSession:true,detectSessionInUrl:false}});
  const {data}=await client.auth.getUser();user=data?.user||null;
  client.auth.onAuthStateChange((event,session)=>{user=session?.user||null;status(user?"Cloud connected · "+(user.email||"Owner"):"Cloud archive not connected");if(event==="SIGNED_IN"||event==="INITIAL_SESSION")setTimeout(()=>void redirectClientOnlyAccount(),0);void renderArchive()});
  status(user?"Cloud connected · "+(user.email||"Owner"):"Cloud archive not connected");
  if(await redirectClientOnlyAccount())return client;
  queueMicrotask(()=>void renderArchive());return client;
 })().catch(error=>{status("Website unavailable: "+error.message);return null}).then(result=>{if(!result)ready=null;return result});
 return ready;
}
async function connect(options={}){
 await init();if(!client)return alert("Supabase could not load. Check your connection and refresh.");
 if(user){if(options?.map)return true;if(confirm("Cloud is connected as "+user.email+". Sign out?"))await client.auth.signOut();return}
 return new Promise(resolve=>{
  let dialog=document.getElementById("ucCloudLogin");
  if(!dialog){
   dialog=document.createElement("div");dialog.id="ucCloudLogin";dialog.setAttribute("role","dialog");dialog.setAttribute("aria-modal","true");dialog.setAttribute("aria-label","Connect URBANCARE private report archive");
   dialog.style.cssText="position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.65);display:flex;align-items:center;justify-content:center;padding:20px";
   const form=document.createElement("form");form.id="ucCloudLoginForm";form.style.cssText="background:#fff;color:#151515;width:min(100%,410px);border-radius:12px;padding:27px;display:grid;gap:13px;box-shadow:0 16px 80px #0005";
   form.innerHTML='<h2 style="margin:0;font-size:22px">Connect report archive</h2><p style="margin:0;font-size:13px;color:#666">Use your assigned URBANCARE email and password. Access is limited to projects you own or have been assigned.</p><label style="font-size:12px">Email<input name="email" type="email" required autocomplete="username" style="display:block;width:100%;padding:11px;margin-top:4px;border:1px solid #bbb;border-radius:5px"></label><label style="font-size:12px">Password<input name="password" type="password" required autocomplete="current-password" style="display:block;width:100%;padding:11px;margin-top:4px;border:1px solid #bbb;border-radius:5px"></label><a href="./reset-password.html" style="font-size:14px;color:#151515;text-decoration:underline;align-self:flex-start">Forgot password?</a><p id="ucCloudLoginError" role="alert" style="color:#a22;min-height:18px;margin:0;font-size:12px"></p><div style="display:flex;gap:9px"><button type="submit" style="background:#111;color:#fff;border:1px solid #111;padding:11px 16px;border-radius:6px;cursor:pointer">Sign in</button><button type="button" id="ucCloudCancel" style="background:#fff;color:#111;border:1px solid #999;padding:11px 16px;border-radius:6px;cursor:pointer">Cancel</button></div>';
   dialog.append(form);document.body.append(dialog);
  }
  const form=dialog.querySelector("form"),error=dialog.querySelector("#ucCloudLoginError"),cancel=dialog.querySelector("#ucCloudCancel");
  dialog.style.display="flex";error.textContent="";form.elements.password.value="";if(options?.map){dialog.setAttribute("aria-label","Sign in to URBANCARE Map & Tasks");form.querySelector("h2").textContent="Sign in to Map & Tasks"}
  function close(){dialog.style.display="none";form.onsubmit=null;cancel.onclick=null;resolve(!!user)}
  cancel.onclick=close;
  form.onsubmit=async e=>{
   e.preventDefault();const btn=form.querySelector('[type="submit"]');btn.disabled=true;error.textContent="Signing in…";
   try{
    const {data,error:authError}=await client.auth.signInWithPassword({email:form.elements.email.value.trim(),password:form.elements.password.value});
    if(authError)throw authError;user=data.user;status("Cloud connected · "+(user.email||"Owner"));void renderArchive();close();
   }catch(err){error.textContent=err.message||"Login failed"}finally{btn.disabled=false}
  };
  form.elements.email.focus();
 });
}
function isConnected(){return!!(client&&user)}
async function archivePdf(blob,details){
 await init();if(!client||!user)return{saved:false,reason:"Connect the private cloud archive to sync PDF reports to BPL."};
 if(!(blob instanceof Blob)||blob.type!=="application/pdf")return{saved:false,reason:"No PDF document was generated."};
 if(blob.size>50*1024*1024)return{saved:false,reason:"PDF exceeds the 50 MB archive limit."};
 const identifier=crypto.randomUUID();
 let reportOwner=user.id;
 const mapProject=details.source==="map_tasks"&&/^[a-f0-9-]{36}$/i.test(details.projectId||"");
 if(mapProject){
  const {data:p,error:e}=await client.from("map_projects").select("owner_id").eq("id",details.projectId).single();
  if(e||!p?.owner_id)throw Error("Cannot identify the project owner for this report.");
  reportOwner=p.owner_id;
 }
 const pdfPath=mapProject?reportOwner+"/"+details.projectId+"/"+identifier+".pdf":reportOwner+"/"+identifier+".pdf";
 const {error:uploadError}=await client.storage.from("site-report-pdfs").upload(pdfPath,blob,{contentType:"application/pdf",upsert:false});
 if(uploadError)throw new Error("PDF upload failed: "+uploadError.message);
 // Link to a BPL client only when exactly one existing client name matches.
 // Never invent a client or attach a report to an ambiguous record.
 let clientId=null;
 const name=String(details.clientName||"").trim().toLocaleLowerCase("en-AU");
 if(name){
  const {data:clients,error:clientError}=await client.from("clients").select("id,business_name,trading_name").limit(1000);
  if(!clientError){
   const matches=(clients||[]).filter(c=>[c.business_name,c.trading_name].some(n=>String(n||"").trim().toLocaleLowerCase("en-AU")===name));
   if(matches.length===1)clientId=matches[0].id;
  }
 }
 const input={
  owner_id:reportOwner,client_id:clientId,source:details.source==="map_tasks"?"map_tasks":"reports",
  source_report_id:String(details.sourceReportId||identifier),
  report_number:String(details.reportNumber||"").slice(0,120),
  project_id:String(details.projectId||"").slice(0,120)||null,
  client_name:String(details.clientName||"").slice(0,240),site_address:String(details.site||"").slice(0,400),
  service_type:String(details.service||"").slice(0,160),title:String(details.title||"Site report").slice(0,240),
  report_status:details.status==="draft"?"draft":"final",
  report_date:/^\d{4}-\d{2}-\d{2}$/.test(details.date||"")?details.date:new Date().toISOString().slice(0,10),
  task_count:Math.max(0,Number(details.taskCount)||0),
  metadata:{generatedFrom:details.source==="map_tasks"?"map_tasks":"site_reports",projectName:String(details.projectName||"").slice(0,240),taskNumbers:Array.isArray(details.taskNumbers)?details.taskNumbers.slice(0,2000):[]},
  pdf_path:pdfPath,updated_at:new Date().toISOString()
 };
 const {error}=await client.from("site_reports").insert(input);
 if(error){await client.storage.from("site-report-pdfs").remove([pdfPath]);throw new Error("Archive registration failed: "+error.message)}
 void renderArchive();
 return{saved:true,pdfPath,id:identifier};
}
async function listReports(){
 await init();if(!client||!user)return[];
 const {data,error}=await client.from("site_reports").select("id,source,report_number,title,project_id,client_name,site_address,service_type,report_status,report_date,task_count,pdf_path,created_at,metadata").order("created_at",{ascending:false}).limit(250);
 if(error)throw error;return data||[];
}
async function openPdf(path){
 await init();if(!client||!user)return connect();
 const {data,error}=await client.storage.from("site-report-pdfs").createSignedUrl(path,90);
 if(error)throw error;
 window.open(data.signedUrl,"_blank","noopener,noreferrer");
}
async function renderArchive(){
 const root=document.getElementById("cloudReportList");if(!root)return;
 root.replaceChildren();
 if(!user){const p=document.createElement("p");p.className="muted";p.textContent="Connect the owner account to view saved reports.";root.append(p);return}
 try{
  const records=await listReports();
  const toolbar=document.createElement("div");toolbar.className="uc-archive-toolbar";
  const search=document.createElement("input");search.type="search";search.placeholder="Search project, client, venue, service, report number…";search.setAttribute("aria-label","Search saved cloud reports");
  const source=document.createElement("select");source.setAttribute("aria-label","Report source");
  for(const [value,label] of [["","All reports"],["map_tasks","Map & Tasks"],["reports","Site Reports"]])source.add(new Option(label,value));
  const count=document.createElement("span");count.className="uc-archive-count";
  toolbar.append(search,source,count);
  const listing=document.createElement("div");listing.className="uc-archive-list";
  root.append(toolbar,listing);
  function display(){
   listing.replaceChildren();
   const term=search.value.trim().toLocaleLowerCase("en-AU");
   const visible=records.filter(item=>{
    if(source.value&&source.value!==item.source)return false;
    const content=[item.metadata?.projectName,item.title,item.client_name,item.site_address,item.service_type,item.report_number,item.project_id,(item.metadata?.taskNumbers||[]).join(" ")].join(" ").toLocaleLowerCase("en-AU");
    return !term||content.includes(term);
   });
   count.textContent=visible.length+" report"+(visible.length===1?"":"s");
   if(!visible.length){const empty=document.createElement("p");empty.className="muted";empty.style.padding="14px 0";empty.textContent=records.length?"No reports match your search.":"No cloud reports yet. Publish a PDF from Reports or Map & Tasks to add one.";listing.append(empty);return}
   for(const item of visible){
    const row=document.createElement("article");row.className="uc-cloud-report";
    const main=document.createElement("div");main.className="uc-cloud-report-main";
    const head=document.createElement("div");head.className="uc-cloud-report-head";
    const title=document.createElement("strong");title.textContent=item.metadata?.projectName||item.client_name||item.title||"Site report";
    const status=document.createElement("span");status.className="uc-report-pill";status.textContent=item.report_status==="final"?"Final":"Draft";
    head.append(title,status);
    const subtitle=document.createElement("p");subtitle.className="uc-cloud-report-subtitle";subtitle.textContent=item.title||"Site report";
    main.append(head,subtitle);
    const fields=document.createElement("dl");fields.className="uc-report-details";
    const values=[
     ["Client / venue",item.client_name],
     ["Site / address",item.site_address],
     ["Service",item.service_type],
     ["Report number",item.report_number],
     ["Report date",item.report_date],
     ["Source",item.source==="map_tasks"?"Map & Tasks":"Site Reports"],
     ["Tasks included",item.task_count>0?String(item.task_count):""]
    ];
    for(const [label,value] of values){if(!value)continue;const cell=document.createElement("div");const dt=document.createElement("dt");dt.textContent=label;const dd=document.createElement("dd");dd.textContent=value;cell.append(dt,dd);fields.append(cell)}
    main.append(fields);
    const actions=document.createElement("div");actions.className="uc-report-buttons";
    const btn=document.createElement("button");btn.type="button";btn.textContent="View PDF";btn.onclick=()=>openPdf(item.pdf_path).catch(e=>alert("Unable to open report: "+e.message));
    const download=document.createElement("button");download.type="button";download.textContent="↓ Download";download.onclick=()=>downloadArchivePdf(item).catch(e=>alert("Unable to download PDF: "+e.message));
    actions.append(btn,download);row.append(main,actions);listing.append(row);
   }
  }
  search.addEventListener("input",display);source.addEventListener("change",display);display();
 }catch(e){root.textContent="Unable to load cloud reports: "+e.message}
}
async function downloadArchivePdf(item){
 await init();if(!client||!user)throw Error("Sign in first");
 const {data,error}=await client.storage.from("site-report-pdfs").download(item.pdf_path);
 if(error)throw error;
 const url=URL.createObjectURL(data),link=document.createElement("a");
 link.href=url;link.download=String(item.report_number||item.title||"URBANCARE_Report").replace(/[^a-z0-9_-]/gi,"_")+".pdf";document.body.append(link);link.click();link.remove();
 setTimeout(()=>URL.revokeObjectURL(url),15000);
}
async function signOut(){if(client){await client.auth.signOut();user=null;status("Cloud archive signed out");await renderArchive()}}
window.UCCloud={init,connect,isConnected,archivePdf,listReports,openPdf,renderArchive,signOut};
document.addEventListener("DOMContentLoaded",()=>void init());
})();