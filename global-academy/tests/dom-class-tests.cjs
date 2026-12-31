// Run: npm install --no-save jsdom xlsx && node global-academy/tests/dom-class-tests.cjs
// Uses real app JS and DOM events in an isolated demo session, no live data.
const {JSDOM}=require("jsdom");
const XLSX=require("xlsx");
const assert=require("node:assert/strict");
const fs=require("node:fs"), path=require("node:path");
const root=path.resolve(__dirname,"..");
const read=name=>fs.readFileSync(path.join(root,name),"utf8");
const dom=new JSDOM(read("index.html"),{url:"https://demo.invalid/#/leaderboard",runScripts:"outside-only",pretendToBeVisual:true});
const w=dom.window,d=w.document;
const fixture={
 classes:[{id:1,name:"Class 9"},{id:2,name:"Class 10"},{id:3,name:"Class 11"}],
 subjects:[{id:1,class_id:1,name:"Computer Science"},{id:2,class_id:2,name:"Computer Science"},{id:3,class_id:3,name:"Computer Science"},{id:4,class_id:1,name:"Math"}],
 students:[{id:1,class_id:1,name:"Iman Example",roll_no:"9-1"},{id:2,class_id:1,name:"Ali Example",roll_no:"9-2"},{id:3,class_id:2,name:"Ali Example",roll_no:"9-2"},{id:4,class_id:3,name:"Year One Example",roll_no:"11-1"},{id:5,class_id:2,name:"Support Example",roll_no:"10-2"}],
 exams:[{id:1,class_id:1,name:"Class 9 Test 1",max_marks:30,exam_date:"2026-12-28"},{id:2,class_id:2,name:"Class 10 Test",max_marks:30},{id:3,class_id:3,name:"Class 11 Test",max_marks:30},{id:4,class_id:1,name:"Pending Class 9 Test",max_marks:20},{id:5,class_id:null,name:"Legacy Class 11 Test",max_marks:10}],
 marks:[{id:1,student_id:1,exam_id:1,subject_id:1,obtained:29},{id:2,student_id:2,exam_id:1,subject_id:1,obtained:27},{id:3,student_id:3,exam_id:2,subject_id:2,obtained:20},{id:4,student_id:4,exam_id:3,subject_id:3,obtained:23},{id:5,student_id:4,exam_id:5,subject_id:3,obtained:8},{id:6,student_id:5,exam_id:2,subject_id:2,obtained:6}],
 exam_subject_max:[],seq:{classes:3,subjects:4,students:5,exams:5,marks:6}
};
w.APP_CONFIG={};w.XLSX=XLSX;w.hBarChart=()=>{};w.barChart=()=>{};w.scrollTo=()=>{};w.HTMLElement.prototype.scrollIntoView=()=>{};
w.localStorage.setItem("ga_demo_db_v1",JSON.stringify(fixture));
w.localStorage.setItem("ga_auth_session_v1",JSON.stringify({access_token:"demo",email:"demo@example.test",expires_at:4102444800,demo:true}));
w.fetch=()=>{throw Error("Network is disabled for demo tests");};
let err;w.addEventListener("error",e=>{err=e.error||Error(e.message);});
const app=read("app.js");
let opened=null;
w.confirm=()=>true;
let downloaded=null;
w.URL.createObjectURL=blob=>{downloaded={size:blob.size,type:blob.type};return "blob:demo-key";};
w.URL.revokeObjectURL=()=>{};
const originalClick=w.HTMLAnchorElement.prototype.click;
w.HTMLAnchorElement.prototype.click=function(){if(this.href==="blob:demo-key"){downloaded.filename=this.download;return;}return originalClick.call(this);};
w.open=()=>{ if(opened) opened.close(); const popup=new JSDOM("<!doctype html><html><title></title><body></body></html>",{url:"https://demo.invalid/"}); opened=popup.window; opened.focus=()=>{}; return opened; };
w.eval(read("auth.js")+"\n"+read("db.js")+"\n"+read("notes.js")+"\n"+read("staff.js")+"\n"+read("family.js")+"\n"+app);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const q=sel=>{const el=d.querySelector(sel);assert.ok(el,"Missing "+sel);return el;};
const db=()=>JSON.parse(w.localStorage.getItem("ga_demo_db_v1"));
const text=sel=>q(sel).textContent;
async function waitFor(fn,desc){for(let i=0;i<80;i++){if(err)throw err;if(fn())return;await sleep(20);}throw Error("Timed out: "+desc);}
async function click(sel){q(sel).click();await sleep(30);}
function fill(sel,v){q(sel).value=v;}
async function select(sel,v){fill(sel,v);q(sel).dispatchEvent(new w.Event("change",{bubbles:true}));await sleep(30);}
async function submit(sel){q(sel).dispatchEvent(new w.Event("submit",{bubbles:true,cancelable:true}));await sleep(30);}
async function goto(hash){w.location.hash=hash;await sleep(30);}
async function upload(file){const node=q("#fileInput");Object.defineProperty(node,"files",{value:[file],configurable:true});node.dispatchEvent(new w.Event("change",{bubbles:true}));await waitFor(()=>d.querySelector("#previewBox .card"),"import preview");}
const csvFile=csv=>({name:"marks.csv",text:async()=>csv});
function excelFile(rows){const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(rows),"Marks");const buf=XLSX.write(wb,{bookType:"xlsx",type:"array"});return {name:"marks.xlsx",arrayBuffer:async()=>buf};}
(async()=>{
 await waitFor(()=>d.querySelector("[data-act=lb]"),"leaderboard");
 await click('[data-act=lb][data-v="1"]');assert.match(text(".podium-item"),/Iman Example/);
 await goto("#/admin");await click('[data-act=tab][data-v=exams]');
 fill('#examForm [name=name]',"Class 9 Test 2");fill('#examForm [name=max_marks]',"15");fill('#examForm [name=class_id]',"1");await submit("#examForm");
 const test=db().exams.find(e=>e.name==="Class 9 Test 2");assert.equal(test.class_id,1);
 await click('[data-act=tab][data-v=marks]');
 await select('[data-change=entry-class]',"2");assert.doesNotMatch(text('[data-change=entry-exam]'),/Class 9 Test/);
 await select('[data-change=entry-class]',"3");assert.doesNotMatch(text('[data-change=entry-exam]'),/Class 9 Test/);
 await select('[data-change=entry-class]',"1");await select('[data-change=entry-exam]',String(test.id));assert.doesNotMatch(text('[data-change=entry-exam]'),/Class 10 Test|Class 11 Test/);
 fill('#quickResultForm [name=name]',"Ali Example");fill('#quickResultForm [name=obtained]',"14");await submit("#quickResultForm");
 assert.equal(db().marks.find(m=>m.student_id===2&&m.exam_id===test.id).obtained,14);
 await goto("#/leaderboard");await click('[data-act=lb][data-v="1"]');
 assert.match(text(".podium-item"),/Ali Example/);assert.match(text(".podium-item"),/41\/45/);
 assert.match(d.querySelectorAll(".podium-item")[1].textContent,/29\/45/);assert.match(d.querySelectorAll(".podium-item")[1].textContent,/1\/2 tests/);
 // Student dashboard: complete-test score and rank improvement, chart drill-down.
 await click('tr[data-act=open-student][data-id="2"]');
 assert.match(text("#studentProgress"),/Student progress dashboard/);
 assert.match(text("#studentProgress"),/\+3.3 pp/);
 assert.match(text("#studentProgress"),/Up 1 place/);
 assert.equal(d.querySelectorAll("#progressTimeline [data-act=progress-test]").length,2);
 await click('#progressTimeline [data-act=progress-test][data-id="1"]');
 assert.equal(q("#detailTest").value,"1");
 assert.equal(d.querySelectorAll("#progressTimeline [data-act=progress-test]").length,1);
 await click('[data-act=close-student]');await goto("#/leaderboard");await click('[data-act=lb][data-v="1"]');
 // Teacher analytics: distinguish missing marks from low recorded scores.
 await goto("#/admin");await click('[data-act=tab][data-v=analytics]');
 assert.match(text("#teacherAnalytics"),/Admin only/);
 assert.match(text("#teacherAnalytics .insight-value"),/77.8%/);
 assert.match(text("#teacherAnalytics"),/3\/4 applicable marks recorded/);
 assert.match(text("#teacherAnalytics"),/Iman Example/);
 assert.match(text("#teacherAnalytics"),/1 unrecorded mark/);
 assert.doesNotMatch(text("#teacherAnalytics"),/Support Example/);
 await select("#analyticsTest",String(test.id));
 assert.match(text("#teacherAnalytics"),/46.7%/);
 assert.match(text("#teacherAnalytics"),/93.3%/);
 assert.match(text("#teacherAnalytics"),/No published subject's recorded average is below 60%/);
 assert.doesNotMatch(text("#teacherAnalytics"),/Recorded score below 50%/);
 await select("#analyticsTest","4");assert.match(text("#teacherAnalytics"),/No published applicable results/);
 await select("#analyticsClass","2");
 assert.equal(q("#analyticsTest").value,"");
 assert.match(text("#teacherAnalytics"),/43.3%/);
 assert.match(text("#teacherAnalytics"),/Subject to revise: Computer Science/);
 assert.match(text("#teacherAnalytics"),/Assessment to revisit: Class 10 Test/);
 assert.match(text("#teacherAnalytics"),/Support Example/);
 assert.match(text("#teacherAnalytics"),/Recorded score below 50%/);
 assert.doesNotMatch(text("#teacherAnalytics"),/Iman Example/);
 await select("#analyticsClass","3");assert.match(text("#teacherAnalytics"),/Legacy Class 11 Test/);
 assert.doesNotMatch(text("#teacherAnalytics"),/Class 9 Test/);
 await click('#teacherAnalytics [data-act=analytics-test][data-id="5"]');
 assert.equal(q("#analyticsTest").value,"5");
 await goto("#/leaderboard");await click('[data-act=lb][data-v="1"]');
 // Class-specific public test filters: old test winner, next test winner,
 // zero mark for a missing result, unpublished test, and reset on class switch.
 assert.match(text("#leaderboardTest"),/Class 9 Test 1/);
 assert.match(text("#leaderboardTest"),/Class 9 Test 2/);
 assert.doesNotMatch(text("#leaderboardTest"),/Class 10 Test|Class 11 Test|Legacy/);
 await select("#leaderboardTest","1");
 assert.match(text(".podium-item"),/Iman Example/);assert.match(text(".podium-item"),/29\/30/);
 await select("#leaderboardTest",String(test.id));
 assert.match(text(".podium-item"),/Ali Example/);assert.match(text(".podium-item"),/14\/15/);
 assert.match(d.querySelectorAll(".podium-item")[1].textContent,/0\/15/);
 assert.match(d.querySelectorAll(".podium-item")[1].textContent,/0\/1 tests/);
 await click('tr[data-act=open-student][data-id="1"]');
 assert.equal(q("#detailTest").value,String(test.id));assert.match(text(".stat-strip"),/0 \/ 15/);
 await click('[data-act=result-pdf]');
 assert.ok(opened);
 let body=opened.document.body.textContent;
 assert.match(body,/0 \/ 15/);assert.match(body,/0%/);assert.match(body,/0 \/ 1/);assert.match(body,/Not recorded · zero counted/);
 assert.ok(opened.document.querySelector('a[href^="https://wa.me/"]'),"Staff report should have WhatsApp action");
 assert.doesNotMatch(body,/Class 9 Test 1|Class 10 Test/);
 assert.match(opened.document.querySelector(".scope").textContent,/Class 9 Test 2/);
 await select("#detailTest","");
 await click('[data-act=result-pdf]');
 body=opened.document.body.textContent;
 assert.match(body,/29 \/ 45/);assert.match(body,/64.4%/);assert.match(body,/1 \/ 2/);assert.match(body,/All tests \(cumulative\)/);
 assert.match(body,/Class 9 Test 1/);assert.match(body,/Class 9 Test 2/);assert.doesNotMatch(body,/Pending Class 9 Test|Class 10 Test/);
 await select("#detailTest","4");
 await click('[data-act=result-pdf]');
 body=opened.document.body.textContent;
 assert.match(body,/No published applicable results for the selected test yet/);
 await select("#detailTest",String(test.id));
 console.log("PASS: result PDF preview selected test, cumulative scope, missing zero, unpublished test and class isolation.");

 assert.doesNotMatch(text(".table-wrap"),/Class 9 Test 1/);
 await select("#detailTest","1");assert.match(text(".stat-strip"),/29 \/ 30/);
 await click('[data-act=close-student]');assert.equal(q("#resultTest").value,String(test.id));
 assert.match(text('[data-act=open-student][data-id="1"] .result-score'),/0 \/ 15 marks · Not recorded/);
 await select("#resultTest","1");assert.match(text('[data-act=open-student][data-id="1"] .result-score'),/29 \/ 30/);
 await select("#resultTest","4");assert.match(text("#resultList"),/No results published yet/);
 await click('[data-act=rf][data-v="2"]');assert.equal(q("#resultTest").value,"");assert.doesNotMatch(text("#resultTest"),/Class 9 Test/);
 await select("#resultTest","2");assert.match(text("#resultList"),/20 \/ 30/);
 await goto("#/leaderboard");await click('[data-act=lb][data-v="2"]');
 assert.equal(q("#leaderboardTest").value,"");assert.doesNotMatch(text("#leaderboardTest"),/Class 9 Test/);
 await select("#leaderboardTest","2");assert.match(text(".podium-item"),/20\/30/);
 await click('[data-act=lb][data-v="3"]');assert.doesNotMatch(text("#leaderboardTest"),/Class 9 Test|Class 10 Test/);
 await select("#leaderboardTest","3");assert.match(text(".podium-item"),/23\/30/);
 assert.match(text("#leaderboardTest"),/Legacy Class 11 Test/);
 await select("#leaderboardTest","5");assert.match(text(".podium-item"),/8\/10/);
 await click('[data-act=lb][data-v="1"]');await select("#leaderboardTest","4");assert.match(text("#view"),/No results published for this test yet/);
 await select("#leaderboardTest","");assert.match(text(".podium-item"),/41\/45/);
 await goto("#/home");assert.match(text("#view"),/Top 10 Students/);
 await goto("#/leaderboard");await click('[data-act=lb][data-v="1"]');
 await click('tr[data-act=open-student][data-id="1"]');assert.match(text(".stat-strip"),/29 \/ 45/);assert.match(text(".stat-strip"),/1 \/ 2/);assert.doesNotMatch(text("#view"),/Class 10 Test/);
 await goto("#/admin");await click('[data-act=tab][data-v=import]');await select("#impClass","1");await select("#impExam",String(test.id));await select("#impSubject","1");
 await upload(csvFile("Roll No,Name,Marks\n9-1,Wrong Name,13\n"));assert.match(text("#previewBox"),/different name/);await click("[data-act=cancel-import]");
 await upload(excelFile([["Name","Obtained Marks"],["Ali Example",13.5],["New Example",12]]));
 assert.match(text("#previewBox"),/1 new student/);await click("[data-act=confirm-import]");
 let data=db();const added=data.students.find(s=>s.name==="New Example");assert.equal(added.class_id,1);assert.match(added.roll_no,/^AUTO-/);
 assert.equal(data.students.filter(s=>s.name==="Ali Example"&&s.class_id===1).length,1);
 assert.equal(data.marks.find(m=>m.student_id===2&&m.exam_id===1).obtained,27);assert.equal(data.marks.find(m=>m.student_id===2&&m.exam_id===test.id).obtained,13.5);
 assert.equal(data.marks.find(m=>m.student_id===3&&m.exam_id===2).obtained,20);
 // Reimport CSV and XLSX use the same class-local identity and upsert logic.
 await upload(csvFile("Name,Obtained Marks\nAli Example,13.5\nNew Example,12\n"));await click("[data-act=confirm-import]");
 data=db();assert.equal(data.students.filter(s=>s.name==="New Example").length,1);assert.equal(data.marks.filter(m=>m.student_id===added.id&&m.exam_id===test.id).length,1);
 await click('[data-act=tab][data-v=marks]');await select('[data-change=entry-class]',"1");await select('[data-change=entry-exam]',String(test.id));
 fill('#quickResultForm [name=name]',"Manual Example");fill('#quickResultForm [name=obtained]',"11.5");await submit("#quickResultForm");
 data=db();const manual=data.students.find(s=>s.name==="Manual Example");assert.equal(manual.class_id,1);assert.equal(data.marks.find(m=>m.student_id===manual.id&&m.exam_id===test.id).obtained,11.5);
 await goto("#/leaderboard");await click('[data-act=lb][data-v="1"]');
 assert.match(text(".podium-item"),/40.5\/45/);assert.match(d.querySelectorAll(".podium-item")[1].textContent,/29\/45/);
 await goto("#/admin");await click('[data-act=tab][data-v=analytics]');await click('[data-act=signout]');
 assert.ok(d.querySelector("#loginForm"));assert.equal(d.querySelector("#teacherAnalytics"),null);
 fill("#loginForm [name=email]","demo@example.test");fill("#loginForm [name=password]","demo");await submit("#loginForm");
 assert.ok(d.querySelector("#teacherAnalytics"));
 // Upload a key: spreadsheet question rows and an attached document; draft is
 // unavailable on the public Answer Keys page until explicit publication.
 await click('[data-act=tab][data-v=keys]');await select("#keyClass","1");await select("#keyExam",String(test.id));
 const keySheet=excelFile([["Number","Type","Question","Marks","Answer","Explanation"],
   ["1","MCQ","Which example is correct?",0.5,"B. Sample","This is why B is correct."],
   ["1","Short","Explain example",2,"Sample model response","Two marking points"],
   ["1","Long","Describe example",5,"Sample long response","Include correct definitions"]]);
 const setFile=async(sel,file)=>{const input=q(sel);Object.defineProperty(input,"files",{value:[file],configurable:true});input.dispatchEvent(new w.Event("change",{bubbles:true}));await sleep(70);};
 await setFile("#keyQuestionFile",keySheet);
 assert.equal(d.querySelectorAll("[data-key-row]").length,3);
 const guide=new Blob([Buffer.from("%PDF-1.4\nSynthetic guide")],{type:"application/pdf"});
 Object.defineProperty(guide,"name",{value:"marking-guide.pdf"});
 await setFile("#keyDocument",guide);
 assert.match(text("#answerKeyForm"),/Ready to upload: marking-guide.pdf/);
 async function saveKey(value){const form=q("#answerKeyForm");const submitter=q('#answerKeyForm button[value="'+value+'"]');form.dispatchEvent(new w.SubmitEvent("submit",{bubbles:true,cancelable:true,submitter}));await sleep(100);}
 await saveKey("draft");let k=db().test_answer_keys.find(k=>k.exam_id===test.id);
 assert.ok(k);assert.equal(k.published,false);assert.equal(k.items.length,3);assert.ok(k.attachment_path);
 await goto("#/answers");await select("#answerClass","1");await select("#answerExam",String(test.id));
 assert.match(text("#view"),/not published an answer key/);assert.doesNotMatch(text("#view"),/Sample model response/);
 await goto("#/admin");await click('[data-act=tab][data-v=keys]');
 await saveKey("publish");k=db().test_answer_keys.find(k=>k.exam_id===test.id);
 assert.equal(k.published,true);assert.equal(k.items.length,3);
 await goto("#/answers");await select("#answerClass","1");await select("#answerExam",String(test.id));
 assert.match(text("#view"),/B. Sample/);assert.match(text("#view"),/This is why B is correct/);
 assert.match(text("#view"),/Sample model response/);assert.match(text("#view"),/Sample long response/);assert.match(text("#view"),/marking-guide.pdf/);
 await click('[data-act=answer-file]:not([data-mode])');assert.equal(downloaded.filename,"marking-guide.pdf");assert.ok(downloaded.size>0);
 await select("#answerClass","2");assert.doesNotMatch(text("#view"),/Sample model response/);
 await goto("#/admin");await click('[data-act=tab][data-v=keys]');await click('[data-act=signout]');
 await goto("#/answers");await select("#answerClass","1");await select("#answerExam",String(test.id));
 assert.match(text("#view"),/This is why B is correct/);
 await goto("#/admin");fill("#loginForm [name=email]","demo@example.test");fill("#loginForm [name=password]","demo");await submit("#loginForm");
 await click('[data-act=tab][data-v=keys]');await saveKey("draft");
 await goto("#/answers");assert.match(text("#view"),/not published an answer key/);
 assert.equal(db().marks.filter(m=>m.exam_id===test.id).length,3);
 // Public students may view and print both report scopes, without a WhatsApp link.
 await goto("#/admin");await click('[data-act=signout]');
 await goto("#/leaderboard");await click('[data-act=lb][data-v="1"]');await click('tr[data-act=open-student][data-id="2"]');
 await click('[data-act=result-pdf]');assert.ok(opened.document.querySelector('button'));assert.equal(opened.document.querySelector('a[href^="https://wa.me/"]'),null);
 await click('[data-act=weekly-report]');assert.ok(opened.document.querySelector('button'));assert.equal(opened.document.querySelector('a[href^="https://wa.me/"]'),null);
 console.log("PASS: public result and weekly reports can print but cannot launch WhatsApp; staff can prepare messages.");
 assert.equal(err,undefined);
 console.log("PASS: actual XLSX question rows, attached PDF, private draft, publish/download, class isolation, unpublish.");

 console.log("PASS: progress dashboard trends and drill-down, class analytics with missing/low separation, admin gate; per-test leaderboard/results/detail across all classes, unpublished tests, zero for missing marks, cumulative ranking, home view, manual enrollment/updates, XLSX/CSV import, conflict rejection and duplicate-free re-import.");
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>w.close());
