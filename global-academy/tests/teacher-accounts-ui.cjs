const {JSDOM}=require("jsdom"),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,".."),read=n=>fs.readFileSync(path.join(root,n),"utf8");
const A="00000000-0000-4000-8000-000000000001",T="00000000-0000-4000-8000-000000000002";
const data={classes:[{id:1,name:"Class 9"},{id:2,name:"Class 10"}],subjects:[{id:1,class_id:1,name:"Computer"},{id:2,class_id:1,name:"Mathematics"},{id:3,class_id:2,name:"Computer"},{id:4,class_id:1,name:"Biology"}],
  students:[{id:1,class_id:1,roll_no:"1",name:"Student Example A",elective_group:"computer"},{id:2,class_id:2,roll_no:"2",name:"Student Example B",elective_group:"computer"},{id:3,class_id:1,roll_no:"3",name:"Student Example C",elective_group:"computer"},{id:4,class_id:1,roll_no:"4",name:"Biology Example",elective_group:"biology"},{id:5,class_id:1,roll_no:"5",name:"Unassigned Example",elective_group:null}],
  exams:[{id:1,class_id:1,name:"Class 9 Test",max_marks:15,subject_id:null},{id:2,class_id:2,name:"Class 10 Test",max_marks:30,subject_id:null},{id:3,class_id:1,name:"Math Test",max_marks:25,subject_id:2}],
  marks:[{id:1,student_id:1,exam_id:1,subject_id:1,obtained:10},{id:2,student_id:1,exam_id:3,subject_id:2,obtained:15}],study_notes:[],
  teacher_profiles:[{user_id:T,email:"teacher@example.test",display_name:"Example Teacher",active:true}],teacher_subjects:[{user_id:T,subject_id:1}],parent_contacts:[],test_answer_keys:[],exam_subject_max:[]};
const calls=[];
function response(obj,status=200){return {ok:status>=200&&status<300,status,statusText:"",json:async()=>obj,text:async()=>obj===null?"":JSON.stringify(obj)};}
function mount(role){
 const dom=new JSDOM(read("index.html"),{url:"https://example.test/#/admin",runScripts:"outside-only",pretendToBeVisual:true});
 const w=dom.window,d=w.document;let err;w.addEventListener("error",e=>err=e.error||Error(e.message));
 w.APP_CONFIG={SUPABASE_URL:"https://backend.invalid",SUPABASE_ANON_KEY:"public-fake"};
 w.localStorage.setItem("ga_auth_session_v1",JSON.stringify({access_token:role,email:role+"@example.test",expires_at:4102444800}));
 w.scrollTo=()=>{};w.HTMLElement.prototype.scrollIntoView=()=>{};w.confirm=()=>true;
 w.fetch=async (raw,opts={})=>{
   const url=new URL(raw),method=opts.method||"GET",name=url.pathname.split("/").pop();
   const admin=opts.headers?.Authorization==="Bearer admin",teacher=opts.headers?.Authorization==="Bearer teacher";
   const payload=typeof opts.body==="string"?JSON.parse(opts.body):opts.body;
   calls.push({role,method,path:url.pathname,payload});
   if(url.pathname.includes("/functions/v1/")){
     if(!admin)return response({error:"Administrators only"},403);
     if(payload.action==="create"){data.teacher_profiles.push({user_id:"new-user",email:payload.email,display_name:payload.display_name,active:true});data.teacher_subjects.push(...payload.subject_ids.map(subject_id=>({user_id:"new-user",subject_id})));return response({ok:true});}
     if(payload.action==="update"){const t=data.teacher_profiles.find(t=>t.user_id===payload.user_id);t.active=payload.active;t.display_name=payload.display_name;data.teacher_subjects=data.teacher_subjects.filter(a=>a.user_id!==t.user_id).concat(payload.subject_ids.map(subject_id=>({user_id:t.user_id,subject_id})));return response({ok:true});}
     return response({ok:true});
   }
   if(url.pathname.startsWith("/storage/v1/"))return response({ok:true});
   if(method==="GET"){
    if(Number(url.searchParams.get("offset"))>0)return response([]);
    if(name==="test_answer_key_editors")return response(admin?[{user_id:A}]:[]);
    if(name==="teacher_profiles")return response(admin?data[name]:teacher?data[name].filter(t=>t.user_id===T):[]);
    if(name==="teacher_subjects")return response(admin?data[name]:teacher&&data.teacher_profiles.find(t=>t.user_id===T).active?data[name].filter(t=>t.user_id===T):[]);
    if(name==="parent_contacts"&&!admin)throw Error("teacher UI attempted private contact read");
    return response(data[name]||[]);
   }
   if(name==="ga_portal_snapshot")return response({published:[],boards:{},own_ranks:{}});
   if(name==="ga_teacher_roster"){
    if(Number(url.searchParams.get("offset"))>0)return response([]);
    if(!teacher||!data.teacher_profiles.find(t=>t.user_id===T).active)return response([]);
    return response(data.teacher_subjects.filter(a=>a.user_id===T).flatMap(a=>{
      const sub=data.subjects.find(s=>s.id===a.subject_id),kind=/computer/i.test(sub.name)?"computer":/biology/i.test(sub.name)?"biology":null;
      return data.students.filter(s=>s.class_id===sub.class_id&&(!kind||kind===s.elective_group)).map(s=>({...s,student_id:s.id,subject_id:sub.id}));
    }));
   }
   if(name==="exams"){const out=payload.map(e=>({...e,id:Math.max(...data.exams.map(e=>e.id))+1}));data.exams.push(...out);return response(out,201);}
   if(name==="marks"){for(const p of payload){const ex=data.marks.find(m=>m.student_id===p.student_id&&m.exam_id===p.exam_id&&m.subject_id===p.subject_id);if(ex)Object.assign(ex,p);else data.marks.push({...p,id:data.marks.length+1});}return response(payload,201);}
   if(name==="study_notes"){data.study_notes.push(...payload.map(p=>({...p,id:"note-"+data.study_notes.length})));return response(payload,201);}
   throw Error("Unexpected write "+url.pathname);
 };
 w.eval(['auth.js','db.js','notes.js','staff.js','family.js','app.js'].map(read).join('\n'));
 const wait=async(fn,desc)=>{for(let i=0;i<100;i++){if(err)throw err;if(fn())return;await new Promise(r=>setTimeout(r,10));}throw Error("Timeout "+desc);};
 const q=sel=>{const el=d.querySelector(sel);assert.ok(el,sel);return el;};
 const click=sel=>q(sel).click(), set=(sel,val)=>q(sel).value=String(val), change=(sel,val)=>{set(sel,val);q(sel).dispatchEvent(new w.Event('change',{bubbles:true}));};
 const submit=sel=>q(sel).dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
 return {w,d,wait,q,click,set,change,submit};
}
(async()=>{
 const t=mount("teacher");
 await t.wait(()=>t.d.querySelector("#teacherTestForm"),"teacher workspace");
 assert.match(t.d.body.textContent,/Teacher Workspace/);
 assert.equal(t.d.querySelector('[data-v="teachers"]'),null);
 assert.equal(t.d.querySelector('#classForm'),null);
 assert.equal(t.q("#teacherAssignment").options.length,1);
 assert.match(t.q("#teacherAssignment").textContent,/Class 9 · Computer/);
 assert.doesNotMatch(t.q("#teacherTestPick").textContent,/Class 10|Math Test/);
 assert.doesNotMatch(t.q("#teacherMarksForm").textContent,/Student Example B|Biology Example|Unassigned Example/);
 t.set("#teacherTestName","Subject Test");t.set("#teacherTestMax",20);t.submit("#teacherTestForm");
 await t.wait(()=>data.exams.some(e=>e.name==="Subject Test"),"create test");
 await t.wait(()=>t.q("#teacherTestPick").selectedOptions[0].textContent.includes("Subject Test"),"select new test");
 const ex=data.exams.find(e=>e.name==="Subject Test");assert.equal(ex.class_id,1);assert.equal(ex.subject_id,1);
 t.set('[data-staff-student="1"]',17.5);t.submit("#teacherMarksForm");
 await t.wait(()=>data.marks.some(m=>m.exam_id===ex.id&&m.obtained===17.5),"save marks");
 await t.wait(()=>t.d.querySelector('[data-staff-student="1"]')?.value==='17.5',"refresh marks");
 t.set("#teacherNoteTitle","Chapter 1 topics");t.set("#teacherNoteChapter","Chapter 1");
 Object.defineProperty(t.q("#teacherNoteFile"),"files",{value:[{name:"topics.pdf",size:100,type:"application/pdf"}],configurable:true});
 t.submit("#teacherNoteForm"); await t.wait(()=>data.study_notes.length===1,"draft");
 assert.equal(data.study_notes[0].published,false);assert.equal(data.study_notes[0].submitted_by,T);assert.equal(data.study_notes[0].subject_id,1);
 assert.equal(calls.filter(c=>c.role==="teacher"&&c.path.includes("parent_contacts")).length,0);
 t.w.close();
 const a=mount("admin");await a.wait(()=>a.d.querySelector('[data-v="teachers"]'),"admin workspace");
 a.click('[data-v="teachers"]');await a.wait(()=>a.d.querySelector("#teacherAccountForm"),"teacher admin");
 assert.match(a.d.body.textContent,/You retain full control/);
 a.set("#teacherName","New Example");a.set("#teacherEmail","new@example.test");a.set("#teacherPassword","examplePassword123!");
 a.q('#teacherAccountForm [name=subject_ids][value="2"]').checked=true;
 a.submit("#teacherAccountForm");await a.wait(()=>data.teacher_profiles.some(t=>t.email==="new@example.test"),"create account");
 await a.wait(()=>a.d.querySelector('[data-staff-id="new-user"]'),"register updated");
 a.click('[data-staff-id="'+T+'"]');
 a.set("#teacherStatus","false");a.submit("#teacherAccountForm");await a.wait(()=>!data.teacher_profiles.find(t=>t.user_id===T).active,"suspend");
 a.click('[data-v="marks"]');a.change('[data-change="entry-class"]',1);a.change('[data-change="entry-exam"]',ex.id);
 await a.wait(()=>a.d.querySelector("#marksForm")&&a.q("#marksForm").elements.exam_id.value===String(ex.id),"admin teacher test");
 const headers=a.q("#marksForm thead").textContent;assert.match(headers,/Computer/);assert.doesNotMatch(headers,/Mathematics/);
 a.w.close();
 const blocked=mount("teacher");await blocked.wait(()=>blocked.d.body.textContent.includes("Staff access unavailable"),"suspended gate");
 assert.equal(blocked.d.querySelector("#teacherTestForm"),null);blocked.w.close();
 console.log("PASS: teacher workspace scoped to assignment, subject tests, marks & private drafts; admin creates/revokes accounts, maintains full marks access.");
})().catch(e=>{console.error(e);process.exitCode=1;});
