// ============================================================================
// Coperchio TM6 / TM7 · la faccia disegnata: motivo, cornice, scritte e
// immagini libere, con le stesse regole del generatore (coverDecoration):
//  - il disegno sta almeno «margin» mm dentro il bordo (minimo 3 mm);
//  - la cornice è larga frameW, poi il motivo rientra di frameW + max(2, frameW);
//  - attorno a scritte e immagini resta «textGap» mm libero (motivo e cornice si fermano);
//  - una scritta sopra un'immagine ha lo spazio libero anche verso l'immagine;
//  - pois e fiocchi restano interi: vicino alle scritte si tolgono del tutto.
// Coordinate in mm, origine al centro, y verso l'alto (come il generatore).
// ============================================================================
import { FONTS, fil } from '../js/config.js';
import { paintSparkle, grainCanvas } from '../js/cover3d.js';
import { DIMS, MIN_MARGIN, patternGeometry, sdPlate } from './coperchio-motivi.js';

export { DIMS };
export const BOLD = 0.3; // il generatore ingrossa le scritte di 0,3 mm (bold: 0.3)
export const MAX_ITEMS = 6;
export const MAX_TEXT = 24;

// ---------------------------------------------------------------------------- caratteri
const mcv = typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null;
const inkCache = new Map();
/** Riquadro dell'inchiostro di una scritta, misurato a 100 px (sinistra, destra, sopra, sotto) */
export function inkBox(text, font) {
  const f = FONTS[font] || FONTS[0];
  const key = font + '|' + text + '|' + (document.fonts?.status || '');
  let m = inkCache.get(key);
  if (!m) {
    mcv.font = `${f.weight} 100px ${f.family}`;
    mcv.textAlign = 'left'; mcv.textBaseline = 'alphabetic';
    const t = mcv.measureText(text);
    m = { L: t.actualBoundingBoxLeft, R: t.actualBoundingBoxRight, A: t.actualBoundingBoxAscent, D: t.actualBoundingBoxDescent };
    inkCache.set(key, m);
    if (inkCache.size > 400) inkCache.delete(inkCache.keys().next().value);
  }
  return m;
}
export const capOf = (font) => (FONTS[font] || FONTS[0]).cap || 0.72;

/** Metà larghezza e metà altezza dell'elemento (prima della rotazione), in mm */
export function itemHalf(it) {
  if (it.kind === 'text') {
    if (!it.text) return { hw: 0, hh: 0 };
    const m = inkBox(it.text, it.font), k = it.size / capOf(it.font) / 100;
    return { hw: ((m.L + m.R) / 2) * k + BOLD, hh: ((m.A + m.D) / 2) * k + BOLD };
  }
  return { hw: it.w / 2, hh: it.h / 2 };
}
/** I quattro angoli dell'elemento al suo posto (y verso l'alto) */
export function itemCorners(it, pad = 0) {
  const { hw, hh } = itemHalf(it), a = ((it.rot || 0) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => {
    const x = u * (hw + pad), y = v * (hh + pad);
    return [it.x + x * c - y * s, it.y + x * s + y * c];
  });
}
/** Grandezza di una scritta (altezza maiuscole) che sta in larghezza maxW con il corpo «em» */
export function fitTextSize(text, font, em, maxW) {
  const m = inkBox(text, font);
  let e = em;
  const w = ((m.L + m.R) / 100) * e;
  if (w > maxW) e *= maxW / w;
  return Math.round(e * capOf(font) * 2) / 2;
}

// ---------------------------------------------------------------------------- immagini del cliente
// Restano solo nel browser: nel codice c'è dove sta l'immagine, non l'immagine.
export const IMAGES = new Map(); // id → { mask (canvas bianco con alfa, ritagliato), aspect, name, tints: Map }

/** Legge un PNG o un SVG e ne fa una sagoma (canale alfa, o i tratti scuri se il fondo è pieno) */
export function loadImageFile(file) {
  return new Promise((resolve, reject) => {
    const okType = /image\/(png|svg\+xml)/.test(file.type) || /\.(png|svg)$/i.test(file.name);
    if (!okType) return reject(new Error('Carica un file PNG o SVG.'));
    if (file.size > 8 * 1024 * 1024) return reject(new Error('Il file è troppo grande (massimo 8 MB).'));
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        let iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
        if (!iw || !ih) { iw = 1000; ih = 1000; } // SVG senza misure
        const k = Math.min(1, 1400 / Math.max(iw, ih)) * (/svg/.test(file.type) || /\.svg$/i.test(file.name) ? Math.max(1, 900 / Math.max(iw, ih)) : 1);
        const w = Math.max(8, Math.round(iw * k)), h = Math.max(8, Math.round(ih * k));
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        const x = c.getContext('2d', { willReadFrequently: true });
        x.drawImage(img, 0, 0, w, h);
        const d = x.getImageData(0, 0, w, h), px = d.data;
        // fondo trasparente? altrimenti si prendono le parti scure (fondo chiaro tolto)
        let transp = 0, lumSum = 0;
        for (let i = 0; i < px.length; i += 4) { if (px[i + 3] < 200) transp++; lumSum += 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]; }
        const useAlpha = transp > (w * h) * 0.02;
        const thr = Math.min(200, Math.max(60, lumSum / (w * h) - 10));
        let x0 = w, y0 = h, x1 = -1, y1 = -1;
        for (let y = 0; y < h; y++) for (let xx = 0; xx < w; xx++) {
          const i = (y * w + xx) * 4;
          let a;
          if (useAlpha) a = px[i + 3];
          else {
            const l = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
            a = Math.max(0, Math.min(255, (thr + 25 - l) * 255 / 50));
          }
          a = a < 128 ? Math.max(0, a * 2 - 128) : Math.min(255, a * 2 - 128 + 1); // bordi più netti
          px[i] = px[i + 1] = px[i + 2] = 255; px[i + 3] = a;
          if (a > 40) { if (xx < x0) x0 = xx; if (xx > x1) x1 = xx; if (y < y0) y0 = y; if (y > y1) y1 = y; }
        }
        if (x1 < 0) throw new Error('Nell\'immagine non trovo un disegno: prova con un PNG con lo sfondo trasparente.');
        x.putImageData(d, 0, 0);
        const mw = x1 - x0 + 1, mh = y1 - y0 + 1;
        const mask = document.createElement('canvas');
        mask.width = mw; mask.height = mh;
        mask.getContext('2d').drawImage(c, x0, y0, mw, mh, 0, 0, mw, mh);
        resolve({ mask, aspect: mh / mw, name: String(file.name || 'immagine').slice(0, 60), tints: new Map() });
      } catch (e) { reject(e); } finally { URL.revokeObjectURL(url); }
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Non riesco ad aprire questa immagine.')); };
    img.src = url;
  });
}
function tinted(rec, hex) {
  let c = rec.tints.get(hex);
  if (!c) {
    c = document.createElement('canvas');
    c.width = rec.mask.width; c.height = rec.mask.height;
    const x = c.getContext('2d');
    x.drawImage(rec.mask, 0, 0);
    x.globalCompositeOperation = 'source-in';
    x.fillStyle = hex; x.fillRect(0, 0, c.width, c.height);
    rec.tints.set(hex, c);
  }
  return c;
}

// ---------------------------------------------------------------------------- disegno degli elementi
/** Disegna l'elemento (ctx in mm, y verso l'alto). grow = mm in più tutto attorno (spazio libero). */
export function drawItem(ctx, it, hex, grow = 0, { placeholder = true } = {}) {
  ctx.save();
  ctx.translate(it.x, it.y);
  ctx.rotate(((it.rot || 0) * Math.PI) / 180);
  ctx.scale(1, -1);
  ctx.fillStyle = hex; ctx.strokeStyle = hex;
  if (it.kind === 'text') {
    if (it.text) {
      const f = FONTS[it.font] || FONTS[0], m = inkBox(it.text, it.font);
      const em = it.size / capOf(it.font), k = em / 100;
      ctx.font = `${f.weight} ${em}px ${f.family}`;
      ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      const ox = (-(m.R - m.L) / 2) * k, oy = ((m.A - m.D) / 2) * k;
      ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      ctx.lineWidth = 2 * (BOLD + grow);
      ctx.strokeText(it.text, ox, oy);
      ctx.fillText(it.text, ox, oy);
    }
  } else {
    const rec = IMAGES.get(it.id);
    if (rec) {
      const t = tinted(rec, hex);
      const w = it.w, h = it.h;
      if (grow > 0) {
        // allargare una sagoma: la stessa sagoma ripetuta su due giri di punti attorno
        for (const rr of [grow, grow * 0.5]) for (let k = 0; k < 20; k++) {
          const a = (k / 20) * Math.PI * 2;
          ctx.drawImage(t, -w / 2 + rr * Math.cos(a), -h / 2 + rr * Math.sin(a), w, h);
        }
      }
      ctx.drawImage(t, -w / 2, -h / 2, w, h);
    } else if (placeholder) {
      // immagine del cliente non caricata in questo browser (arrivata da un codice): segnaposto
      const w = it.w + 2 * grow, h = it.h + 2 * grow, r = Math.min(w, h) * 0.12;
      ctx.beginPath(); ctx.roundRect(-w / 2, -h / 2, w, h, r);
      if (grow > 0) ctx.fill();
      else {
        ctx.globalAlpha = 0.22; ctx.fill(); ctx.globalAlpha = 1;
        ctx.lineWidth = Math.max(0.6, Math.min(w, h) * 0.025); ctx.setLineDash([2.2, 1.6]); ctx.stroke(); ctx.setLineDash([]);
        // piccola icona «immagine»: montagnola e sole
        const s = Math.min(w, h) * 0.32;
        ctx.globalAlpha = 0.75;
        ctx.beginPath(); ctx.moveTo(-s, s * 0.55); ctx.lineTo(-s * 0.3, -s * 0.25); ctx.lineTo(s * 0.15, s * 0.25); ctx.lineTo(s * 0.45, -s * 0.05); ctx.lineTo(s, s * 0.55); ctx.closePath(); ctx.fill();
        ctx.beginPath(); ctx.arc(s * 0.45, -s * 0.55, s * 0.2, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 1;
      }
    }
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------- aree
/** Ritaglia il contesto all'area del piano rientrata di inset (TM6: tolto l'incavo, allargato di inset) */
export function clipArea(ctx, M, inset) {
  const w = M.Wo - 2 * inset, h = M.Do - 2 * inset, r = Math.max(0, M.Ro - inset);
  ctx.beginPath();
  ctx.roundRect(-w / 2, -h / 2, w, h, r);
  ctx.clip();
  if (M.knob) {
    ctx.beginPath();
    ctx.rect(-M.Wo, -M.Do, 2 * M.Wo, 2 * M.Do);
    ctx.arc(M.knob.x, M.knob.y, M.knob.r + inset, 0, Math.PI * 2);
    ctx.clip('evenodd');
  }
}
/** Contorno vero del pezzo come percorso (per l'editor) */
export function platePath(ctx, M) {
  const { Wo, Do, Ro, knob } = M, x = Wo / 2, y = Do / 2;
  ctx.beginPath();
  if (!knob) { ctx.roundRect(-x, -y, Wo, Do, Ro); return; }
  const dx = knob.x - x, dy = Math.sqrt(knob.r ** 2 - dx ** 2), a = Math.atan2(dy, dx);
  ctx.moveTo(-x + Ro, -y);
  ctx.lineTo(x - Ro, -y);
  ctx.arc(x - Ro, -y + Ro, Ro, -Math.PI / 2, 0);
  ctx.lineTo(x, knob.y - dy);
  ctx.arc(knob.x, knob.y, knob.r, -(Math.PI - a), Math.PI - a, true);
  ctx.lineTo(x, y - Ro);
  ctx.arc(x - Ro, y - Ro, Ro, 0, Math.PI / 2);
  ctx.lineTo(-x + Ro, y);
  ctx.arc(-x + Ro, y - Ro, Ro, Math.PI / 2, Math.PI);
  ctx.lineTo(-x, -y + Ro);
  ctx.arc(-x + Ro, -y + Ro, Ro, Math.PI, Math.PI * 1.5);
  ctx.closePath();
}
export const marginOf = (st) => Math.max(st.margin ?? 4, MIN_MARGIN);
/** L'elemento esce dalla zona utile (bordo meno margine)? */
export function itemCut(M, st, it) {
  const m = marginOf(st);
  return itemCorners(it).some(([x, y]) => sdPlate(M, x, y) + m > 0.01);
}

// ---------------------------------------------------------------------------- motivo (con cache)
const geoCache = new Map();
const itemsKey = (items) => items.map((it) => [it.kind, it.text, it.font, it.size, it.w, it.h, it.x, it.y, it.rot, IMAGES.has(it.id) ? it.id : ''].join(',')).join(';');

/**
 * Distanza (mm) dalle scritte e immagini, già allargate dello spazio libero: per pois e fiocchi.
 * Mappa delle distanze (Felzenszwalb) su una griglia di 1/3 di mm.
 */
function avoidField(M, items, gap) {
  const k = 3, W = Math.ceil(M.Wo * k) + 2, H = Math.ceil(M.Do * k) + 2;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.setTransform(k, 0, 0, -k, W / 2, H / 2);
  for (const it of items) drawItem(x, it, '#000', 0, { placeholder: true });
  // il segnaposto è un contorno: per le distanze conta il rettangolo pieno
  for (const it of items) if (it.kind !== 'text' && !IMAGES.has(it.id)) drawItem(x, it, '#000', 0.001);
  const a = x.getImageData(0, 0, W, H).data;
  const INF = 1e20, f = new Float64Array(Math.max(W, H)), dd = new Float64Array(Math.max(W, H));
  const v = new Int32Array(Math.max(W, H)), z = new Float64Array(Math.max(W, H) + 1);
  const grid = new Float64Array(W * H);
  let any = false;
  for (let i = 0; i < W * H; i++) { const on = a[i * 4 + 3] > 127; grid[i] = on ? 0 : INF; any ||= on; }
  if (!any) return null;
  const pass = (n) => {
    let kk = 0; v[0] = 0; z[0] = -INF; z[1] = INF;
    for (let q = 1; q < n; q++) {
      let s = ((f[q] + q * q) - (f[v[kk]] + v[kk] * v[kk])) / (2 * q - 2 * v[kk]);
      while (s <= z[kk]) { kk--; s = ((f[q] + q * q) - (f[v[kk]] + v[kk] * v[kk])) / (2 * q - 2 * v[kk]); }
      kk++; v[kk] = q; z[kk] = s; z[kk + 1] = INF;
    }
    kk = 0;
    for (let q = 0; q < n; q++) { while (z[kk + 1] < q) kk++; dd[q] = (q - v[kk]) ** 2 + f[v[kk]]; }
  };
  for (let xx = 0; xx < W; xx++) { for (let y = 0; y < H; y++) f[y] = grid[y * W + xx]; pass(H); for (let y = 0; y < H; y++) grid[y * W + xx] = dd[y]; }
  for (let y = 0; y < H; y++) { for (let xx = 0; xx < W; xx++) f[xx] = grid[y * W + xx]; pass(W); for (let xx = 0; xx < W; xx++) grid[y * W + xx] = dd[xx]; }
  return (px, py) => {
    const i = Math.round(px * k + W / 2), j = Math.round(H / 2 - py * k);
    if (i < 0 || j < 0 || i >= W || j >= H) return 1e9;
    return Math.sqrt(grid[j * W + i]) / k - gap - 0.5 / k;
  };
}

/** Geometria del motivo per questo stato (cache: si ricalcola solo se cambia qualcosa che conta) */
export function lidGeometry(st, items) {
  const M = DIMS[st.model] || DIMS.tm7;
  let inset = marginOf(st);
  if (st.frame) inset += st.frameW + Math.max(2, st.frameW);
  if (st.pattern === 'nessuno') return { M, inset, geo: null };
  const dotty = st.pattern === 'pois' || st.pattern === 'fiocchi';
  const live = items.filter((it) => it.kind !== 'text' || it.text);
  const key = [st.model, st.pattern, st.density, st.lineW, st.angle, st.seed, inset, dotty && live.length ? itemsKey(live) + '|' + st.textGap : ''].join('/');
  let g = geoCache.get(key);
  if (!g) {
    const avoid = dotty && live.length ? avoidField(M, live, st.textGap) : null;
    g = patternGeometry(st.pattern, M, inset, { w: st.lineW, n: st.density, seed: st.seed, angle: st.angle }, avoid);
    geoCache.set(key, g);
    if (geoCache.size > 12) geoCache.delete(geoCache.keys().next().value);
  }
  return { M, inset, geo: g };
}

function strokePath(ctx, s, f = 1) {
  const { pts, closed } = s;
  ctx.beginPath();
  if (f >= 1 || closed) {
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k][0], pts[k][1]);
    if (closed) ctx.closePath();
  } else {
    const span = (pts.length - 1) * f, whole = Math.floor(span), part = span - whole;
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let k = 1; k <= whole; k++) ctx.lineTo(pts[k][0], pts[k][1]);
    if (whole < pts.length - 1) {
      const a = pts[whole], c = pts[whole + 1];
      ctx.lineTo(a[0] + (c[0] - a[0]) * part, a[1] + (c[1] - a[1]) * part);
    }
  }
  ctx.stroke();
}

/** Motivo nel contesto (già ritagliato all'area). progress 0..1 per l'animazione della copertina. */
export function drawGeometry(ctx, geo, w, hex, M, inset, progress = 1) {
  ctx.fillStyle = hex; ctx.strokeStyle = hex;
  ctx.lineWidth = w; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  const L = geo.strokes.length, upto = L * progress;
  for (let i = 0; i < L && i < upto; i++) {
    const f = Math.min(1, upto - i);
    if (geo.strokes[i].closed && f < 1) ctx.globalAlpha = f;
    strokePath(ctx, geo.strokes[i], f);
    ctx.globalAlpha = 1;
  }
  const dN = geo.dots.length * progress;
  geo.dots.forEach((d, i) => {
    if (i >= dN) return;
    ctx.beginPath(); ctx.arc(d.x, d.y, d.r * Math.min(1, dN - i), 0, Math.PI * 2); ctx.fill();
  });
  const fN = geo.flakes.length * progress;
  geo.flakes.forEach((fl, i) => {
    if (i >= fN) return;
    const k = Math.min(1, fN - i);
    if (k < 1) { ctx.save(); ctx.translate(fl.x, fl.y); ctx.scale(k, k); ctx.translate(-fl.x, -fl.y); }
    for (const s of fl.strokes) strokePath(ctx, s);
    if (k < 1) ctx.restore();
  });
  if (geo.voronoi) {
    // area piena, poi si tolgono le celle (arrotondate): restano le linee fra una cella e l'altra
    ctx.save();
    ctx.globalAlpha = progress;
    ctx.fillRect(-M.Wo, -M.Do, 2 * M.Wo, 2 * M.Do);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = '#000'; ctx.strokeStyle = '#000';
    for (const dx of geo.voronoi.dx) for (const c of geo.voronoi.cells) {
      ctx.beginPath();
      c.poly.forEach(([x, y], k) => (k ? ctx.lineTo(x + dx, y) : ctx.moveTo(x + dx, y)));
      ctx.closePath();
      ctx.fill();
      if (c.r > 0) { ctx.lineWidth = 2 * c.r; ctx.lineJoin = 'round'; ctx.stroke(); }
    }
    ctx.restore();
  }
}

// ---------------------------------------------------------------------------- il pittore della faccia
const shade = (hex, k) => {
  const n = parseInt(hex.slice(1), 16);
  const f = (v) => Math.max(0, Math.min(255, Math.round(k < 1 ? v * k : v + (255 - v) * (k - 1))));
  return `rgb(${f((n >> 16) & 255)},${f((n >> 8) & 255)},${f(n & 255)})`;
};

/**
 * Dipinge la faccia su più fogli: B = motivo e cornice, I = scritte, S = immagini, T = maschera.
 * F è il risultato (diventa la trama 3D), surf (facoltativo) = rilievo e lucentezza per il 3D.
 */
export class FacePainter {
  constructor({ maxPx = 2048, pxmm = 10, surface = false, sparkle = true } = {}) {
    Object.assign(this, { maxPx, pxmm, wantSurface: surface, wantSparkle: sparkle });
    this.c = {};
    this.F = this._cv('F');
    this.s = 1; this.M = null;
  }
  _cv(name) {
    if (!this.c[name]) {
      const c = document.createElement('canvas');
      if (this.F) { c.width = this.F.width; c.height = this.F.height; }
      this.c[name] = c;
    }
    return this.c[name];
  }
  _size(M) {
    if (this.M === M) return false;
    this.M = M;
    this.s = Math.min(this.pxmm, this.maxPx / Math.max(M.Wo, M.Do));
    const w = Math.round(M.Wo * this.s), h = Math.round(M.Do * this.s);
    for (const c of Object.values(this.c)) { c.width = w; c.height = h; }
    if (this.surf) { this.surf.width = Math.round(w / 2); this.surf.height = Math.round(h / 2); }
    return true;
  }
  /** contesto pulito, in mm con y verso l'alto */
  _mm(name, clear = true) {
    const c = this._cv(name), x = c.getContext('2d');
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.globalAlpha = 1; x.globalCompositeOperation = 'source-over';
    if (clear) x.clearRect(0, 0, c.width, c.height);
    x.setTransform(this.s, 0, 0, -this.s, c.width / 2, c.height / 2);
    return x;
  }
  get px() { return { w: this.F.width, h: this.F.height }; }

  /**
   * st: stato del coperchio (normalizzato) · o.progress: motivo già disegnato (0..1) · o.text: scritta
   * del primo elemento al posto della sua (per l'animazione) · o.flatDesign: disegno senza effetti
   */
  paint(st, o = {}) {
    const { M, inset, geo } = lidGeometry(st, st.items);
    const resized = this._size(M);
    const progress = o.progress ?? 1;
    const c1 = fil(st.base).hex, c2 = fil(st.ink).hex, c3 = fil(st.ink3).hex;
    const inciso = st.mode === 'inciso';
    const margin = marginOf(st), gap = st.textGap;
    let items = st.items;
    if (o.text != null) {
      let first = true;
      items = items.map((it) => (it.kind === 'text' && first ? ((first = false), { ...it, text: o.text }) : it));
    }
    items = items.filter((it) => it.kind !== 'text' || it.text);

    // --- B: cornice e motivo
    const B = this._mm('B');
    if (st.frame) {
      B.save(); clipArea(B, M, margin); B.fillStyle = c2; B.globalAlpha = Math.min(1, progress * 3); B.fillRect(-M.Wo, -M.Do, 2 * M.Wo, 2 * M.Do); B.restore();
      B.save(); B.globalCompositeOperation = 'destination-out'; clipArea(B, M, margin + st.frameW); B.fillRect(-M.Wo, -M.Do, 2 * M.Wo, 2 * M.Do); B.restore();
    }
    if (geo) { B.save(); clipArea(B, M, inset); drawGeometry(B, geo, st.lineW, c2, M, inset, progress); B.restore(); }

    // --- I (scritte) e S (immagini), con lo spazio libero tolto a chi sta sotto
    const I = this._mm('I');
    const hasImg = items.some((it) => it.kind !== 'text');
    const S = hasImg ? this._mm('S') : null;
    const cut = (ctx, it, grow) => {
      ctx.save(); ctx.globalCompositeOperation = 'destination-out';
      if (grow <= 0) clipArea(ctx, M, margin);
      drawItem(ctx, it, '#000', grow);
      ctx.restore();
    };
    for (const it of items) {
      const hex = it.color === 'c3' ? c3 : c2;
      cut(B, it, gap);
      if (it.kind === 'text') {
        if (S) cut(S, it, gap);
        I.save(); clipArea(I, M, margin); drawItem(I, it, hex); I.restore();
      } else {
        cut(I, it, 0);
        S.save(); clipArea(S, M, margin); drawItem(S, it, hex); S.restore();
      }
    }

    // --- F: il risultato
    const F = this._mm('F');
    F.setTransform(1, 0, 0, 1, 0, 0);
    const W = this.F.width, H = this.F.height;
    F.fillStyle = c1; F.fillRect(0, 0, W, H);
    const layers = [this.c.B, ...(S ? [this.c.S] : []), this.c.I];
    let T = null;
    if (inciso || this.wantSurface) {
      // maschera di tutto il disegno
      const t = this._mm('T'); t.setTransform(1, 0, 0, 1, 0, 0);
      for (const L of layers) t.drawImage(L, 0, 0);
      T = this.c.T;
    }
    if (!inciso) {
      for (const L of layers) F.drawImage(L, 0, 0);
    } else {
      // inciso: un colore solo, il disegno è un incavo (più scuro, con l'ombra del bordo in alto a sinistra)
      const t = this.c.T.getContext('2d');
      const X = this._mm('B'); X.setTransform(1, 0, 0, 1, 0, 0); // B ormai non serve: diventa foglio di lavoro
      t.save(); t.globalCompositeOperation = 'source-in'; t.fillStyle = shade(c1, 0.62); t.fillRect(0, 0, W, H); t.restore();
      F.drawImage(this.c.T, 0, 0);
      const d = Math.max(1, 0.45 * this.s);
      // ombra: dentro l'incavo, dove il bordo in alto a sinistra copre la luce
      X.drawImage(this.c.T, 0, 0);
      X.globalCompositeOperation = 'destination-out'; X.drawImage(this.c.T, d, d);
      X.globalCompositeOperation = 'source-in'; X.fillStyle = 'rgba(0,0,0,0.55)'; X.fillRect(0, 0, W, H);
      F.drawImage(this.c.B, 0, 0);
      // luce sul bordo opposto
      X.globalCompositeOperation = 'source-over'; X.clearRect(0, 0, W, H);
      X.drawImage(this.c.T, 0, 0);
      X.globalCompositeOperation = 'destination-out'; X.drawImage(this.c.T, -d * 0.7, -d * 0.7);
      X.globalCompositeOperation = 'source-in'; X.fillStyle = shade(c1, 1.35); X.fillRect(0, 0, W, H);
      F.globalAlpha = 0.5; F.drawImage(this.c.B, 0, 0); F.globalAlpha = 1;
    }
    if (this.wantSparkle) paintSparkle(F, W, H, c1, inciso ? 0.9 : 1);

    // --- rilievo e lucentezza per il 3D (rosso = altezza, verde = ruvidità)
    if (this.wantSurface) {
      if (!this.surf) { this.surf = document.createElement('canvas'); this.surf.width = Math.round(W / 2); this.surf.height = Math.round(H / 2); }
      const sc = this.surf.getContext('2d'), sw = this.surf.width, sh = this.surf.height;
      sc.setTransform(1, 0, 0, 1, 0, 0);
      sc.globalCompositeOperation = 'source-over'; sc.globalAlpha = 1; sc.filter = 'none';
      sc.fillStyle = 'rgb(150,190,0)'; sc.fillRect(0, 0, sw, sh);
      // grana del piatto di stampa
      sc.save(); sc.globalCompositeOperation = 'overlay'; sc.globalAlpha = 0.55;
      const gk = (this.s / 2) * 26 / 256; // la tessera copre 26 mm
      sc.setTransform(gk, 0, 0, gk, 0, 0);
      sc.fillStyle = sc.createPattern(grainCanvas(), 'repeat'); sc.fillRect(0, 0, sw / gk, sh / gk);
      sc.restore();
      // il disegno: a filo (un filo più liscio) o inciso (più basso)
      const tmp = this._mm('S2'); tmp.setTransform(1, 0, 0, 1, 0, 0);
      tmp.drawImage(T, 0, 0);
      tmp.globalCompositeOperation = 'source-in';
      tmp.fillStyle = inciso ? 'rgb(40,214,0)' : 'rgb(150,160,0)'; tmp.fillRect(0, 0, W, H);
      if (inciso) sc.filter = `blur(${Math.max(0.5, this.s * 0.06).toFixed(2)}px)`;
      sc.drawImage(this.c.S2, 0, 0, sw, sh);
      sc.filter = 'none';
      this._surfDirty = true;
    }
    return { resized, items };
  }
}

/** Stato completo per l'anteprima: riempie quello che manca (vecchi stati, copertina) */
export function fillDefaults(st, legacyFit) {
  st.items = Array.isArray(st.items) ? st.items : [];
  for (const [k, v] of Object.entries({ ink3: 10, lineW: st.model === 'tm6' ? 1.4 : 1.6, angle: st.pattern === 'righe' ? 30 : 0, margin: 4, frameW: 1.6, textGap: 3, mode: 'intarsio', density: 7, seed: 7 }))
    if (st[k] == null || (typeof v === 'number' && !Number.isFinite(+st[k]))) st[k] = v;
  if (st.text != null && legacyFit) {
    // stato alla vecchia maniera (una scritta al centro): diventa un elemento
    if (!st.items.length && st.text) st.items.push(legacyFit(st));
    delete st.text; delete st.font;
  }
  return st;
}
