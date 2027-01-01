/* URBANCARE Map & Tasks — client PDF reports, local trial.
   Reads only the current project in browser memory. No network upload or email.
   jsPDF UMD is loaded separately by the HTML page. */
(function(){
"use strict";
const byId=id=>document.getElementById(id);
const clean=s=>String(s??"").replace(/[\u0000-\u001f]/g," ").replace(/\s+/g," ").trim();
const dateTime=ms=>{try{return ms?new Date(ms).toLocaleString("en-AU",{dateStyle:"medium",timeStyle:"short",timeZone:"Australia/Sydney"}):"Not recorded"}catch(e){return "Not recorded"}};
const statusName=(s,task)=>typeof taskStatusName==='function'&&task?.requesterId?taskStatusName(s,task):({new_request:"Received",trade_assigned:"Trade assigned",review:"Under review",quote:"Quote issued",scheduled:"Scheduled",open:"Open",inprogress:"In progress",progress:"In progress",done:"Completed",complete:"Completed",completed:"Completed",closed:"Completed",verified:"Verified",priority1:"Priority 1",priority2:"Priority 2",priority3:"Priority 3"})[String(s||"").toLowerCase()]||clean(s||"Open");
const pdfName=s=>clean(s||"Project").replace(/[^a-z0-9_-]+/gi,"_").slice(0,65);
const getJsPdf=()=>window.jspdf&&window.jspdf.jsPDF;
function projectSnapshot(){
 if(typeof project==='undefined'||!project)return null;
 if(typeof window.collect==="function")window.collect();
 const p=project;
 return {p,rows:(p.plans||[]).flatMap(plan=>(plan.tasks||[]).map(task=>({plan,task,key:plan.id+"|"+task.id})))};
}
function startControls(){
 const open=byId("openProjectReportBuilder");
 if(open)open.addEventListener("click",()=>showBuilder());
 const all=byId("exportAllTasksPdf");
 if(all)all.addEventListener("click",()=>exportAll());
 const single=byId("exportSingleTaskPdf");
 if(single)single.addEventListener("click",()=>exportSingle());
 const selectAll=byId("reportSelectAll");
 if(selectAll)selectAll.addEventListener("change",()=>{
  document.querySelectorAll(".report-task-select").forEach(c=>c.checked=selectAll.checked);
  refreshSelectionCount();
 });
 const selected=byId("exportSelectedTasksPdf");
 if(selected)selected.addEventListener("click",()=>exportSelected());
 const builder=byId("projectReportBuilder");
 byId("closeProjectReportBuilder")?.addEventListener("click",()=>builder?.classList.add("hidden"));
 builder?.addEventListener("click",e=>{if(e.target===builder)builder.classList.add("hidden")});
 document.addEventListener("change",e=>{if(e.target.matches(".report-task-select"))refreshSelectionCount()});
}
function refreshSelectionCount(){
 const all=[...document.querySelectorAll(".report-task-select")];
 const chosen=all.filter(e=>e.checked).length;
 if(byId("selectedTasksCount"))byId("selectedTasksCount").textContent=chosen+" selected";
 if(byId("exportSelectedTasksPdf"))byId("exportSelectedTasksPdf").disabled=!chosen;
 if(byId("reportSelectAll"))byId("reportSelectAll").checked=all.length>0&&chosen===all.length;
}
function rowMap(){
 const shot=projectSnapshot();return shot?shot.rows:[];
}
function selectedRows(){
 const keys=new Set([...document.querySelectorAll(".report-task-select:checked")].map(el=>el.value));
 return rowMap().filter(row=>keys.has(row.key));
}
function showBuilder(){
 if(window.UCMapPeople?.isClient?.())return alert("Download URBANCARE published reports from the Tasks page.");
 const shot=projectSnapshot();if(!shot)return alert("Open a project first.");
 const body=byId("reportBuilderList");
 if(!body)return;
 body.replaceChildren();
 for(const row of shot.rows){
  const label=document.createElement("label");label.className="report-picker-row";
  const cb=document.createElement("input");cb.type="checkbox";cb.value=row.key;cb.className="report-builder-select";cb.checked=true;
  const text=document.createElement("span");text.textContent="#"+row.task.number+" · "+(row.task.title||"New observation")+" · "+row.plan.name;
  const badge=document.createElement("small");badge.textContent=statusName(row.task.status,row.task);
  label.append(cb,text,badge);body.append(label);
 }
 if(!shot.rows.length)body.textContent="No tasks in this project.";
 byId("projectReportBuilder").classList.remove("hidden");
 byId("reportBuilderTitle").textContent=shot.p.title||"Project report";
 byId("reportBuilderCount").textContent=shot.rows.length+" tasks available";
}
async function exportBuilder(){
 const chosen=new Set([...document.querySelectorAll(".report-builder-select:checked")].map(el=>el.value));
 const rows=rowMap().filter(x=>chosen.has(x.key));
 if(!rows.length)return alert("Select at least one task.");
 const title=clean(byId("reportCustomTitle")?.value)||"Project task report";
 await makeReport(rows,{title,scope:"selection",workScope:byId("reportScope")?.value||"",result:byId("reportResult")?.value||"",followup:byId("reportFollowup")?.value||""});
}
async function exportSelected(){const rows=selectedRows();if(!rows.length)return alert("Select one or more tasks using the checkboxes.");await makeReport(rows,{title:"Selected task report",scope:"selection"})}
async function exportAll(){const rows=rowMap();if(!rows.length)return alert("There are no tasks to report.");await makeReport(rows,{title:"Project task report",scope:"project"})}
async function exportSingle(){
 const shot=projectSnapshot();if(!shot)return alert("Open a project first.");
 const id=typeof selected!=='undefined'?selected:null;
 const found=shot.rows.find(r=>r.task.id===id&&(r.plan.id===openedPlanId||!openedPlanId));
 if(!found)return alert("Open the task you want to export.");
 await makeReport([found],{title:"Task #"+found.task.number+" report",scope:"task"});
}
async function imageJpeg(data){
 if(!data||typeof data!=="string"||!/^data:image\//.test(data))return null;
 return await new Promise(resolve=>{
  const img=new Image();img.onload=()=>{
   try{const max=1400,k=Math.min(1,max/Math.max(img.naturalWidth,img.naturalHeight));
    const canvas=document.createElement("canvas");canvas.width=Math.max(1,Math.round(img.naturalWidth*k));canvas.height=Math.max(1,Math.round(img.naturalHeight*k));
    const ctx=canvas.getContext("2d");ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);
    resolve({data:canvas.toDataURL("image/jpeg",0.83),w:canvas.width,h:canvas.height});
   }catch(e){resolve(null)}
  };img.onerror=()=>resolve(null);img.src=data;
 });
}
async function locationImage(plan,task){
 const base=await imageJpeg(plan.image);if(!base)return null;
 try{
  const img=new Image();img.src=base.data;await img.decode();
  const c=document.createElement("canvas");c.width=img.width;c.height=img.height;const ctx=c.getContext("2d");
  ctx.drawImage(img,0,0);const x=Math.max(0,Math.min(1,Number(task.x)||0))*c.width,y=Math.max(0,Math.min(1,Number(task.y)||0))*c.height;
  const r=Math.max(10,Math.min(c.width,c.height)*0.023);
  ctx.fillStyle="#d8ff00";ctx.strokeStyle="#181818";ctx.lineWidth=Math.max(2,r*0.18);ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fill();ctx.stroke();
  ctx.fillStyle="#111";ctx.font="bold "+Math.round(r)+"px Arial";ctx.textAlign="center";ctx.textBaseline="middle";ctx.fillText(String(task.number),x,y);
  return{data:c.toDataURL("image/jpeg",0.82),w:c.width,h:c.height};
 }catch(e){return base}
}

async function overviewImage(plan,taskList){
 const base=await imageJpeg(plan.image);if(!base)return null;
 try{
  const img=new Image();img.src=base.data;await img.decode();
  const canvas=document.createElement("canvas");canvas.width=img.width;canvas.height=img.height;
  const ctx=canvas.getContext("2d");ctx.drawImage(img,0,0);
  const radius=Math.max(9,Math.min(canvas.width,canvas.height)*0.018);
  for(const task of taskList){
   const x=Math.max(0,Math.min(1,Number(task.x)||0))*canvas.width,y=Math.max(0,Math.min(1,Number(task.y)||0))*canvas.height;
   ctx.fillStyle="#d8ff00";ctx.strokeStyle="#181818";ctx.lineWidth=Math.max(2,radius/5);
   ctx.beginPath();ctx.arc(x,y,radius,0,Math.PI*2);ctx.fill();ctx.stroke();
   ctx.fillStyle="#111";ctx.font="bold "+Math.round(radius*.95)+"px Arial";ctx.textAlign="center";ctx.textBaseline="middle";
   ctx.fillText(String(task.number),x,y);
  }
  return{data:canvas.toDataURL("image/jpeg",.83),w:canvas.width,h:canvas.height};
 }catch(e){return base}
}

async function loadAsset(path){
 try{
  const res=await fetch(path,{cache:"force-cache"});
  if(!res.ok)return null;const blob=await res.blob();
  const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(blob)});
  return imageJpeg(data);
 }catch(e){return null}
}
const loadPortrait=()=>loadAsset("./lukasz-portrait.png");
async function makeReport(rows,options){
 if(window.UCMapPeople?.isClient?.())return alert("Download URBANCARE published reports from the Tasks page.");
 const Pdf=getJsPdf();if(!Pdf)return alert("PDF generator did not load. Check your internet connection, refresh and try again.");
 const shot=projectSnapshot();if(!shot||!rows.length)return;
 const button=byId(options.scope==="task"?"exportSingleTaskPdf":options.scope==="project"?"exportAllTasksPdf":"exportSelectedTasksPdf");
 const old=button?.textContent;if(button){button.disabled=true;button.textContent="Generating PDF…"}
 try{
  // Capture a stable snapshot of the chosen tasks before any async image work.
  const selectedRows=rows.map(({plan,task})=>({plan:{id:plan.id,name:plan.name,image:plan.image},task:JSON.parse(JSON.stringify(task))}));
  const p={title:shot.p.title,client:shot.p.client,site:shot.p.site,service:shot.p.service,projectCode:shot.p.projectCode,projectNotes:shot.p.projectNotes};
  const reportNumber="UC-MAP-"+new Date().getFullYear()+"-"+String(Date.now()).slice(-6)+Math.random().toString(36).slice(2,4).toUpperCase();
  const doc=new Pdf({orientation:"portrait",unit:"mm",format:"a4",compress:true});
  const W=210,H=297,L=18,R=18,C=W-L-R;let y=0,page=0;
  const dark=[21,21,21],muted=[105,105,105],lime=[216,255,0];
  function safe(s){return clean(s).replace(/[^\x20-\x7e\u00a0-\u00ff]/g,ch=>({"—":"-","–":"-","•":"-","’":"'","“":'"',"”":'"',"✓":"Yes"}[ch]||" "))}
  function lines(s,width,size=9){doc.setFontSize(size);return doc.splitTextToSize(safe(s)||"—",width)}
  function footer(){
   doc.setDrawColor(220);doc.line(L,282,W-R,282);
   doc.setFont("helvetica","normal");doc.setFontSize(7.5);doc.setTextColor(...muted);
   doc.text("URBANCARE  /  EXTERIOR PROPERTY CARE",L,289);
   doc.text("Client report · "+new Date().toLocaleDateString("en-AU",{timeZone:"Australia/Sydney"}),W/2,289,{align:"center"});
   doc.text(String(page),W-R,289,{align:"right"});
  }
  function newPage(){
   if(page)footer();
   else page=0;
   if(page)doc.addPage();
   page++;y=19;
   doc.setFillColor(...lime);doc.rect(0,0,W,3,"F");
  }
  function ensure(height=15){if(y+height>277)newPage()}
  function section(name){ensure(14);doc.setFont("helvetica","bold");doc.setFontSize(10);doc.setTextColor(...dark);doc.text(safe(name).toUpperCase(),L,y);y+=7}
  function textBlock(s,size=9,indent=0,color=dark,lineHeight=4.7){
   if(!clean(s))return;
   const rows=lines(s,C-indent,size);doc.setFont("helvetica","normal");doc.setFontSize(size);doc.setTextColor(...color);
   for(const line of rows){ensure(lineHeight+1);doc.setFont("helvetica","normal");doc.setFontSize(size);doc.setTextColor(...color);doc.text(line,L+indent,y);y+=lineHeight}y+=2;
  }
  function labelValue(label,val){
   if(!clean(val))return;
   ensure(13);doc.setTextColor(...muted);doc.setFont("helvetica","bold");doc.setFontSize(8);doc.text(safe(label).toUpperCase(),L,y);y+=5;
   textBlock(val,9);
  }
  function line(){ensure(3);doc.setDrawColor(220);doc.line(L,y,W-R,y);y+=7}
  function picture(img,maxW,maxH){
   if(!img)return 0;
   const ratio=img.w/img.h;
   const w=Math.min(maxW,maxH*ratio),h=w/ratio;
   ensure(h+6);
   doc.addImage(img.data,"JPEG",L,y,w,h,undefined,"FAST");y+=h+5;return h;
  }
  // Quote-inspired cover: actual URBANCARE wordmark, document details and a compact project register.
  newPage();
  const green=[41,73,55],sage=[234,240,233],rule=[207,220,208],ink=[32,36,33],quiet=[96,112,101];
  const gap=8,half=(C-gap)/2;
  const brand=await loadAsset("./urbancare-wordmark.png");
  if(brand){
   const logoW=Math.min(75,19*brand.w/brand.h),logoH=logoW*brand.h/brand.w;
   doc.addImage(brand.data,"JPEG",L,12,logoW,logoH,undefined,"FAST");
  }else{
   doc.setFont("helvetica","bold");doc.setFontSize(24);doc.setTextColor(...ink);doc.text("URBANCARE",L,25);
  }
  doc.setFont("helvetica","normal");doc.setFontSize(8.2);doc.setTextColor(...quiet);
  doc.text("EXTERIOR PROPERTY CARE",L,34);
  doc.setFontSize(8);doc.text("urbancare.au  |  service@urbancare.au",L,39);

  // The report type sits opposite the wordmark, like in the quote template.
  doc.setFont("helvetica","bold");doc.setFontSize(15);doc.setTextColor(...green);
  const reportTitle=lines(options.title||"Project task report",half-2,15);
  reportTitle.forEach((t,i)=>doc.text(t,W-R,18+i*6.1,{align:"right"}));
  let headY=18+(reportTitle.length-1)*6.1+7;
  doc.setFont("helvetica","normal");doc.setFontSize(8.5);doc.setTextColor(...ink);
  doc.text(reportNumber,W-R,headY,{align:"right"});
  doc.setFontSize(8);doc.setTextColor(...quiet);
  doc.text("Issued "+new Date().toLocaleDateString("en-AU",{day:"numeric",month:"short",year:"numeric",timeZone:"Australia/Sydney"}),W-R,headY+5,{align:"right"});
  y=Math.max(46,headY+12);
  doc.setDrawColor(...rule);doc.setLineWidth(.55);doc.line(L,y,W-R,y);doc.setLineWidth(.2);
  y+=10;

  function coverLabel(label,x,at){
   doc.setFont("helvetica","bold");doc.setFontSize(7.8);doc.setTextColor(...quiet);doc.text(label,x,at);
  }
  function coverHeading(label){
   ensure(13);doc.setFont("helvetica","bold");doc.setFontSize(11);doc.setTextColor(...green);doc.text(label,L,y);y+=6.5;
  }
  coverLabel("PROJECT",L,y);y+=7;
  doc.setFont("helvetica","bold");doc.setTextColor(...ink);
  const projectTitle=lines(p.title||"Untitled project",C,18);
  projectTitle.forEach(t=>{ensure(8);doc.text(t,L,y);y+=7.4});
  y+=3;

  // Two columns with wrapping and variable row heights; no fixed-height metadata box.
  for(const pair of [
   [["CLIENT / VENUE",p.client],["SITE",p.site]],
   [["SERVICE",p.service],["REFERENCE",p.projectCode]]
  ]){
   const cells=pair.map(([label,value])=>{
    doc.setFont("helvetica","normal");
    return {label,rows:lines(clean(value)||"Not provided",half-2,10)};
   });
   // Paginate exceptionally long metadata without clipping or losing text.
   let offset=0,remaining=Math.max(...cells.map(c=>c.rows.length));
   while(remaining>0){
    ensure(17);
    const take=Math.min(remaining,Math.max(1,Math.floor((275-y-8)/4.8)));
    cells.forEach((cell,i)=>{
     const x=L+i*(half+gap);
     if(offset===0||cell.rows.length>offset)coverLabel(cell.label+(offset?" (CONT.)":""),x,y);
     doc.setFont("helvetica","normal");doc.setFontSize(10);doc.setTextColor(...ink);
     cell.rows.slice(offset,offset+take).forEach((t,j)=>doc.text(t,x,y+6+j*4.8));
    });
    y+=8+take*4.8;offset+=take;remaining-=take;
    if(remaining>0)newPage();
   }
  }
  y+=2;ensure(15);doc.setDrawColor(...rule);doc.line(L,y,W-R,y);y+=10;
  coverHeading("Report overview");
  textBlock("This report records the selected project tasks, including observations, checklists, photographic evidence and marked plan locations.",9.5,0,ink,4.8);

  // All metrics refer only to the task selection, including single-task exports.
  const counts={Completed:0,"In progress":0,Open:0,Other:0};
  for(const {task} of selectedRows){
   const state=statusName(task.status,task);
   if(Object.prototype.hasOwnProperty.call(counts,state))counts[state]++;else counts.Other++;
  }
  const metrics=[["TASKS INCLUDED",selectedRows.length],["COMPLETED",counts.Completed],["IN PROGRESS",counts["In progress"]],["OPEN",counts.Open]];
  if(counts.Other)metrics.push(["OTHER",counts.Other]);
  ensure(28);
  const metricW=C/metrics.length;
  doc.setFillColor(...sage);doc.rect(L,y,C,23,"F");
  doc.setFillColor(...green);doc.rect(L,y,1.3,23,"F");
  metrics.forEach(([label,n],i)=>{
   const x=L+i*metricW+5;
   if(i){doc.setDrawColor(...rule);doc.line(L+i*metricW,y+4,L+i*metricW,y+19)}
   doc.setFont("helvetica","bold");doc.setFontSize(7.1);doc.setTextColor(...quiet);doc.text(label,x,y+7.5);
   doc.setFontSize(17);doc.setTextColor(...green);doc.text(String(n),x,y+17.8);
  });
  y+=33;

  for(const [heading,value] of [["Scope of work",options.workScope],["Completion / result",options.result],["Recommended follow-up",options.followup]]){
   if(clean(value)){coverHeading(heading);textBlock(value,9,0,ink,4.8)}
  }

  // Register: repeat the section and column headers whenever it continues onto another page.
  const numX=L+3,taskX=L+20,statusX=W-R-3,statusW=36;
  function registerHeader(continued=false,minRowH=13){
   ensure(16+minRowH);
   coverHeading(continued?"Task register (continued)":"Task register");
   doc.setFillColor(...sage);doc.rect(L,y,C,9,"F");
   doc.setFont("helvetica","bold");doc.setFontSize(8);doc.setTextColor(...green);
   doc.text("NO.",numX,y+5.8);doc.text("TASK / PLAN",taskX,y+5.8);doc.text("STATUS",statusX,y+5.8,{align:"right"});
   y+=9;
  }
  let registerStarted=false;
  for(const {plan,task} of selectedRows){
   doc.setFont("helvetica","bold");
   const taskLines=lines(task.title||"New observation",C-65,9.5);
   doc.setFont("helvetica","normal");
   const planLines=clean(plan.name)?lines(plan.name,C-65,8):[];
   const state=statusName(task.status,task),stateLines=lines(state,statusW,8.5);
   const rowH=Math.max(13,5+taskLines.length*4.6+planLines.length*4+2,5+stateLines.length*4.4);
   if(!registerStarted){registerHeader(false,rowH);registerStarted=true}
   else if(y+rowH>277){newPage();registerHeader(true,rowH)}
   // Task titles are bounded by the app; wrap long text instead of silently cutting it off.
   doc.setFont("helvetica","bold");doc.setFontSize(9);doc.setTextColor(...ink);doc.text("#"+safe(task.number),numX,y+5.4);
   doc.setFontSize(9.5);
   taskLines.forEach((t,j)=>doc.text(t,taskX,y+5.4+j*4.6));
   doc.setFont("helvetica","normal");doc.setFontSize(8);doc.setTextColor(...quiet);
   planLines.forEach((t,j)=>doc.text(t,taskX,y+5.4+taskLines.length*4.6+j*4));
   const stateColor=state==="Completed"?[41,95,63]:state==="In progress"?[125,86,25]:quiet;
   doc.setFont("helvetica","bold");doc.setFontSize(8.5);doc.setTextColor(...stateColor);
   stateLines.forEach((t,j)=>doc.text(t,statusX,y+5.4+j*4.4,{align:"right"}));
   y+=rowH;doc.setDrawColor(...rule);doc.line(L,y,W-R,y);
  }
  // If a short register leaves enough space, include a marked plan preview on the cover.
  // Never create another page solely for this optional preview.
  const firstPlan=selectedRows[0].plan;
  if(page===1&&firstPlan.image&&selectedRows.every(row=>row.plan.id===firstPlan.id&&row.plan.image===firstPlan.image)&&277-y>=54){
   const markedPlan=await overviewImage(firstPlan,selectedRows.map(row=>row.task));
   if(markedPlan){
    y+=9;coverHeading(selectedRows.length===1?"Task location on plan":"Task locations on plan");
    const maxH=Math.min(63,275-y),w=Math.min(C,maxH*markedPlan.w/markedPlan.h),h=w*markedPlan.h/markedPlan.w;
    doc.addImage(markedPlan.data,"JPEG",L+(C-w)/2,y,w,h,undefined,"FAST");
    y+=h+2;
   }
  }
  // Each task begins on a fresh page, with an evidence timeline and plan location.
  for(const {plan,task} of selectedRows){
   newPage();
   doc.setFillColor(...lime);doc.roundedRect(L,y,27,13,2,2,"F");doc.setTextColor(...dark);doc.setFont("helvetica","bold");doc.setFontSize(12);doc.text("#"+String(task.number),L+5,y+8.7);
   doc.setFont("helvetica","bold");doc.setFontSize(14);
   const tlines=lines(task.title||"New observation",C-35,14);
   doc.text(tlines,L+35,y+6);y+=Math.max(19,tlines.length*6+7);
   line();
   labelValue("Plan",plan.name);
   const info=["Status: "+statusName(task.status,task),"Priority: "+clean(task.priority||"Normal"),"Inspection category: "+clean(task.category||"General observation")];
   textBlock(info.join("   |   "),8.3,0,muted);
   if(task.requesterId){if((typeof fmStageIndex!=="function"||fmStageIndex(task)>=2)&&clean(task.assignedTrade))labelValue("Assigned trade / contractor",task.assignedTrade);if((typeof fmStageIndex!=="function"||fmStageIndex(task)>=3)&&clean(task.scheduledDate))labelValue("Scheduled visit",typeof fmDateLabel==="function"?fmDateLabel(task):[task.scheduledDate,task.scheduledTime].filter(Boolean).join(" "));}
   if(clean(task.notes)){section("Observation / scope");textBlock(task.notes,9)}
   const marked=await locationImage(plan,task);
   if(marked){section("Location on plan");picture(marked,104,76)}
   if((task.checklist||[]).length){section("Checklist");for(const item of task.checklist){ensure(8);doc.setFont("helvetica","normal");doc.setFontSize(9);doc.setTextColor(...dark);textBlock((item.done?"[x] ":"[ ] ")+clean(item.text),9)}}

   // Only photographs explicitly tagged by the operator appear in before/after comparisons.
   const before=(task.activity||[]).filter(ev=>ev.type==="photo"&&ev.phase==="before"&&ev.image);
   const after=(task.activity||[]).filter(ev=>ev.type==="photo"&&ev.phase==="after"&&ev.image);
   if(before.length||after.length){
    section("Before & after evidence");
    for(let i=0;i<Math.max(before.length,after.length);i++){
     ensure(80);const top=y;
     const first=before[i]?await imageJpeg(before[i].image):null;
     const second=after[i]?await imageJpeg(after[i].image):null;
     for(const [pic,x,label] of [[first,L,"BEFORE"],[second,L+90,"AFTER"]]){
      doc.setFont("helvetica","bold");doc.setFontSize(8);doc.setTextColor(...muted);doc.text(label,x,top);
      if(pic){
       const w=Math.min(82,65*pic.w/pic.h),h=w*pic.h/pic.w;
       doc.addImage(pic.data,"JPEG",x,top+5,w,h,undefined,"FAST");
      }else{doc.setDrawColor(210);doc.rect(x,top+5,82,62);doc.setFont("helvetica","normal");doc.setFontSize(8);doc.text("No photo recorded",x+5,top+35)}
     }
     y=top+73;
    }
   }
   const events=[...(task.activity||[])];
   if(task.photo)events.push({id:"legacy",type:"photo",image:task.photo,text:"Original task photo",created:task.created||0});
   events.sort((a,b)=>(a.created||0)-(b.created||0));
   if(events.length){
    section("Task activity");
    for(const ev of events){
     const type=ev.type==="note"?"COMMENT":ev.type==="photo"?(ev.phase==="before"?"BEFORE PHOTO":ev.phase==="after"?"AFTER PHOTO":"PHOTO"):ev.type==="video"?"VIDEO":ev.type==="file"?"ATTACHMENT":ev.type==="link"?"LINK":"ACTIVITY";
     ensure(12);doc.setFont("helvetica","bold");doc.setFontSize(8);doc.setTextColor(...dark);doc.text(type,L,y);
     doc.setFont("helvetica","normal");doc.setTextColor(...muted);doc.setFontSize(7.5);doc.text(safe(dateTime(ev.created)),W-R,y,{align:"right"});y+=5.5;
     if(ev.text)textBlock(ev.text,9);
     if(ev.type==="link"&&ev.url)textBlock(ev.url,8,0,muted);
     if(ev.type==="file"||ev.type==="video")textBlock((ev.fileName||"Attached media")+" (original attachment retained in project)",8,0,muted);
     if(ev.type==="photo"&&ev.image){const image=await imageJpeg(ev.image);picture(image,126,94)}
     ensure(5);doc.setDrawColor(232);doc.line(L,y,W-R,y);y+=7;
    }
   }else{section("Task activity");textBlock("No comments or photographs recorded.",9,0,muted)}
  }
  if(selectedRows.length>1){
   newPage();
   doc.setFont("helvetica","bold");doc.setFontSize(17);doc.setTextColor(...dark);doc.text("TASK LOCATION OVERVIEW",L,y);y+=13;
   textBlock("Selected task locations are shown on their source drawings. Numbered markers correspond to the task records in this report.",9,0,muted);
   const grouped=new Map();
   for(const row of selectedRows){
    const key=row.plan.name+"||"+row.plan.image?.slice(0,60);
    if(!grouped.has(key))grouped.set(key,{plan:row.plan,tasks:[]});
    grouped.get(key).tasks.push(row.task);
   }
   for(const {plan,tasks} of grouped.values()){
    ensure(28);section(plan.name);
    const img=await overviewImage(plan,tasks);
    if(img)picture(img,C,150);
    else textBlock("No drawing image available for this plan.",9,0,muted);
    textBlock(tasks.map(t=>"#"+t.number+" "+(t.title||"New observation")).join("   |   "),8,0,muted);
    line();
   }
  }

  // Standard URBANCARE client-report final page and sign-off.
  newPage();
  doc.setDrawColor(...dark);doc.setLineWidth(2);doc.line(L,26,W-R,26);doc.setLineWidth(0.2);
  doc.setFont("helvetica","bold");doc.setFontSize(24);doc.setTextColor(...dark);doc.text("URBANCARE",L,39);
  doc.setFont("helvetica","normal");doc.setFontSize(9);doc.setTextColor(...muted);doc.text("EXTERIOR PROPERTY CARE",W-R,39,{align:"right"});
  y=81;doc.setFont("helvetica","bold");doc.setFontSize(18);doc.setTextColor(...dark);
  doc.text("Thank you for choosing URBANCARE.",L,y);y+=14;
  textBlock("We appreciate the opportunity to assist with the maintenance and presentation of your property.",11,0,dark,6);
  y+=6;textBlock("For ongoing exterior cleaning, inspection or maintenance services, please contact URBANCARE.",10,0,dark,5.5);
  y=226;doc.setDrawColor(170);doc.line(L,y,W-R,y);y+=12;
  const portrait=await loadPortrait();
  if(portrait){try{doc.addImage(portrait.data,"JPEG",L,y,24,27,undefined,"FAST")}catch(e){}}
  const sx=L+(portrait?32:0);doc.setTextColor(...dark);doc.setFont("helvetica","normal");doc.setFontSize(9);doc.text("Thank you,",sx,y+5);
  doc.setFont("helvetica","bold");doc.setFontSize(11);doc.text("Lukasz Gawrych",sx,y+12);
  doc.setFont("helvetica","normal");doc.setFontSize(8.5);doc.text("Owner & Operator  |  URBANCARE Exterior Property Care",sx,y+18);doc.text("urbancare.au   |   service@urbancare.au",sx,y+24);
  y=271;doc.setFont("helvetica","normal");doc.setFontSize(7);doc.setTextColor(...muted);
  doc.text(lines("This report records the observations and work described by URBANCARE. Photographs illustrate selected areas only and do not certify all site conditions. This document is not an engineering, compliance or safety certification.",C,7),L,y);
  footer();
  const filename="URBANCARE_"+reportNumber+"_"+pdfName(p.title)+"_"+(options.scope==="task"?"Task_"+selectedRows[0].task.number:options.scope==="project"?"All_Tasks":"Selected_Tasks")+".pdf";
  doc.save(filename);
  if(window.UCCloud?.isConnected()){
   try{
    const result=await window.UCCloud.archivePdf(doc.output("blob"),{
     source:"map_tasks",sourceReportId:(shot.p.id||"project")+":"+crypto.randomUUID(),
     projectId:shot.p.id,projectName:p.title,title:options.title||"Project task report",
     reportNumber,
     clientName:p.client,site:p.site,service:p.service,status:"final",
     taskCount:selectedRows.length,taskNumbers:selectedRows.map(x=>x.task.number)
    });
    if(!result.saved)alert("PDF downloaded, but not archived: "+result.reason);
   }catch(error){alert("PDF downloaded. Cloud archive failed: "+error.message+"\\nUse the downloaded PDF as your backup.");}
  }else{
   const note=document.querySelector("[data-cloud-status]");
   if(note)note.textContent="PDF downloaded locally. Connect archive to sync future reports to BPL.";
  }
 }catch(error){console.error("URBANCARE report export failed",error);alert("Could not create the PDF: "+(error.message||error))}
 finally{if(button){button.disabled=false;button.textContent=old}}
}
document.addEventListener("DOMContentLoaded",()=>{
 startControls();
 byId("builderExportPdf")?.addEventListener("click",async()=>{
  const checked=new Set([...document.querySelectorAll(".report-builder-select:checked")].map(x=>x.value));
  const rows=rowMap().filter(x=>checked.has(x.key));
  if(!rows.length)return alert("Choose at least one task.");
  await makeReport(rows,{title:clean(byId("reportCustomTitle")?.value)||"Project task report",scope:"selection",workScope:byId("reportScope")?.value||"",result:byId("reportResult")?.value||"",followup:byId("reportFollowup")?.value||""});
 });
});
window.URBANCARE_REPORTS={showBuilder,exportAll,exportSelected,exportSingle,refreshSelectionCount,makeReport};
})();