// ============================================================================
// Coperchio TM6 / TM7 · il file da caricare su Etsy (le immagini del cliente)
// Un solo file PNG (JPG se viene troppo pesante) con:
//  - in alto: il codice scritto grande, una piccola anteprima, una riga di istruzioni;
//  - sotto: ogni immagine com'era, ciascuna nel suo riquadro, nell'ordine del codice;
//  - dentro al file (PNG: blocco tEXt «MilaBottega»; JPG: commento): codice e riquadri.
// La disposizione dipende solo dal numero di immagini (che è scritto nel codice):
// se Etsy toglie i dati nascosti, dal codice si ritrovano comunque i riquadri.
// ============================================================================

export const META_KEY = 'MilaBottega';
const MAX_BYTES = 9.5 * 1024 * 1024;

/** Disposizione fissa per n immagini (in pixel del file) */
export function sheetLayout(n) {
  n = Math.max(1, n | 0);
  const cols = n === 1 ? 1 : 2, rows = Math.ceil(n / cols);
  const box = n === 1 ? 2400 : n <= 4 ? 1600 : 1300; // file sempre sotto i 16 milioni di pixel (limite dei telefoni)
  const pad = 100, label = 100, head = 900;
  const W = pad + cols * (box + pad), H = head + rows * (label + box + pad);
  const boxes = [];
  for (let i = 0; i < n; i++) {
    const c = i % cols, r = Math.floor(i / cols);
    boxes.push({ n: i + 1, x: pad + c * (box + pad), y: head + r * (label + box + pad) + label, w: box, h: box });
  }
  return { W, H, head, pad, label, boxes };
}

// ---------------------------------------------------------------------------- PNG / JPG con i dati
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (u8) => { let c = 0xffffffff; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
/** JSON solo con caratteri ASCII (tEXt è Latin-1) */
const asciiJson = (o) => JSON.stringify(o).replace(/[\u007f-￿]/g, (ch) => '\\u' + ch.charCodeAt(0).toString(16).padStart(4, '0'));
const enc = (s) => Uint8Array.from(s, (ch) => ch.charCodeAt(0) & 255);

function pngWithText(buf, key, text) {
  const src = new Uint8Array(buf);
  const data = enc(key + '\0' + text);
  const chunk = new Uint8Array(12 + data.length), dv = new DataView(chunk.buffer);
  dv.setUint32(0, data.length);
  chunk.set(enc('tEXt'), 4); chunk.set(data, 8);
  dv.setUint32(8 + data.length, crc32(chunk.subarray(4, 8 + data.length)));
  const at = 8 + 25; // dopo la firma e il blocco IHDR
  const out = new Uint8Array(src.length + chunk.length);
  out.set(src.subarray(0, at)); out.set(chunk, at); out.set(src.subarray(at), at + chunk.length);
  return out;
}
function jpgWithComment(buf, text) {
  const src = new Uint8Array(buf), data = enc(text).subarray(0, 65000);
  const seg = new Uint8Array(4 + data.length);
  seg[0] = 0xff; seg[1] = 0xfe; seg[2] = (data.length + 2) >> 8; seg[3] = (data.length + 2) & 255; seg.set(data, 4);
  const out = new Uint8Array(src.length + seg.length);
  out.set(src.subarray(0, 2)); out.set(seg, 2); out.set(src.subarray(2), 2 + seg.length);
  return out;
}
/** Legge i dati nascosti (PNG tEXt o commento JPG). null se non ci sono. */
export function readMeta(buf) {
  const u = new Uint8Array(buf), dv = new DataView(u.buffer, u.byteOffset, u.byteLength);
  const dec = (a) => String.fromCharCode(...a);
  const parse = (s) => { try { const o = JSON.parse(s); return o && typeof o.code === 'string' ? o : null; } catch { return null; } };
  if (u[0] === 0x89 && u[1] === 0x50) {
    for (let p = 8; p + 8 <= u.length;) {
      const len = dv.getUint32(p), type = dec(u.subarray(p + 4, p + 8));
      if (type === 'tEXt') {
        const d = u.subarray(p + 8, p + 8 + len), z = d.indexOf(0);
        if (z > 0 && dec(d.subarray(0, z)) === META_KEY) {
          let s = ''; for (let i = z + 1; i < d.length; i += 8192) s += dec(d.subarray(i, Math.min(d.length, i + 8192)));
          return parse(s);
        }
      }
      if (type === 'IEND') break;
      p += 12 + len;
    }
  } else if (u[0] === 0xff && u[1] === 0xd8) {
    for (let p = 2; p + 4 <= u.length && u[p] === 0xff;) {
      const m = u[p + 1], len = dv.getUint16(p + 2);
      if (m === 0xfe) { let s = ''; const d = u.subarray(p + 4, p + 2 + len); for (let i = 0; i < d.length; i += 8192) s += dec(d.subarray(i, Math.min(d.length, i + 8192))); const o = parse(s); if (o) return o; }
      if (m === 0xda) break;
      p += 2 + len;
    }
  }
  return null;
}

// ---------------------------------------------------------------------------- il foglio
const blobOf = (c, type, q) => new Promise((res) => c.toBlob(res, type, q));
function fitFont(x, text, weight, family, max, min, width) {
  let s = max;
  for (; s > min; s -= 4) { x.font = `${weight} ${s}px ${family}`; if (x.measureText(text).width <= width) break; }
  x.font = `${weight} ${s}px ${family}`;
  return s;
}
/** Righe del codice: si va a capo dopo un trattino se non ci sta */
function codeLines(x, code, width) {
  if (x.measureText(code).width <= width) return [code];
  const parts = code.split(/(?<=-)/), lines = [''];
  for (const p of parts) {
    const t = lines[lines.length - 1] + p;
    if (lines[lines.length - 1] && x.measureText(t).width > width) lines.push(p); else lines[lines.length - 1] = t;
  }
  return lines;
}

/**
 * Prepara il file. images = [{ orig: canvas, name }] nell'ordine del codice; lid = canvas dell'anteprima.
 * → { blob, type: 'png' | 'jpg', name, meta }
 */
export async function makeSheet({ code, images, lid, robot = 'TM6 / TM7' }) {
  const L = sheetLayout(images.length);
  const c = document.createElement('canvas');
  c.width = L.W; c.height = L.H;
  const x = c.getContext('2d');
  const ink = '#14211d', soft = '#5b6b64', sun = '#b9832f';
  const sans = 'system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif', mono = 'ui-monospace, "SFMono-Regular", Menlo, Consolas, "DejaVu Sans Mono", monospace';
  // testata (bianca)
  x.fillStyle = '#ffffff'; x.fillRect(0, 0, L.W, L.head);
  const P = L.pad;
  let lidW = 0;
  if (lid?.width) {
    const lh = L.head - 2 * P - 40, lw = Math.round(lh * lid.width / lid.height);
    lidW = Math.min(lw, Math.round(L.W * 0.32));
    const h2 = Math.round(lidW * lid.height / lid.width);
    x.save();
    x.beginPath(); if (x.roundRect) x.roundRect(L.W - P - lidW, P + 20, lidW, h2, 24); else x.rect(L.W - P - lidW, P + 20, lidW, h2); x.clip();
    x.drawImage(lid, L.W - P - lidW, P + 20, lidW, h2);
    x.restore();
  }
  const tw = L.W - 2 * P - (lidW ? lidW + 60 : 0);
  x.textBaseline = 'alphabetic'; x.fillStyle = sun;
  fitFont(x, 'x', 700, sans, 44, 44, tw);
  x.fillText(`MILA BOTTEGA · COPERCHIO ${robot} · IMMAGINI DEL CLIENTE`.slice(0, 80), P, P + 50);
  x.fillStyle = soft; x.font = `600 40px ${sans}`;
  x.fillText('Il codice:', P, P + 140);
  x.fillStyle = ink;
  const fs = fitFont(x, code, 700, mono, 120, 60, tw);
  let lines = codeLines(x, code, tw);
  if (lines.length > 3) { fitFont(x, code, 700, mono, 60, 40, tw * 3); lines = codeLines(x, code, tw); }
  let y = P + 140 + fs * 1.1;
  for (const ln of lines.slice(0, 4)) { x.fillText(ln, P, y); y += fs * 1.15; }
  x.fillStyle = soft;
  const info = 'Su Etsy: incolla il codice nel campo «personalizzazione» e carica questo file. Non serve altro.';
  fitFont(x, info, 500, sans, 44, 26, tw);
  x.fillText(info, P, L.head - P);
  // riquadri delle immagini
  x.fillStyle = '#ffffff'; x.fillRect(0, L.head, L.W, L.H - L.head);
  x.fillStyle = '#e8e2d4'; x.fillRect(0, L.head - 6, L.W, 6); // riga sotto la testata
  L.boxes.forEach((b, i) => {
    const im = images[i];
    x.fillStyle = ink; x.font = `700 48px ${sans}`;
    const label = `Immagine ${b.n} di ${images.length}${im?.name ? ' · ' + im.name : ''}`;
    fitFont(x, label, 700, sans, 48, 24, b.w);
    x.fillText(label, b.x - 20, b.y - 40);
    x.clearRect(b.x, b.y, b.w, b.h); // dentro al riquadro: fondo trasparente, come l'originale
    x.strokeStyle = '#d9d1c0'; x.lineWidth = 4; x.strokeRect(b.x - 22, b.y - 22, b.w + 44, b.h + 44); // cornice staccata dal riquadro
    if (!im?.orig) return;
    const k = Math.min(1, b.w / im.orig.width, b.h / im.orig.height);
    const w = Math.round(im.orig.width * k), h = Math.round(im.orig.height * k);
    x.drawImage(im.orig, b.x + Math.round((b.w - w) / 2), b.y + Math.round((b.h - h) / 2), w, h);
  });
  const meta = { v: 1, code, sheet: { w: L.W, h: L.H }, boxes: L.boxes, names: images.map((im) => im?.name || '') };
  const [pre, par = ''] = code.split('-');
  const base = ('milabottega-coperchio-' + pre + '-' + par.slice(-5)).replace(/[^A-Za-z0-9-]/g, '');
  let blob = await blobOf(c, 'image/png');
  if (blob && blob.size <= MAX_BYTES) {
    return { blob: new Blob([pngWithText(await blob.arrayBuffer(), META_KEY, asciiJson(meta))], { type: 'image/png' }), type: 'png', name: base + '.png', meta };
  }
  // troppo pesante (foto): JPG, fondo bianco
  const j = document.createElement('canvas');
  j.width = L.W; j.height = L.H;
  const jx = j.getContext('2d');
  jx.fillStyle = '#ffffff'; jx.fillRect(0, 0, L.W, L.H); jx.drawImage(c, 0, 0);
  for (const q of [0.92, 0.85, 0.75, 0.6]) {
    blob = await blobOf(j, 'image/jpeg', q);
    if (blob.size <= MAX_BYTES) break;
  }
  return { blob: new Blob([jpgWithComment(await blob.arrayBuffer(), asciiJson(meta))], { type: 'image/jpeg' }), type: 'jpg', name: base + '.jpg', meta };
}

// ---------------------------------------------------------------------------- lettura in laboratorio
/** Toglie i bordi vuoti (trasparenti o quasi bianchi) attorno all'immagine ritagliata */
function trim(c) {
  const x = c.getContext('2d', { willReadFrequently: true }), { width: w, height: h } = c;
  const d = x.getImageData(0, 0, w, h).data;
  const empty = (i) => d[i + 3] < 10 || (d[i] > 244 && d[i + 1] > 244 && d[i + 2] > 244);
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let xx = 0; xx < w; xx++) if (!empty((y * w + xx) * 4)) { if (xx < x0) x0 = xx; if (xx > x1) x1 = xx; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return null;
  const o = document.createElement('canvas');
  o.width = x1 - x0 + 1; o.height = y1 - y0 + 1;
  o.getContext('2d').drawImage(c, x0, y0, o.width, o.height, 0, 0, o.width, o.height);
  return o;
}

/**
 * Legge il file del cliente. codeFallback(): il codice incollato a mano (se nel file non ci sono i dati).
 * countFor(code) → numero di immagini nel codice (serve senza dati nascosti).
 * → { code, fromMeta, images: [{ canvas, n, name }] }  oppure lancia un errore con un messaggio semplice.
 */
export async function readSheet(file, { codeFallback, countFor }) {
  const buf = await file.arrayBuffer();
  const meta = readMeta(buf);
  const code = meta?.code || codeFallback?.() || '';
  if (!code) throw new Error('Nel file non trovo il codice nascosto (forse Etsy l\'ha tolto): incolla il codice scritto in alto nel file, poi carica di nuovo il file.');
  let bmp;
  try { bmp = await createImageBitmap(new Blob([buf], { type: file.type || 'image/png' })); } catch { throw new Error('Non riesco ad aprire questo file: serve il PNG (o JPG) scaricato dal configuratore.'); }
  let boxes, sx, sy;
  if (meta?.boxes?.length && meta.sheet?.w) {
    boxes = meta.boxes; sx = bmp.width / meta.sheet.w; sy = bmp.height / meta.sheet.h;
  } else {
    const n = countFor(code);
    if (!n) throw new Error('Il codice non ha immagini: non c\'è niente da ritagliare.');
    const L = sheetLayout(n);
    boxes = L.boxes; sx = bmp.width / L.W; sy = bmp.height / L.H;
    if (Math.abs(sx - sy) > 0.02 * sx) throw new Error('Il file non ha la forma che mi aspetto per questo codice: controlla che il codice e il file siano dello stesso ordine.');
  }
  const images = [];
  for (const b of boxes) {
    // un pixel in meno per lato se il file è stato rimpicciolito (i bordi si sfumano)
    const e = sx < 0.999 ? 1 : 0;
    const x0 = Math.round(b.x * sx) + e, y0 = Math.round(b.y * sy) + e;
    const w = Math.round(b.w * sx) - 2 * e, h = Math.round(b.h * sy) - 2 * e;
    const c = document.createElement('canvas');
    c.width = Math.max(1, w); c.height = Math.max(1, h);
    c.getContext('2d').drawImage(bmp, x0, y0, w, h, 0, 0, w, h);
    const t = trim(c);
    images.push({ canvas: t, n: b.n, name: meta?.names?.[b.n - 1] || '' });
  }
  bmp.close?.();
  return { code, fromMeta: !!meta, images };
}
