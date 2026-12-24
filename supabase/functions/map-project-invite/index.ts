import { createClient } from "npm:@supabase/supabase-js@2.121.0";
const URL = Deno.env.get("SUPABASE_URL") || "";
const SECRET = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const ORIGIN = "https://reports.urbancare.au";
const SENDER = "service@urbancare.au";
const APP = ORIGIN + "/map-tasks.html";
const SETUP = ORIGIN + "/project-invitation.html";
const cors = {
 "Access-Control-Allow-Origin": ORIGIN,
 "Access-Control-Allow-Headers": "authorization,apikey,content-type,x-client-info",
 "Access-Control-Allow-Methods": "POST,OPTIONS",
 "Vary":"Origin","Content-Type":"application/json","Cache-Control":"no-store"
};
const reply = (status,body) => new Response(JSON.stringify(body),{status,headers:cors});
const uuid = v => typeof v === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(v);
const escapeHtml = v => String(v || "").replace(/[&<>"']/g,c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
function getTransport() {
 const key=(Deno.env.get("RESEND_API_KEY")||"").trim();
 return key?{key}:null;
}
function makeMail(project,member,link) {
 const name=member.full_name || "there", title=project.title || "Project", access=member.role==="admin"?"Admin":member.role==="client"?"Client":"User";
 const description=member.role==="admin"?"Manage and edit the assigned project.":member.role==="client"?"Submit property maintenance and cleaning requests, add photos and comments, and view work history and published reports.":"Add new tasks, photos, comments and reports.";
 const subject="URBANCARE | Project invitation";
 const text="Hi "+name+",\n\nYou have been invited to the URBANCARE Map & Tasks project:\n"+title+"\nAccess: "+access+" — "+description+"\n\nSet your password using this private, single-use link:\n"+link+"\n\nAlready have a URBANCARE account? Sign in using your existing password at "+APP+". Setting a new password changes your URBANCARE account password across its websites.\n\nAccess is limited to your assigned projects. If you were not expecting this email, contact "+SENDER+".\n\nURBANCARE | Exterior Property Care";
 const html=`<!doctype html><html><body style="margin:0;background:#f5f5f2;padding:24px;font-family:Arial,Helvetica,sans-serif;color:#121212"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;margin:auto;background:#fff;border:1px solid #e2e2dc;border-radius:10px"><tr><td style="background:#141414;color:white;padding:25px 30px;border-top:6px solid #d9ff00"><div style="font-size:28px;font-weight:800;letter-spacing:-1px">URBANCARE</div><div style="font-size:11px;color:#d9ff00;letter-spacing:1px;margin-top:4px">EXTERIOR PROPERTY CARE</div></td></tr><tr><td style="padding:30px"><h1 style="font-size:25px;margin:0 0 16px">You're invited to a project</h1><p>Hi ${escapeHtml(name)},</p><p>You have been assigned access to URBANCARE Map &amp; Tasks.</p><div style="background:#f4f4f0;padding:16px;border-left:4px solid #d9ff00;margin:20px 0"><div style="font-size:11px;color:#5d5d5d;font-weight:bold">PROJECT</div><div style="font-size:18px;font-weight:bold;margin:5px 0 15px">${escapeHtml(title)}</div><div style="font-size:11px;color:#5d5d5d;font-weight:bold">ACCESS</div><div style="font-size:15px;margin-top:5px"><strong>${access}</strong> — ${description}</div></div><p>New to URBANCARE? Choose your password using this private, single-use link.</p><p style="margin:26px 0"><a style="display:inline-block;padding:13px 22px;color:#141414;background:#d9ff00;border-radius:6px;text-decoration:none;font-weight:bold" href="${escapeHtml(link)}">Set your password</a></p><p style="font-size:13px;color:#555">Already have a URBANCARE account? <a href="${APP}" style="color:#151515">Sign in with your existing password.</a> Setting a new password changes your URBANCARE account password across its websites.</p><p style="font-size:13px;color:#555">If you were not expecting this invitation, contact <a href="mailto:${SENDER}" style="color:#151515">${SENDER}</a>.</p></td></tr><tr><td style="padding:16px 30px;border-top:1px solid #e2e2dc;color:#606060;font-size:12px">URBANCARE &nbsp;|&nbsp; Exterior Property Care</td></tr></table></body></html>`;
 return {subject,text,html};
}
function makeClientMail(project,member,link){
 const name=member.full_name||"there",title=project.title||"Your property";
 const subject="URBANCARE | Your property maintenance portal";
 const text="Hi "+name+",\n\nYou now have Client access to "+title+" in the URBANCARE property maintenance portal.\n\nOpen your personal project link: "+link+"\n\nOn your first visit, request a one-time email code and enter it to sign in. No password is needed. Keep this link for future visits.\n\nYou can submit requests, add photos and comments, and view your property’s work history. Access is limited to your assigned projects.\n\nURBANCARE | Exterior Property Care\n"+SENDER;
 const html='<div style="background:#f5f5f2;padding:24px;font-family:Arial,Helvetica,sans-serif;color:#121212"><div style="max-width:600px;margin:auto;background:#fff;border:1px solid #ddd;border-radius:10px;overflow:hidden"><div style="background:#141414;color:white;padding:25px 30px;border-top:6px solid #d9ff00"><div style="font-size:28px;font-weight:800;letter-spacing:-1px">URBANCARE</div><div style="font-size:11px;color:#d9ff00;letter-spacing:1px;margin-top:4px">EXTERIOR PROPERTY CARE</div></div><div style="padding:30px"><h1 style="font-size:25px;margin:0 0 16px">Your property maintenance portal</h1><p>Hi '+escapeHtml(name)+',</p><p>You have Client access to <strong>'+escapeHtml(title)+'</strong>.</p><p>Submit maintenance and cleaning requests, add photos and comments, and view your work history.</p><div style="margin:22px 0"><a style="display:inline-block;padding:13px 22px;color:#141414;background:#d9ff00;border-radius:6px;text-decoration:none;font-weight:bold" href="'+escapeHtml(link)+'">Open your property portal</a></div><p>No password is required. On your first visit, request a one-time email code to verify your account. Save this link for future visits.</p><p style="font-size:13px;color:#555">Need help? '+SENDER+'</p></div></div></div>';
 return {subject,text,html};
}
async function deliver(transport,email,mail,attemptId){
 const response=await fetch("https://api.resend.com/emails",{method:"POST",headers:{"Authorization":"Bearer "+transport.key,"Content-Type":"application/json","Idempotency-Key":attemptId},body:JSON.stringify({from:"URBANCARE <"+SENDER+">",to:[email],subject:mail.subject,html:mail.html,text:mail.text}),signal:AbortSignal.timeout(15000)});
 if(!response.ok){
  // Provider error messages can contain request details. Never return or log raw bodies, credentials or setup tokens.
  const detail=await response.json().catch(()=>({}));
  const type=String(detail?.name||detail?.code||"").toLowerCase(), message=String(detail?.message||"").toLowerCase();
  let reason="request_rejected",tip="Resend rejected the email request. Open Resend → Logs for the failed /emails request.";
  if(/api[ _-]*key|authorization|access token|credential/.test(type+" "+message)||response.status===401){
   reason="key";tip="Resend rejected the sending key. Check that RESEND_API_KEY contains only your active Resend key (no quotes or prefixes) and has sending access for urbancare.au.";
  }else if(/domain|verified|sender|from address/.test(message)){
   reason="sender";tip="Resend rejected the sender. Confirm urbancare.au is verified for sending and the API key is restricted to that domain.";
  }else if(/recipient|invalid email|to field|to address/.test(message)){
   reason="recipient";tip="Resend rejected the recipient address. Check the user's email in People.";
  }else if(/idempotency/.test(type+" "+message)){
   reason="idempotency";tip="Resend rejected the request identifier. Please retry after two minutes.";
  }else if(response.status===429||/quota|rate.limit/.test(type+" "+message)){
   reason="rate_limit";tip="Resend is rate-limiting emails or the sending quota is reached. Check Resend usage and try again later.";
  }
  console.error("invitation-provider-status",response.status,reason);
  throw Error(tip+" (HTTP "+response.status+")");
 }
 const result=await response.json();if(!result.id)throw Error("Email provider did not confirm acceptance.");
}
Deno.serve(async req=>{
 const origin=req.headers.get("origin");
 if(origin&&origin!==ORIGIN)return reply(403,{error:"Unapproved website"});
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 if(req.method!=="POST")return reply(405,{error:"Method not allowed"});
 if(!URL||!SECRET)return reply(503,{error:"Invitation service unavailable."});
 const bearer=req.headers.get("authorization")||"";
 if(!bearer.startsWith("Bearer "))return reply(401,{error:"Sign in first."});
 try{
  const admin=createClient(URL,SECRET,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:session,error:authError}=await admin.auth.getUser(bearer.slice(7));
  if(authError||!session?.user)return reply(401,{error:"Invalid session."});
  const caller=session.user.id, body=await req.json(), projectId=body.projectId;
  if(!uuid(projectId))return reply(400,{error:"Invalid project."});
  const {data:project,error:projectError}=await admin.from("map_projects").select("id,owner_id,title").eq("id",projectId).maybeSingle();
  if(projectError){console.error("invitation-project-lookup",projectError.code);return reply(503,{error:"Project lookup unavailable."})}
  if(!project)return reply(404,{error:"Project not found."});
  const isOwner=project.owner_id===caller;
  if(!isOwner){
   const {data:membership,error}=await admin.from("map_project_members").select("role").eq("project_id",projectId).eq("user_id",caller).maybeSingle();
   if(error||membership?.role!=="admin")return reply(403,{error:"Only project administrators can send invitations."});
  }
  // Only allow the assigned account and its verified Auth identity as the recipient.
  const memberId=body.userId, suppliedEmail=String(body.email||"").trim().toLowerCase();
  if(!uuid(memberId)&&(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(suppliedEmail)||suppliedEmail.length>254))return reply(400,{error:"Select an assigned project user."});
  let lookup=admin.from("map_project_members").select("project_id,user_id,full_name,email,role,invitation_sent_at").eq("project_id",projectId);
  lookup=uuid(memberId)?lookup.eq("user_id",memberId):lookup.eq("email",suppliedEmail);
  const {data:target,error:targetError}=await lookup.maybeSingle();
  if(targetError)return reply(503,{error:"Could not check project membership."});
  if(!target||target.user_id===caller||target.user_id===project.owner_id)return reply(404,{error:"Assigned user not found."});
  if(target.role==="admin"&&!isOwner)return reply(403,{error:"Only the owner can invite another Admin."});
  const {data:recipient,error:recipientError}=await admin.auth.admin.getUserById(target.user_id);
  const email=recipient?.user?.email?.trim().toLowerCase();
  if(recipientError||!email||email!==String(target.email).trim().toLowerCase())return reply(409,{error:"The assigned email no longer matches the account. Verify the user details."});
  const transport=getTransport();
  if(!transport)return reply(503,{error:"Email sending is not connected yet. Contact the URBANCARE owner to connect the service@urbancare.au sender. Your project user has already been created."});
  // Atomic per-member cooldown prevents multiple simultaneous clicks or rapid resends.
  const now=new Date(),cutoff=new Date(now.getTime()-120000).toISOString();
  const {data:claim,error:claimError}=await admin.from("map_project_members").update({invitation_attempt_at:now.toISOString()}).eq("project_id",projectId).eq("user_id",target.user_id).or("invitation_attempt_at.is.null,invitation_attempt_at.lt."+cutoff).select("user_id").maybeSingle();
  if(claimError)return reply(503,{error:"Unable to reserve email delivery. Try again later."});
  if(!claim)return reply(429,{error:"An invitation was requested recently. Wait two minutes before trying again."});
  let mail;
  if(target.role==="client"){
   // The durable URL identifies the assigned project and member, but grants no authentication.
   const link=ORIGIN+"/client-access.html?project="+encodeURIComponent(projectId)+"&member="+encodeURIComponent(target.user_id);
   mail=makeClientMail(project,target,link);
  }else{
   // Existing Admin/User invitation and password setup remain unchanged.
   const {data:linkData,error:linkError}=await admin.auth.admin.generateLink({type:"recovery",email});
   const hash=linkData?.properties?.hashed_token;
   if(linkError||!hash||linkData?.user?.id!==target.user_id){console.error("invitation-link-failed",linkError?.code||"identity");return reply(502,{error:"Could not create the private password setup link. Try again in two minutes."});}
   const link=SETUP+"#token="+encodeURIComponent(hash);
   mail=makeMail(project,target,link);
  }
  try{await deliver(transport,email,mail,"uc-invite-"+projectId+"-"+target.user_id+"-"+now.getTime())}
  catch(err){return reply(502,{error:err instanceof Error?err.message:"Email delivery not confirmed. Wait before retrying."})}
  const sentAt=new Date().toISOString();
  const {error:saveError}=await admin.from("map_project_members").update({invitation_sent_at:sentAt}).eq("project_id",projectId).eq("user_id",target.user_id);
  if(saveError)console.error("invitation-accepted-status-save",saveError.code);
  return reply(200,{ok:true,accepted:true,email,sentAt,message:"Invitation accepted by the email service."});
 }catch(error){console.error("invitation-request-failed",error instanceof Error?error.name:"unknown");return reply(500,{error:"Could not send the invitation. Check the website connection and try again."});}
});
