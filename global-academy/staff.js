/* Global Academy — scoped teacher workspace and administrator-only account controls. */
const Staff = (() => {
  "use strict";
  let state, notice, refresh, redraw, editId="", subjectId=0, examId=0, busy=false;
  const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const isAdmin=()=>!!state?.answerKeyEditor && Auth.isSignedIn();
  const teacher=()=>state?.teacherProfile;
  const isTeacher=()=>state?.staffRole==="teacher" && teacher()?.active && Auth.isSignedIn();
  const label=s=>state.classes.find(c=>c.id===s.class_id)?.name+" · "+s.name;
  const assignments=()=>state.subjects.filter(s=>state.teacherAssignments.some(a=>a.user_id===teacher()?.user_id&&Number(a.subject_id)===s.id));
  const opt=(value,text,selected)=>`<option value="${esc(value)}" ${String(value)===String(selected)?"selected":""}>${esc(text)}</option>`;
  function connect(s,n,r,d){state=s;notice=n;refresh=r;redraw=d;}
  function reset(){editId="";subjectId=examId=0;busy=false;}
  function assignedChecks(selected=[],prefix="new"){
    return `<fieldset class="staff-assignments"><legend>Class &amp; subject permissions</legend>${state.classes.map(c=>{
      const subjects=state.subjects.filter(s=>s.class_id===c.id);
      return subjects.length?`<div class="staff-class-group"><strong>${esc(c.name)}</strong><div class="staff-check-grid">${subjects.map(s=>`<label class="staff-check"><input type="checkbox" name="subject_ids" value="${s.id}" ${selected.includes(s.id)?"checked":""}> <span>${esc(s.name)}</span></label>`).join("")}</div></div>`:"";
    }).join("")}</fieldset>`;
  }
  function adminPage(){
    if(!isAdmin())return "";
    if(DB.mode!=="cloud")return `<div class="card"><div class="card-head"><h3>Teacher Accounts</h3><span class="badge gray">Live accounts only</span></div><div class="card-body">Connect the live database to create and manage real teacher accounts. Demo mode cannot create accounts.</div></div>`;
    if(state.staffError)return `<div class="card"><div class="empty">Teacher administration could not be loaded. Refresh and try again. ${esc(state.staffError)}</div></div>`;
    const edit=state.teacherProfiles.find(t=>t.user_id===editId);
    const assignedFor=id=>state.teacherAssignments.filter(a=>a.user_id===id).map(a=>Number(a.subject_id));
    return `<div class="card staff-authority">
      <div class="card-head"><h3>🔐 Teacher Management</h3><span class="badge gold">Admin only</span></div>
      <div class="card-body"><p><strong>You retain full control.</strong> Only an administrator can create or suspend accounts, choose assignments, change class rosters, adjust/delete tests and marks, publish study resources or access parent contacts and WhatsApp reports.</p><p class="card-note">Teachers can create tests and enter scores only for assigned subjects; resource uploads are private drafts for admin review. Changes to assignments or suspension take effect on the server immediately.</p></div>
    </div>
    <div class="card">
      <div class="card-head"><h3>${edit?"Edit teacher permissions":"Create teacher account"}</h3><span class="card-note">No public staff registration</span></div>
      <div class="card-body">
      <form id="teacherAccountForm" class="staff-form">
        <input type="hidden" name="user_id" value="${esc(edit?.user_id||"")}">
        <div class="notes-form-grid">
          <div class="field"><label for="teacherName">Teacher name</label><input class="input" id="teacherName" name="display_name" maxlength="100" required value="${esc(edit?.display_name||"")}" placeholder="e.g. Computer Science Teacher"></div>
          <div class="field"><label for="teacherEmail">Email</label><input class="input" id="teacherEmail" name="email" type="email" autocomplete="off" required maxlength="254" value="${esc(edit?.email||"")}" ${edit?"readonly":""}></div>
          ${edit?`<div class="field"><label for="teacherStatus">Account status</label><select class="input" id="teacherStatus" name="active">${opt("true","Active",String(edit.active))}${opt("false","Suspended",String(edit.active))}</select></div>`:
          `<div class="field"><label for="teacherPassword">Initial password (at least 12 characters)</label><input class="input" id="teacherPassword" name="password" type="password" autocomplete="new-password" minlength="12" maxlength="72" required><small class="card-note">Share the initial password privately. No email is sent automatically.</small></div>`}
        </div>
        ${assignedChecks(edit?assignedFor(edit.user_id):[])}
        <div class="notes-actions"><button class="btn gold" type="submit">${edit?"Save permissions":"Create teacher"}</button>${edit?`<button class="btn btn-ghost" type="button" data-staff-act="cancel">Cancel</button>`:""}</div>
      </form>
      ${edit?`<form id="teacherPasswordForm" class="toolbar staff-reset"><input type="hidden" name="user_id" value="${esc(edit.user_id)}"><div class="field"><label for="teacherNewPassword">Set a new password</label><input class="input" id="teacherNewPassword" type="password" name="password" minlength="12" maxlength="72" autocomplete="new-password" required></div><button class="btn btn-ghost" type="submit">Reset password</button></form>`:""}
      </div>
    </div>
    <div class="card"><div class="card-head"><h3>Teacher register</h3><span class="card-note">${state.teacherProfiles.length} accounts</span></div><div class="table-wrap"><table class="table"><thead><tr><th>Teacher</th><th>Status</th><th>Assigned subjects</th><th></th></tr></thead><tbody>${state.teacherProfiles.map(t=>`<tr><td><strong>${esc(t.display_name)}</strong><div class="card-note">${esc(t.email)}</div></td><td><span class="badge ${t.active?"green":"gray"}">${t.active?"Active":"Suspended"}</span></td><td>${state.subjects.filter(s=>assignedFor(t.user_id).includes(s.id)).map(s=>`<span class="badge blue staff-badge">${esc(label(s))}</span>`).join("")||"No assignments"}</td><td><button class="btn btn-ghost btn-sm" type="button" data-staff-act="edit" data-staff-id="${esc(t.user_id)}">Manage</button></td></tr>`).join("")||'<tr><td colspan="4" class="empty">No teacher accounts yet. Create the first teacher above.</td></tr>'}</tbody></table></div></div>`;
  }
  function scope(){
    const subs=assignments();
    if(!subs.some(s=>s.id===subjectId)){subjectId=subs[0]?.id||0;examId=0;}
    const subject=subs.find(s=>s.id===subjectId);
    const exams=subject?state.exams.filter(e=>e.class_id===subject.class_id&&(e.subject_id==null||e.subject_id===subject.id)):[];
    if(!exams.some(e=>e.id===examId))examId=exams[exams.length-1]?.id||0;
    const exam=exams.find(e=>e.id===examId);
    return {subs,subject,exams,exam};
  }
  function teacherPage(){
    if(!isTeacher()) return blockedPage();
    const {subs,subject,exams,exam}=scope();
    const name=teacher()?.display_name||"Teacher";
    const header=`<div class="page-head"><div><h1>Teacher Workspace</h1><div class="sub">Welcome, ${esc(name)} · Assigned classes and subjects only</div></div><button class="btn btn-ghost btn-sm" data-act="signout">Sign out</button></div>
    <div class="card staff-authority"><div class="card-head"><h3>My assignments</h3><span class="badge blue">Teacher</span></div><div class="card-body">${subs.map(s=>`<span class="badge blue staff-badge">${esc(label(s))}</span>`).join("")||"No active subject assignments."}<p class="card-note">Only the administrator manages student enrollment, account permissions, test editing/deletion, answer keys, resource publishing and parent communications.</p></div></div>`;
    if(!subject)return header+`<div class="card"><div class="empty">Your administrator has not assigned a class and subject yet.</div></div>`;
    const students=(state.teacherRoster||[]).filter(st=>Number(st.subject_id)===subject.id).map(st=>({...st,id:Number(st.student_id)})).sort((a,b)=>String(a.roll_no).localeCompare(String(b.roll_no)));
    const marks=new Map(state.marks.filter(m=>exam&&m.exam_id===exam.id&&m.subject_id===subject.id).map(m=>[m.student_id,m.obtained]));
    const max=Number(state.subjectMax.get(exam?.id+"|"+subject.id)??exam?.max_marks??0);
    const options=subs.map(s=>opt(s.id,label(s),subjectId)).join("");
    const drafts=Notes.ownDrafts(teacher().user_id).filter(n=>subs.some(s=>s.id===n.subject_id));
    return header+`<div class="card"><div class="card-head"><h3>Choose assignment</h3></div><div class="card-body"><div class="field"><label for="teacherAssignment">Class &amp; subject</label><select class="input" id="teacherAssignment" data-staff-change="subject">${options}</select></div></div></div>
    <div class="card"><div class="card-head"><h3>Create subject test</h3><span class="card-note">${esc(label(subject))}</span></div><div class="card-body"><form id="teacherTestForm" class="toolbar"><div class="field"><label for="teacherTestName">Test name</label><input class="input" id="teacherTestName" name="name" required maxlength="50" placeholder="e.g. Chapter 3 test"></div><div class="field"><label for="teacherTestMax">Maximum marks</label><input class="input" id="teacherTestMax" name="max_marks" required type="number" min="0.5" max="500" step="0.5"></div><div class="field"><label for="teacherTestDate">Date (optional)</label><input class="input" id="teacherTestDate" type="date" name="exam_date"></div><button class="btn gold" type="submit">Create Test</button></form><p class="card-note">This test is locked to ${esc(label(subject))}. Only the admin can edit or delete a test.</p></div></div>
    <div class="card"><div class="card-head"><h3>Enter Results</h3><span class="card-note">Eligible enrolled students only</span></div><div class="card-body"><div class="field"><label for="teacherTestPick">Test</label><select class="input" id="teacherTestPick" data-staff-change="exam">${exams.map(e=>opt(e.id,e.name+" (out of "+(state.subjectMax.get(e.id+"|"+subject.id)??e.max_marks)+")",examId)).join("")||'<option>No eligible tests</option>'}</select></div></div>
    ${state.teacherRosterError?`<div class="empty">Unable to load eligible students. Please refresh and try again.</div>`:exam?`<form id="teacherMarksForm"><div class="table-wrap"><table class="table entry-table"><thead><tr><th>Roll</th><th>Student</th><th>Marks / ${max}</th></tr></thead><tbody>${students.map(st=>`<tr><td>${esc(st.roll_no)}</td><td>${esc(st.name)}<div class="card-note">${esc(st.elective_group==="biology"?"Biology":st.elective_group==="computer"?"Computer Science":"Unassigned")}</div></td><td><input class="mark-input" aria-label="Marks for ${esc(st.name)}" type="number" data-staff-student="${st.id}" min="0" max="${max}" step="0.5" value="${marks.has(st.id)?Number(marks.get(st.id)):""}"></td></tr>`).join("")||'<tr><td colspan="3" class="empty">There are no eligible students for this assignment. Ask the admin to check enrollment groups.</td></tr>'}</tbody></table></div><div class="save-bar"><span class="note">Blank cells do not delete marks. Contact the admin to remove incorrect records.</span><button class="btn gold" type="submit" ${!students.length?"disabled":""}>Save marks</button></div></form>`:"<div class='empty'>Create a test first.</div>"} </div>
    <div class="card"><div class="card-head"><h3>Submit study resource</h3><span class="badge gray">Admin review required</span></div><div class="card-body"><form id="teacherNoteForm" class="staff-form"><div class="notes-form-grid"><div class="field"><label>Assigned subject</label><input class="input" value="${esc(label(subject))}" readonly></div><div class="field"><label for="teacherNoteKind">Type</label><select class="input" name="kind" id="teacherNoteKind"><option value="notes">Notes</option><option value="mcq">MCQ practice</option><option value="worksheet">Worksheet</option><option value="past_paper">Past paper</option><option value="other">Other</option></select></div><div class="field"><label for="teacherNoteTitle">Title</label><input class="input" id="teacherNoteTitle" name="title" required maxlength="180"></div><div class="field"><label for="teacherNoteChapter">Chapter / unit</label><input class="input" id="teacherNoteChapter" name="chapter" required maxlength="100" placeholder="Chapter 1 or Full Book"></div><div class="field notes-span"><label for="teacherNoteFile">Document (up to 20 MB)</label><input class="input" id="teacherNoteFile" name="file" type="file" required accept=".pdf,.docx,.xlsx,.pptx,.csv,.jpg,.jpeg,.png"></div></div><button class="btn" type="submit">Submit private draft</button><p class="card-note">Your file is not visible to students until the admin publishes it.</p></form></div></div>
    <div class="card"><div class="card-head"><h3>My resource submissions</h3></div><div class="table-wrap"><table class="table"><thead><tr><th>Title</th><th>Subject</th><th>Status</th></tr></thead><tbody>${drafts.map(n=>`<tr><td>${esc(n.title)}</td><td>${esc(label(subs.find(s=>s.id===n.subject_id)))}</td><td><span class="badge ${n.published?"green":"gray"}">${n.published?"Published":"Awaiting admin"}</span></td></tr>`).join("")||'<tr><td colspan="3" class="empty">No submissions yet.</td></tr>'}</tbody></table></div></div>`;
  }
  function blockedPage(){
    return `<div class="auth-card card"><div class="card-body"><h2>Staff access unavailable</h2><p>This account is not an authorized administrator or an active teacher. Ask the academy admin to enable your account.</p><button class="btn navy" data-act="signout">Sign out</button></div></div>`;
  }
  function checked(form){return Array.from(form.querySelectorAll('input[name="subject_ids"]:checked')).map(el=>Number(el.value));}
  const types={pdf:"application/pdf",docx:"application/vnd.openxmlformats-officedocument.wordprocessingml.document",xlsx:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",pptx:"application/vnd.openxmlformats-officedocument.presentationml.presentation",csv:"text/csv",jpg:"image/jpeg",jpeg:"image/jpeg",png:"image/png"};
  async function submit(form){
    if(busy)return;
    const adminAction=form.id==="teacherAccountForm"||form.id==="teacherPasswordForm";
    if(adminAction?!isAdmin():!isTeacher())return;
    busy=true;const btn=form.querySelector('button[type="submit"]');if(btn)btn.disabled=true;
    try{
      if(form.id==="teacherAccountForm"){
        const id=form.elements.user_id.value;
        const payload={action:id?"update":"create",display_name:form.elements.display_name.value.trim(),subject_ids:checked(form)};
        if(id){payload.user_id=id;payload.active=form.elements.active.value==="true";}else{
          payload.email=form.elements.email.value.trim();payload.password=form.elements.password.value;
          if(!payload.subject_ids.length)throw Error("Assign at least one subject to the new teacher.");
        }
        await DB.teacherAdmin(payload);if(!id)form.elements.password.value="";editId="";notice(id?"Teacher permissions updated.":"Teacher account created. Share the login privately.","success");
      }else if(form.id==="teacherPasswordForm"){
        await DB.teacherAdmin({action:"reset-password",user_id:form.elements.user_id.value,password:form.elements.password.value});
        form.elements.password.value="";notice("Teacher password reset.","success");
      }else{
        const {subject,exam}=scope();if(!subject)throw Error("No active subject assignment.");
        if(form.id==="teacherTestForm"){
          const name=form.elements.name.value.trim(),max=Number(form.elements.max_marks.value);
          if(!name||!Number.isFinite(max)||max<0.5||max>500)throw Error("Enter a test name and valid maximum marks.");
          const created=await DB.insert("exams",{name,max_marks:max,class_id:subject.class_id,subject_id:subject.id,exam_date:form.elements.exam_date.value||null});
          examId=Number(created[0].id);notice("Subject-specific test created.","success");
        }else if(form.id==="teacherMarksForm"){
          if(!exam)throw Error("Choose a test.");
          const max=Number(state.subjectMax.get(exam.id+"|"+subject.id)??exam.max_marks),rows=[];
          for(const el of form.querySelectorAll("[data-staff-student]")){
            const raw=el.value.trim();if(!raw)continue;
            const v=Number(raw),id=Number(el.dataset.staffStudent);
            if(!Number.isFinite(v)||v<0||v>max)throw Error("Marks must be between 0 and "+max+".");
            if(!(state.teacherRoster||[]).some(st=>Number(st.student_id)===id&&Number(st.subject_id)===subject.id))throw Error("Student is not eligible for this class and elective assignment.");
            const old=state.marks.find(m=>m.student_id===id&&m.exam_id===exam.id&&m.subject_id===subject.id);
            if(!old||Number(old.obtained)!==v)rows.push({student_id:id,exam_id:exam.id,subject_id:subject.id,obtained:v});
          }
          if(!rows.length){notice("No changed marks to save.","success");return;}
          const saved=await DB.upsert("marks",rows,"student_id,exam_id,subject_id");
          if(saved.length!==rows.length)throw Error("Not every score was saved. Refresh and check your permissions.");
          notice(rows.length+" marks saved.","success");
        }else if(form.id==="teacherNoteForm"){
          const file=form.elements.file.files[0];if(!file||!file.size||file.size>20971520)throw Error("Choose a nonempty file up to 20 MB.");
          const ext=file.name.split(".").pop().toLowerCase();if(!types[ext])throw Error("Unsupported file type.");
          const title=form.elements.title.value.trim(),chapter=form.elements.chapter.value.trim();
          if(!title||!chapter)throw Error("Enter title and chapter.");
          const path=crypto.randomUUID()+"."+(ext==="jpeg"?"jpg":ext);
          await DB.uploadNoteFile(path,file,types[ext]);
          await DB.insert("study_notes",{subject_id:subject.id,title,chapter,kind:form.elements.kind.value,description:"Teacher draft submitted for admin review.",file_path:path,file_name:file.name.slice(0,255),file_type:types[ext],file_size:file.size,published:false,submitted_by:teacher().user_id});
          notice("Draft submitted for admin review.","success");
        }
      }
      await refresh();
    }catch(e){notice(e.message||"Unable to save. Check permissions.","error");}
    finally{busy=false;if(btn)btn.disabled=false;}
  }
  document.addEventListener("submit",e=>{
    if(!["teacherAccountForm","teacherPasswordForm","teacherTestForm","teacherMarksForm","teacherNoteForm"].includes(e.target.id))return;
    e.preventDefault();void submit(e.target);
  });
  document.addEventListener("click",e=>{
    const b=e.target.closest("[data-staff-act]");if(!b||!isAdmin()||busy)return;
    if(b.dataset.staffAct==="edit")editId=b.dataset.staffId;
    if(b.dataset.staffAct==="cancel")editId="";
    redraw();
  });
  document.addEventListener("change",e=>{
    const el=e.target.closest("[data-staff-change]");if(!el||!isTeacher()||busy)return;
    if(el.dataset.staffChange==="subject"){subjectId=Number(el.value);examId=0;}
    else if(el.dataset.staffChange==="exam")examId=Number(el.value);
    redraw();
  });
  return {connect,reset,adminPage,teacherPage,blockedPage};
})();
