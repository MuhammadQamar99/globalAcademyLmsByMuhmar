/* ==================================================================
   Global Academy — data layer
   Two backends behind one interface:
     • CLOUD  — Supabase REST (shared, live, works on Netlify)
     • DEMO   — localStorage sample data (no setup, browser-only)
   ================================================================== */

const DB = (() => {
  const cfg = window.APP_CONFIG || {};
  let mode = "demo";            // "demo" | "cloud"
  let cloudBroken = false;

  const CLOUD_OK = !!(cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY);

  const URL_ = cfg.SUPABASE_URL;
  const KEY = cfg.SUPABASE_ANON_KEY;

  async function headers(extra) {
    // Use the signed-in admin's JWT when available so RLS lets writes through;
    // otherwise fall back to the anon key (public reads still work).
    let token = KEY;
    try {
      if (typeof Auth !== "undefined") {
        const t = await Auth.getToken();
        if (t) token = t;
      }
    } catch (e) { /* keep anon */ }
    return Object.assign({
      "apikey": KEY,
      "Authorization": "Bearer " + token,
      "Content-Type": "application/json"
    }, extra || {});
  }

  async function rest(path, options) {
    const opts = options || {};
    const res = await fetch(URL_.replace(/\/$/, "") + path, Object.assign({}, opts, {
      headers: await headers(opts.headers)
    }));
    if (!res.ok) {
      let msg = res.status + " " + res.statusText;
      try { const j = await res.json(); if (j.message) msg = j.message; } catch (e) { /* ignore */ }
      throw new Error(msg);
    }
    // Writes with "return=minimal" succeed with an empty body (201 or 204)
    const body = await res.text();
    return body ? JSON.parse(body) : null;
  }

  /* ---------------- DEMO backend ---------------- */

  const LS_KEY = "ga_demo_db_v1";

  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  function seedDemo() {
    const rnd = mulberry32(20261219);
    const gauss = (mu, sd) => {
      let s = 0; for (let i = 0; i < 4; i++) s += rnd();
      return mu + sd * ((s - 2) / 0.5774);
    };

    const db = { classes: [], subjects: [], students: [], exams: [], marks: [], exam_subject_max: [], seq: {} };
    const nextId = (t) => (db.seq[t] = (db.seq[t] || 0) + 1);

    const classDefs = [
      ["Class 8", 8, ["English", "Mathematics", "Science", "Social Studies", "Urdu", "Computer"]],
      ["Class 9", 9, ["English", "Mathematics", "Physics", "Chemistry", "Urdu", "Computer Science"]],
      ["Class 10", 10, ["English", "Mathematics", "Physics", "Chemistry", "Urdu", "Computer Science"]]
    ];

    const names = [
      "Ahmed Raza", "Fatima Khan", "Bilal Hussain", "Ayesha Malik", "Usman Tariq",
      "Sana Iqbal", "Hamza Siddiqui", "Zara Ahmed", "Ali Zafar", "Hira Noor",
      "Danish Ali", "Maria Shah", "Owais Khan", "Laiba Farooq", "Saad Mahmood",
      "Anaya Butt", "Talha Rehman", "Eman Chaudhry", "Faisal Mehmood", "Rabia Aslam",
      "Junaid Baig", "Nimra Yousuf", "Kashif Nawaz", "Amna Saleem", "Hassan Javed",
      "Mehwish Asif", "Shahzaib Anwar", "Rida Fatima", "Umair Sheikh", "Iqra Bashir"
    ];

    const examDefs = [
      ["Quiz 1", 20, "2026-10-05"],
      ["Midterm", 50, "2026-11-12"],
      ["Final", 100, "2026-12-15"]
    ];

    let nameIdx = 0;
    classDefs.forEach(([clsName, num, subjNames]) => {
      const cls = { id: nextId("classes"), name: clsName };
      db.classes.push(cls);
      const subjIds = subjNames.map(sn => {
        const s = { id: nextId("subjects"), class_id: cls.id, name: sn };
        db.subjects.push(s);
        return s.id;
      });
      for (let i = 1; i <= 10; i++) {
        const st = {
          id: nextId("students"),
          class_id: cls.id,
          roll_no: "GA-" + num + String(i).padStart(2, "0"),
          name: names[nameIdx++]
        };
        db.students.push(st);
      }
    });

    examDefs.forEach(([en, mx, dt]) => {
      db.exams.push({ id: nextId("exams"), name: en, max_marks: mx, exam_date: dt });
    });

    const subjOffset = {
      "Mathematics": -6, "Physics": -4, "Chemistry": -3, "Science": -2,
      "Social Studies": 1, "English": 0, "Computer": 3, "Computer Science": 3, "Urdu": 7
    };
    const examOffset = { "Quiz 1": 3, "Midterm": -1, "Final": -3 };

    db.students.forEach(st => {
      const ability = Math.max(38, Math.min(94, gauss(67, 13)));
      const subjIds = db.subjects.filter(s => s.class_id === st.class_id).map(s => s.id);
      db.exams.forEach(ex => {
        subjIds.forEach(sid => {
          const subj = db.subjects.find(s => s.id === sid);
          let v = ability + (subjOffset[subj.name] || 0) + (examOffset[ex.name] || 0) + gauss(0, 5);
          v = Math.round(Math.max(0, Math.min(ex.max_marks, v)));
          db.marks.push({
            id: nextId("marks"),
            student_id: st.id, exam_id: ex.id, subject_id: sid, obtained: v
          });
        });
      });
    });

    return db;
  }

  function loadDemo() {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (raw) return Object.assign({ exam_subject_max: [], test_answer_keys: [], answerFiles: {}, study_notes: [], noteFiles: {} }, JSON.parse(raw));
    } catch (e) { /* ignore */ }
    const db = seedDemo();
    saveDemo(db);
    return db;
  }

  function saveDemo(db) {
    try { localStorage.setItem(LS_KEY, JSON.stringify(db)); } catch (e) { /* quota */ }
  }

  let demoDB = null;

  /* ---------------- public interface ---------------- */

  async function init() {
    if (CLOUD_OK) {
      try {
        await rest("/rest/v1/classes?select=id&limit=1");
        mode = "cloud";
        return { mode };
      } catch (e) {
        cloudBroken = true;
        console.warn("Supabase unavailable:", e.message);
      }
    }
    mode = "demo";
    demoDB = loadDemo();
    demoDB.test_answer_keys ||= [];
    demoDB.answerFiles ||= {};
    demoDB.study_notes ||= []; demoDB.noteFiles ||= {};
    return { mode, cloudBroken };
  }

  async function list(table) {
    if (mode === "cloud") {
      // PostgREST commonly caps individual requests at 1,000 rows.
      // Read all pages in stable order so older tests never disappear.
      const order = table === "parent_contacts" ? "student_id" :
        table === "test_answer_keys" ? "class_id,exam_id" :
        table === "test_answer_key_editors" || table === "teacher_profiles" || table === "family_profiles" ? "user_id" :
        table === "teacher_subjects" ? "user_id,subject_id" :
        table === "family_students" ? "user_id,student_id" :
        table === "exam_subject_max" ? "exam_id,subject_id" : "id";
      const result = [];
      for (;;) {
        const page = await rest("/rest/v1/" + table + "?select=*&order=" + order +
          "&limit=500&offset=" + result.length);
        if (!page.length) return result;
        result.push(...page);
      }
    }
    let rows=demoDB[table] || [];
    if(table==="test_answer_key_editors") return !CLOUD_OK && Auth.isSignedIn() ? [{user_id:"demo"}] : [];
    if((table==="test_answer_keys" || table==="study_notes") && !Auth.isSignedIn()) rows=rows.filter(r=>r.published);
    return rows.map(r => Object.assign({}, r));
  }

  function demoElective(rows){
    // Mirror the live elective lock in browser-only demo data.
    const inferred=new Map();
    for(const row of rows){
      const subj=demoDB.subjects.find(s=>s.id===row.subject_id);
      const name=String(subj?.name||"").toLowerCase().replace(/[^a-z]+/g," ").trim();
      const kind=/^bio(logy)?$/.test(name)?"biology":/^(cs|ict|comp|comput[a-z]*)( (sci|science|sciences|studies))?$/.test(name)?"computer":null;
      if(!kind)continue;
      const st=demoDB.students.find(s=>s.id===row.student_id);
      if(!st)continue;
      if(st.elective_group&&st.elective_group!==kind||inferred.has(st.id)&&inferred.get(st.id)!==kind)throw Error("Wrong elective group.");
      if(!st.elective_group)inferred.set(st.id,kind);
    }
    inferred.forEach((group,id)=>{demoDB.students.find(st=>st.id===id).elective_group=group;});
  }

  async function insert(table, rows) {
    const arr = Array.isArray(rows) ? rows : [rows];
    if (mode === "cloud") {
      const out = await rest("/rest/v1/" + table, {
        method: "POST",
        headers: await headers({ "Prefer": "return=representation" }),
        body: JSON.stringify(arr)
      });
      return out;
    }
    if(table==="marks")demoElective(arr);
    const seqKey = table;
    arr.forEach(r => {
      if (r.id == null) r.id = (demoDB.seq[seqKey] = (demoDB.seq[seqKey] || 0) + 1);
      demoDB[table].push(Object.assign({}, r));
    });
    saveDemo(demoDB);
    return arr.map(r => Object.assign({}, r));
  }

  async function upsert(table, rows, onConflict) {
    const arr = Array.isArray(rows) ? rows : [rows];
    if (mode === "cloud") {
      return rest("/rest/v1/" + table + (onConflict ? "?on_conflict=" + onConflict : ""), {
        method: "POST",
        headers: await headers({ "Prefer": "return=representation,resolution=merge-duplicates" }),
        body: JSON.stringify(arr)
      });
    }
    // demo: merge on conflict columns
    if(table==="marks")demoElective(arr);
    const cols = (onConflict || "id").split(",");
    arr.forEach(r => {
      const found = demoDB[table].find(row => cols.every(c => row[c] === r[c]));
      if (found) Object.assign(found, r);
      else {
        if (r.id == null) r.id = (demoDB.seq[table] = (demoDB.seq[table] || 0) + 1);
        demoDB[table].push(Object.assign({}, r));
      }
    });
    saveDemo(demoDB);
    return arr;
  }

  /* Change the given columns on rows matching filters (column = value) */
  async function update(table, filters, changes) {
    if (mode === "cloud") {
      const where = Object.keys(filters).map(k => k + "=eq." + filters[k]).join("&");
      const out = await rest("/rest/v1/" + table + "?" + where, {
        method: "PATCH",
        headers: await headers({ "Prefer": "return=representation" }),
        body: JSON.stringify(changes)
      });
      // Without a valid login the database reports success but changes 0 rows
      if (!out || !out.length) {
        throw new Error(await Auth.getToken()
          ? "nothing was changed. Refresh the page and try again" : "401 not signed in");
      }
      return out;
    }
    const rows = demoDB[table].filter(row => Object.keys(filters).every(k => row[k] === filters[k]));
    rows.forEach(row => Object.assign(row, changes));
    saveDemo(demoDB);
    return rows;
  }

  /* Delete rows of `table` matching filters, e.g. {exam_id: 3, student_id: [1,2]}
     Scalar = eq, array = in. */
  async function removeWhere(table, filters) {
    if (mode === "cloud") {
      const parts = Object.keys(filters).map(k => {
        const v = filters[k];
        if (Array.isArray(v)) return k + "=in.(" + v.join(",") + ")";
        return k + "=eq." + v;
      });
      await rest("/rest/v1/" + table + "?" + parts.join("&"), { method: "DELETE" });
      return;
    }
    demoDB[table] = demoDB[table].filter(row =>
      !Object.keys(filters).every(k => {
        const v = filters[k];
        return Array.isArray(v) ? v.includes(row[k]) : row[k] === v;
      }));
    saveDemo(demoDB);
  }

  async function removeById(table, id) {
    if (mode === "cloud") {
      await rest("/rest/v1/" + table + "?id=eq." + id, { method: "DELETE" });
      return;
    }
    // cascade like the SQL foreign keys
    if (table === "classes") {
      const classStudents = demoDB.students.filter(s => s.class_id === id).map(s => s.id);
      const classSubjects = demoDB.subjects.filter(s => s.class_id === id).map(s => s.id);
      demoDB.students = demoDB.students.filter(s => s.class_id !== id);
      demoDB.subjects = demoDB.subjects.filter(s => s.class_id !== id);
      demoDB.marks = demoDB.marks.filter(m =>
        !classStudents.includes(m.student_id) && !classSubjects.includes(m.subject_id));
      demoDB.exams = demoDB.exams.filter(e => e.class_id !== id);
      demoDB.marks = demoDB.marks.filter(m => demoDB.exams.some(e => e.id === m.exam_id));
    }
    if (table === "students") {
      demoDB.marks = demoDB.marks.filter(m => m.student_id !== id);
    }
    if (table === "subjects") {
      demoDB.marks = demoDB.marks.filter(m => m.subject_id !== id);
    }
    if (table === "exams") {
      demoDB.marks = demoDB.marks.filter(m => m.exam_id !== id);
    }
    demoDB[table] = demoDB[table].filter(r => r.id !== id);
    demoDB.exam_subject_max = demoDB.exam_subject_max.filter(x =>
      demoDB.exams.some(e => e.id === x.exam_id) && demoDB.subjects.some(s => s.id === x.subject_id));
    saveDemo(demoDB);
  }

  /* Replace all marks of (exam, students) with the given rows */
  async function replaceMarks(examId, studentIds, rows,editableCells=null) {
    if (mode === "cloud") {
      // Write valid scores first. Only remove records explicitly cleared
      // from this exam after the upsert succeeds, never wipe history first.
      const wanted = new Set(rows.map(r => r.student_id + "|" + r.subject_id));
      const old = (await list("marks")).filter(m => m.exam_id === examId && studentIds.includes(m.student_id));
      if (rows.length) await upsert("marks", rows, "student_id,exam_id,subject_id");
      const cleared = old.filter(m => (!editableCells||editableCells.has(m.student_id+"|"+m.subject_id))&&!wanted.has(m.student_id + "|" + m.subject_id)).map(m => m.id);
      for (let i = 0; i < cleared.length; i += 100) await removeWhere("marks", { id: cleared.slice(i,i+100) });
      return;
    }
    demoElective(rows);
    demoDB.marks = demoDB.marks.filter(m =>
      !(m.exam_id === examId && studentIds.includes(m.student_id) && (!editableCells||editableCells.has(m.student_id+"|"+m.subject_id))));
    rows.forEach(r => {
      r.id = (demoDB.seq.marks = (demoDB.seq.marks || 0) + 1);
      demoDB.marks.push(r);
    });
    saveDemo(demoDB);
  }

  const answerBucket = "test-answer-keys";
  const objectPath = path => path.split("/").map(encodeURIComponent).join("/");
  async function uploadAnswerFile(path,file,mime) {
    if (!Auth.isSignedIn()) throw new Error("Admin sign-in required.");
    if (mode==="cloud") {
      const res=await fetch(URL_.replace(/\/$/,"") + "/storage/v1/object/"+answerBucket+"/"+objectPath(path),{
        method:"POST", headers:await headers({"Content-Type":mime,"x-upsert":"false"}), body:file
      });
      if(!res.ok) throw new Error("Attachment upload failed: "+res.status+" "+(await res.text()).slice(0,200));
    } else {
      if(file.size>1024*1024) throw new Error("Demo mode supports documents up to 1 MB; live accepts 10 MB.");
      const bytes=new Uint8Array(await file.arrayBuffer()); let str="";
      for(let i=0;i<bytes.length;i+=8192)str+=String.fromCharCode(...bytes.subarray(i,i+8192));
      demoDB.answerFiles[path]={mime,data:btoa(str)};
      try {localStorage.setItem(LS_KEY,JSON.stringify(demoDB));}
      catch(e){delete demoDB.answerFiles[path];throw new Error("Browser demo storage is full.");}
    }
    return path;
  }
  async function downloadAnswerFile(path) {
    if(mode==="cloud"){
      const res=await fetch(URL_.replace(/\/$/,"")+"/storage/v1/object/authenticated/"+answerBucket+"/"+objectPath(path),{headers:await headers(),cache:"no-store"});
      if(!res.ok)throw new Error("Document is no longer available or not published.");
      return res.blob();
    }
    const allowed=Auth.isSignedIn() || demoDB.test_answer_keys.some(k=>k.published&&k.attachment_path===path);
    const file=demoDB.answerFiles[path];
    if(!allowed||!file)throw new Error("Document is no longer available or not published.");
    const bytes=Uint8Array.from(atob(file.data),c=>c.charCodeAt(0));
    return new Blob([bytes],{type:file.mime});
  }
  async function removeUnlinkedAnswerFile(path) {
    if (!path || !Auth.isSignedIn()) return;
    if(mode==="cloud"){
      const res=await fetch(URL_.replace(/\/$/,"")+"/storage/v1/object/"+answerBucket,{method:"DELETE",headers:await headers(),body:JSON.stringify({prefixes:[path]})});
      if(!res.ok) throw new Error("Unused attachment cleanup failed.");
    }else if(!demoDB.test_answer_keys.some(k=>k.attachment_path===path)){
      delete demoDB.answerFiles[path];saveDemo(demoDB);
    }
  }

  const notesBucket = "study-notes";
  async function uploadNoteFile(path,file,mime) {
    if(!Auth.isSignedIn()) throw new Error("Admin sign-in required.");
    if(mode==="cloud"){
      const res=await fetch(URL_.replace(/\/$/,"")+"/storage/v1/object/"+notesBucket+"/"+objectPath(path),{
        method:"POST",headers:await headers({"Content-Type":mime,"x-upsert":"false","cache-control":"no-store"}),body:file
      });
      if(!res.ok)throw new Error("File upload failed: "+res.status+" "+(await res.text()).slice(0,160));
    } else {
      if(file.size>1024*1024)throw new Error("Demo files are limited to 1 MB.");
      const bytes=new Uint8Array(await file.arrayBuffer());let str="";
      for(let i=0;i<bytes.length;i+=8192)str+=String.fromCharCode(...bytes.subarray(i,i+8192));
      demoDB.noteFiles[path]={mime,data:btoa(str)};
      try{localStorage.setItem(LS_KEY,JSON.stringify(demoDB));}
      catch(e){delete demoDB.noteFiles[path];throw new Error("Demo storage is full.");}
    }
    return path;
  }
  async function downloadNoteFile(path) {
    if(mode==="cloud"){
      const res=await fetch(URL_.replace(/\/$/,"")+"/storage/v1/object/authenticated/"+notesBucket+"/"+objectPath(path),{headers:await headers(),cache:"no-store"});
      if(!res.ok)throw new Error("This resource is unavailable or not published.");
      return res.blob();
    }
    const file=demoDB.noteFiles[path];
    if(!file||(!Auth.isSignedIn()&&!demoDB.study_notes.some(n=>n.published&&n.file_path===path)))throw new Error("This resource is unavailable or not published.");
    return new Blob([Uint8Array.from(atob(file.data),c=>c.charCodeAt(0))],{type:file.mime});
  }
  async function removeUnlinkedNoteFile(path) {
    if(!path||!Auth.isSignedIn())return;
    if(mode==="cloud"){
      const res=await fetch(URL_.replace(/\/$/,"")+"/storage/v1/object/"+notesBucket,{method:"DELETE",headers:await headers(),body:JSON.stringify({prefixes:[path]})});
      if(!res.ok)throw new Error("Unused file cleanup failed.");
    } else if(!demoDB.study_notes.some(n=>n.file_path===path)){
      delete demoDB.noteFiles[path];saveDemo(demoDB);
    }
  }

  async function teacherRoster(){
    if(mode!=="cloud")return [];
    const result=[];
    for(;;){
      const page=await rest("/rest/v1/rpc/ga_teacher_roster?limit=500&offset="+result.length,{method:"POST",body:"{}"});
      if(!page.length)return result;result.push(...page);
    }
  }
  async function teacherAdmin(data) {
    if(mode!=="cloud")throw new Error("Real staff accounts require the live database.");
    const token=await Auth.getToken(); if(!token)throw new Error("Sign in as academy admin.");
    const res=await fetch(URL_.replace(/\/$/,"")+"/functions/v1/teacher-admin",{method:"POST",headers:{apikey:KEY,Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify(data)});
    let result;try{result=await res.json();}catch{throw new Error("Teacher management is unavailable.");}
    if(!res.ok||!result.ok)throw new Error(result.error||"Teacher account operation failed.");
    return result;
  }
  async function portalSnapshot(){
    if(mode!=="cloud")return null;
    const data=await rest("/rest/v1/rpc/ga_portal_snapshot",{method:"POST",body:"{}"});
    if(!data||!Array.isArray(data.published)||typeof data.boards!=="object")throw Error("Private portal is temporarily unavailable.");
    return data;
  }
  async function familyAdmin(data){
    if(mode!=="cloud")throw Error("Family accounts require the live database.");
    const token=await Auth.getToken();if(!token)throw Error("Sign in as academy admin.");
    const res=await fetch(URL_.replace(/\/$/,"")+"/functions/v1/family-admin",{method:"POST",headers:{apikey:KEY,Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify(data)});
    let result;try{result=await res.json();}catch{throw Error("Family management is unavailable.");}
    if(!res.ok||!result.ok)throw Error(result.error||"Family account operation failed.");
    return result;
  }
  async function resetDemo() {
    localStorage.removeItem(LS_KEY);
    demoDB = loadDemo();
    demoDB.test_answer_keys ||= [];
    demoDB.answerFiles ||= {};
    demoDB.study_notes ||= []; demoDB.noteFiles ||= {};
  }

  return {
    init, list, insert, upsert, update, removeWhere, removeById, replaceMarks, resetDemo, teacherAdmin, teacherRoster, portalSnapshot, familyAdmin,
    uploadAnswerFile, downloadAnswerFile, removeUnlinkedAnswerFile,
    uploadNoteFile, downloadNoteFile, removeUnlinkedNoteFile,
    get mode() { return mode; },
    get cloudBroken() { return cloudBroken; },
    configured: CLOUD_OK
  };
})();
