/* Publishes existing URBANCARE Site Reports without changing the original local PDFs.
   Converts the same rendered report paper to PDF, then archives the PDF privately. */
(function(){
"use strict";
const $=id=>document.getElementById(id);
const basename=s=>String(s||"report").replace(/[^a-z0-9_-]+/gi,"_").slice(0,60);
async function publishReport(kind){
 const completion=kind==="completion";
 const btn=$(completion?"tcPublishCloud":"inspectionPublishCloud");
 if(btn?.disabled)return;
 const original=btn.textContent;btn.disabled=true;btn.textContent="Preparing PDF…";
 let stage,wrapper;
 try{
  if(!window.UCCloud)throw Error("Cloud library did not load.");
  await window.UCCloud.init();
  if(!window.UCCloud.isConnected())await window.UCCloud.connect();
  if(!window.UCCloud.isConnected())throw Error("Connect your URBANCARE owner account first to publish a report.");
  if(!window.html2pdf)throw Error("PDF renderer did not load. Check internet connection.");
  const data=completion?completionCurrent:current;
  if(!data)throw Error("Open a report first.");
  if(!(data.client||"").trim())throw Error("Enter a client or venue first.");
  // Save the original IndexedDB record. Never replace it with cloud output.
  if(completion){await saveCompletion();completionPaper()}else{await saveCurrent();makePaper()}
  const paper=$("paper");
  const photos=[...paper.querySelectorAll("img")];
  await Promise.all(photos.map(img=>img.complete?Promise.resolve():new Promise(resolve=>{img.onload=resolve;img.onerror=resolve})));
  if(photos.some(img=>!img.naturalWidth))throw Error("Some images are missing. Review the report photographs first.");
  wrapper=document.createElement("div");wrapper.style.cssText="position:fixed;left:-20000px;top:0;z-index:-1;width:790px;height:auto;overflow:visible;pointer-events:none";
  stage=document.createElement("div");stage.className="uc-publish-stage";
  stage.appendChild(paper.firstElementChild.cloneNode(true));
  wrapper.append(stage);document.body.append(wrapper);
  const filename="URBANCARE_"+basename(data.number)+"_"+basename(data.client)+".pdf";
  btn.textContent="Building report PDF…";
  const pdf=await window.html2pdf().set({
   margin:[13,12,14,12],filename,
   image:{type:"jpeg",quality:0.93},
   html2canvas:{scale:1.7,backgroundColor:"#ffffff",useCORS:true,logging:false},
   jsPDF:{unit:"mm",format:"a4",orientation:"portrait",compress:true},
   pagebreak:{mode:["css","legacy"],before:[".cp-closing",".last-report-page"]}
  }).from(stage).outputPdf("blob");
  if(!pdf||pdf.size<2000)throw Error("PDF output is empty.");
  btn.textContent="Uploading secure archive…";
  const result=await window.UCCloud.archivePdf(pdf,{
   source:"reports",sourceReportId:String(data.id)+":"+Date.now(),reportNumber:data.number,
   clientName:data.client,site:data.site,service:data.service||data.type,
   title:completion?"Task Completion Report":"Site Inspection Report",status:String(data.status).toLowerCase()==="final"?"final":"draft",
   date:data.date,taskCount:completion?1:(data.findings||[]).length
  });
  if(!result.saved)throw Error(result.reason||"Cloud save failed");
  // Download the exact PDF uploaded to the archive.
  const url=URL.createObjectURL(pdf);const a=document.createElement("a");a.href=url;a.download=filename;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),15000);
  alert("Report saved in the private URBANCARE archive and downloaded.\nIt is now visible in the Reports register on BPL.");
  await window.UCCloud.renderArchive();
 }catch(e){alert("Report was not published: "+e.message)}
 finally{wrapper?.remove();btn.disabled=false;btn.textContent=original}
}
document.addEventListener("DOMContentLoaded",()=>{
 $("inspectionPublishCloud")?.addEventListener("click",()=>publishReport("inspection"));
 $("tcPublishCloud")?.addEventListener("click",()=>publishReport("completion"));
 $("connectReportCloud")?.addEventListener("click",()=>window.UCCloud?.connect());
});
})();