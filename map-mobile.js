/* Phone navigation for URBANCARE Map & Tasks V3.
   Uses existing page buttons and task handlers; does not duplicate project storage. */
(function(){
"use strict";
const $=id=>document.getElementById(id);
const mobile=()=>window.matchMedia("(max-width:760px)").matches;
let currentSection="plans";
let moreOpen=false;
function element(tag,className,text){
 const node=document.createElement(tag);if(className)node.className=className;if(text!==undefined)node.textContent=text;return node;
}
function makeButton(icon,title,action){
 const button=document.createElement("button");button.type="button";button.dataset.mobileAction=action;
 const symbol=element("span","",icon);symbol.setAttribute("aria-hidden","true");
 button.append(symbol,element("span","",title));button.setAttribute("aria-label",title);return button;
}
const nav=element("nav","mobile-bottom-nav no-print");
nav.setAttribute("aria-label","Mobile project navigation");
for(const item of [["⌂","Projects","projects"],["▧","Plans","plans"],["☷","Tasks","tasks"],["☰","More","more"]]){
 nav.append(makeButton(...item));
}
const fab=element("button","mobile-action-fab no-print");
fab.type="button";fab.setAttribute("aria-label","Quick action");
const fabIcon=element("span","","＋"),fabLabel=element("span","","New project");fab.append(fabIcon,fabLabel);
const sheet=element("div","mobile-more-sheet hidden no-print");
sheet.id="mobileMoreSheet";sheet.setAttribute("aria-hidden","true");
const inner=element("div","mobile-more-inner");
const title=element("div","mobile-more-title");
title.append(element("h2","","Project tools"));
const close=element("button","","×");close.type="button";close.setAttribute("aria-label","Close project tools");title.append(close);
const options=element("div","mobile-more-options");
for(const [label,action] of [["📷 Photos","photos"],["▤ Specifications","specs"],["♧ Files","files"],["▤ Checklists","forms"],["⚙ Settings","settings"],["↓ Generate PDF","report"],["⇩ Export backup","backup"],["⇧ Import backup","import"],["↗ Original Reports","classic"]]){
 const button=element("button","",label);button.type="button";button.dataset.extraAction=action;options.append(button);
}
inner.append(title,options);sheet.append(inner);
const tabs=element("div","mobile-task-tabs");
tabs.setAttribute("role","tablist");tabs.setAttribute("aria-label","Task information");
for(const [label,action] of [["Activity","activity"],["Details","details"],["📷 Photo","photo"]]){
 const button=element("button","",label);button.type="button";button.dataset.taskTab=action;button.setAttribute("aria-label",label==="📷 Photo"?"Add task photo":label);tabs.append(button);
}
function inProject(){return !$("projectWorkspace").classList.contains("hidden")}
function inPlan(){return inProject()&&!$("planEditor").classList.contains("hidden")}
function setMore(open){
 moreOpen=!!open;sheet.classList.toggle("hidden",!open);sheet.setAttribute("aria-hidden",String(!open));
 document.body.classList.toggle("mobile-menu-open",open);
 if(open)close.focus();
}
function tab(mode){
 const windowNode=$("taskModal")?.querySelector(".task-modal-window");
 if(!windowNode)return;
 const details=mode==="details";
 windowNode.classList.toggle("mobile-tab-details",details);
 tabs.querySelectorAll("button").forEach(b=>{
  const active=b.dataset.taskTab===mode;
  b.classList.toggle("active",active);
  if(b.dataset.taskTab!=="photo")b.setAttribute("aria-selected",String(active));
 });
 if(details){
  const attributes=$("taskModal")?.querySelector(".task-modal-attributes");
  if(attributes)attributes.scrollTop=0;
 }else{
  const scroller=$("taskModalScroll");if(scroller)scroller.scrollTop=Math.max(0,scroller.scrollTop);
 }
}
function section(name){
 if(!inProject())return;
 document.body.classList.remove("plan-mobile-task-list");
 if(inPlan()){
  const back=$("backToPlans");if(back)back.click();
  // Back to Plans is asynchronous, so wait for the editor to close.
  let attempts=0;const wait=()=>{if(inPlan()){if(++attempts<100)return setTimeout(wait,100);return}activateSection(name)};
  wait();
 }else activateSection(name);
}
function activateSection(name){
 const button=document.querySelector('.inside-nav-btn[data-section="'+name+'"]');
 if(button)button.click();
 currentSection=name;update();
 window.scrollTo({top:0,behavior:"instant"});
}
function goPlan(){
 if(!inProject())return;
 document.body.classList.remove("plan-mobile-task-list");
 if(inPlan()){window.scrollTo({top:0,behavior:"instant"});update();return}
 activateSection("plans");
}
function goTasks(){
 if(!inProject())return;
 if(inPlan()){
  document.body.classList.remove("plan-tasks-hidden");
  document.body.classList.add("plan-mobile-task-list");
  update();
  window.scrollTo({top:0,behavior:"instant"});
 }else activateSection("tasks");
}
function update(){
 if(!mobile()){setMore(false);return}
 const project=inProject(),plan=inPlan();
 nav.querySelectorAll("button").forEach(b=>{
  const action=b.dataset.mobileAction;
  b.disabled=(action==="plans"||action==="tasks")&&!project;
  const active=action==="projects"?!project:action==="plans"?project&&(plan&&!document.body.classList.contains("plan-mobile-task-list")||!plan&&currentSection==="plans"):action==="tasks"?project&&(plan&&document.body.classList.contains("plan-mobile-task-list")||!plan&&currentSection==="tasks"):action==="more"?moreOpen:false;
  b.classList.toggle("active",!!active);
 });
 const canCreate=window.UCMapCloud?.canCreate?.()!==false;
 const limited=window.UCMapPeople?.isRestricted?.()===true;
 const showFab=!(document.body.classList.contains("task-modal-open")||moreOpen||(!project&&!canCreate));
 fab.classList.toggle("hidden",!showFab);
 let label="",icon="＋";
 if(!project)label="New project";
 else if(plan){label=document.body.classList.contains("plan-mobile-task-list")?"View drawing":window.UCMapPeople?.isClient?.()?"New request":"Add pin";icon=document.body.classList.contains("plan-mobile-task-list")?"▧":"⌖"}
 else if(currentSection==="plans"){label=limited?"Open a plan":"Add plan";icon=limited?"▧":"＋"}
 else if(currentSection==="tasks"){label=window.UCMapPeople?.isClient?.()?"Published reports":"Generate PDF";icon="↓"}
 else if(currentSection==="photos")label=limited?"Add photos in a task":"Add photo";
 else if(currentSection==="files")label=limited?"Add files in a task":"Add file";
 else if(currentSection==="specs")label="Add spec";
 else if(currentSection==="forms")label="New checklist";
 else{label="Add plan"}
 fabIcon.textContent=icon;fabLabel.textContent=label;
 options.querySelectorAll("button").forEach(b=>{
  const action=b.dataset.extraAction;
  b.disabled=action==="classic"?!window.UCMapCloud?.canViewClassicReports?.():action==="import"?!window.UCMapCloud?.canCreate():!project;
 });
}
nav.addEventListener("click",event=>{
 const btn=event.target.closest("button");if(!btn)return;
 switch(btn.dataset.mobileAction){
  case "projects":setMore(false);if(inProject())$("backToProjects")?.click();else window.scrollTo({top:0,behavior:"instant"});break;
  case "plans":setMore(false);goPlan();break;
  case "tasks":setMore(false);goTasks();break;
  case "more":setMore(!moreOpen);break;
 }
 updateSoon();
});
fab.onclick=()=>{
 if(!inProject())$("homeNewProject")?.click();
 else if(inPlan()){
  if(document.body.classList.contains("plan-mobile-task-list")){document.body.classList.remove("plan-mobile-task-list");update()}
  else{
   const pin=document.querySelector('#tools [data-tool="pin"]');pin?.click();
   $("stageOuter")?.scrollIntoView({block:"center",behavior:"smooth"});
   const hint=$("toolHint");if(hint)hint.textContent=window.UCMapPeople?.isClient?.()?"Tap the location to create a maintenance request.":"Tap the location on the image to add a numbered task.";
  }
 }else if(currentSection==="plans"){
  if(window.UCMapPeople?.isRestricted?.())$("planCards")?.scrollIntoView({behavior:"smooth",block:"start"});
  else $("newPlanButton")?.click();
 }
 else if(currentSection==="tasks"){if(window.UCMapPeople?.isClient?.())$("publishedReportPanel")?.scrollIntoView({block:"start",behavior:"smooth"});else $("openProjectReportBuilder")?.click()}
 else if(currentSection==="photos")$("projectPhotoUpload")?.click();
 else if(currentSection==="files")$("projectFileUpload")?.click();
 else if(currentSection==="specs")$("projectSpecUpload")?.click();
 else if(currentSection==="forms")$("newProjectForm")?.click();
 else $("newPlanButton")?.click();
 updateSoon();
};
options.addEventListener("click",event=>{
 const btn=event.target.closest("button[data-extra-action]");if(!btn||btn.disabled)return;
 const action=btn.dataset.extraAction;setMore(false);
 if(["photos","files","forms","specs","settings"].includes(action))section(action);
 else if(action==="report"){section("tasks");setTimeout(()=>{if(window.UCMapPeople?.isClient?.())$("publishedReportPanel")?.scrollIntoView({block:"start",behavior:"smooth"});else $("openProjectReportBuilder")?.click()},80)}
 else if(action==="backup")$("downloadBackup")?.click();
 else if(action==="import")$("importProject")?.click();
 else if(action==="classic"&&window.UCMapCloud?.canViewClassicReports?.())window.location.href="./";
 updateSoon();
});
close.onclick=()=>setMore(false);
sheet.onclick=event=>{if(event.target===sheet)setMore(false)};
tabs.addEventListener("click",event=>{
 const btn=event.target.closest("button[data-task-tab]");if(!btn)return;
 const action=btn.dataset.taskTab;
 if(action==="photo")$("activityPhotoInput")?.click();else tab(action);
});
function updateSoon(){setTimeout(update,60);setTimeout(update,300)}
function setup(){
 document.body.append(nav,fab,sheet);
 const modal=$("taskModal");
 const modalColumns=modal?.querySelector(".task-modal-columns");
 if(modalColumns)modalColumns.before(tabs);
 // Update phone navigation whenever the app changes project, section or plan.
 const watch=(node)=>node&&new MutationObserver(updateSoon).observe(node,{attributes:true,attributeFilter:["class"]});
 watch($("projectHome"));watch($("projectWorkspace"));watch($("planEditor"));watch(modal);
 document.querySelectorAll(".inside-nav-btn").forEach(b=>b.addEventListener("click",()=>{
  if(b.dataset.section)currentSection=b.dataset.section;
  updateSoon();
 }));
 $("closeTaskModal")?.addEventListener("click",()=>tab("activity"));
 $("taskModal")?.addEventListener("click",e=>{if(e.target===modal)tab("activity")});
 document.addEventListener("keydown",event=>{if(event.key==="Escape"&&moreOpen)setMore(false)});
 window.addEventListener("resize",updateSoon);
 // Avoid displaying the bottom bar when the phone keyboard takes most of the viewport.
 if(window.visualViewport){
  window.visualViewport.addEventListener("resize",()=>{
   if(!mobile())return;
   const keyboard=window.innerHeight-window.visualViewport.height>180;
   nav.classList.toggle("keyboard-open",keyboard);fab.classList.toggle("keyboard-open",keyboard);
  });
 }
 // Start each opened task in the activity timeline. Details is one tap away.
 const observer=new MutationObserver(()=>{
  if(!modal.classList.contains("hidden"))tab("activity");
 });
 if(modal)observer.observe(modal,{attributes:true,attributeFilter:["class"]});
 update();
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",setup,{once:true});else setup();
})();