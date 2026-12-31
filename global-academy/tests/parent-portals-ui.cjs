const {JSDOM}=require('jsdom'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=n=>fs.readFileSync(path.resolve(__dirname,'..',n),'utf8');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const A='admin-user',F='family-user',G='other-family';
const data={classes:[{id:1,name:'Class 9'},{id:2,name:'Class 10'}],subjects:[{id:1,class_id:1,name:'Computer Science'},{id:2,class_id:2,name:'Biology'}],
 students:[{id:1,class_id:1,roll_no:'SECRET-A',name:'Child Example',elective_group:'computer'},{id:2,class_id:1,roll_no:'SECRET-B',name:'Other Example',elective_group:'computer'},{id:3,class_id:2,roll_no:'SECRET-C',name:'Sibling Example',elective_group:'biology'}],
 exams:[{id:1,class_id:1,name:'Test A',max_marks:30,exam_date:'2026-12-29',subject_id:1},{id:2,class_id:1,name:'Test B',max_marks:15,exam_date:'2026-12-30',subject_id:1},{id:3,class_id:2,name:'Test C',max_marks:30,subject_id:2}],
 marks:[{id:1,student_id:1,exam_id:1,subject_id:1,obtained:27},{id:2,student_id:2,exam_id:1,subject_id:1,obtained:21},{id:3,student_id:2,exam_id:2,subject_id:1,obtained:12},{id:4,student_id:3,exam_id:3,subject_id:2,obtained:22}],
 family_profiles:[{user_id:F,email:'parent@example.test',display_name:'Example Parent',active:true},{user_id:G,email:'other@example.test',display_name:'Other Parent',active:true}],
 family_students:[{user_id:F,student_id:1},{user_id:F,student_id:3},{user_id:G,student_id:2}],teacher_profiles:[],teacher_subjects:[],parent_contacts:[{student_id:1,whatsapp_phone:'PRIVATE-PHONE'}],test_answer_keys:[],study_notes:[]};
const board=[{name:'Other Example',class_id:1,elective_group:'computer',obt:33,mx:45,pct:73.3,taken:2,tests:2},{name:'Child Example',class_id:1,elective_group:'computer',obt:27,mx:45,pct:60,taken:1,tests:2}];
const snap={published:[{class_id:1,exam_id:1,subject_id:1},{class_id:1,exam_id:2,subject_id:1},{class_id:2,exam_id:3,subject_id:2}],boards:{'0|0|':board,'1|0|':board,'1|2|':[ {...board[0],obt:12,mx:15,pct:80,taken:1,tests:1},{...board[1],obt:0,mx:15,pct:0,taken:0,tests:1} ]},own_ranks:{'1|0':{rank:2,count:2},'1|1':{rank:1,count:2},'1|2':{rank:2,count:2},'1|-1':{rank:2,count:2},'3|0':{rank:1,count:1}}};
const response=(obj,status=200)=>({ok:status>=200&&status<300,status,statusText:"",json:async()=>obj,text:async()=>JSON.stringify(obj)});
function mount(start,role){
 const dom=new JSDOM(read('index.html'),{url:'https://example.test/'+start,runScripts:'outside-only',pretendToBeVisual:true});
 const w=dom.window,d=w.document,calls=[];let error,report;
 w.addEventListener('error',e=>error=e.error||Error(e.message));w.scrollTo=()=>{};w.confirm=()=>true;
 w.APP_CONFIG={SUPABASE_URL:'https://backend.invalid',SUPABASE_ANON_KEY:'public-fake'};
 if(role)w.localStorage.setItem('ga_auth_session_v1',JSON.stringify({access_token:role,expires_at:4102444800,email:role+'@example.test'}));
 w.open=()=>{const pop=new JSDOM('<html><body></body></html>',{url:'https://example.test/'});report=pop.window;report.focus=()=>{};return report;};
 w.fetch=async(raw,opts={})=>{
  const u=new URL(raw),name=u.pathname.split('/').pop(),auth=opts.headers?.Authorization?.split(' ')[1]||'public-fake';
  const body=opts.body?JSON.parse(opts.body):null,method=opts.method||'GET';
  calls.push({name,auth,method,body});
  if(u.pathname.includes('/auth/v1/token'))return response({access_token:F,expires_at:4102444800,user:{email:'parent@example.test'}});
  if(name==='logout')return response({});
  if(name==='ga_portal_snapshot')return response({...snap,own_ranks:auth===F?snap.own_ranks:{}});
  if(name==='family-admin'){
   assert.equal(auth,A);
   if(body.action==='create'){data.family_profiles.push({user_id:'new',email:body.email,display_name:body.display_name,active:true});data.family_students.push(...body.student_ids.map(student_id=>({user_id:'new',student_id})));return response({ok:true});}
   if(body.action==='update'){data.family_profiles.find(p=>p.user_id===body.user_id).active=body.active;data.family_students=data.family_students.filter(l=>l.user_id!==body.user_id).concat(body.student_ids.map(student_id=>({user_id:body.user_id,student_id})));return response({ok:true});}
   return response({ok:true});
  }
  if(Number(u.searchParams.get('offset'))>0)return response([]);
  if(name==='test_answer_key_editors')return response(auth===A?[{user_id:A}]:[]);
  if(name==='family_profiles')return response(auth===A?data[name]:data[name].filter(p=>p.user_id===auth));
  const linked=data.family_profiles.some(p=>p.user_id===auth&&p.active)?data.family_students.filter(l=>l.user_id===auth).map(l=>l.student_id):[];
  if(name==='family_students')return response(auth===A?data[name]:data[name].filter(l=>l.user_id===auth&&linked.includes(l.student_id)));
  if(name==='students'||name==='marks'){
   assert.notEqual(auth,'public-fake','guest attempted raw read');
   return response(auth===A?data[name]:data[name].filter(x=>linked.includes(name==='students'?x.id:x.student_id)));
  }
  if(name==='parent_contacts')assert.equal(auth,A);
  return response(data[name]||[]);
 };
 w.eval(['auth.js','charts.js','db.js','notes.js','staff.js','family.js','app.js'].map(read).join('\n'));
 const q=s=>{const v=d.querySelector(s);assert.ok(v,s);return v;};
 const wait=async(fn,msg)=>{for(let i=0;i<100;i++){if(error)throw error;if(fn())return;await sleep(10);}throw Error('Timeout '+msg+' '+d.querySelector('#view')?.textContent);};
 const goto=async h=>{w.location.hash=h;await sleep(35);};
 const change=(s,v)=>{q(s).value=String(v);q(s).dispatchEvent(new w.Event('change',{bubbles:true}));};
 const submit=s=>q(s).dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
 return {w,d,calls,q,wait,goto,change,submit,report:()=>report};
}
(async()=>{
 const a=mount('#/results');
 await a.wait(()=>a.d.querySelector('#loginForm'),'parent gate');
 assert.match(a.q('.auth-head').textContent,/Student & Parent Sign In/);
 assert.doesNotMatch(a.q('#view').textContent,/Child Example|Other Example|SECRET/);
 assert.equal(a.calls.filter(c=>c.name==='students'||c.name==='marks').length,0);
 await a.goto('#/leaderboard');assert.match(a.q('#view').textContent,/Other Example/);assert.doesNotMatch(a.q('#view').textContent,/SECRET/);assert.equal(a.d.querySelector('[data-act=open-student]'),null);
 await a.goto('#/results');a.q('#loginForm [name=email]').value='parent@example.test';a.q('#loginForm [name=password]').value='fictional-password';a.submit('#loginForm');
 await a.wait(()=>a.d.querySelector('#familyChild'),'family portal');
 assert.equal(a.q('#familyChild').options.length,2);
 assert.match(a.q('.student-head').textContent,/Child Example/);assert.doesNotMatch(a.q('#view').textContent,/Other Example|SECRET-B|PRIVATE-PHONE/);
 assert.match(a.q('.stat-strip').textContent,/27 \/ 45/);assert.match(a.q('.stat-strip').textContent,/2 \/ 2/);
 assert.equal(a.d.querySelector('#searchInput'),null);
 a.change('#detailTest',2);await sleep(25);assert.match(a.q('.stat-strip').textContent,/0 \/ 15/);
 a.q('[data-act=result-pdf]').click();assert.match(a.report().document.body.textContent,/Child Example/);
 assert.match(a.report().document.body.textContent,/Not recorded/);assert.doesNotMatch(a.report().document.body.textContent,/Other Example|WhatsApp/);
 const forged=a.d.createElement('button');forged.dataset.act='open-student';forged.dataset.id='2';a.d.body.appendChild(forged);forged.click();assert.match(a.q('.student-head').textContent,/Child Example/);
 a.change('#familyChild',3);await sleep(25);assert.match(a.q('.student-head').textContent,/Sibling Example/);assert.match(a.q('.stat-strip').textContent,/22 \/ 30/);
 await a.goto('#/admin');assert.match(a.q('#view').textContent,/Private family account/);assert.equal(a.d.querySelector('[data-v=families]'),null);
 await a.goto('#/results');a.q('[data-act=signout]').click();await a.wait(()=>a.d.querySelector('#loginForm'),'signed out');assert.equal(a.w.localStorage.getItem('ga_auth_session_v1'),null);assert.doesNotMatch(a.q('#view').textContent,/Child Example|Sibling Example/);a.w.close();
 const admin=mount('#/admin',A);await admin.wait(()=>admin.d.querySelector('[data-v=families]'),'admin tab');
 admin.q('[data-v=families]').click();assert.match(admin.q('#view').textContent,/3 \/ 3/);
 admin.q('#familyName').value='New Family';admin.q('#familyEmail').value='new@example.test';admin.q('#familyPassword').value='fictionalPassword123';
 admin.q('[name=student_ids][value="1"]').checked=true;admin.submit('#familyAccountForm');await admin.wait(()=>admin.d.querySelector('[data-family-id=new]'),'created account');
 assert.deepEqual(admin.calls.find(c=>c.name==='family-admin').body.student_ids,[1]);
 admin.q('[data-family-id=new]').click();admin.q('#familyStatus').value='false';admin.submit('#familyAccountForm');
 await admin.wait(()=>!data.family_profiles.find(p=>p.user_id==='new').active,'account suspended');admin.w.close();
 console.log('PASS: guest sees leaderboard only, private login, sibling-only chooser, correct missing test totals and rank, PDF scoped to child, forged link ignored, admin blocked for parent, logout, admin provisions/suspends account.');
})().catch(e=>{console.error(e);process.exitCode=1});
