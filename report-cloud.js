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
 const email=prompt("Sign in to the URBANCARE private report archive.\nEnter your owner account email:");if(!email)return;
 const password=prompt("Enter the password for your URBANCARE Supabase owner account:");if(password===null)return;
 const {data,error}=await client.auth.signInWithPassword({email:email.trim(),password});
 if(error){alert("Cloud sign-in failed: "+error.message);return}
 user=data.user;
 status("Cloud connected · "+(user.email||"Owner"));await renderArchive();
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
 const input={
  owner_id:user.id,source:details.source==="map_tasks"?"map_tasks":"reports",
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