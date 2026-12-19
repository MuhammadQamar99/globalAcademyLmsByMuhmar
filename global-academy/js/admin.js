const $ = (s) => document.querySelector(s);
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Math.random().toString(36).slice(2, 8);
let d;
const cn = (id) => (d.classes.find((c) => c.id === id) || {}).name || '';
const commit = (m) => { Store.save(); draw(); if (m) $('#msg').textContent = m; };

function draw() {
  $('#classList').innerHTML = d.classes.map((c) => `<li>${esc(c.name)}<button class="ghost" data-delclass="${c.id}">Remove</button></li>`).join('') || '<li class="empty">No classes yet. Add one above.</li>';
  $('#subjList').innerHTML = d.subjects.map((s) => `<li>${esc(s.name)}<span><label>out of <input type="number" min="1" value="${s.total}" data-total="${s.id}"></label></span><button class="ghost" data-delsubj="${s.id}">Remove</button></li>`).join('') || '<li class="empty">No subjects yet. Add one above.</li>';
  const keep = $('#sClass').value;
  $('#sClass').innerHTML = d.classes.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('');
  if (keep) $('#sClass').value = keep;
  $('#marksFields').innerHTML = d.subjects.map((s) => `<label>${esc(s.name)} (out of ${s.total})<input type="number" min="0" max="${s.total}" step="any" data-mark="${s.id}"></label>`).join('');
  $('#stRows').innerHTML = Store.ranked(d.students).map((s) => `<tr><td>${esc(s.name)}</td><td>${esc(s.roll)}</td><td>${esc(cn(s.classId))}</td><td>${Store.total(s)} / ${Store.max()}</td>
    <td><button class="ghost" data-edit="${s.id}">Edit</button> <button class="ghost" data-delst="${s.id}">Delete</button></td></tr>`).join('') || '<tr><td colspan="5" class="empty">No students yet. Enter marks or import a sheet.</td></tr>';
}

function importRows(rows) {
  let added = 0, updated = 0;
  rows.forEach((r) => {
    const keys = Object.keys(r), find = (k) => keys.find((x) => x.trim().toLowerCase() === k);
    const nk = find('name'), rk = find('roll'), ck = find('class');
    if (!nk || !String(r[nk]).trim()) return;
    const cname = String(r[ck] || '').trim() || 'Unassigned';
    let c = d.classes.find((x) => x.name.toLowerCase() === cname.toLowerCase());
    if (!c) { c = { id: uid(), name: cname }; d.classes.push(c); }
    const marks = {};
    keys.filter((k) => ![nk, rk, ck].includes(k)).forEach((k) => {
      const v = parseFloat(r[k]); if (isNaN(v)) return;
      let sub = d.subjects.find((x) => x.name.toLowerCase() === k.trim().toLowerCase());
      if (!sub) { sub = { id: uid(), name: k.trim(), total: 100 }; d.subjects.push(sub); }
      marks[sub.id] = v;
    });
    const name = String(r[nk]).trim(), roll = rk ? String(r[rk]).trim() : '';
    const s = d.students.find((x) => x.classId === c.id && (roll ? x.roll === roll : x.name.toLowerCase() === name.toLowerCase()));
    if (s) { Object.assign(s.marks, marks); s.name = name; updated++; } else { d.students.push({ id: uid(), name, roll, classId: c.id, marks }); added++; }
  });
  commit(`Import finished: ${added} added, ${updated} updated. New subjects are set to 100 marks; change them under Subjects.`);
}
const parseText = (t) => {
  const L = t.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => l.split(/\t|,|;|\s{2,}/).map((x) => x.trim()));
  return L.length < 2 ? [] : L.slice(1).map((r) => Object.fromEntries(L[0].map((k, i) => [k, r[i] ?? ''])));
};

document.addEventListener('click', (e) => {
  const t = e.target, g = (a) => t.dataset[a];
  if (t.id === 'addClass') { const n = $('#newClass').value.trim(); if (n) { d.classes.push({ id: uid(), name: n }); $('#newClass').value = ''; commit('Class added.'); } }
  if (t.id === 'addSubj') { const n = $('#newSubj').value.trim(); if (n) { d.subjects.push({ id: uid(), name: n, total: Number($('#newTotal').value) || 100 }); $('#newSubj').value = ''; commit('Subject added.'); } }
  if (g('delclass') && confirm('Remove this class and all its students?')) { d.classes = d.classes.filter((c) => c.id !== g('delclass')); d.students = d.students.filter((s) => s.classId !== g('delclass')); commit('Class removed.'); }
  if (g('delsubj') && confirm('Remove this subject and its marks?')) { d.subjects = d.subjects.filter((s) => s.id !== g('delsubj')); d.students.forEach((s) => delete s.marks[g('delsubj')]); commit('Subject removed.'); }
  if (g('delst') && confirm('Delete this student?')) { d.students = d.students.filter((s) => s.id !== g('delst')); commit('Student deleted.'); }
  if (g('edit')) {
    const s = d.students.find((x) => x.id === g('edit'));
    $('#sName').value = s.name; $('#sRoll').value = s.roll; $('#sClass').value = s.classId;
    document.querySelectorAll('[data-mark]').forEach((i) => (i.value = s.marks[i.dataset.mark] ?? ''));
    $('#stForm').scrollIntoView({ behavior: 'smooth' });
  }
  if (t.id === 'impTxt') importRows(parseText($('#txt').value));
  if (t.id === 'dl') { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(d, null, 2)], { type: 'application/json' })); a.download = 'results.json'; a.click(); }
  if (t.id === 'clear' && confirm('Remove every student? Classes and subjects stay.')) { d.students = []; commit('All students removed.'); }
  if (t.id === 'discard' && confirm('Discard all changes made in this browser?')) { Store.reset(); location.reload(); }
});
document.addEventListener('change', async (e) => {
  const t = e.target;
  if (t.dataset.total) { d.subjects.find((s) => s.id === t.dataset.total).total = Number(t.value) || 100; commit(); }
  if (t.id === 'fileIn' && t.files[0]) {
    const wb = XLSX.read(await t.files[0].arrayBuffer());
    importRows(XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '' })); t.value = '';
  }
  if (t.id === 'photoIn' && t.files[0]) {
    $('#msg').textContent = 'Reading the photo. This can take a minute.';
    try {
      const { data } = await Tesseract.recognize(t.files[0], 'eng');
      $('#txt').value = data.text; $('#msg').textContent = 'Photo read. Fix any mistakes in the text box, then choose Import text.';
    } catch (err) { $('#msg').textContent = 'The photo could not be read. Try a clearer, straight-on photo.'; }
    t.value = '';
  }
});
$('#stForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const marks = {}; document.querySelectorAll('[data-mark]').forEach((i) => { if (i.value !== '') marks[i.dataset.mark] = Number(i.value); });
  const name = $('#sName').value.trim(), roll = $('#sRoll').value.trim(), classId = $('#sClass').value;
  const s = d.students.find((x) => x.classId === classId && (roll ? x.roll === roll : x.name.toLowerCase() === name.toLowerCase()));
  if (s) { s.name = name; s.marks = marks; } else d.students.push({ id: uid(), name, roll, classId, marks });
  $('#stForm').reset(); commit(`${name} saved.`);
});
Store.load(true).then((x) => { d = x; draw(); });
