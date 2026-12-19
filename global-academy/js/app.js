const $ = (s) => document.querySelector(s);
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
(async () => {
  let d;
  try { d = await Store.load(false); }
  catch (e) { $('main').innerHTML = '<p class="empty">Results could not be loaded. Check that data/results.json is uploaded.</p>'; return; }
  $('#sponsor').textContent = d.sponsor || '';
  const cls = $('#cls');
  d.classes.forEach((c) => cls.insertAdjacentHTML('beforeend', `<option value="${c.id}">${esc(c.name)}</option>`));
  const cn = (id) => (d.classes.find((c) => c.id === id) || {}).name || '';

  function render() {
    const cid = cls.value, q = $('#q').value.trim().toLowerCase();
    const scope = cid ? cn(cid) : 'whole school';
    const pool = Store.ranked(d.students.filter((s) => !cid || s.classId === cid));
    $('#lbTitle').textContent = `Top 10 students, ${scope}`;
    $('#resTitle').textContent = `Results, ${scope}`;
    $('#lb').innerHTML = pool.slice(0, 10).map((s) => `<li class="${s.rank <= 3 ? 'top3' : ''}"><span class="rk">${s.rank}</span>
      <span><button class="link" data-id="${s.id}">${esc(s.name)}</button><small>${esc(cn(s.classId))}, roll ${esc(s.roll)}</small></span>
      <span class="pc">${Store.pct(s).toFixed(1)}%</span></li>`).join('') || '<li class="empty">No results published yet.</li>';
    const hits = pool.filter((s) => !q || s.name.toLowerCase().includes(q) || String(s.roll).toLowerCase().includes(q));
    $('#rows').innerHTML = hits.map((s) => `<tr><td>${s.rank}</td><td><button class="link" data-id="${s.id}">${esc(s.name)}</button></td>
      <td>${esc(s.roll)}</td><td>${esc(cn(s.classId))}</td><td>${Store.total(s)} / ${Store.max()}</td><td>${Store.pct(s).toFixed(1)}%</td></tr>`).join('')
      || `<tr><td colspan="6" class="empty">${q ? 'No student matches that search. Try a shorter name or the roll number.' : 'No results published yet.'}</td></tr>`;
  }

  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-id]'); if (!b) return;
    const all = Store.ranked(d.students), s = all.find((x) => x.id === b.dataset.id);
    const classRank = Store.ranked(d.students.filter((x) => x.classId === s.classId)).find((x) => x.id === s.id).rank;
    $('#dlg').innerHTML = `<h2 style="margin-top:0">${esc(s.name)}</h2>
      <p>${esc(cn(s.classId))}, roll ${esc(s.roll)}<br>Class rank ${classRank}, school rank ${s.rank}</p>
      <table><thead><tr><th>Subject</th><th>Marks</th></tr></thead><tbody>${d.subjects.map((x) =>
        `<tr><td>${esc(x.name)}</td><td>${s.marks[x.id] ?? '-'} / ${x.total}</td></tr>`).join('')}
      <tr><th>Total</th><th>${Store.total(s)} / ${Store.max()} (${Store.pct(s).toFixed(1)}%)</th></tr></tbody></table>
      <p><button onclick="this.closest('dialog').close()">Close</button></p>`;
    $('#dlg').showModal();
  });
  $('#q').addEventListener('input', render);
  cls.addEventListener('change', render);
  render();
})();
