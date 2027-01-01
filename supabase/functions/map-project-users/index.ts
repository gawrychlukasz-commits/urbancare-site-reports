import { createClient } from "npm:@supabase/supabase-js@2";
const ORIGINS=new Set(["https://reports.urbancare.au","https://bpl.urbancare.au","https://urbancare.au"]);
const URL=Deno.env.get("SUPABASE_URL")||"";
const SECRET=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";
const cors=(origin:string)=>({
"Access-Control-Allow-Origin":ORIGINS.has(origin)?origin:"https://reports.urbancare.au",
"Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info",
"Access-Control-Allow-Methods":"POST,OPTIONS",
"Vary":"Origin","Content-Type":"application/json","Cache-Control":"no-store"
});
const reply=(code:number,body:unknown,h:Record<string,string>)=>new Response(JSON.stringify(body),{status:code,headers:h});
const uuid=(s:unknown)=>typeof s==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(s);
const temporary=()=>{const alphabet="ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%";const n=new Uint8Array(20);crypto.getRandomValues(n);return Array.from(n,x=>alphabet[x%alphabet.length]).join("")};
Deno.serve(async req=>{
 const origin=req.headers.get("origin")||"";
 const headers=cors(origin);
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method!=="POST")return reply(405,{error:"Method not allowed"},headers);
 if(origin&&!ORIGINS.has(origin))return reply(403,{error:"Unapproved website"},headers);
 if(!URL||!SECRET)return reply(503,{error:"Account management is not configured."},headers);
 const bearer=req.headers.get("authorization")||"";
 if(!bearer.startsWith("Bearer "))return reply(401,{error:"Login required"},headers);
 try{
 const admin=createClient(URL,SECRET,{auth:{persistSession:false,autoRefreshToken:false}});
 const jwt=bearer.slice(7);
 const {data:session,error:sessionError}=await admin.auth.getUser(jwt);
 if(sessionError||!session.user)return reply(401,{error:"Invalid session"},headers);
 const caller=session.user.id;
 const body=await req.json();
 const action=String(body.action||"");
 const projectId=body.projectId;
 if(!uuid(projectId))return reply(400,{error:"Invalid project"},headers);
 const {data:project,error:projectError}=await admin.from("map_projects").select("id,owner_id,title").eq("id",projectId).single();
 if(projectError||!project)return reply(404,{error:"Project not found"},headers);
 const isOwner=project.owner_id===caller;
 const {data:membership}=isOwner?{data:null}:await admin.from("map_project_members").select("role").eq("project_id",projectId).eq("user_id",caller).maybeSingle();
 const isAdmin=isOwner||membership?.role==="admin";
 if(action==="list"){
  if(!isAdmin&&!membership)return reply(403,{error:"No project access"},headers);
  let memberQuery=admin.from("map_project_members").select("project_id,user_id,full_name,email,phone,role,created_at").eq("project_id",projectId).order("created_at");
  if(membership?.role==="client")memberQuery=memberQuery.eq("user_id",caller);
  const {data:members,error}=await memberQuery;
  if(error)throw error;
  const {data:ownerAuth}=await admin.auth.admin.getUserById(project.owner_id);
  return reply(200,{owner:{user_id:project.owner_id,email:ownerAuth?.user?.email||"",full_name:ownerAuth?.user?.user_metadata?.name||"Project owner",role:"owner"},members:members||[],canManage:isAdmin,canGrantAdmin:isOwner,viewerRole:isOwner?"owner":membership?.role},headers);
 }
 if(!isAdmin)return reply(403,{error:"Only project administrators can manage users"},headers);
 if(action==="create"){
  const email=String(body.email||"").trim().toLowerCase();
  const name=String(body.name||"").trim().slice(0,140);
  const phone=String(body.phone||"").trim().slice(0,40);
  const role=["admin","user","client"].includes(body.role)?body.role:null;
  if(!role)return reply(400,{error:"Choose a permitted project role"},headers);
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254)return reply(400,{error:"Enter a valid email address"},headers);
  if(!name)return reply(400,{error:"Enter the person's name"},headers);
  if(role==="admin"&&!isOwner)return reply(403,{error:"Only the project owner can grant Admin access"},headers);
  if(email===session.user.email?.toLowerCase())return reply(400,{error:"You already have access to this project"},headers);
  const password=role==="client"?null:temporary();
  let id:string|undefined,created=false;
  const {data:newUser,error:createError}=await admin.auth.admin.createUser({email,...(password?{password}:{}),email_confirm:true,user_metadata:{name}});
  if(!createError&&newUser?.user){id=newUser.user.id;created=true}
  else{
   // Existing sign-in identities can be added without changing their password.
   const limit=1000;let page=1;let found;
   while(page<=20&&!found){
    const {data:list,error:listError}=await admin.auth.admin.listUsers({page,perPage:limit});
    if(listError)throw listError;
    found=list.users.find(u=>u.email?.toLowerCase()===email);
    if(list.users.length<limit)break;
    page++;
   }
   if(!found)return reply(409,{error:"This account could not be created or identified. Check the email address."},headers);
   id=found.id;
  }
  if(id===project.owner_id)return reply(400,{error:"The owner already has full access"},headers);
  const {data:existing}=await admin.from("map_project_members").select("user_id").eq("project_id",projectId).eq("user_id",id).maybeSingle();
  if(existing)return reply(409,{error:"User is already assigned to this project"},headers);
  const {error:addError}=await admin.rpc("audited_map_member_change",{pid:projectId,actor:caller,target:id,op:"add",attrs:{name,email,phone,role}});
  if(addError)throw addError;
  return reply(200,{ok:true,created,userId:id,temporaryPassword:created&&role!=="client"?password:null,email,name,phone,role,message:role==="client"?"Client account assigned. Share their permanent access link; they will verify their email without a password.":created?"Copy the temporary password now. It cannot be viewed later.":"Existing account added. They should use their existing password."},headers);
 }
 const memberId=body.userId;
 if(!uuid(memberId)||memberId===project.owner_id)return reply(400,{error:"Invalid member"},headers);
 const {data:target}=await admin.from("map_project_members").select("user_id,role,email").eq("project_id",projectId).eq("user_id",memberId).maybeSingle();
 if(!target)return reply(404,{error:"Member not found"},headers);
 if(target.role==="admin"&&!isOwner)return reply(403,{error:"Only the project owner can manage other Admins"},headers);
 if(action==="role"){
  if(!isOwner)return reply(403,{error:"Only project owner can change roles"},headers);
  const role=["admin","user","client"].includes(body.role)?body.role:null;
  if(!role)return reply(400,{error:"Invalid role"},headers);
  const {error}=await admin.rpc("audited_map_member_change",{pid:projectId,actor:caller,target:memberId,op:"role",attrs:{role}});
  if(error)throw error;return reply(200,{ok:true},headers);
 }
 if(action==="remove"){
  const {error}=await admin.rpc("audited_map_member_change",{pid:projectId,actor:caller,target:memberId,op:"remove"});
  if(error)throw error;
  return reply(200,{ok:true,message:"Access revoked for this project. The account remains available for other projects."},headers);
 }
 if(action==="reset"){
  if(!isOwner)return reply(403,{error:"Only the URBANCARE workspace owner can reset passwords"},headers);
  // Reset affects the account across all URBANCARE apps, not just this project.
  const password=temporary();
  const {error}=await admin.auth.admin.updateUserById(memberId,{password});
  if(error)throw error;
  const {error:auditError}=await admin.rpc("audited_map_member_change",{pid:projectId,actor:caller,target:memberId,op:"reset"});if(auditError)console.error("password-reset-audit",auditError.code);
  return reply(200,{ok:true,temporaryPassword:password,message:"New temporary password; display once only and have the user change it."},headers);
 }
 return reply(400,{error:"Unknown action"},headers);
 }catch(error){console.error("project-users:",String(error));return reply(500,{error:"Account request failed. Review project permissions and try again."},headers)}
});
