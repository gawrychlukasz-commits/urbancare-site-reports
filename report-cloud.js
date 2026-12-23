/* Shared owner-only URBANCARE site-report archive for Reports and Map & Tasks.
   PDF objects remain in private Storage; never expose privileged keys. */
(function(){
"use strict";
const URL="https://ysztlxvekbnqoikkvuii.supabase.co";
const KEY="sb_publishable_HJyktcNs6Cil-rzOckfBAQ_HxrsV_Ji";
let client=null,user=null,ready=null;
const status=(message)=>{for(const el of document.querySelectorAll("[data-cloud-status]"))el.textContent=message};
function init(){
 if(ready)return ready;
 ready=(async()=>{
  if(!window.supabase?.createClient){status("Cloud connection unavailable");return null}
  client=window.supabase.createClient(URL,KEY,{auth:{autoRefreshToken:true,persistSession:true,detectSessionInUrl:false}});
  const {data}=await client.auth.getUser();user=data?.user||null;
  client.auth.onAuthStateChange((event,session)=>{user=session?.user||null;status(user?"Cloud connected · "+(user.email||"Owner"):"Cloud archive not connected");void renderArchive()});
  status(user?"Cloud connected · "+(user.email||"Owner"):"Cloud archive not connected");
  queueMicrotask(()=>void renderArchive());return client;
 })().catch(error=>{status("Cloud unavailable: "+error.message);return null});
 return ready;
}
async function connect(){
 await init();if(!client)return alert("Supabase could not load. Check your connection and refresh.");
 if(user){if(confirm("Cloud is connected as "+user.email+". Sign out?"))await client.auth.signOut();return}
 return new Promise(resolve=>{
  let dialog=document.getElementById("ucCloudLogin");
  if(!dialog){
   dialog=document.createElement("div");dialog.id="ucCloudLogin";dialog.setAttribute("role","dialog");dialog.setAttribute("aria-modal","true");dialog.setAttribute("aria-label","Connect URBANCARE private report archive");
   dialog.style.cssText="position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.65);display:flex;align-items:center;justify-content:center;padding:20px";
   const form=document.createElement("form");form.id="ucCloudLoginForm";form.style.cssText="background:#fff;color:#151515;width:min(100%,410px);border-radius:12px;padding:27px;display:grid;gap:13px;box-shadow:0 16px 80px #0005";
   form.innerHTML='<h2 style="margin:0;font-size:22px">Connect report archive</h2><p style="margin:0;font-size:13px;color:#666">Use your URBANCARE owner login to securely publish reports to Reports and BPL.</p><label style="font-size:12px">Email<input name="email" type="email" required autocomplete="username" style="display:block;width:100%;padding:11px;margin-top:4px;border:1px solid #bbb;border-radius:5px"></label><label style="font-size:12px">Password<input name="password" type="password" required autocomplete="current-password" style="display:block;width:100%;padding:11px;margin-top:4px;border:1px solid #bbb;border-radius:5px"></label><p id="ucCloudLoginError" role="alert" style="color:#a22;min-height:18px;margin:0;font-size:12px"></p><div style="display:flex;gap:9px"><button type="submit" style="background:#111;color:#fff;border:1px solid #111;padding:11px 16px;border-radius:6px;cursor:pointer">Sign in</button><button type="button" id="ucCloudCancel" style="background:#fff;color:#111;border:1px solid #999;padding:11px 16px;border-radius:6px;cursor:pointer">Cancel</button></div>';
   dialog.append(form);document.body.append(dialog);
  }
  const form=dialog.querySelector("form"),error=dialog.querySelector("#ucCloudLoginError"),cancel=dialog.querySelector("#ucCloudCancel");
  dialog.style.display="flex";error.textContent="";form.elements.password.value="";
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
 const pdfPath=user.id+"/"+identifier+".pdf";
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
  owner_id:user.id,client_id:clientId,source:details.source==="map_tasks"?"map_tasks":"reports",
  source_report_id:String(details.sourceReportId||identifier),
  report_number:String(details.reportNumber||"").slice(0,120),
  project_id:String(details.projectId||"").slice(0,120)||null,
  client_name:String(details.clientName||"").slice(0,240),site_address:String(details.site||"").slice(0,400),
  service_type:String(details.service||"").slice(0,160),title:String(details.title||"Site report").slice(0,240),
  report_status:details.status==="draft"?"draft":"final",
  report_date:/^\d{4}-\d{2}-\d{2}$/.test(details.date||"")?details.date:new Date().toISOString().slice(0,10),
  task_count:Math.max(0,Number(details.taskCount)||0),
  metadata:{generatedFrom:details.source==="map_tasks"?"map_tasks":"site_reports",taskNumbers:Array.isArray(details.taskNumbers)?details.taskNumbers.slice(0,2000):[]},
  pdf_path:pdfPath,updated_at:new Date().toISOString()
 };
 const {error}=await client.from("site_reports").insert(input);
 if(error){await client.storage.from("site-report-pdfs").remove([pdfPath]);throw new Error("Archive registration failed: "+error.message)}
 void renderArchive();
 return{saved:true,pdfPath,id:identifier};
}
async function listReports(){
 await init();if(!client||!user)return[];
 const {data,error}=await client.from("site_reports").select("id,source,report_number,title,client_name,site_address,service_type,report_status,report_date,task_count,pdf_path,created_at").order("created_at",{ascending:false}).limit(250);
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
 if(!user){const p=document.createElement("p");p.className="muted";p.textContent="Connect the owner account to see reports saved securely from Reports and Map & Tasks.";root.append(p);return}
 try{
  const records=await listReports();
  if(!records.length){root.textContent="No cloud reports yet. Generate a PDF while connected to add it here.";return}
  for(const item of records){
   const row=document.createElement("div");row.className="uc-cloud-row";
   const label=document.createElement("div");const name=document.createElement("strong");name.textContent=item.title||item.report_number||"Site report";
   const meta=document.createElement("small");meta.textContent=[item.client_name,item.report_date,item.source==="map_tasks"?"Map & Tasks":"Site Reports",item.report_status].filter(Boolean).join(" · ");
   label.append(name,meta);const btn=document.createElement("button");btn.type="button";btn.textContent="View PDF";btn.onclick=()=>openPdf(item.pdf_path).catch(e=>alert("Unable to open report: "+e.message));
   row.append(label,btn);root.append(row);
  }
 }catch(e){root.textContent="Unable to load cloud reports: "+e.message}
}
window.UCCloud={init,connect,isConnected,archivePdf,listReports,openPdf,renderArchive};
document.addEventListener("DOMContentLoaded",()=>void init());
})();