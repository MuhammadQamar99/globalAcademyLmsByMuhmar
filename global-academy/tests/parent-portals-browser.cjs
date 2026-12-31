// Real browser against fictional data, no production access.
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),origin='https://portal-demo.test',backend='https://portal-api.test';
const student={id:1,name:'Example Student',roll_no:'PRIVATE-A1',class_id:1,elective_group:'computer'};
const other={id:2,name:'Other Student',roll_no:'PRIVATE-B2',class_id:1,elective_group:'computer'};
const fixture={classes:[{id:1,name:'Class 9'}],subjects:[{id:1,name:'Computer Science',class_id:1}],exams:[{id:1,class_id:1,name:'Chapter 1',max_marks:30,subject_id:1},{id:2,class_id:1,name:'Chapter 2',max_marks:15,subject_id:1}],
 students:[student,other],marks:[{id:1,student_id:1,exam_id:1,subject_id:1,obtained:27},{id:2,student_id:2,exam_id:1,subject_id:1,obtained:21},{id:3,student_id:2,exam_id:2,subject_id:1,obtained:12}],family_profiles:[{user_id:'family',display_name:'Example Parent',email:'parent@example.test',active:true}],family_students:[{user_id:'family',student_id:1}]};
const top=[{name:other.name,class_id:1,elective_group:other.elective_group,obt:33,mx:45,pct:73.3,taken:2,tests:2},{name:student.name,class_id:1,elective_group:student.elective_group,obt:27,mx:45,pct:60,taken:1,tests:2}];
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/tmp/chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});try{
 const page=await browser.newPage({viewport:{width:390,height:844}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{
  const u=new URL(route.request().url());
  if(u.origin===origin){
   const name=u.pathname==='/'?'index.html':u.pathname.slice(1);
   if(name==='config.js')return route.fulfill({contentType:'application/javascript',body:'window.APP_CONFIG={SUPABASE_URL:"'+backend+'",SUPABASE_ANON_KEY:"demo-key"};'});
   const file=path.resolve(root,name);
   if(!file.startsWith(root+'/')||!fs.existsSync(file))return route.fulfill({status:404,body:''});
   const mime=name.endsWith('.js')?'application/javascript':name.endsWith('.css')?'text/css':name.endsWith('.html')?'text/html':'image/jpeg';
   return route.fulfill({contentType:mime,body:fs.readFileSync(file)});
  }
  if(u.origin!==backend)return route.abort();
  const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'apikey, authorization, content-type','Access-Control-Allow-Methods':'GET,POST,OPTIONS'};
  if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers});
  const reply=obj=>route.fulfill({status:200,headers,contentType:'application/json',body:JSON.stringify(obj)});
  const name=u.pathname.split('/').pop(),auth=route.request().headers().authorization;
  if(name==='token')return reply({access_token:'family',expires_at:4102444800,user:{email:'parent@example.test'}});
  if(name==='logout')return reply({});
  if(name==='ga_portal_snapshot')return reply({published:[{class_id:1,exam_id:1,subject_id:1},{class_id:1,exam_id:2,subject_id:1}],boards:{'0|0|':top,'1|0|':top},own_ranks:auth==='Bearer family'?{'1|0':{rank:2,count:2},'1|2':{rank:2,count:2}}:{}});
  if(+u.searchParams.get('offset')>0)return reply([]);
  if(['students','marks','family_profiles','family_students'].includes(name)){
   assert.equal(auth,'Bearer family');
   return reply(name==='students'?[student]:name==='marks'?fixture.marks.filter(m=>m.student_id===1):fixture[name]);
  }
  return reply(fixture[name]||[]);
 });
 await page.goto(origin+'/#/home');await page.getByText('Private results',{exact:true}).waitFor();
 assert.equal(await page.locator('[data-act=open-student]').count(),0);
 assert.equal(await page.getByText(/PRIVATE-[AB]/).count(),0);
 await page.getByRole('link',{name:'Student / Parent Sign In'}).click();
 await page.locator('#loginForm [name=email]').fill('parent@example.test');
 await page.locator('#loginForm [name=password]').fill('fictional-password');
 await page.locator('#loginForm button[type=submit]').click();
 await page.getByRole('heading',{name:'My Student Portal'}).waitFor();
 assert.equal(await page.locator('#familyChild option').count(),1);
 assert.equal(await page.getByText('Other Student',{exact:true}).count(),0);
 assert.equal(await page.getByText('27 / 45',{exact:true}).count(),1);
 await page.locator('#detailTest').selectOption('2');
 await page.getByText('0 / 15',{exact:true}).waitFor();
 const widths=await page.evaluate(()=>({body:document.documentElement.scrollWidth,client:document.documentElement.clientWidth}));
 assert.ok(widths.body<=widths.client+1,JSON.stringify(widths));
 await page.screenshot({path:'/tmp/parent-portal-mobile.png',fullPage:true});
 await page.setViewportSize({width:1280,height:800});
 await page.locator('#detailTest').selectOption('');
 await page.screenshot({path:'/tmp/parent-portal-desktop.png',fullPage:true});
 assert.deepEqual(errors,[]);
 console.log('PASS: live browser mobile and desktop private portal, guest board, sign-in, score scopes, no overflow or JS errors.');
 }finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1});
