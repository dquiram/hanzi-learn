/* Audio (browser speech synthesis) and stroke-order graphics (Make Me a Hanzi data). */
(function (root) {
  'use strict';

  /* ------------------------------------------------------------------ audio */
  const Speech = {
    ready: false,
    voice: null,
    init() {
      if (typeof speechSynthesis === 'undefined') return;
      const pick = () => {
        const vs = speechSynthesis.getVoices();
        const zh = vs.filter((v) => /^zh([-_]CN|[-_]Hans)?$/i.test(v.lang) || /cmn/i.test(v.lang) || /^zh/i.test(v.lang));
        const score = (v) =>
          (/^zh[-_]CN/i.test(v.lang) ? 4 : 0) + (/Natural|Online|Xiaoxiao|Yunxi|Xiaoyi/i.test(v.name) ? 3 : 0) +
          (/Google|Tingting|Ting-Ting|Mei-Jia/i.test(v.name) ? 1 : 0) + (v.localService ? 0.5 : 0);
        zh.sort((a, b) => score(b) - score(a));
        this.voice = zh[0] || null;
        this.ready = !!this.voice;
        if (this.onchange) this.onchange();
      };
      pick();
      speechSynthesis.addEventListener('voiceschanged', pick);
    },
    speak(text, rate) {
      if (!this.ready) return false;
      try {
        speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(text);
        u.voice = this.voice;
        u.lang = this.voice.lang;
        u.rate = rate || 0.8;
        speechSynthesis.speak(u);
        return true;
      } catch (e) { return false; }
    },
  };

  /* ---------------------------------------------------------- stroke order */
  const NS = 'http://www.w3.org/2000/svg';
  let uid = 0;
  const svgEl = (name, attrs) => {
    const e = document.createElementNS(NS, name);
    for (const [k, v] of Object.entries(attrs || {})) e.setAttribute(k, v);
    return e;
  };

  /**
   * Builds an SVG of a character. Returns {el, play(), showAll()} or null if no data.
   * Coordinates follow Make Me a Hanzi: 1024x1024, y axis flipped, baseline at y=900.
   */
  function strokeSvg(ch, opts) {
    opts = opts || {};
    const data = root.STROKES && root.STROKES[ch];
    if (!data) return null;
    const size = opts.size || 200;
    const id = ++uid;
    const svg = svgEl('svg', { viewBox: '0 0 1024 1024', width: size, height: size, class: 'stroke-svg', role: 'img', 'aria-label': 'Stroke order of ' + ch });

    // practice grid
    const grid = svgEl('g', { class: 'sv-grid' });
    for (const d of ['M0 0 L1024 1024', 'M1024 0 L0 1024', 'M512 0 L512 1024', 'M0 512 L1024 512']) grid.appendChild(svgEl('path', { d }));
    svg.appendChild(grid);

    const g = svgEl('g', { transform: 'scale(1, -1) translate(0, -900)' });
    const bg = svgEl('g', { class: 'sv-ghost' });
    data.s.forEach((d) => bg.appendChild(svgEl('path', { d })));
    g.appendChild(bg);

    const defs = svgEl('defs');
    const layer = svgEl('g', { class: 'sv-ink' });
    const medians = [];
    data.s.forEach((d, i) => {
      const cp = svgEl('clipPath', { id: `sv${id}-${i}` });
      cp.appendChild(svgEl('path', { d }));
      defs.appendChild(cp);
      const pts = data.m[i];
      const path = svgEl('path', {
        d: 'M ' + pts.map((p) => p.join(' ')).join(' L '),
        fill: 'none', 'stroke-width': 190, 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
        'clip-path': `url(#sv${id}-${i})`,
      });
      layer.appendChild(path);
      medians.push(path);
    });
    svg.appendChild(defs);
    g.appendChild(layer);
    svg.appendChild(g);

    // stroke numbers (shown when static)
    const nums = svgEl('g', { class: 'sv-nums' });
    data.m.forEach((pts, i) => {
      const [x, y] = pts[0];
      const t = svgEl('text', { x: x + 10, y: 900 - y - 10, 'font-size': 70 });
      t.textContent = String(i + 1);
      nums.appendChild(t);
    });
    svg.appendChild(nums);

    let anims = [];
    const cancel = () => { anims.forEach((a) => a.cancel()); anims = []; };
    const lens = () => medians.map((p) => (p.getTotalLength ? p.getTotalLength() : 600));

    const api = {
      el: svg,
      showAll(withNumbers) {
        cancel();
        medians.forEach((p) => { p.style.strokeDasharray = 'none'; p.style.strokeDashoffset = '0'; });
        nums.style.display = withNumbers ? 'block' : 'none';
      },
      play() {
        cancel();
        nums.style.display = 'none';
        const L = lens();
        let delay = 150;
        medians.forEach((p, i) => {
          const len = L[i] + 5;
          p.style.strokeDasharray = String(len);
          p.style.strokeDashoffset = String(len);
          const dur = Math.max(260, Math.min(750, len * 1.1));
          if (p.animate) {
            const a = p.animate([{ strokeDashoffset: len }, { strokeDashoffset: 0 }], { duration: dur, delay, fill: 'forwards', easing: 'ease-in-out' });
            anims.push(a);
          } else p.style.strokeDashoffset = '0';
          delay += dur + 120;
        });
        return delay;
      },
    };
    if (opts.animate) setTimeout(() => api.play(), 80);
    else api.showAll(opts.numbers);
    return api;
  }

  /** Simple freehand practice pad: draw over a faint copy of the character. */
  function practicePad(ch, size) {
    size = size || 260;
    const wrap = document.createElement('div');
    wrap.className = 'pad';
    wrap.style.width = wrap.style.height = size + 'px';
    const ghost = strokeSvg(ch, { size });
    if (ghost) { ghost.el.classList.add('pad-ghost'); ghost.showAll(false); wrap.appendChild(ghost.el); }
    const cv = document.createElement('canvas');
    const dpr = window.devicePixelRatio || 1;
    cv.width = cv.height = size * dpr;
    cv.style.width = cv.style.height = size + 'px';
    wrap.appendChild(cv);
    const ctx = cv.getContext('2d');
    ctx.scale(dpr, dpr);
    ctx.lineWidth = 7; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--ink').trim() || '#222';
    let drawing = false, last = null;
    const pos = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    cv.addEventListener('pointerdown', (e) => { drawing = true; last = pos(e); cv.setPointerCapture(e.pointerId); e.preventDefault(); });
    cv.addEventListener('pointermove', (e) => {
      if (!drawing) return;
      const p = pos(e);
      ctx.beginPath(); ctx.moveTo(last[0], last[1]); ctx.lineTo(p[0], p[1]); ctx.stroke();
      last = p;
    });
    const up = () => { drawing = false; };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
    wrap.clear = () => ctx.clearRect(0, 0, size, size);
    return wrap;
  }

  root.Speech = Speech;
  root.Strokes = { svg: strokeSvg, pad: practicePad };
})(typeof window !== 'undefined' ? window : globalThis);
