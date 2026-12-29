// Run: npm install --no-save @electric-sql/pglite && node global-academy/tests/migration-class-tests.cjs
// PostgreSQL-compatible local WASM database, synthetic data only.
const {PGlite}=require("@electric-sql/pglite");
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
(async()=>{
 const db=new PGlite();
 try {
  await db.exec(`
 create table classes (id bigint primary key,name text);
 create table students (id bigint primary key,class_id bigint references classes(id));
 create table subjects (id bigint primary key,class_id bigint references classes(id));
 create table exams (id bigint primary key,name text);
 create table marks (id bigint primary key,student_id bigint references students(id),subject_id bigint references subjects(id),exam_id bigint references exams(id),obtained numeric);
 insert into classes values(1,'9'),(2,'10'),(3,'11');
 insert into students values(1,1),(2,2),(3,3);
 insert into subjects values(1,1),(2,2),(3,3);
 insert into exams values(1,'Legacy');
 insert into marks values(1,1,1,1,29),(2,2,2,1,28);
 `);
  const migration=fs.readFileSync(path.join(__dirname,"../migrations/class-tests.sql"),"utf8");
  await db.exec(migration);await db.exec(migration); // idempotent
  assert.equal((await db.query("select count(*)::int as n from marks")).rows[0].n,2);
  await assert.rejects(db.exec("insert into exams (id,name) values(2,'No class')"),/Choose a class/);
  await db.exec("insert into exams values(2,'Class 9 Test',1),(3,'Class 10 Test',2),(4,'Class 11 Test',3)");
  await db.exec("insert into marks values(3,1,1,2,14)");
  await assert.rejects(db.exec("insert into marks values(4,2,2,2,14)"),/must belong to the test class/);
  await assert.rejects(db.exec("insert into marks values(5,3,3,2,14)"),/must belong to the test class/);
  await assert.rejects(db.exec("insert into marks values(6,1,2,2,14)"),/must belong to the test class/);
  await assert.rejects(db.exec("update exams set class_id=2 where id=2"),/other classes already have marks/);
  await assert.rejects(db.exec("update exams set class_id=null where id=2"),/Choose a class/);
  await assert.rejects(db.exec("update exams set class_id=1 where id=1"),/other classes already have marks/);
  await assert.rejects(db.exec("update students set class_id=2 where id=1"),/Keep this enrollment/);
  assert.equal((await db.query("select count(*)::int as n from marks")).rows[0].n,3);
  console.log("PASS: migration applies twice, preserves legacy results, rejects unscoped new tests and cross-class marks, protects test history.");
 } finally {await db.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
