/* Hanzi Trainer: UI + session logic. */
(function () {
  'use strict';

  /* ------------------------------------------------------------ helpers */
  function h(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v == null || v === false) continue;
        if (k === 'class') e.className = v;
        else if (k === 'html') e.innerHTML = v;
        else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
        else if (v === true) e.setAttribute(k, '');
        else e.setAttribute(k, v);
      }
    }
    for (const kid of kids.flat(Infinity)) {
      if (kid == null || kid === false) continue;
      e.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    }
    return e;
  }
  const app = document.getElementById('app');
  const CH = window.HANZI;
  const byId = new Map(CH.map((c) => [c.id, c]));
  const byH = new Map(CH.map((c) => [c.h, c]));
  const MIN = FSRS.MIN;

  Store.load();
  const S = () => Store.state;
  const cfg = () => Store.state.settings;
  const ckey = (id, f) => id + ':' + f;
  const getCard = (id, f) => S().cards[ckey(id, f)] || null;
  const fsrsOpts = () => ({ retention: cfg().retention });

  const FACETS = {
    py: { name: 'Pronunciation', icon: '🗣️' },
    mean: { name: 'Meaning', icon: '💡' },
    rev: { name: 'Recognition', icon: '🔍' },
    listen: { name: 'Listening', icon: '👂' },
  };
  function facetsFor(c) {
    const f = cfg().facets, out = [];
    if (f.py) out.push('py');
    if (f.mean) out.push('mean');
    if (f.rev) out.push('rev');
    if (f.listen && Speech.ready && c.readings.length === 1) out.push('listen');
    return out;
  }

  const toneOfNum = (num) => { const m = String(num).match(/([1-5])$/); return m ? +m[1] : 5; };
  const pySpan = (num) => h('span', { class: 'py t' + toneOfNum(num) }, Pinyin.numToMark(num));
  const hzClass = (c) => 'hz' + (cfg().toneColors ? ' t' + toneOfNum(c.num) : '');

  function applyTheme() { document.documentElement.dataset.theme = cfg().theme; }
  applyTheme();

  /* ------------------------------------------------------------ install as an app (PWA) */
  let installEvt = null;
  const isStandalone = () => (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const installDismissed = () => { try { return localStorage.getItem('hanzi-trainer:noinstall') === '1'; } catch (e) { return false; } };
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; if (document.querySelector('.today')) renderHome(); });
  window.addEventListener('appinstalled', () => { installEvt = null; toast('Installed — find “Hanzi Trainer” on your home screen'); if (document.querySelector('.today')) renderHome(); });
  function installCard() {
    if (isStandalone() || installDismissed() || !/^https?:$/.test(location.protocol) || !(installEvt || isIOS)) return null;
    const hide = h('button', { class: 'icon-btn', 'aria-label': 'Dismiss', onclick: () => { try { localStorage.setItem('hanzi-trainer:noinstall', '1'); } catch (e) { /* ignore */ } renderHome(); } }, '✕');
    if (installEvt) return h('div', { class: 'info install' }, h('span', null, 'Install Hanzi Trainer as an app on this device (works offline).'),
      h('span', { class: 'row' }, h('button', { class: 'btn small primary', onclick: async () => { installEvt.prompt(); await installEvt.userChoice.catch(() => {}); installEvt = null; renderHome(); } }, 'Install'), hide));
    return h('div', { class: 'info install' }, h('span', null, 'To install on iPhone/iPad: tap the Share button, then “Add to Home Screen”.'), hide);
  }

  function toast(msg) {
    const t = h('div', { class: 'toast' }, msg);
    document.body.append(t);
    setTimeout(() => t.classList.add('show'), 10);
    setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, 2600);
  }

  /* ------------------------------------------------------------ audio */
  function wordForReading(c, r) {
    for (const w of c.words) {
      const i = [...w.w].indexOf(c.h);
      if (i >= 0 && w.py.split(' ')[i] === r.py) return w.w;
    }
    return c.h;
  }
  function audioBtn(text, label) {
    if (!Speech.ready) return null;
    return h('button', { class: 'icon-btn', type: 'button', title: 'Play audio', 'aria-label': 'Play audio' + (label ? ' for ' + label : ''), onclick: (e) => { e.stopPropagation(); Speech.speak(text, cfg().ttsRate); } }, '🔊');
  }

  /* ------------------------------------------------------------ modal + keys */
  const ui = { keys: null, cleanup: null };
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { const m = document.querySelector('.modal-bg'); if (m) { m._close(); return; } }
    if (document.querySelector('.modal-bg')) return;
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (ui.keys) ui.keys(e);
  });
  function openModal(title, body, wide, onClose) {
    const close = () => { bg.remove(); if (onClose) onClose(); };
    const bg = h('div', { class: 'modal-bg', onclick: (e) => { if (e.target === bg) close(); } },
      h('div', { class: 'modal' + (wide ? ' wide' : ''), role: 'dialog', 'aria-label': title },
        h('div', { class: 'modal-head' }, h('h2', null, title), h('button', { class: 'icon-btn', 'aria-label': 'Close', onclick: close }, '✕')),
        h('div', { class: 'modal-body' }, body)));
    bg._close = close;
    document.body.append(bg);
    return bg;
  }
  function setView(node) {
    if (ui.cleanup) { ui.cleanup(); ui.cleanup = null; }
    ui.keys = null;
    app.replaceChildren(node);
    window.scrollTo(0, 0);
  }

  /* ------------------------------------------------------------ card info ("back of the card") */
  const ETY = { pictographic: 'A picture of the thing', ideographic: 'Meaning built from its parts', pictophonetic: 'Meaning part + sound part' };

  function renderBack(c, opts) {
    opts = opts || {};
    const stroke = Strokes.svg(c.h, { size: opts.compact ? 120 : 150, animate: opts.animate !== false });
    const strokeBox = stroke ? h('div', { class: 'stroke-box', title: 'Click to replay stroke order', onclick: () => stroke.play() }, stroke.el,
      h('div', { class: 'tiny' }, c.sc + (c.sc === 1 ? ' stroke' : ' strokes') + ' · click to replay')) : null;

    const readings = h('div', { class: 'readings' }, c.readings.map((r, i) =>
      h('div', { class: 'reading' + (i === 0 ? ' primary' : '') },
        h('div', { class: 'reading-head' }, pySpan(r.num), audioBtn(wordForReading(c, r), r.py), i > 0 ? h('span', { class: 'tag' }, 'other reading') : null),
        h('ul', { class: 'meanings' }, r.en.map((m) => h('li', null, m))))));

    // components / etymology / mnemonic scaffold
    const mn = [];
    if (c.parts.length) {
      mn.push(h('div', { class: 'chips' }, c.parts.map((p, i) => [i ? h('span', { class: 'plus' }, '+') : null,
        h('span', { class: 'chip' }, h('span', { class: 'chip-h' }, p.c), p.m ? h('span', { class: 'chip-m' }, p.m) : null)])));
    }
    if (c.ety) {
      const e = c.ety;
      let line = '';
      if (e.t === 'pictophonetic') {
        const ph = byH.get(e.ph);
        line = `Meaning clue ${e.se}${e.hint ? ' (' + e.hint + ')' : ''} · sound clue ${e.ph}${ph ? ' (' + Pinyin.numToMark(ph.num) + ')' : ''}`;
      } else line = e.hint;
      mn.push(h('div', { class: 'ety' }, h('span', { class: 'tag' }, ETY[e.t] || 'Origin'), ' ', line));
    }
    const mnBlock = mn.length ? h('section', null, h('h3', null, 'How it is built'), mn) : null;

    const words = c.words.length ? h('section', null, h('h3', null, 'In words'),
      h('ul', { class: 'words' }, c.words.map((w) => h('li', null, h('span', { class: 'w-h' }, w.w), ' ', h('span', { class: 'w-py' }, w.py), ' ', h('span', { class: 'w-en' }, w.en), ' ', audioBtn(w.w, w.w))))) : null;

    const note = h('textarea', { class: 'note', rows: 2, placeholder: 'Your own mnemonic or story (making your own helps you remember)…',
      oninput: (e) => { const v = e.target.value.trim(); if (v) S().notes[c.id] = e.target.value; else delete S().notes[c.id]; Store.save(); } });
    note.value = S().notes[c.id] || '';

    const meta = h('div', { class: 'meta' }, `#${c.rank} most frequent`, c.hsk ? ` · HSK ${c.hsk}` : '', ` · radical ${c.rad}`);

    return h('div', { class: 'back' },
      h('div', { class: 'back-top' },
        h('div', { class: 'back-hz' }, h('div', { class: hzClass(c) }, c.h), meta),
        strokeBox),
      readings, mnBlock, words,
      opts.compact
        ? h('details', { class: 'note-box', open: (note.value || opts.openNote) ? true : null }, h('summary', null, '✎ Your mnemonic'), note)
        : h('section', null, h('h3', null, 'Your mnemonic'), note));
  }

  /* ------------------------------------------------------------ scheduling queries */
  function status(id) {
    if (!S().intro[id]) return 'unseen';
    const c = byId.get(id);
    let minS = Infinity, any = false;
    for (const f of Object.keys(FACETS)) {
      const card = getCard(id, f);
      if (!card) continue;
      any = true;
      if (card.st === 1 || card.st === 3 || card.st === 0) return 'learning';
      minS = Math.min(minS, card.s);
    }
    if (!any) return 'learning';
    return minS >= 21 ? 'mature' : 'young';
  }

  function dueLists(now) {
    const today = FSRS.dayNum(now);
    const dayEnd = FSRS.dayStart(today + 1);
    const learn = [], rev = [], fresh = [];
    for (const k of Object.keys(S().intro)) {
      const id = +k, c = byId.get(id);
      if (!c) continue;
      for (const f of facetsFor(c)) {
        const card = getCard(id, f);
        if (!card) { fresh.push({ id, f }); continue; }
        if (card.st === 1 || card.st === 3) { if (card.due <= now) learn.push({ id, f }); }
        else if (card.st === 2 && card.due < dayEnd) {
          if (cfg().buryAfter && S().bury[id] === today) continue;
          rev.push({ id, f });
        }
      }
    }
    return { learn, rev, fresh };
  }

  function counts(now) {
    const { learn, rev, fresh } = dueLists(now);
    const day = Store.dayStats(now);
    const cap = Math.max(8, cfg().newPerDay);
    const freshAvail = Math.max(0, Math.min(fresh.length, cap - (day.fnew || 0)));
    let revN = rev.length;
    if (cfg().maxReviews > 0) revN = Math.min(revN, Math.max(0, cfg().maxReviews - day.n));
    return { learn: learn.length, rev: revN, fresh: freshAvail, newLeft: Math.max(0, cfg().newPerDay - day.new) };
  }

  /* ------------------------------------------------------------ HOME */
  function renderHome() {
    const now = Date.now();
    const cnt = counts(now);
    const total = cnt.learn + cnt.rev + cnt.fresh;
    const st = { unseen: 0, learning: 0, young: 0, mature: 0 };
    CH.forEach((c) => { st[status(c.id)]++; });
    const introduced = CH.length - st.unseen;
    const day = Store.dayStats(now);
    const streak = Store.streak(now);

    // forecast of the next 7 days
    const today = FSRS.dayNum(now);
    const fc = new Array(7).fill(0);
    for (const [k, card] of Object.entries(S().cards)) {
      if (card.st !== 2) continue;
      const d = FSRS.dayNum(card.due) - today;
      if (d >= 0 && d < 7) fc[d]++;
    }
    // last 14 days of activity
    const act = [];
    for (let i = 13; i >= 0; i--) { const s = S().daily[Store.dateKey(now - i * 86400000)] || { n: 0, ok: 0 }; act.push(s); }
    const maxAct = Math.max(10, ...act.map((a) => a.n));
    const maxFc = Math.max(10, ...fc);
    const wk = ['Today', 'Tomorrow'];
    const dn = (i) => wk[i] || new Date(now + i * 86400000).toLocaleDateString(undefined, { weekday: 'short' });

    const last30 = (() => { let n = 0, ok = 0; for (let i = 0; i < 30; i++) { const s = S().daily[Store.dateKey(now - i * 86400000)]; if (s) { n += s.n; ok += s.ok; } } return n ? Math.round((100 * ok) / n) : null; })();

    const pct = (n) => (100 * n) / CH.length + '%';
    const nextNew = CH.find((c) => !S().intro[c.id]);

    const view = h('div', { class: 'wrap' },
      h('header', { class: 'top' },
        h('div', null, h('h1', null, h('span', { class: 'logo' }, '汉'), ' Hanzi Trainer'), h('p', { class: 'sub' }, 'The 1,000 most frequent Chinese characters')),
        h('div', { class: 'top-actions' },
          h('button', { class: 'btn ghost', onclick: openHelp }, 'How it works'),
          h('button', { class: 'btn ghost', onclick: openSettings }, '⚙ Settings'))),
      !Store.persistent ? h('div', { class: 'warn' }, 'This browser is not letting the app save progress. Use Settings → Export backup before you close the tab.') : null,
      installCard(),
      !Speech.ready ? h('div', { class: 'info' }, 'No Mandarin voice found in this browser, so audio and listening cards are off. (Edge and Chrome on Windows work once a Chinese language pack/voice is installed.)') : null,

      h('section', { class: 'card today' },
        h('div', { class: 'today-nums' },
          h('div', null, h('div', { class: 'big' }, total), h('div', { class: 'lbl' }, 'to review now')),
          h('div', null, h('div', { class: 'big' }, introduced), h('div', { class: 'lbl' }, 'of 1,000 started')),
          h('div', null, h('div', { class: 'big' }, streak), h('div', { class: 'lbl' }, 'day streak 🔥'))),
        h('div', { class: 'actions' },
          h('button', { class: 'btn primary xl', disabled: total === 0, onclick: () => startReview() },
            total ? `Review ${total} card${total === 1 ? '' : 's'}` : 'Nothing due 🎉'),
          h('button', { class: 'btn xl' + (cnt.newLeft === 0 ? '' : ' accent'), disabled: introduced >= CH.length, onclick: () => startLesson(cnt.newLeft === 0) },
            introduced >= CH.length ? 'All characters started' : cnt.newLeft > 0 ? `Learn new characters (${cnt.newLeft} left today)` : 'Learn extra characters')),
        nextNew ? h('p', { class: 'hint' }, `Next up: ${nextNew.h} ${Pinyin.numToMark(nextNew.num)} — ${nextNew.gloss.split(';')[0]}`) : null,
        cnt.rev > 120 ? h('p', { class: 'hint warn-text' }, 'You have a big review backlog — finishing reviews before adding new characters keeps retention high.') : null),

      h('section', { class: 'card' },
        h('h2', null, 'Progress'),
        h('div', { class: 'stack', role: 'img', 'aria-label': 'Progress bar' },
          h('span', { class: 's-mature', style: `width:${pct(st.mature)}` }),
          h('span', { class: 's-young', style: `width:${pct(st.young)}` }),
          h('span', { class: 's-learning', style: `width:${pct(st.learning)}` })),
        h('div', { class: 'legend' },
          h('span', null, h('i', { class: 'dot s-mature' }), `Mature ${st.mature}`),
          h('span', null, h('i', { class: 'dot s-young' }), `Young ${st.young}`),
          h('span', null, h('i', { class: 'dot s-learning' }), `Learning ${st.learning}`),
          h('span', null, h('i', { class: 'dot s-unseen' }), `Not started ${st.unseen}`)),
        h('p', { class: 'hint' }, 'Mature = every card scheduled 3+ weeks out. ', last30 != null ? `Recall accuracy, last 30 days: ${last30}%.` : 'Accuracy will appear after your first reviews.'),
        h('button', { class: 'btn', onclick: renderBrowse }, 'Browse all characters')),

      h('div', { class: 'two' },
        h('section', { class: 'card' }, h('h2', null, 'Reviews due (next 7 days)'),
          h('div', { class: 'bars' }, fc.map((n, i) => h('div', { class: 'bar-col' }, h('div', { class: 'bar-n' }, n || ''), h('div', { class: 'bar', style: `height:${Math.round((n / maxFc) * 100)}%` }), h('div', { class: 'bar-l' }, dn(i)))))),
        h('section', { class: 'card' }, h('h2', null, 'Last 14 days'),
          h('div', { class: 'bars' }, act.map((a, i) => h('div', { class: 'bar-col small', title: `${a.n} reviews` }, h('div', { class: 'bar-n' }, a.n || ''), h('div', { class: 'bar act', style: `height:${Math.round((a.n / maxAct) * 100)}%` }), h('div', { class: 'bar-l' }, i === 13 ? 'now' : '')))))),

      h('footer', null, 'Data: Jun Da character frequency (via hanziDB), CC-CEDICT, Make Me a Hanzi, HSK vocabulary lists. Scheduler: FSRS-6. Today: ',
        `${day.n} reviews, ${day.new} new characters.`));
    setView(view);
    ui.keys = (e) => {
      if (e.key === 'r' && total) startReview();
      if (e.key === 'n') startLesson(cnt.newLeft === 0);
    };
  }

  /* ------------------------------------------------------------ BROWSE */
  let draw_browse_refresh = () => {};
  function renderBrowse() {
    let q = '', filter = 'all';
    const grid = h('div', { class: 'grid' });
    const info = h('span', { class: 'hint' });
    const draw = () => {
      const needle = q.trim().toLowerCase();
      const list = CH.filter((c) => {
        if (filter !== 'all' && status(c.id) !== filter) return false;
        if (!needle) return true;
        if (c.h === needle) return true;
        const hay = (c.readings.map((r) => r.py + ' ' + Pinyin.markToNum(r.py).replace(/[0-5]/g, '') + ' ' + r.num + ' ' + r.en.join(' ')).join(' ') + ' ' + c.gloss).toLowerCase();
        return hay.includes(needle);
      });
      info.textContent = list.length + ' characters';
      grid.replaceChildren(...list.map((c) => h('button', { class: 'cell s-' + status(c.id), onclick: () => openDetail(c.id), title: c.gloss },
        h('span', { class: 'cell-h' }, c.h), h('span', { class: 'cell-py' }, c.py))));
    };
    const search = h('input', { type: 'search', placeholder: 'Search: character, pinyin, or English…', class: 'search', oninput: (e) => { q = e.target.value; draw(); } });
    const sel = h('select', { onchange: (e) => { filter = e.target.value; draw(); } },
      [['all', 'All'], ['unseen', 'Not started'], ['learning', 'Learning'], ['young', 'Young'], ['mature', 'Mature']].map(([v, l]) => h('option', { value: v }, l)));
    const view = h('div', { class: 'wrap' },
      h('header', { class: 'top' }, h('button', { class: 'btn ghost', onclick: renderHome }, '← Back'), h('h1', null, 'All characters')),
      h('div', { class: 'toolbar' }, search, sel, info),
      grid);
    setView(view);
    draw();
    draw_browse_refresh = draw;
    ui.keys = (e) => { if (e.key === '/' && document.activeElement !== search) { e.preventDefault(); search.focus(); } };
  }

  function openDetail(id) {
    const c = byId.get(id);
    const now = Date.now();
    const body = h('div');
    body.append(renderBack(c, { animate: true }));
    const stat = h('section', null, h('h3', null, 'Memory status'));
    if (!S().intro[id]) {
      stat.append(h('p', { class: 'hint' }, 'You have not started this character yet.'),
        h('div', { class: 'row' },
          h('button', { class: 'btn primary', onclick: () => { document.querySelector('.modal-bg')._close(); startLesson(true, [id]); } }, 'Learn it now'),
          h('button', { class: 'btn', onclick: () => { introduceKnown(id); document.querySelector('.modal-bg')._close(); renderBrowse(); toast(c.h + ' marked as known'); } }, 'I already know it')));
    } else {
      const rows = Object.keys(FACETS).map((f) => {
        const card = getCard(id, f);
        if (!card) return null;
        const r = FSRS.currentR(card, now);
        const due = card.st === 2 ? 'due ' + (FSRS.dayNum(card.due) - FSRS.dayNum(now) <= 0 ? 'today' : 'in ' + (FSRS.dayNum(card.due) - FSRS.dayNum(now)) + ' d') : 'learning';
        return h('tr', null, h('td', null, FACETS[f].icon + ' ' + FACETS[f].name), h('td', null, due), h('td', null, card.s ? card.s.toFixed(1) + ' d' : '–'), h('td', null, r != null ? Math.round(r * 100) + '%' : '–'), h('td', null, String(card.lapses)));
      }).filter(Boolean);
      stat.append(h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['Card', 'Next', 'Stability', 'Recall now', 'Lapses'].map((t) => h('th', null, t)))), h('tbody', null, rows)));
    }
    body.append(stat);
    const padSec = h('section', null, h('h3', null, 'Practice writing'), h('p', { class: 'hint' }, 'Trace over the faint character with your mouse, finger or pen.'));
    const pad = Strokes.pad(c.h, 240);
    padSec.append(pad, h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => pad.clear() }, 'Clear')));
    body.append(padSec);
    openModal(`${c.h}  ${Pinyin.numToMark(c.num)}`, body, true, () => { if (document.querySelector('.grid')) draw_browse_refresh(); });
  }

  /* create cards for a character the user already knows (long first interval) */
  function introduceKnown(id) {
    const c = byId.get(id), now = Date.now();
    S().intro[id] = now;
    for (const f of facetsFor(c)) S().cards[ckey(id, f)] = FSRS.rate(FSRS.newCard(), FSRS.R.Easy, now, fsrsOpts());
    Store.save();
  }

  /* ------------------------------------------------------------ QUESTIONS */
  function questionShell(c, facet, sub) {
    return h('div', { class: 'q' },
      h('div', { class: 'q-facet' }, FACETS[facet].icon + ' ' + FACETS[facet].name),
      sub);
  }

  /** Builds the question UI. Calls onAnswer(result) once. Returns {el, focus}. */
  function buildQuestion(c, facet, onAnswer) {
    let answered = false;
    const finish = (res) => { if (answered) return; answered = true; onAnswer(res); };
    const idk = (label) => h('button', { class: 'btn ghost', type: 'button', onclick: () => finish({ ok: false, given: '', skipped: true }) }, label || "I don't know");

    if (facet === 'py') {
      const input = h('input', { type: 'text', class: 'answer', placeholder: 'e.g. hao3  or  hǎo', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', 'aria-label': 'Pinyin with tone' });
      const preview = h('div', { class: 'preview' }, ' ');
      input.addEventListener('input', () => { preview.textContent = Pinyin.previewTyped(input.value) || ' '; });
      input.setAttribute('autocorrect', 'off'); input.setAttribute('enterkeyhint', 'done');
      // tone keys for phones (shown on touch screens only): tapping keeps the on-screen keyboard open
      const toneKey = (label, cls, fn) => h('button', { type: 'button', class: 'tone-btn ' + cls, onpointerdown: (e) => e.preventDefault(), onclick: () => { fn(); input.dispatchEvent(new Event('input')); input.focus(); } }, label);
      const tones = h('div', { class: 'tone-row', 'aria-label': 'Tone keys' },
        [1, 2, 3, 4].map((n) => toneKey(String(n), 't' + n, () => { input.value = input.value.replace(/[0-5]$/, '') + n; })),
        toneKey('neutral', 't5', () => { input.value = input.value.replace(/[0-5]$/, '') + '5'; }),
        toneKey('ü', 'tu', () => { input.value += 'ü'; }));
      const form = h('form', { class: 'ans-form', onsubmit: (e) => {
        e.preventDefault();
        const typed = input.value.trim();
        if (!typed) return;
        const r = Pinyin.checkAnswer(typed, c.readings.map((x) => x.num));
        finish({ ok: r.ok, given: typed, toneMissing: r.toneMissing });
      } }, input, preview, tones, h('div', { class: 'row center' }, h('button', { class: 'btn primary', type: 'submit' }, 'Check'), idk()));
      const el = questionShell(c, facet, h('div', null,
        h('div', { class: 'prompt-hz' }, c.h),
        h('p', { class: 'prompt' }, 'How do you say it? Type pinyin with a tone number (1–4, or none for neutral).'), form));
      return { el, focus: () => input.focus() };
    }

    if (facet === 'mean') {
      const input = h('input', { type: 'text', class: 'answer', placeholder: 'English meaning…', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'English meaning' });
      const form = h('form', { class: 'ans-form', onsubmit: (e) => {
        e.preventDefault();
        const typed = input.value.trim();
        if (!typed) return;
        const r = Quiz.checkMeaning(typed, c);
        finish({ ok: r.ok, given: typed, canOverride: !r.ok });
      } }, input, h('div', { class: 'row center' }, h('button', { class: 'btn primary', type: 'submit' }, 'Check'), idk()));
      const el = questionShell(c, facet, h('div', null,
        h('div', { class: 'prompt-hz' }, c.h),
        h('p', { class: 'prompt' }, 'What does it mean? One word or short phrase is enough.'), form));
      return { el, focus: () => input.focus() };
    }

    if (facet === 'rev') {
      const known = new Set(Object.keys(S().intro).map(Number));
      const opts = Quiz.shuffle([c, ...Quiz.lookalikes(c, CH, known, 5)]);
      let hint = false;
      const hintBox = h('div', { class: 'hintbox' });
      const hintBtn = h('button', { class: 'btn ghost small', type: 'button', onclick: () => { hint = true; hintBox.replaceChildren(pySpan(c.num)); hintBtn.remove(); } }, 'Show pinyin hint');
      const grid = h('div', { class: 'opts hz-opts' }, opts.map((o, i) => h('button', { class: 'opt', type: 'button', 'data-i': i, onclick: (e) => {
        if (answered) return;
        e.currentTarget.classList.add(o.id === c.id ? 'right' : 'wrong');
        [...grid.children].forEach((b, j) => { if (opts[j].id === c.id) b.classList.add('right'); b.disabled = true; });
        finish({ ok: o.id === c.id, given: o.h, hint });
      } }, h('span', { class: 'opt-key' }, i + 1), h('span', { class: 'opt-h' }, o.h))));
      const el = questionShell(c, facet, h('div', null,
        h('p', { class: 'prompt' }, 'Which character means'),
        h('div', { class: 'prompt-en' }, c.gloss),
        hintBox, grid, h('div', { class: 'row center' }, hintBtn, idk())));
      el._keys = (k) => { const n = +k; if (n >= 1 && n <= opts.length) grid.children[n - 1].click(); };
      return { el, focus: () => {}, keys: el._keys };
    }

    if (facet === 'listen') {
      const right = c.readings[0].num;
      const options = Quiz.listenOptions(c, CH);
      const play = () => Speech.speak(c.h, cfg().ttsRate);
      const grid = h('div', { class: 'opts py-opts' }, options.map((o, i) => h('button', { class: 'opt', type: 'button', onclick: (e) => {
        if (answered) return;
        const ok = Pinyin.canonNumeric(o) === Pinyin.canonNumeric(right);
        e.currentTarget.classList.add(ok ? 'right' : 'wrong');
        [...grid.children].forEach((b, j) => { if (Pinyin.canonNumeric(options[j]) === Pinyin.canonNumeric(right)) b.classList.add('right'); b.disabled = true; });
        finish({ ok, given: Pinyin.numToMark(o) });
      } }, h('span', { class: 'opt-key' }, i + 1), h('span', { class: 'opt-py' }, Pinyin.numToMark(o)))));
      const el = questionShell(c, facet, h('div', null,
        h('button', { class: 'play-big', type: 'button', onclick: play, 'aria-label': 'Play again' }, '🔊'),
        h('p', { class: 'prompt' }, 'Listen. Which pinyin (with tone) did you hear?'), grid, h('div', { class: 'row center' }, idk())));
      setTimeout(play, 150);
      return { el, focus: () => {}, keys: (k) => { const n = +k; if (n >= 1 && n <= options.length) grid.children[n - 1].click(); else if (k === 'p') play(); } };
    }
    throw new Error('unknown facet ' + facet);
  }

  function feedback(c, facet, res) {
    const ok = res.ok;
    const lines = [];
    const reading = c.readings.map((r, i) => [i ? ' / ' : '', pySpan(r.num)]);
    if (facet === 'py') {
      if (!ok) {
        lines.push(h('div', null, 'Answer: ', reading));
        if (res.toneMissing) lines.push(h('div', { class: 'sm' }, 'Right syllable, but the tone is part of the answer — add a tone number.'));
        else if (res.given) lines.push(h('div', { class: 'sm' }, 'You typed: ' + res.given));
      } else {
        const matched = c.readings.find((r) => Pinyin.checkAnswer(res.given, [r.num]).ok);
        if (matched && matched !== c.readings[0]) lines.push(h('div', { class: 'sm' }, 'That is a valid reading too. The most common one is ', pySpan(c.readings[0].num), '.'));
      }
    } else if (facet === 'mean') {
      if (!ok) { lines.push(h('div', null, 'Meaning: ' + c.gloss)); if (res.given) lines.push(h('div', { class: 'sm' }, 'You typed: ' + res.given)); }
    } else if (facet === 'rev') {
      if (!ok) lines.push(h('div', null, 'It is ', h('span', { class: 'hz-inline' }, c.h), ' — ', pySpan(c.num)));
      if (res.hint) lines.push(h('div', { class: 'sm' }, 'You used the pinyin hint, so this counts as "hard" at best.'));
    } else if (facet === 'listen') {
      lines.push(h('div', null, c.h, ' = ', pySpan(c.num)));
    }
    return h('div', { class: 'fb ' + (ok ? 'ok' : 'bad') }, h('div', { class: 'fb-title' }, ok ? '✓ Correct' : (res.skipped ? 'Here is the answer' : '✗ Not quite')), lines);
  }

  /* ------------------------------------------------------------ REVIEW SESSION */
  let sess = null;

  function startReview() {
    const now = Date.now();
    const lists = dueLists(now);
    const day = Store.dayStats(now);
    let rev = Quiz.shuffle(lists.rev.slice());
    if (cfg().maxReviews > 0) rev = rev.slice(0, Math.max(0, cfg().maxReviews - day.n));
    const cap = Math.max(8, cfg().newPerDay);
    const fresh = Quiz.shuffle(lists.fresh.slice()).slice(0, Math.max(0, cap - (day.fnew || 0)));
    sess = {
      main: Quiz.shuffle([...rev, ...fresh]),
      learning: new Map(lists.learn.map((x) => [ckey(x.id, x.f), x])),
      n: 0, ok: 0, wrong: [],
    };
    nextReviewCard();
  }

  function pickNext() {
    const now = Date.now();
    const today = FSRS.dayNum(now);
    const due = [...sess.learning.values()].map((x) => ({ x, card: getCard(x.id, x.f) })).filter((o) => o.card).sort((a, b) => a.card.due - b.card.due);
    if (due.length && due[0].card.due <= now) return due[0].x;
    while (sess.main.length) {
      const x = sess.main.shift();
      const card = getCard(x.id, x.f);
      if (card && card.st === 2 && cfg().buryAfter && S().bury[x.id] === today) continue;
      if (!facetsFor(byId.get(x.id)).includes(x.f)) continue;
      return x;
    }
    if (due.length && due[0].card.due <= now + 20 * MIN) return due[0].x;
    return null;
  }

  function nextReviewCard() {
    const x = pickNext();
    if (!x) return renderSummary();
    const c = byId.get(x.id);
    sess.cur = { x, c, card: getCard(x.id, x.f) || FSRS.newCard(), res: null };
    renderReviewQuestion();
  }

  function sessionFrame(inner, left, onExit) {
    const left_ = left || '';
    return h('div', { class: 'wrap narrow' },
      h('div', { class: 'sess-bar' },
        h('button', { class: 'btn ghost', onclick: () => { if (onExit) onExit(); else renderHome(); } }, '✕ End'),
        h('div', { class: 'sess-count' }, left_)),
      inner);
  }

  function counterText() {
    const now = Date.now();
    const l = [...sess.learning.values()].length;
    return `${sess.main.length} due · ${l} learning · ${sess.n} done`;
  }

  function renderReviewQuestion() {
    const { c, x } = sess.cur;
    const q = buildQuestion(c, x.f, (res) => { sess.cur.res = res; renderReviewAnswer(); });
    const box = h('div', { class: 'card qcard' }, q.el);
    setView(sessionFrame(box, counterText()));
    q.focus();
    ui.keys = (e) => { if (q.keys) q.keys(e.key); };
  }

  function renderReviewAnswer() {
    const { c, x, card, res } = sess.cur;
    const now = Date.now();
    const draw = () => {
      let allowed = res.ok ? [2, 3, 4] : [1];
      let def = res.ok ? 3 : 1;
      if (res.ok && res.hint) { allowed = [2]; def = 2; }
      const labels = { 1: 'Again', 2: 'Hard', 3: 'Good', 4: 'Easy' };
      const bar = h('div', { class: 'rate' }, [1, 2, 3, 4].map((g) => h('button', { class: 'rate-btn r' + g + (g === def ? ' def' : ''), disabled: !allowed.includes(g), onclick: () => rateCurrent(g) },
        h('span', { class: 'rl' }, labels[g]), h('span', { class: 'ri' }, allowed.includes(g) ? FSRS.previewLabel(card, g, now, fsrsOpts()) : '\u00a0'), h('span', { class: 'rk' }, g))));
      const override = !res.ok && res.canOverride ? h('button', { class: 'btn ghost', onclick: () => { res.ok = true; res.canOverride = false; draw(); } }, 'My answer was right (synonym)') : null;
      const leech = card.lapses >= 5 ? h('div', { class: 'warn' }, `⚠ Leech: you have forgotten this ${card.lapses} times. Write your own mnemonic below — a vivid personal story works best.`) : null;
      const inner = h('div', null,
        h('div', { class: 'card qcard answered' }, h('div', { class: 'q-facet' }, FACETS[x.f].icon + ' ' + FACETS[x.f].name), feedback(c, x.f, res), override, leech, renderBack(c, { compact: true, openNote: card.lapses >= 5 })),
        h('div', { class: 'sticky-bar' }, bar));
      setView(sessionFrame(inner, counterText()));
      ui.keys = (e) => {
        if (e.target && /^(TEXTAREA|INPUT)$/.test(e.target.tagName)) return;
        if (['1', '2', '3', '4'].includes(e.key)) { const g = +e.key; if (allowed.includes(g)) rateCurrent(g); }
        else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); rateCurrent(def); }
        else if (e.key === 'p') Speech.speak(c.h, cfg().ttsRate);
      };
    };
    draw();
    if (cfg().autoPlay && Speech.ready && x.f !== 'listen') Speech.speak(c.readings.length > 1 ? wordForReading(c, c.readings[0]) : c.h, cfg().ttsRate);
  }

  function rateCurrent(g) {
    const { c, x, card, res } = sess.cur;
    const now = Date.now();
    const today = FSRS.dayNum(now);
    const nc = FSRS.rate(card, g, now, fsrsOpts());
    const day = Store.dayStats(now);
    day.n++; if (g > 1) day.ok++;
    if (card.st === 0) day.fnew = (day.fnew || 0) + 1;
    if (card.st === 2 && cfg().buryAfter) S().bury[x.id] = today;
    S().cards[ckey(x.id, x.f)] = nc;
    Store.appendLog([now, x.id, x.f, g, card.st, card.last ? Math.max(0, today - FSRS.dayNum(card.last)) : 0]);
    Store.save();
    sess.n++; if (g > 1) sess.ok++; else sess.wrong.push(c);
    const k = ckey(x.id, x.f);
    if (nc.st === 1 || nc.st === 3) sess.learning.set(k, x); else sess.learning.delete(k);
    nextReviewCard();
  }

  function renderSummary() {
    const acc = sess.n ? Math.round((100 * sess.ok) / sess.n) : 0;
    const seen = new Set(sess.wrong.map((c) => c.id));
    const wrongList = [...seen].map((id) => byId.get(id));
    const view = h('div', { class: 'wrap narrow' },
      h('div', { class: 'card center-text' },
        h('div', { class: 'big-emoji' }, sess.n ? '🎉' : '👍'),
        h('h2', null, sess.n ? 'Session complete' : 'Nothing to review right now'),
        sess.n ? h('p', null, `${sess.n} cards · ${acc}% recalled`) : h('p', { class: 'hint' }, 'Come back later, or learn some new characters.'),
        wrongList.length ? h('div', null, h('h3', null, 'Needed another look'), h('div', { class: 'chips center' }, wrongList.map((c) => h('button', { class: 'chip big', onclick: () => openDetail(c.id) }, h('span', { class: 'chip-h' }, c.h), h('span', { class: 'chip-m' }, c.gloss.split(';')[0]))))) : null,
        h('div', { class: 'row center' }, h('button', { class: 'btn primary', onclick: renderHome }, 'Done'))));
    setView(view);
    ui.keys = (e) => { if (e.key === 'Enter') renderHome(); };
    sess = null;
  }

  /* ------------------------------------------------------------ LESSON (study a small batch, then quiz it) */
  let lesson = null;

  function startLesson(extra, ids) {
    const now = Date.now();
    const day = Store.dayStats(now);
    let batch = ids;
    if (!batch) {
      const quota = extra ? cfg().lessonBatch : Math.min(cfg().lessonBatch, Math.max(0, cfg().newPerDay - day.new));
      if (quota <= 0) { toast('Daily new-character limit reached. Use "Learn extra" if you want more.'); return; }
      batch = CH.filter((c) => !S().intro[c.id]).slice(0, quota).map((c) => c.id);
    }
    if (!batch.length) { toast('No more characters to learn!'); return; }
    lesson = { ids: batch.slice(), i: 0, phase: 'study', quiz: [], first: {}, done: 0, total: 0 };
    renderStudy();
  }

  function renderStudy() {
    const id = lesson.ids[lesson.i];
    const c = byId.get(id);
    const last = lesson.i === lesson.ids.length - 1;
    const inner = h('div', null,
      h('div', { class: 'card study' },
        h('div', { class: 'q-facet' }, `📖 New character ${lesson.i + 1} of ${lesson.ids.length}`),
        renderBack(c, { animate: true }),
        h('p', { class: 'hint' }, 'Take your time: say it aloud, look at the parts, and make a picture or story. Next you will be quizzed on it.')),
      h('div', { class: 'row between sticky-bar' },
        h('button', { class: 'btn ghost', disabled: lesson.i === 0, onclick: () => { lesson.i--; renderStudy(); } }, '← Back'),
        h('button', { class: 'btn', onclick: () => { skipKnown(id); } }, 'I already know this'),
        h('button', { class: 'btn primary', onclick: () => { if (last) beginQuiz(); else { lesson.i++; renderStudy(); } } }, last ? 'Start quiz →' : 'Next →')));
    setView(sessionFrame(inner, 'Lesson', () => { lesson = null; renderHome(); }));
    ui.keys = (e) => {
      if (e.target && /^(TEXTAREA|INPUT)$/.test(e.target.tagName)) return;
      if (e.key === 'Enter' || e.key === 'ArrowRight') { if (last) beginQuiz(); else { lesson.i++; renderStudy(); } }
      else if (e.key === 'ArrowLeft' && lesson.i > 0) { lesson.i--; renderStudy(); }
      else if (e.key === 'p') Speech.speak(c.h, cfg().ttsRate);
    };
    if (cfg().autoPlay && Speech.ready) Speech.speak(c.readings.length > 1 ? wordForReading(c, c.readings[0]) : c.h, cfg().ttsRate);
  }

  function skipKnown(id) {
    introduceKnown(id);
    toast(byId.get(id).h + ' marked as known — it will come back for review in a few days');
    lesson.ids = lesson.ids.filter((x) => x !== id);
    if (!lesson.ids.length) { lesson = null; return renderHome(); }
    lesson.i = Math.min(lesson.i, lesson.ids.length - 1);
    renderStudy();
  }

  function beginQuiz() {
    lesson.phase = 'quiz';
    const items = [];
    for (const id of lesson.ids) for (const f of facetsFor(byId.get(id))) items.push({ id, f });
    lesson.quiz = Quiz.shuffle(items);
    lesson.total = items.length;
    lesson.done = 0;
    lesson.first = {};
    nextQuizItem();
  }

  function nextQuizItem() {
    if (!lesson.quiz.length) return finishLesson();
    const item = lesson.quiz.shift();
    const c = byId.get(item.id);
    const k = ckey(item.id, item.f);
    const q = buildQuestion(c, item.f, (res) => {
      if (!(k in lesson.first)) lesson.first[k] = res.ok;
      renderQuizAnswer(item, c, res);
    });
    setView(sessionFrame(h('div', { class: 'card qcard' }, q.el), `Quiz · ${lesson.done}/${lesson.total} correct`, () => { lesson = null; renderHome(); }));
    q.focus();
    ui.keys = (e) => { if (q.keys) q.keys(e.key); };
  }

  function renderQuizAnswer(item, c, res) {
    const draw = () => {
      const override = !res.ok && res.canOverride ? h('button', { class: 'btn ghost', onclick: () => { res.ok = true; res.canOverride = false; lesson.first[ckey(item.id, item.f)] = true; draw(); } }, 'My answer was right (synonym)') : null;
      const go = () => {
        if (res.ok) lesson.done++;
        else { const pos = Math.min(lesson.quiz.length, 3); lesson.quiz.splice(pos, 0, item); }
        nextQuizItem();
      };
      const inner = h('div', null,
        h('div', { class: 'card qcard answered' }, h('div', { class: 'q-facet' }, FACETS[item.f].icon + ' ' + FACETS[item.f].name), feedback(c, item.f, res), override, renderBack(c, { compact: true, animate: false })),
        h('div', { class: 'sticky-bar row center' }, h('button', { class: 'btn primary xl', onclick: go }, res.ok ? 'Continue' : 'Got it — ask me again soon')));
      setView(sessionFrame(inner, `Quiz · ${lesson.done}/${lesson.total} correct`, () => { lesson = null; renderHome(); }));
      ui.keys = (e) => { if (e.target && /^(TEXTAREA|INPUT)$/.test(e.target.tagName)) return; if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } };
    };
    draw();
    if (cfg().autoPlay && Speech.ready && item.f !== 'listen' && res.ok === false) Speech.speak(c.h, cfg().ttsRate);
  }

  function finishLesson() {
    const now = Date.now();
    const day = Store.dayStats(now);
    for (const id of lesson.ids) {
      if (S().intro[id]) continue;
      const c = byId.get(id);
      S().intro[id] = now;
      day.new++;
      for (const f of facetsFor(c)) {
        const k = ckey(id, f);
        const g = lesson.first[k] === false ? FSRS.R.Again : FSRS.R.Good;
        S().cards[k] = FSRS.rate(FSRS.newCard(), g, now, fsrsOpts());
        Store.appendLog([now, id, f, g, 0, 0]);
      }
    }
    Store.save();
    const n = lesson.ids.length;
    lesson = null;
    const view = h('div', { class: 'wrap narrow' }, h('div', { class: 'card center-text' },
      h('div', { class: 'big-emoji' }, '✅'), h('h2', null, `${n} new character${n === 1 ? '' : 's'} learned`),
      h('p', null, 'They come back for a first re-test in about 10 minutes, then tomorrow, and after that at growing intervals.'),
      h('p', { class: 'hint' }, 'Tip: go for a short walk or do something else first — waiting is what makes the second recall effective.'),
      h('div', { class: 'row center' },
        h('button', { class: 'btn primary', onclick: renderHome }, 'Home'),
        h('button', { class: 'btn', onclick: () => startLesson(Store.dayStats(Date.now()).new >= cfg().newPerDay) }, 'Learn more'))));
    setView(view);
    ui.keys = (e) => { if (e.key === 'Enter') renderHome(); };
  }

  /* ------------------------------------------------------------ SETTINGS / HELP */
  function openSettings() {
    const s = cfg();
    const num = (label, key, min, max, step, help) => {
      const input = h('input', { type: 'number', min, max, step: step || 1, value: s[key], onchange: (e) => { const v = parseFloat(e.target.value); if (!isNaN(v)) { s[key] = Math.min(max, Math.max(min, v)); Store.save(); } } });
      return h('label', { class: 'field' }, h('span', null, label), input, help ? h('small', null, help) : null);
    };
    const chk = (label, get, set, help) => h('label', { class: 'field check' }, h('input', { type: 'checkbox', checked: get() ? true : null, onchange: (e) => { set(e.target.checked); Store.save(); } }), h('span', null, label), help ? h('small', null, help) : null);
    const body = h('div', { class: 'settings' },
      h('h3', null, 'Pace'),
      num('New characters per day', 'newPerDay', 1, 50, 1, '8/day finishes all 1,000 in about 125 days; see the README for the workload.'),
      num('Characters per lesson batch', 'lessonBatch', 1, 10, 1, 'Studied together, then quizzed. 5 is a good size.'),
      num('Max reviews per day (0 = no limit)', 'maxReviews', 0, 1000, 10),
      num('Target retention (0.80–0.97)', 'retention', 0.8, 0.97, 0.01, 'Higher = more reviews but fewer forgotten cards. 0.90 is the usual sweet spot.'),
      h('h3', null, 'Card types'),
      chk('🗣️ Pronunciation (type pinyin + tone)', () => s.facets.py, (v) => { s.facets.py = v; }),
      chk('💡 Meaning (type the English)', () => s.facets.mean, (v) => { s.facets.mean = v; }),
      chk('🔍 Recognition (meaning → pick the character)', () => s.facets.rev, (v) => { s.facets.rev = v; }),
      chk('👂 Listening (hear it → pick the pinyin)', () => s.facets.listen, (v) => { s.facets.listen = v; }, Speech.ready ? 'Optional extra that trains tones by ear (about 25% more reviews). Only for characters with a single reading.' : 'Needs a Mandarin voice in your browser.'),
      chk('Show only one card per character per day', () => s.buryAfter, (v) => { s.buryAfter = v; }, 'Stops one card giving away the answer to its siblings.'),
      h('h3', null, 'Display & audio'),
      chk('Color characters by tone', () => s.toneColors, (v) => { s.toneColors = v; }, 'red 1st · green 2nd · blue 3rd · purple 4th · gray neutral'),
      chk('Play audio automatically', () => s.autoPlay, (v) => { s.autoPlay = v; }),
      num('Speech speed (0.5–1.2)', 'ttsRate', 0.5, 1.2, 0.1),
      h('label', { class: 'field' }, h('span', null, 'Theme'), h('select', { onchange: (e) => { s.theme = e.target.value; applyTheme(); Store.save(); } },
        ['auto', 'light', 'dark'].map((t) => h('option', { value: t, selected: s.theme === t ? true : null }, t)))),
      h('h3', null, 'Your data'),
      h('p', { class: 'hint' }, 'Progress is stored in this browser only. Export a backup now and then (and to move to another device).'),
      h('div', { class: 'row' },
        h('button', { class: 'btn', onclick: exportData }, '⬇ Export backup'),
        h('label', { class: 'btn' }, '⬆ Import backup', h('input', { type: 'file', accept: 'application/json,.json', hidden: true, onchange: importData })),
        h('button', { class: 'btn danger', onclick: () => { if (confirm('Delete ALL progress? This cannot be undone.')) { Store.reset(); document.querySelector('.modal-bg')?._close(); } } }, 'Reset progress')));
    openModal('Settings', body, false, () => renderHome());
  }

  function exportData() {
    const blob = new Blob([Store.exportJSON()], { type: 'application/json' });
    const a = h('a', { href: URL.createObjectURL(blob), download: `hanzi-trainer-backup-${Store.dateKey(Date.now())}.json` });
    document.body.append(a); a.click(); a.remove();
    toast('Backup downloaded');
  }
  function importData(e) {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    const r = new FileReader();
    r.onload = () => {
      try {
        if (!confirm('Replace your current progress with this backup?')) return;
        Store.importJSON(String(r.result));
        applyTheme();
        document.querySelector('.modal-bg')?._close();
        toast('Backup restored');
      } catch (err) { alert('Could not import: ' + err.message); }
    };
    r.readAsText(f);
  }

  function openHelp() {
    const body = h('div', { class: 'help' },
      h('p', null, 'The app combines the techniques that learning research supports most strongly for memorising large sets of characters:'),
      h('ol', null,
        h('li', null, h('b', null, 'Most useful first. '), 'Characters are taught in order of how often they appear in real Chinese text (Jun Da’s corpus frequency list), so each new character pays off immediately.'),
        h('li', null, h('b', null, 'Small batches, then a quiz. '), 'You study 5 characters (sound, meanings, parts, example words, stroke order, audio) and are immediately tested on them. Retrieval, not re-reading, is what builds memory.'),
        h('li', null, h('b', null, 'Separate cards per character. '), 'Pronunciation (typed with tone), meaning (typed) and recognition (meaning → the right character among look-alikes), plus an optional listening card (tone discrimination by ear, switch it on in Settings). Each is scheduled independently, because recalling the sound does not guarantee recalling the meaning.'),
        h('li', null, h('b', null, 'Spaced repetition with FSRS-6. '), 'Every card has a stability and difficulty. The scheduler shows it again just before you would forget it (default: when recall probability falls to 90%), so intervals grow from minutes to days to months.'),
        h('li', null, h('b', null, 'Effortful, not passive. '), 'You type answers instead of flipping cards, so you cannot fool yourself. Wrong answers return within the same session.'),
        h('li', null, h('b', null, 'Siblings are buried. '), 'Only one card per character per day, so seeing the meaning does not give away the pronunciation card.'),
        h('li', null, h('b', null, 'Mnemonics you create. '), 'Each character shows its parts and origin hint as raw material; write your own story in the note box. Cards you keep forgetting are flagged as leeches.'),
        h('li', null, h('b', null, 'Colour by tone and write by hand. '), 'Tones are colour-coded, strokes animate in the correct order, and there is a pad for tracing.')),
      h('h3', null, 'Keys'),
      h('p', { class: 'hint' }, 'Home: R review · N learn. Question: Enter to check. Answer: 1–4 to rate, Enter/Space for the highlighted default, P to hear it. Multiple choice: 1–6. Browse: / to search.'),
      h('h3', null, 'On your phone'),
      h('p', { class: 'hint' }, 'Open the hosted address in Chrome/Safari and use “Install app” / “Add to Home Screen”. After the first visit it works offline. Your progress stays on that device and is separate from your computer’s; use Export/Import backup in Settings to move it between devices. On a touch screen the pinyin box has tone keys.'),
      h('h3', null, 'Typing pinyin'),
      h('p', { class: 'hint' }, 'Both hao3 and hǎo work. Use v or ü for ü (nv3 or nǚ). For a neutral tone type no number (de).'));
    openModal('How it works', body, true);
  }

  /* ------------------------------------------------------------ boot */
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) navigator.serviceWorker.register('sw.js').catch(() => {});
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); // ask the browser not to evict our data
  Speech.init();
  Speech.onchange = () => { if (!sess && !lesson && !document.querySelector('.modal-bg') && document.querySelector('.today')) renderHome(); };
  window.__HT = { renderHome, startReview, startLesson, Store, byId, CH, getCard, dueLists, counts }; // handy for debugging in the console
  renderHome();
})();
