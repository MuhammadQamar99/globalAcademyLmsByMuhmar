import assert from 'node:assert/strict';
let handler, calls=[], failSave=false;
const A='00000000-0000-4000-8000-000000000001',T='00000000-0000-4000-8000-000000000002',N='00000000-0000-4000-8000-000000000003';
globalThis.Deno={serve:h=>handler=h,env:{get:k=>({SUPABASE_URL:"https://test.invalid",SUPABASE_ANON_KEY:"fake-public",SUPABASE_SERVICE_ROLE_KEY:"fake-service"})[k]}};
globalThis.fetch=async(raw,opts={})=>{
 const url=new URL(raw),headers=opts.headers||{},method=opts.method||"GET",body=opts.body?JSON.parse(opts.body):null;
 calls.push({path:url.pathname,method,key:headers.apikey,body});
 if(url.pathname==="/auth/v1/user"){if(headers.Authorization==="Bearer admin")return Response.json({id:A,is_anonymous:false});if(headers.Authorization==="Bearer teacher")return Response.json({id:T,is_anonymous:false});return Response.json({}, {status:401});}
 if(url.pathname.endsWith("/test_answer_key_editors"))return Response.json(headers.apikey==="fake-public"&&headers.Authorization==="Bearer admin"?[{user_id:A}]:[]);
 if(url.pathname.endsWith("/subjects"))return Response.json([{id:1}]);
 if(url.pathname.endsWith("/teacher_profiles"))return Response.json(url.searchParams.get("user_id")==="eq."+T?[{user_id:T,email:"teacher@example.test"}]:[]);
 if(url.pathname==="/auth/v1/admin/users"&&method==="POST")return Response.json({id:N});
 if(url.pathname.endsWith("/ga_save_teacher"))return failSave?Response.json({}, {status:400}):new Response(null,{status:204});
 if(url.pathname===("/auth/v1/admin/users/"+N)&&method==="DELETE")return new Response(null,{status:204});
 if(url.pathname===("/auth/v1/admin/users/"+T)&&method==="PUT")return Response.json({id:T});
 throw Error("Unexpected request "+url.pathname);
};
await import("../supabase/functions/teacher-admin/index.ts");
const call=(token,body,origin="https://globalacademylmsbymuhmar.netlify.app")=>handler(new Request("https://test.invalid/functions/v1/teacher-admin",{method:"POST",headers:{Authorization:"Bearer "+token,Origin:origin,"Content-Type":"application/json"},body:JSON.stringify(body)}));
const payload={action:"create",display_name:"Example Teacher",email:"new@example.test",password:"fictionalPass123!",subject_ids:[1]};
let r=await call("teacher",payload);assert.equal(r.status,403);assert.equal(calls.filter(c=>c.key==="fake-service").length,0);
r=await call("invalid",payload);assert.equal(r.status,401);assert.equal(calls.filter(c=>c.key==="fake-service").length,0);
r=await call("admin",payload,"https://untrusted.invalid");assert.equal(r.status,403);
r=await call("admin",payload);assert.equal(r.status,200);assert.deepEqual(calls.find(c=>c.path.endsWith("/ga_save_teacher")).body.p_subject_ids,[1]);
r=await call("admin",{action:"update",user_id:T,display_name:"Example",active:false,subject_ids:[]});assert.equal(r.status,200);assert.equal(calls.filter(c=>c.path.endsWith("/ga_save_teacher")).at(-1).body.p_active,false);
r=await call("admin",{action:"reset-password",user_id:A,password:"fictionalPass123!"});assert.equal(r.status,404);
r=await call("admin",{action:"reset-password",user_id:T,password:"fictionalPass123!"});assert.equal(r.status,200);
failSave=true;r=await call("admin",payload);assert.equal(r.status,400);assert.ok(calls.some(c=>c.path.endsWith(N)&&c.method==="DELETE"));
console.log("PASS: teacher admin endpoint verifies real admin first, refuses teacher/invalid/origin, provisions scoped account, suspension/reset, protects admin IDs and rolls back failed provisioning.");
