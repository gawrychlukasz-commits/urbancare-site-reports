import { createClient } from "npm:@supabase/supabase-js@2.121.0";
const URL=Deno.env.get("SUPABASE_URL")||"",SECRET=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";
const ORIGIN="https://reports.urbancare.au",SENDER="service@urbancare.au";
const cors={"Access-Control-Allow-Origin":ORIGIN,"Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info","Access-Control-Allow-Methods":"POST,OPTIONS","Content-Type":"application/json","Cache-Control":"no-store","Vary":"Origin"};
const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers:cors});
const uuid=v=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

const line=(v,max=240)=>String(v??"").replace(/[\r\n\u0000-\u001f\u007f]+/g," ").replace(/\s+/g," ").trim().slice(0,max);
const escapeHtml=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const singleEmail=v=>typeof v==="string"&&v.length<=254&&/^[A-Za-z0-9.!#$%&'*+/=?^_\x60{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(v.trim())?v.trim():"";
function formatNotification(row,project,member,link){
 const requesterEmail=singleEmail(row.requester_email);
 const memberEmail=singleEmail(member?.email);
 const contactMatches=!!requesterEmail&&!!memberEmail&&requesterEmail.toLowerCase()===memberEmail.toLowerCase()&&member?.role==="client";
 const requesterName=contactMatches?line(member.full_name):"";
 const client=line(project.client,100)||requesterName||line(row.project_title,100)||"Client";
 const title=line(row.task_title,150)||"Maintenance request";
 const number=line(row.task_number,20);
 const projectName=line(row.project_title)||line(project.title)||"Project";
 const site=line(project.site);
 const plan=line(row.plan_name)||"Plan";
 const submittedBy=[requesterName,requesterEmail].filter(Boolean).join(" · ")||"Client";
 const details=String(row.task_details||"No further details supplied.").trim()||"No further details supplied.";
 const date=new Date(row.created_at);
 const submitted=Number.isNaN(date.getTime())?"":new Intl.DateTimeFormat("en-AU",{dateStyle:"medium",timeStyle:"short",timeZone:"Australia/Sydney"}).format(date)+" (Sydney time)";
 const subject="URBANCARE FM | "+client+" | Request #"+number+" – "+title;
 const status="Received — awaiting URBANCARE review";
 const fields=[["Client",client],["Project",projectName],...(site?[["Site",site]]:[]),["Plan",plan],["Submitted by",submittedBy],...(submitted?[["Submitted",submitted]]:[]),["Status",status]];
 const text=["URBANCARE | Facilities Management","","Maintenance request #"+number+" — "+title,"",...fields.map(([label,value])=>label+": "+value),"","Request details:",details,"","View request: "+link,"","URBANCARE Exterior Property Care","service@urbancare.au"].join("\n");
 const rows=fields.map(([label,value])=>'<tr><td style="padding:9px 12px 9px 0;color:#555555;font-size:13px;font-weight:bold;vertical-align:top;width:105px">'+escapeHtml(label)+'</td><td style="padding:9px 0;color:#171717;font-size:14px;vertical-align:top">'+escapeHtml(value)+'</td></tr>').join("");
 const html='<!doctype html><html><body style="margin:0;padding:0;background:#f4f4f2;color:#161616;font-family:Arial,Helvetica,sans-serif"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f4f4f2"><tr><td align="center" style="padding:20px 8px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:620px;background:#ffffff;border:1px solid #dddddd"><tr><td style="background:#171717;color:#ffffff;padding:22px 24px;border-bottom:5px solid #D8FF00"><div style="font-size:24px;font-weight:bold;letter-spacing:0.5px">URBANCARE</div><div style="font-size:11px;letter-spacing:1px;margin-top:6px">EXTERIOR PROPERTY CARE / FACILITIES MANAGEMENT</div></td></tr><tr><td style="padding:24px"><div style="font-size:12px;font-weight:bold;color:#444444">MAINTENANCE REQUEST #'+escapeHtml(number)+'</div><h1 style="font-size:24px;line-height:1.25;margin:9px 0 18px;color:#171717">'+escapeHtml(title)+'</h1><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-top:1px solid #dddddd;border-bottom:1px solid #dddddd">'+rows+'</table><h2 style="font-size:16px;margin:22px 0 10px">Request details</h2><div style="font-size:15px;line-height:1.55;overflow-wrap:anywhere">'+escapeHtml(details).replace(/\r\n|\r|\n/g,"<br>")+'</div><table role="presentation" cellspacing="0" cellpadding="0" style="margin-top:24px"><tr><td bgcolor="#D8FF00" style="padding:13px 20px;text-align:center"><a href="'+escapeHtml(link)+'" style="font-size:15px;font-weight:bold;color:#111111;text-decoration:none">View maintenance request</a></td></tr></table><p style="font-size:12px;line-height:1.4;color:#666666;margin:10px 0 0">Project access is required to open the request.</p></td></tr><tr><td style="border-top:1px solid #dddddd;padding:16px 24px;font-size:12px;line-height:1.6;color:#555555"><strong>URBANCARE</strong> · Exterior Property Care<br><a href="mailto:service@urbancare.au" style="color:#333333">service@urbancare.au</a></td></tr></table></td></tr></table></body></html>';
 return {subject,text,html,...(contactMatches?{reply_to:memberEmail}:{})};
}

Deno.serve(async req=>{
 const origin=req.headers.get("origin");
 if(origin&&origin!==ORIGIN)return reply(403,{error:"Unapproved website"});
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 if(req.method!=="POST")return reply(405,{error:"Method not allowed"});
 if(!URL||!SECRET)return reply(503,{error:"Notification service unavailable"});
 const bearer=req.headers.get("authorization")||"";
 if(!bearer.startsWith("Bearer "))return reply(401,{error:"Sign in first"});
 try{
  const admin=createClient(URL,SECRET,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:session,error:authError}=await admin.auth.getUser(bearer.slice(7));
  if(authError||!session?.user)return reply(401,{error:"Invalid session"});
  const caller=session.user.id,body=await req.json(),projectId=body.projectId;
  if(!uuid(projectId))return reply(400,{error:"Invalid project"});
  const {data:project,error:projectErr}=await admin.from("map_projects").select("id,owner_id,title,client,site").eq("id",projectId).maybeSingle();
  if(projectErr||!project)return reply(404,{error:"Project not available"});
  let role=project.owner_id===caller?"owner":"";
  if(!role){const {data:member,error}=await admin.from("map_project_members").select("role").eq("project_id",projectId).eq("user_id",caller).maybeSingle();if(error||!member)return reply(403,{error:"Project not available"});role=member.role}
  if(!["client","owner","admin"].includes(role))return reply(403,{error:"No notification access"});
  async function deliverPending(){
  const key=(Deno.env.get("RESEND_API_KEY")||"").trim();if(!key){console.error("request-notification-sender-unconfigured");return {sent:0,failed:1}}
  const cutoff=new Date(Date.now()-120000).toISOString();
  let query=admin.from("map_request_notifications").select("*").eq("project_id",projectId).is("sent_at",null).or("attempt_at.is.null,attempt_at.lt."+cutoff).order("created_at").limit(6);
  if(role==="client")query=query.eq("requester_id",caller);
  const {data:pending,error:readError}=await query;if(readError)throw readError;
  let sent=0,failed=0;
  for(const row of pending||[]){
   const now=new Date().toISOString();
   const {data:claimed,error:claimError}=await admin.from("map_request_notifications").update({attempt_at:now}).eq("project_id",projectId).eq("task_id",row.task_id).is("sent_at",null).or("attempt_at.is.null,attempt_at.lt."+cutoff).select("task_id").maybeSingle();
   if(claimError){failed++;continue}if(!claimed)continue;
   const link=ORIGIN+"/map-tasks.html?project="+encodeURIComponent(projectId)+"&task="+encodeURIComponent(row.task_id);
   try{
    const {data:member,error:memberError}=await admin.from("map_project_members").select("full_name,email,role").eq("project_id",projectId).eq("user_id",row.requester_id).maybeSingle();
    if(memberError)throw memberError;
    const email=formatNotification(row,project,member,link);
    const response=await fetch("https://api.resend.com/emails",{method:"POST",headers:{"Authorization":"Bearer "+key,"Content-Type":"application/json","Idempotency-Key":"uc-request-"+projectId+"-"+row.task_id},body:JSON.stringify({from:"URBANCARE <"+SENDER+">",to:[SENDER],...email}),signal:AbortSignal.timeout(10000)});
    if(!response.ok){console.error("request-notification-provider",response.status);failed++;continue}
    const result=await response.json();if(!result.id){failed++;continue}
    const {error:markError}=await admin.from("map_request_notifications").update({sent_at:new Date().toISOString(),provider_id:String(result.id)}).eq("project_id",projectId).eq("task_id",row.task_id).eq("attempt_at",now);
    if(markError){console.error("request-notification-update",markError.code);failed++;continue}
    sent++;
   }catch(err){console.error("request-notification-send",err instanceof Error?err.name:"unknown");failed++}
  }
  return {sent,failed};
  }
  // The Client write uses the requester JWT, never the service role, so the database
  // applies the narrow client-save rules. The durable queue is populated by that transaction.
  if(body.action==="save"){
   if(role!=="client")return reply(403,{error:"Only Clients can submit through this endpoint"});
   if(!Number.isInteger(body.expectedVersion)||body.expectedVersion<1||!body.doc||typeof body.doc!=="object")return reply(400,{error:"Invalid request document"});
   const anon=Deno.env.get("SUPABASE_ANON_KEY")||"sb_publishable_HJyktcNs6Cil-rzOckfBAQ_HxrsV_Ji";
   const scoped=createClient(URL,anon,{global:{headers:{Authorization:bearer}},auth:{persistSession:false,autoRefreshToken:false}});
   const {data:version,error:saveError}=await scoped.rpc("client_save_map_project",{p_id:projectId,p_expected_version:body.expectedVersion,p_doc:body.doc});
   if(saveError)return reply(400,{error:saveError.message});
   if(version!==-1&&version!==null){
    const job=deliverPending().catch(e=>console.error("request-notification-queued",e instanceof Error?e.name:"unknown"));
    EdgeRuntime.waitUntil(job);
   }
   return reply(200,{ok:true,version});
  }
  if(body.action&&body.action!=="deliver")return reply(400,{error:"Unknown action"});
  const result=await deliverPending();return reply(200,{ok:true,...result});
 }catch(err){console.error("request-notification-error",err instanceof Error?err.name:"unknown");return reply(503,{error:"Request alerts are queued; delivery will be retried"})}
});