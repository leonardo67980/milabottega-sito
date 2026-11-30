// ============================================================================
// Coperchio TM6 / TM7 · i motivi di fondo, con la stessa matematica del
// generatore di laboratorio (stessi numeri casuali, stessi passaggi): con la
// stessa quantità e la stessa variante il disegno viene uguale a quello che
// Leonardo rifà nel generatore. Niente DOM qui dentro: si prova anche in node.
//
// Coordinate in mm, origine al centro del pezzo, y verso l'alto (come il
// generatore). Chi disegna sul canvas (y verso il basso) gira la y.
// ============================================================================

/** Numeri casuali ripetibili (mulberry32), identici al generatore */
export function rng(seed) {
  let a = (Math.round(seed) || 1) * 2654435761 >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// la faccia in vista ha uno smusso di 0,6 mm: il disegno sta almeno 3 mm dentro
export const FACE_CHAMFER = 0.6;
export const MIN_MARGIN = FACE_CHAMFER + 2.4;

/** Misure vere del pezzo in posizione d'uso (come coverDims del generatore, valori di base) */
export const DIMS = {
  tm7: { Wo: 248.4 + 4, Do: 165.4 + 4, Ro: 15 + 2, knob: null },
  tm6: { Wo: 181.5, Do: 113.5 + 4, Ro: 7, knob: { x: 181.5 / 2 - 8.8 + 22.5, y: 3.5, r: 22.5 } },
};

/** Distanza con segno dal bordo del piano (negativa dentro). TM6: con l'incavo della manopola. */
export function sdPlate(M, x, y) {
  const hw = M.Wo / 2, hh = M.Do / 2, r = M.Ro;
  const qx = Math.abs(x) - (hw - r), qy = Math.abs(y) - (hh - r);
  let d = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
  if (M.knob) d = Math.max(d, M.knob.r - Math.hypot(x - M.knob.x, y - M.knob.y));
  return d;
}
/** Solo la parte «rettangolo con angoli tondi» (per le prove a vertici) */
function sdRR(M, x, y) {
  const hw = M.Wo / 2, hh = M.Do / 2, r = M.Ro;
  const qx = Math.abs(x) - (hw - r), qy = Math.abs(y) - (hh - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

/** Riquadro dell'area rientrata di «inset» dal bordo */
export function areaBounds(M, inset) {
  const w = M.Wo - 2 * inset, h = M.Do - 2 * inset;
  return { minX: -w / 2, maxX: w / 2, minY: -h / 2, maxY: h / 2, w, h, cx: 0, cy: 0 };
}

/**
 * Il poligono (cerchio a «seg» lati, come K.circle) di raggio r in (x, y) sta tutto dentro l'area
 * rientrata di inset e lontano almeno r dalle zone da evitare (avoid(x,y) = distanza dalla zona)?
 */
function circleInside(M, inset, x, y, r, seg, avoid) {
  for (let k = 0; k < seg; k++) {
    const a = (k / seg) * Math.PI * 2;
    if (sdRR(M, x + r * Math.cos(a), y + r * Math.sin(a)) + inset > 1e-9) return false;
  }
  if (M.knob) {
    // incavo della manopola (concavo): distanza vera fra il centro dell'incavo e i lati del poligono
    const kx = M.knob.x, ky = M.knob.y, kr = M.knob.r + inset;
    if (Math.hypot(x - kx, y - ky) - r > kr) { /* lontano: va bene */ } else {
      for (let k = 0; k < seg; k++) {
        const a0 = (k / seg) * Math.PI * 2, a1 = ((k + 1) / seg) * Math.PI * 2;
        const ax = x + r * Math.cos(a0), ay = y + r * Math.sin(a0), bx = x + r * Math.cos(a1), by = y + r * Math.sin(a1);
        const ex = bx - ax, ey = by - ay, t = Math.max(0, Math.min(1, ((kx - ax) * ex + (ky - ay) * ey) / (ex * ex + ey * ey)));
        if (Math.hypot(ax + ex * t - kx, ay + ey * t - ky) < kr - 1e-9) return false;
      }
    }
  }
  if (avoid && avoid(x, y) < r * Math.cos(Math.PI / seg)) return false;
  return true;
}

// ---------------------------------------------------------------------------- Voronoi (cristalli)
function clipHalf(poly, nx, ny, c) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const da = nx * a[0] + ny * a[1] - c, db = nx * b[0] + ny * b[1] - c;
    if (da <= 0) out.push(a);
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
      const s = da / (da - db);
      out.push([a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s]);
    }
  }
  return out;
}
export const areaOf = (q) => q.reduce((s, a, i) => { const b = q[(i + 1) % q.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0) / 2;
const perimeter = (q) => q.reduce((s, a, i) => { const b = q[(i + 1) % q.length]; return s + Math.hypot(b[0] - a[0], b[1] - a[1]); }, 0);

/** Poligono convesso (antiorario) rientrato di r: intersezione dei lati spostati verso dentro */
function insetConvex(poly, r) {
  let out = poly.slice();
  for (let i = 0; i < poly.length && out.length >= 3; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy);
    if (l < 1e-9) continue;
    const nx = -dy / l, ny = dx / l; // normale verso dentro
    out = clipHalf(out, -nx, -ny, -(nx * a[0] + ny * a[1] + r));
  }
  return out.length >= 3 && areaOf(out) > 1e-6 ? out : null;
}

/**
 * Celle di Voronoi come nel generatore (voronoiCells): stessi semi, stesse bisettrici.
 * Ogni cella torna come { poly (rientrato), r }: la cella vera è il poligono allargato di r con gli
 * angoli tondi (sul canvas: riempi e ripassa con tratto 2r e giunzioni tonde).
 */
export function voronoiCells({ L, y0, y1, count, w, seed, round = 0 }) {
  const H = y1 - y0;
  if (H <= w * 2 || L <= w * 2) return [];
  const rand = rng(seed);
  const cols = Math.max(3, Math.round(Math.sqrt((count * L) / H))), rows = Math.max(1, Math.round(count / cols));
  const cw = L / cols, ch = H / rows, seeds = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) seeds.push([(c + 0.5 + (rand() - 0.5) * 0.8 + (r % 2) * 0.5) * cw, y0 + (r + 0.5 + (rand() - 0.5) * 0.8) * ch]);
  const all = [];
  for (const s of seeds) for (const k of [-1, 0, 1]) all.push([s[0] + k * L, s[1]]);
  const reach = 3 * Math.max(cw, ch);
  const cells = [];
  for (const s of seeds) {
    let poly = [[s[0] - reach, y0 + w / 2], [s[0] + reach, y0 + w / 2], [s[0] + reach, y1 - w / 2], [s[0] - reach, y1 - w / 2]];
    for (const o of all) {
      const dx = o[0] - s[0], dy = o[1] - s[1], d = Math.hypot(dx, dy);
      if (d < 1e-9 || d > reach) continue;
      poly = clipHalf(poly, dx / d, dy / d, (dx * s[0] + dy * s[1]) / d + d / 2 - w / 2);
      if (poly.length < 3) break;
    }
    if (poly.length < 3 || areaOf(poly) < w * w * 0.5) continue;
    let rr = 0;
    if (round > 0) {
      // spigoli arrotondati: dentro e di nuovo fuori dello stesso raggio (la cella resta convessa)
      rr = Math.min(round, Math.sqrt(areaOf(poly)) * 0.3);
      const inner = insetConvex(poly, rr);
      if (!inner) continue;
      const a = areaOf(inner) + perimeter(inner) * rr + Math.PI * rr * rr;
      if (a < w * w * 0.5) continue;
      poly = inner;
    }
    cells.push({ poly, r: rr });
  }
  return cells;
}

// ---------------------------------------------------------------------------- i motivi
/**
 * Motivo «kind» dentro l'area del piano rientrata di «inset» (come pattern() del generatore).
 * p: { w (spessore linee), n (quantità), seed, angle } · avoid: (x,y) => distanza dalle scritte già
 * allargate dello spazio libero (solo per pois e fiocchi, che si tolgono interi).
 * Ritorna { strokes: [{pts, closed}], dots: [{x,y,r}], flakes: [{x,y,r,level,rot,strokes}],
 *           voronoi: { cells, dx: [..] } | null } — tutto da tagliare dentro l'area.
 */
export function patternGeometry(kind, M, inset, { w, n, seed, angle = 0 }, avoid = null) {
  const b = areaBounds(M, inset);
  const rand = rng(seed);
  const strokes = [], dots = [], flakes = [];
  let voronoi = null;
  const pad = Math.max(b.w, b.h) * 0.05;
  if (kind === 'triangoli') {
    const cols = Math.max(2, Math.round(n)), rows = Math.max(2, Math.round((n * b.h) / b.w));
    const cw = (b.w + 2 * pad) / cols, ch = (b.h + 2 * pad) / rows;
    const P = [];
    for (let j = 0; j <= rows; j++) {
      P.push([]);
      for (let i = 0; i <= cols; i++) {
        const edge = i === 0 || j === 0 || i === cols || j === rows;
        const jx = edge ? 0 : (rand() - 0.5) * cw * 0.7, jy = edge ? 0 : (rand() - 0.5) * ch * 0.7;
        P[j].push([b.minX - pad + i * cw + jx, b.minY - pad + j * ch + jy]);
      }
    }
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
      if (i < cols) strokes.push({ pts: [P[j][i], P[j][i + 1]] });
      if (j < rows) strokes.push({ pts: [P[j][i], P[j + 1][i]] });
      if (i < cols && j < rows) strokes.push({ pts: rand() < 0.5 ? [P[j][i], P[j + 1][i + 1]] : [P[j][i + 1], P[j + 1][i]] });
    }
  } else if (kind === 'linee') {
    const side = (s, t) => [
      [b.minX + t * b.w, b.minY], [b.maxX, b.minY + t * b.h], [b.maxX - t * b.w, b.maxY], [b.minX, b.maxY - t * b.h],
    ][s];
    const count = Math.max(3, Math.round(n));
    for (let k = 0; k < count; k++) {
      const s1 = Math.floor(rand() * 4), s2 = (s1 + 1 + Math.floor(rand() * 3)) % 4;
      const a = side(s1, 0.1 + rand() * 0.8), c = side(s2, 0.1 + rand() * 0.8);
      const dx = c[0] - a[0], dy = c[1] - a[1], l = Math.hypot(dx, dy) || 1;
      strokes.push({ pts: [[a[0] - (dx / l) * pad, a[1] - (dy / l) * pad], [c[0] + (dx / l) * pad, c[1] + (dy / l) * pad]] });
    }
  } else if (kind === 'onde' || kind === 'righe') {
    const a = (angle * Math.PI) / 180, R = Math.hypot(b.w, b.h) / 2 + pad;
    const count = Math.max(2, Math.round(n)), gap = (2 * R) / count;
    const amp = kind === 'onde' ? gap * 0.32 : 0, period = Math.max(20, gap * 4);
    for (let k = 0; k <= count; k++) {
      const v = -R + k * gap, pts = [];
      for (let u = -R; u <= R + 1e-6; u += kind === 'onde' ? 2 : 2 * R) {
        const vv = v + amp * Math.sin((u / period) * Math.PI * 2);
        pts.push([b.cx + u * Math.cos(a) - vv * Math.sin(a), b.cy + u * Math.sin(a) + vv * Math.cos(a)]);
      }
      strokes.push({ pts });
    }
  } else if (kind === 'esagoni') {
    const s = Math.max(4, b.w / Math.max(2, n)) / Math.sqrt(3);
    const dx = s * Math.sqrt(3), dy = s * 1.5;
    for (let j = -1; j * dy <= b.h + dy; j++)
      for (let i = -1; i * dx <= b.w + dx; i++) {
        const cx = b.minX + i * dx + (j % 2 ? dx / 2 : 0), cy = b.minY + j * dy;
        const pts = [];
        for (let k = 0; k < 6; k++) pts.push([cx + s * Math.cos(Math.PI / 6 + (k * Math.PI) / 3), cy + s * Math.sin(Math.PI / 6 + (k * Math.PI) / 3)]);
        strokes.push({ pts, closed: true });
      }
  } else if (kind === 'pois') {
    const g = Math.max(4, b.w / Math.max(2, n)), r = Math.max(w * 0.8, g * 0.22);
    for (let j = 0; j * g * 0.87 <= b.h + g; j++)
      for (let i = -1; i * g <= b.w + g; i++) {
        const x = b.minX + i * g + (j % 2 ? g / 2 : 0), y = b.minY + j * g * 0.87;
        // solo pois interi: quelli tagliati dal bordo (o vicino alle scritte) si tolgono
        if (circleInside(M, inset, x, y, r, 32, avoid)) dots.push({ x, y, r });
      }
  } else if (kind === 'fiocchi') {
    // prima pochi fiocchi grandi, poi medi, poi tanti piccoli negli spazi rimasti; mai sovrapposti, solo interi
    const g = Math.max(10, b.w / Math.max(2, n));
    const placed = [];
    const fits = (x, y, r) => {
      for (const q of placed) if (Math.hypot(q.x - x, q.y - y) < q.r + r + Math.max(2.5, g * 0.12)) return false;
      return circleInside(M, inset, x, y, r + w * 0.6, 24, avoid);
    };
    const flake = (x, y, r, level) => {
      const rot = rand() * Math.PI, fs = [];
      for (let k = 0; k < 6; k++) {
        const a = rot + (k * Math.PI) / 3, ca = Math.cos(a), sa = Math.sin(a);
        const P = (u, v) => [x + u * ca - v * sa, y + u * sa + v * ca];
        fs.push({ pts: [P(level === 2 ? r * 0.22 : 0, 0), P(r, 0)] });
        const br = level === 2 ? [[0.5, 0.34], [0.78, 0.2]] : level === 1 ? [[0.6, 0.3]] : [];
        for (const [t, l] of br) {
          const d = l * r * 0.5, h = l * r * 0.866;
          fs.push({ pts: [P(t * r, 0), P(t * r + d, h)] }, { pts: [P(t * r, 0), P(t * r + d, -h)] });
        }
      }
      if (level === 2) fs.push({ pts: [0, 1, 2, 3, 4, 5].map((k) => [x + r * 0.22 * Math.cos(rot + (k * Math.PI) / 3), y + r * 0.22 * Math.sin(rot + (k * Math.PI) / 3)]), closed: true });
      return { x, y, r, level, rot, strokes: fs };
    };
    const area = b.w * b.h;
    const levels = [
      { level: 2, rMin: g * 0.42, rMax: g * 0.55, count: Math.max(2, Math.round(area / (g * g * 6))) },
      { level: 1, rMin: g * 0.26, rMax: g * 0.36, count: Math.round(area / (g * g * 2.2)) },
      { level: 0, rMin: Math.max(2.2, g * 0.12), rMax: Math.max(2.8, g * 0.18), count: Math.round(area / (g * g * 0.9)) },
    ];
    for (const L of levels) {
      let got = 0;
      for (let t = 0; t < L.count * 40 && got < L.count; t++) {
        const r = L.rMin + rand() * (L.rMax - L.rMin);
        const x = b.minX + r + rand() * Math.max(0, b.w - 2 * r), y = b.minY + r + rand() * Math.max(0, b.h - 2 * r);
        if (!fits(x, y, r)) continue;
        placed.push({ x, y, r });
        flakes.push(flake(x, y, r, L.level));
        got++;
      }
    }
    // solo fiocchi interi: le punte dei bracci (tratto tondo largo w) devono stare dentro
    for (let i = flakes.length - 1; i >= 0; i--) {
      const f = flakes[i];
      const ok = f.strokes.every((s) => s.pts.every(([x, y]) => sdPlate(M, x, y) + inset <= -w / 2 + 1e-6 && (!avoid || avoid(x, y) >= w / 2)));
      if (!ok) flakes.splice(i, 1);
    }
  } else if (kind === 'voronoi') {
    const L = b.w + 2 * pad;
    const cells = voronoiCells({ L, y0: b.minY - pad, y1: b.maxY + pad, count: Math.max(4, Math.round(n * n * 0.7)), w, seed, round: w });
    // le celle si ripetono a ±L (la striscia si richiude): così i bordi sinistro e destro sono coperti
    voronoi = { cells, dx: [-L, 0, L].map((d) => d + b.minX - pad) };
  }
  return { strokes, dots, flakes, voronoi, bounds: b };
}
