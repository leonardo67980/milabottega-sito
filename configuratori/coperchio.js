// ============================================================================
// Configuratore · Coperchio copri-display TM6 / TM7      (codici MB6-… e MB7-…)
// Stessi parametri del generatore di laboratorio (coperchiotm7): motivi con la
// stessa matematica, cornice, spazio libero, più scritte e immagini libere,
// intarsio o inciso, tre colori. È solo un'anteprima: niente file da stampare.
// ============================================================================
import { FILAMENTS, FONTS as OLD_SITE_FONTS, fil, filIndex, clamp, cleanText, contrast, b36, un36, packCode } from '../js/config.js';
import { THREE, makePlate, makeBody, roundRectShape, bodyMat, isSmallScreen } from '../js/cover3d.js';
import { DIMS, MIN_MARGIN } from './coperchio-motivi.js';
import { APP_FONTS, DEFAULT_FONT, OLD_FONTS, OLD_TO_APP, fontIndex, loadFonts, textWidthAtEm, capRatioOf, onFontLoad } from './coperchio-font.js';
import { FacePainter, IMAGES, imageRecord, MAX_ITEMS, MAX_TEXT, fillDefaults, itemCut, itemHalf, drawGeometry, clipArea, lidGeometry } from './coperchio-faccia.js';
import { layoutControl, presetsControl, newId } from './coperchio-editor.js';
import { makeSheet } from './coperchio-foglio.js';
import { toast } from '../js/site.js';

// Misure vere (mm) per il 3D. TM7: vaschetta; TM6: lastra con sponde e incavo per la manopola.
export const MODELS = {
  tm7: { label: 'TM7', ...DIMS.tm7, H: 13, T: 2, wall: 2, notchW: 44, notchH: 2, lead: 3.2, desc: 'vaschetta 252 × 169 mm' },
  tm6: { label: 'TM6', ...DIMS.tm6, T: 1.5, rim: 2, rimH: 2, H: 3.5, desc: 'lastra 181 × 117 mm' },
};

// Motivi: «app» = nome nel generatore. L'ordine fa parte dei codici: i nuovi si aggiungono in fondo.
export const PATTERNS = [
  { id: 'nessuno', name: 'Nessuno', app: 'Nessuno (liscio)', def: 7 },
  { id: 'linee', name: 'Linee', app: 'Linee astratte', def: 14, seeded: true },
  { id: 'triangoli', name: 'Triangoli', app: 'Linee geometriche (low poly)', def: 7, seeded: true },
  { id: 'onde', name: 'Onde', app: 'Onde', def: 12, angle: 0 },
  { id: 'righe', name: 'Righe', app: 'Righe', def: 14, angle: 30 },
  { id: 'esagoni', name: 'Esagoni', app: "Nido d'ape", def: 14 },
  { id: 'pois', name: 'Pois', app: 'Pois', def: 12 },
  { id: 'fiocchi', name: 'Fiocchi di neve', app: 'Fiocchi di neve (Natale)', def: 7, seeded: true },
  { id: 'voronoi', name: 'Cristalli', app: 'Cristalli (Voronoi)', def: 7, seeded: true },
];
// ordine delle tessere (come nel generatore)
const TILE_ORDER = ['triangoli', 'linee', 'voronoi', 'onde', 'righe', 'esagoni', 'pois', 'fiocchi', 'nessuno'];
const patIndex = (id) => Math.max(0, PATTERNS.findIndex((p) => p.id === id));
const PAT = (id) => PATTERNS[patIndex(id)];
const LINES = (id) => !['nessuno', 'pois'].includes(id);
const ANGLED = (id) => id === 'onde' || id === 'righe';

const NERO = filIndex('nero'), ROSSO = filIndex('rosso-scarlatto'), BIANCO = filIndex('bianco-giada');
const DEPTH = 0.8; // profondità del disegno nel generatore (mm)

// ----------------------------------------------------------------------------
// Scritta della vecchia maniera (codici di prima, copertina): grandezza adattata
// ----------------------------------------------------------------------------
// Il carattere di allora diventa il carattere del generatore più simile (OLD_TO_APP);
// la grandezza si calcola come allora: corpo M.Do × 0,4 × k, rimpicciolito se la scritta è troppo larga.
function legacyItem(st) {
  const M = MODELS[st.model] || MODELS.tm7, old = clamp(+st.font || 0, 0, OLD_FONTS.length - 1);
  const oldName = OLD_FONTS[old], font = fontIndex(OLD_TO_APP[oldName]);
  const em = M.Do * 0.4 * (OLD_SITE_FONTS[old]?.k || 1);
  const maxW = (M.Wo - 8) * (M.knob ? 0.7 : 0.8) - (st.frame ? 8 : 0);
  const it = { id: 't1', kind: 'text', text: cleanText(st.text, MAX_TEXT), font, size: 20, x: M.knob ? -3 : 0, y: 0, rot: 0, color: 'c2', _fit: { em, maxW } };
  if (oldName !== APP_FONTS[font].name) it.legacyFont = oldName;
  resolveFit(it);
  return it;
}
/** Grandezza della scritta dei codici di prima: si può calcolare solo con il carattere arrivato */
function resolveFit(it) {
  if (!it._fit) return;
  const { em, maxW } = it._fit;
  const w = textWidthAtEm(it.text, it.font, em);
  if (w == null) { it.size = Math.round(em * 0.7 * Math.min(1, maxW / Math.max(1, it.text.length * em * 0.5)) * 2) / 2; return; }
  const e = w > maxW ? em * maxW / w : em;
  it.size = clamp(Math.round(e * capRatioOf(it.font) * 2) / 2, 2, 200);
  delete it._fit;
}
/** Carattere dei codici v1/v2 (indice nei 4 caratteri di allora) → indice nei caratteri del generatore */
const oldFontItem = (k) => { const name = OLD_FONTS[k]; const font = fontIndex(OLD_TO_APP[name]); return name === APP_FONTS[font].name ? { font } : { font, legacyFont: name }; };
/** Riempie e controlla lo stato (numeri nei limiti, elementi puliti) */
function normalize(st) {
  fillDefaults(st, legacyItem);
  st.density = clamp(Math.round(+st.density) || 7, 2, 40);
  st.seed = clamp(Math.round(+st.seed) || 1, 1, 999);
  st.lineW = clamp(Math.round((+st.lineW || 1.6) * 10) / 10, 0.8, 6);
  st.angle = clamp(Math.round(+st.angle || 0), -90, 90);
  st.margin = clamp(Math.round((+st.margin || 4) * 2) / 2, 3, 30);
  st.frameW = clamp(Math.round((+st.frameW || 1.6) * 10) / 10, 0.8, 6);
  st.textGap = clamp(Math.round((+st.textGap || 0) * 2) / 2, 0, 15);
  st.frame = !!st.frame;
  st.mode = st.mode === 'inciso' ? 'inciso' : 'intarsio';
  for (const k of ['base', 'ink', 'ink3']) st[k] = clamp(Math.round(+st[k]) || 0, 0, FILAMENTS.length - 1);
  st.items = st.items.slice(0, MAX_ITEMS).map((it) => {
    const base = { id: String(it.id || newId()).slice(0, 12), x: clamp(Math.round((+it.x || 0) * 2) / 2, -300, 300), y: clamp(Math.round((+it.y || 0) * 2) / 2, -300, 300), rot: clamp(Math.round(+it.rot || 0), -180, 180), color: it.color === 'c3' ? 'c3' : 'c2' };
    if (it.kind === 'text') {
      const t = { ...base, kind: 'text', text: cleanText(it.text, MAX_TEXT), font: clamp(Number.isFinite(+it.font) ? Math.round(+it.font) : DEFAULT_FONT, 0, APP_FONTS.length - 1), size: clamp(Math.round((+it.size || 20) * 2) / 2, 2, 200) };
      if (it.legacyFont) t.legacyFont = String(it.legacyFont).slice(0, 30);
      if (it._fit) { t._fit = it._fit; resolveFit(t); }
      return t;
    }
    const w = clamp(Math.round((+it.w || 40) * 2) / 2, 3, 400);
    return { ...base, kind: 'img', w, h: clamp(Math.round((+it.h || w) * 2) / 2, 1, 600), name: String(it.name || '').slice(0, 60) };
  });
  return st;
}

/** Cambio di robot: scritte e immagini si adattano al pezzo nuovo (grandezza e posizione) */
function adaptModel(st, from, to) {
  const A = MODELS[from], B = MODELS[to];
  if (!A || !B || A === B) return;
  const k = B.Do / A.Do, c0 = A.knob ? -3.5 : 0, c1 = B.knob ? -3.5 : 0;
  st.items = st.items.map((it) => {
    const centred = Math.abs(it.x - c0) < 1.01 || Math.abs(it.x) < 0.01;
    const x = centred ? c1 : Math.round(it.x * (B.Wo / A.Wo) * 2) / 2;
    const y = Math.round(it.y * k * 2) / 2;
    return it.kind === 'text' ? { ...it, x, y, size: Math.round(it.size * k * 2) / 2 } : { ...it, x, y, w: Math.round(it.w * k * 2) / 2, h: Math.round(it.h * k * 2) / 2 };
  });
}

// ----------------------------------------------------------------------------
// Idee pronte: i preset del generatore, con i filamenti veri
// (Oro e Senape → Giallo girasole; Bianco → Bianco giada; Salvia (grigio cenere) → Grigio nardo)
// ----------------------------------------------------------------------------
const PAL = { nero: NERO, oro: filIndex('giallo-girasole'), senape: filIndex('giallo-girasole'), bianco: BIANCO, salvia: filIndex('grigio-nardo'), rosso: ROSSO, terracotta: filIndex('terracotta') };
const APP_DEFAULTS = { pattern: 'triangoli', density: 7, lineW: 1.6, angle: 30, seed: 7, margin: 4, frame: false, frameW: 1.6, textGap: 3, mode: 'intarsio', base: PAL.nero, ink: PAL.oro, ink3: PAL.bianco };
const txt = (text, size, x = 0) => ({ kind: 'text', text, font: DEFAULT_FONT, size, x, y: 0, rot: 0, color: 'c2' });
export const PRESETS = [
  { id: 'geo', name: 'Geometrico oro', app: 'Linee geometriche oro', v: { pattern: 'triangoli', density: 7, seed: 7, base: PAL.nero, ink: PAL.oro } },
  { id: 'cristalli', name: 'Cristalli', app: 'Cristalli bianchi', v: { pattern: 'voronoi', density: 7, seed: 12, lineW: 1.4, base: PAL.nero, ink: PAL.bianco } },
  { id: 'linee', name: 'Linee astratte', app: 'Linee astratte', v: { pattern: 'linee', density: 16, seed: 3, lineW: 1.4, base: PAL.nero, ink: PAL.oro } },
  { id: 'onde', name: 'Onde con nome', app: 'Onde con nome', v: { pattern: 'onde', density: 12, angle: 0, textGap: 5, base: PAL.salvia, ink: PAL.bianco }, items: [txt('Cucina di Anna', 30)] },
  { id: 'natale', name: 'Natale', app: 'Natale: fiocchi di neve', v: { pattern: 'fiocchi', density: 7, seed: 5, lineW: 1.4, textGap: 5, base: PAL.rosso, ink: PAL.bianco }, items: [txt('Buon Natale', 30)] },
  { id: 'esagoni', name: "Nido d'ape", app: "Nido d'ape", v: { pattern: 'esagoni', density: 14, lineW: 1.4, base: PAL.nero, ink: PAL.senape } },
  { id: 'cornice', name: 'Cornice e nome', app: 'Liscio con cornice e nome', v: { pattern: 'nessuno', frame: true, frameW: 1.6, margin: 8, base: PAL.bianco, ink: PAL.terracotta }, items: [txt('Mila', 40)] },
  { id: 'tm6-geo', model: 'tm6', name: 'Geometrico oro', app: 'TM6 linee geometriche', v: { pattern: 'triangoli', density: 6, seed: 7, lineW: 1.4, base: PAL.nero, ink: PAL.oro } },
  { id: 'tm6-natale', model: 'tm6', name: 'Natale', app: 'TM6 Natale: fiocchi di neve', v: { pattern: 'fiocchi', density: 6, seed: 5, lineW: 1.4, textGap: 4, base: PAL.rosso, ink: PAL.bianco }, items: [txt('Buon Natale', 22, -4)] },
  { id: 'tm6-onde', model: 'tm6', name: 'Onde con nome', app: 'TM6 onde con nome', v: { pattern: 'onde', density: 9, angle: 0, textGap: 4, base: PAL.salvia, ink: PAL.bianco }, items: [txt('Anna', 26)] },
];
/** Le idee per il robot scelto: TM7 le sue; TM6 le tre sue più quelle che non hanno una gemella */
function presetList(st) {
  if (st.model !== 'tm6') return PRESETS.filter((p) => !p.model);
  return [...PRESETS.filter((p) => p.model === 'tm6'), ...PRESETS.filter((p) => !p.model && ['cristalli', 'linee', 'esagoni', 'cornice'].includes(p.id))];
}
/** Applica un'idea: valori di partenza del generatore + quelli dell'idea. Senza scritte nell'idea, restano le tue. */
function applyPreset(st, p) {
  const model = p.model || st.model;
  const s = { ...st, ...APP_DEFAULTS, ...p.v, model, _prevModel: model };
  if (p.items) {
    s.items = p.items.map((it, i) => ({ ...it, id: 'p' + i + newId() }));
    if (!p.model && model === 'tm6') s.items = s.items.map((it) => ({ ...it, size: Math.round(it.size * 0.72 * 2) / 2, x: -3.5 }));
  } else s.items = (st.items || []).map((it) => ({ ...it }));
  return normalize(s);
}

// ----------------------------------------------------------------------------
// La forma vera in 3D
// ----------------------------------------------------------------------------
function tm6Shape(M) {
  const { Wo: W, Do: D, Ro: R, knob } = M, x = W / 2, y = D / 2;
  const dx = knob.x - x, dy = Math.sqrt(knob.r ** 2 - dx ** 2), a = Math.atan2(dy, dx);
  const s = new THREE.Shape();
  s.moveTo(-x + R, -y);
  s.lineTo(x - R, -y);
  s.absarc(x - R, -y + R, R, -Math.PI / 2, 0, false);
  s.lineTo(x, knob.y - dy);
  s.absarc(knob.x, knob.y, knob.r, -(Math.PI - a), Math.PI - a, true); // incavo per la manopola
  s.lineTo(x, y - R);
  s.absarc(x - R, y - R, R, 0, Math.PI / 2, false);
  s.lineTo(-x + R, y);
  s.absarc(-x + R, y - R, R, Math.PI / 2, Math.PI, false);
  s.lineTo(-x, -y + R);
  s.absarc(-x + R, -y + R, R, Math.PI, Math.PI * 1.5, false);
  return s;
}
function tm6Rim(M) {
  // sponde sopra, sotto e a sinistra; a destra (lato manopola) niente, punte tagliate in diagonale
  const { Wo: W, Do: D, Ro: R, rim } = M, x = W / 2, y = D / 2, xr = x - R, ri = Math.max(0.5, R - rim);
  const s = new THREE.Shape();
  s.moveTo(xr, y);
  s.lineTo(-x + R, y);
  s.absarc(-x + R, y - R, R, Math.PI / 2, Math.PI, false);
  s.lineTo(-x, -y + R);
  s.absarc(-x + R, -y + R, R, Math.PI, Math.PI * 1.5, false);
  s.lineTo(xr, -y);
  s.lineTo(xr - 3, -y + rim);
  s.lineTo(-x + R, -y + rim);
  s.absarc(-x + R, -y + R, ri, Math.PI * 1.5, Math.PI, true);
  s.lineTo(-x + rim, y - R);
  s.absarc(-x + R, y - R, ri, Math.PI, Math.PI / 2, true);
  s.lineTo(xr - 3, y - rim);
  s.closePath();
  return s;
}

/**
 * Pareti della vaschetta TM7 come nel generatore: dritte, con lo smusso fuori in basso, la svasatura
 * dentro (ultimi 3,2 mm, fino a lasciare 0,8 mm di parete) e la tacca davanti per la linguetta.
 */
function trayWalls(P, hex) {
  const { Wo, Do, Ro, wall, H, T, notchW, notchH, lead } = P;
  const lead1 = Math.max(0, wall - 0.8), EC = 0.4, zTop = H - T + 0.05;
  const hx = Wo / 2 - Ro, hy = Do / 2 - Ro;
  const r5 = Math.min(5, notchW / 2 - 1), flat = notchW / 2 - (notchH < r5 ? Math.sqrt(r5 * r5 - (r5 - notchH) ** 2) : r5);
  const notchZ = (x) => {
    const u = Math.abs(x) - flat, umax = notchW / 2 - flat;
    if (u <= 0) return notchH;
    if (u >= umax) return 0;
    return notchH - (r5 - Math.sqrt(Math.max(0, r5 * r5 - u * u)));
  };
  // campioni lungo il giro: centro dell'arco (o punto sulla linea) e direzione verso fuori
  const S = [];
  const line = (x0, y0, x1, y1, nx, ny, front) => {
    const L = Math.hypot(x1 - x0, y1 - y0), xs = [];
    for (let t = 0; t < L; t += 3) xs.push(t);
    if (front) for (let u = notchW / 2 - r5 - 1; u <= notchW / 2 + 0.6; u += 0.25) { xs.push(u + hx); xs.push(-u + hx); }
    [...new Set(xs.map((t) => +t.toFixed(3)))].filter((t) => t > 0 && t < L).sort((a, b) => a - b)
      .forEach((t) => { const x = x0 + ((x1 - x0) * t) / L, y = y0 + ((y1 - y0) * t) / L; S.push({ cx: x, cy: y, nx, ny, zb: front ? notchZ(x) : 0 }); });
  };
  const arc = (cx, cy, a0) => { for (let k = 0; k <= 14; k++) { const a = a0 + (k / 14) * (Math.PI / 2); S.push({ cx, cy, nx: Math.cos(a), ny: Math.sin(a), zb: 0 }); } };
  line(-hx, -hy, hx, -hy, 0, -1, true); arc(hx, -hy, -Math.PI / 2);
  line(hx, -hy, hx, hy, 1, 0); arc(hx, hy, 0);
  line(hx, hy, -hx, hy, 0, 1); arc(-hx, hy, Math.PI / 2);
  line(-hx, hy, -hx, -hy, -1, 0); arc(-hx, -hy, Math.PI);
  const dIn = (z) => (lead > 0 ? wall - lead1 * Math.max(0, 1 - z / lead) : wall);
  const prof = (zb) => [[0, zTop], [0, zb + EC], [EC, zb], [dIn(zb), zb], [wall, Math.max(lead, zb)], [wall, zTop]];
  const pos = [], uv = [], idx = [];
  const n = S.length, NS = 5;
  let s = 0;
  const sAt = [];
  for (let i = 0; i < n; i++) { if (i) s += Math.hypot(S[i].cx + S[i].nx * Ro - S[i - 1].cx - S[i - 1].nx * Ro, S[i].cy + S[i].ny * Ro - S[i - 1].cy - S[i - 1].ny * Ro); sAt.push(s); }
  for (let i = 0; i < n; i++) {
    const p = S[i], pr = prof(p.zb);
    for (let k = 0; k < NS; k++) for (const [d, z] of [pr[k], pr[k + 1]]) {
      pos.push(p.cx + p.nx * (Ro - d), p.cy + p.ny * (Ro - d), z);
      uv.push(sAt[i], z + (k === 2 ? d : 0));
    }
  }
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    for (let k = 0; k < NS; k++) {
      const a = i * NS * 2 + k * 2, b = j * NS * 2 + k * 2;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mat = bodyMat(hex, true);
  mat.side = THREE.DoubleSide;
  const mesh = new THREE.Mesh(geo, mat);
  return { mesh, setColor(c) { mat.color.set(c); }, dispose() { geo.dispose(); mat.dispose(); } };
}

let _shadowTex = null;
function contactShadow(P) {
  if (!_shadowTex) {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 360;
    const x = c.getContext('2d');
    x.filter = 'blur(22px)';
    x.fillStyle = 'rgba(0,0,0,0.62)';
    x.beginPath(); x.roundRect(70, 64, 372, 232, 40); x.fill();
    _shadowTex = new THREE.CanvasTexture(c);
    _shadowTex.colorSpace = THREE.SRGBColorSpace;
  }
  const geo = new THREE.PlaneGeometry(P.Wo * 1.38, P.Do * 1.55);
  const mat = new THREE.MeshBasicMaterial({ map: _shadowTex, transparent: true, depthWrite: false, opacity: 0.85 });
  const m = new THREE.Mesh(geo, mat);
  m.position.set(2.5, -5, -P.H / 2 - 1.2);
  m.renderOrder = -1;
  return { mesh: m, setColor() {}, dispose() { geo.dispose(); mat.dispose(); }, noOffset: true };
}

function buildLid(model, painter, hex) {
  const P = MODELS[model], g = new THREE.Group(), parts = [];
  const surface = painter.surf;
  if (model === 'tm6') {
    const plate = makePlate({ shape: tm6Shape(P), thickness: P.T, bevel: 0.45, canvas: painter.F, surface, bumpScale: 0.9, w: P.Wo, h: P.Do, z0: P.rimH, hex });
    const rim = makeBody({ shape: tm6Rim(P), height: P.rimH + 0.05, z0: 0, hex });
    parts.push(plate, rim);
    g.userData.plate = plate;
  } else {
    const plate = makePlate({ shape: roundRectShape(P.Wo, P.Do, P.Ro), thickness: P.T, bevel: 0.6, canvas: painter.F, surface, bumpScale: 0.9, w: P.Wo, h: P.Do, z0: P.H - P.T, hex });
    parts.push(plate, trayWalls(P, hex));
    g.userData.plate = plate;
  }
  parts.forEach((p) => { p.mesh.position.z = -P.H / 2; g.add(p.mesh); });
  const sh = contactShadow(P);
  g.add(sh.mesh); parts.push(sh);
  g.userData.parts = parts;
  return g;
}

// ----------------------------------------------------------------------------
// Anteprima piatta (copertina e vecchie chiamate): dipinge la faccia su un FacePainter
// ----------------------------------------------------------------------------
export function paintLid(painter, st, opts = {}) {
  normalize(st);
  painter.paint(st, opts);
  const t = st.items.find((it) => it.kind === 'text');
  const h = t ? itemHalf(t) : { hw: 0, hh: 0 };
  return { textSize: t?.size || 0, textW: h.hw * 2, textH: h.hh * 2 };
}

// ----------------------------------------------------------------------------
// Codici
//   vecchi (fino a novembre 2026):  MB7-<9 caratteri + controllo>-Scritta
//   nuovi:  MB7-v2<parametri><elementi><controllo>-Scritta1-Scritta2…
//   v2 = base ink ink3 · motivo · quantità(2) · variante(2) · cornice/inciso · lineW×10(2) · angolo+90(2)
//        · margine×2(2) · frameW×10(2) · spazio×2(1) · n. elementi(1) · per elemento:
//        tipo/carattere/colore(1) · grandezza×2(2) · (x+300)×2(2) · (y+300)×2(2) · rot+180(2) [· immagine: altezza×2(2)]
//        (nel v2 il carattere è uno dei 4 di allora: Great Vibes, Dancing Script, Pacifico, Montserrat)
//   v3 (dicembre 2026) = come v2, ma per elemento: tipo/colore(1) [· scritta: carattere(1) = uno dei 20
//        del generatore, nell'ordine di APP_FONTS] · grandezza×2(2) · …
//        tipo/colore: 0 scritta c2 · 1 scritta c3 · 2 immagine c2 · 3 immagine c3
// ----------------------------------------------------------------------------
const V2 = 'v2', V3 = 'v3';
function encodeV3(st) {
  const items = st.items.filter((it) => it.kind !== 'text' || it.text);
  let p = V3 + b36(st.base) + b36(st.ink) + b36(st.ink3) + b36(patIndex(st.pattern)) + b36(st.density, 2) + b36(st.seed, 2)
    + b36((st.frame ? 1 : 0) + (st.mode === 'inciso' ? 2 : 0)) + b36(st.lineW * 10, 2) + b36(st.angle + 90, 2)
    + b36(st.margin * 2, 2) + b36(st.frameW * 10, 2) + b36(st.textGap * 2) + b36(items.length);
  const texts = [];
  for (const it of items) {
    const c3 = it.color === 'c3' ? 1 : 0;
    if (it.kind === 'text') {
      p += b36(c3) + b36(it.font) + b36(it.size * 2, 2);
      texts.push(it.text);
    } else p += b36(2 + c3) + b36(it.w * 2, 2);
    p += b36((it.x + 300) * 2, 2) + b36((it.y + 300) * 2, 2) + b36(it.rot + 180, 2);
    if (it.kind !== 'text') p += b36(Math.min(1295, it.h * 2), 2);
  }
  return packCode(st.model === 'tm6' ? 'MB6' : 'MB7', p, texts);
}
const BAD = { ok: false, error: 'Nel codice c\'è un valore che non conosco: forse è stato copiato male.' };
function decodeV2(u, v3 = false) {
  const p = u.params;
  let i = 2;
  const take = (n) => { if (i + n > p.length) throw new Error('corto'); const v = un36(p.slice(i, i + n)); i += n; if (!Number.isFinite(v)) throw new Error('nan'); return v; };
  try {
    const st = { model: u.prefix === 'MB6' ? 'tm6' : 'tm7' };
    st.base = take(1); st.ink = take(1); st.ink3 = take(1);
    const pat = PATTERNS[take(1)];
    if (!pat) return BAD;
    st.pattern = pat.id;
    st.density = take(2); st.seed = take(2);
    const fl = take(1); st.frame = !!(fl & 1); st.mode = fl & 2 ? 'inciso' : 'intarsio';
    st.lineW = take(2) / 10; st.angle = take(2) - 90; st.margin = take(2) / 2; st.frameW = take(2) / 10; st.textGap = take(1) / 2;
    const n = take(1);
    if (n > MAX_ITEMS) return BAD;
    st.items = [];
    let t = 0;
    for (let k = 0; k < n; k++) {
      const head = take(1);
      const isText = v3 ? head < 2 : head < 20, isImg = v3 ? head === 2 || head === 3 : head === 20 || head === 21;
      const f = isText && v3 ? take(1) : 0;
      const size = take(2) / 2, x = take(2) / 2 - 300, y = take(2) / 2 - 300, rot = take(2) - 180;
      const color = head % 2 ? 'c3' : 'c2';
      if (isText) {
        if (t >= u.texts.length) return { ok: false, error: 'Nel codice manca una scritta: forse è stato copiato a metà.' };
        const fo = v3 ? (f < APP_FONTS.length ? { font: f } : null) : (Math.floor(head / 2) < OLD_FONTS.length ? oldFontItem(Math.floor(head / 2)) : null);
        if (!fo) return BAD;
        st.items.push({ id: 't' + k + newId(), kind: 'text', text: cleanText(u.texts[t++], MAX_TEXT), ...fo, size, x, y, rot, color });
      } else if (isImg) {
        const h = take(2) / 2;
        st.items.push({ id: 'i' + k + newId(), kind: 'img', w: size, h, x, y, rot, color });
      } else return BAD;
    }
    if (i !== p.length) return { ok: false, error: 'Il codice del coperchio ha qualche carattere in più.' };
    st._prevModel = st.model;
    if (!(st.base < FILAMENTS.length) || !(st.ink < FILAMENTS.length) || !(st.ink3 < FILAMENTS.length)) return BAD;
    return { ok: true, state: st };
  } catch {
    return { ok: false, error: 'Il codice del coperchio è incompleto.' };
  }
}
/** Codici vecchi: 9 caratteri (base, ink, motivo, carattere, cornice, quantità ×2, variante ×2) */
function decodeV1(u) {
  const p = u.params;
  const st = {
    model: u.prefix === 'MB6' ? 'tm6' : 'tm7',
    base: un36(p[0]), ink: un36(p[1]), pattern: PATTERNS[+p[2]]?.id, font: +p[3], frame: p[4] === '1',
    density: parseInt(p.slice(5, 7), 10), seed: un36(p.slice(7, 9)), text: cleanText(u.texts[0] || '', 20),
  };
  if (!(st.base < FILAMENTS.length) || !(st.ink < FILAMENTS.length) || !st.pattern || st.pattern === 'voronoi' || !(st.font < OLD_FONTS.length)
    || !Number.isFinite(st.density) || !Number.isFinite(st.seed)) return BAD;
  // i valori che allora erano fissi
  Object.assign(st, { ink3: BIANCO, lineW: st.model === 'tm6' ? 1.4 : 1.6, angle: PAT(st.pattern).angle || 0, margin: 4, frameW: 1.6, textGap: 3, mode: 'intarsio', legacy: 1 });
  st.items = st.text ? [legacyItem(st)] : [];
  delete st.text; delete st.font;
  st._prevModel = st.model;
  return { ok: true, state: st };
}

// ----------------------------------------------------------------------------
// Nomi e testi
// ----------------------------------------------------------------------------
const mm = (v) => String(+(+v).toFixed(1)).replace('.', ',');
const fname = (i) => fil(i).name;
const liveItems = (st) => st.items.filter((it) => it.kind !== 'text' || it.text);
const APP_FONT = (i) => (APP_FONTS[i] || APP_FONTS[DEFAULT_FONT]).name;
const textFonts = (st) => (st.items || []).filter((it) => it.kind === 'text' && it.text).map((it) => it.font);

// ----------------------------------------------------------------------------
// Il plugin
// ----------------------------------------------------------------------------
const plugin = {
  id: 'coperchio',
  nome: 'Coperchio copri-display',
  prefixes: ['MB6', 'MB7'],
  textKey: 'text',
  maxText: MAX_TEXT,

  /** Prima di disegnare: scarica i caratteri delle scritte (solo quelli usati) e sistema le grandezze dei codici di prima */
  async prepare(st) {
    const list = textFonts(st);
    if (st.text) list.push(fontIndex(OLD_TO_APP[OLD_FONTS[+st.font || 0]]));
    await loadFonts(list.length ? list : [DEFAULT_FONT]);
    normalize(st);
  },
  /** Quando arriva un carattere (scelto adesso): fn() ridisegna */
  onAsync: (fn) => onFontLoad(() => fn()),

  defaults() {
    return {
      model: 'tm7', _prevModel: 'tm7', base: NERO, ink: ROSSO, ink3: BIANCO, pattern: 'linee', density: 14, seed: 12,
      lineW: 1.6, angle: 30, margin: 4, frame: false, frameW: 1.6, textGap: 3, mode: 'intarsio',
      items: [{ id: 't1', kind: 'text', text: 'Giulia', font: DEFAULT_FONT, size: 46, x: 0, y: 0, rot: 0, color: 'c2' }],
    };
  },

  // Lo schema dei comandi: il motore del configuratore li disegna da solo
  controls: [
    presetsControl(presetList, applyPreset),
    { key: 'model', type: 'segment', label: 'Il tuo robot', options: [
      { v: 'tm7', label: 'TM7', sub: 'vaschetta 252 × 169 mm' },
      { v: 'tm6', label: 'TM6', sub: 'lastra 181 × 117 mm' },
    ] },
    layoutControl(),
    { key: 'base', type: 'color', label: 'Colore del coperchio' },
    { key: 'ink', type: 'color', label: 'Colore di scritte e motivo', show: (s) => s.mode !== 'inciso' },
    { key: 'ink3', type: 'color', label: 'Terzo colore (per gli elementi che lo usano)', show: (s) => s.mode !== 'inciso' && s.items.some((it) => it.color === 'c3') },
    { key: 'pattern', type: 'tiles', label: 'Il motivo di fondo', options: TILE_ORDER.map((id) => ({ v: id, label: PAT(id).name })) },
    { key: 'density', type: 'range', label: 'Quanto motivo', min: 2, max: 40, lo: 'poco', hi: 'tanto', show: (s) => s.pattern !== 'nessuno' },
    { key: 'seed', type: 'seed', label: 'Disegno', button: 'Cambia disegno', show: (s) => PAT(s.pattern).seeded },
    { key: 'frame', type: 'toggle', label: 'Cornice lungo il bordo' },
    // opzioni avanzate (in un gruppo che si apre)
    { key: 'mode', type: 'segment', adv: true, label: 'Stile', options: [
      { v: 'intarsio', label: 'Intarsio', sub: 'due colori, a filo' },
      { v: 'inciso', label: 'Inciso', sub: 'un colore, scavato' },
    ] },
    { key: 'lineW', type: 'range', adv: true, label: 'Spessore delle linee', min: 0.8, max: 6, step: 0.1, fmt: (v) => mm(v) + ' mm', lo: 'fini', hi: 'grosse', show: (s) => LINES(s.pattern) },
    { key: 'angle', type: 'range', adv: true, label: 'Inclinazione', min: -90, max: 90, step: 5, fmt: (v) => v + '°', show: (s) => ANGLED(s.pattern) },
    { key: 'margin', type: 'range', adv: true, label: 'Distanza dal bordo', min: 3, max: 30, step: 0.5, fmt: (v) => mm(v) + ' mm' },
    { key: 'frameW', type: 'range', adv: true, label: 'Spessore della cornice', min: 0.8, max: 6, step: 0.1, fmt: (v) => mm(v) + ' mm', show: (s) => s.frame },
    { key: 'textGap', type: 'range', adv: true, label: 'Spazio attorno a scritte e immagini', min: 0, max: 15, step: 0.5, fmt: (v) => mm(v) + ' mm', show: (s) => liveItems(s).length > 0 && (s.pattern !== 'nessuno' || s.frame || s.items.some((it, i) => it.kind === 'text' && s.items.slice(0, i).some((o) => o.kind !== 'text'))) },
  ],

  /** Dopo un cambio: sistema i valori che dipendono da altri */
  onChange(st, key) {
    if (key === 'pattern') {
      const P = PAT(st.pattern);
      st.density = P.def;
      if (ANGLED(st.pattern)) st.angle = P.angle;
    }
    normalize(st);
    if (st._prevModel && st._prevModel !== st.model) adaptModel(st, st._prevModel, st.model);
    st._prevModel = st.model;
  },

  randomize(st) {
    const r = Math.random, pick = (n) => Math.floor(r() * n);
    let base, ink, tries = 0;
    do { base = pick(FILAMENTS.length); ink = pick(FILAMENTS.length); } while (contrast(fil(base).hex, fil(ink).hex) < 3 && ++tries < 60);
    const ids = TILE_ORDER.filter((x) => x !== 'nessuno'), P = PAT(ids[pick(ids.length)]);
    Object.assign(st, { base, ink, pattern: P.id, density: clamp(P.def + pick(7) - 3, 3, 24), seed: 1 + pick(999), frame: r() < 0.25, angle: ANGLED(P.id) ? [-30, 0, 30, 45][pick(4)] : st.angle });
    st.items = st.items.map((it) => (it.kind === 'text' ? { ...it, font: pick(APP_FONTS.length), legacyFont: undefined } : it));
  },

  warnings(st) {
    const out = [], M = MODELS[st.model];
    const items = liveItems(st);
    if (st.mode !== 'inciso' && contrast(fil(st.base).hex, fil(st.ink).hex) < 1.6) out.push('Questi due colori sono molto simili: scritte e motivo si vedranno poco.');
    if (st.mode !== 'inciso' && items.some((it) => it.color === 'c3') && contrast(fil(st.base).hex, fil(st.ink3).hex) < 1.6) out.push('Il terzo colore è molto simile al colore del coperchio.');
    if (!items.length && st.pattern === 'nessuno' && !st.frame) out.push('Così il coperchio è tutto liscio: aggiungi una scritta o un motivo.');
    if (items.some((it) => itemCut(M, st, it))) out.push('Una parte di scritte o immagini esce dalla linea tratteggiata: quella parte non si vede sul pezzo.');
    const missing = items.filter((it) => it.kind !== 'text' && !IMAGES.has(it.id)).length;
    if (missing) out.push(missing === 1 ? 'Un\'immagine è da ricaricare (le immagini restano solo sul dispositivo dove le hai messe): toccala nel piano qui sopra e carica il file.' : `${missing} immagini sono da ricaricare (le immagini restano solo sul dispositivo dove le hai messe): toccale nel piano qui sopra e carica i file.`);
    return out;
  },

  encode(st) { normalize(st); return encodeV3(st); },

  /** Con immagini: i tre passi diventano «copia il codice · scarica il file · su Etsy incolla e carica» */
  ticketSteps(st) {
    if (!liveItems(st).some((it) => it.kind !== 'text')) return null;
    return [
      '<b>Copia il codice</b> con il pulsante qui sopra.',
      '<b>Scarica il file</b> con le tue immagini (pulsante «Scarica il file da caricare su Etsy»).',
      '<b>Su Etsy</b> incolla il codice nel campo «personalizzazione» e carica il file.',
    ];
  },
  /** Laboratorio: le immagini ritagliate dal file del cliente vanno agli elementi immagine, nell'ordine */
  attachImages(st, list) {
    const imgs = liveItems(st).filter((it) => it.kind !== 'text');
    let n = 0;
    imgs.forEach((it, i) => { const c = list[i]?.canvas; if (!c) return; try { IMAGES.set(it.id, imageRecord(c, list[i].name || `immagine ${i + 1}`)); n++; } catch (e) { console.warn(e); } });
    return n;
  },
  imageCount: (st) => liveItems(st).filter((it) => it.kind !== 'text').length,
  /** Nello scontrino: il pulsante per il file da caricare su Etsy (solo se ci sono immagini) */
  ticketExtra: {
    html: () => `<div class="tx-sheet">
        <p class="tx-sheet-t" data-tx-t></p>
        <button type="button" class="btn btn-small btn-line" data-sheet>
          <svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11m0 0l-4.500-4.500M12 15l4.500-4.500M5 19h14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
          Scarica il file da caricare su Etsy</button>
      </div>`,
    render(el, st) {
      const imgs = liveItems(st).filter((it) => it.kind !== 'text'), missing = imgs.filter((it) => !IMAGES.has(it.id)).length;
      el.hidden = !imgs.length;
      if (!imgs.length) return;
      const t = el.querySelector('[data-tx-t]'), b = el.querySelector('[data-sheet]');
      const txt = missing
        ? 'Prima ricarica le immagini che mancano: poi potrai scaricare il file per Etsy.'
        : `${imgs.length === 1 ? 'La tua immagine va' : `Le tue ${imgs.length} immagini vanno`} su Etsy insieme al codice: questo pulsante prepara un solo file con ${imgs.length === 1 ? 'l\'immagine' : 'le immagini'} e il codice.`;
      if (t.textContent !== txt) t.textContent = txt;
      b.disabled = !!missing || el._busy;
    },
    mount(el, ctx) {
      const b = el.querySelector('[data-sheet]');
      b.addEventListener('click', async () => {
        const st = ctx.state, imgs = liveItems(st).filter((it) => it.kind !== 'text');
        if (!imgs.length || imgs.some((it) => !IMAGES.has(it.id))) return;
        el._busy = true; b.disabled = true;
        const label = b.lastChild.textContent;
        b.lastChild.textContent = ' Preparo il file…';
        try {
          const code = ctx.code();
          const r = await makeSheet({ code, images: imgs.map((it) => ({ orig: IMAGES.get(it.id).orig, name: IMAGES.get(it.id).name })), lid: ctx.preview()?.canvas, robot: MODELS[st.model].label });
          const a = document.createElement('a');
          a.href = URL.createObjectURL(r.blob); a.download = r.name;
          document.body.appendChild(a); a.click(); a.remove();
          setTimeout(() => URL.revokeObjectURL(a.href), 60000);
          window.__lastSheet = r; // per le prove
          toast('File scaricato: su Etsy caricalo insieme al codice.');
        } catch (e) {
          console.warn(e);
          toast('Non riesco a preparare il file: riprova, o carica le immagini una per una su Etsy.');
        } finally { el._busy = false; b.disabled = false; b.lastChild.textContent = label; }
      });
    },
  },

  decode(u) {
    const p = u.params;
    if (p.length === 9) return decodeV1(u);
    if (p.startsWith(V3)) return decodeV2(u, true);
    if (p.startsWith(V2)) return decodeV2(u);
    return { ok: false, error: 'Il codice del coperchio è incompleto o ha qualche carattere in più.' };
  },

  summary(st) {
    const P = PAT(st.pattern), items = liveItems(st);
    const mot = P.id === 'nessuno' ? 'nessun motivo' : `motivo ${P.name} (${st.density}${P.seeded ? ', var. ' + st.seed : ''})`;
    const texts = items.filter((it) => it.kind === 'text').map((it) => `«${it.text}» ${APP_FONT(it.font)}`);
    const imgs = items.length - texts.length;
    return [
      MODELS[st.model].label, `coperchio ${fname(st.base)}`,
      st.mode === 'inciso' ? 'inciso (un colore)' : `disegno ${fname(st.ink)}`,
      st.mode !== 'inciso' && items.some((it) => it.color === 'c3') ? `terzo colore ${fname(st.ink3)}` : null,
      mot, st.frame ? 'con cornice' : null,
      texts.length ? texts.join(', ') : 'senza scritte',
      imgs ? `${imgs} ${imgs === 1 ? 'immagine' : 'immagini'} da caricare su Etsy` : null,
    ].filter(Boolean).join(' · ');
  },

  /** Scheda completa per il laboratorio: ogni parametro con il nome e la chiave del generatore */
  spec(st) {
    normalize(st);
    const P = PAT(st.pattern), M = MODELS[st.model];
    const rows = [];
    const r = (label, value, key) => rows.push([label, value, key]);
    if (st.legacy) r('Attenzione', 'Codice della prima versione del sito: allora l\'anteprima mostrava il motivo capovolto sopra/sotto (e i fiocchi con un altro disegno). Qui sotto ci sono i valori per il generatore; se il cliente ha uno screenshot, confrontalo.', '');
    r('Robot', st.model === 'tm6' ? 'TM6 (lastra con sponde e incavo per la manopola, 181 × 117 mm)' : 'TM7 (copri-display a vaschetta, 252 × 169 mm)', 'model = ' + st.model);
    r('Motivo', P.app, 'pattern = ' + P.id);
    if (P.id !== 'nessuno') {
      r('Quantità (linee / celle in larghezza)', String(st.density), 'density');
      if (LINES(P.id)) r('Spessore delle linee (mm)', mm(st.lineW), 'lineW');
      if (ANGLED(P.id)) r('Inclinazione (°)', String(st.angle), 'angle');
      if (P.seeded) r('Variante (cambia il disegno)', String(st.seed), 'seed');
    }
    r('Distanza dal bordo (mm)', mm(st.margin), 'margin');
    r('Cornice lungo il bordo', st.frame ? 'sì' : 'no', 'frame');
    if (st.frame) r('Spessore cornice (mm)', mm(st.frameW), 'frameW');
    r('Scritte e disegni SVG', 'Così come sono (nessuna modifica)', 'itemEdit = esatti');
    const items = liveItems(st);
    if (!items.length) r('Piano del coperchio', '(nessun elemento)', 'items = []');
    let ni = 0;
    items.forEach((it, i) => {
      const where = `x ${mm(it.x)} · y ${mm(it.y)} · rotazione ${it.rot}° · colore ${it.color}`;
      if (it.kind === 'text') {
        const was = it.legacyFont ? ` (nel codice c'era ${it.legacyFont}, che il generatore non ha: ${it.legacyFont} → ${APP_FONT(it.font)})` : '';
        r(`Piano del coperchio · elemento ${i + 1}`, `Scritta «${it.text}» · font ${APP_FONT(it.font)}${was} · altezza lettere ${mm(it.size)} mm · ${where}`, 'items[' + i + '] text');
      } else {
        ni++;
        r(`Piano del coperchio · elemento ${i + 1}`, `Immagine del cliente n. ${ni} (riquadro ${ni} del file caricato su Etsy) · larga ${mm(it.w)} mm (alta circa ${mm(it.h)} mm) · ${where}`, 'items[' + i + '] svg');
      }
    });
    if (items.length) r('Spazio libero attorno a scritte e disegni (mm)', mm(st.textGap), 'textGap');
    r('Stile', st.mode === 'inciso' ? 'Inciso (un colore)' : 'Intarsio bicolore a filo (AMS)', 'mode = ' + st.mode);
    r('Profondità del disegno (mm)', mm(DEPTH), 'depth');
    r('Colore coperchio', fname(st.base), 'c1');
    if (st.mode !== 'inciso') r('Colore disegno', fname(st.ink), 'c2');
    if (st.mode !== 'inciso' && items.some((it) => it.color === 'c3')) r('Terzo colore (per gli elementi che lo usano)', fname(st.ink3), 'c3');
    r('Gioco in più per lato (mm)', '0', 'play');
    if (items.some((it) => itemCut(M, st, it))) r('Nota', 'Una parte di scritte o disegni esce dalla linea tratteggiata: nel generatore quella parte non si stampa.', '');
    return rows;
  },

  /** Parametri per il generatore (stesse chiavi e stesso formato degli elementi) */
  appParams(st) {
    normalize(st);
    const items = liveItems(st);
    const out = {
      model: st.model, pattern: st.pattern, density: st.density, lineW: st.lineW, angle: st.angle, seed: st.seed,
      margin: st.margin, frame: st.frame, frameW: st.frameW, itemEdit: 'esatti',
      items: items.filter((it) => it.kind === 'text').map((it) => ({ id: it.id, kind: 'text', text: it.text, font: APP_FONT(it.font), size: it.size, x: it.x, y: it.y, rot: it.rot, color: it.color })),
      textGap: st.textGap, mode: st.mode, depth: DEPTH,
      c1: fil(st.base).hex.toLowerCase(), c2: fil(st.ink).hex.toLowerCase(), c3: fil(st.ink3).hex.toLowerCase(), play: 0,
      _filamenti: { c1: fname(st.base), c2: fname(st.ink), c3: fname(st.ink3) },
    };
    const imgs = items.map((it, i) => ({ it, i })).filter(({ it }) => it.kind !== 'text');
    if (imgs.length) {
      out._immaginiDaCaricare = imgs.map(({ it, i }, n) => ({ id: it.id, kind: 'svg', name: `immagine ${n + 1} del cliente (riquadro ${n + 1} del file Etsy)`, w: it.w, x: it.x, y: it.y, rot: it.rot, color: it.color, posizioneNellaLista: i }));
    }
    return out;
  },

  /** Miniatura per le tessere di scelta del motivo */
  thumb(canvas, key, value, st) {
    if (key !== 'pattern') return;
    const T = { Wo: 66, Do: 44, Ro: 5, knob: null };
    const s = canvas.width / T.Wo, ctx = canvas.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(s, 0, 0, -s, canvas.width / 2, canvas.height / 2);
    ctx.save();
    ctx.beginPath(); ctx.roundRect(-T.Wo / 2, -T.Do / 2, T.Wo, T.Do, T.Ro); ctx.clip();
    ctx.fillStyle = fil(st.base).hex; ctx.fillRect(-T.Wo, -T.Do, 2 * T.Wo, 2 * T.Do);
    if (value !== 'nessuno') {
      const n = { linee: 9, triangoli: 4, onde: 6, righe: 7, esagoni: 6, pois: 6, fiocchi: 3, voronoi: 4 }[value];
      const ink = st.mode === 'inciso' ? 'rgba(0,0,0,.45)' : fil(st.ink).hex;
      const { geo } = lidGeometry({ model: '_thumb', pattern: value, density: n, lineW: 1.3, angle: PAT(value).angle ?? 30, seed: 4, margin: 3, frame: false, textGap: 0 }, []);
      ctx.save(); clipArea(ctx, T, 3);
      drawGeometry(ctx, geo, 1.3, ink, T, 3);
      ctx.restore();
    }
    ctx.restore();
  },

  /** L'anteprima 3D: l'oggetto da mettere nel Viewer3D e la funzione che lo aggiorna */
  createPreview(opts = {}) {
    const painter = new FacePainter({ maxPx: opts.maxPx || (isSmallScreen() ? 2048 : 4096), pxmm: 10, surface: true, sparkle: true });
    const root = new THREE.Group();
    let lid = null, model = null;
    return {
      object: root,
      get canvas() { return painter.F; },
      size: (st) => ({ w: MODELS[st.model].Wo, h: MODELS[st.model].Do }),
      update(st, o = {}) {
        const metrics = paintLid(painter, st, o);
        if (model !== st.model) {
          if (lid) { root.remove(lid); lid.userData.parts.forEach((p) => p.dispose()); }
          lid = buildLid(st.model, painter, fil(st.base).hex);
          root.add(lid);
          model = st.model;
        }
        lid.userData.parts.forEach((p) => p.setColor(fil(st.base).hex));
        const pl = lid.userData.plate;
        pl.texture.needsUpdate = true;
        if (pl.surface) pl.surface.needsUpdate = true;
        return metrics;
      },
      dispose() { if (lid) lid.userData.parts.forEach((p) => p.dispose()); },
    };
  },
};
DIMS._thumb = { Wo: 66, Do: 44, Ro: 5, knob: null };
export default plugin;
export { MIN_MARGIN };
