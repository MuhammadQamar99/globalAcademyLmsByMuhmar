// Only academy administrators may provision, assign or suspend teacher accounts.
// The service key never leaves this function; authorization is rechecked for every call.
const origin = "https://globalacademylmsbymuhmar.netlify.app";
const cors = {"Access-Control-Allow-Origin": origin,"Access-Control-Allow-Methods":"POST, OPTIONS",
 "Access-Control-Allow-Headers":"authorization, apikey, content-type","Vary":"Origin","Cache-Control":"no-store"};
const reply=(status:number,body:unknown)=>Response.json(body,{status,headers:cors});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const emailPattern=/^[^\s@]+@[^\s@]+\.[^\s@]+$/;
class HttpError extends Error {status:number;constructor(status:number,message:string){super(message);this.status=status;}}
function passwordValid(p:unknown){return typeof p==="string"&&p.length>=12&&new TextEncoder().encode(p).length<=72;}
Deno.serve(async (req:Request)=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 if(req.method!=="POST")return reply(405,{error:"Method not allowed"});
 if(req.headers.get("origin") && req.headers.get("origin")!==origin)return reply(403,{error:"Origin not allowed"});
 const base=Deno.env.get("SUPABASE_URL"), anon=Deno.env.get("SUPABASE_ANON_KEY"), service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!base||!anon||!service)return reply(503,{error:"Account management is unavailable"});
 const authorization=req.headers.get("authorization")||"";
 if(!/^Bearer [^\s]+$/.test(authorization))return reply(401,{error:"Sign in as academy admin"});
 const userHeaders={apikey:anon,Authorization:authorization};
 // Verify real user JWT with Auth, then check the explicitly granted existing admin row.
 try{
  const userResponse=await fetch(base+"/auth/v1/user",{headers:userHeaders});
  if(!userResponse.ok)return reply(401,{error:"Sign in as academy admin"});
  const user=await userResponse.json();
  if(!user.id || user.is_anonymous)return reply(403,{error:"Academy administrators only"});
  const check=await fetch(base+"/rest/v1/test_answer_key_editors?select=user_id&user_id=eq."+encodeURIComponent(user.id),{headers:userHeaders});
  if(!check.ok || !(await check.json()).some((r:{user_id:string})=>r.user_id===user.id))return reply(403,{error:"Academy administrators only"});
  const len=Number(req.headers.get("content-length")||0);
  if(len>15000)return reply(413,{error:"Request too large"});
  const raw=await req.text();if(raw.length>15000)return reply(413,{error:"Request too large"});
  let body:Record<string,unknown>;try{body=JSON.parse(raw);}catch{return reply(400,{error:"Invalid request"});}
  if(!body||typeof body!=="object"||Array.isArray(body))return reply(400,{error:"Invalid request"});
  const serviceHeaders={apikey:service,Authorization:"Bearer "+service,"Content-Type":"application/json"};
  async function adminRequest(path:string,method="GET",data?:unknown){
   const r=await fetch(base+path,{method,headers:serviceHeaders,body:data===undefined?undefined:JSON.stringify(data)});
   const txt=await r.text();
   if(!r.ok){throw new HttpError(r.status===409||r.status===422?409:400,
     path.startsWith("/auth/")?"The account could not be saved. It may already exist or the password may not meet requirements.":"The teacher or subject assignment could not be saved.");}
   return txt?JSON.parse(txt):null;
  }
  const action=body.action;
  if(action!=="create"&&action!=="update"&&action!=="reset-password")return reply(400,{error:"Unknown action"});
  const id=typeof body.user_id==="string"?body.user_id:"";
  if(action!=="create"){
   if(!uuid.test(id))return reply(400,{error:"Invalid teacher account"});
   // Only a recorded teacher may be managed; never mutate the administrator.
   const profiles=await adminRequest("/rest/v1/teacher_profiles?select=user_id,email&user_id=eq."+encodeURIComponent(id));
   const admins=await adminRequest("/rest/v1/test_answer_key_editors?select=user_id&user_id=eq."+encodeURIComponent(id));
   if(!profiles?.length||admins?.length)return reply(404,{error:"Teacher account not found"});
   if(action==="reset-password"){
    if(!passwordValid(body.password))return reply(400,{error:"Use 12 or more characters (up to 72 UTF-8 bytes)"});
    await adminRequest("/auth/v1/admin/users/"+id,"PUT",{password:body.password});
    return reply(200,{ok:true});
   }
  }
  const name=typeof body.display_name==="string"?body.display_name.trim():"";
  const subjects=body.subject_ids;
  if(!name||name.length>100||!Array.isArray(subjects)||subjects.length>100||
    subjects.some(x=>!Number.isSafeInteger(x)||Number(x)<=0))return reply(400,{error:"Enter a name and valid subject assignments"});
  const subjectIds=[...new Set(subjects as number[])];
  if(subjectIds.length){
   const assigned=await adminRequest("/rest/v1/subjects?select=id&id=in.("+subjectIds.join(",")+")");
   if(assigned.length!==subjectIds.length)return reply(400,{error:"A subject no longer exists. Refresh and try again."});
  }
  if(action==="create"){
   const email=typeof body.email==="string"?body.email.trim().toLowerCase():"";
   if(email.length>254||!emailPattern.test(email)||!passwordValid(body.password)||!subjectIds.length)
    return reply(400,{error:"Enter an email, a password of at least 12 characters and at least one assignment"});
   // Creating does not send an email. Admin provides the initial password securely.
   const created=await adminRequest("/auth/v1/admin/users","POST",{email,password:body.password,email_confirm:true});
   const userId=created?.id||created?.user?.id;
   if(!userId||!uuid.test(userId))return reply(502,{error:"Account creation could not be confirmed"});
   try{
    await adminRequest("/rest/v1/rpc/ga_save_teacher","POST",{p_user_id:userId,p_email:email,p_display_name:name,p_active:true,p_subject_ids:subjectIds,p_create:true});
   }catch(e){
    // Roll back only the newly created, not previously existing, account.
    try{await adminRequest("/auth/v1/admin/users/"+userId,"DELETE");}catch{/* no teacher grant exists; fail closed */}
    throw e;
   }
   return reply(200,{ok:true,user_id:userId});
  }
  if(typeof body.active!=="boolean")return reply(400,{error:"Select an account status"});
  await adminRequest("/rest/v1/rpc/ga_save_teacher","POST",{p_user_id:id,p_email:"",p_display_name:name,p_active:body.active,p_subject_ids:subjectIds,p_create:false});
  return reply(200,{ok:true});
 }catch(e){
  // Do not return credentials, upstream service details, or sensitive logs.
  return reply(e instanceof HttpError?e.status:500,{error:e instanceof HttpError?e.message:"Account management failed. Please retry."});
 }
});
