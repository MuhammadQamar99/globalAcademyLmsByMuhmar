// Isolated local browser test. No live students or Supabase connections.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const origin='https://notes-demo.test';
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844},acceptDownloads:true});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
    const u=new URL(route.request().url());
    if(u.origin!==origin){await route.abort();return;}
    const name=u.pathname==='/'?'index.html':u.pathname.slice(1);
    if(name==='config.js'){await route.fulfill({contentType:'application/javascript',body:'window.APP_CONFIG={};'});return;}
    const file=path.resolve(root,name);
    if(!file.startsWith(root+'/')||!fs.existsSync(file)){await route.fulfill({status:404,body:''});return;}
    const mime=name.endsWith('.js')?'application/javascript':name.endsWith('.css')?'text/css':name.endsWith('.html')?'text/html':'image/jpeg';
    await route.fulfill({contentType:mime,body:fs.readFileSync(file)});
  });
  await page.goto(origin+'/#/notes');
  await page.getByText("Your teachers haven't published study resources yet.").waitFor();
  assert.equal(await page.locator('#notesUploadForm').count(),0);
  // Admin login in demo only, using the actual site's navigation.
  await page.goto(origin+'/#/admin');
  await page.locator('#loginForm').waitFor();
  await page.locator('#loginForm [name=email]').fill('teacher@example.test');
  await page.locator('#loginForm [name=password]').fill('demo-only');
  await page.locator('#loginForm button[type=submit]').click();
  await page.locator('[data-act=tab][data-v=notes]').click();
  await page.locator('#noteClass').selectOption({label:'Class 9'});
  await page.locator('#noteSubject').selectOption({label:'Computer Science'});
  await page.locator('#noteChapter').fill('Chapter 6');
  await page.locator('#noteFiles').setInputFiles([
   {name:'CS MCQs.csv',mimeType:'text/csv',buffer:Buffer.from('Question,Answer\nExample,B\n')},
   {name:'CS Practice.csv',mimeType:'text/csv',buffer:Buffer.from('Question,Answer\nExample,C\n')}
  ]);
  await page.getByRole('button',{name:'Save as draft'}).click();
  await page.getByText('2 resources saved as draft.').waitFor();
  assert.equal(await page.locator('.notes-card').count(),2);
  const draft=page.locator('.notes-card').filter({hasText:'CS MCQs'});
  await draft.getByRole('button',{name:'Publish',exact:true}).click();
  await page.getByText('Resource published.').waitFor();
  await page.goto(origin+'/#/notes');
  await page.getByText('1 resource',{exact:true}).waitFor();
  assert.equal(await page.locator('.notes-card').count(),1);
  assert.equal(await page.getByText('CS Practice.csv',{exact:true}).count(),0);
  await page.locator('#noteFilterClass').selectOption({label:'Class 10'});
  await page.getByText('No resources match these filters.').waitFor();
  await page.locator('#noteFilterClass').selectOption({label:'Class 9'});
  await page.locator('#noteFilterSubject').selectOption({label:'Computer Science'});
  await page.locator('#noteFilterChapter').selectOption({label:'Chapter 6'});
  await page.locator('#noteFilterKind').selectOption({label:'MCQ practice'});
  await page.getByText('1 resource',{exact:true}).waitFor();
  const dl=page.waitForEvent('download');
  await page.getByRole('button',{name:'Download',exact:true}).click();
  assert.equal((await dl).suggestedFilename(),'CS MCQs.csv');
  await page.locator('#noteSearch').fill('nonexistent');
  await page.getByText('No resources match these filters.').waitFor();
  await page.locator('#noteSearch').clear();
  await page.getByText('1 resource',{exact:true}).waitFor();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'mobile layout overflow');
  await page.goto(origin+'/#/admin');await page.locator('[data-act=tab][data-v=notes]').click();
  await page.locator('.notes-card').filter({hasText:'CS MCQs'}).getByRole('button',{name:'Edit details'}).click();
  await page.locator('#noteTitle').fill('Chapter 6 MCQs Revised');
  await page.getByRole('button',{name:'Save changes'}).click();
  await page.getByText('Resource details saved.').waitFor();
  await page.getByRole('heading',{name:'Chapter 6 MCQs Revised'}).waitFor();
  await page.locator('.notes-card').filter({hasText:'Chapter 6 MCQs Revised'}).getByRole('button',{name:'Unpublish'}).click();
  await page.getByText('Resource unpublished.').waitFor();
  await page.goto(origin+'/#/notes');await page.getByText("Your teachers haven't published study resources yet.").waitFor();
  await page.goto(origin+'/#/admin');await page.locator('[data-act=tab][data-v=notes]').click();
  page.once('dialog',dialog=>dialog.accept());
  await page.locator('.notes-card').filter({hasText:'Chapter 6 MCQs Revised'}).getByRole('button',{name:'Delete'}).click();
  await page.getByText('Resource deleted.').waitFor();
  assert.equal(await page.locator('.notes-card').count(),1);
  await page.locator('[data-act=signout]').click();
  await page.goto(origin+'/#/notes');await page.getByText("Your teachers haven't published study resources yet.").waitFor();
  await page.goto(origin+'/#/leaderboard');await page.getByRole('heading',{name:/Leaderboard/}).first().waitFor();
  assert.deepEqual(errors,[]);
  console.log('PASS: real mobile browser: admin bulk upload, draft isolation, class/subject/chapter/type filtering, search, download, edit, unpublish, delete, signout, leaderboard regression.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
