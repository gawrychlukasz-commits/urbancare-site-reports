/* URBANCARE project team — access is enforced by Supabase project role policies.
   Passwords are NEVER stored here. Generated temporary credentials appear once only. */
(function(){
"use strict";
const $=id=>document.getElementById(id);
let activeProject=null,loaded=false,viewerRole="none",inviteTarget=null,clientShare=null;
const role=()=>window.UCMapCloud?.role(activeProject)||"none";
const canManage=()=>window.UCMapCloud?.canAdmin(activeProject)||false;
function node(tag,txt,cls){const el=document.createElement(tag);if(txt!==undefined)el.textContent=txt;if(cls)el.className=cls;return el}
function btn(text,onClick,cls){const b=node("button",text,cls||"btn outline");b.type="button";b.onclick=onClick;return b}
function status(t){const el=$("peopleStatus");if(el)el.textContent=t}
function updatePermissions(){
 const current=typeof project!=="undefined"?project:null;
 if(!current)return;
 activeProject=current.id;
 const client=role()==="client",restricted=window.UCMapCloud?.isActive()&&["user","client"].includes(role());
 if($("homeNewProject"))$("homeNewProject").disabled=!window.UCMapCloud?.canCreate();
 document.body.classList.toggle("uc-member-restricted",!!restricted);
 document.body.classList.toggle("uc-client",client);
 $("clientRequestHint")?.classList.toggle("hidden",!client);
 const pin=document.querySelector('#tools [data-tool="pin"]');if(pin){pin.title=client?"Place maintenance request pin":"Place task pin";pin.setAttribute("aria-label",pin.title)}
 const restrictedIds=["homeNewProject","newPlanButton","newFolderButton","deleteProject","renamePlan","movePlan","removePlan","imageUpload","newPlanUpload","projectPhotoUpload","projectFileUpload","projectSpecUpload","newProjectForm","deleteTask","removeTaskPhoto","taskPhotoInput","moveSelectedTaskPin","addChecklistItem","importProject"];
 for(const id of restrictedIds){const el=$(id);if(el)el.disabled=id==="homeNewProject"||id==="importProject"?!window.UCMapCloud?.canCreate():!!restricted}
 for(const id of ["projectTitle","projectCode","client","site","service","projectStatus","projectTimezone","projectMeasurement","projectCurrency","projectWorkDays","projectNotes","taskTitle","taskStatus","priority","taskCategory","taskNotes"]){const el=$(id);if(el)el.disabled=!!restricted}
 for(const b of document.querySelectorAll('#tools [data-tool]')){
  b.disabled=!!restricted&&!["pin","select",...(client?["move"]:[])].includes(b.dataset.tool);
 }
 const settings=$("projectSettingsView");
 const settingsButton=document.querySelector('[data-section="settings"]');
 if(settingsButton)settingsButton.disabled=client;
 if(client){
  $("peopleMembers")?.replaceChildren();
  if(settings&&!settings.classList.contains("hidden")&&typeof showProjectSection==="function"){showProjectSection("plans");return}
 }
 if(settings){
  for(const card of settings.querySelectorAll(":scope > .settings-card")){
   if(!card.id||card.id!=="projectPeopleCard")card.classList.toggle("hidden",!!restricted);
  }
 }
 const modal=$("taskModal");
 if(modal){
  for(const input of modal.querySelectorAll(".task-modal-attributes input,.task-modal-attributes textarea,.task-modal-attributes select,.task-modal-attributes button"))input.disabled=!!restricted;
  for(const input of modal.querySelectorAll(".check-item input,.check-item button,.activity-photo-stage select,.entry-remove"))input.disabled=!!restricted;
 }
 const move=$("moveSelectedTaskPin");if(move){const allowed=!restricted||(client&&typeof canMoveTask==="function"&&canMoveTask(typeof selectedTask==="function"?selectedTask():null));move.disabled=!allowed;move.classList.toggle("hidden",!allowed)}
 for(const id of ["undoDrawing","clearDrawing"])if($(id))$(id).disabled=!!restricted;
 $("peopleAddBtn")?.classList.toggle("hidden",!canManage());
 $("peopleChangePassword")?.classList.toggle("hidden",client);
 const label=$("peopleRoleNotice");
 if(label)label.textContent=client?"Client access — submit maintenance requests, move your own new pins before review, add photos and comments, and download published reports. Existing work is read-only.":restricted?"User access — add new tasks, photos, comments and reports. Existing records are read-only.":"Admin access — manage this project's work and assigned people.";
}
async function request(action,params={}){
 if(!activeProject)throw Error("Open a project first");
 return window.UCMapCloud.callUserAdmin({action,projectId:activeProject,...params});
}
function clientAccessUrl(projectId,userId){
 const url=new URL("https://reports.urbancare.au/client-access.html");url.searchParams.set("project",projectId);url.searchParams.set("member",userId);return url.toString();
}
function whatsAppNumber(phone){
 const raw=String(phone||"").trim();let digits=raw.replace(/\D/g,"");
 if(/^0[2-478]\d{8}$/.test(digits))digits="61"+digits.slice(1);
 else if(raw.startsWith("00"))digits=digits.slice(2);
 if(!/^[1-9]\d{7,14}$/.test(digits))return "";
 return digits;
}
function copyClientLink(projectId,userId,feedback){
 const link=clientAccessUrl(projectId,userId);
 if(navigator.clipboard?.writeText){navigator.clipboard.writeText(link).then(()=>{if(feedback)feedback.textContent="Client access link copied.";else status("Client access link copied.")}).catch(()=>prompt("Copy this client access link:",link))}
 else prompt("Copy this client access link:",link);
}
function shareClientWhatsApp(projectId,userId,phone,name,title){
 const link=clientAccessUrl(projectId,userId);
 const text="Hi "+(name||"there")+", here is your URBANCARE property maintenance portal for "+(title||"your property")+". You can submit requests, add photos and comments, and view previous work.\n\n"+link+"\n\nOn your first visit, request a one-time verification code via email. No password is required. Pin this link in our conversation for future access.";
 const digits=whatsAppNumber(phone);
 const target="https://wa.me/"+digits+"?text="+encodeURIComponent(text);
 const a=document.createElement("a");a.href=target;a.target="_blank";a.rel="noopener noreferrer";document.body.append(a);a.click();a.remove();
}
function credentials(email,password,message,invitationProject=null,member=null){
 const dialog=$("peopleCredentials");if(!dialog)return;
 $("peopleCredentialEmail").textContent=email;
 const linkedClient=member?.role==="client"&&invitationProject&&member.userId;
 clientShare=linkedClient?{projectId:invitationProject,userId:member.userId,phone:member.phone,name:member.name,title:typeof project!=="undefined"?project?.title:"your property"}:null;
 $("peoplePasswordSection").classList.toggle("hidden",!!linkedClient);
 $("peopleCredentialNote").classList.toggle("hidden",!!linkedClient);
 $("peopleClientLinkSection").classList.toggle("hidden",!linkedClient);
 $("peopleCopyClientLink").classList.toggle("hidden",!linkedClient);
 $("peopleShareWhatsApp").classList.toggle("hidden",!linkedClient);
 $("peopleClientLink").value=linkedClient?clientAccessUrl(invitationProject,member.userId):"";
 $("peopleCredentialPassword").textContent=password||"Existing user — no new password was generated.";
 $("peopleCredentialPassword").dataset.secret=password||"";
 $("peopleCredentialHint").textContent=linkedClient?"Client access is ready. Copy the permanent link or share it in WhatsApp. The client verifies their registered email on the first visit; no password is required.":invitationProject?"Account created or assigned. Send the user their private invitation email when you are ready.":(message||"Copy the temporary password now. It is never saved or displayed again.");
 inviteTarget=invitationProject?{projectId:invitationProject,email,...(member?.userId?{userId:member.userId}:{})}:null;
 $("peopleSendInvitation").classList.toggle("hidden",!inviteTarget);
 $("peopleSendInvitation").disabled=false;
 $("peopleSendInvitation").textContent="Send invitation email";
 $("peopleInvitationStatus").textContent="";
 $("peopleCopyCredentials").classList.toggle("hidden",!password||!!linkedClient);
 dialog.classList.remove("hidden");
}
function closeCredentials(){
 $("peopleCredentialPassword").textContent="";
 $("peopleCredentialPassword").dataset.secret="";
 inviteTarget=null;clientShare=null;$("peopleClientLink").value="";
 $("peopleInvitationStatus").textContent="";
 $("peopleCredentials").classList.add("hidden");
}
async function sendInvitation(target,button,statusElement){
 if(!target||!window.UCMapCloud?.isActive()||!window.UCMapCloud?.canAdmin(target.projectId))return;
 const old=button.textContent;
 button.disabled=true;button.textContent="Sending…";
 if(statusElement)statusElement.textContent="";
 try{
  const result=await window.UCMapCloud.callUserAdmin({action:"invite",...target});
  if(!result?.accepted)throw Error("Email provider did not confirm acceptance.");
  button.textContent="Invitation sent";
  if(statusElement){statusElement.style.color="#17673e";statusElement.textContent="Invitation sent to "+result.email+"."}
  else status("Invitation sent to "+result.email+".");
  // Server enforces the resend cooldown independently of this interface.
  setTimeout(()=>{if(button.isConnected&&button.textContent==="Invitation sent"){button.textContent="Resend invitation";button.disabled=false}},120000);
 }catch(err){
  button.disabled=false;button.textContent=old;
  if(statusElement){statusElement.style.color="#b42318";statusElement.textContent=err.message}
  else status("Invitation not sent: "+err.message);
 }
}
async function loadPeople(){
 const current=typeof project!=="undefined"?project:null;
 if(!current)return;
 activeProject=current.id;loaded=true;updatePermissions();
 if(role()==="client")return;
 if(!window.UCMapCloud?.isActive()){status("Sign in to manage project users.");$("peopleMembers").replaceChildren();return}
 status("Checking project cloud storage…");
 try{
  await window.UCMapCloud.ensureProject(current.id);
  updatePermissions();
  if(activeProject!==current.id||role()==="client")return;
  status("Loading project users…");
  const result=await request("list");
  if(activeProject!==current.id||role()==="client")return;
  viewerRole=result.viewerRole||"none";
  const adminOption=$("peopleNewRole")?.querySelector('option[value="admin"]');
  if(adminOption)adminOption.disabled=!result.canGrantAdmin;
  if(!result.canGrantAdmin&&$("peopleNewRole").value==="admin")$("peopleNewRole").value="user";
  $("peopleAddBtn")?.classList.toggle("hidden",!result.canManage);
  const root=$("peopleMembers");root.replaceChildren();
  const members=[{...result.owner,full_name:result.owner.full_name||"Project owner"},...(result.members||[])];
  for(const m of members){
   const row=node("div",undefined,"people-member-row");
   const identity=node("div",undefined,"people-member-info");
   identity.append(node("strong",m.full_name||m.email||"User"),node("small",m.email||""));
   if(m.phone)identity.append(node("small",m.phone));
   const roleHolder=node("div",undefined,"people-member-role");
   const roleBadge=node("span",m.role==="owner"?"Owner":m.role==="admin"?"Admin":m.role==="client"?"Client":"User","people-role-badge");
   roleHolder.append(roleBadge);
   const actions=node("div",undefined,"people-member-actions");
   if(m.role!=="owner"&&result.canManage){
    if(m.role==="client"){
     actions.append(btn("Copy link",()=>copyClientLink(current.id,m.user_id),"btn outline people-mini"),btn("WhatsApp",()=>shareClientWhatsApp(current.id,m.user_id,m.phone,m.full_name,current.title),"btn outline people-mini"));
    }
    if(result.canGrantAdmin||["user","client"].includes(m.role)){
     const inviteButton=btn("Send invitation",()=>sendInvitation({projectId:current.id,userId:m.user_id},inviteButton,null),"btn outline people-mini");
     actions.append(inviteButton);
    }
    if(result.canGrantAdmin){
     const select=document.createElement("select");select.setAttribute("aria-label","Project role for "+(m.full_name||m.email));
     for(const [value,label] of [["user","User"],["client","Client"],["admin","Admin"]])select.add(new Option(label,value));
     select.value=m.role;select.onchange=async()=>{
      if(!confirm("Change "+m.email+" to "+select.value+" for this project?")){select.value=m.role;return}
      try{await request("role",{userId:m.user_id,role:select.value});await loadPeople()}catch(e){alert(e.message);select.value=m.role}
     };
     actions.append(select);
    }
    if(result.canGrantAdmin&&m.role!=="client"){
     actions.append(btn("Reset password",async()=>{
      if(!confirm("Reset the sign-in password for "+m.email+"? This changes their password across every URBANCARE project, not just this one."))return;
      try{const x=await request("reset",{userId:m.user_id});credentials(m.email,x.temporaryPassword,x.message)}catch(e){alert(e.message)}
     },"btn outline people-mini"));
    }
    if(result.canGrantAdmin||["user","client"].includes(m.role)){
     actions.append(btn("Remove",async()=>{
      if(!confirm("Remove "+m.email+" from this project? They will lose access to this project."))return;
      try{await request("remove",{userId:m.user_id});await loadPeople()}catch(e){alert(e.message)}
     },"btn outline people-mini people-remove"));
    }
   }
   row.append(identity,roleHolder,actions);root.append(row);
  }
  status(members.length+" project "+(members.length===1?"person":"people")+" · "+(result.canManage?"You can manage this team.":"Read-only team directory."));
 }catch(e){status("Cannot load project users: "+e.message)}
}
function newUser(){
 if(!canManage())return;
 const dialog=$("peopleAddDialog");
 dialog.classList.remove("hidden");
 $("peopleAddForm").reset();
 $("peopleAddError").textContent="";
 $("peopleNewName").focus();
}
async function addUser(e){
 e.preventDefault();
 if(!window.UCMapCloud?.isActive()){const el=$("peopleAddError");el.textContent="Sign in before inviting users.";return}
 if(!canManage())return;
 const submit=$("peopleSubmitBtn"),error=$("peopleAddError");
 const payload={
  name:$("peopleNewName").value.trim(),email:$("peopleNewEmail").value.trim(),
  phone:$("peopleNewPhone").value.trim(),role:$("peopleNewRole").value
 };
 submit.disabled=true;error.textContent="Creating account…";
 try{
  const invitationProject=activeProject;
  await window.UCMapCloud.ensureProject(invitationProject);
  const result=await window.UCMapCloud.callUserAdmin({action:"create",projectId:invitationProject,...payload});
  $("peopleAddDialog").classList.add("hidden");
  await loadPeople();
  credentials(result.email,result.temporaryPassword,result.message,invitationProject,{userId:result.userId,role:result.role,name:result.name,phone:result.phone||payload.phone});
 }catch(e){error.textContent=e.message}finally{submit.disabled=false}
}
async function ownPassword(e){
 e.preventDefault();
 const a=$("peopleOwnPassword").value,b=$("peopleOwnPasswordConfirm").value;
 const err=$("peopleOwnPasswordError"),button=$("peopleOwnPasswordSubmit");
 if(a.length<12){err.textContent="Use at least 12 characters.";return}
 if(a!==b){err.textContent="Passwords do not match.";return}
 button.disabled=true;err.textContent="Updating…";
 try{await window.UCMapCloud.changeOwnPassword(a);$("peopleOwnPasswordForm").reset();$("peopleOwnPasswordDialog").classList.add("hidden");alert("Your password has been updated.");}
 catch(e){err.textContent=e.message}finally{button.disabled=false}
}
function onProjectChange(){activeProject=typeof project!=="undefined"&&project?project.id:null;updatePermissions();if(!$("projectSettingsView")?.classList.contains("hidden"))void loadPeople()}
function setup(){
 $("peopleAddBtn")?.addEventListener("click",newUser);
 $("peopleAddForm")?.addEventListener("submit",addUser);
 $("peopleCancelAdd")?.addEventListener("click",()=>$("peopleAddDialog").classList.add("hidden"));
 $("peopleCloseCredentials")?.addEventListener("click",closeCredentials);
 $("peopleSendInvitation")?.addEventListener("click",()=>{if(inviteTarget)void sendInvitation({...inviteTarget},$("peopleSendInvitation"),$("peopleInvitationStatus"))});
 $("peopleCopyClientLink")?.addEventListener("click",()=>{if(clientShare)copyClientLink(clientShare.projectId,clientShare.userId,$("peopleInvitationStatus"))});
 $("peopleShareWhatsApp")?.addEventListener("click",()=>{if(clientShare)shareClientWhatsApp(clientShare.projectId,clientShare.userId,clientShare.phone,clientShare.name,clientShare.title)});
 $("peopleCopyCredentials")?.addEventListener("click",()=>{
  const secret=$("peopleCredentialPassword").dataset.secret;
  if(!secret)return;
  navigator.clipboard.writeText($("peopleCredentialEmail").textContent+"\n"+secret).catch(()=>alert("Copy is unavailable; select the password and copy it manually."));
 });
 $("peopleRefresh")?.addEventListener("click",loadPeople);
 $("peopleChangePassword")?.addEventListener("click",()=>{if(!window.UCMapCloud?.isActive())return alert("Sign in first");$("peopleOwnPasswordForm").reset();$("peopleOwnPasswordError").textContent="";$("peopleOwnPasswordDialog").classList.remove("hidden")});
 $("peopleOwnPasswordForm")?.addEventListener("submit",ownPassword);
 $("peopleOwnPasswordCancel")?.addEventListener("click",()=>$("peopleOwnPasswordDialog").classList.add("hidden"));
 const section=$("projectSettingsView");
 if(section)new MutationObserver(()=>{if(!section.classList.contains("hidden"))void loadPeople()}).observe(section,{attributes:true,attributeFilter:["class"]});
 const modal=$("taskModal");
 if(modal)new MutationObserver(()=>{if(!modal.classList.contains("hidden"))updatePermissions()}).observe(modal,{attributes:true,attributeFilter:["class"]});
 document.addEventListener("keydown",e=>{if(e.key==="Escape"){$("peopleAddDialog")?.classList.add("hidden");$("peopleOwnPasswordDialog")?.classList.add("hidden");closeCredentials()}});
 updatePermissions();
}
document.addEventListener("DOMContentLoaded",setup,{once:true});
window.UCMapPeople={loadPeople,updatePermissions,onProjectChange,isRestricted:()=>window.UCMapCloud?.isActive()&&["user","client"].includes(role()),isClient:()=>role()==="client"};
})();