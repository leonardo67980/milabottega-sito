// ============================================================================
// Coperchio TM6 / TM7 · i caratteri del generatore di laboratorio
// Stessi 20 file (vendor/fonts/app), stessi nomi, stessa regola per le scritte
// (come textLayout del generatore, con opentype.js):
//   size = altezza delle maiuscole in mm  →  corpo = size / (sCapHeight / unitsPerEm)
//   lettere una dopo l'altra (avanzamento + crenatura), centro sul riquadro, ingrossate di 0,3 mm.
// I file si scaricano solo quando servono (prima il carattere scelto).
// L'ordine fa parte dei codici v3: i nuovi si aggiungono in fondo.
// ============================================================================

const ROOT = new URL('../vendor/', import.meta.url).href;

export const APP_FONTS = [
  { name: 'Pacifico', label: 'Pacifico (corsivo tondo)', file: 'Pacifico-Regular.ttf' },
  { name: 'Lobster', label: 'Lobster (corsivo)', file: 'Lobster-Regular.ttf' },
  { name: 'Great Vibes', label: 'Great Vibes (calligrafico)', file: 'GreatVibes-Regular.ttf' },
  { name: 'Cookie', label: 'Cookie (corsivo sottile)', file: 'Cookie-Regular.ttf' },
  { name: 'Sniglet', label: 'Sniglet (tondo bambini)', file: 'Sniglet-ExtraBold.ttf' },
  { name: 'Luckiest Guy', label: 'Luckiest Guy (fumetto)', file: 'LuckiestGuy-Regular.ttf' },
  { name: 'Archivo Black', label: 'Archivo Black (bastone)', file: 'ArchivoBlack-Regular.ttf' },
  { name: 'Righteous', label: 'Righteous (retro)', file: 'Righteous-Regular.ttf' },
  { name: 'Bebas Neue', label: 'Bebas Neue (condensato)', file: 'BebasNeue-Regular.ttf' },
  { name: 'Anton', label: 'Anton (impatto)', file: 'Anton-Regular.ttf' },
  { name: 'Permanent Marker', label: 'Permanent Marker (pennarello)', file: 'PermanentMarker-Regular.ttf' },
  { name: 'Lily Script One', label: 'Lily Script One (corsivo da insegna, forte)', file: 'LilyScriptOne-Regular.ttf' },
  { name: 'Leckerli One', label: 'Leckerli One (corsivo grasso)', file: 'LeckerliOne-Regular.ttf' },
  { name: 'Oleo Script', label: 'Oleo Script (corsivo deciso)', file: 'OleoScript-Bold.ttf' },
  { name: 'Niconne', label: 'Niconne (corsivo con occhielli)', file: 'Niconne-Regular.ttf' },
  { name: 'Norican', label: 'Norican (corsivo con riccioli)', file: 'Norican-Regular.ttf' },
  { name: 'Abril Fatface', label: 'Abril Fatface (con grazie, forte)', file: 'AbrilFatface-Regular.ttf' },
  { name: 'Old Standard', label: 'Old Standard (con grazie, classico)', file: 'OldStandard-Bold.ttf' },
  { name: 'Titan One', label: 'Titan One (tondo e grasso, da cameretta)', file: 'TitanOne-Regular.ttf' },
  { name: 'Lilita One', label: 'Lilita One (grasso, morbido)', file: 'LilitaOne-Regular.ttf' },
];
export const DEFAULT_FONT = 2; // Great Vibes, come nel generatore
export const fontIndex = (name) => { const i = APP_FONTS.findIndex((f) => f.name === name); return i < 0 ? DEFAULT_FONT : i; };
/** Caratteri dei codici di prima (Great Vibes, Dancing Script, Pacifico, Montserrat) → caratteri del generatore */
export const OLD_FONTS = ['Great Vibes', 'Dancing Script', 'Pacifico', 'Montserrat'];
export const OLD_TO_APP = { 'Great Vibes': 'Great Vibes', 'Dancing Script': 'Norican', Pacifico: 'Pacifico', Montserrat: 'Archivo Black' };

// ---------------------------------------------------------------------------- caricamento
let otPromise = null;
function opentype() {
  if (globalThis.opentype?.parse) return Promise.resolve(globalThis.opentype);
  otPromise ||= import(ROOT + 'opentype/opentype.min.js').then(() => globalThis.opentype);
  return otPromise;
}
const fonts = new Map(), loading = new Map();
const listeners = new Set();
let gen = 0;
/** Cresce a ogni carattere arrivato (per le cache di chi disegna) */
export const fontGen = () => gen;
/** Chiamata quando un carattere è pronto (per ridisegnare) */
export const onFontLoad = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export const fontReady = (i) => fonts.has(i);
export function loadFont(i) {
  i = APP_FONTS[i] ? i : DEFAULT_FONT;
  if (fonts.has(i)) return Promise.resolve(fonts.get(i));
  if (!loading.has(i)) {
    loading.set(i, Promise.all([opentype(), fetch(ROOT + 'fonts/app/' + APP_FONTS[i].file).then((r) => { if (!r.ok) throw new Error('font ' + r.status); return r.arrayBuffer(); })])
      .then(([ot, buf]) => {
        const f = ot.parse(buf);
        fonts.set(i, f);
        gen++;
        shapes.clear();
        listeners.forEach((fn) => { try { fn(i); } catch (e) { console.error(e); } });
        return f;
      })
      .catch((e) => { loading.delete(i); console.warn('Carattere non caricato', APP_FONTS[i].file, e); return null; }));
  }
  return loading.get(i);
}
export const loadFonts = (list) => Promise.all([...new Set(list)].map(loadFont));

// ---------------------------------------------------------------------------- forma della scritta
/** Curve spezzate come nel generatore (Q in 8 tratti, C in 10) */
function flatten(cmds) {
  const out = [];
  let cur = null, lx = 0, ly = 0;
  for (const c of cmds) {
    if (c.type === 'M') { cur = [[c.x, -c.y]]; out.push(cur); lx = c.x; ly = c.y; }
    else if (c.type === 'L') { cur.push([c.x, -c.y]); lx = c.x; ly = c.y; }
    else if (c.type === 'Q') {
      for (let i = 1; i <= 8; i++) { const t = i / 8, u = 1 - t; cur.push([u * u * lx + 2 * u * t * c.x1 + t * t * c.x, -(u * u * ly + 2 * u * t * c.y1 + t * t * c.y)]); }
      lx = c.x; ly = c.y;
    } else if (c.type === 'C') {
      for (let i = 1; i <= 10; i++) { const t = i / 10, u = 1 - t; cur.push([u * u * u * lx + 3 * u * u * t * c.x1 + 3 * u * t * t * c.x2 + t * t * t * c.x, -(u * u * u * ly + 3 * u * u * t * c.y1 + 3 * u * t * t * c.y2 + t * t * t * c.y)]); }
      lx = c.x; ly = c.y;
    }
  }
  return out.filter((c) => c.length > 2);
}
const shapes = new Map();
/**
 * Contorni della scritta in mm, y verso l'alto, centrati sul loro riquadro (come itemShape del generatore,
 * prima dell'ingrossatura). null se il carattere non è ancora arrivato (e intanto lo si scarica).
 */
export function textShape(text, fi, size) {
  const f = fonts.get(fi);
  if (!f) { loadFont(fi); return null; }
  const key = fi + '|' + size + '|' + text;
  let s = shapes.get(key);
  if (s) return s;
  const capRatio = (f.tables.os2 && f.tables.os2.sCapHeight ? f.tables.os2.sCapHeight : f.unitsPerEm * 0.7) / f.unitsPerEm;
  const fontSize = size / capRatio, sc = fontSize / f.unitsPerEm;
  const glyphs = f.stringToGlyphs(String(text));
  let x = 0;
  const contours = [];
  glyphs.forEach((g, gi) => {
    contours.push(...flatten(g.getPath(x, 0, fontSize).commands));
    x += (g.advanceWidth || 0) * sc;
    if (gi < glyphs.length - 1) x += f.getKerningValue(g, glyphs[gi + 1]) * sc;
  });
  const dx = -x / 2;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const c of contours) for (const p of c) { p[0] += dx; if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
  if (!contours.length) { s = { path: null, hw: 0, hh: 0 }; }
  else {
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const path = typeof Path2D !== 'undefined' ? new Path2D() : null;
    for (const c of contours) {
      c.forEach((p, i) => { p[0] -= cx; p[1] -= cy; if (path) (i ? path.lineTo(p[0], p[1]) : path.moveTo(p[0], p[1])); });
      path?.closePath();
    }
    s = { path, contours, hw: (x1 - x0) / 2, hh: (y1 - y0) / 2 };
  }
  shapes.set(key, s);
  if (shapes.size > 300) shapes.delete(shapes.keys().next().value);
  return s;
}
/** Larghezza (mm) della scritta con corpo «em» (per adattare le scritte dei codici di prima) */
export function textWidthAtEm(text, fi, em) {
  const f = fonts.get(fi);
  if (!f) return null;
  const capRatio = (f.tables.os2?.sCapHeight || f.unitsPerEm * 0.7) / f.unitsPerEm;
  const s = textShape(text, fi, em * capRatio);
  return s ? s.hw * 2 : null;
}
export const capRatioOf = (fi) => { const f = fonts.get(fi); return f ? (f.tables.os2?.sCapHeight || f.unitsPerEm * 0.7) / f.unitsPerEm : 0.72; };
