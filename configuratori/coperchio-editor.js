// ============================================================================
// Coperchio TM6 / TM7 · l'editor libero di scritte e immagini (come quello
// del generatore): vista dall'alto del piano vero, si trascinano gli elementi,
// maniglia in basso a destra per la grandezza, maniglia tonda per girarli,
// guide al centro. E le «idee pronte» (preset) con le miniature.
// ============================================================================
import { fil, cleanText } from '../js/config.js';
import { APP_FONTS, DEFAULT_FONT, loadFont, fontReady } from './coperchio-font.js';
// nome del carattere (nell'immagine anteprima.png) e descrizione tra parentesi, come nel generatore
const fontDesc = (f) => (f.label.match(/\(([^)]*)\)/) || [])[1] || '';
const fontSample = (i) => `<span class="led-fsample" style="--fi:${i}" aria-hidden="true"></span>`;
import { esc, toast } from '../js/site.js';
import {
  DIMS, FacePainter, IMAGES, MAX_ITEMS, MAX_TEXT, clipArea, drawItem, itemCorners, itemHalf, loadImageFile, marginOf, platePath,
} from './coperchio-faccia.js';

export const newId = () => Math.random().toString(36).slice(2, 8);
const ICON = {
  text: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 6V4h14v2M12 4v16M9 20h6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  img: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3" fill="none" stroke="currentColor" stroke-width="2"/><path d="M4 17l5-5 4 4 2-2 5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><circle cx="16" cy="9" r="1.8" fill="currentColor"/></svg>',
  ch: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v18M7 8l-4 4 4 4M17 8l4 4-4 4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  cv: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12h18M8 7l4-4 4 4M8 17l4 4 4-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  dup: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M16 5.5V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h.5" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
  del: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};
const fmt = (v) => String(+(+v).toFixed(1)).replace('.', ',');
const itemName = (it, i, items) => (it.kind === 'text'
  ? (it.text || 'Scritta vuota')
  : `Immagine ${items.filter((x) => x.kind !== 'text').indexOf(it) + 1}`);

// ============================================================================ editor
export function layoutControl() {
  return {
    key: 'items', type: 'custom', label: 'Scritte e disegni', wide: true,
    html: (id) => `
      <div class="ctl-head"><span class="ctl-label" id="${id}-l">Scritte e disegni <span class="ctl-sub">spostali come vuoi</span></span><span class="ctl-val" data-val></span></div>
      <div class="led">
        <div class="led-stage">
          <canvas class="led-cv" tabindex="0" role="application" aria-labelledby="${id}-l" aria-describedby="${id}-h"></canvas>
          <p class="led-hint" id="${id}-h">Trascina per spostare · <b>↘</b> per la grandezza · <b>⟳</b> per girare</p>
        </div>
        <div class="led-bar" data-bar></div>
        <div class="led-props" data-props></div>
        <input type="file" accept="image/png,image/svg+xml,.png,.svg" hidden data-file>
      </div>`,
    mount(el, ctx) { el._led = new LayoutEditor(el, ctx); },
    render(el, st, key) { el._led?.render(st, key); },
  };
}

class LayoutEditor {
  constructor(el, ctx) {
    this.el = el; this.ctx = ctx;
    this.cv = el.querySelector('.led-cv');
    this.g = this.cv.getContext('2d');
    this.bar = el.querySelector('[data-bar]');
    this.props = el.querySelector('[data-props]');
    this.file = el.querySelector('[data-file]');
    this.painter = new FacePainter({ maxPx: 1600, pxmm: 6, surface: false, sparkle: false });
    this.sel = ctx.state.items[0]?.id || null;
    this.drag = null; this.guides = { x: false, y: false }; this.propsSig = '';
    this.replaceFor = null;
    this.pad = 7; // mm attorno al pezzo
    this._bind();
    new ResizeObserver(() => this._resize()).observe(this.cv.parentElement);
    this._resize();
    this.render(ctx.state);
  }
  get st() { return this.ctx.state; }
  get items() { return this.st.items; }
  get cur() { return this.items.find((it) => it.id === this.sel) || null; }
  get M() { return DIMS[this.st.model] || DIMS.tm7; }

  // ---------------------------------------------------------------- misure
  _resize() {
    const M = this.M, w = this.cv.parentElement.clientWidth || 300;
    const h = Math.round((w * (M.Do + 2 * this.pad)) / (M.Wo + 2 * this.pad));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.cv.style.height = h + 'px';
    if (this.cv.width !== Math.round(w * dpr) || this.cv.height !== Math.round(h * dpr)) {
      this.cv.width = Math.round(w * dpr); this.cv.height = Math.round(h * dpr);
    }
    this.k = w / (M.Wo + 2 * this.pad); // px css per mm
    this.dpr = dpr; this.cssW = w; this.cssH = h;
    this.painter.maxPx = Math.min(1600, Math.round(w * dpr * 1.2));
    this.painter.M = null; // nuove misure: il foglio si rifà
    this._queue();
  }
  _toMM(e) {
    const r = this.cv.getBoundingClientRect();
    return [(e.clientX - r.left - this.cssW / 2) / this.k, -(e.clientY - r.top - this.cssH / 2) / this.k];
  }
  _local(it, p) {
    const a = (-(it.rot || 0) * Math.PI) / 180, dx = p[0] - it.x, dy = p[1] - it.y;
    return [dx * Math.cos(a) - dy * Math.sin(a), dx * Math.sin(a) + dy * Math.cos(a)];
  }
  _handles(it) {
    const { hw, hh } = itemHalf(it), a = ((it.rot || 0) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
    const P = (x, y) => [it.x + x * c - y * s, it.y + x * s + y * c];
    const padMM = 1.2, rot = 22 / this.k;
    return { scale: P(hw + padMM, -hh - padMM), rot: P(0, hh + padMM + rot), top: P(0, hh + padMM) };
  }

  // ---------------------------------------------------------------- cambia gli elementi
  _commit(items, draft = false) {
    this.ctx.set('items', items, { draft });
  }
  _update(id, patch, draft = false) {
    this._commit(this.items.map((it) => (it.id === id ? { ...it, ...patch } : it)), draft);
  }
  _select(id) { this.sel = id; this.propsSig = ''; this.render(this.st); }
  addText() {
    if (this.items.length >= MAX_ITEMS) return toast(`Al massimo ${MAX_ITEMS} elementi.`);
    const M = this.M, ys = this.items.map((it) => it.y);
    const y = this.items.length ? Math.max(-M.Do / 2 + 22, Math.min(...ys) - 24) : 0;
    const it = { id: newId(), kind: 'text', text: 'Mila', font: DEFAULT_FONT, size: M === DIMS.tm6 ? 18 : 24, x: M.knob ? -3.5 : 0, y, rot: 0, color: 'c2' };
    this.sel = it.id; this.propsSig = '';
    this._commit([...this.items, it]);
    setTimeout(() => { const i = this.props.querySelector('[data-p=text]'); i?.focus(); i?.select(); }, 30);
  }
  addImage(forId = null) {
    if (!forId && this.items.length >= MAX_ITEMS) return toast(`Al massimo ${MAX_ITEMS} elementi.`);
    this.replaceFor = forId;
    this.file.value = '';
    this.file.click();
  }
  async _onFile() {
    const f = this.file.files?.[0];
    if (!f) return;
    try {
      const rec = await loadImageFile(f);
      const M = this.M;
      if (this.replaceFor && this.items.some((it) => it.id === this.replaceFor)) {
        const old = this.items.find((it) => it.id === this.replaceFor);
        IMAGES.set(old.id, rec);
        this._update(old.id, { h: Math.round(old.w * rec.aspect * 2) / 2, name: rec.name });
      } else {
        const id = newId();
        IMAGES.set(id, rec);
        let w = Math.round(Math.min(M.Wo * 0.3, (M.Do * 0.42) / rec.aspect));
        w = Math.max(10, w);
        const texts = this.items.filter((it) => it.kind === 'text');
        const y = texts.length ? -M.Do * 0.24 : 0;
        const it = { id, kind: 'img', w, h: Math.round(w * rec.aspect * 2) / 2, x: M.knob ? -3.5 : 0, y, rot: 0, color: 'c2', name: rec.name };
        this.sel = id; this.propsSig = '';
        this._commit([...this.items, it]);
      }
      toast('Immagine aggiunta. Per Etsy usa il pulsante «Scarica il file da caricare su Etsy», vicino al codice.');
    } catch (e) { toast(e.message || 'Non riesco ad aprire questa immagine.'); }
    this.replaceFor = null;
  }
  remove(id) {
    const next = this.items.filter((it) => it.id !== id);
    this.sel = next[next.length - 1]?.id || null; this.propsSig = '';
    this._commit(next);
  }
  duplicate(it) {
    if (this.items.length >= MAX_ITEMS) return toast(`Al massimo ${MAX_ITEMS} elementi.`);
    const id = newId();
    if (IMAGES.has(it.id)) IMAGES.set(id, IMAGES.get(it.id));
    const copy = { ...it, id, x: Math.round((it.x + 8) * 2) / 2, y: Math.round((it.y - 8) * 2) / 2 };
    this.sel = id; this.propsSig = '';
    this._commit([...this.items, copy]);
  }

  // ---------------------------------------------------------------- puntatore
  _bind() {
    const cv = this.cv;
    cv.addEventListener('pointerdown', (e) => this._down(e));
    cv.addEventListener('pointermove', (e) => this._move(e));
    cv.addEventListener('pointerup', (e) => this._up(e));
    cv.addEventListener('pointercancel', (e) => this._up(e));
    cv.addEventListener('keydown', (e) => this._key(e));
    this.file.addEventListener('change', () => this._onFile());
    this.bar.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.sel) this._select(b.dataset.sel);
      else if (b.dataset.add === 'text') this.addText();
      else if (b.dataset.add === 'img') this.addImage();
    });
    this.props.addEventListener('click', (e) => {
      const b = e.target.closest('button'), it = this.cur;
      if (!b || !it) return;
      const a = b.dataset.a;
      if (a === 'font') {
        const fi = +b.dataset.v;
        this._update(it.id, { font: fi, legacyFont: undefined });
        if (!fontReady(fi)) { this.props.classList.add('is-loading'); loadFont(fi).finally(() => this.props.classList.remove('is-loading')); }
        const d = b.closest('details');
        if (d) d.open = false;
      }
      else if (a === 'color') this._update(it.id, { color: b.dataset.v });
      else if (a === 'cx') this._update(it.id, { x: 0 });
      else if (a === 'cy') this._update(it.id, { y: 0 });
      else if (a === 'dup') this.duplicate(it);
      else if (a === 'del') this.remove(it.id);
      else if (a === 'img') this.addImage(it.id);
    });
    this.props.addEventListener('input', (e) => {
      const t = e.target, it = this.cur;
      if (!it) return;
      if (t.dataset.p === 'text') this._update(it.id, { text: cleanText(t.value, MAX_TEXT) });
      else if (t.dataset.p === 'size') {
        const v = +t.value;
        this._update(it.id, it.kind === 'text' ? { size: v } : { w: v, h: Math.round(v * (it.h / it.w) * 2) / 2 }, true);
      } else if (t.dataset.p === 'rot') this._update(it.id, { rot: +t.value }, true);
    });
    this.props.addEventListener('change', (e) => {
      if (e.target.type === 'range') this._commit(this.items);
    });
  }
  _down(e) {
    const p = this._toMM(e), tol = 16 / this.k;
    let hit = null, mode = 'move';
    const cur = this.cur;
    if (cur) {
      const h = this._handles(cur);
      if (Math.hypot(p[0] - h.rot[0], p[1] - h.rot[1]) < tol) { hit = cur; mode = 'rotate'; }
      else if (Math.hypot(p[0] - h.scale[0], p[1] - h.scale[1]) < tol) { hit = cur; mode = 'scale'; }
    }
    if (!hit) {
      for (let i = this.items.length - 1; i >= 0; i--) {
        const it = this.items[i], { hw, hh } = itemHalf(it), [lx, ly] = this._local(it, p), pad = 3 / this.k + 1;
        if (Math.abs(lx) <= hw + pad && Math.abs(ly) <= hh + pad) { hit = it; break; }
      }
    }
    if (!hit) { if (this.sel) this._select(null); return; }
    e.preventDefault();
    if (this.sel !== hit.id) this._select(hit.id);
    this.drag = { id: hit.id, mode, p0: p, it0: { ...hit }, moved: false };
    this.cv.setPointerCapture?.(e.pointerId);
    this.cv.focus({ preventScroll: true });
  }
  _move(e) {
    const g = this.drag;
    if (!g) {
      // cursore: mano sopra gli elementi
      const p = this._toMM(e);
      const over = this.items.some((it) => { const { hw, hh } = itemHalf(it), [lx, ly] = this._local(it, p); return Math.abs(lx) <= hw + 1 && Math.abs(ly) <= hh + 1; });
      this.cv.style.cursor = over ? 'move' : 'default';
      return;
    }
    const p = this._toMM(e), it = g.it0;
    g.moved = true;
    if (g.mode === 'move') {
      const snap = (v) => Math.round(v * 2) / 2;
      let x = snap(it.x + p[0] - g.p0[0]), y = snap(it.y + p[1] - g.p0[1]);
      const sx = !e.shiftKey && Math.abs(x) <= 2, sy = !e.shiftKey && Math.abs(y) <= 2;
      if (sx) x = 0;
      if (sy) y = 0;
      const lim = (v, m) => Math.max(-m, Math.min(m, v));
      x = lim(x, this.M.Wo / 2 + 20); y = lim(y, this.M.Do / 2 + 20);
      this.guides = { x: sx, y: sy };
      this._update(it.id, { x, y }, true);
    } else if (g.mode === 'scale') {
      const d0 = Math.hypot(g.p0[0] - it.x, g.p0[1] - it.y) || 1, d1 = Math.hypot(p[0] - it.x, p[1] - it.y);
      const k = Math.max(0.05, d1 / d0);
      if (it.kind === 'text') this._update(it.id, { size: Math.round(Math.min(200, Math.max(2, it.size * k)) * 2) / 2 }, true);
      else {
        const w = Math.round(Math.min(400, Math.max(3, it.w * k)) * 2) / 2;
        this._update(it.id, { w, h: Math.round(w * (it.h / it.w) * 2) / 2 }, true);
      }
    } else if (g.mode === 'rotate') {
      const a0 = Math.atan2(g.p0[1] - it.y, g.p0[0] - it.x), a1 = Math.atan2(p[1] - it.y, p[0] - it.x);
      let rot = (it.rot || 0) + ((a1 - a0) * 180) / Math.PI;
      rot = ((((rot + 180) % 360) + 360) % 360) - 180;
      rot = e.shiftKey ? Math.round(rot / 15) * 15 : Math.round(rot);
      for (const s of [-180, -90, 0, 90, 180]) if (Math.abs(rot - s) <= 3) rot = s;
      if (rot === -180) rot = 180;
      this._update(it.id, { rot }, true);
    }
  }
  _up() {
    if (!this.drag) return;
    const moved = this.drag.moved;
    this.drag = null;
    this.guides = { x: false, y: false };
    if (moved) this._commit(this.items);
    else this._queue();
  }
  _key(e) {
    const it = this.cur;
    if (!it) return;
    const step = e.shiftKey ? 5 : 0.5;
    const mv = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key];
    if (mv) { e.preventDefault(); this._update(it.id, { x: it.x + mv[0], y: it.y + mv[1] }); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); this.remove(it.id); }
  }

  // ---------------------------------------------------------------- disegno
  render(st, key) {
    if (key === 'model') this._resize();
    if (this.sel && !this.items.some((it) => it.id === this.sel)) this.sel = this.items[this.items.length - 1]?.id || null;
    this._bar();
    this._props();
    const v = this.el.querySelector('[data-val]');
    if (v) v.textContent = `${this.items.length}/${MAX_ITEMS}`;
    this._queue();
  }
  _queue() {
    if (this._q) return;
    this._q = requestAnimationFrame(() => { this._q = 0; this._draw(); });
  }
  _draw() {
    const g = this.g, M = this.M, st = this.st, k = this.k * this.dpr;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.cv.width, this.cv.height);
    g.setTransform(k, 0, 0, -k, this.cv.width / 2, this.cv.height / 2); // mm, y verso l'alto
    // ombra e pezzo
    g.save();
    g.shadowColor = 'rgba(0,0,0,.45)'; g.shadowBlur = 14 * this.dpr; g.shadowOffsetY = 5 * this.dpr;
    platePath(g, M); g.fillStyle = fil(st.base).hex; g.fill();
    g.restore();
    this.painter.paint(st);
    g.save();
    platePath(g, M); g.clip();
    g.scale(1, -1);
    g.imageSmoothingQuality = 'high';
    g.drawImage(this.painter.F, -M.Wo / 2, -M.Do / 2, M.Wo, M.Do);
    g.restore();
    // zona utile (oltre la linea non si stampa)
    const m = marginOf(st);
    g.save();
    g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 1 / this.k; g.setLineDash([4 / this.k, 4 / this.k]);
    g.globalCompositeOperation = 'difference';
    const w = M.Wo - 2 * m, h = M.Do - 2 * m;
    g.beginPath(); g.roundRect(-w / 2, -h / 2, w, h, Math.max(0, M.Ro - m));
    if (M.knob) { g.save(); g.beginPath(); g.rect(-M.Wo, -M.Do, 2 * M.Wo, 2 * M.Do); g.arc(M.knob.x, M.knob.y, M.knob.r + m, 0, Math.PI * 2); g.clip('evenodd'); g.beginPath(); g.roundRect(-w / 2, -h / 2, w, h, Math.max(0, M.Ro - m)); g.stroke(); g.restore();
      g.save(); g.beginPath(); g.roundRect(-w / 2, -h / 2, w, h, Math.max(0, M.Ro - m)); g.clip(); g.beginPath(); g.arc(M.knob.x, M.knob.y, M.knob.r + m, 0, Math.PI * 2); g.stroke(); g.restore(); }
    else g.stroke();
    g.restore();
    // guide del centro
    if (this.guides.x || this.guides.y) {
      g.save(); g.strokeStyle = '#f3cb8e'; g.lineWidth = 1.4 / this.k;
      if (this.guides.x) { g.beginPath(); g.moveTo(0, -M.Do / 2); g.lineTo(0, M.Do / 2); g.stroke(); }
      if (this.guides.y) { g.beginPath(); g.moveTo(-M.Wo / 2, 0); g.lineTo(M.Wo / 2, 0); g.stroke(); }
      g.restore();
    }
    // contorni degli elementi; maniglie su quello scelto
    for (const it of this.items) {
      if (it.kind === 'text' && !it.text) continue;
      const on = it.id === this.sel, P = itemCorners(it, on ? 1.2 : 0.8);
      g.save();
      g.beginPath(); P.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath();
      g.lineWidth = (on ? 1.6 : 1) / this.k;
      g.setLineDash(on ? [] : [3 / this.k, 3 / this.k]);
      g.strokeStyle = on ? '#f3cb8e' : 'rgba(255,255,255,.35)';
      g.stroke();
      g.restore();
    }
    const cur = this.cur;
    if (cur && !(cur.kind === 'text' && !cur.text)) {
      const h = this._handles(cur), r = 8 / this.k;
      g.save();
      g.strokeStyle = '#f3cb8e'; g.lineWidth = 1.4 / this.k;
      g.beginPath(); g.moveTo(...h.top); g.lineTo(...h.rot); g.stroke();
      for (const [pt, kind] of [[h.rot, 'rot'], [h.scale, 'scale']]) {
        g.beginPath(); g.arc(pt[0], pt[1], r, 0, Math.PI * 2);
        g.fillStyle = '#f3cb8e'; g.fill();
        g.lineWidth = 1.6 / this.k; g.strokeStyle = '#0b1411'; g.stroke();
        // simbolo
        g.save(); g.translate(pt[0], pt[1]); g.strokeStyle = '#0b1411'; g.lineWidth = 1.5 / this.k; g.lineCap = 'round';
        if (kind === 'rot') { g.beginPath(); g.arc(0, 0, r * 0.5, 0.6, Math.PI * 1.75); g.stroke(); }
        else { const q = r * 0.45; g.rotate(((cur.rot || 0) * Math.PI) / 180); g.beginPath(); g.moveTo(-q, q); g.lineTo(q, -q); g.moveTo(q * 0.1, -q); g.lineTo(q, -q); g.lineTo(q, -q * 0.1); g.stroke(); }
        g.restore();
      }
      g.restore();
    }
  }

  // ---------------------------------------------------------------- pannello sotto
  _bar() {
    const items = this.items, full = items.length >= MAX_ITEMS;
    const sig = items.map((it) => it.id + ':' + (it.kind === 'text' ? it.text : 'i')).join('|') + '#' + this.sel;
    if (sig === this._barSig) return;
    this._barSig = sig;
    this.bar.innerHTML = items.map((it, i) => `
      <button type="button" class="led-chip ${it.kind !== 'text' ? 'is-img' : ''}" data-sel="${it.id}" aria-pressed="${it.id === this.sel}">
        ${it.kind === 'text' ? '' : ICON.img}<span>${esc(itemName(it, i, items))}</span></button>`).join('')
      + `<button type="button" class="led-add" data-add="text" ${full ? 'disabled' : ''}>${ICON.text} Scritta</button>`
      + `<button type="button" class="led-add" data-add="img" ${full ? 'disabled' : ''}>${ICON.img} Immagine</button>`;
  }
  _props() {
    const it = this.cur, st = this.st;
    const sig = it ? `${it.id}|${it.kind}|${IMAGES.has(it.id)}` : 'none:' + this.items.length;
    if (sig !== this.propsSig) {
      this.propsSig = sig;
      if (!it) {
        this.props.innerHTML = this.items.length
          ? '<p class="led-empty">Tocca una scritta o un\'immagine sul coperchio per cambiarla.</p>'
          : '<p class="led-empty">Il coperchio è senza scritte: aggiungine una, o un\'immagine tua.</p>';
        return;
      }
      const M = this.M, isText = it.kind === 'text', img = IMAGES.get(it.id);
      this.props.innerHTML = `
        ${isText ? `<input class="inp led-text" data-p="text" type="text" maxlength="${MAX_TEXT}" autocomplete="off" autocapitalize="words" spellcheck="false" enterkeyhint="done" placeholder="Scrivi qui" aria-label="Testo della scritta">
        <details class="led-fontpick">
          <summary><span class="led-fcur" data-fcur></span><span class="led-fmore">Cambia carattere</span></summary>
          <div class="led-fonts" role="radiogroup" aria-label="Carattere (gli stessi 20 del laboratorio)">${APP_FONTS.map((f, i) => `<button type="button" role="radio" data-a="font" data-v="${i}" aria-label="${esc(f.label)}" title="${esc(f.label)}">${fontSample(i)}<small>${esc(fontDesc(f))}</small></button>`).join('')}</div>
        </details>`
        : `<div class="led-imgrow">${img ? `<span class="led-imgname">${ICON.img} ${esc(img.name)}</span>` : `<span class="led-imgname is-missing">${ICON.img} Immagine da ricaricare</span>`}
           <button type="button" class="btn btn-small btn-ghost-dark" data-a="img">${img ? 'Cambia immagine' : 'Carica il file'}</button></div>
           <p class="led-note">L'immagine resta sul tuo dispositivo: nel codice c'è solo dove l'hai messa. Per Etsy, il pulsante «Scarica il file da caricare su Etsy» (vicino al codice) mette immagini e codice in un solo file.</p>`}
        <label class="led-rng"><span>${isText ? 'Grandezza' : 'Larghezza'}</span><input type="range" data-p="size" min="${isText ? 4 : 5}" max="${isText ? Math.round(M.Do * 0.55) : Math.round(M.Wo * 0.9)}" step="0.5"><output data-o="size"></output></label>
        <label class="led-rng"><span>Rotazione</span><input type="range" data-p="rot" min="-180" max="180" step="1"><output data-o="rot"></output></label>
        <div class="led-colors" role="radiogroup" aria-label="Colore">
          <button type="button" role="radio" data-a="color" data-v="c2"><i data-sw="c2"></i>Colore scritte</button>
          <button type="button" role="radio" data-a="color" data-v="c3"><i data-sw="c3"></i>Terzo colore</button>
        </div>
        <div class="led-acts">
          <button type="button" class="chip" data-a="cx" title="Centra in orizzontale">${ICON.ch}<span>Centra</span></button>
          <button type="button" class="chip" data-a="cy" title="Centra in verticale">${ICON.cv}<span>Centra</span></button>
          <button type="button" class="chip" data-a="dup">${ICON.dup}<span>Duplica</span></button>
          <button type="button" class="chip chip-del" data-a="del">${ICON.del}<span>Togli</span></button>
        </div>`;
    }
    if (!it) return;
    const q = (s) => this.props.querySelector(s);
    const t = q('[data-p=text]');
    if (t && document.activeElement !== t && t.value !== it.text) t.value = it.text;
    const size = it.kind === 'text' ? it.size : it.w;
    const sr = q('[data-p=size]');
    if (sr && document.activeElement !== sr) sr.value = size;
    q('[data-o=size]').textContent = `${fmt(size)} mm`;
    const rr = q('[data-p=rot]');
    if (rr && document.activeElement !== rr) rr.value = it.rot || 0;
    q('[data-o=rot]').textContent = `${it.rot || 0}°`;
    this.props.querySelectorAll('[data-a=font]').forEach((b) => b.setAttribute('aria-checked', String(+b.dataset.v === it.font)));
    const fc = q('[data-fcur]');
    if (fc && fc._f !== it.font) { fc._f = it.font; const f = APP_FONTS[it.font] || APP_FONTS[DEFAULT_FONT]; fc.innerHTML = `${fontSample(it.font)}<small>Carattere: ${esc(f.name)} · ${esc(fontDesc(f))}</small>`; }
    this.props.querySelectorAll('[data-a=color]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.v === (it.color === 'c3' ? 'c3' : 'c2'))));
    q('[data-sw=c2]').style.background = fil(st.ink).hex;
    q('[data-sw=c3]').style.background = fil(st.ink3).hex;
    q('[data-a=cx]').toggleAttribute('aria-pressed', false);
  }
}

// ============================================================================ idee pronte
export function presetsControl(list, apply) {
  let painter = null;
  return {
    key: '_preset', type: 'custom', label: 'Parti da un\'idea', wide: true,
    html: (id) => `<div class="ctl-head"><span class="ctl-label" id="${id}-l">Parti da un'idea</span><span class="ctl-val" data-val></span></div>
      <div class="presets" role="list" aria-labelledby="${id}-l" data-list></div>`,
    mount(el, ctx) {
      el.addEventListener('click', (e) => {
        const b = e.target.closest('[data-preset]');
        if (!b) return;
        const p = list(ctx.state).find((x) => x.id === b.dataset.preset);
        if (!p) return;
        ctx.patch(apply(ctx.state, p));
        el.querySelectorAll('[data-preset]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        el.querySelector('[data-val]').textContent = p.name;
      });
    },
    render(el, st, key) {
      const box = el.querySelector('[data-list]');
      const ps = list(st), sig = st.model + ':' + ps.map((p) => p.id).join(',');
      if (box._sig === sig) return;
      box._sig = sig;
      box.innerHTML = ps.map((p) => `<button type="button" role="listitem" class="preset" data-preset="${p.id}" aria-pressed="false"><canvas width="180" height="122" aria-hidden="true"></canvas><span>${esc(p.name)}</span></button>`).join('');
      el.querySelector('[data-val]').textContent = '';
      painter ||= new FacePainter({ maxPx: 420, pxmm: 2.4, surface: false, sparkle: false });
      // le miniature si disegnano una alla volta, senza bloccare la pagina
      const todo = [...box.querySelectorAll('canvas')].map((c, i) => [c, ps[i]]);
      const step = () => {
        const next = todo.shift();
        if (!next || box._sig !== sig) return;
        const [cv, p] = next, s = apply({ ...st, items: st.items.map((x) => ({ ...x })) }, p);
        const M = DIMS[s.model] || DIMS.tm7, g = cv.getContext('2d');
        painter.paint(s);
        const k = Math.min((cv.width - 14) / M.Wo, (cv.height - 14) / M.Do);
        g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height);
        g.setTransform(k, 0, 0, -k, cv.width / 2, cv.height / 2);
        g.save(); g.shadowColor = 'rgba(0,0,0,.5)'; g.shadowBlur = 8; g.shadowOffsetY = 3;
        platePath(g, M); g.fillStyle = fil(s.base).hex; g.fill(); g.restore();
        g.save(); platePath(g, M); g.clip(); g.scale(1, -1); g.imageSmoothingQuality = 'high';
        g.drawImage(painter.F, -M.Wo / 2, -M.Do / 2, M.Wo, M.Do); g.restore();
        (window.requestIdleCallback || requestAnimationFrame)(step);
      };
      step();
    },
  };
}
