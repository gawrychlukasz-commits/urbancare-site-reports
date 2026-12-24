import { createClient } from "npm:@supabase/supabase-js@2.121.0";
const URL=Deno.env.get("SUPABASE_URL")||"",SECRET=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";
const ANON=Deno.env.get("SUPABASE_ANON_KEY")||"sb_publishable_HJyktcNs6Cil-rzOckfBAQ_HxrsV_Ji";
const ORIGIN="https://reports.urbancare.au",SENDER="service@urbancare.au";
const cors={"Access-Control-Allow-Origin":ORIGIN,"Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info","Access-Control-Allow-Methods":"POST,OPTIONS","Content-Type":"application/json","Cache-Control":"no-store, max-age=0","Vary":"Origin","X-Content-Type-Options":"nosniff"};
const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers:cors});
const uuid=v=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const unavailable="This client access link is no longer available. Ask URBANCARE to check your access.";
const badCode="The code is incorrect, expired, or already used. Check the code or request a new one.";
const escapeHtml=v=>String(v||"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
async function activeClient(admin,projectId,memberId){
 const {data:member,error}=await admin.from("map_project_members").select("user_id,email,role").eq("project_id",projectId).eq("user_id",memberId).eq("role","client").maybeSingle();
 if(error)throw error;if(!member)return null;
 const {data:auth,error:authError}=await admin.auth.admin.getUserById(memberId);
 const email=auth?.user?.email?.trim().toLowerCase();
 if(authError||!email||email!==String(member.email||"").trim().toLowerCase())return null;
 return {id:memberId,email};
}
async function sendCode(key,email,code,challengeId){
 const subject="URBANCARE | Your one-time access code";
 const text="Your URBANCARE property portal sign-in code is: "+code+"\n\nEnter this code on the client access page within 10 minutes. Do not share it with anyone. You do not need to create a password.\n\nIf you did not request this code, ignore this email. Contact service@urbancare.au if you have concerns.";
 const html='<div style="background:#f4f4f0;padding:24px;font-family:Arial,sans-serif;color:#171717"><div style="max-width:540px;margin:auto;background:white;border:1px solid #ddd;border-radius:9px;overflow:hidden"><div style="background:#171717;color:#fff;padding:24px;border-top:5px solid #d8ff00"><div style="font-size:28px;font-weight:800;letter-spacing:-1px">URBANCARE</div><div style="font-size:11px;letter-spacing:1px;color:#d8ff00">EXTERIOR PROPERTY CARE</div></div><div style="padding:28px"><h1 style="font-size:23px;margin-top:0">Your property portal access code</h1><p>Enter this code on the URBANCARE client access page.</p><div style="font-size:30px;font-weight:800;letter-spacing:7px;background:#f4f4f0;border-left:5px solid #d8ff00;padding:18px;text-align:center;margin:22px 0">'+escapeHtml(code)+'</div><p>Use the code within 10 minutes. Do not share it with anyone.</p><p style="font-size:13px;color:#666">If you did not request this code, you can ignore this email. Need help? service@urbancare.au</p></div></div></div>';
 const response=await fetch("https://api.resend.com/emails",{method:"POST",headers:{"Authorization":"Bearer "+key,"Content-Type":"application/json","Idempotency-Key":"uc-client-otp-"+challengeId},body:JSON.stringify({from:"URBANCARE <"+SENDER+">",to:[email],subject,text,html}),signal:AbortSignal.timeout(15000)});
 if(!response.ok){console.error("client-code-provider-status",response.status);return false}
 const result=await response.json().catch(()=>null);return !!result?.id;
}
Deno.serve(async req=>{
 const origin=req.headers.get("origin");
 if(origin&&origin!==ORIGIN)return reply(403,{error:"Unapproved website"});
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 if(req.method!=="POST")return reply(405,{error:"Method not allowed"});
 if(!URL||!SECRET||!ANON)return reply(503,{error:"Client sign-in unavailable. Contact URBANCARE."});
 try{
  const raw=await req.text();if(raw.length>3000)return reply(400,{error:"Invalid request"});
  const body=JSON.parse(raw),projectId=body.projectId,memberId=body.memberId,action=body.action;
  if(!uuid(projectId)||!uuid(memberId)||!["request","verify"].includes(action))return reply(400,{error:"Invalid client access link."});
  const admin=createClient(URL,SECRET,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
  const member=await activeClient(admin,projectId,memberId);
  if(!member)return reply(404,{error:unavailable});
  if(action==="request"){
   const key=(Deno.env.get("RESEND_API_KEY")||"").trim();
   if(!key)return reply(503,{error:"Email verification is temporarily unavailable. Contact URBANCARE."});
   const {data:challengeId,error:reserveError}=await admin.rpc("reserve_map_client_login",{p_project_id:projectId,p_user_id:memberId});
   if(reserveError){console.error("client-code-reserve",reserveError.code);return reply(503,{error:"Unable to request a code. Try again later."})}
   if(!challengeId)return reply(429,{error:"A code was recently requested or the hourly limit was reached. Wait at least two minutes before requesting another code."});
   // generateLink is called only for a verified existing project member, never an arbitrary supplied email.
   const {data:generated,error:generateError}=await admin.auth.admin.generateLink({type:"magiclink",email:member.email});
   const code=generated?.properties?.email_otp;
   if(generateError||generated?.user?.id!==memberId||typeof code!=="string"||!/^\d{6,10}$/.test(code)){
    console.error("client-code-generate",generateError?.code||"identity");return reply(503,{error:"Unable to generate a code. Try again later."});
   }
   const accepted=await sendCode(key,member.email,code,challengeId);
   if(!accepted)return reply(502,{error:"The email service did not accept the code email. Try again in two minutes or contact URBANCARE."});
   const {data:ready,error:readyError}=await admin.from("map_client_login_challenges").update({ready_at:new Date().toISOString()}).eq("project_id",projectId).eq("user_id",memberId).eq("challenge_id",challengeId).select("challenge_id").maybeSingle();
   if(readyError||!ready)return reply(503,{error:"The code was sent but could not be activated. Request a new code after two minutes."});
   return reply(200,{ok:true,challengeId,expiresIn:600});
  }
  const challengeId=body.challengeId,code=String(body.code||"").trim();
  if(!uuid(challengeId)||!/^\d{6,10}$/.test(code))return reply(400,{error:badCode});
  const {data:allowed,error:attemptError}=await admin.rpc("claim_map_client_login_attempt",{p_project_id:projectId,p_user_id:memberId,p_challenge_id:challengeId});
  if(attemptError){console.error("client-code-claim",attemptError.code);return reply(503,{error:"Unable to verify the code right now."})}
  if(!allowed)return reply(429,{error:badCode});
  // Native Supabase email OTP verification establishes the Auth session; no custom password or token is fabricated.
  const scoped=createClient(URL,ANON,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
  const {data:verified,error:verifyError}=await scoped.auth.verifyOtp({email:member.email,token:code,type:"email"});
  if(verifyError||!verified?.session||verified?.user?.id!==memberId)return reply(401,{error:badCode});
  if(!await activeClient(admin,projectId,memberId))return reply(403,{error:unavailable});
  const {data:consumed,error:consumeError}=await admin.from("map_client_login_challenges").update({used_at:new Date().toISOString()}).eq("project_id",projectId).eq("user_id",memberId).eq("challenge_id",challengeId).is("used_at",null).gt("expires_at",new Date().toISOString()).select("challenge_id").maybeSingle();
  if(consumeError||!consumed)return reply(401,{error:badCode});
  return reply(200,{ok:true,access_token:verified.session.access_token,refresh_token:verified.session.refresh_token});
 }catch(err){console.error("client-login-failed",err instanceof Error?err.name:"unknown");return reply(503,{error:"Client sign-in is temporarily unavailable. Please try again or contact URBANCARE."})}
});