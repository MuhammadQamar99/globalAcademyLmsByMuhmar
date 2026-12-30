/* Global Academy — study library. Public visitors see published resources only.
   The same explicitly granted administrator/editor role as answer keys manages notes. */
const Notes = (() => {
  "use strict";
  const esc = v => String(v ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c]));
  const $ = (s,r=document)=>r.querySelector(s);
  const kinds = {mcq:"MCQ practice",notes:"Notes",worksheet:"Worksheet",past_paper:"Past paper",other:"Other resource"};
  const types = {pdf:"application/pdf",docx:"application/vnd.openxmlformats-officedocument.wordprocessingml.document",xlsx:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",pptx:"application/vnd.openxmlformats-officedocument.presentationml.presentation",csv:"text/csv",jpg:"image/jpeg",jpeg:"image/jpeg",png:"image/png"};
  const maxSize = 20*1024*1024;
  let state={classes:[],subjects:[],answerKeyEditor:false}, rows=[], error="", editId=null, busy=false;
  let publicFilter={cid:"",sid:"",chapter:"",kind:"",search:""};
  let adminFilter={cid:"",sid:"",chapter:"",kind:"",search:""};
  const str=v=>String(v??"");
  const same=(a,b)=>str(a)===str(b);
  const subject=id=>state.subjects.find(s=>same(s.id,id));
  const className=id=>state.classes.find(c=>same(c.id,id))?.name||"Unknown class";
  const subjectName=id=>subject(id)?.name||"Unknown subject";
  const isEditor=()=>Auth.isSignedIn()&&state.answerKeyEditor;
  const notify=(msg,kind="success")=>{
    const el=$("#notesMessage");
    if(el){el.textContent=msg;el.className="notes-message "+(kind==="error"?"notes-error":"notes-success");el.hidden=false;}
  };
  const ordered=arr=>[...arr].sort((a,b)=>str(a.name).localeCompare(str(b.name),undefined,{numeric:true}));
  const option=(v,label,selected)=>`<option value="${esc(v)}" ${same(v,selected)?"selected":""}>${esc(label)}</option>`;
  const classOpts=(sel,blank=true)=> (blank?option("","All classes",sel):option("","Select class",sel))+
    ordered(state.classes).map(c=>option(c.id,c.name,sel)).join("");
  const subjectOpts=(cid,sel,blank=true)=>option("",blank?"All subjects":"Select subject",sel)+
    ordered(state.subjects.filter(s=>!cid?blank:same(s.class_id,cid))).map(s=>option(s.id,cid?s.name:className(s.class_id)+" · "+s.name,sel)).join("");
  const kindOpts=(sel,blank=true)=>(blank?option("","All resource types",sel):"")+Object.entries(kinds).map(([id,n])=>option(id,n,sel)).join("");
  const fileLabel=n=>str(n.file_name).split(".").pop().toUpperCase();
  const sizeLabel=b=>Number(b)>=1024*1024?(Number(b)/1024/1024).toFixed(1)+" MB":Math.max(1,Math.round(Number(b)/1024))+" KB";
  const isPreview=n=>["application/pdf","image/jpeg","image/png"].includes(n.file_type);
  const visible=admin=>rows.filter(n=>subject(n.subject_id)&&(admin&&isEditor()||n.published));
  function scoped(admin,f){
    return visible(admin).filter(n=>(!f.cid||same(subject(n.subject_id)?.class_id,f.cid))&&(!f.sid||same(n.subject_id,f.sid)));
  }
  function filtered(admin,f) {
    const q=f.search.trim().toLowerCase();
    return scoped(admin,f).filter(n=>(!f.chapter||same(n.chapter,f.chapter))&&(!f.kind||n.kind===f.kind)&&
      (!q||[n.title,n.chapter,n.description,n.file_name,kinds[n.kind],subjectName(n.subject_id),className(subject(n.subject_id)?.class_id)].some(x=>str(x).toLowerCase().includes(q))))
      .sort((a,b)=>className(subject(a.subject_id)?.class_id).localeCompare(className(subject(b.subject_id)?.class_id),undefined,{numeric:true})||
      subjectName(a.subject_id).localeCompare(subjectName(b.subject_id))||str(a.chapter).localeCompare(str(b.chapter),undefined,{numeric:true})||str(a.title).localeCompare(str(b.title)));
  }
  async function load(s) {
    state=s; error="";
    try {rows=await DB.list("study_notes");} catch(e){error=e.message||"Study notes could not be loaded.";rows=[];}
  }
  function signOut(){editId=null;rows=rows.filter(n=>n.published);state.answerKeyEditor=false;}
  function filters(admin) {
    const f=admin?adminFilter:publicFilter;
    if(f.cid&&!state.classes.some(c=>same(c.id,f.cid))){f.cid="";f.sid="";f.chapter="";}
    if(f.sid&&!state.subjects.some(s=>same(s.id,f.sid)&&(!f.cid||same(s.class_id,f.cid)))){f.sid="";f.chapter="";}
    const chapters=[...new Set(scoped(admin,f).map(n=>n.chapter))].sort((a,b)=>str(a).localeCompare(str(b),undefined,{numeric:true}));
    if(!chapters.includes(f.chapter))f.chapter="";
    return `<div class="notes-filters">
      <div class="field"><label for="noteFilterClass">Class</label><select class="input" id="noteFilterClass" data-note-filter="cid">${classOpts(f.cid)}</select></div>
      <div class="field"><label for="noteFilterSubject">Subject</label><select class="input" id="noteFilterSubject" data-note-filter="sid">${subjectOpts(f.cid,f.sid)}</select></div>
      <div class="field"><label for="noteFilterChapter">Chapter</label><select class="input" id="noteFilterChapter" data-note-filter="chapter">${option("","All chapters",f.chapter)}${chapters.map(c=>option(c,c,f.chapter)).join("")}</select></div>
      <div class="field"><label for="noteFilterKind">Resource type</label><select class="input" id="noteFilterKind" data-note-filter="kind">${kindOpts(f.kind)}</select></div>
      <div class="field notes-search"><label for="noteSearch">Search</label><input class="input" id="noteSearch" data-note-search type="search" placeholder="Search title, chapter or subject" value="${esc(f.search)}"></div>
    </div>`;
  }
  function card(n,admin) {
    const s=subject(n.subject_id);
    return `<article class="card notes-card"><div class="card-body">
      <div class="notes-card-top"><span class="badge ${n.kind==="mcq"?"gold":"blue"}">${esc(kinds[n.kind]||"Resource")}</span>${admin?`<span class="badge ${n.published?"green":"gray"}">${n.published?"Published":n.submitted_by?"Teacher draft":"Draft"}</span>`:""}</div>
      <h3>${esc(n.title)}</h3><div class="notes-meta">${esc(className(s?.class_id))} · ${esc(s?.name)} · ${esc(n.chapter)}</div>
      ${n.description?`<p class="notes-description">${esc(n.description)}</p>`:""}
      <div class="notes-file"><span aria-hidden="true">📄</span><div><strong>${esc(n.file_name)}</strong><div class="card-note">${esc(fileLabel(n))} · ${sizeLabel(n.file_size)}</div></div></div>
      <div class="notes-actions">${isPreview(n)?`<button type="button" class="btn btn-ghost btn-sm" data-note-act="preview" data-note-id="${esc(n.id)}">View</button>`:""}<button type="button" class="btn gold btn-sm" data-note-act="download" data-note-id="${esc(n.id)}">Download</button></div>
      ${admin?`<div class="notes-admin-actions"><button type="button" class="btn btn-ghost btn-sm" data-note-act="edit" data-note-id="${esc(n.id)}">Edit details</button><button type="button" class="btn btn-ghost btn-sm" data-note-act="toggle" data-note-id="${esc(n.id)}">${n.published?"Unpublish":"Publish"}</button><button type="button" class="btn btn-ghost btn-sm notes-delete" data-note-act="delete" data-note-id="${esc(n.id)}">Delete</button></div>`:""}
    </div></article>`;
  }
  function listHTML(admin) {
    if(error)return `<div class="card"><div class="empty">Unable to load the library. Please refresh and try again.${admin?" "+esc(error):""}</div></div>`;
    const f=admin?adminFilter:publicFilter;
    const items=filtered(admin,f);
    if(!items.length)return `<div class="card"><div class="empty">${visible(admin).length?"No resources match these filters. Try a different class, subject or chapter.":admin?"No resources yet. Upload your first notes or MCQ file above.":"Your teachers haven't published study resources yet. Check back soon."}</div></div>`;
    return `<div class="notes-count" role="status">${items.length} resource${items.length===1?"":"s"}</div><div class="notes-grid">${items.map(n=>card(n,admin)).join("")}</div>`;
  }
  function formHTML(){
    const n=editId&&rows.find(n=>same(n.id,editId));
    if(!n)editId=null;
    const cid=n?subject(n.subject_id)?.class_id:"";
    return `<section class="card notes-upload"><div class="card-head"><h3>${n?"Edit resource details":"Upload study resources"}</h3><span class="card-note">Admin only</span></div><div class="card-body">
      <form id="notesUploadForm">
        <div class="notes-form-grid">
          <div class="field"><label for="noteClass">Class</label><select class="input" id="noteClass" name="class_id" required>${classOpts(cid,false)}</select></div>
          <div class="field"><label for="noteSubject">Subject</label><select class="input" id="noteSubject" name="subject_id" required>${subjectOpts(cid,n?.subject_id||"",false)}</select></div>
          <div class="field"><label for="noteChapter">Chapter / unit</label><input class="input" name="chapter" id="noteChapter" required maxlength="100" placeholder="e.g. Chapter 6 or Full book" value="${esc(n?.chapter||"")}"></div>
          <div class="field"><label for="noteKind">Resource type</label><select class="input" name="kind" id="noteKind">${kindOpts(n?.kind||"mcq",false)}</select></div>
          <div class="field notes-span"><label for="noteTitle">Title ${n?"":"(optional — defaults to file name)"}</label><input class="input" name="title" id="noteTitle" maxlength="180" ${n?"required":""} placeholder="e.g. Chapter 6 MCQ practice" value="${esc(n?.title||"")}"></div>
          <div class="field notes-span"><label for="noteDescription">Description (optional)</label><textarea class="input" name="description" id="noteDescription" maxlength="2000" rows="2" placeholder="What students should practise">${esc(n?.description||"")}</textarea></div>
          ${n?`<div class="notes-span card-note">Current file: ${esc(n.file_name)}. To replace the file, upload a new resource, then remove this one.</div>`:`<div class="field notes-span"><label for="noteFiles">Choose file(s)</label><input class="input notes-file-input" id="noteFiles" name="files" type="file" multiple required accept=".pdf,.docx,.xlsx,.pptx,.csv,.jpg,.jpeg,.png"><small class="card-note">PDF, Word, Excel, PowerPoint, CSV or images. Up to 20 MB each, 10 files at a time. All selected files use the same class, subject and chapter.</small></div>`}
        </div>
        ${!n?`<p class="card-note">Drafts stay private to authorized administrators. Published resources are available to visitors on the LMS.</p>`:""}
        <div class="notes-actions">
          ${n?`<button type="submit" class="btn gold" value="edit">Save changes</button><button type="button" class="btn btn-ghost" data-note-act="cancel-edit">Cancel</button>`:`<button type="submit" class="btn btn-ghost" value="draft">Save as draft</button><button type="submit" class="btn gold" value="publish">Upload &amp; publish</button>`}
        </div>
      </form>
      <p class="card-note">Need another subject? Add it under Admin → Classes &amp; Subjects first.</p>
    </div></section>`;
  }
  function content(admin) {
    if(admin&&!isEditor())return '<div class="card"><div class="empty">Only authorized LMS administrators can manage study resources.</div></div>';
    return `<div id="notesView" data-notes-admin="${admin?"yes":"no"}">
      ${admin?`<div class="page-head"><div><h2>Notes &amp; MCQ library</h2><div class="sub">Publish class- and subject-specific materials for your students.</div></div><a href="#/notes" class="btn btn-ghost btn-sm">Student view →</a></div>`:`<div class="page-head"><div><h1>📚 Notes &amp; MCQs</h1><div class="sub">Find chapter-wise practice, revision notes and worksheets shared by your teachers.</div></div></div>`}
      <div id="notesMessage" class="notes-message" role="status" aria-live="polite" hidden></div>
      ${admin&&!error?formHTML():""}
      <section class="card"><div class="card-head"><h3>${admin?"Manage resources":"Find study resources"}</h3><span class="card-note">${visible(admin).length} ${admin?"total":"published"} resources</span></div><div class="card-body" id="notesFilters">${filters(admin)}</div></section>
      <div id="notesList">${listHTML(admin)}</div></div>`;
  }
  function rerender(admin){const el=$("#notesView");if(el&&el.dataset.notesAdmin===(admin?"yes":"no"))el.outerHTML=content(admin);}
  function refilter(admin,refreshFilters){
    if(refreshFilters&&$("#notesFilters"))$("#notesFilters").innerHTML=filters(admin);
    if($("#notesList"))$("#notesList").innerHTML=listHTML(admin);
  }
  function fileInfo(file){
    let ext=file.name.split(".").pop().toLowerCase();const mime=types[ext];
    if(!mime||!file.size||file.size>maxSize||file.name.length>255)throw new Error("Unsupported, empty, oversized or overly long file name: "+file.name+". Use a supported format up to 20 MB.");
    if(ext==="jpeg")ext="jpg";
    return {ext,mime};
  }
  function metadata(form){
    const f=form.elements,cid=f.class_id.value,sid=f.subject_id.value;
    if(!cid||!sid||!same(subject(sid)?.class_id,cid))throw new Error("Select a class and a subject belonging to that class.");
    const chapter=f.chapter.value.trim(),title=f.title.value.trim(),description=f.description.value.trim(),kind=f.kind.value;
    if(!chapter||chapter.length>100||title.length>180||description.length>2000||!kinds[kind])throw new Error("Enter valid chapter, resource type and optional title/description.");
    return {subject_id:Number(sid),chapter,title,description,kind,updated_at:new Date().toISOString()};
  }
  async function save(form,action){
    if(busy||!isEditor())return;
    let data,files;
    try{
      data=metadata(form);files=[...(form.elements.files?.files||[])];
      if(editId&&!data.title)throw new Error("Title is required.");
      if(!editId){if(!files.length||files.length>10)throw new Error("Choose 1–10 files.");files.forEach(fileInfo);}
    }catch(e){notify(e.message,"error");return;}
    busy=true;form.querySelectorAll("button").forEach(b=>b.disabled=true);
    try{
      if(editId){
        await DB.update("study_notes",{id:editId},data);editId=null;
        await load(state);rerender(true);notify("Resource details saved.");return;
      }
      const failures=[];let uploaded=0;
      for(const file of files){
        const {ext,mime}=fileInfo(file),id=crypto.randomUUID(),path=id+"."+ext;
        const base=file.name.replace(/\.[^.]+$/,"");
        const title=(data.title?(files.length>1?data.title+" — "+base:data.title):base).slice(0,180).trim()||"Study resource";
        try{
          await DB.uploadNoteFile(path,file,mime);
          try{
            await DB.insert("study_notes",{...data,id,title,file_path:path,file_name:file.name,file_type:mime,file_size:file.size,published:action==="publish"});
          }catch(e){try{await DB.removeUnlinkedNoteFile(path);}catch(_){}throw e;}
          uploaded++;
        }catch(e){failures.push(file.name+": "+e.message);}
      }
      await load(state);
      if(uploaded){rerender(true);notify(uploaded+" resource"+(uploaded===1?"":"s")+(action==="publish"?" uploaded and published.":" saved as draft.")+(failures.length?" Failed: "+failures.join("; "):""),failures.length?"error":"success");}
      else notify("No files uploaded. "+failures.join("; "),"error");
    }catch(e){notify(e.message||"Save failed.","error");}
    finally{busy=false;form.querySelectorAll("button").forEach(b=>b.disabled=false);}
  }
  async function openFile(n,preview){
    if(!n.published&&!isEditor())throw new Error("Resource is not published.");
    // Open synchronously to avoid popup blocking; sever opener before putting content there.
    const popup=preview&&isPreview(n)?window.open("about:blank","_blank"):null;
    if(popup){popup.opener=null;popup.document.title="Loading resource…";popup.document.body.textContent="Loading study resource…";}
    try{
      const blob=await DB.downloadNoteFile(n.file_path);
      const url=URL.createObjectURL(new Blob([blob],{type:n.file_type}));
      if(popup){popup.location.replace(url);setTimeout(()=>URL.revokeObjectURL(url),5*60*1000);}
      else{const a=document.createElement("a");a.href=url;a.download=n.file_name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);}
    }catch(e){if(popup)popup.close();throw e;}
  }
  document.addEventListener("change",ev=>{
    const el=ev.target,root=el.closest("#notesView");if(!root)return;
    const admin=root.dataset.notesAdmin==="yes";
    if(el.id==="noteClass"){$("#noteSubject").innerHTML=subjectOpts(el.value,"",false);return;}
    const key=el.dataset.noteFilter;if(!key)return;
    const f=admin?adminFilter:publicFilter;f[key]=el.value;
    if(key==="cid"){f.sid="";f.chapter="";}if(key==="sid")f.chapter="";
    refilter(admin,key==="cid"||key==="sid");
  });
  document.addEventListener("input",ev=>{
    const root=ev.target.closest("#notesView");if(root&&ev.target.matches("[data-note-search]")){
      const admin=root.dataset.notesAdmin==="yes";(admin?adminFilter:publicFilter).search=ev.target.value;refilter(admin,false);
    }
  });
  document.addEventListener("submit",ev=>{
    if(ev.target.id!=="notesUploadForm")return;ev.preventDefault();void save(ev.target,ev.submitter?.value||"draft");
  });
  document.addEventListener("click",async ev=>{
    const btn=ev.target.closest("[data-note-act]");if(!btn)return;
    const admin=btn.closest("#notesView")?.dataset.notesAdmin==="yes",act=btn.dataset.noteAct;
    if(act==="cancel-edit"){editId=null;rerender(true);return;}
    const n=rows.find(x=>same(x.id,btn.dataset.noteId));if(!n||!n.published&&!isEditor())return;
    if(act==="preview"||act==="download"){btn.disabled=true;try{await openFile(n,act==="preview");}catch(e){notify(e.message,"error");}finally{btn.disabled=false;}return;}
    if(!admin||!isEditor()||busy)return;
    if(act==="edit"){editId=n.id;rerender(true);$("#noteTitle")?.focus();return;}
    if(act==="delete"&&!confirm("Delete this resource and its file? This cannot be undone."))return;
    busy=true;btn.disabled=true;
    try{
      if(act==="toggle"){await DB.update("study_notes",{id:n.id},{published:!n.published,updated_at:new Date().toISOString()});await load(state);rerender(true);notify(n.published?"Resource unpublished.":"Resource published.");}
      if(act==="delete"){await DB.removeWhere("study_notes",{id:n.id});let warning="";try{await DB.removeUnlinkedNoteFile(n.file_path);}catch(e){warning=" File cleanup failed; resource is no longer visible.";}if(same(editId,n.id))editId=null;await load(state);rerender(true);notify("Resource deleted."+warning,warning?"error":"success");}
    }catch(e){notify(e.message,"error");}finally{busy=false;btn.disabled=false;}
  });
  return {load,signOut,ownDrafts:userId=>rows.filter(n=>n.submitted_by===userId),publicPage:()=>content(false),adminPage:()=>content(true)};
})();
