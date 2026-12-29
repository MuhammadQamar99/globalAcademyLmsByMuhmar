// Local PostgreSQL/RLS regression test; no live users, answers or files.
const {PGlite}=require("@electric-sql/pglite");
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const STAFF="00000000-0000-0000-0000-000000000001",OTHER="00000000-0000-0000-0000-000000000002";
(async()=>{const db=new PGlite();try {
 await db.exec(`
 create role anon;create role authenticated;
 create schema auth; create schema storage;
 create table auth.users(id uuid primary key,email_confirmed_at timestamptz,is_anonymous boolean default false);
 create function auth.uid() returns uuid stable language sql as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 grant usage on schema auth,storage to anon,authenticated; grant execute on function auth.uid() to anon,authenticated;
 create table public.classes(id bigint primary key);
 create table public.exams(id bigint primary key,class_id bigint references classes(id));
 create table public.students(id bigint primary key,class_id bigint references classes(id));
 create table public.marks(id bigint primary key,exam_id bigint references exams(id),student_id bigint references students(id));
 grant select on public.classes,public.exams,public.students,public.marks to anon,authenticated;
 create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
 create table storage.objects(id bigint generated always as identity,bucket_id text references storage.buckets(id),name text);
 alter table storage.objects enable row level security;
 grant select,insert,delete on storage.objects to anon,authenticated;
 insert into auth.users values('${STAFF}',now(),false);
 insert into classes values(1),(2),(3);
 insert into exams values(1,1),(2,2),(3,null);
 insert into students values(1,1),(2,2);
 insert into marks values(1,3,2);
 `);
 const migration=fs.readFileSync(path.join(__dirname,"../migrations/test-answer-keys.sql"),"utf8");
 await db.exec(migration);
 // New account does not become an editor on later migration application.
 await db.exec(`insert into auth.users values('${OTHER}',now(),false)`);
 await db.exec(migration);
 const count=async(table)=>(await db.query("select count(*)::int n from "+table)).rows[0].n;
 assert.equal(await count("public.test_answer_key_editors"),1);
 assert.equal((await db.query("select public,file_size_limit from storage.buckets where id='test-answer-keys'")).rows[0].public,false);
 const role=async(r,id="")=>{await db.exec(`reset role;set request.jwt.claim.sub='${id}';set role ${r}`);};
 await role("authenticated",STAFF);
 await db.exec("insert into storage.objects(bucket_id,name) values('test-answer-keys','1/1/abc.pdf')");
 await db.exec(`insert into public.test_answer_keys(exam_id,class_id,items,attachment_path,attachment_name,attachment_type)
 values(1,1,'[{"number":"1","type":"mcq","answer":"B","explanation":"Reason"}]','1/1/abc.pdf','guide.pdf','application/pdf')`);
 await assert.rejects(db.exec("insert into public.test_answer_keys(exam_id,class_id) values(1,2)"),/belong to the selected class/);
 await db.exec("insert into public.test_answer_keys(exam_id,class_id) values(3,2)");
 await assert.rejects(db.exec("insert into public.test_answer_keys(exam_id,class_id) values(3,1)"),/belong to the selected class/);
 await role("anon");assert.equal(await count("public.test_answer_keys"),0);assert.equal(await count("storage.objects"),0);
 await role("authenticated",OTHER);assert.equal(await count("public.test_answer_keys"),0);assert.equal(await count("public.test_answer_key_editors"),0);
 await assert.rejects(db.exec("insert into public.test_answer_keys(exam_id,class_id) values(2,2)"),/row-level security/);
 await assert.rejects(db.exec("insert into storage.objects(bucket_id,name) values('test-answer-keys','2/2/no.pdf')"),/row-level security/);
 await role("authenticated",STAFF);
 await db.exec("update public.test_answer_keys set published=true where exam_id=1 and class_id=1");
 await role("anon");assert.equal(await count("public.test_answer_keys"),1);assert.equal(await count("storage.objects"),1);
 assert.equal(await count("public.test_answer_key_editors"),0);
 await role("authenticated",STAFF);
 // Staff cannot delete currently linked files by accident.
 assert.equal((await db.query("delete from storage.objects where name='1/1/abc.pdf' returning name")).rows.length,0);
 await db.exec("update public.test_answer_keys set published=false where exam_id=1");
 await role("anon");assert.equal(await count("public.test_answer_keys"),0);assert.equal(await count("storage.objects"),0);
 await role("authenticated",STAFF);
 await db.exec("update public.test_answer_keys set attachment_path=null,attachment_name=null,attachment_type=null where exam_id=1");
 assert.equal((await db.query("delete from storage.objects where name='1/1/abc.pdf' returning name")).rows.length,1);
 await db.exec("reset role;");
 assert.equal(await count("public.marks"),1);
 console.log("PASS: answer-key migration, private bucket, staff allowlist, draft/publish/unpublish RLS, class/legacy scope, safe attachment cleanup.");
 }finally{await db.close();}})().catch(e=>{console.error(e);process.exitCode=1});
