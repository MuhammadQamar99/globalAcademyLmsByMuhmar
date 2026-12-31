const {JSDOM}=require("jsdom"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const root=path.resolve(__dirname,".."),read=name=>fs.readFileSync(path.join(root,name),"utf8");
const dom=new JSDOM(read("index.html"),{url:"https://demo.invalid/#/leaderboard",runScripts:"outside-only",pretendToBeVisual:true});
const w=dom.window,d=w.document;
const fixture={classes:[{id:1,name:"Class 9"}],subjects:[{id:1,class_id:1,name:"Computer"},{id:2,class_id:1,name:"Biology"},{id:3,class_id:1,name:"English"}],
 students:[{id:1,class_id:1,name:"CS Student",roll_no:"1",elective_group:"computer"},{id:2,class_id:1,name:"Bio Student",roll_no:"2",elective_group:"biology"},{id:3,class_id:1,name:"Bio Absent",roll_no:"3",elective_group:"biology"},{id:4,class_id:1,name:"Unassigned Student",roll_no:"4",elective_group:null}],
 exams:[{id:1,class_id:1,subject_id:1,name:"Computer Test",max_marks:30},{id:2,class_id:1,subject_id:2,name:"Biology Test",max_marks:40},{id:3,class_id:1,subject_id:3,name:"English Test",max_marks:10}],
 marks:[{id:1,student_id:1,exam_id:1,subject_id:1,obtained:24},{id:2,student_id:2,exam_id:2,subject_id:2,obtained:32},{id:3,student_id:1,exam_id:3,subject_id:3,obtained:8},{id:4,student_id:2,exam_id:3,subject_id:3,obtained:8},{id:5,student_id:3,exam_id:3,subject_id:3,obtained:10},{id:6,student_id:1,exam_id:2,subject_id:2,obtained:5}],
 exam_subject_max:[],seq:{classes:1,subjects:3,students:4,exams:3,marks:6}};
w.APP_CONFIG={};w.scrollTo=()=>{};w.HTMLElement.prototype.scrollIntoView=()=>{};w.confirm=()=>true;
w.localStorage.setItem("ga_demo_db_v1",JSON.stringify(fixture));w.localStorage.setItem("ga_auth_session_v1",JSON.stringify({access_token:"demo",email:"admin@example.test",expires_at:4102444800,demo:true}));
let err;w.addEventListener("error",e=>{err=e.error||Error(e.message);});
w.eval(["auth.js","db.js","notes.js","staff.js","family.js","app.js"].map(read).join("\n"));
const wait=async(fn,desc)=>{for(let i=0;i<70;i++){if(err)throw err;if(fn())return;await new Promise(r=>setTimeout(r,15));}throw Error("Timeout "+desc);};
const q=sel=>{const el=d.querySelector(sel);assert.ok(el,sel);return el;};
const db=()=>JSON.parse(w.localStorage.getItem("ga_demo_db_v1"));
const click=sel=>q(sel).click();const change=(sel,val)=>{const el=q(sel);el.value=val;el.dispatchEvent(new w.Event("change",{bubbles:true}));};
const sleep=()=>new Promise(r=>setTimeout(r,60));const goto=async hash=>{w.location.hash=hash;await sleep();};
(async()=>{
 await wait(()=>d.querySelector("#leaderboardGroup"),"leaderboard");
 click('[data-act="lb"][data-v="1"]');await sleep();
 let row=q('tr[data-id="1"]').textContent;assert.match(row,/32\s*\/\s*40|32\s+40/); // 24+8, not ineligible bio 5
 change("#leaderboardGroup","biology");await sleep();
 assert.doesNotMatch(q("#view").textContent,/CS Student|Unassigned Student/);assert.match(q("#view").textContent,/Bio Student|Bio Absent/);
 const ab=q('tr[data-id="3"]').textContent;assert.match(ab,/10\s*\/\s*50|10\s+50/);
 change("#leaderboardGroup","computer");await sleep();assert.match(q("#view").textContent,/CS Student/);assert.doesNotMatch(q("#view").textContent,/Bio Student/);
 await goto("#/admin");click('[data-act="tab"][data-v="students"]');await sleep();
 assert.match(q("#view").textContent,/1 unassigned/);change("#studentGroupFilter","unset");await sleep();
 assert.match(q("#view").textContent,/Unassigned Student/);assert.doesNotMatch(q("#view").textContent,/CS Student/);
 click('button[data-act="edit-student"][data-id="4"]');await sleep();
 q("#studentElectiveGroup").value="biology";q("#studentForm").dispatchEvent(new w.Event("submit",{bubbles:true,cancelable:true}));await sleep();
 assert.equal(db().students.find(s=>s.id===4).elective_group,"biology");
 click('[data-act="tab"][data-v="marks"]');await sleep();change('[data-change="entry-exam"]',"2");await sleep();
 assert.equal(d.querySelector('.mark-input[data-sid="1"]'),null);assert.ok(q('.mark-input[data-sid="2"]'));
 q('.mark-input[data-sid="2"]').value="34";q("#marksForm").dispatchEvent(new w.Event("submit",{bubbles:true,cancelable:true}));await sleep();
 assert.equal(db().marks.find(m=>m.id===6).obtained,5);assert.equal(db().marks.find(m=>m.student_id===2&&m.exam_id===2).obtained,34);
 console.log("PASS: group-specific cumulative totals & missed exams, leaderboard filters, enrollment editing, ineligible grid entries hidden, historical scores preserved.");
 w.close();
})().catch(e=>{console.error(e);w.close();process.exitCode=1});
