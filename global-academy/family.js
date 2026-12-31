/* Family portal — authenticated, admin-provisioned links to enrolled pupils. */
const Family=(()=>{
 "use strict";
 let state,notice,refresh,redraw,editId="",busy=false;
 const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 const admin=()=>!!state?.answerKeyEditor&&Auth.isSignedIn();
 const labels=st=>[state.classes.find(c=>c.id===st.class_id)?.name,st.name,"Roll "+st.roll_no].filter(Boolean).join(" · ");
 const linked=id=>state.familyStudents.filter(l=>l.user_id===id).map(l=>Number(l.student_id));
 const activeLinks=()=>new Set(state.familyStudents.filter(l=>state.familyProfiles.some(p=>p.user_id===l.user_id&&p.active)).map(l=>Number(l.student_id)));
 function connect(s,n,r,d){state=s;notice=n;refresh=r;redraw=d;}
 function reset(){editId="";busy=false;}
 function blockedPage(fromAdmin=false){
  const family=state?.staffRole==="family";
  return `<div class="auth-card card"><div class="card-body"><h2>${fromAdmin&&family?"Private family account":"Student portal access unavailable"}</h2><p>${fromAdmin&&family?"Your account can view only your linked student’s results, not the staff workspace.":"Ask the academy administrator to create or activate your family account and link your child. No student results are available until access is approved."}</p>
   ${fromAdmin&&family?'<a class="btn gold" href="#/results">Open my portal</a>':""}
   <button class="btn btn-ghost" data-act="signout">Sign out</button><p><a href="#/leaderboard">View public leaderboard</a></p></div></div>`;
 }
 function studentChecks(chosen){
  return `<fieldset class="staff-assignments"><legend>Link enrolled children</legend>
  <p class="card-note">Verify each child's name, class and roll number. Select siblings only if this family is authorized to see them.</p>
  <div class="field"><label for="familyStudentSearch">Search by name, class or roll number</label><input class="input" id="familyStudentSearch" type="search" autocomplete="off" placeholder="Search enrolled students"></div>
  <div class="family-student-list">${state.classes.map(c=>{
   const students=state.students.filter(st=>st.class_id===c.id).sort((a,b)=>String(a.roll_no).localeCompare(String(b.roll_no)));
   return students.length?`<div class="staff-class-group"><strong>${esc(c.name)}</strong><div class="staff-check-grid">${students.map(st=>`<label class="staff-check family-student-check" data-family-search="${esc(labels(st).toLowerCase())}"><input type="checkbox" name="student_ids" value="${st.id}" ${chosen.includes(st.id)?"checked":""}><span>${esc(st.name)}<small class="card-note" style="display:block">Roll ${esc(st.roll_no)}</small></span></label>`).join("")}</div></div>`:"";
  }).join("")||"<p>No enrolled students yet.</p>"}</div>
  <p class="card-note" id="familyCheckedCount">${chosen.length} linked student(s) selected</p></fieldset>`;
 }
 function adminPage(){
  if(!admin())return "";
  if(DB.mode!=="cloud")return '<div class="card"><div class="empty">Real family accounts require the live database.</div></div>';
  if(state.familyError)return '<div class="card"><div class="empty">Family accounts are unavailable. Refresh and try again.</div></div>';
  const edit=state.familyProfiles.find(p=>p.user_id===editId);
  const enabled=activeLinks(),covered=state.students.filter(st=>enabled.has(st.id)).length;
  return `<div class="card staff-authority"><div class="card-head"><h3>🔐 Parent &amp; Student Accounts</h3><span class="badge gold">Admin only</span></div><div class="card-body"><p>Give each family a private account linked to their enrolled child. One account may be linked to siblings. Families cannot browse other students, edit marks or share WhatsApp reports.</p><p><strong>${covered} / ${state.students.length}</strong> students have active portal access. Share account credentials privately. The LMS does not send an email automatically.</p></div></div>
  <div class="card"><div class="card-head"><h3>${edit?"Manage family access":"Create family account"}</h3></div><div class="card-body">
  <form id="familyAccountForm" class="staff-form"><input type="hidden" name="user_id" value="${esc(edit?.user_id||"")}">
   <div class="notes-form-grid">
    <div class="field"><label for="familyName">Parent / student name</label><input class="input" required maxlength="100" id="familyName" name="display_name" value="${esc(edit?.display_name||"")}"></div>
    <div class="field"><label for="familyEmail">Login email</label><input class="input" required maxlength="254" type="email" id="familyEmail" name="email" autocomplete="off" value="${esc(edit?.email||"")}" ${edit?"readonly":""}></div>
    ${edit?`<div class="field"><label for="familyStatus">Status</label><select id="familyStatus" name="active" class="input"><option value="true" ${edit.active?"selected":""}>Active</option><option value="false" ${!edit.active?"selected":""}>Suspended</option></select></div>`:
      '<div class="field"><label for="familyPassword">Initial private password (12+ characters)</label><input class="input" type="password" required minlength="12" maxlength="72" autocomplete="new-password" id="familyPassword" name="password"><small class="card-note">Use a unique password, not a roll number or shared password.</small></div>'}
   </div>
   ${studentChecks(edit?linked(edit.user_id):[])}
   <div class="notes-actions"><button type="submit" class="btn gold">${edit?"Save access":"Create private account"}</button>${edit?'<button type="button" class="btn btn-ghost" data-family-act="cancel">Cancel</button>':""}</div>
  </form>
  ${edit?`<form id="familyPasswordForm" class="toolbar staff-reset"><input type="hidden" name="user_id" value="${esc(edit.user_id)}"><div class="field"><label for="familyNewPassword">New private password</label><input class="input" type="password" required minlength="12" maxlength="72" id="familyNewPassword" name="password" autocomplete="new-password"></div><button class="btn btn-ghost" type="submit">Reset password</button></form>`:""}
  </div></div>
  <div class="card"><div class="card-head"><h3>Family accounts</h3><span class="card-note">${state.familyProfiles.length} accounts</span></div><div class="table-wrap"><table class="table"><thead><tr><th>Account</th><th>Authorized children</th><th>Status</th><th></th></tr></thead><tbody>
   ${state.familyProfiles.map(f=>`<tr><td><strong>${esc(f.display_name)}</strong><div class="card-note">${esc(f.email)}</div></td><td>${state.students.filter(st=>linked(f.user_id).includes(st.id)).map(st=>`<div>${esc(labels(st))}</div>`).join("")||"No students linked"}</td><td><span class="badge ${f.active?"green":"gray"}">${f.active?"Active":"Suspended"}</span></td><td><button type="button" class="btn btn-ghost btn-sm" data-family-act="edit" data-family-id="${esc(f.user_id)}">Manage</button></td></tr>`).join("")||'<tr><td colspan="4" class="empty">No family accounts yet.</td></tr>'}
  </tbody></table></div></div>`;
 }
 function countChecks(form){return Array.from(form.querySelectorAll('input[name=student_ids]:checked')).map(x=>Number(x.value));}
 async function submit(form){
  if(!admin()||busy)return;
  busy=true;const button=form.querySelector("button[type=submit]");if(button)button.disabled=true;
  try{
   const id=form.elements.user_id.value;
   if(form.id==="familyPasswordForm"){
    if(!id)throw Error("Choose an account.");
    await DB.familyAdmin({action:"reset-password",user_id:id,password:form.elements.password.value});
    form.elements.password.value="";notice("Password reset. Share it privately.","success");
   }else{
    const students=countChecks(form),active=id?form.elements.active.value==="true":true;
    if(active&&!students.length)throw Error("Link at least one verified child.");
    const payload={action:id?"update":"create",display_name:form.elements.display_name.value.trim(),student_ids:students};
    if(id){payload.user_id=id;payload.active=active;}
    else{payload.email=form.elements.email.value.trim();payload.password=form.elements.password.value;}
    if(!confirm("Confirm that this account is authorized to access the selected "+students.length+" student(s)."))return;
    await DB.familyAdmin(payload);
    if(!id)form.elements.password.value="";
    editId="";notice(id?"Family access updated.":"Account created. Provide the login privately.","success");
   }
   await refresh();
  }catch(e){notice(e.message||"Family account could not be saved.","error");}
  finally{busy=false;if(button)button.disabled=false;}
 }
 document.addEventListener("submit",e=>{
  if(!["familyAccountForm","familyPasswordForm"].includes(e.target.id))return;
  e.preventDefault();void submit(e.target);
 });
 document.addEventListener("click",e=>{
  const el=e.target.closest("[data-family-act]");if(!el||!admin()||busy)return;
  editId=el.dataset.familyAct==="edit"?el.dataset.familyId:"";redraw();
 });
 document.addEventListener("input",e=>{
  if(!admin()||e.target.id!=="familyStudentSearch")return;
  const q=e.target.value.trim().toLowerCase().replace(/[^a-z0-9]/g,"");
  document.querySelectorAll(".family-student-check").forEach(el=>{el.hidden=!el.dataset.familySearch.replace(/[^a-z0-9]/g,"").includes(q);});
 });
 document.addEventListener("change",e=>{
  if(!admin()||e.target.name!=="student_ids")return;
  const num=document.getElementById("familyCheckedCount");
  if(num)num.textContent=countChecks(e.target.form).length+" linked student(s) selected";
 });
 return {connect,reset,adminPage,blockedPage};
})();
