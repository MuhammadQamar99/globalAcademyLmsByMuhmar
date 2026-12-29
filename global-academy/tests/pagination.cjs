const assert=require("node:assert/strict"),vm=require("node:vm"),fs=require("node:fs"),path=require("node:path");
(async()=>{
 const records=Array.from({length:1254},(_,i)=>({id:i+1}));
 const context={window:{APP_CONFIG:{SUPABASE_URL:"https://example.invalid",SUPABASE_ANON_KEY:"demo"}},console,
  fetch:async url=>{
   const u=new URL(url);
   const rows=u.pathname.endsWith("/classes")?[{id:1}]:records;
   const off=Number(u.searchParams.get("offset")||0),limit=Math.min(Number(u.searchParams.get("limit")||500),137);
   return {ok:true,text:async()=>JSON.stringify(rows.slice(off,off+limit))};
  }};
 vm.createContext(context);
 vm.runInContext(fs.readFileSync(path.join(__dirname,"../db.js"),"utf8")+"\nthis.DB=DB;",context);
 assert.equal((await context.DB.init()).mode,"cloud");
 const all=await context.DB.list("marks");
 assert.equal(all.length,1254);assert.equal(all[1253].id,1254);
 console.log("PASS: all 1,254 records loaded across server-capped pages.");
})().catch(e=>{console.error(e);process.exitCode=1;});
