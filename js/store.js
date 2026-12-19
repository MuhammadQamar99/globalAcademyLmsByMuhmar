// Data layer. To move to a real database later, change only this file.
const Store = (() => {
  const KEY = 'ga_results_draft';
  const api = { data: null };
  api.load = async (useDraft) => {
    if (useDraft) {
      try { const d = localStorage.getItem(KEY); if (d) return (api.data = JSON.parse(d)); } catch (e) {}
    }
    const r = await fetch('data/results.json', { cache: 'no-store' });
    return (api.data = await r.json());
  };
  api.save = () => localStorage.setItem(KEY, JSON.stringify(api.data));
  api.reset = () => localStorage.removeItem(KEY);
  api.total = (s) => api.data.subjects.reduce((a, x) => a + (Number(s.marks[x.id]) || 0), 0);
  api.max = () => api.data.subjects.reduce((a, x) => a + Number(x.total), 0);
  api.pct = (s) => (api.max() ? (api.total(s) / api.max()) * 100 : 0);
  // Adds rank (ties share a rank) within the given list
  api.ranked = (list) => {
    const t = list.map((s) => api.total(s));
    return list.map((s, i) => ({ ...s, rank: 1 + t.filter((v) => v > t[i]).length }))
      .sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name));
  };
  return api;
})();
