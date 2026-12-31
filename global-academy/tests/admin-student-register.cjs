const {JSDOM}=require("jsdom"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const read=n=>fs.readFileSync(path.resolve(__dirname,"..",n),"utf8");
const dom=new JSDOM(read("index.html"),{url:"https://demo.invalid/#/admin",runScripts:"outside-only",pretendToBeVisual:true});
const w=dom.window,d=w.document;
const fixture={classes:[{id:3,name:"Class 11"},{id:2,name:"Class 10"},{id:1,name:"Class 9"},{id:4,name:"Class 12"}],
subjects:[{id:1,class_id:1,name:"Computer"},{id:2,class_id:1,name:"Biology"},{id:3,class_id:2,name:"Computer"},{id:4,class_id:2,name:"Biology"}],
students:[{id:1,class_id:1,roll_no:"GA-9-02",name:"Ali Example",elective_group:"computer"},{id:2,class_id:1,roll_no:"GA-9-10",name:"Sara Example",elective_group:"biology"},{id:3,class_id:2,roll_no:"GA-10-01",name:"Ali Example",elective_group:"biology"},{id:4,class_id:2,roll_no:"GA-10-09",name:"Hamza Example",elective_group:"computer"},{id:5,class_id:3,roll_no:"1Y-01",name:"Unassigned Example",elective_group:null}],
exams:[],marks:[],exam_subject_max:[],seq:{classes:4,subjects:4,students:5,exams:0,marks:0}};
w.APP_CONFIG={};w.scrollTo=()=>{};w.HTMLElement.prototype.scrollIntoView=()=>{};w.confirm=()=>true;
w.localStorage.setItem("ga_demo_db_v1",JSON.stringify(fixture));w.localStorage.setItem("ga_auth_session_v1",JSON.stringify({access_token:"demo",email:"admin@example.test",expires_at:4102444800,demo:true}));
let err;w.addEventListener("error",e=>err=e.error||Error(e.message));w.eval(["auth.js","db.js","notes.js","staff.js","family.js","app.js"].map(read).join("\n"));
const wait=async(fn,desc)=>{for(let i=0;i<80;i++){if(err)throw err;if(fn())return;await new Promise(r=>setTimeout(r,15));}throw Error("Timeout "+desc);};
const q=s=>{const el=d.querySelector(s);assert.ok(el,s);return el;};
const rows=()=>Array.from(d.querySelectorAll("[data-register-student]")).map(el=>Number(el.dataset.registerStudent));
const sections=()=>Array.from(d.querySelectorAll("[data-register-class]")).map(el=>Number(el.dataset.registerClass));
const change=(s,v)=>{const el=q(s);el.value=v;el.dispatchEvent(new w.Event("change",{bubbles:true}));};
const search=v=>{const el=q("#adminStudentSearch");el.focus();el.value=v;el.dispatchEvent(new w.Event("input",{bubbles:true}));assert.equal(d.activeElement,el);};
(async()=>{
 await wait(()=>d.querySelector('[data-act=tab][data-v=students]'),"admin");
 q('[data-act=tab][data-v=students]').click();await wait(()=>d.querySelector("#adminStudentSearch"),"register");
 assert.deepEqual(sections(),[1,2,3,4]);assert.deepEqual(rows(),[1,2,3,4,5]);
 assert.match(q('[data-register-student="1"]').textContent,/Computer Science/);
 assert.match(q('[data-register-student="2"]').textContent,/Biology/);
 assert.match(q('[data-register-student="5"]').textContent,/Unassigned/);
 assert.match(q('[data-register-class="4"]').textContent,/No students enrolled/);
 search("ALI EXAMPLE");assert.deepEqual(rows(),[1,3]);assert.deepEqual(sections(),[1,2]);
 change("#studentClassFilter","2");assert.deepEqual(rows(),[3]);assert.deepEqual(sections(),[2]);
 change("#studentGroupFilter","computer");assert.deepEqual(rows(),[]);assert.match(q("#studentRegisterResults").textContent,/No students match/);
 q("#studentRegisterClear").click();assert.deepEqual(sections(),[1,2,3,4]);assert.deepEqual(rows(),[1,2,3,4,5]);
 search("ga1009");assert.deepEqual(rows(),[4]);search("ga-9-10");assert.deepEqual(rows(),[2]);
 search("");change("#studentGroupFilter","unset");assert.deepEqual(rows(),[5]);
 q('[data-register-student="5"] [data-act="edit-student"]').click();
 assert.equal(q("#studentForm").elements.edit_id.value,"5");
 q("#studentElectiveGroup").value="biology";q("#studentForm").dispatchEvent(new w.Event("submit",{bubbles:true,cancelable:true}));
 await wait(()=>JSON.parse(w.localStorage.getItem("ga_demo_db_v1")).students.find(s=>s.id===5).elective_group==="biology","save group");
 await wait(()=>rows().length===0,"filter refresh");q("#studentRegisterClear").click();
 assert.match(q('[data-register-student="5"]').textContent,/Biology/);
 const before=JSON.parse(w.localStorage.getItem("ga_demo_db_v1")).students.length;
 w.confirm=()=>false;q('[data-register-student="1"] [data-act="del-student"]').click();
 assert.equal(JSON.parse(w.localStorage.getItem("ga_demo_db_v1")).students.length,before);
 console.log("PASS: class-separated register, live case-insensitive names and punctuation-tolerant roll search, combined filters, class counts and elective badges, edit workflow and delete confirmation.");
 w.close();
})().catch(e=>{console.error(e);w.close();process.exitCode=1});
