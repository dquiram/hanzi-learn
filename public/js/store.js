/* Persistence: everything lives in localStorage (one JSON blob + an append-only review log).
 * Export / import in the UI gives you a portable backup. */
(function (root) {
  'use strict';

  const KEY = 'hanzi-trainer:v1';
  const LOG_KEY = 'hanzi-trainer:revlog:v1';

  const DEFAULT_SETTINGS = {
    newPerDay: 8,         // new characters introduced per day (8/day = all 1,000 in ~125 days)
    lessonBatch: 5,       // characters studied together before they are quizzed
    maxReviews: 0,        // 0 = no daily limit
    retention: 0.9,       // FSRS target probability of recall at review time
    facets: { py: true, mean: true, rev: true, listen: false }, // listening is an opt-in extra (+~25% reviews)
    buryAfter: true,      // only one review card per character per day
    toneColors: true,
    autoPlay: true,
    ttsRate: 0.8,
    theme: 'auto',
  };

  let state = null;
  let persistent = true;
  let saveTimer = null;
  let logMem = '';

  const fresh = () => ({
    v: 1,
    created: Date.now(),
    settings: JSON.parse(JSON.stringify(DEFAULT_SETTINGS)),
    cards: {},   // "id:facet" -> card
    intro: {},   // id -> timestamp introduced
    notes: {},   // id -> your own mnemonic
    daily: {},   // "YYYY-MM-DD" -> {n, ok, new, ms}
    bury: {},    // id -> day number until which review siblings are buried
  });

  function migrate(s) {
    const f = fresh();
    s.settings = Object.assign({}, f.settings, s.settings || {});
    s.settings.facets = Object.assign({}, f.settings.facets, (s.settings || {}).facets || {});
    for (const k of ['cards', 'intro', 'notes', 'daily', 'bury']) s[k] = s[k] || {};
    return s;
  }

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      state = raw ? migrate(JSON.parse(raw)) : fresh();
      localStorage.setItem('hanzi-trainer:probe', '1');
      localStorage.removeItem('hanzi-trainer:probe');
    } catch (e) {
      persistent = false;
      state = state || fresh();
    }
    return state;
  }

  function flush() {
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    if (!persistent) return;
    try { localStorage.setItem(KEY, JSON.stringify(state)); }
    catch (e) { persistent = false; }
  }
  function save() {
    if (saveTimer) return;
    saveTimer = setTimeout(flush, 250);
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
  }

  const dateKey = (ts) => {
    const d = new Date(ts - 4 * 3600 * 1000); // same 4am rollover as the scheduler
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  };
  function dayStats(ts) {
    const k = dateKey(ts);
    return state.daily[k] || (state.daily[k] = { n: 0, ok: 0, new: 0, fnew: 0, ms: 0 });
  }

  function appendLog(entry) {
    const line = entry.join(',') + '\n';
    if (!persistent) { logMem += line; return; }
    try { localStorage.setItem(LOG_KEY, (localStorage.getItem(LOG_KEY) || '') + line); }
    catch (e) { /* log is optional */ }
  }
  function readLog() {
    try { return localStorage.getItem(LOG_KEY) || ''; } catch (e) { return logMem; }
  }

  function streak(now) {
    // consecutive days (ending today, or yesterday if nothing yet today) with at least one review
    let n = 0;
    const day = 24 * 3600 * 1000;
    let t = now;
    if (!(state.daily[dateKey(t)] && state.daily[dateKey(t)].n > 0)) t -= day;
    while (state.daily[dateKey(t)] && state.daily[dateKey(t)].n > 0) { n++; t -= day; }
    return n;
  }

  function exportJSON() {
    flush();
    return JSON.stringify({ app: 'hanzi-trainer', exported: new Date().toISOString(), state, revlog: readLog() });
  }
  function importJSON(text) {
    const o = JSON.parse(text);
    if (!o || o.app !== 'hanzi-trainer' || !o.state) throw new Error('This is not a Hanzi Trainer backup file.');
    state = migrate(o.state);
    if (persistent) { try { localStorage.setItem(LOG_KEY, o.revlog || ''); } catch (e) { /* ignore */ } }
    flush();
  }
  function reset() {
    state = fresh();
    if (persistent) { try { localStorage.removeItem(LOG_KEY); } catch (e) { /* ignore */ } }
    flush();
  }

  const api = {
    load, save, flush, dateKey, dayStats, appendLog, readLog, streak, exportJSON, importJSON, reset,
    get state() { return state; },
    get persistent() { return persistent; },
    DEFAULT_SETTINGS,
  };
  root.Store = api;
})(typeof window !== 'undefined' ? window : globalThis);
