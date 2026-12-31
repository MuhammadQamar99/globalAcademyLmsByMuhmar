/* ==================================================================
   Global Academy — Results Portal (SPA)
   Routes: #/home · #/results · #/leaderboard · #/admin
   ================================================================== */
(() => {
  "use strict";

  /* ---------------- utilities ---------------- */
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = v => String(v ?? "").replace(/[&<>"']/g,
    c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const GRADES = [[90, "A+"], [80, "A"], [70, "B"], [60, "C"], [50, "D"], [0, "F"]];
  function gradeOf(p) {
    if (p == null) return null;
    for (const [c, g] of GRADES) if (p >= c) return g;
    return "F";
  }
  const gradeCls = g => "grade-" + String(g || "").toLowerCase().replace("+", "p");
  const pctCls = p => (p == null ? "" : p >= 50 ? "good" : p >= 40 ? "mid" : "low");
  function fmt(v) {
    if (v == null || isNaN(v)) return "—";
    const n = Number(v);
    return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
  }
  const initials = name => String(name || "?").trim().split(/\s+/)
    .map(w => w[0]).slice(0, 2).join("").toUpperCase();

  /* ---------------- state ---------------- */
  const state = { classes: [], subjects: [], students: [], exams: [], marks: [], subjectMax: new Map(), subjectMaxReady: true, examClassReady: true, parentContacts: [], parentContactError: "", ready: false };
  state.answerKeys=[]; state.answerKeyEditor=false; state.answerKeyError="";
  state.portalSnapshot=null; state.familyProfile=null; state.familyProfiles=[]; state.familyStudents=[]; state.familyError="";
  state.staffRole="visitor"; state.teacherProfile=null; state.teacherProfiles=[]; state.teacherAssignments=[]; state.staffError="";
  const ui = {
    search: "", studentId: null, classFilter: "", lbClass: "", lbGroup:"",
    resultExam: "", lbExam: "", detailExam: "",
    analyticsClass: "", analyticsExam: "",
    answerClass: "", answerExam: "", keyClass: "", keyExam: "", keyDraft: null,
    adminTab: "org", entryExam: "", entryClass: "",
    editStudent: null, editExam: null, studentGroupFilter:"", studentClassFilter:"", studentSearch:"",
    importMode: "marks", impClass: "", impExam: "", impSubject: "", preview: null
  };

  async function loadAll() {
    const [classes, subjects, students, exams, marks, subjectMax] = await Promise.all([
      DB.list("classes"), DB.list("subjects"), (Auth.isSignedIn()||DB.mode==="demo")?DB.list("students"):Promise.resolve([]),
      DB.list("exams"), (Auth.isSignedIn()||DB.mode==="demo")?DB.list("marks"):Promise.resolve([]),
      // Optional table: without it every subject uses the exam's max marks.
      // Any other failure must not pass silently, or percentages would be wrong.
      DB.list("exam_subject_max").catch(e => {
        if (/schema cache|does not exist/i.test(e.message || "")) return null;
        throw e;
      })
    ]);
    state.classes = classes;
    state.subjects = subjects;
    state.students = students;
    state.exams = exams.sort((a, b) => String(a.exam_date || "").localeCompare(String(b.exam_date || "")));
    // Optional column: without it every exam is for all classes
    state.examClassReady = DB.mode !== "cloud" || !exams.length || "class_id" in exams[0];
    state.marks = marks;
    state.subjectMaxReady = subjectMax !== null;
    state.subjectMax = new Map((subjectMax || []).map(x => [x.exam_id + "|" + x.subject_id, Number(x.max_marks)]));
    state.parentContacts=[]; state.parentContactError="";
    state.portalSnapshot=null;state.familyProfile=null;state.familyProfiles=[];state.familyStudents=[];state.familyError="";
    state.answerKeys=[]; state.answerKeyEditor=false; state.answerKeyError="";
    state.staffRole="visitor"; state.teacherProfile=null; state.teacherProfiles=[]; state.teacherAssignments=[]; state.teacherRoster=[];state.teacherRosterError=""; state.staffError="";
    try {
      state.answerKeys=await DB.list("test_answer_keys");
      if(Auth.isSignedIn())state.answerKeyEditor=(await DB.list("test_answer_key_editors")).length>0;
    }catch(e){state.answerKeys=[];state.answerKeyEditor=false;state.answerKeyError=e.message||"Answer-key setup unavailable.";}
    if(Auth.isSignedIn()){
      state.staffRole=state.answerKeyEditor?"admin":"blocked";
      if(DB.mode==="cloud"){
        try{
          const [profiles,assignments]=await Promise.all([DB.list("teacher_profiles"),DB.list("teacher_subjects")]);
          state.teacherProfiles=profiles;state.teacherAssignments=assignments;
          if(!state.answerKeyEditor){state.teacherProfile=profiles[0]||null;state.staffRole=state.teacherProfile?.active?"teacher":"blocked";}
        }catch(e){state.staffError=e.message||"Staff setup unavailable.";}
        try {
          const [families,links]=await Promise.all([DB.list("family_profiles"),DB.list("family_students")]);
          state.familyProfiles=families;state.familyStudents=links;
          if(state.staffRole==="blocked"&&families.length===1){
            state.familyProfile=families[0];
            if(state.familyProfile.active)state.staffRole="family";
          }
        }catch(e){state.familyError="Family access could not be verified.";}
        if(state.staffRole==="teacher"){try{state.teacherRoster=await DB.teacherRoster();}catch(e){state.teacherRosterError=e.message||"Assigned roster unavailable.";}}
      }
      if(state.answerKeyEditor&&DB.mode==="cloud"){
        try{state.parentContacts=await DB.list("parent_contacts");}
        catch(e){state.parentContactError=e.message||"Parent contacts could not be loaded.";}
      }
    }
    if(DB.mode==="cloud"&&!state.answerKeyEditor){
      state.portalSnapshot=await DB.portalSnapshot();
      if(state.staffRole!=="family"&&state.staffRole!=="teacher"){state.students=[];state.marks=[];}
    }
    await Notes.load(state);
    Family.connect(state,toast,refresh,route);
    Staff.connect(state,toast,refresh,route);
    state.ready = true;
  }

  /* Rebuilt on every refresh; avoid scanning all marks for every student. */
  let rankedMarks = null;
  function rankingIndex() {
    if (rankedMarks && rankedMarks.source === state.marks && rankedMarks.students === state.students) return rankedMarks;
    const byStudent = new Map(), byExamClass = new Map(), byCell = new Map();
    const students = new Map(state.students.map(s => [s.id,s]));
    if(state.portalSnapshot)for(const row of state.portalSnapshot.published||[]){
      const key=row.exam_id+"|"+row.class_id;
      if(!byExamClass.has(key))byExamClass.set(key,new Set());
      byExamClass.get(key).add(row.subject_id);
    }
    const subjects = new Map(state.subjects.map(s => [s.id,s]));
    for (const mark of state.marks) {
      const st = students.get(mark.student_id); if (!st) continue;
      const key = mark.exam_id + "|" + st.class_id;
      const kind=electiveKind(subjects.get(mark.subject_id));
      if(!state.portalSnapshot&&(!Object.hasOwn(st,"elective_group")||!kind||st.elective_group===kind)){
        if (!byExamClass.has(key)) byExamClass.set(key,new Set());
        byExamClass.get(key).add(mark.subject_id);
      }
      if (!byStudent.has(st.id)) byStudent.set(st.id,[]);
      byStudent.get(st.id).push(mark);
      byCell.set(st.id + "|" + mark.exam_id + "|" + mark.subject_id,mark);
    }
    return rankedMarks = {source:state.marks,students:state.students,byStudent,byExamClass,byCell,stats:new Map()};
  }

  /* lookups */
  const classMap = () => new Map(state.classes.map(c => [c.id, c]));
  const subjMap = () => new Map(state.subjects.map(s => [s.id, s]));
  const examMap = () => new Map(state.exams.map(e => [e.id, e]));
  const stuMap = () => new Map(state.students.map(s => [s.id, s]));
  const classSubjects = cid => state.subjects.filter(s => s.class_id === cid);
  const examSubjects = (exam,cid) => classSubjects(cid).filter(s => !exam?.subject_id || s.id === exam.subject_id);
  const classStudents = cid => state.students
    .filter(s => s.class_id === cid)
    .sort((a, b) => String(a.roll_no).localeCompare(String(b.roll_no)));

  /* New tests belong to exactly one class. A legacy shared exam is visible
     only in classes with existing marks; preserve historical records. */
  function examsFor(cid) {
    const index = rankingIndex();
    return state.exams.filter(e => e.class_id === cid || (e.class_id == null && index.byExamClass.has(e.id + "|" + cid)));
  }

  /* Public test selectors keep the cumulative view as the default. Always
     validate the selected exam against the selected class (including legacy
     shared exams that have results for that class). */
  function selectedClassExam(cid, key) {
    if (!cid || !ui[key]) return null;
    const ex = examsFor(cid).find(e => e.id === ui[key]);
    if (!ex) ui[key] = "";
    return ex || null;
  }

  function publicTestPicker(cid, key, id) {
    if (!cid) return "";
    const all = examsFor(cid);
    const selected = selectedClassExam(cid,key);
    const options = all.map(ex => {
      const date = ex.exam_date ? " · " + ex.exam_date : "";
      const pending = publishedSubjects(ex,cid).length ? "" : " · no results yet";
      return `<option value="${ex.id}" ${selected && selected.id===ex.id ? "selected" : ""}>${esc(ex.name + date + pending)}</option>`;
    }).join("");
    return `<div class="card test-picker"><div class="card-body">
      <div class="toolbar"><div class="field test-picker-field">
        <label for="${id}">View test · ${esc(className(cid))}</label>
        <select class="input" id="${id}" data-change="public-test" data-test-key="${key}">
          <option value="" ${!selected ? "selected" : ""}>All tests (cumulative)</option>${options}
        </select>
      </div><span class="card-note">${all.length ? "Choose an individual test to view only its results." : "No tests yet for this class."}</span>
      ${selected && key!=="analyticsExam" ? answerKeyLink(cid,selected) : ""}</div>
    </div></div>`;
  }

  // Count a subject-test once marks have been recorded for any student in
  // this class. Blank/unrecorded marks contribute zero, not a smaller max.
  // Do not count unrelated subjects or a newly created, unpublished test.
  function publishedSubjects(exam, cid) {
    const marked = rankingIndex().byExamClass.get(exam.id + "|" + cid) || new Set();
    return classSubjects(cid).filter(sj => marked.has(sj.id));
  }

  function expectedSubjects(exam, student) {
    const published = publishedSubjects(exam, student.class_id);
    if(Object.hasOwn(student,"elective_group"))return published.filter(sj=>!electiveKind(sj)||electiveKind(sj)===student.elective_group);
    const pair = electivePair(student.class_id);
    if (!pair) return published;
    const chosen = studentElective(student.id, pair, exam.id);
    const electives = published.filter(sj => pair.includes(sj));
    const common = published.filter(sj => !pair.includes(sj));
    // Unknown elective: one published elective counts; when both are
    // published, count one slot (never both) using the larger maximum.
    const elective = chosen ? electives.find(sj => sj.id === chosen) :
      electives.sort((a,b) => maxOf(exam,b.id) - maxOf(exam,a.id))[0];
    return elective ? [...common, elective] : common;
  }

  const examOptions = (exams, selected) => exams.map(e =>
    `<option value="${e.id}" ${e.id === selected ? "selected" : ""}>${esc(e.name)} (max ${fmt(e.max_marks)})</option>`).join("") ||
    `<option value="">No exams for this class</option>`;

  /* Max marks of one subject in an exam: its own if set, else the exam's */
  const maxOf = (exam, subjectId) =>
    state.subjectMax.get(exam.id + "|" + subjectId) ?? Number(exam.max_marks);

  /* ---- Biology / Computer: a student takes one of the two, never both ----
     The student's group is read from the marks already saved, so it is picked
     once in Marks Entry and remembered for every later exam. */
  const subjKey = name => String(name ?? "").toLowerCase().replace(/[^a-z]+/g, " ").trim();
  const isBio = sj => /^bio(logy)?$/.test(subjKey(sj?.name));
  const isComputer = sj =>
    /^(cs|ict|comp|comput[a-z]*)( (sci|science|sciences|studies))?$/.test(subjKey(sj?.name));
  const electiveKind=sj=>isBio(sj)?"biology":isComputer(sj)?"computer":null;
  function historicalKinds(s){return [...new Set(state.marks.filter(m=>m.student_id===s.id).map(m=>electiveKind(subjMap().get(m.subject_id))).filter(Boolean))];}
  function enrollmentGroup(s){if(!s)return null;if(Object.hasOwn(s,"elective_group"))return s.elective_group||null;const kinds=historicalKinds(s);return kinds.length===1?kinds[0]:null;}
  const groupLabel=g=>g==="biology"?"Biology":g==="computer"?"Computer Science":"Unassigned";
  const groupOptions=(g,placeholder="Unassigned / choose later")=>[["",placeholder],["biology","Biology"],["computer","Computer Science"]].map(([v,l])=>`<option value="${v}" ${(g||"")===v?"selected":""}>${esc(l)}</option>`).join("");
  const groupAllowed=(s,sj)=>!electiveKind(sj)||!enrollmentGroup(s)||electiveKind(sj)===enrollmentGroup(s);

  /* [biology, computer] when the class offers both, otherwise null */
  function electivePair(cid) {
    const subs = classSubjects(cid);
    const bio = subs.filter(isBio), comp = subs.filter(isComputer);
    return bio.length === 1 && comp.length === 1 ? [bio[0], comp[0]] : null;
  }

  /* Subject id of the student's group: this exam's mark first, then the most
     recent exam's. null = not known yet. */
  function studentElective(sid, pair, examId) {
    const student=stuMap().get(sid);if(student&&Object.hasOwn(student,"elective_group"))return pair.find(sj=>electiveKind(sj)===student.elective_group)?.id||null;
    const ids = pair.map(sj => sj.id);
    const order = m => m.exam_id === examId
      ? state.exams.length : state.exams.findIndex(e => e.id === m.exam_id);
    const found = (rankingIndex().byStudent.get(sid) || [])
      .filter(m => ids.includes(m.subject_id))
      .sort((a, b) => order(b) - order(a) || Number(b.obtained) - Number(a.obtained));
    return found.length ? found[0].subject_id : null;
  }

  /* Class subjects as columns/rows, with Biology + Computer merged into one:
     [{ name, subjects: [one or two subjects] }] */
  function subjectSlots(cid,exam=null) {
    const pair = exam?.subject_id ? null : electivePair(cid);
    const slots = [];
    examSubjects(exam,cid).forEach(sj => {
      if (!pair || !pair.includes(sj)) slots.push({ name: sj.name, subjects: [sj] });
      else if (!slots.some(x => x.subjects === pair)) {
        slots.push({ name: pair.map(x => x.name).join(" / "), subjects: pair });
      }
    });
    return slots;
  }

  /* Rows of one student's marks sheet: only the elective they actually take */
  function studentSubjects(s) {
    if(Object.hasOwn(s,"elective_group"))return classSubjects(s.class_id).filter(sj=>!electiveKind(sj)||electiveKind(sj)===s.elective_group);
    return subjectSlots(s.class_id).flatMap(slot => {
      if (slot.subjects.length === 1) return slot.subjects;
      const taken = slot.subjects.filter(sj =>
        state.marks.some(m => m.student_id === s.id && m.subject_id === sj.id));
      if (taken.length) return taken;
      const expected = examsFor(s.class_id).flatMap(ex => expectedSubjects(ex, s)).filter(sj => slot.subjects.includes(sj));
      const unique = [...new Map(expected.map(sj => [sj.id,sj])).values()];
      return unique.length ? unique : [{ id: null, name: slot.name }];
    });
  }

  function studentStats(sid, examId = null) {
    const index = rankingIndex();
    const cacheKey = examId == null ? sid : sid + "|" + examId;
    if (index.stats.has(cacheKey)) return index.stats.get(cacheKey);
    const student = state.students.find(s => s.id === sid);
    let obt = 0, mx = 0, taken = 0;
    const perSubj = {}, perExam = {};
    if (student) for (const exam of examsFor(student.class_id)) {
      if (examId != null && exam.id !== examId) continue;
      const subjects = expectedSubjects(exam, student);
      if (!subjects.length) continue;
      const pe = perExam[exam.id] = { obt: 0, mx: 0, n: 0 };
      for (const sj of subjects) {
        const mark = index.byCell.get(sid + "|" + exam.id + "|" + sj.id);
        const o = mark ? Number(mark.obtained) : 0, x = maxOf(exam, sj.id);
        obt += o; mx += x;
        const ps = perSubj[sj.id] || (perSubj[sj.id] = { obt: 0, mx: 0 });
        ps.obt += o; ps.mx += x;
        pe.obt += o; pe.mx += x;
        if (mark) pe.n++;
      }
      if (pe.n) taken++;
    }
    const pct = mx ? Math.round(1000 * obt / mx) / 10 : null;
    const result = { obt, mx, pct, grade: gradeOf(pct), perSubj, perExam, taken, tests: Object.keys(perExam).length };
    index.stats.set(cacheKey,result);
    return result;
  }

  // Across classes use cumulative percentage to normalize different test
  // totals; within a class rank by total earned marks, then exact percentage.
  function compareRank(a, b, sameClass) {
    return (sameClass ? b.st.obt - a.st.obt : 0) ||
      b.st.obt / b.st.mx - a.st.obt / a.st.mx ||
      b.st.obt - a.st.obt || (a.s.name.toLowerCase()<b.s.name.toLowerCase()?-1:a.s.name.toLowerCase()>b.s.name.toLowerCase()?1:0) || (a.s.name<b.s.name?-1:a.s.name>b.s.name?1:0) || a.s.id - b.s.id;
  }

  function classRanking(cid, examId = null) {
    return classStudents(cid)
      .map(s => ({ s, st: studentStats(s.id, examId) }))
      .filter(x => x.st.pct != null)
      .sort((a, b) => compareRank(a,b,true));
  }

  function studentPosition(s,examId=null,weekly=false,rankList=null) {
    if(DB.mode==="cloud"&&!state.answerKeyEditor){
      const v=state.portalSnapshot?.own_ranks?.[s.id+"|"+(weekly?-1:(examId??0))];
      return {rank:Number(v?.rank||0),count:Number(v?.count||0)};
    }
    const list=rankList||classRanking(s.class_id,examId);
    return {rank:list.findIndex(x=>x.s.id===s.id)+1,count:list.length};
  }
  const canViewStudent = sid => (state.answerKeyEditor||DB.mode==="demo"||
    (state.staffRole==="family"&&state.familyProfile?.active&&state.familyStudents.some(l=>Number(l.student_id)===sid)))
    && state.students.some(s=>s.id===sid);

  /* ================= PERFORMANCE INSIGHTS =================
     Derived from existing published marks; no new database tables or external
     AI services. Missing results count as zero for official cumulative totals,
     but are tracked separately from recorded performance for revision advice. */
  const percent = (o,m) => m > 0 ? Math.round(o/m*1000)/10 : null;
  const pctText = pct => pct == null ? "—" : fmt(pct) + "%";
  const signedDelta = delta => delta == null ? "—" : (delta > 0 ? "+" : "") + fmt(delta) + " pp";
  const clampPct = v => Math.min(100,Math.max(0,Number(v)||0));
  const newPerf = () => ({obt:0,mx:0,recordedObt:0,recordedMx:0,expected:0,recorded:0,below50:0});
  function addPerf(bucket,mark,max) {
    bucket.mx += max;
    bucket.expected++;
    if (mark) {
      const n=Number(mark.obtained);
      bucket.obt += n;
      bucket.recordedObt += n;
      bucket.recordedMx += max;
      bucket.recorded++;
      if(n < max*.5) bucket.below50++;
    }
  }
  const observedPct = b => percent(b.recordedObt,b.recordedMx);
  const cumulativePct = b => percent(b.obt,b.mx);
  const remainingMarks = b => b.expected - b.recorded;

  // Each eligible student/subject/test is counted exactly once. The same
  // elective and class rules as the leaderboard are reused.
  function performanceScope(cid, examId=null) {
    const index = rankingIndex();
    const exams = examsFor(cid).filter(ex => (examId==null || ex.id===examId) && publishedSubjects(ex,cid).length);
    const all = newPerf(), bySubject=new Map(), byExam=new Map(), byStudent=new Map();
    function bucket(map,key,meta) {
      if(!map.has(key)) map.set(key,{...newPerf(),...meta});
      return map.get(key);
    }
    for (const student of classStudents(cid)) {
      const sr=bucket(byStudent,student.id,{student,subjects:new Map(),tests:new Map()});
      for (const ex of exams) {
        const subs=expectedSubjects(ex,student);
        if (!subs.length) continue;
        const eb=bucket(byExam,ex.id,{exam:ex,eligible:0,participants:0});
        const er=bucket(sr.tests,ex.id,{exam:ex});
        eb.eligible++;
        for (const sj of subs) {
          const mark=index.byCell.get(student.id+"|"+ex.id+"|"+sj.id);
          const max=maxOf(ex,sj.id);
          const sb=bucket(bySubject,sj.id,{subject:sj});
          const ss=bucket(sr.subjects,sj.id,{subject:sj});
          for(const b of [all,sr,eb,er,sb,ss]) addPerf(b,mark,max);
        }
        if(er.recorded) eb.participants++;
      }
    }
    return {all,exams,bySubject,byExam,byStudent};
  }

  function insightMetric(label,value,note,tone="navy") {
    return `<div class="insight-metric ${tone}"><div class="insight-label">${esc(label)}</div><div class="insight-value">${esc(value)}</div><div class="insight-note">${esc(note)}</div></div>`;
  }

  function metricBar(pct,reference=null,empty=false) {
    return `<span class="insight-track ${empty ? "unrecorded" : ""}" aria-hidden="true">
      <span class="insight-fill ${pct == null ? "" : pct>=60 ? "strong-score" : pct>=50 ? "border-score" : "review-score"}" style="width:${clampPct(pct)}%"></span>
      ${reference==null ? "" : `<span class="insight-marker" style="left:${clampPct(reference)}%"></span>`}
    </span>`;
  }

  function studentProgressHTML(student,test) {
    const scope=performanceScope(student.class_id,test ? test.id : null);
    const sr=scope.byStudent.get(student.id);
    const ordered=scope.exams.slice();
    const dated=ordered.every(ex=>ex.exam_date);
    ordered.sort(dated ? (a,b)=>a.exam_date.localeCompare(b.exam_date)||a.id-b.id : (a,b)=>a.id-b.id);
    const rows=sr ? ordered.map(ex=>{
      const data=sr.tests.get(ex.id);
      if(!data) return null;
      const position=studentPosition(student,ex.id);
      const avg=state.staffRole==="family"?null:cumulativePct(scope.byExam.get(ex.id));
      return {ex,data,pct:cumulativePct(data),avg,rank:position.rank,rankTotal:position.count};
    }).filter(Boolean) : [];
    if (!rows.length) return `<section class="card" id="studentProgress"><div class="card-head"><h3>📈 Student progress</h3><span class="card-note">${test ? esc(test.name) : "All published tests"}</span></div><div class="empty">Progress charts will appear when this student's applicable test results are published.</div></section>`;
    const latest=rows[rows.length-1];
    // Compare only complete tests, never report a missed result as a
    // learning decline. Use exam dates if all exist, else creation order.
    const complete=rows.filter(x=>x.data.expected===x.data.recorded && x.data.recorded>0);
    const prev=complete.length>1 ? complete[complete.length-2] : null;
    const last=complete[complete.length-1];
    const delta=prev ? Math.round((last.pct-prev.pct)*10)/10 : null;
    const rankDelta=prev && prev.rank && last.rank ? prev.rank-last.rank : null;
    const subRows=[...sr.subjects.values()].sort((a,b)=>(observedPct(b)??-1)-(observedPct(a)??-1));
    const focus=subRows.filter(x=>x.recorded && observedPct(x)<60).sort((a,b)=>observedPct(a)-observedPct(b))[0];
    return `<section class="card" id="studentProgress">
      <div class="card-head"><h3>📈 Student progress dashboard</h3><span class="card-note">${test ? "Selected test: "+esc(test.name) : "All published tests · click any test to explore"}</span></div>
      <div class="card-body">
        <div class="insight-grid">
          ${insightMetric("Latest test",pctText(latest.pct),`${fmt(latest.data.obt)}/${fmt(latest.data.mx)} · ${latest.data.recorded ? latest.ex.name : "Not recorded"}`)}
          ${insightMetric("Score change",signedDelta(delta),prev ? `${prev.ex.name} → ${last.ex.name}` : "Needs two complete tests",delta==null?"navy":delta>=0?"positive":"review")}
          ${insightMetric("Latest test rank",latest.rank ? "#"+latest.rank+" / "+latest.rankTotal : "—",rankDelta==null ? "Class position for latest applicable test" : rankDelta===0 ? "No position change in last two complete tests" : rankDelta>0 ? `Up ${rankDelta} place${rankDelta===1?"":"s"} (complete tests)` : `Down ${-rankDelta} place${rankDelta===-1?"":"s"} (complete tests)`,rankDelta!=null&&rankDelta>0?"positive":"navy")}
          ${insightMetric("Results recorded",sr.recorded+" / "+sr.expected,"Subject-test results · missing ≠ confirmed absence",remainingMarks(sr)?"review":"positive")}
        </div>
        <div class="insight-heading"><h4>Test-by-test performance</h4><span class="card-note">${state.staffRole==="family"?"Bars = your child’s test score":"Bars = test score · gold marker = class average"}</span></div>
        <div class="insight-list" id="progressTimeline">
        ${rows.map(row=>`<button type="button" class="insight-test-row" data-act="progress-test" data-id="${row.ex.id}" aria-label="${esc(row.ex.name)}: ${fmt(row.data.obt)} out of ${fmt(row.data.mx)}, class rank ${row.rank||"unavailable"}. View test">
          <span class="insight-row-label"><strong>${esc(row.ex.name)}</strong><small>${esc(row.ex.exam_date || "Date not set")} · ${row.data.recorded===0 ? "Not recorded" : row.data.recorded<row.data.expected ? "Some marks not recorded" : "Recorded"}</small></span>
          <span class="insight-bar-wrap">${metricBar(row.pct,row.avg,!row.data.recorded)}${state.staffRole==="family"?"":`<small>Class avg: ${pctText(row.avg)}</small>`}</span>
          <span class="insight-row-score"><strong>${pctText(row.pct)}</strong><small>${fmt(row.data.obt)}/${fmt(row.data.mx)} · rank ${row.rank||"—"}/${row.rankTotal}</small></span>
        </button>`).join("")}
        </div>
        <p class="insight-explanation">Tests are ordered by exam date when available for every test; otherwise by creation order. Percentages support comparison across different test totals. A change between tests does not prove a change in ability; test difficulty and content may differ. Missing published marks count as zero in official scores but are not treated as confirmed absences.</p>
        <div class="insight-heading"><h4>Subject performance</h4><span class="card-note">Recorded scores only for revision guidance</span></div>
        <div class="insight-list">${subRows.map(b=>`<div class="insight-subject-row">
          <span class="insight-row-label"><strong>${esc(b.subject.name)}</strong><small>${b.recorded}/${b.expected} marks recorded</small></span>
          <span class="insight-bar-wrap">${metricBar(observedPct(b))}<small>Recorded results only</small></span>
          <span class="insight-row-score"><strong>${pctText(observedPct(b))}</strong><small>${b.recorded ? fmt(b.recordedObt)+"/"+fmt(b.recordedMx) : "No recorded score"}</small></span>
        </div>`).join("")}</div>
        <div class="insight-callout ${focus?"attention":"success"}"><strong>${focus ? "Revision focus: "+esc(focus.subject.name) : subRows.some(b=>b.recorded) ? "Keep up the practice" : "Results needed"}</strong><p>${focus ? "Recorded average is "+pctText(observedPct(focus))+". Review recent mistakes and attempt a short practice set." : subRows.some(b=>b.recorded) ? "No recorded subject average is currently below the 60% revision threshold." : "Add recorded marks to identify subjects that may benefit from revision."} ${remainingMarks(sr) ? "Check the "+remainingMarks(sr)+" unrecorded mark(s) separately." : ""}</p></div>
      </div>
    </section>`;
  }

  /* Private teacher dashboard. All recommendations are transparent rules,
     calculated on-device from scores. No inferred topic or attendance claims. */
  function adminAnalytics() {
    if(!state.answerKeyEditor) return "";
    const classes=state.classes;
    if(!classes.length) return `<div class="card"><div class="empty">Add a class to begin analyzing results.</div></div>`;
    if(!classes.some(c=>c.id===ui.analyticsClass)) {ui.analyticsClass=classes[0].id;ui.analyticsExam="";}
    const cid=ui.analyticsClass, test=selectedClassExam(cid,"analyticsExam");
    const scope=performanceScope(cid,test ? test.id : null);
    const assessed=[...scope.byStudent.values()].filter(r=>r.mx>0);
    const subjects=[...scope.bySubject.values()].sort((a,b)=>(observedPct(a)??Infinity)-(observedPct(b)??Infinity));
    const tests=[...scope.byExam.values()].sort((a,b)=>(observedPct(a)??Infinity)-(observedPct(b)??Infinity));
    const focusSubject=subjects.find(b=>b.recorded && observedPct(b)<60);
    const focusTest=tests.find(b=>b.recorded && observedPct(b)<60);
    // Separate low recorded marks from missing results so absence isn't
    // misidentified as a conceptual weakness.
    const support=assessed.map(b=>{
      const low=observedPct(b)!=null && observedPct(b)<50;
      const missing=remainingMarks(b);
      const flags=[];
      if(low) flags.push("Recorded score below 50%");
      if(missing) flags.push(missing+" unrecorded mark"+(missing===1?"":"s"));
      const weak=[...b.subjects.values()].filter(x=>x.recorded&&observedPct(x)<60).sort((a,c)=>observedPct(a)-observedPct(c))[0];
      return {...b,low,missing,flags,weak};
    }).filter(b=>b.flags.length).sort((a,b)=>Number(b.low)-Number(a.low)||(observedPct(a)??101)-(observedPct(b)??101)||b.missing-a.missing);
    const passed=assessed.filter(b=>cumulativePct(b)>=50).length;
    const lowRecorded=support.filter(b=>b.low).length;
    const scopeTitle=test ? test.name : "All published tests";
    return `<section id="teacherAnalytics">
      <div class="card"><div class="card-head"><h3>🧠 Teacher performance analytics</h3><span class="badge navy">Admin only</span></div>
        <div class="card-body"><div class="toolbar">
          <div class="field test-picker-field"><label for="analyticsClass">Class</label><select id="analyticsClass" class="input" data-change="analytics-class">${classes.map(c=>`<option value="${c.id}" ${c.id===cid?"selected":""}>${esc(c.name)}</option>`).join("")}</select></div>
          <div class="card-note">Select a class and analyze all published tests or one test.</div>
        </div></div>
      </div>
      ${publicTestPicker(cid,"analyticsExam","analyticsTest")}
      ${!scope.all.expected ? `<div class="card"><div class="empty">No published applicable results for ${esc(className(cid))} in ${esc(scopeTitle)} yet. Add marks to see analytics.</div></div>` : `
      <div class="insight-grid">
        ${insightMetric("Class average",pctText(cumulativePct(scope.all)),`${scopeTitle} · includes missing as zero`)}
        ${insightMetric("Official pass rate",pctText(percent(passed,assessed.length)),`${passed}/${assessed.length} students at 50%+`,"positive")}
        ${insightMetric("Needs score review",String(lowRecorded),"Recorded performance below 50%",lowRecorded?"review":"positive")}
        ${insightMetric("Unrecorded entries",String(remainingMarks(scope.all)),`${scope.all.recorded}/${scope.all.expected} applicable marks recorded`,remainingMarks(scope.all)?"review":"positive")}
      </div>
      <div class="card"><div class="card-head"><h3>Suggested revision priorities</h3><span class="card-note">60% recorded average review threshold</span></div><div class="card-body insight-priorities">
        <div class="insight-callout ${focusSubject?"attention":"success"}"><strong>${focusSubject ? "Subject to revise: "+esc(focusSubject.subject.name) : "Subject performance on track"}</strong><p>${focusSubject ? pctText(observedPct(focusSubject))+" recorded average; review common mistakes in this subject and assign targeted practice." : "No published subject's recorded average is below 60% in this selection."}</p></div>
        <div class="insight-callout ${focusTest?"attention":"success"}"><strong>${focusTest ? "Assessment to revisit: "+esc(focusTest.exam.name) : "Test performance on track"}</strong><p>${focusTest ? pctText(observedPct(focusTest))+" recorded average; revisit the topics covered by this assessment. Question-level marks are needed to identify exact topics." : "No selected assessment has a recorded average below 60%."}</p></div>
        ${remainingMarks(scope.all) ? `<div class="insight-callout attention"><strong>Check ${remainingMarks(scope.all)} unrecorded marks</strong><p>Verify absences or incomplete entry before concluding that a student needs academic remediation.</p></div>` : ""}
      </div></div>
      <div class="grid-2 analytics-grid">
        <div class="card"><div class="card-head"><h3>Subject analysis</h3><span class="card-note">Recorded scores · lowest first</span></div><div class="card-body insight-list">
          ${subjects.map(b=>`<div class="insight-subject-row"><span class="insight-row-label"><strong>${esc(b.subject.name)}</strong><small>${b.below50} result${b.below50===1?"":"s"} below 50%</small></span><span class="insight-bar-wrap">${metricBar(observedPct(b))}<small>${b.recorded}/${b.expected} recorded</small></span><span class="insight-row-score"><strong>${pctText(observedPct(b))}</strong><small>${observedPct(b)==null?"No score":observedPct(b)<60?"Review":"On track"}</small></span></div>`).join("") || '<div class="empty">No applicable subjects.</div>'}
        </div></div>
        <div class="card"><div class="card-head"><h3>Test analysis</h3><span class="card-note">Recorded scores · lowest first</span></div><div class="card-body insight-list">
          ${tests.map(b=>`<button type="button" class="insight-test-row" data-act="analytics-test" data-id="${b.exam.id}"><span class="insight-row-label"><strong>${esc(b.exam.name)}</strong><small>${esc(b.exam.exam_date||"Date not set")} · ${b.participants}/${b.eligible} students recorded</small></span><span class="insight-bar-wrap">${metricBar(observedPct(b))}<small>${b.recorded}/${b.expected} marks recorded</small></span><span class="insight-row-score"><strong>${pctText(observedPct(b))}</strong><small>${observedPct(b)==null?"No score":observedPct(b)<60?"Review":"On track"}</small></span></button>`).join("") || '<div class="empty">No published tests.</div>'}
        </div></div>
      </div>
      <div class="card"><div class="card-head"><h3>Student support list</h3><span class="card-note">${support.length} students flagged for score review or missing results</span></div><div class="table-wrap"><table class="table"><thead><tr><th>Student</th><th class="num">Recorded score</th><th class="num">Official score</th><th>Status / next step</th><th></th></tr></thead><tbody>
        ${support.map(b=>`<tr><td><strong>${esc(b.student.name)}</strong><div class="card-note">${esc(b.student.roll_no)}</div></td><td class="num">${pctText(observedPct(b))}</td><td class="num">${fmt(b.obt)}/${fmt(b.mx)}</td><td>${b.flags.map(f=>`<span class="badge ${f.includes("below")?"grade-f":"gold"}">${esc(f)}</span>`).join(" ")}<div class="card-note">${b.low&&b.weak ? "Review "+esc(b.weak.subject.name)+". " : ""}${b.missing ? "Verify missing entries." : "Provide focused feedback."}</div></td><td><button type="button" class="btn-link" data-act="open-student" data-id="${b.student.id}" data-exam="${test?test.id:""}">Progress →</button></td></tr>`).join("") || '<tr><td colspan="5" class="empty">No students meet these review criteria.</td></tr>'}
      </tbody></table></div></div>
      <p class="insight-explanation">Analytics uses existing marks, not predictive AI. Official ranking includes unrecorded published marks as zero; learning recommendations use recorded scores only. Test labels identify assessments, not individual weak questions. No notifications or records are changed.</p>`}
    </section>`;
  }

  function schoolStats() {
    const withMarks = state.students.map(s => studentStats(s.id)).filter(st => st.pct != null);
    const obt = withMarks.reduce((sum, st) => sum + st.obt, 0);
    const mx = withMarks.reduce((sum, st) => sum + st.mx, 0);
    const passed = withMarks.filter(st => st.pct >= 50).length;
    return {
      students: state.students.length,
      classes: state.classes.length,
      subjects: state.subjects.length,
      exams: state.exams.length,
      avg: mx ? Math.round(1000 * obt / mx) / 10 : null,
      pass: withMarks.length ? Math.round(100 * passed / withMarks.length) : null
    };
  }

  function subjectAverages() {
    const map = new Map(), sm = subjMap();
    for (const student of state.students) {
      const stats = studentStats(student.id);
      for (const [sid, ps] of Object.entries(stats.perSubj)) {
        const sj = sm.get(Number(sid)); if (!sj) continue;
        const e = map.get(sj.name) || { name: sj.name, obt: 0, mx: 0, n: 0 };
        e.obt += ps.obt; e.mx += ps.mx; e.n++;
        map.set(sj.name, e);
      }
    }
    return Array.from(map.values())
      .map(e => ({ name: e.name, pct: e.mx ? Math.round(1000 * e.obt / e.mx) / 10 : 0, n: e.n }))
      .sort((a, b) => b.pct - a.pct);
  }

  function gradeDistribution() {
    const counts = { "A+": 0, "A": 0, "B": 0, "C": 0, "D": 0, "F": 0 };
    for (const s of state.students) {
      const st = studentStats(s.id);
      if (st.grade) counts[st.grade]++;
    }
    return counts;
  }

  function topStudents(n, classId, examId = null, group=null) {
    if(DB.mode==="cloud"&&!state.answerKeyEditor){
      const rows=state.portalSnapshot?.boards?.[(classId||0)+"|"+(examId||0)+"|"+(group||"")]||[];
      return rows.slice(0,n).map(x=>({s:{name:x.name,class_id:Number(x.class_id),elective_group:x.elective_group},
        st:{obt:Number(x.obt),mx:Number(x.mx),pct:Number(x.pct),grade:gradeOf(Number(x.pct)),taken:Number(x.taken),tests:Number(x.tests)}}));
    }
    let list = state.students;
    if (classId) list = list.filter(s => s.class_id === classId);
    if(group)list=list.filter(s=>enrollmentGroup(s)===group);
    return list
      .map(s => ({ s, st: studentStats(s.id, examId) }))
      .filter(x => x.st.pct != null)
      .sort((a, b) => compareRank(a,b,!!classId))
      .slice(0, n);
  }

  /* ---------------- toast / banner ---------------- */
  let toastTimer = null;
  function toast(msg, kind) {
    const t = $("#toast");
    t.textContent = msg;
    t.className = "toast " + (kind || "");
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 3200);
  }

  function renderBanner() {
    const b = $("#banner");
    if (DB.mode === "demo") {
      b.innerHTML = `<div class="banner warn">
        <span>📁 <strong>Demo mode</strong> — showing sample data saved in this browser only.
        Connect your Supabase database (see <code class="inline">SETUP.md</code>) before going live.</span>
      </div>`;
    } else if (DB.cloudBroken) {
      b.innerHTML = `<div class="banner warn">
        <span>⚠️ Could not reach Supabase — check the URL &amp; key in <code class="inline">config.js</code>.
        Showing sample data instead.</span>
      </div>`;
    } else {
      b.innerHTML = "";
    }
  }

  /* ================= HOME ================= */
  function pageHome() {
    if(DB.mode==="cloud"&&!state.answerKeyEditor){
      return `<div class="hero"><div class="hero-text"><h1>Global Academy</h1><p>Welcome to the secure student and parent portal.</p>
      <div class="family-hero-actions"><a class="btn gold" href="#/results">${state.staffRole==="family"?"My Child’s Results":"Student / Parent Sign In"}</a>
      <a class="btn btn-ghost" href="#/leaderboard">View leaderboard</a></div></div></div>
      <div class="card"><div class="card-head"><h3>Private results</h3><span class="badge green">Secure access</span></div><div class="card-body">Individual results and progress reports are available only to the authorized student's family and academy staff. The leaderboard remains visible; other students' detailed marks and roll numbers are not publicly available.</div></div>`+pageLeaderboard();
    }
    const s = schoolStats();
    const top3 = topStudents(10);
    const subs = subjectAverages();
    const dist = gradeDistribution();
    const distMax = Math.max(...Object.values(dist), 1);

    if (!state.classes.length) {
      return `<div class="card"><div class="card-body" style="text-align:center;padding:56px 20px">
        <h2 style="margin-top:0">Welcome to Global Academy 👋</h2>
        <p style="color:var(--muted);max-width:460px;margin:8px auto 18px">
          No data yet. Open the <a href="#/admin">Admin</a> panel to add your first class,
          subjects, students and marks — or upload an Excel sheet.</p>
        <a class="btn gold" href="#/admin">Open Admin Panel</a>
      </div></div>`;
    }

    return `
    <div class="hero">
      <img class="hero-logo" src="assets/logo.jpg" alt="Global Academy"
           onerror="this.style.visibility='hidden'">
      <div class="hero-text">
        <h1>Global Academy — Results Portal</h1>
        <p>Every mark, every subject, every class — in one place.
           Search any student's result, compare class performance and track the school leaderboard.</p>
        <span class="hero-chip">Sponsored by Muhmar Academy</span>
        <div style="margin-top:14px"><a class="btn gold" href="#/notes">📚 Browse notes &amp; MCQs</a></div>
      </div>
    </div>

    <div class="kpi-grid">
      <div class="kpi navy"><div class="kpi-label">Students</div>
        <div class="kpi-value">${s.students}</div>
        <div class="kpi-note">across ${s.classes} classes</div></div>
      <div class="kpi"><div class="kpi-label">Subjects</div>
        <div class="kpi-value">${s.subjects}</div>
        <div class="kpi-note">taught across all classes</div></div>
      <div class="kpi gold"><div class="kpi-label">Exams</div>
        <div class="kpi-value">${s.exams}</div>
        <div class="kpi-note">${state.marks.length} marks recorded</div></div>
      <div class="kpi green"><div class="kpi-label">School Average</div>
        <div class="kpi-value">${s.avg == null ? "—" : s.avg + "%"}</div>
        <div class="kpi-note">pass rate ${s.pass == null ? "—" : s.pass + "%"}</div></div>
    </div>

    <div class="grid-2">
      <div class="card">
        <div class="card-head"><h3>Subject Averages</h3><span class="card-note">School-wide %</span></div>
        <div class="chart" id="chart-subjects"></div>
      </div>
      <div class="card">
        <div class="card-head"><h3>Grade Distribution</h3><span class="card-note">Students by overall grade</span></div>
        <div class="chart" id="chart-grades"></div>
      </div>
    </div>

    <div class="card">
      <div class="card-head"><h3>Top 10 Students</h3>
        <a href="#/leaderboard">Full leaderboard →</a></div>
      <div class="table-wrap"><table class="table">
        <thead><tr><th class="num" style="width:64px">Rank</th><th>Student</th><th>Class</th>
          <th class="num">Scored</th><th class="num">%</th><th>Grade</th></tr></thead>
        <tbody>
        ${top3.map((x, i) => `
          <tr class="clickable" data-act="open-student" data-id="${x.s.id}">
            <td class="num rank-pos ${i < 3 ? "top" : ""}">${i + 1}</td>
            <td class="strong">${esc(x.s.name)}
              <div style="font-size:11.5px;color:var(--muted);font-weight:400">${esc(x.s.roll_no)}</div></td>
            <td>${esc(className(x.s.class_id))}</td>
            <td class="num">${fmt(x.st.obt)}/${fmt(x.st.mx)}<div class="card-note">${x.st.taken}/${x.st.tests} tests</div></td>
            <td class="num pct ${pctCls(x.st.pct)}">${x.st.pct}%</td>
            <td><span class="badge ${gradeCls(x.st.grade)}">${x.st.grade}</span></td>
          </tr>`).join("")}
        ${top3.length ? "" : `<tr><td colspan="6" class="empty">No marks recorded yet.</td></tr>`}
        </tbody>
      </table></div>
    </div>`;
  }

  function wireHome() {
    const subs = subjectAverages();
    hBarChart("chart-subjects",
      subs.map(x => x.name), subs.map(x => x.pct),
      { max: 100, suffix: "%", color: "#143a66" });
    const dist = gradeDistribution();
    barChart("chart-grades",
      Object.keys(dist), Object.values(dist),
      { max: Math.max(...Object.values(dist), 1), colors: ["#16a34a", "#1d5fa8", "#60a5fa", "#f59e0b", "#fbbf24", "#ef4444"] });
  }

  const className = cid => (state.classes.find(c => c.id === cid) || {}).name || "—";

  /* ================= RESULTS ================= */
  function pageResults() {
    if(DB.mode==="cloud"&&!state.answerKeyEditor){
      if(!Auth.isSignedIn())return loginPage(true);
      if(state.staffRole!=="family"||!state.familyProfile?.active)return Family.blockedPage();
      const children=state.students.filter(st=>canViewStudent(st.id));
      if(!children.length)return Family.blockedPage();
      if(!children.some(st=>st.id===ui.studentId)){ui.studentId=children[0].id;ui.detailExam="";}
      const header=`<div class="page-head"><div><h1>My Student Portal</h1><div class="sub">Welcome, ${esc(state.familyProfile.display_name)} · Private family access</div></div><button class="btn btn-ghost btn-sm" data-act="signout">Sign out</button></div>
        <div class="card"><div class="card-body"><div class="toolbar"><div class="field test-picker-field"><label for="familyChild">Your child</label><select class="input" id="familyChild" data-change="family-child">${children.map(st=>`<option value="${st.id}" ${st.id===ui.studentId?"selected":""}>${esc(st.name+" · "+className(st.class_id))}</option>`).join("")}</select></div><a class="btn btn-ghost" href="#/leaderboard">View leaderboard</a><a class="btn btn-ghost" href="#/notes">Study resources</a></div></div></div>`;
      return header+studentDetailHTML(ui.studentId);
    }
    if (ui.studentId) return studentDetailHTML(ui.studentId);

    const chips = [`<button class="chip ${ui.classFilter === "" ? "active" : ""}" data-act="rf" data-v="">Whole school</button>`]
      .concat(state.classes.map(c =>
        `<button class="chip ${ui.classFilter === c.id ? "active" : ""}" data-act="rf" data-v="${c.id}">${esc(c.name)}</button>`));

    return `
    <div class="search-hero">
      <h1>Find any result</h1>
      <div class="sub">Search by student name or roll number — or browse class by class.</div>
      <div class="search-box">
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
        <input class="input big" id="searchInput" type="search" placeholder="e.g. Fatima  or  GA-902"
               value="${esc(ui.search)}" autocomplete="off">
      </div>
      <div class="search-hints">Try: <em>Ahmed</em> · <em>GA-805</em> · <em>Class 10 toppers</em></div>
    </div>

    <div class="chip-row" id="classChips">${chips.join("")}</div>
    ${publicTestPicker(ui.classFilter,"resultExam","resultTest")}
    <div id="resultList"></div>`;
  }

  function resultListHTML() {
    const test = selectedClassExam(ui.classFilter,"resultExam");
    const testId = test ? test.id : null;
    const q = ui.search.trim().toLowerCase();
    let list = state.students.slice();

    if (q) {
      list = list.filter(s =>
        s.name.toLowerCase().includes(q) ||
        String(s.roll_no).toLowerCase().includes(q));
    }
    if (ui.classFilter !== "") list = list.filter(s => s.class_id === ui.classFilter);
    if (!q && ui.classFilter === "") {
      list = list.sort((a, b) => String(a.roll_no).localeCompare(String(b.roll_no), undefined, { numeric: true }));
    }

    if (q || ui.classFilter !== "") {
      list = list.sort((a, b) => {
        const sa = studentStats(a.id,testId), sb = studentStats(b.id,testId);
        if (sa.pct == null || sb.pct == null) return (sb.pct ?? -1) - (sa.pct ?? -1);
        return compareRank({s:a,st:sa},{s:b,st:sb},a.class_id === b.class_id && ui.classFilter !== "");
      });
    }

    if (!state.students.length) {
      return `<div class="card"><div class="empty">No students yet — add them from the
        <a href="#/admin">Admin panel</a>.</div></div>`;
    }

    const studentRow = s => {
      const st = studentStats(s.id,testId);
      return `<div class="result-row" data-act="open-student" data-id="${s.id}" data-exam="${testId ?? ""}">
        <div class="avatar">${initials(s.name)}</div><div class="result-main">
          <div class="result-name">${esc(s.name)}</div>
          <div class="result-meta">${esc(s.roll_no)} · ${esc(className(s.class_id))} · ${esc(groupLabel(enrollmentGroup(s)))}</div>
        </div><div class="result-score">${st.pct != null
          ? `<div class="big pct ${pctCls(st.pct)}">${st.pct}%</div><div class="small">${fmt(st.obt)} / ${fmt(st.mx)} marks${test && !st.taken ? " · Not recorded" : ""}</div><span class="badge ${gradeCls(st.grade)}" style="margin-top:4px">${st.grade}</span>`
          : `<div class="big" style="color:var(--muted)">—</div><div class="small">${test ? "Not yet recorded / not applicable" : "no marks"}</div>`}</div>
      </div>`;
    };

    if (!q && ui.classFilter === "") {
      const groups = state.classes.slice().sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
      return groups.map(cls => {
        const students = state.students.filter(s => s.class_id === cls.id)
          .sort((a, b) => String(a.roll_no).localeCompare(String(b.roll_no), undefined, { numeric: true }));
        if (!students.length) return "";
        return `<div class="card"><div class="card-head"><h3>${esc(cls.name)}</h3><span class="card-note">${students.length} students</span></div><div class="result-list" style="padding:12px">${students.map(studentRow).join("")}</div></div>`;
      }).join("") || `<div class="card"><div class="empty">No students found.</div></div>`;
    }

    if (!ui.classFilter) list = list.slice(0, 60);
    if (!list.length) {
      return `<div class="card"><div class="empty">No students match
        <strong>${esc(ui.search)}</strong>${ui.classFilter !== "" ? " in " + esc(className(ui.classFilter)) : ""}.</div></div>`;
    }

    const header = q
      ? `${list.length} result${list.length > 1 ? "s" : ""} for “${esc(ui.search)}”`
      : ui.classFilter !== "" ? `${esc(className(ui.classFilter))} — ${list.length} students`
      : `All students — showing ${list.length}`;

    return `<div class="card">
      <div class="card-head"><h3>${header}${test ? " · " + esc(test.name) : ""}</h3>
        <span class="card-note">${test ? (publishedSubjects(test,ui.classFilter).length ? "This test only · unrecorded marks count as zero" : "No results published yet") : "All published tests · tap a student for the full marks sheet"}</span></div>
      <div class="result-list" style="padding:12px">
      ${list.map(studentRow).join("")}
      </div>
    </div>`;
  }

  function studentDetailHTML(sid) {
    const s = canViewStudent(sid)?state.students.find(x => x.id === sid):null;
    if (!s) { ui.studentId = null; return pageResults(); }
    const test = selectedClassExam(s.class_id,"detailExam");
    const testId = test ? test.id : null;
    const st = studentStats(s.id,testId);
    const exams = test ? [test] : examsFor(s.class_id);
    const subjects = test ? expectedSubjects(test,s) : studentSubjects(s);

    const {rank,count:rankCount} = studentPosition(s,testId);
    const parentContact = state.parentContacts.find(c => Number(c.student_id) === Number(s.id));

    const sheetRows = subjects.map(sj => {
      let o = 0, mx = 0;
      const cells = exams.map(ex => {
        const m = state.marks.find(m => m.student_id === s.id && m.exam_id === ex.id && m.subject_id === sj.id);
        if (!expectedSubjects(ex, s).some(sub => sub.id === sj.id)) return { empty: true };
        const v = m ? Number(m.obtained) : 0;
        const max = maxOf(ex, sj.id);
        o += v; mx += max;
        return { v, max, missing: !m, pct: Math.round(1000 * v / max) / 10 };
      });
      const pct = mx ? Math.round(1000 * o / mx) / 10 : null;
      return { name: sj.name, cells, o, mx, pct, grade: gradeOf(pct) };
    });

    return `
    ${state.staffRole==="family"?"":'<a class="btn-link" href="#/results" data-act="close-student" style="font-size:13.5px">← Back to results</a>'}
    ${publicTestPicker(s.class_id,"detailExam","detailTest")}

    <div class="card weekly-report-tools">
      <div class="card-head"><h3>Result &amp; Parent Reports</h3><span class="card-note">Result PDF matches the selected test or cumulative view · contact details stay private</span></div>
      <div class="card-body" style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
        <button class="btn gold" data-act="result-pdf" data-id="${s.id}">Preview / Save Result PDF</button>
        <button class="btn btn-ghost" data-act="weekly-report" data-id="${s.id}">Weekly Parent Report</button>
        ${state.answerKeyEditor ? `<form id="parentContactForm" style="display:flex;gap:8px;align-items:end;flex-wrap:wrap">
          <input type="hidden" name="student_id" value="${s.id}">
          <label class="field"><span>Private parent WhatsApp number (admin only)</span><input class="input" name="phone" type="tel" value="${esc(parentContact ? parentContact.whatsapp_phone : "")}" placeholder="+923001234567" pattern="\\+?[0-9 ()-]{8,20}" required></label>
          <button class="btn" type="submit">Save contact</button>
          ${parentContact ? `<span class="badge badge-green">Saved contact</span>` : `<span class="card-note">${state.parentContactError ? "Contact table unavailable — apply the SQL migration." : "No parent contact saved yet."}</span>`}
        </form>` : `<span class="card-note">Admin sign-in required to manage private contact details.</span>`}
      </div>
    </div>

    <div class="card">
      <div class="card-body">
        <div class="student-head">
          <div class="avatar">${initials(s.name)}</div>
          <div style="flex:1;min-width:200px">
            <h1 class="student-name">${esc(s.name)}</h1>
            <div class="student-meta">${esc(s.roll_no)} · ${esc(className(s.class_id))}</div>
          </div>
          ${st.pct != null ? `<span class="badge ${gradeCls(st.grade)}" style="font-size:15px;padding:6px 16px">${st.grade}</span>` : ""}
          ${state.answerKeyEditor ? `<button class="btn btn-ghost btn-sm" data-act="edit-student" data-id="${s.id}">Edit</button>` : ""}
        </div>
        <div class="stat-strip">
          <div class="stat-pill"><div class="k">${test ? esc(test.name) : "Overall"}</div>
            <div class="v pct ${pctCls(st.pct)}">${st.pct == null ? "—" : st.pct + "%"}</div></div>
          <div class="stat-pill"><div class="k">Total Marks</div>
            <div class="v">${fmt(st.obt)} / ${fmt(st.mx)}</div></div>
          <div class="stat-pill"><div class="k">Class Position</div>
            <div class="v">${rank ? rank + " / " + rankCount : "—"}</div></div>
          <div class="stat-pill"><div class="k">Tests recorded / total</div>
            <div class="v">${st.taken} / ${st.tests}</div></div>
          <div class="stat-pill"><div class="k">Subjects</div>
            <div class="v">${subjects.length}</div></div>
        </div>
      </div>
    </div>

    ${studentProgressHTML(s,test)}

    <div class="card">
      <div class="card-head"><h3>Marks Sheet</h3>
        <span class="card-note">Obtained / max · missing marks count as zero once results are recorded</span></div>
      <div class="table-wrap">
        <table class="table">
          <thead>
            <tr><th>Subject</th>
              ${exams.map(e => `<th class="center">${esc(e.name)}</th>`).join("")}
              <th class="num">Total</th><th class="num">%</th><th>Grade</th></tr>
          </thead>
          <tbody>
            ${sheetRows.map(r => `<tr>
              <td class="strong">${esc(r.name)}</td>
              ${r.cells.map(c => c.empty
                ? `<td class="center" style="color:#c2cbd8">—</td>`
                : `<td class="center" title="${c.missing ? "No marks recorded; counted as zero" : "Recorded mark"}"><span class="pct">${fmt(c.v)}</span>
                    <span style="color:var(--muted);font-size:12px">/${fmt(c.max)}</span></td>`).join("")}
              <td class="num strong">${fmt(r.o)}/${fmt(r.mx)}</td>
              <td class="num pct ${pctCls(r.pct)}">${r.pct == null ? "—" : r.pct + "%"}</td>
              <td>${r.grade ? `<span class="badge ${gradeCls(r.grade)}">${r.grade}</span>` : "—"}</td>
            </tr>`).join("")}
            ${sheetRows.length ? "" : `<tr><td colspan="${exams.length + 4}" class="empty">
              ${test ? "No published results for this student's subjects in this test." : "No subjects assigned to this class yet."}</td></tr>`}
          </tbody>
        </table>
      </div>
    </div>

    <div class="card">
      <div class="card-head"><h3>Exam Summary</h3><span class="card-note">Per-exam totals</span></div>
      <div class="table-wrap">
        <table class="table">
          <thead><tr><th>Exam</th><th>Date</th><th class="num">Marks</th>
            <th class="num">%</th><th>Grade</th></tr></thead>
          <tbody>
            ${exams.map(ex => {
              const pe = st.perExam[ex.id];
              if (!pe) return "";
              const pct = pe.mx ? Math.round(1000 * pe.obt / pe.mx) / 10 : null;
              return `<tr>
                <td class="strong">${esc(ex.name)}${pe.n ? "" : ' <span class="badge gray">Not recorded</span>'}</td>
                <td>${esc(ex.exam_date || "—")}</td>
                <td class="num">${fmt(pe.obt)}/${fmt(pe.mx)}</td>
                <td class="num pct ${pctCls(pct)}">${pct}%</td>
                <td><span class="badge ${gradeCls(gradeOf(pct))}">${gradeOf(pct)}</span></td>
              </tr>`;
            }).join("") || `<tr><td colspan="5" class="empty">No marks recorded yet.</td></tr>`}
          </tbody>
        </table>
      </div>
    </div>`;
  }

  /* Result reports use the exact same class/test scope and missing-mark
     treatment as the results screen. The separate weekly report uses the
     published applicable tests dated within the last seven calendar days. */
  function resultReportData(student, weekly = false) {
    const test = weekly ? null : selectedClassExam(student.class_id, "detailExam");
    const now = new Date();
    const pkDay = d => {
      const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Karachi", year: "numeric", month: "2-digit", day: "2-digit"
      }).formatToParts(d).filter(p=>p.type !== "literal").map(p=>[p.type,p.value]));
      return parts.year + "-" + parts.month + "-" + parts.day;
    };
    const day = pkDay(now);
    const start = new Date(Date.parse(day + "T00:00:00Z") - 6 * 24 * 60 * 60 * 1000).toISOString().slice(0,10);
    const exams = examsFor(student.class_id).filter(ex =>
      weekly ? ex.exam_date && ex.exam_date >= start && ex.exam_date <= day
        : !test || ex.id === test.id);
    const index = rankingIndex();
    const groups = [], rows = [];
    for (const ex of exams) {
      const subjects = expectedSubjects(ex, student);
      if (!subjects.length) continue;
      let obtained = 0, maximum = 0, recorded = 0;
      for (const sj of subjects) {
        const mark = index.byCell.get(student.id + "|" + ex.id + "|" + sj.id);
        const score = mark ? Number(mark.obtained) : 0;
        const max = maxOf(ex, sj.id);
        obtained += score; maximum += max;
        if (mark) recorded++;
        rows.push({ exam:ex.name, date:ex.exam_date, subject:sj.name, obtained:score, maximum:max,
          pct:max > 0 ? Math.round(1000 * score / max) / 10 : null, recorded:!!mark });
      }
      groups.push({ exam:ex.name, date:ex.exam_date, obtained, maximum, recorded, expected:subjects.length,
        pct:maximum > 0 ? Math.round(1000 * obtained / maximum) / 10 : null });
    }
    // For weekly scopes, add the same official per-exam marks across the
    // selected dates. For ordinary reports use the exact page's statistics.
    function totalsFor(sid) {
      if (!weekly) return studentStats(sid, test ? test.id : null);
      let obt = 0, mx = 0, taken = 0, tests = 0;
      for (const ex of exams) {
        const st = studentStats(sid, ex.id);
        obt += st.obt; mx += st.mx; taken += st.taken; tests += st.tests;
      }
      const pct = mx > 0 ? Math.round(1000 * obt / mx) / 10 : null;
      return { obt, mx, taken, tests, pct, grade:gradeOf(pct) };
    }
    const st = totalsFor(student.id);
    const rankList = weekly
      ? classStudents(student.class_id).map(s=>({s,st:totalsFor(s.id)})).filter(x=>x.st.pct != null).sort((a,b)=>compareRank(a,b,true))
      : classRanking(student.class_id, test ? test.id : null);
    const {rank,count:rankCount}=studentPosition(student,test?.id??null,weekly,rankList);
    const scope = weekly ? "Weekly progress · " + start + " to " + day
      : test ? test.name + (test.exam_date ? " · " + test.exam_date : "") : "All tests (cumulative)";
    return { student, test, weekly, scope, day, groups, rows, st, rank, rankCount };
  }

  function resultReportHTML(d) {
    const { student, test, weekly, scope, day, groups, rows, st, rank, rankCount } = d;
    const score = x => fmt(x.obtained) + " / " + fmt(x.maximum);
    const pct = x => x == null ? "—" : fmt(x) + "%";
    const classLabel = className(student.class_id);
    const missing = rows.filter(r=>!r.recorded).length;
    const title = weekly ? "Weekly progress report" : "Student result report";
    const logo = esc(new URL("assets/logo.jpg", document.baseURI).href);
    const summaryRows = groups.map(g=>`<tr>
      <td><b>${esc(g.exam)}</b><small>${esc(g.date || "Date not set")}</small></td>
      <td class="num">${score(g)}</td><td class="num">${pct(g.pct)}</td>
      <td class="num">${g.recorded} / ${g.expected}</td>
      <td>${g.recorded === g.expected ? "Recorded" : g.recorded ? "Partially recorded" : "Not recorded"}</td></tr>`).join("");
    const detailRows = rows.map(r=>`<tr>
      <td>${esc(r.exam)}<small>${esc(r.date || "Date not set")}</small></td>
      <td>${esc(r.subject)}</td><td class="num">${score(r)}</td>
      <td class="num">${pct(r.pct)}</td><td>${r.recorded ? "Recorded" : '<span class="missing">Not recorded · zero counted</span>'}</td>
    </tr>`).join("");
    const noResults = test ? "No published applicable results for the selected test yet."
      : weekly ? "No published applicable test results in this date range."
        : "No published applicable test results yet.";
    const shareText = `${title} for ${student.name} (${classLabel}): ${scope}. ${st.mx ? fmt(st.obt) + "/" + fmt(st.mx) + " · " + pct(st.pct) : "No published results yet"}. Please see the attached report.`;
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
      <title>${esc(title)} — ${esc(student.name)} — ${esc(scope)}</title>
      <style>
      :root{color-scheme:light;--navy:#153d64;--gold:#b68b16;--muted:#60758a}
      *{box-sizing:border-box}
      body{margin:0;background:#eef3f8;color:#17344f;font:14px/1.45 Arial,Helvetica,sans-serif}
      .wrap{width:min(100%,900px);margin:24px auto;padding:26px;background:#fff;box-shadow:0 4px 18px #10284018;border-radius:12px}
      .actions{display:flex;flex-wrap:wrap;gap:10px;margin-bottom:18px}
      button,a.action{padding:11px 15px;border:0;border-radius:6px;background:var(--navy);color:white;text-decoration:none;cursor:pointer;font:inherit}
      a.action{background:#167347}
      .header{display:flex;gap:14px;align-items:center;border-bottom:3px solid var(--gold);padding-bottom:14px;margin-bottom:16px}
      .logo{width:70px;height:70px;object-fit:contain}
      .academy{font-size:20px;font-weight:800;letter-spacing:.1px;color:var(--navy)}
      .tag{color:var(--muted);font-size:12px;letter-spacing:.7px;text-transform:uppercase}
      h1{font-size:26px;line-height:1.2;margin:9px 0 4px;overflow-wrap:anywhere}
      h2{font-size:16px;margin:22px 0 9px;color:var(--navy)}
      .meta{margin:0 0 12px;color:var(--muted);overflow-wrap:anywhere}
      .scope{padding:11px 13px;background:#f8fafc;border-left:4px solid var(--gold);font-size:14px;overflow-wrap:anywhere}
      .stats{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:8px;margin:16px 0 10px}
      .stat{min-width:0;border:1px solid #dce4ed;border-radius:7px;padding:10px;background:#f2f6fb}
      .stat span{display:block;color:var(--muted);font-size:11px}
      .stat strong{display:block;font-size:17px;margin-top:5px;color:var(--navy);overflow-wrap:anywhere}
      .note{font-size:12px;color:#54697e;margin:10px 0}
      .table-wrap{overflow-x:auto}
      table{width:100%;border-collapse:collapse;table-layout:auto;font-size:12.5px}
      th,td{padding:9px 8px;border-bottom:1px solid #dce4ed;text-align:left;vertical-align:top;overflow-wrap:anywhere}
      th{color:#fff;background:var(--navy);font-size:10px;text-transform:uppercase;letter-spacing:.4px}
      tr:nth-child(even) td{background:#f8fafc}
      td small{display:block;color:var(--muted);font-size:11px}
      .num{white-space:nowrap;text-align:right}
      .missing{color:#8c4e09;font-size:11px;font-weight:700}
      footer{font-size:11px;color:var(--muted);border-top:1px solid #dce4ed;margin-top:25px;padding-top:10px}
      @media(max-width:620px){body{background:#fff}.wrap{margin:0;padding:14px;box-shadow:none}.stats{grid-template-columns:repeat(2,minmax(0,1fr))}.stat strong{font-size:15px}.logo{width:55px;height:55px}}
      @page{size:A4 portrait;margin:12mm}
      @media print{
        body{margin:0;background:#fff;color:#17344f;-webkit-print-color-adjust:exact;print-color-adjust:exact}
        .wrap{width:100%;margin:0;padding:0;box-shadow:none;border-radius:0}
        .actions{display:none!important}
        .stats{grid-template-columns:repeat(5,minmax(0,1fr));gap:5px;break-inside:avoid}
        .stat{padding:7px}.stat strong{font-size:14px}
        h1,h2{break-after:avoid}
        .header,.scope{break-inside:avoid}
        .table-wrap{overflow:visible}
        table{font-size:10.5px} th,td{padding:6px 5px}
        thead{display:table-header-group} tr{break-inside:avoid;page-break-inside:avoid}
      }
      </style></head><body><main class="wrap">
      <div class="actions"><button type="button" onclick="window.print()">Print / Save as PDF</button>
      ${Auth.isSignedIn() && state.answerKeyEditor ? `<a class="action" target="_blank" rel="noopener noreferrer" href="https://wa.me/?text=${encodeURIComponent(shareText)}">Prepare WhatsApp message</a>` : ""}</div>
      <div class="header"><img class="logo" src="${logo}" alt="Global Academy logo">
      <div><div class="academy">Global Academy</div><div class="tag">Results portal · Sponsored by Muhmar Academy</div></div></div>
      <div class="tag">${esc(title)} · Generated ${esc(day)}</div>
      <h1>${esc(student.name)}</h1><p class="meta">Roll no. ${esc(student.roll_no)} · ${esc(classLabel)} · ${esc(groupLabel(enrollmentGroup(student)))}</p>
      <div class="scope"><b>Report scope:</b> ${esc(scope)}</div>
      <div class="stats">
      <div class="stat"><span>Total marks</span><strong>${st.mx ? fmt(st.obt)+" / "+fmt(st.mx) : "—"}</strong></div>
      <div class="stat"><span>Percentage</span><strong>${pct(st.pct)}</strong></div>
      <div class="stat"><span>Grade</span><strong>${esc(st.grade || "—")}</strong></div>
      <div class="stat"><span>Class position</span><strong>${rank ? rank+" / "+rankCount : "—"}</strong></div>
      <div class="stat"><span>Tests recorded / total</span><strong>${st.taken} / ${st.tests}</strong></div>
      </div>
      ${rows.length ? `<p class="note">${missing ? missing+" applicable mark"+(missing === 1 ? " is" : "s are")+" not recorded; each counts as zero in the official total. " : ""}Unpublished or inapplicable subjects/tests are not included. A recorded zero counts as a recorded mark.</p>` : `<p class="note">${esc(noResults)}</p>`}
      <h2>Assessment summary</h2><div class="table-wrap"><table><thead><tr><th>Assessment / date</th><th class="num">Marks</th><th class="num">Percent</th><th class="num">Recorded</th><th>Status</th></tr></thead><tbody>${summaryRows || `<tr><td colspan="5">${esc(noResults)}</td></tr>`}</tbody></table></div>
      <h2>Subject-wise marks</h2><div class="table-wrap"><table><thead><tr><th>Assessment / date</th><th>Subject</th><th class="num">Marks</th><th class="num">Percent</th><th>Status</th></tr></thead><tbody>${detailRows || `<tr><td colspan="5">No marks to display.</td></tr>`}</tbody></table></div>
      <footer>Global Academy · For questions about these results, contact the academy. This report reflects the published results available when it was generated.</footer>
      </main></body></html>`;
  }

  function openResultReport(sid, weekly = false) {
    const student = canViewStudent(sid)?stuMap().get(sid):null;
    if (!student) return;
    const report = window.open("", "_blank", "width=940,height=760");
    if (!report) { toast("Allow pop-ups to preview and save the report", "error"); return; }
    try {
      report.opener = null;
      report.document.open();
      report.document.write(resultReportHTML(resultReportData(student, weekly)));
      report.document.close();
      report.focus();
    } catch(e) {
      try { report.close(); } catch (_) { /* ignore */ }
      toast("Could not generate the result report. Try again.", "error");
    }
  }

  function openWeeklyReport(sid) { openResultReport(sid, true); }

  function wireResults() {
    if(DB.mode==="cloud"&&!state.answerKeyEditor)return;
    if (ui.studentId) return;
    const input = $("#searchInput");
    if (input) {
      input.focus();
      const len = input.value.length;
      try { input.setSelectionRange(len, len); } catch (e) { /* ignore */ }
    }
    updateList();
  }

  function updateList() {
    const el = $("#resultList");
    if (el) el.innerHTML = resultListHTML();
  }

  /* ================= LEADERBOARD ================= */
  function pageLeaderboard() {
    const chips = [`<button class="chip ${ui.lbClass === "" ? "active" : ""}" data-act="lb" data-v="">Whole school</button>`]
      .concat(state.classes.map(c =>
        `<button class="chip ${ui.lbClass === c.id ? "active" : ""}" data-act="lb" data-v="${c.id}">${esc(c.name)}</button>`));

    const test = selectedClassExam(ui.lbClass,"lbExam");
    const testId = test ? test.id : null;
    const picker = publicTestPicker(ui.lbClass,"lbExam","leaderboardTest")+
      `<div class="card"><div class="card-body"><div class="field"><label for="leaderboardGroup">Elective group</label><select class="input" id="leaderboardGroup" data-change="lb-group">${groupOptions(ui.lbGroup,"All groups")}</select></div><p class="card-note">Choose Biology or Computer Science to compare students with the same eligible subjects.</p></div></div>`;
    const subtitle = `Top 10 students ${ui.lbClass ? "of " + esc(className(ui.lbClass)) : "across the school"} · ${test ? esc(test.name) + " only" : ui.lbClass ? "cumulative marks" : "cumulative percentage"} · missing results count as zero${ui.lbGroup?" · "+groupLabel(ui.lbGroup):""}`;
    const top = topStudents(10, ui.lbClass === "" ? null : ui.lbClass,testId,ui.lbGroup);

    if (!top.length) {
      return `<div class="page-head"><div><h1>🏆 Leaderboard</h1>
        <div class="sub">${subtitle}</div></div></div>
        <div class="chip-row">${chips.join("")}</div>
        ${picker}
        <div class="card"><div class="empty">${test ? "No results published for this test yet." : "No marks recorded yet."}</div></div>`;
    }

    const publicOnly=DB.mode==="cloud"&&!state.answerKeyEditor;
    const podium = top.slice(0, 3);
    const rest = top.slice(3);
    const medalCls = ["m1", "m2", "m3"];

    return `
    <div class="page-head">
      <div><h1>🏆 Leaderboard</h1>
        <div class="sub">${subtitle}</div></div>
      <span class="badge gold">${test ? "1 test" : ui.lbClass ? examsFor(ui.lbClass).filter(ex => publishedSubjects(ex,ui.lbClass).length).length + " tests" : state.exams.length + " tests"}</span>
    </div>

    <div class="chip-row">${chips.join("")}</div>
    ${picker}

    <div class="podium">
      ${podium.map((x, i) => `
        <div class="card ${i === 0 ? "first" : ""}">
          <div class="podium-item ${i === 0 ? "first" : ""}">
            <div class="medal ${medalCls[i]}">${i + 1}</div>
            <div style="flex:1">
              <div class="podium-name">${esc(x.s.name)}</div>
              <div class="podium-meta">${publicOnly?"":esc(x.s.roll_no)+" · "}${esc(className(x.s.class_id))} · ${esc(groupLabel(enrollmentGroup(x.s)))}</div>
              <div class="podium-score">${x.st.pct}%</div>
              <div class="podium-grade"><span class="badge ${gradeCls(x.st.grade)}">${x.st.grade}</span>
                <span style="font-size:12px;color:var(--muted)"> ${fmt(x.st.obt)}/${fmt(x.st.mx)} · ${x.st.taken}/${x.st.tests} tests</span></div>
              <div class="podium-bar"><i style="width:${Math.min(100, x.st.pct)}%"></i></div>
            </div>
          </div>
        </div>`).join("")}
      ${podium.length < 3 ? `<div class="card"><div class="empty">—</div></div>`.repeat(3 - podium.length) : ""}
    </div>

    <div class="card">
      <div class="card-head"><h3>Full Top 10</h3><span class="card-note">${test ? esc(test.name) + " only · recorded / total" : "All published tests · recorded / total"}</span></div>
      <div class="table-wrap"><table class="table">
        <thead><tr><th class="num" style="width:64px">Rank</th><th>Student</th><th>Class</th>
          <th class="num">Scored</th><th class="num">Max</th><th class="num">Tests</th><th class="num">%</th><th>Grade</th></tr></thead>
        <tbody>
          ${top.map((x, i) => `<tr ${publicOnly?"":`class="clickable" data-act="open-student" data-id="${x.s.id}" data-exam="${testId ?? ""}"`}>
            <td class="num rank-pos ${i < 3 ? "top" : ""}">${i + 1}</td>
            <td class="strong">${esc(x.s.name)}
              ${publicOnly?"":`<div style="font-size:11.5px;color:var(--muted);font-weight:400">${esc(x.s.roll_no)}</div>`}</td>
            <td>${esc(className(x.s.class_id))}</td>
            <td class="num">${fmt(x.st.obt)}</td>
            <td class="num">${fmt(x.st.mx)}</td>
            <td class="num">${x.st.taken}/${x.st.tests}</td>
            <td class="num pct ${pctCls(x.st.pct)}">${x.st.pct}%</td>
            <td><span class="badge ${gradeCls(x.st.grade)}">${x.st.grade}</span></td>
          </tr>`).join("")}
        </tbody>
      </table></div>
    </div>`;
  }

  /* ================= PER-TEST ANSWER KEYS ================= */
  const answerKeyTypes = [["mcq","MCQ"],["short","Short question"],["long","Long question"]];
  const keyTypeName = type => answerKeyTypes.find(([id])=>id===type)?.[1] || "Question";
  const findAnswerKey = (cid,eid,publishedOnly=false) => state.answerKeys.find(k=>
    k.class_id===cid && k.exam_id===eid && (!publishedOnly || k.published));
  const keyClassOptions = cid => state.classes.map(c=>`<option value="${c.id}" ${c.id===cid?"selected":""}>${esc(c.name)}</option>`).join("");

  function answerKeyLink(cid,exam) {
    const key=findAnswerKey(cid,exam.id,true);
    return key ? `<button type="button" class="btn btn-ghost btn-sm" data-act="view-answer-key" data-id="${exam.id}" data-class="${cid}">📘 View answer key</button>` :
      `<span class="card-note">Answer key not published yet.</span>`;
  }
  function pageAnswerKeys() {
    if (!state.classes.length) return '<div class="card"><div class="empty">No classes yet.</div></div>';
    if(!state.classes.some(c=>c.id===ui.answerClass)){ui.answerClass=state.classes[0].id;ui.answerExam="";}
    const cid=ui.answerClass, exams=examsFor(cid);
    if(!exams.some(e=>e.id===ui.answerExam)) ui.answerExam=exams.find(e=>findAnswerKey(cid,e.id,true))?.id || exams[0]?.id || "";
    const ex=exams.find(e=>e.id===ui.answerExam), key=ex&&findAnswerKey(cid,ex.id,true);
    const options=exams.map(e=>`<option value="${e.id}" ${e.id===ui.answerExam?"selected":""}>${esc(e.name)}${e.exam_date?" · "+esc(e.exam_date):""}${findAnswerKey(cid,e.id,true)?" · answer key available":" · not published"}</option>`).join("")||'<option value="">No tests for this class</option>';
    const header=`<div class="page-head"><div><h1>📘 Answer Keys &amp; Solutions</h1><div class="sub">Select a class and test to review the correct answers, model responses and explanations published by your teacher.</div></div></div>
      <div class="card"><div class="card-body"><div class="toolbar">
      <div class="field test-picker-field"><label for="answerClass">Class</label><select class="input" id="answerClass" data-change="answer-public-class">${keyClassOptions(cid)}</select></div>
      <div class="field test-picker-field"><label for="answerExam">Test</label><select class="input" id="answerExam" data-change="answer-public-exam">${options}</select></div>
      </div></div></div>`;
    if(state.answerKeyError) return header+`<div class="card"><div class="empty">Answer keys could not be loaded. Please refresh and try again.</div></div>`;
    if(!key)return header+`<div class="card"><div class="empty">${ex?"Your teacher has not published an answer key for this test yet.":"No tests have been added to this class yet."}</div></div>`;
    const items=Array.isArray(key.items)?key.items:[];
    return header+`<div class="card"><div class="card-head"><h3>${esc(ex.name)} — ${esc(className(cid))}</h3><span class="badge green">Published</span></div><div class="card-body">
      <p class="answer-intro">Review the correct answer and explanation for each question. Compare these with your own answer sheet; the portal stores test totals, not individual answers, so it cannot automatically identify which option you selected.</p>
      ${key.attachment_path?`<div class="answer-document"><div><strong>📄 ${esc(key.attachment_name)}</strong><div class="card-note">Teacher's uploaded solution / marking guide</div></div><div class="answer-document-actions">
        ${key.attachment_type==="application/pdf"?`<button class="btn btn-ghost btn-sm" type="button" data-act="answer-file" data-id="${ex.id}" data-class="${cid}" data-mode="preview">Preview PDF</button>`:""}
        <button class="btn gold btn-sm" type="button" data-act="answer-file" data-id="${ex.id}" data-class="${cid}">Download guide</button>
      </div></div>`:""}
      ${!items.length && key.attachment_path?'<p class="card-note">Open the uploaded guide for the complete MCQ, short-answer and long-answer solutions.</p>':""}
      </div></div>
      ${answerKeyTypes.map(([type,label])=>{
        const group=items.filter(q=>q.type===type); if(!group.length)return "";
        return `<section class="card"><div class="card-head"><h3>${esc(label)}s</h3><span class="badge blue">${group.length} questions</span></div>
          <div class="card-body answer-question-list">${group.map(q=>`<details class="answer-question" open>
            <summary><span>Q${esc(q.number)}${q.question?" · "+esc(q.question):""}</span>${q.marks!=null?`<span class="badge gold">${fmt(q.marks)} marks</span>`:""}</summary>
            <div class="answer-response"><div class="answer-correct"><strong>${type==="mcq"?"Correct answer":"Model answer / marking points"}</strong><p>${esc(q.answer)}</p></div>
            ${q.explanation?`<div class="answer-why"><strong>${type==="mcq"?"Why this is correct / common mistakes":"Explanation / how to earn marks"}</strong><p>${esc(q.explanation)}</p></div>`:'<p class="card-note">No explanation supplied for this question.</p>'}</div>
          </details>`).join("")}</div></section>`;
      }).join("")}`;
  }

  function keyDraftFor(cid,eid) {
    const saved=findAnswerKey(cid,eid);
    const scope=cid+"|"+eid;
    if(!ui.keyDraft || ui.keyDraft.scope!==scope) {
      ui.keyDraft={scope,items:(saved?.items||[]).map(q=>({...q})),file:null,removeFile:false,dirty:false};
    }
    return ui.keyDraft;
  }

  function collectKeyRows() {
    const form=$("#answerKeyForm");
    if(!form||!ui.keyDraft) return;
    ui.keyDraft.items=$$("[data-key-row]",form).map(row=>({
      number:$("[name=key_number]",row).value,
      type:$("[name=key_type]",row).value,
      question:$("[name=key_question]",row).value,
      marks:$("[name=key_marks]",row).value,
      answer:$("[name=key_answer]",row).value,
      explanation:$("[name=key_explanation]",row).value
    }));
    const remove=$("#removeKeyFile");if(remove)ui.keyDraft.removeFile=remove.checked;
  }
  function adminAnswerKeys() {
    if(!Auth.isSignedIn())return "";
    if(state.answerKeyError)return `<div class="card"><div class="empty">Answer-key setup is unavailable: ${esc(state.answerKeyError)}.</div></div>`;
    if(!state.answerKeyEditor)return '<div class="card"><div class="empty">This login is not registered as an answer-key editor. Ask the academy administrator to grant access.</div></div>';
    if(!state.classes.some(c=>c.id===ui.keyClass)){ui.keyClass=state.classes[0]?.id||"";ui.keyExam="";ui.keyDraft=null;}
    const cid=ui.keyClass,exams=examsFor(cid);
    if(!exams.some(e=>e.id===ui.keyExam)){ui.keyExam=exams[0]?.id||"";ui.keyDraft=null;}
    const ex=exams.find(e=>e.id===ui.keyExam);
    const toolbar=`<div class="card"><div class="card-head"><h3>📘 Answer Keys &amp; Solutions</h3><span class="badge navy">Admin only</span></div><div class="card-body"><div class="toolbar">
      <div class="field test-picker-field"><label for="keyClass">Class</label><select class="input" id="keyClass" data-change="key-class">${keyClassOptions(cid)||'<option value="">No classes</option>'}</select></div>
      <div class="field test-picker-field"><label for="keyExam">Test</label><select class="input" id="keyExam" data-change="key-exam">${exams.map(e=>`<option value="${e.id}" ${e.id===ui.keyExam?"selected":""}>${esc(e.name)}${findAnswerKey(cid,e.id)?.published?" · published":findAnswerKey(cid,e.id)?" · draft":""}</option>`).join("")||'<option value="">No tests for class</option>'}</select></div>
    </div><p class="card-note">Save privately as a draft before the test. Publish only once students may access the solutions.</p></div></div>`;
    if(!ex)return toolbar+'<div class="card"><div class="empty">Create a test in Exams first.</div></div>';
    const saved=findAnswerKey(cid,ex.id),draft=keyDraftFor(cid,ex.id);
    return toolbar+`<form id="answerKeyForm">
      <div class="card"><div class="card-head"><h3>Teacher marking guide</h3><span class="badge ${saved?.published?"green":"gold"}">${saved?.published?"Published":saved?"Draft":"New key"}</span></div><div class="card-body">
      <div class="field"><label for="keyDocument">Upload marking guide (PDF or Word .docx, up to 10 MB)</label><input class="input" type="file" id="keyDocument" accept=".pdf,.docx"></div>
      <p class="card-note">${draft.file?"Ready to upload: "+esc(draft.file.name):saved?.attachment_name?"Existing guide: "+esc(saved.attachment_name):"No attached document yet."} ${draft.file?'<button type="button" class="btn-link" data-act="key-clear-file">Clear pending upload</button>':""}</p>
      ${saved?.attachment_path?`<label class="answer-remove"><input type="checkbox" id="removeKeyFile" ${draft.removeFile?"checked":""}> Remove existing document when saving</label>`:""}
      <p class="card-note">Your uploaded PDF can be previewed and downloaded; Word files can be downloaded. You can also add question-by-question explanations below.</p>
      </div></div>
      <div class="card"><div class="card-head"><h3>Question-by-question solutions</h3><button type="button" class="btn btn-ghost btn-sm" data-act="key-template">Download Excel/CSV template</button></div><div class="card-body">
      <div class="toolbar"><div class="field test-picker-field"><label for="keyQuestionFile">Import questions &amp; explanations (.xlsx, .xls, .csv)</label><input class="input" type="file" id="keyQuestionFile" accept=".xlsx,.xls,.csv"></div></div>
      <p class="card-note">Columns: Number, Type (MCQ / Short / Long), Question, Marks, Answer, Explanation. Import replaces the editable rows; save when ready.</p>
      <div class="answer-edit-list">${draft.items.map((q,i)=>`<div class="answer-edit-row" data-key-row>
        <div class="answer-edit-top"><div class="field"><label>Question no.</label><input class="input" name="key_number" maxlength="30" value="${esc(q.number)}" placeholder="1"></div>
        <div class="field"><label>Type</label><select class="input" name="key_type">${answerKeyTypes.map(([id,label])=>`<option value="${id}" ${id===q.type?"selected":""}>${label}</option>`).join("")}</select></div>
        <div class="field"><label>Marks (optional)</label><input class="input" name="key_marks" type="number" min="0" max="500" step="any" value="${esc(q.marks??"")}"></div>
        <button type="button" class="btn btn-ghost btn-sm" data-act="key-remove-row" data-id="${i}">Remove</button></div>
        <div class="field"><label>Question text (optional)</label><textarea class="input" rows="2" name="key_question" maxlength="4000">${esc(q.question)}</textarea></div>
        <div class="field"><label>Correct option / model answer / marking points</label><textarea class="input" rows="3" name="key_answer" maxlength="8000">${esc(q.answer)}</textarea></div>
        <div class="field"><label>Explanation: why correct, common mistakes or how to earn marks</label><textarea class="input" rows="3" name="key_explanation" maxlength="8000">${esc(q.explanation)}</textarea></div>
      </div>`).join("")||'<p class="card-note">No question rows yet. Upload a guide, import the template, or add questions manually.</p>'}</div>
      <div class="toolbar" style="margin-top:12px">${answerKeyTypes.map(([id,label])=>`<button class="btn btn-ghost btn-sm" type="button" data-act="key-add" data-v="${id}">+ ${label}</button>`).join("")}</div>
      </div></div>
      <div class="card"><div class="card-body"><div class="toolbar">
        <button class="btn btn-ghost" type="submit" name="publication" value="draft">${saved?.published?"Save as draft (unpublish)":"Save draft"}</button>
        <button class="btn gold" type="submit" name="publication" value="publish">${saved?.published?"Update published key":"Publish answer key"}</button>
      </div><div class="card-note">Published keys become visible on the public results portal. Drafts are restricted to authorized staff.</div></div></div>
    </form>`;
  }

  function validKeyRows(items) {
    if(items.length>500)throw new Error("Maximum 500 questions per test.");
    const used=new Set();
    return items.map((q,i)=>{
      const number=String(q.number??"").trim(),type=String(q.type??"").trim().toLowerCase(),
        question=String(q.question??"").trim(),answer=String(q.answer??"").trim(),explanation=String(q.explanation??"").trim();
      const raw=String(q.marks??"").trim(),marks=raw===""?null:Number(raw);
      if(!number||number.length>30||!answer||!answerKeyTypes.some(([id])=>id===type))throw new Error("Question row "+(i+1)+" needs a number, type and correct/model answer.");
      if(question.length>4000||answer.length>8000||explanation.length>8000)throw new Error("Question row "+(i+1)+" is too long.");
      if(marks!==null&&(!Number.isFinite(marks)||marks<0||marks>500))throw new Error("Invalid marks on row "+(i+1));
      const unique=type+"|"+number.toLowerCase();if(used.has(unique))throw new Error("Duplicate question "+number+" in "+keyTypeName(type));used.add(unique);
      return {number,type,question,marks,answer,explanation};
    });
  }
  function keyRowsFromSpreadsheet(rows) {
    if(rows.length<2)throw new Error("No question rows found.");
    const h=rows[0].map(norm);
    const pick=(aliases)=>h.findIndex(x=>aliases.includes(x));
    const ni=pick(["number","no","q no","question no","question number","q#"]),ti=pick(["type","question type"]),
      qi=pick(["question","question text"]),mi=pick(["marks","max marks"]),
      ai=pick(["answer","correct answer","model answer","correct option"]),ei=pick(["explanation","why","reason","marking guide","marking points"]);
    if(ni<0||ti<0||ai<0)throw new Error("Include columns Number, Type and Answer. Download the template for the exact format.");
    const rowsOut=rows.slice(1).filter(r=>r.some(v=>String(v??"").trim()!=="")).map(r=>{
      const raw=norm(r[ti]);
      const type=/^(mcqs?|objective|multiple choice)/.test(raw)?"mcq":/^short/.test(raw)?"short":/^long|^descriptive/.test(raw)?"long":"";
      return {number:r[ni],type,question:r[qi],marks:r[mi],answer:r[ai],explanation:r[ei]};
    });
    if(!rowsOut.length)throw new Error("No question rows found.");
    return validKeyRows(rowsOut);
  }
  function newKeyFileInfo(file) {
    const ext=file.name.toLowerCase().endsWith(".pdf")?"pdf":file.name.toLowerCase().endsWith(".docx")?"docx":null;
    if(!ext||!file.size||file.size>10485760)throw new Error("Choose a nonempty PDF or DOCX document of 10 MB or less.");
    if(file.name.length>250)throw new Error("File name is too long.");
    return {ext,mime:ext==="pdf"?"application/pdf":"application/vnd.openxmlformats-officedocument.wordprocessingml.document"};
  }
  async function verifyKeyFile(file,ext) {
    const bytes=new Uint8Array(await file.slice(0,1024).arrayBuffer());
    const pdf=String.fromCharCode(...bytes).includes("%PDF-"), zip=bytes[0]===80&&bytes[1]===75&&bytes[2]===3&&bytes[3]===4;
    if((ext==="pdf"&&!pdf)||(ext==="docx"&&!zip))throw new Error("The uploaded file is not a valid "+ext.toUpperCase()+" document.");
  }
  async function saveAnswerKey(publish) {
    if(!Auth.isSignedIn()||!state.answerKeyEditor)throw new Error("Answer-key editor authorization required.");
    collectKeyRows();
    const cid=ui.keyClass,eid=ui.keyExam,draft=ui.keyDraft;
    if(!draft||!examsFor(cid).some(e=>e.id===eid)||draft.scope!==cid+"|"+eid)throw new Error("Select a valid class and test.");
    const items=validKeyRows(draft.items);
    if(new Blob([JSON.stringify(items)]).size>900000)throw new Error("Question solutions are too large.");
    const old=findAnswerKey(cid,eid);
    let path=draft.removeFile?null:old?.attachment_path||null,name=path?old.attachment_name:null,mime=path?old.attachment_type:null,newPath=null;
    if(publish&&!items.length&&!draft.file&&!path)throw new Error("Add a guide or question solutions before publishing.");
    if(publish&&!confirm("Publish this answer key to students now? Make sure the test has finished."))return;
    const buttons=$$("button[type=submit]",$("#answerKeyForm"));buttons.forEach(b=>b.disabled=true);
    try {
      if(draft.file){
        const info=newKeyFileInfo(draft.file);await verifyKeyFile(draft.file,info.ext);
        newPath=cid+"/"+eid+"/"+crypto.randomUUID()+"."+info.ext;
        await DB.uploadAnswerFile(newPath,draft.file,info.mime);
        path=newPath;name=draft.file.name;mime=info.mime;
      }
      await DB.upsert("test_answer_keys",{class_id:cid,exam_id:eid,items,published:publish,attachment_path:path,attachment_name:name,attachment_type:mime},"exam_id,class_id");
      if(old?.attachment_path&&old.attachment_path!==path)await DB.removeUnlinkedAnswerFile(old.attachment_path).catch(()=>{});
      ui.keyDraft=null;await loadAll();route();toast(publish?"Answer key published":"Answer key saved as private draft","success");
    } catch(e){
      if(newPath)await DB.removeUnlinkedAnswerFile(newPath).catch(()=>{});
      throw e;
    } finally {buttons.forEach(b=>b.disabled=false);}
  }
  async function openAnswerFile(cid,eid,preview=false) {
    const key=findAnswerKey(cid,eid,true);
    if(!key?.attachment_path||!examsFor(cid).some(e=>e.id===eid)){toast("No published document available","error");return;}
    const win=preview&&key.attachment_type==="application/pdf"?window.open("","_blank"):null;
    try {
      const blob=await DB.downloadAnswerFile(key.attachment_path);
      const url=URL.createObjectURL(blob);
      if(win){win.location.href=url;setTimeout(()=>URL.revokeObjectURL(url),120000);}
      else {const a=document.createElement("a");a.href=url;a.download=key.attachment_name||"answer-key";document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),10000);}
    } catch(e){if(win)win.close();toast("Could not open answer key: "+e.message,"error");}
  }

  /* ================= ADMIN (sign-in gate) ================= */
  function loginPage(family=false) {
    return `
    <div class="auth-card card">
      <div class="card-body" style="padding:30px 28px">
        <div class="auth-head">
          <img class="auth-logo" src="assets/logo.jpg" alt=""
               onerror="this.style.visibility='hidden'">
          <h2>${family?"Student &amp; Parent Sign In":"Admin &amp; Teacher Sign In"}</h2>
          <div class="sub">Global Academy · ${family?"Private Student Portal":"Staff Workspace"}</div>
        </div>
        <div id="authError" class="auth-error" hidden></div>
        <form id="loginForm" class="auth-stack">
          <div class="field"><label>Email</label>
            <input class="input" type="email" name="email" required
                   autocomplete="username" placeholder="${family?"Your account email":"admin@globalacademy.edu"}"></div>
          <div class="field"><label>Password</label>
            <input class="input" type="password" name="password" required
                   autocomplete="current-password" placeholder="••••••••"></div>
          <button class="btn navy btn-block" type="submit">Sign In</button>
        </form>
        <div class="auth-note">${DB.cloudBroken
          ? "⚠️ <strong>Cannot reach Supabase</strong> — check the connection and Supabase project configuration, then reload."
          : Auth.isDemo()
            ? "📁 <strong>Demo mode</strong> — sample data lives only in this browser, so any email &amp; password will work here."
            : family?"🔒 Ask the academy administrator for your private login. Only your linked child’s results are available.":"🔒 Only the administrator controls permissions. Teachers have assigned class and subject access."}</div>
        <div style="text-align:center;margin-top:14px">
          <a href="#/home">← Back to results</a></div>
      </div>
    </div>`;
  }

  async function handleLogin(form) {
    const email = form.elements.email.value.trim();
    const pass = form.elements.password.value;
    const errBox = $("#authError");
    if (errBox) errBox.hidden = true;
    if (!email || !pass) {
      if (errBox) { errBox.textContent = "Email and password are required."; errBox.hidden = false; }
      return;
    }
    try {
      await Auth.signIn(email, pass);
      ui.studentId=null;ui.detailExam="";
      await loadAll();
      if(state.staffRole==="family")location.hash="#/results";
      else if(state.staffRole==="admin"||state.staffRole==="teacher")location.hash="#/admin";
      toast(state.staffRole==="blocked"?"Account has no active academy permissions.":"Signed in as " + Auth.email(),state.staffRole==="blocked"?"error":"success");
      route();
    } catch (e) {
      if (errBox) { errBox.textContent = e.message; errBox.hidden = false; }
    }
  }

  /* Turn an API error into "please sign in again" when it's auth-related */
  function authFail(e) {
    if (/jwt|401|403|authoriz|row-level|PGRST/i.test(String(e && e.message))) {
      clearPrivateState();void Auth.signOut().then(refresh).catch(()=>route());
      toast("Session expired — please sign in again", "error");
      route();
      return true;
    }
    return false;
  }

  /* ================= ADMIN ================= */
  function pageAdmin() {
    const tabs = [
      ["org", "Classes & Subjects"],
      ["students", "Students"],
      ["exams", "Exams"],
      ["marks", "Marks Entry"],
      ["import", "Excel Import"],
      ["analytics", "📊 Analytics"],
      ["keys", "📘 Answer Keys"],
      ["notes", "📚 Notes & MCQs"],
      ["teachers", "👥 Teacher Accounts"],
      ["families", "🔐 Parent Accounts"]
    ];
    let body = "";
    if (ui.adminTab === "org") body = adminOrg();
    else if (ui.adminTab === "students") body = adminStudents();
    else if (ui.adminTab === "exams") body = adminExams();
    else if (ui.adminTab === "marks") body = adminMarks();
    else if (ui.adminTab === "analytics") body = adminAnalytics();
    else if (ui.adminTab === "keys") body = adminAnswerKeys();
    else if (ui.adminTab === "notes") body = Notes.adminPage();
    else if (ui.adminTab === "teachers") body = Staff.adminPage();
    else if (ui.adminTab === "families") body = Family.adminPage();
    else body = adminImport();

    return `
    <div class="page-head">
      <div><h1>Admin Panel</h1>
        <div class="sub">Add classes, subjects, students and marks — manually or from Excel.
          ${DB.mode === "demo" ? "Changes save to this browser only (demo mode)." : "Changes save live to your database."}</div></div>
      <div style="display:flex;gap:9px;align-items:center;flex-wrap:wrap">
        <span class="badge gray">👤 ${esc(Auth.email() || "admin")}</span>
        <button class="btn btn-ghost btn-sm" data-act="signout">Sign out</button>
      </div>
    </div>
    <div class="tabs">
      ${tabs.map(([k, label]) =>
        `<button class="tab ${ui.adminTab === k ? "active" : ""}" data-act="tab" data-v="${k}">${label}</button>`).join("")}
    </div>
    ${body}`;
  }

  /* ---- admin: classes & subjects ---- */
  function adminOrg() {
    return `
    <div class="grid-2">
      <div class="card">
        <div class="card-head"><h3>Classes</h3><span class="card-note">${state.classes.length} total</span></div>
        <div class="card-body">
          <form id="classForm" class="toolbar" style="margin-bottom:14px">
            <div class="field"><label>New class name</label>
              <input class="input" name="name" required placeholder="e.g. Class 11" maxlength="40"></div>
            <button class="btn" type="submit">Add Class</button>
          </form>
        </div>
        <div class="table-wrap"><table class="table">
          <thead><tr><th>Class</th><th class="num">Students</th><th class="num">Subjects</th><th></th></tr></thead>
          <tbody>
            ${state.classes.map(c => `<tr>
              <td class="strong">${esc(c.name)}</td>
              <td class="num">${classStudents(c.id).length}</td>
              <td class="num">${classSubjects(c.id).length}</td>
              <td style="text-align:right">
                <button class="btn-link" data-act="pick-class" data-id="${c.id}">Subjects →</button>
                <button class="btn-link danger" data-act="del-class" data-id="${c.id}"
                  onclick="return confirm('Delete ${esc(c.name)} with ALL its students, marks and exams made only for it?')">Delete</button>
              </td></tr>`).join("") ||
              `<tr><td colspan="4" class="empty">No classes yet — add one above.</td></tr>`}
          </tbody></table></div>
      </div>

      <div class="card">
        <div class="card-head"><h3>Subjects</h3>
          <span class="card-note">${state.subjects.length} total</span></div>
        <div class="card-body">
          ${state.classes.length ? `
          <form id="subjectForm" class="toolbar" style="margin-bottom:14px">
            <div class="field"><label>Class</label>
              <select class="input" name="class_id">
                ${state.classes.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join("")}
              </select></div>
            <div class="field"><label>Subject name</label>
              <input class="input" name="name" required placeholder="e.g. Physics" maxlength="50"></div>
            <button class="btn" type="submit">Add Subject</button>
          </form>` : `<div class="entry-hint" style="background:var(--gold-soft);border:1px dashed #e6d39a;color:#7a5c0a;border-radius:9px;padding:12px 14px;font-size:13.5px">
            Add a class first, then you can assign subjects to it.</div>`}
        </div>
        <div class="table-wrap"><table class="table">
          <thead><tr><th>Class</th><th>Subject</th><th></th></tr></thead>
          <tbody>
            ${state.subjects.map(sj => `<tr>
              <td><span class="badge blue">${esc(className(sj.class_id))}</span></td>
              <td class="strong">${esc(sj.name)}</td>
              <td style="text-align:right">
                <button class="btn-link danger" data-act="del-subj" data-id="${sj.id}">Remove</button>
              </td></tr>`).join("") ||
              `<tr><td colspan="3" class="empty">No subjects yet.</td></tr>`}
          </tbody></table></div>
      </div>
    </div>`;
  }

  /* ---- admin: class-wise student register ---- */
  const registerClasses=()=>state.classes.slice().sort((a,b)=>String(a.name).localeCompare(String(b.name),undefined,{numeric:true,sensitivity:"base"}));
  const searchText=v=>String(v??"").normalize("NFKD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim();
  const compactText=v=>searchText(v).replace(/[^\p{L}\p{N}]/gu,"");
  function registerMatches(student) {
    if(ui.studentGroupFilter&&(ui.studentGroupFilter==="unset"?!!enrollmentGroup(student):enrollmentGroup(student)!==ui.studentGroupFilter))return false;
    const query=searchText(ui.studentSearch);
    if(!query)return true;
    const fields=[student.name,student.roll_no,className(student.class_id),groupLabel(enrollmentGroup(student))].map(searchText);
    if(query.split(/\s+/).every(term=>fields.some(field=>field.includes(term))))return true;
    const compact=compactText(query);
    return !!compact&&(compactText(student.roll_no).includes(compact)||compactText(student.name).includes(compact));
  }
  function studentRegisterHTML() {
    if(!state.answerKeyEditor)return "";
    const classes=registerClasses().filter(c=>!ui.studentClassFilter||String(c.id)===String(ui.studentClassFilter));
    const filtersActive=!!(ui.studentSearch.trim()||ui.studentGroupFilter);
    const groups=classes.map(c=>{
      const enrolled=classStudents(c.id).slice().sort((a,b)=>String(a.roll_no).localeCompare(String(b.roll_no),undefined,{numeric:true,sensitivity:"base"})||a.name.localeCompare(b.name));
      return {c,enrolled,rows:enrolled.filter(registerMatches)};
    });
    const matched=groups.reduce((n,g)=>n+g.rows.length,0);
    const total=groups.reduce((n,g)=>n+g.enrolled.length,0);
    const countLabel=`${matched} of ${total} student${total===1?"":"s"}`;
    const visible=groups.filter(g=>!filtersActive||g.rows.length||ui.studentClassFilter);
    if(!groups.length)return '<div class="card"><div class="empty">Add a class to start the student register.</div></div>';
    return `<div class="student-register-summary" role="status" aria-live="polite"><strong>${esc(countLabel)}</strong><span class="card-note">${ui.studentClassFilter?esc(className(Number(ui.studentClassFilter))):"All classes"}${ui.studentGroupFilter?" · "+esc(groupLabel(ui.studentGroupFilter)):""}</span></div>
      ${visible.length?visible.map(({c,enrolled,rows})=>{
        const bio=enrolled.filter(s=>enrollmentGroup(s)==="biology").length;
        const computer=enrolled.filter(s=>enrollmentGroup(s)==="computer").length;
        const unset=enrolled.length-bio-computer;
        return `<section class="card student-class-register" data-register-class="${c.id}">
          <div class="card-head student-class-head"><div><h3>${esc(c.name)}</h3><span class="card-note">${rows.length} of ${enrolled.length} enrolled</span></div>
            <div class="student-register-badges"><span class="badge green">Biology ${bio}</span><span class="badge blue">Computer ${computer}</span>${unset?`<span class="badge gold">Unassigned ${unset}</span>`:""}</div></div>
          <div class="table-wrap"><table class="table student-register-table">
          <thead><tr><th>Roll No</th><th>Name</th><th>Elective group</th><th class="num">Overall</th><th>Grade</th><th>Actions</th></tr></thead>
          <tbody>${rows.map(s=>{
            const group=enrollmentGroup(s),st=studentStats(s.id);
            return `<tr data-register-student="${s.id}"><td class="strong">${esc(s.roll_no)}</td><td>${esc(s.name)}</td>
              <td><span class="badge ${group==="biology"?"green":group==="computer"?"blue":"gold"}">${esc(groupLabel(group))}</span></td>
              <td class="num">${st.pct!=null?`<span class="pct ${pctCls(st.pct)}">${st.pct}%</span>`:"—"}</td>
              <td>${st.grade?`<span class="badge ${gradeCls(st.grade)}">${st.grade}</span>`:"—"}</td>
              <td class="student-register-actions"><button class="btn-link" data-act="open-student" data-id="${s.id}">View</button><button class="btn-link" data-act="edit-student" data-id="${s.id}">Edit</button><button class="btn-link danger" data-act="del-student" data-id="${s.id}">Delete</button></td></tr>`;
          }).join("")||`<tr><td colspan="6" class="empty">${enrolled.length?"No students match these filters.":"No students enrolled in this class yet."}</td></tr>`}</tbody></table></div></section>`;
      }).join(""):'<div class="card"><div class="empty">No students match these filters. Try clearing the search or changing the class or group.</div></div>'}`;
  }
  function updateStudentRegister() {
    if(!state.answerKeyEditor)return;
    const region=$("#studentRegisterResults");
    if(region)region.innerHTML=studentRegisterHTML();
    const clear=$("#studentRegisterClear");
    if(clear)clear.disabled=!ui.studentSearch&&!ui.studentClassFilter&&!ui.studentGroupFilter;
  }
  function adminStudents() {
    if(!registerClasses().some(c=>String(c.id)===String(ui.studentClassFilter)))ui.studentClassFilter="";
    const ed = state.students.find(s => s.id === ui.editStudent);

    return `
    <div class="card">
      <div class="card-head"><h3>${ed ? `Edit Student: ${esc(ed.name)}` : "Add Student"}</h3>
        <span class="card-note">${ed ? "If you change the class, their marks move with them" : "or bulk-add from the Excel Import tab"}</span></div>
      <div class="card-body">
        <form id="studentForm" class="toolbar">
          <input type="hidden" name="edit_id" value="${ed ? ed.id : ""}">
          <div class="field"><label>Class</label>
            <select class="input" name="class_id" required>
              ${registerClasses().map(c => `<option value="${c.id}" ${(ed?ed.class_id===c.id:String(c.id)===String(ui.studentClassFilter))?"selected":""}>${esc(c.name)}</option>`).join("") ||
                `<option value="" disabled selected>Add a class first</option>`}
            </select></div>
          <div class="field"><label>Roll no</label>
            <input class="input" name="roll_no" required placeholder="GA-911" maxlength="30" value="${ed ? esc(ed.roll_no) : ""}"></div>
          <div class="field"><label>Full name</label>
            <input class="input" name="name" required placeholder="Student name" maxlength="80" value="${ed ? esc(ed.name) : ""}"></div>
          <div class="field"><label for="studentElectiveGroup">Elective group</label><select class="input" name="elective_group" id="studentElectiveGroup">${groupOptions(enrollmentGroup(ed))}</select></div>
          <button class="btn" type="submit" ${state.classes.length ? "" : "disabled"}>${ed ? "Save Changes" : "Add Student"}</button>
          ${ed ? `<button class="btn btn-ghost" type="button" data-act="cancel-edit">Cancel</button>` : ""}
        </form>
      </div>
    </div>

    <div class="card student-register-controls">
      <div class="card-head"><h3>Student Register</h3><span class="card-note">${state.students.length} enrolled · ${state.students.filter(s=>!enrollmentGroup(s)).length} unassigned</span></div>
      <div class="card-body"><div class="student-register-filters">
        <div class="field student-search-field"><label for="adminStudentSearch">Search students</label><input class="input" id="adminStudentSearch" type="search" placeholder="Search by name or roll number…" value="${esc(ui.studentSearch)}" autocomplete="off"></div>
        <div class="field"><label for="studentClassFilter">Class</label><select class="input" id="studentClassFilter" data-change="student-class"><option value="">All classes (separate rosters)</option>${registerClasses().map(c=>`<option value="${c.id}" ${String(ui.studentClassFilter)===String(c.id)?"selected":""}>${esc(c.name)} (${classStudents(c.id).length})</option>`).join("")}</select></div>
        <div class="field"><label for="studentGroupFilter">Filter by elective group</label><select class="input" id="studentGroupFilter" data-change="student-group"><option value="">All groups</option><option value="biology" ${ui.studentGroupFilter==="biology"?"selected":""}>Biology</option><option value="computer" ${ui.studentGroupFilter==="computer"?"selected":""}>Computer Science</option><option value="unset" ${ui.studentGroupFilter==="unset"?"selected":""}>Unassigned</option></select></div>
        <button id="studentRegisterClear" class="btn btn-ghost" type="button" data-act="student-register-clear" ${!ui.studentSearch&&!ui.studentClassFilter&&!ui.studentGroupFilter?"disabled":""}>Clear filters</button>
      </div><p class="card-note">Student groups are displayed in each class. Use Edit to update a student's enrollment or elective.</p></div>
    </div>
    <div id="studentRegisterResults">${studentRegisterHTML()}</div>`;
  }

  /* Save an edited student. Marks belong to a class's subjects, so on a class
     change they move to the same subjects of the new class.
     Returns false when the admin cancels. */
  async function saveStudentEdit(st, changes) {
    if(changes.elective_group!==enrollmentGroup(st)&&historicalKinds(st).some(k=>k!==changes.elective_group)){
      if(!confirm("Change this student’s elective group? Existing marks in the other elective will be preserved but excluded from current totals."))return false;
    }
    const drop = [];
    const moves = [];
    if (changes.class_id !== st.class_id) {
      if (state.marks.some(m => m.student_id === st.id && examMap().get(m.exam_id)?.class_id != null)) {
        toast("Cannot move a student with class-specific test history. Keep this enrollment and add a new enrollment in the new class.", "error");
        return false;
      }
      const target = classSubjects(changes.class_id);
      const taken = new Set(state.marks.filter(m => m.student_id === st.id).map(m => m.subject_id));
      state.subjects.filter(sj => taken.has(sj.id) && sj.class_id !== changes.class_id).forEach(sj => {
        const same = target.find(t => norm(t.name) === norm(sj.name)) ||
          target.find(t => (isBio(t) && isBio(sj)) || (isComputer(t) && isComputer(sj)));
        if (same) moves.push([sj.id, same.id]); else drop.push(sj);
      });
      if (drop.length) {
        const ids = drop.map(sj => sj.id);
        const n = state.marks.filter(m => m.student_id === st.id && ids.includes(m.subject_id)).length;
        if (!confirm(`${className(changes.class_id)} does not have: ${drop.map(sj => sj.name).join(", ")}.\n\n` +
          `If you move ${st.name}, ${n} saved mark${n === 1 ? "" : "s"} in ${drop.length === 1 ? "that subject" : "those subjects"} will be DELETED.\n\n` +
          `To keep them, press Cancel and add the subject to ${className(changes.class_id)} first.`)) return false;
      }
    }
    for (const [from, to] of moves) {
      const over = state.marks.find(m => m.student_id === st.id && m.subject_id === from &&
        Number(m.obtained) > maxOf(examMap().get(m.exam_id), to));
      if (over) {
        const ex = examMap().get(over.exam_id);
        toast(`Not moved. ${st.name} has ${fmt(over.obtained)} in ${subjMap().get(from).name} (${ex.name}), ` +
          `but the max in ${className(changes.class_id)} is ${fmt(maxOf(ex, to))}`, "error");
        return false;
      }
    }
    try {
      for (const [from, to] of moves) {
        await DB.update("marks", { student_id: st.id, subject_id: from }, { subject_id: to });
      }
      await DB.update("students", { id: st.id }, changes);
      if (drop.length) {
        await DB.removeWhere("marks", { student_id: st.id, subject_id: drop.map(sj => sj.id) });
      }
    } catch (e) {
      await loadAll();   // some steps may have been saved, so a retry must start from fresh data
      throw e;
    }
    return true;
  }

  /* ---- admin: exams ---- */
  function adminExams() {
    const ed = state.exams.find(e => e.id === ui.editExam);
    return `
    <div class="card">
      <div class="card-head"><h3>${ed ? `Edit Exam: ${esc(ed.name)}` : "Add Exam"}</h3>
        <span class="card-note">To give one subject a different max, use the “Out of” row in Marks Entry</span></div>
      <div class="card-body">
        ${ed?.subject_id?`<p class="card-note">Subject-specific test: ${esc(subjMap().get(ed.subject_id)?.name||"Assigned subject")}. Its class and subject cannot be changed here.</p>`:""}
        <form id="examForm" class="toolbar">
          <input type="hidden" name="edit_id" value="${ed ? ed.id : ""}">
          <div class="field"><label>Exam name</label>
            <input class="input" name="name" required placeholder="e.g. Quiz 2" maxlength="50" value="${ed ? esc(ed.name) : ""}"></div>
          <div class="field"><label>Max marks / subject</label>
            <input class="input" name="max_marks" type="number" min="1" max="500" step="0.5"
                   required placeholder="50" style="min-width:130px" value="${ed ? Number(ed.max_marks) : ""}"></div>
          <div class="field"><label>Date (optional)</label>
            <input class="input" name="exam_date" type="date" style="min-width:150px" value="${ed ? esc(ed.exam_date) : ""}"></div>
          ${state.examClassReady ? `<div class="field"><label>For</label>
            <select class="input" name="class_id" ${ed && ed.class_id == null ? "" : "required"} ${ed?.subject_id?"disabled":""}>
              <option value="" ${!ed || ed.class_id == null ? "selected" : ""} ${ed && ed.class_id == null ? "" : "disabled"}>${ed && ed.class_id == null ? "Legacy shared exam" : "Choose a class"}</option>
              ${state.classes.map(c => `<option value="${c.id}" ${ed && ed.class_id === c.id ? "selected" : ""}>${esc(c.name)} only</option>`).join("")}
            </select></div>` : ""}
          <button class="btn" type="submit" ${!state.examClassReady || !state.classes.length ? "disabled" : ""}>${ed ? "Save Changes" : "Add Exam"}</button>
          ${ed ? `<button class="btn btn-ghost" type="button" data-act="cancel-edit">Cancel</button>` : ""}
        </form>
        ${state.examClassReady ? "" : `<div class="card-note" style="margin-top:12px">To make an exam for one class only,
          first run the script in SETUP.md, section 6, in Supabase.</div>`}
      </div>
    </div>

    <div class="card">
      <div class="card-head"><h3>Exam Register</h3><span class="card-note">${state.exams.length} exams</span></div>
      <div class="table-wrap"><table class="table">
        <thead><tr><th>Exam</th><th>Class</th><th>Date</th><th class="num">Max</th>
          <th class="num">Entries</th><th class="num">Average</th><th></th></tr></thead>
        <tbody>
          ${state.exams.map(ex => {
            const ms = state.marks.filter(m => m.exam_id === ex.id);
            let o = 0;
            let mx = 0;
            ms.forEach(m => { o += Number(m.obtained); mx += maxOf(ex, m.subject_id); });
            const differs = state.subjects.some(sj => maxOf(ex, sj.id) !== Number(ex.max_marks));
            const avg = mx ? Math.round(1000 * o / mx) / 10 : null;
            return `<tr>
              <td class="strong">${esc(ex.name)}</td>
              <td>${ex.class_id == null ? `<span class="badge gray">Legacy shared</span>`
                : `<span class="badge blue">${esc(className(ex.class_id))}</span>${ex.subject_id?`<div class="card-note">${esc(subjMap().get(ex.subject_id)?.name||"Subject-specific")}</div>`:""}`}</td>
              <td>${esc(ex.exam_date || "—")}</td>
              <td class="num">${fmt(ex.max_marks)}${differs ? `<div style="font-size:11.5px;color:var(--muted)">some differ</div>` : ""}</td>
              <td class="num">${ms.length}</td>
              <td class="num">${avg != null ? `<span class="pct ${pctCls(avg)}">${avg}%</span>` : "—"}</td>
              <td style="text-align:right">
                <button class="btn-link" data-act="goto-entry" data-id="${ex.id}">Enter marks</button>
                <button class="btn-link" data-act="edit-exam" data-id="${ex.id}">Edit</button>
                <button class="btn-link danger" data-act="del-exam" data-id="${ex.id}"
                  onclick="return confirm('Delete ${esc(ex.name)} and all its marks?')">Delete</button>
              </td></tr>`;
          }).join("") || `<tr><td colspan="7" class="empty">No exams yet — add one above.</td></tr>`}
        </tbody></table></div>
    </div>`;
  }

  /* ---- admin: marks entry grid ---- */
  function adminMarks() {
    if (!state.exams.length || !state.classes.length) {
      return `<div class="card"><div class="empty">Add at least one class and one exam first
        (see the Classes &amp; Subjects and Exams tabs).</div></div>`;
    }
    if (!state.classes.some(c => c.id === ui.entryClass)) ui.entryClass = state.classes[0].id;
    const cid = ui.entryClass;
    const exams = examsFor(cid);
    const exam = exams.find(e => e.id === ui.entryExam) || exams[0];
    if (!exam) {
      return marksSelectsHTML(null, cid) + `<div class="card"><div class="empty">No exams for ${esc(className(cid))} yet.
        Add one in the Exams tab.</div></div>`;
    }
    ui.entryExam = exam.id;
    const slots = subjectSlots(cid,exam);
    const studs = classStudents(cid);
    const existing = new Map();
    state.marks.forEach(m => {
      if (m.exam_id === exam.id) existing.set(m.student_id + "|" + m.subject_id, m.obtained);
    });

    const quick = slots.length ? quickResultHTML(exam,cid) : "";
    if (!studs.length || !slots.length) {
      return marksSelectsHTML(exam, cid) + quick +
        `<div class="card"><div class="empty">${!studs.length
          ? "No students in this class — add them first."
          : "No subjects in this class — add them first."}</div></div>`;
    }

    const markOf = (s, sj) => {
      const v = existing.get(s.id + "|" + sj.id);
      return v === undefined ? "" : fmt(v);
    };
    const markInput = (s, subjId, value, label) =>
      `<input class="mark-input" type="number" min="0" max="${maxOf(exam, subjId)}" step="0.5"
        aria-label="${esc(label)} marks for ${esc(s.name)}"
        data-sid="${s.id}" data-subj="${subjId ?? ""}" value="${value}">`;

    const cellHTML = (s, slot) => {
      const assigned=enrollmentGroup(s),elective=slot.subjects.some(electiveKind);
      if(elective&&assigned){
        const sj=slot.subjects.find(x=>!electiveKind(x)||electiveKind(x)===assigned);
        if(!sj)return '<span class="card-note">Not applicable</span>';
        return `<div class="card-note">${esc(sj.name)}</div>`+markInput(s,sj.id,markOf(s,sj),sj.name);
      }
      if (slot.subjects.length === 1) {
        const sj = slot.subjects[0];
        if(elective&&historicalKinds(s).length>1)return '<span class="card-note">Assign group in Students</span>';
        return markInput(s, sj.id, markOf(s, sj), sj.name);
      }
      const chosen = studentElective(s.id, slot.subjects, exam.id);
      const chosenSubj = slot.subjects.find(sj => sj.id === chosen);
      const both = slot.subjects.every(sj => markOf(s, sj) !== "");
      if(historicalKinds(s).length>1)return `<span class="card-note">Assign group in Students; historical marks retained</span>`;
      return `<div class="elective-cell">
          <select class="elective-select" aria-label="${esc(slot.name)} for ${esc(s.name)}">
            ${chosenSubj ? "" : `<option value="">Choose…</option>`}
            ${slot.subjects.map(sj => `<option value="${sj.id}" ${sj === chosenSubj ? "selected" : ""}
              ${both ? `data-mark="${markOf(s, sj)}"` : ""}>${esc(sj.name)}</option>`).join("")}
          </select>
          ${markInput(s, chosen, chosenSubj ? markOf(s, chosenSubj) : "", slot.name)}
        </div>
        ${both ? `<div class="elective-note">Has both: ${slot.subjects.map(sj =>
          esc(sj.name) + " " + markOf(s, sj)).join(", ")}.<br>Existing history is retained.</div>` : ""}`;
    };

    const maxRow = () => `<tr class="max-row">
      <td></td><td class="strong">Out of</td>
      ${slots.map(slot => `<td class="center">${slot.subjects.map(sj => `<label>
        ${slot.subjects.length > 1 ? `<span>${esc(sj.name)}</span>` : ""}
        <input class="max-input" type="number" min="0.5" max="500" step="0.5" data-subj="${sj.id}"
          aria-label="Max marks for ${esc(sj.name)}" placeholder="${Number(exam.max_marks)}"
          value="${maxOf(exam, sj.id)}"></label>`).join("")}</td>`).join("")}
      <td></td><td></td></tr>`;

    return marksSelectsHTML(exam, cid) + `
    <div class="card">
      <div class="card-head"><h3>${esc(exam.name)} — ${esc(className(cid))}</h3>
        <span class="card-note">${state.subjectMaxReady ? "Change “Out of” if a subject has different max marks" : `Max ${fmt(exam.max_marks)} per subject`} · ${studs.length} students · leave empty to clear</span></div>
      <form id="marksForm">
        <input type="hidden" name="exam_id" value="${exam.id}">
        <input type="hidden" name="class_id" value="${cid}">
        <div class="table-wrap">
          <table class="table entry-table">
            <thead><tr><th>Roll</th><th>Student</th>
              ${slots.map(slot => `<th>${esc(slot.name)}</th>`).join("")}
              <th>Total</th><th>%</th></tr></thead>
            <tbody>
              ${state.subjectMaxReady ? maxRow() : ""}
              ${studs.map(s => `<tr data-row>
                <td class="strong" style="white-space:nowrap">${esc(s.roll_no)}</td>
                <td style="white-space:nowrap">${esc(s.name)}<div class="card-note">${esc(groupLabel(enrollmentGroup(s)))}</div></td>
                ${slots.map(slot => `<td class="center">${cellHTML(s, slot)}</td>`).join("")}
                <td class="row-total" data-total>—</td>
                <td class="row-total" data-pct style="color:var(--muted)">—</td>
              </tr>`).join("")}
            </tbody>
          </table>
        </div>
        <div class="save-bar">
          <span class="note">Published subject tests count only for eligible students; blank marks count as zero. Other-group historical scores are preserved but not counted.${state.subjectMaxReady ? "" :
            " To set different max marks per subject, first run the script in SETUP.md, section 5, in Supabase."}</span>
          <button class="btn gold" type="submit">Save All Marks</button>
        </div>
      </form>
    </div>` + quick;
  }

  function quickResultHTML(exam,cid) {
    return `<div class="card"><div class="card-head"><h3>Add a single result / new student</h3><span class="card-note">Save grid edits first. Matching is within this class only.</span></div>
      <div class="card-body"><form id="quickResultForm" class="toolbar">
        <input type="hidden" name="exam_id" value="${exam.id}"><input type="hidden" name="class_id" value="${cid}">
        <div class="field"><label>Student name</label><input class="input" name="name" required placeholder="Existing or new student"></div>
        <div class="field"><label>Roll number (if known)</label><input class="input" name="roll_no" placeholder="Optional"></div>
        <div class="field"><label>Subject</label><select class="input" name="subject_id">${examSubjects(exam,cid).map(sj => `<option value="${sj.id}">${esc(sj.name)} (out of ${fmt(maxOf(exam,sj.id))})</option>`).join("")}</select></div>
        <div class="field"><label>Group (new / unassigned student)</label><select class="input" name="elective_group">${groupOptions(null,"Auto from elective subject")}</select></div>
        <div class="field"><label>Obtained marks</label><input class="input" name="obtained" type="number" min="0" step="0.5" required></div>
        <button class="btn gold" type="submit">Save result</button>
      </form></div></div>`;
  }

  function marksSelectsHTML(exam, cid) {
    return `<div class="card"><div class="card-body">
      <div class="toolbar">
        <div class="field"><label>Class</label>
          <select class="input" data-change="entry-class">
            ${state.classes.map(c => `<option value="${c.id}" ${c.id === cid ? "selected" : ""}>${esc(c.name)}</option>`).join("")}
          </select></div>
        <div class="field"><label>Exam</label>
          <select class="input" data-change="entry-exam">${examOptions(examsFor(cid), exam && exam.id)}</select></div>
      </div>
    </div></div>`;
  }

  function wireMarksGrid() {
    const form = $("#marksForm");
    if (!form) return;
    const exam = state.exams.find(e => e.id === Number(form.elements.exam_id.value));
    const rows = $$("tr[data-row]", form);

    function recalc(row) {
      let total = 0, maxT = 0, filled = false;
      $$(".mark-input", row).forEach(inp => {
        const v = parseFloat(inp.value);
        if (!isNaN(v)) { total += v; maxT += Number(inp.max); filled = true; }   // same rule as the saved results
      });
      const t = row.querySelector("[data-total]");
      const p = row.querySelector("[data-pct]");
      if (!filled) { t.textContent = "—"; p.textContent = "—"; p.style.color = "var(--muted)"; return; }
      const pct = maxT ? Math.round(total / maxT * 1000) / 10 : 0;
      t.textContent = fmt(total) + "/" + fmt(maxT);
      p.textContent = pct + "%";
      p.style.color = pct >= 50 ? "var(--green)" : "var(--red)";
    }

    function flagRange(inp) {
      const v = parseFloat(inp.value);
      inp.style.borderColor = (!isNaN(v) && (v < 0 || v > Number(inp.max))) ? "var(--red)" : "";
    }

    /* Max now typed in the "Out of" row; empty = the exam's max */
    function typedMax(subjId) {
      const inp = form.querySelector(`.max-input[data-subj="${subjId}"]`);
      return (inp && Number(inp.value)) || Number(exam.max_marks);
    }

    /* Before Biology / Computer is chosen, allow the higher of the two */
    function syncMax(inp) {
      const ids = inp.dataset.subj ? [inp.dataset.subj]
        : $$("option", inp.parentElement).map(o => o.value).filter(Boolean);
      inp.max = Math.max(...ids.map(typedMax));
      flagRange(inp);
    }

    $$(".max-input", form).forEach(mi => {
      mi.addEventListener("input", () => {
        rows.forEach(row => { $$(".mark-input", row).forEach(syncMax); recalc(row); });
      });
    });

    rows.forEach(row => {
      $$(".mark-input", row).forEach(inp => {
        syncMax(inp);
        inp.addEventListener("input", () => { flagRange(inp); recalc(row); });
      });
      $$(".elective-select", row).forEach(sel => {
        sel.addEventListener("change", () => {
          const inp = sel.parentElement.querySelector(".mark-input");
          inp.dataset.subj = sel.value;
          sel.style.borderColor = "";
          const saved = sel.selectedOptions[0].dataset.mark;
          if (saved !== undefined) inp.value = saved;
          syncMax(inp);
          recalc(row);
        });
      });
      recalc(row);
    });
  }

  async function saveMarks(form) {
    const examId = Number(form.elements.exam_id.value);
    const cid = Number(form.elements.class_id.value);
    const exam = examsFor(cid).find(e => e.id === examId);
    if (!exam) { toast("This test does not belong to this class.", "error"); return; }
    const rows = [];
    const errors = [];

    // Max marks per subject: only values that differ from the exam's are stored
    const maxes = new Map(), setMax = [], clearMax = [];
    $$(".max-input", form).forEach(inp => {
      const subjId = Number(inp.dataset.subj);
      const v = inp.value.trim() === "" ? Number(exam.max_marks) : Number(inp.value);
      if (!(v > 0)) errors.push(`${subjMap().get(subjId).name} max ${inp.value}`);
      maxes.set(subjId, v);
      if (v === maxOf(exam, subjId)) return;
      if (v === Number(exam.max_marks)) clearMax.push(subjId);
      else setMax.push({ exam_id: examId, subject_id: subjId, max_marks: v });
    });
    const noGroup = [];

    $$(".mark-input", form).forEach(inp => {
      const raw = inp.value.trim();
      if (raw === "") return;
      if (!inp.dataset.subj) { noGroup.push(inp); return; }
      const v = Number(raw);
      const subjId = Number(inp.dataset.subj);
      if(!groupAllowed(stuMap().get(Number(inp.dataset.sid)),subjMap().get(subjId))){errors.push("Wrong elective group");return;}
      const max = maxes.get(subjId) ?? maxOf(exam, subjId);
      if (isNaN(v) || v < 0 || v > max) {
        errors.push(`${subjMap().get(subjId).name} ${raw} (max ${fmt(max)})`);
        return;
      }
      rows.push({
        student_id: Number(inp.dataset.sid),
        exam_id: examId,
        subject_id: Number(inp.dataset.subj),
        obtained: v
      });
    });

    if (errors.length) {
      toast("Invalid marks: " + errors.slice(0, 3).join(", ") + (errors.length > 3 ? "…" : ""), "error");
      return;
    }

    if (noGroup.length) {
      const sel = inp => inp.parentElement.querySelector(".elective-select");
      noGroup.forEach(inp => { sel(inp).style.borderColor = "var(--red)"; });
      sel(noGroup[0]).focus();
      const names = noGroup.map(inp => stuMap().get(Number(inp.dataset.sid)).name);
      toast(`Not saved. Choose ${electivePair(cid).map(sj => sj.name).join(" or ")} for: ` +
        names.slice(0, 3).join(", ") + (names.length > 3 ? ` and ${names.length - 3} more` : ""), "error");
      return;
    }

    const studentIds = classStudents(cid).map(s => s.id);
    const editableCells=new Set($$(".mark-input",form).filter(inp=>inp.dataset.subj).map(inp=>inp.dataset.sid+"|"+inp.dataset.subj));
    try {
      if (setMax.length) await DB.upsert("exam_subject_max", setMax, "exam_id,subject_id");
      if (clearMax.length) await DB.removeWhere("exam_subject_max", { exam_id: examId, subject_id: clearMax });
      await DB.replaceMarks(examId, studentIds, rows,editableCells);
      await loadAll();
      toast(`Saved ${rows.length} marks for ${exam.name}`, "success");
      route();
    } catch (e) {
      toast("Save failed: " + e.message, "error");
    }
  }

  /* ---- admin: Excel / CSV import ---- */
  function adminImport() {
    const mode = ui.importMode;
    const p = ui.preview;

    if (!state.classes.some(c => c.id === ui.impClass)) ui.impClass = state.classes.length ? state.classes[0].id : "";
    const classOpts = state.classes.map(c =>
      `<option value="${c.id}" ${c.id === ui.impClass ? "selected" : ""}>${esc(c.name)}</option>`).join("");

    return `
    <div class="tabs" style="margin-bottom:14px">
      <button class="tab ${mode === "marks" ? "active" : ""}" data-act="imode" data-v="marks">📊 Marks sheet</button>
      <button class="tab ${mode === "roster" ? "active" : ""}" data-act="imode" data-v="roster">👥 Student roster</button>
    </div>

    <div class="card">
      <div class="card-head">
        <h3>${mode === "marks" ? "Import Marks from Excel / CSV" : "Import Student Roster from Excel / CSV"}</h3>
        <button class="btn btn-ghost btn-sm" data-act="template">⬇ Download template</button>
      </div>
      <div class="card-body">
        <div class="toolbar" style="margin-bottom:14px">
          <div class="field"><label>Class</label>
            <select class="input" id="impClass">${classOpts || `<option value="">Add a class first</option>`}</select></div>
          ${mode === "marks" ? `<div class="field"><label>Exam</label>
            <select class="input" id="impExam">${examOptions(examsFor(ui.impClass), ui.impExam)}</select></div>
            <div class="field"><label>Subject for generic Marks column</label>
              <select id="impSubject" class="input"><option value="">Match subject headers automatically</option>${examSubjects(examMap().get(ui.impExam),ui.impClass).map(sj => `<option value="${sj.id}" ${ui.impSubject === sj.id ? "selected" : ""}>${esc(sj.name)}</option>`).join("")}</select></div>` : ""}
        </div>

        <div class="drop-zone" id="dropZone">
          <div style="font-size:26px;margin-bottom:6px">📄</div>
          <div><strong>Drop your file here</strong> or
            <label style="color:var(--blue);font-weight:700;cursor:pointer">
              browse…<input type="file" id="fileInput" accept=".xlsx,.xls,.csv" hidden></label></div>
          <div class="dz-note">
            ${mode === "marks"
              ? "Columns: <strong>Roll No (optional), Name, subject column(s)</strong> or a generic Marks / Obtained Marks column with the subject chosen above. Unique names can match enrolled students; new students are added."
              : "Columns: <strong>Roll No, Name, Group (optional: Biology or Computer Science)</strong>. One row per student. Existing rolls are updated."}
            &nbsp;·&nbsp; .xlsx, .xls or .csv
          </div>
        </div>
      </div>
    </div>

    <div id="previewBox">${p ? previewHTML(p) : ""}</div>`;
  }

  function previewHTML(p) {
    if (p.kind === "error") {
      return `<div class="card"><div class="card-body">
        <div class="preview-note err">❌ ${esc(p.message)}</div>
        <button class="btn btn-ghost" data-act="cancel-import">Try another file</button>
      </div></div>`;
    }

    const sample = p.rows.slice(0, 25);
    return `
    <div class="card">
      <div class="card-head"><h3>Preview — ${p.rows.length} row${p.rows.length > 1 ? "s" : ""} found</h3>
        <span class="card-note">${esc(p.fileName)}</span></div>
      <div class="card-body">
        ${p.notes.length ? `<div class="preview-note">${p.notes.map(esc).join("<br>")}</div>` : ""}
        ${p.errors.length ? `<div class="preview-note err">Correct these issues in the file and upload it again before importing.<br>${p.errors.slice(0, 6).map(esc).join("<br>")}${p.errors.length > 6 ? `<br>…and ${p.errors.length - 6} more` : ""}</div>` : ""}
      </div>
      <div class="table-wrap"><table class="table">
        <thead><tr><th>Roll No</th><th>Name</th><th>Group</th>
          ${p.subjectNames.map(n => `<th class="num">${esc(n)}</th>`).join("")}
          <th>Status</th></tr></thead>
        <tbody>
          ${sample.map(r => `<tr>
            <td class="strong">${esc(r.roll)}</td>
            <td>${esc(r.name || "—")}</td><td>${esc(groupLabel(r.elective_group))}</td>
            ${p.subjectNames.map((n, i) => {
              const sid = p.subjectIds[i];
              const v = r.cells[sid];
              return `<td class="num">${v === undefined ? `<span style="color:#c2cbd8">—</span>` : fmt(v)}</td>`;
            }).join("")}
            <td>${r.isNew
              ? `<span class="badge gold">new student</span>`
              : r.issue
                ? `<span class="badge grade-f">${esc(r.issue)}</span>`
                : `<span class="badge green">ok</span>`}</td>
          </tr>`).join("")}
        </tbody>
      </table></div>
      <div class="save-bar">
        <span class="note">${p.newStudents} new student${p.newStudents === 1 ? "" : "s"} ·
          ${p.validCells} mark${p.validCells === 1 ? "" : "s"} to import${p.skipped ? ` · ${p.skipped} skipped` : ""}</span>
        <div style="display:flex;gap:9px">
          <button class="btn btn-ghost" data-act="cancel-import">Cancel</button>
          <button class="btn gold" data-act="confirm-import"
            ${(!p.rows.length || p.errors.length || (p.importKind === "marks" && !p.validCells && !p.newStudents)) ? "disabled" : ""}>
            Import ${p.importKind === "marks" ? p.validCells + " marks" : p.rows.length + " students"}</button>
        </div>
      </div>
    </div>`;
  }

  /* ---- CSV helpers ---- */
  function detectDelim(line) {
    const c = (line.match(/,/g) || []).length;
    const s = (line.match(/;/g) || []).length;
    const t = (line.match(/\t/g) || []).length;
    if (t > c && t > s) return "\t";
    return s > c ? ";" : ",";
  }

  function parseCSV(text) {
    text = text.replace(/^\uFEFF/, "");
    const delim = detectDelim(text.split(/\r?\n/)[0] || "");
    const rows = [];
    let row = [], cell = "", inQ = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQ) {
        if (ch === '"') {
          if (text[i + 1] === '"') { cell += '"'; i++; }
          else inQ = false;
        } else cell += ch;
      } else if (ch === '"') inQ = true;
      else if (ch === delim) { row.push(cell); cell = ""; }
      else if (ch === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
      else if (ch === "\r") { /* skip */ }
      else cell += ch;
    }
    if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
    return rows.filter(r => r.some(c => String(c).trim() !== ""));
  }

  function csvEscape(v) {
    const s = String(v ?? "");
    return /[",;\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  function downloadCSV(fileName, rows) {
    const csv = rows.map(r => r.map(csvEscape).join(",")).join("\r\n");
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  function loadSheetJS() {
    if (window.XLSX) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = "https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js";
      s.onload = resolve;
      s.onerror = () => reject(new Error("Could not load the Excel parser (offline?). " +
        "Please export your sheet as .csv and upload that instead."));
      document.head.appendChild(s);
      setTimeout(() => reject(new Error("Excel parser load timed out — please use .csv")), 12000);
    });
  }

  async function readFile(file) {
    const name = file.name.toLowerCase();
    if (name.endsWith(".csv")) {
      return parseCSV(await file.text());
    }
    await loadSheetJS();
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: "array" });
    const sheet = wb.Sheets[wb.SheetNames[0]];
    return XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true, defval: "" });
  }

  const norm = v => String(v ?? "").trim().toLowerCase().replace(/[._-]+/g, " ").replace(/\s+/g, " ");
  const ROLL_HEADERS = ["roll no", "roll number", "roll", "rollno", "student roll", "roll #"];
  const NAME_HEADERS = ["name", "student name", "student", "full name"];

  function nameKey(v) { return String(v ?? "").trim().toLowerCase().replace(/\s+/g, " "); }
  function resolveStudent(cid, roll, name, reserved = new Set()) {
    const students = classStudents(cid);
    const rkey = nameKey(roll), nkey = nameKey(name);
    const byRoll = rkey ? students.filter(st => nameKey(st.roll_no) === rkey) : [];
    const byName = nkey ? students.filter(st => nameKey(st.name) === nkey) : [];
    if (byRoll.length > 1) throw new Error("ambiguous roll number");
    if (byRoll.length) {
      if (nkey && nameKey(byRoll[0].name) !== nkey) throw new Error("roll number belongs to a different name; correct the sheet or student roster");
      return { student: byRoll[0], roll: byRoll[0].roll_no, name: byRoll[0].name };
    }
    if (byName.length > 1) throw new Error("multiple students have this name; provide the correct existing roll number");
    if (byName.length === 1) {
      if (rkey && nameKey(byName[0].roll_no) !== rkey) throw new Error("name already enrolled with another roll; use the existing roll or leave it blank");
      return { student: byName[0], roll: byName[0].roll_no, name: byName[0].name };
    }
    if (!nkey) throw new Error("new student requires a name");
    if (!roll) {
      let seq = 1;
      const used = new Set([...students.map(st => nameKey(st.roll_no)), ...reserved]);
      while (used.has(nameKey("AUTO-" + seq))) seq++;
      roll = "AUTO-" + seq;
    }
    return { student: null, roll, name };
  }

  function buildImportPreview(file, rows) {
    const kind = ui.importMode;
    const cid = Number($("#impClass").value);
    const cls = state.classes.find(c => c.id === cid);
    if (!cls) return { kind: "error", message: "Select a class first." };

    const exam = kind === "marks"
      ? examsFor(cid).find(e => e.id === Number(($("#impExam") || {}).value))
      : null;
    if (kind === "marks" && !exam) return { kind: "error", message: "Select an exam first." };
    const subjects=examSubjects(exam,cid);

    if (!rows.length) return { kind: "error", message: "The file appears to be empty." };
    if (rows.length < 2) return { kind: "error", message: "No data rows found (header row required)." };

    const header = rows[0].map(h => norm(h));
    let rollIdx = header.findIndex(h => ROLL_HEADERS.includes(h));
    if (rollIdx === -1) rollIdx = header.findIndex(h => h.includes("roll"));
    const groupIdx=header.findIndex(h=>["group","elective","elective group","subject group","stream"].includes(h));
    let nameIdx = header.findIndex(h => NAME_HEADERS.includes(h));
    if (nameIdx === -1) nameIdx = header.findIndex(h => h.includes("name"));

    if (rollIdx === -1 && nameIdx === -1) {
      return { kind: "error", message: 'Could not find a "Roll No" or "Name" column in the header row.' };
    }

    // map subject columns
    const subjectIds = [], subjectNames = [], colToSubj = [];
    const unknownCols = [], duplicateCols = [];
    header.forEach((h, i) => {
      if (i === rollIdx || i === nameIdx || i===groupIdx || !h) return;
      const generic = /^(?:marks|obtained marks|marks obtained|obtained|score|mcqs? marks|marks scored|total marks obtained)(?:\s*\(?\s*(?:out of |\/)?\d+(?:[. ]\d+)?\)?)?$/.test(h);
      const match = subjects.find(sj => norm(sj.name) === h) ||
        (generic && (subjects.find(sj => sj.id === Number(($("#impSubject") || {}).value)) || (exam?.subject_id && subjects[0])));
      if (match) {
        if (subjectIds.includes(match.id)) { duplicateCols.push(match.name); return; }
        subjectIds.push(match.id); subjectNames.push(match.name); colToSubj[i] = match.id;
      } else if (kind === "marks") unknownCols.push(rows[0][i]);
    });

    if (kind === "marks" && duplicateCols.length) return {kind:"error",message:"More than one column matches: " + duplicateCols.join(", ") + ". Keep only one marks column per subject."};
    if (kind === "marks" && !subjectIds.length) {
      return {
        kind: "error",
        message: "No subject columns matched. This class has: " +
          subjects.map(s => s.name).join(", ") + ". Column headers must match exactly."
      };
    }

    const notes = [];
    if (exam && subjects.some(sj => maxOf(exam, sj.id) !== Number(exam.max_marks))) {
      notes.push("Max marks: " + subjects.map(sj => `${sj.name} ${fmt(maxOf(exam, sj.id))}`).join(", "));
    }
    if (unknownCols.length) notes.push("Ignored unknown columns: " + unknownCols.join(", "));
    if (kind === "marks" && subjects.length > subjectIds.length) {
      const missing = subjects.filter(s => !subjectIds.includes(s.id)).map(s => s.name);
      notes.push("Subjects not in file (existing marks kept): " + missing.join(", "));
    }

    const reserved = new Set(rows.slice(1).map(r => nameKey(r[rollIdx])).filter(Boolean));
    const usedRolls = new Set(), usedNames = new Set();
    const pair = electivePair(cid);
    const out = [];
    const errors = [];
    let newStudents = 0, validCells = 0, skipped = 0;

    rows.slice(1).forEach((r, ri) => {
      let roll = String(r[rollIdx] ?? "").trim();
      let name = nameIdx >= 0 ? String(r[nameIdx] ?? "").trim() : "";
      if (!roll && !name) return;

      let st, issue = "";
      try {
        const rosterStudent = kind === "roster" && roll && classStudents(cid).find(st => nameKey(st.roll_no) === nameKey(roll));
        const match = rosterStudent && name ? {student:rosterStudent,roll:rosterStudent.roll_no,name} : resolveStudent(cid,roll,name,reserved);
        st = match.student; roll = match.roll; name = match.name;
        if (usedRolls.has(nameKey(roll)) || (!st && usedNames.has(nameKey(name)))) throw new Error("duplicate student row");
        usedRolls.add(nameKey(roll)); usedNames.add(nameKey(name)); reserved.add(nameKey(roll));
      } catch (e) {
        errors.push(`Row ${ri + 2}: ${e.message}`); skipped++; return;
      }
      const isNew = !st;
      if (isNew) newStudents++;
      const stored=enrollmentGroup(st);
      const rawGroup=groupIdx<0?"":String(r[groupIdx]??"").trim();
      const requested=rawGroup?electiveKind({name:rawGroup}):null;
      if(rawGroup&&!requested&&!/^unassigned$/i.test(rawGroup)){errors.push(`Row ${ri+2}: Group must be Biology or Computer Science.`);skipped++;}
      if(stored&&requested&&stored!==requested){errors.push(`Row ${ri+2}: Existing group is ${groupLabel(stored)}. Change it explicitly in Students first.`);skipped++;}
      let group=stored||requested;

      const cells = {};
      if (kind === "marks" && !issue) {
        colToSubj.forEach((subjId, ci) => {
          const raw = r[ci];
          if (raw === undefined || raw === null || String(raw).trim() === "") return;
          const rawText = String(raw).trim();
          const v = /^(absent|a|ab)$/i.test(rawText) ? 0 : (/^\d+(?:\.\d+)?$/.test(rawText) ? Number(rawText) : NaN);
          if (!Number.isFinite(v)) { errors.push(`Row ${ri + 2}: “${raw}” is not a number`); skipped++; return; }
          const max = maxOf(exam, subjId);
          if (v < 0 || v > max) {
            errors.push(`Row ${ri + 2}: ${v} out of range 0–${max}`); skipped++; return;
          }
          cells[subjId] = v; validCells++;
        });

        const given=[...new Set(Object.keys(cells).map(id=>electiveKind(subjMap().get(Number(id)))).filter(Boolean))];
        if(given.length>1||given[0]&&group&&given[0]!==group||(!group&&st&&given.length&&historicalKinds(st).length>1)){
          errors.push(`Row ${ri+2}: Biology / Computer marks conflict with this student's elective group. Assign or correct the group in Students first.`);skipped++;
        }else if(given.length===1)group=group||given[0];

      }

      if (roll && !isNew && !name && kind === "roster") issue = "no name";

      out.push({ roll: roll || "—", name, isNew, issue, cells,elective_group:group||null });
    });

    if (!out.length) return { kind: "error", message: errors.length ? errors.join("; ") : "No student rows found in the file." };

    return {
      kind: "preview", importKind: kind, fileName: file.name,
      classId: cid, examId: exam ? exam.id : null,
      subjectIds, subjectNames, rows: out, notes, errors,
      newStudents, validCells, skipped
    };
  }

  async function confirmImport() {
    const p = ui.preview;
    if (!p || p.kind !== "preview" || p.errors.length) return;
    if (p.importKind === "marks" && !examsFor(p.classId).some(ex => ex.id === p.examId)) {
      toast("This test does not belong to the selected class.", "error"); return;
    }
    try {
      // 1) create / update students
      // for marks import, only rows flagged new get created (they need a name)
      const toUpsert = p.importKind === "roster"
        ? p.rows.filter(r => r.roll !== "—").map(r => ({ class_id: p.classId, roll_no: r.roll, name: r.name || r.roll,elective_group:r.elective_group }))
        : p.rows.filter(r => r.isNew && r.roll !== "—" && r.name)
            .map(r => ({ class_id: p.classId, roll_no: r.roll, name: r.name,elective_group:r.elective_group }));

      if (toUpsert.length) {
        if (p.importKind === "roster") await DB.upsert("students", toUpsert, "class_id,roll_no");
        else await DB.insert("students", toUpsert);
        await loadAll();
      }

      // An explicit group column may assign an existing, unassigned student.
      if(p.importKind==="marks"){
        for(const row of p.rows.filter(r=>!r.isNew&&r.elective_group)){
          const st=classStudents(p.classId).find(s=>nameKey(s.roll_no)===nameKey(row.roll));
          if(st&&!enrollmentGroup(st))await DB.update("students",{id:st.id},{elective_group:row.elective_group});
        }
      }
      // 2) import marks
      let markCount = 0;
      if (p.importKind === "marks") {
        const byRoll = new Map(classStudents(p.classId).map(s => [nameKey(s.roll_no), s]));
        const markRows = [];
        p.rows.forEach(r => {
          const st = byRoll.get(nameKey(r.roll));
          if (!st) return;
          Object.entries(r.cells).forEach(([subjId, v]) => {
            markRows.push({
              student_id: st.id, exam_id: p.examId,
              subject_id: Number(subjId), obtained: v
            });
          });
        });
        if (markRows.length) {
          await DB.upsert("marks", markRows, "student_id,exam_id,subject_id");
          markCount = markRows.length;
        }
      }

      await loadAll();
      ui.preview = null;
      toast(p.importKind === "marks"
        ? `Imported ${markCount} marks${toUpsert.length ? ` + ${toUpsert.length} new students` : ""}`
        : `Imported ${toUpsert.length} students`, "success");
      route();
    } catch (e) {
      if (authFail(e)) return;
      toast("Import failed: " + e.message, "error");
    }
  }

  function downloadTemplate() {
    const cid = Number(($("#impClass") || {}).value);
    const cls = state.classes.find(c => c.id === cid);
    if (!cls) { toast("Select a class first", "error"); return; }

    if (ui.importMode === "roster") {
      downloadCSV(`roster_${cls.name.replace(/\s+/g, "_")}.csv`, [
        ["Roll No", "Name","Group"],
        ...classStudents(cid).map(s => [s.roll_no, s.name,groupLabel(enrollmentGroup(s))])
      ]);
      return;
    }

    const exam = examsFor(cid).find(e => e.id === Number(($("#impExam") || {}).value));
    if (!exam) { toast("Select an exam first", "error"); return; }
    const subjects = examSubjects(exam,cid);
    const existing = new Map();
    state.marks.forEach(m => {
      if (m.exam_id === exam.id) existing.set(m.student_id + "|" + m.subject_id, m.obtained);
    });

    downloadCSV(`marks_${cls.name.replace(/\s+/g, "_")}_${exam.name.replace(/\s+/g, "_")}.csv`, [
      ["Roll No", "Name", "Group", ...subjects.map(s => s.name)],
      ...classStudents(cid).map(s => [
        s.roll_no, s.name,groupLabel(enrollmentGroup(s)),
        ...subjects.map(sub => {
          const v = existing.get(s.id + "|" + sub.id);
          return !groupAllowed(s,sub)||v === undefined ? "" : fmt(v);
        })
      ])
    ]);
  }

  /* ================= router ================= */
  function route() {
    const hash = (location.hash || "#/home").replace(/^#\/?/, "");
    const page = (hash.split("/")[0] || "home").split("?")[0];
    $$(".nav a").forEach(a => a.classList.toggle("active", a.dataset.route === page));
    $("#mainNav").classList.remove("open");

    const view = $("#view");
    if (!state.ready) return;
    if(DB.mode==="cloud"&&!Auth.isSignedIn()&&state.staffRole!=="visitor"){clearPrivateState();void refresh().catch(()=>{});}

    if (page === "results") {
      view.innerHTML = pageResults();
      wireResults();
    } else if (page === "leaderboard") {
      view.innerHTML = pageLeaderboard();
    } else if (page === "answers") {
      view.innerHTML=pageAnswerKeys();
    } else if (page === "notes") {
      view.innerHTML=Notes.publicPage();
    } else if (page === "admin") {
      if (!Auth.isSignedIn()) {
        view.innerHTML = loginPage();
      } else if(state.answerKeyEditor) {
        view.innerHTML = pageAdmin();
        wireMarksGrid();
      } else if(state.staffRole==="teacher") {
        view.innerHTML = Staff.teacherPage();
      } else if(state.staffRole==="family"){view.innerHTML=Family.blockedPage(true);}
      else {view.innerHTML=Staff.blockedPage();}
    } else {
      view.innerHTML = pageHome();
      if(DB.mode!=="cloud"||state.answerKeyEditor)wireHome();
    }
    window.scrollTo({ top: 0 });
  }

  function clearPrivateState(){
    ui.studentId=null;ui.detailExam="";ui.search="";ui.keyDraft=null;ui.preview=null;ui.editStudent=null;
    state.students=[];state.marks=[];state.parentContacts=[];state.answerKeys=state.answerKeys.filter(k=>k.published);state.answerKeyEditor=false;
    state.staffRole="visitor";state.teacherProfile=null;state.teacherProfiles=[];state.teacherAssignments=[];state.teacherRoster=[];
    state.familyProfile=null;state.familyProfiles=[];state.familyStudents=[];state.portalSnapshot=null;
    Notes.signOut();Staff.reset();Family.reset();
  }
  async function refresh() {
    await loadAll();
    route();
  }

  /* ================= events ================= */
  document.addEventListener("click", async (ev) => {
    const toggle = ev.target.closest("#navToggle");
    if (toggle) { $("#mainNav").classList.toggle("open"); return; }

    const el = ev.target.closest("[data-act]");
    if (!el) {if(ev.target.closest(".nav a")&&ui.keyDraft&&$("#answerKeyForm"))collectKeyRows();return;}
    const act = el.dataset.act;
    const id = Number(el.dataset.id);
    const v = el.dataset.v;

    if (act === "result-pdf") { openResultReport(id); return; }
    if (act === "weekly-report") { openWeeklyReport(id); return; }
    if (act === "view-answer-key") {
      const cid=Number(el.dataset.class);
      if(examsFor(cid).some(e=>e.id===id)){ui.answerClass=cid;ui.answerExam=id;location.hash="#/answers";route();}
      return;
    }
    if(act==="answer-file"){await openAnswerFile(Number(el.dataset.class),id,el.dataset.mode==="preview");return;}
    if(act==="key-template" && state.answerKeyEditor){
      downloadCSV("Answer_Key_Template.csv",[["Number","Type","Question","Marks","Answer","Explanation"],["1","MCQ","Example question","0.5","B. Example correct option","Explain why correct and the common mistake"],["1","Short","Example short question","2","Model response","Key marking points"],["1","Long","Example long question","5","Model response","Explain marking points and mistakes"]]);return;
    }
    if(act==="key-clear-file"&&state.answerKeyEditor&&ui.keyDraft){collectKeyRows();ui.keyDraft.file=null;ui.keyDraft.dirty=true;route();return;}
    if((act==="key-add"||act==="key-remove-row")&&state.answerKeyEditor&&ui.keyDraft){
      collectKeyRows();
      if(act==="key-add"&&answerKeyTypes.some(([type])=>type===v)){
        const n=ui.keyDraft.items.filter(q=>q.type===v).length+1;
        ui.keyDraft.items.push({number:String(n),type:v,question:"",marks:"",answer:"",explanation:""});
      }else if(act==="key-remove-row")ui.keyDraft.items.splice(id,1);
      ui.keyDraft.dirty=true;route();return;
    }
    if (act === "progress-test") {
      const student = stuMap().get(ui.studentId);
      if (student && examsFor(student.class_id).some(ex=>ex.id===id)) ui.detailExam=id;
      route(); return;
    }
    if (act === "analytics-test" && state.answerKeyEditor) {
      if (examsFor(ui.analyticsClass).some(ex=>ex.id===id)) ui.analyticsExam=id;
      route(); return;
    }
    if (act === "open-student") {
      ev.preventDefault();if(!canViewStudent(id))return;
      ui.studentId = id;
      const student = stuMap().get(id);
      ui.detailExam = student && examsFor(student.class_id).some(ex => ex.id === Number(el.dataset.exam)) ? Number(el.dataset.exam) : "";
      if (location.hash.includes("leaderboard") && ui.lbClass && student) {
        ui.classFilter = student.class_id; ui.resultExam = ui.detailExam; ui.search = "";
      }
      location.hash = "#/results";
      route();
      return;
    }
    if (act === "close-student") {
      ev.preventDefault();
      ui.studentId = null;
      updateListKeepShell();
      return;
    }
    if (act === "rf") { const cid = v === "" ? "" : Number(v); if (ui.classFilter !== cid) ui.resultExam = ""; ui.classFilter = cid; ui.search = ""; route(); return; }
    if (act === "lb") { const cid = v === "" ? "" : Number(v); if (ui.lbClass !== cid) ui.lbExam = ""; ui.lbClass = cid; route(); return; }
    if (["tab","student-register-clear","edit-student","edit-exam","cancel-edit","imode","template","cancel-import","confirm-import","goto-entry","pick-class","del-class","del-subj","del-student","del-exam"].includes(act)&&!state.answerKeyEditor)return;
    if(act==="student-register-clear"){
      ui.studentSearch="";ui.studentClassFilter="";ui.studentGroupFilter="";
      const search=$("#adminStudentSearch"),cls=$("#studentClassFilter"),group=$("#studentGroupFilter");
      if(search)search.value="";if(cls)cls.value="";if(group)group.value="";
      updateStudentRegister();return;
    }
    if (act === "tab") { if(ui.adminTab==="keys"&&ui.keyDraft)collectKeyRows(); ui.adminTab = v; ui.preview = null; ui.editStudent = ui.editExam = null; route(); return; }
    if (act === "edit-student") {
      ui.editStudent = id; ui.adminTab = "students";
      location.hash = "#/admin";
      route();
      return;
    }
    if (act === "edit-exam") { ui.editExam = id; route(); return; }
    if (act === "cancel-edit") { ui.editStudent = ui.editExam = null; route(); return; }
    if (act === "imode") { ui.importMode = v; ui.preview = null; route(); return; }
    if (act === "template") { downloadTemplate(); return; }
    if (act === "cancel-import") { ui.preview = null; route(); return; }
    if (act === "confirm-import") { await confirmImport(); return; }
    if (act === "goto-entry") {
      const ex = examMap().get(id);
      if (ex && ex.class_id != null) ui.entryClass = ex.class_id;
      ui.entryExam = id; ui.adminTab = "marks"; route(); return;
    }
    if (act === "pick-class") { ui.adminTab = "org"; route(); return; }
    if (act === "signout") {
      clearPrivateState();route();
      await Auth.signOut();
      try{await refresh();}catch(e){route();}
      toast("Signed out", "success");
      return;
    }

    try {
      if (act === "del-class") { await DB.removeById("classes", id); toast("Class deleted", "success"); }
      else if (act === "del-subj") { await DB.removeById("subjects", id); toast("Subject removed", "success"); }
      else if (act === "del-student") { const st=stuMap().get(id);if(!st||!confirm("Delete "+st.name+" and all their marks?"))return;await DB.removeById("students", id); toast("Student deleted", "success"); }
      else if (act === "del-exam") { await DB.removeById("exams", id); toast("Exam deleted", "success"); }
      else return;
      await refresh();
    } catch (e) {
      if (authFail(e)) return;
      toast("Delete failed: " + e.message, "error");
    }
  });

  function updateListKeepShell() {
    ui.studentId = null;
    route();
  }

  document.addEventListener("submit", async (ev) => {
    const form = ev.target;
    ev.preventDefault();
    if (form.id === "loginForm") { await handleLogin(form); return; }
    if(!state.answerKeyEditor)return;
    try {
      if(form.id==="answerKeyForm"){await saveAnswerKey(ev.submitter?.value==="publish");return;}
      if (form.id === "parentContactForm") {
        if (!state.answerKeyEditor) { toast("Admin sign-in required", "error"); return; }
        if (DB.mode !== "cloud") { toast("Connect Supabase to store private contact details securely", "error"); return; }
        const phone = form.elements.phone.value.replace(/[\s()-]/g, "");
        if (!/^\+?\d{8,15}$/.test(phone)) { toast("Enter a valid international phone number", "error"); return; }
        await DB.upsert("parent_contacts", { student_id: Number(form.elements.student_id.value), whatsapp_phone: phone }, "student_id");
        state.parentContacts = await DB.list("parent_contacts");
        state.parentContactError = "";
        toast("Private parent contact saved", "success");
        route();
      } else if (form.id === "classForm") {
        const name = form.elements.name.value.trim();
        if (!name) return;
        if (state.classes.some(c => c.name.toLowerCase() === name.toLowerCase())) {
          toast("That class already exists", "error"); return;
        }
        await DB.insert("classes", { name });
        toast(`Class “${name}” added`, "success");
      } else if (form.id === "subjectForm") {
        const cid = Number(form.elements.class_id.value);
        const name = form.elements.name.value.trim();
        if (!name) return;
        if (state.subjects.some(s => s.class_id === cid && s.name.toLowerCase() === name.toLowerCase())) {
          toast("That subject already exists in this class", "error"); return;
        }
        await DB.insert("subjects", { class_id: cid, name });
        toast(`Subject “${name}” added`, "success");
      } else if (form.id === "studentForm") {
        const cid = Number(form.elements.class_id.value);
        const roll = form.elements.roll_no.value.trim();
        const name = form.elements.name.value.trim();
        if (!roll || !name) return;
        const editId = Number(form.elements.edit_id.value);
        if (state.students.some(s => s.id !== editId && s.class_id === cid && s.roll_no.toLowerCase() === roll.toLowerCase())) {
          toast("Roll number already exists in this class", "error"); return;
        }
        if (editId) {
          const st = state.students.find(s => s.id === editId);
          if (!await saveStudentEdit(st, { class_id: cid, roll_no: roll, name,elective_group:form.elements.elective_group.value||null })) return;
          ui.editStudent = null;
          toast(`${name} updated`, "success");
        } else {
          await DB.insert("students", { class_id: cid, roll_no: roll, name,elective_group:form.elements.elective_group.value||null });
          toast(`${name} added`, "success");
        }
      } else if (form.id === "examForm") {
        const name = form.elements.name.value.trim();
        const max = Number(form.elements.max_marks.value);
        const dt = form.elements.exam_date.value || null;   // the date column rejects ""
        if (!name || !(max > 0)) return;
        const editId = Number(form.elements.edit_id.value);
        const row = { name, max_marks: max, exam_date: dt };
        if (!state.examClassReady || !form.elements.class_id) {
          toast("Run the class-test SQL migration in SETUP.md first.", "error"); return;
        }
        row.class_id = Number(form.elements.class_id.value) || null;
        if (!row.class_id && (!editId || examMap().get(editId).class_id != null)) {
          toast("Choose the class for this test.", "error"); return;
        }
        if (row.class_id && !state.classes.some(c => c.id === row.class_id)) return;
        if (editId) {
          // Limiting an exam to one class must not hide marks other classes already have in it
          if (row.class_id && row.class_id !== examMap().get(editId).class_id) {
            const stu = stuMap();
            const others = new Set(state.marks.filter(m => m.exam_id === editId)
              .map(m => stu.get(m.student_id)).filter(s => s && s.class_id !== row.class_id)
              .map(s => className(s.class_id)));
            if (others.size) {
              toast(`Not saved. ${[...others].join(", ")} already has marks in this exam, so it can't be for ${className(row.class_id)} only`, "error");
              return;
            }
          }
          const top = Math.max(0, ...state.marks
            .filter(m => m.exam_id === editId && !state.subjectMax.has(editId + "|" + m.subject_id)).map(m => Number(m.obtained)));
          if (max < top) {
            toast(`Max marks can't be less than ${fmt(top)}, the highest mark already saved with this max`, "error"); return;
          }
          await DB.update("exams", { id: editId }, row);
          ui.editExam = null;
          toast(`Exam “${name}” updated`, "success");
        } else {
          if (!row.class_id) delete row.class_id;
          await DB.insert("exams", row);
          toast(`Exam “${name}” added`, "success");
        }
      } else if (form.id === "quickResultForm") {
        const cid = Number(form.elements.class_id.value);
        const exam = examsFor(cid).find(ex => ex.id === Number(form.elements.exam_id.value));
        const sj = examSubjects(exam,cid).find(s => s.id === Number(form.elements.subject_id.value));
        if (!exam || !sj) throw new Error("Test or subject is not in this class.");
        const v = Number(form.elements.obtained.value);
        if (form.elements.obtained.value.trim() === "" || !Number.isFinite(v) || v < 0 || v > maxOf(exam,sj.id)) throw new Error("Marks must be between 0 and " + maxOf(exam,sj.id));
        const resolved = resolveStudent(cid,form.elements.roll_no.value.trim(),form.elements.name.value.trim());
        let st = resolved.student;
        const requested=form.elements.elective_group.value||null,kind=electiveKind(sj);
        const existingGroup=enrollmentGroup(st);
        if(existingGroup&&requested&&existingGroup!==requested)throw Error("Change the student's group in Students first.");
        const group=existingGroup||requested||kind;
        if(kind&&group!==kind)throw Error("This student is enrolled in the other elective group.");
        if(st&&!existingGroup&&kind&&historicalKinds(st).length>1&&!requested)throw Error("Review this student's group in Students first.");
        if (!st) {
          const created = await DB.insert("students",{class_id:cid,roll_no:resolved.roll,name:resolved.name,elective_group:group});
          st = created[0];
        }else if(!existingGroup&&group)await DB.update("students",{id:st.id},{elective_group:group});
        await DB.upsert("marks",{student_id:st.id,exam_id:exam.id,subject_id:sj.id,obtained:v},"student_id,exam_id,subject_id");
        toast("Result saved for " + st.name,"success");
      } else if (form.id === "marksForm") {
        await saveMarks(form);
        return;
      } else return;
      await refresh();
    } catch (e) {
      if (form.id === "parentContactForm" && /parent_contacts|schema cache|does not exist/i.test(e.message || "")) {
        toast("Setup required: run the parent_contacts SQL migration in global-academy/SETUP.md using Supabase SQL Editor, then retry.", "error");
        return;
      }
      if (form.id === "examForm" && /class_id/.test(e.message || "")) {
        toast("Setup required: run the script in SETUP.md, section 6, in Supabase, then refresh this page.", "error");
        return;
      }
      if (authFail(e)) return;
      toast("Failed: " + e.message, "error");
    }
  });

  document.addEventListener("change", async (ev) => {
    if(ev.target.dataset.change==="family-child"){
      const id=Number(ev.target.value);if(state.staffRole==="family"&&canViewStudent(id)){ui.studentId=id;ui.detailExam="";route();}return;
    }
    const el = ev.target.closest("[data-change]");
    if (el) {
      if(el.dataset.change==="answer-public-class"){ui.answerClass=Number(el.value);ui.answerExam="";route();return;}
      if(el.dataset.change==="answer-public-exam"){ui.answerExam=Number(el.value);route();return;}
      if(el.dataset.change==="key-class"||el.dataset.change==="key-exam"){
        if(!state.answerKeyEditor)return;
        if(ui.keyDraft?.dirty&&!confirm("Discard unsaved answer-key edits?")){
          el.value=String(el.dataset.change==="key-class"?ui.keyClass:ui.keyExam);return;
        }
        if(el.dataset.change==="key-class"){ui.keyClass=Number(el.value);ui.keyExam="";}else ui.keyExam=Number(el.value);
        ui.keyDraft=null;route();return;
      }
      if (el.dataset.change === "public-test") {
        const key = el.dataset.testKey;
        if (["resultExam","lbExam","detailExam","analyticsExam"].includes(key)) ui[key] = el.value === "" ? "" : Number(el.value);
        route();
        return;
      }
      if (el.dataset.change === "analytics-class") {
        if (state.answerKeyEditor) {ui.analyticsClass=Number(el.value);ui.analyticsExam="";}
        route(); return;
      }
      if(el.dataset.change==="lb-group"){ui.lbGroup=el.value;route();return;}
      if(el.dataset.change==="student-group"&&state.answerKeyEditor){ui.studentGroupFilter=el.value;updateStudentRegister();return;}
      if(el.dataset.change==="student-class"&&state.answerKeyEditor){ui.studentClassFilter=el.value;updateStudentRegister();return;}
      if (el.dataset.change === "entry-exam") ui.entryExam = Number(el.value);
      if (el.dataset.change === "entry-class") ui.entryClass = Number(el.value);
      route();
      return;
    }
    if (ev.target.id === "impClass") {
      ui.impClass = Number(ev.target.value);
      ui.impExam = ""; ui.impSubject = ""; ui.preview = null;
      route(); return;
    }
    if (ev.target.id === "impExam" || ev.target.id === "impSubject") {
      ui[ev.target.id] = Number(ev.target.value);
      ui.preview = null; route(); return;
    }
    if(ev.target.id==="keyDocument" && ev.target.files?.length && state.answerKeyEditor && ui.keyDraft){
      try{collectKeyRows();const file=ev.target.files[0];newKeyFileInfo(file);ui.keyDraft.file=file;ui.keyDraft.removeFile=false;ui.keyDraft.dirty=true;route();}
      catch(e){toast(e.message,"error");ev.target.value="";}return;
    }
    if(ev.target.id==="keyQuestionFile" && ev.target.files?.length && state.answerKeyEditor && ui.keyDraft){
      try{collectKeyRows();if(ui.keyDraft.items.length&&!confirm("Replace the current question rows with the uploaded spreadsheet?")){ev.target.value="";return;}
        const draft=ui.keyDraft,rows=keyRowsFromSpreadsheet(await readFile(ev.target.files[0]));
        if(ui.keyDraft!==draft)return;draft.items=rows;draft.dirty=true;route();toast("Question solutions imported. Review and save.","success");
      }catch(e){toast(e.message,"error");ev.target.value="";}return;
    }
    if(ev.target.id==="removeKeyFile" && ui.keyDraft){ui.keyDraft.removeFile=ev.target.checked;ui.keyDraft.dirty=true;}
    if (state.answerKeyEditor && ev.target.id === "fileInput" && ev.target.files.length) {
      await handleFile(ev.target.files[0]);
      ev.target.value = "";
    }
  });

  document.addEventListener("input", (ev) => {
    if(ev.target.id==="adminStudentSearch"&&state.answerKeyEditor){ui.studentSearch=ev.target.value;updateStudentRegister();return;}
    if(ev.target.closest("#answerKeyForm")&&ui.keyDraft) ui.keyDraft.dirty=true;
    if (ev.target.id === "searchInput") {
      ui.search = ev.target.value;
      updateList();
    }
  });

  async function handleFile(file) {
    try {
      const rows = await readFile(file);
      ui.preview = buildImportPreview(file, rows);
      route();
      const box = $("#previewBox");
      if (box) box.scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (e) {
      ui.preview = { kind: "error", message: e.message };
      route();
    }
  }

  // drag & drop (delegated so it survives re-renders)
  document.addEventListener("dragover", ev => {
    const dz = ev.target.closest("#dropZone");
    if (dz) { ev.preventDefault(); dz.classList.add("dragover"); }
  });
  document.addEventListener("dragleave", ev => {
    const dz = ev.target.closest("#dropZone");
    if (dz) dz.classList.remove("dragover");
  });
  document.addEventListener("drop", async ev => {
    const dz = ev.target.closest("#dropZone");
    if (!dz||!state.answerKeyEditor) return;
    ev.preventDefault();
    dz.classList.remove("dragover");
    const f = ev.dataTransfer.files && ev.dataTransfer.files[0];
    if (f) await handleFile(f);
  });

  /* ================= boot ================= */
  async function boot() {
    await Auth.init();          // restore admin session (refresh if stale)
    renderBanner();
    const res = await DB.init();
    renderBanner();
    try {
      await loadAll();
    } catch (e) {
      $("#view").innerHTML = `<div class="card"><div class="empty">
        <strong>Could not load data.</strong><br>${esc(e.message)}</div></div>`;
      return;
    }
    window.addEventListener("hashchange", route);
    route();
  }

  boot();
})();
