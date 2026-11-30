// ============================================================================
// Mila Bottega · area laboratorio: da un codice all'anteprima e alla scheda
// completa, per rifare l'oggetto nel generatore. Legge i codici di tutti i
// prodotti: riconosce il prodotto dall'inizio del codice (MB6, MB7, MBT…).
// ============================================================================
import { unpackCode, codeFromHash } from './config.js';
import { prodottoPerConfiguratore } from './prodotti.js';
import { Viewer3D, loadFonts } from './cover3d.js';
import { loadPlugin, pluginIdForPrefix, PREFISSI } from '../configuratori/index.js';
import { $, esc, toast, copyText } from './site.js';

document.documentElement.classList.add('js');
const inp = $('#codeIn'), out = $('#labOut'), msg = $('#labMsg'), viewEl = $('#labView');
let viewer = null, previews = {}, last = null;

$('#labPrefissi').textContent = Object.keys(PREFISSI).join(', ');

async function read(raw, { silent = false } = {}) {
  const u = unpackCode(raw);
  msg.className = 'lab-msg';
  if (!u.ok) { if (!silent) { msg.textContent = u.error; msg.classList.add('is-err'); } return null; }
  const pid = pluginIdForPrefix(u.prefix);
  if (!pid) { msg.textContent = `Non conosco i codici che cominciano con «${u.prefix}».`; msg.classList.add('is-err'); return null; }
  const plugin = await loadPlugin(pid);
  await loadFonts(); // le scritte si misurano con i caratteri veri
  const d = plugin.decode(u);
  if (!d.ok) { msg.textContent = d.error; msg.classList.add('is-err'); return null; }
  const st = d.state;
  await plugin.prepare?.(st); // i caratteri delle scritte (coperchio)
  plugin.onChange?.(st);
  msg.textContent = u.warning || 'Codice letto correttamente.';
  msg.classList.add(u.warning ? 'is-warn' : 'is-ok');

  if (!viewer) viewer = new Viewer3D(viewEl, { interactive: true });
  const pv = (previews[pid] ||= plugin.createPreview());
  const metrics = pv.update(st) || {};
  if (viewer.ok) viewer.setContent(pv.object, pv.size(st));
  else { viewEl.querySelector('canvas')?.remove(); pv.canvas.className = 'cfg-flat'; viewEl.appendChild(pv.canvas); }

  const canonical = plugin.encode(st);
  const prod = prodottoPerConfiguratore(pid);
  const rows = plugin.spec(st, metrics);
  const summary = plugin.summary(st);
  last = { code: canonical, summary, rows, state: st, plugin: pid, pluginObj: plugin,
    repaint() { pv.update(st); if (viewer.ok) viewer.setContent(pv.object, pv.size(st)); } };
  out.hidden = false;
  out.innerHTML = `
    <p class="lab-prod">${esc(prod?.nome || plugin.nome)}</p>
    <p class="lab-sum">${esc(summary)}</p>
    <table class="lab-table"><tbody>${rows.map(([k, v, key]) => `<tr><th scope="row">${esc(k)}${key ? ` <code class="lab-key">${esc(key)}</code>` : ''}</th><td>${esc(v)}</td></tr>`).join('')}</tbody></table>
    <p class="lab-code">Codice: <code>${esc(canonical)}</code></p>
    <div class="lab-btns">
      <button type="button" class="btn btn-small btn-green" id="labCopy">Copia la scheda</button>
      ${plugin.appParams ? '<button type="button" class="btn btn-small btn-line" id="labApp">Copia parametri per l\'app</button>' : ''}
      <button type="button" class="btn btn-small btn-line" id="labPrint">Stampa</button>
      <button type="button" class="btn btn-small btn-line" id="labReset">Vista iniziale</button>
    </div>`;
  $('#labCopy').onclick = async () => toast((await copyText([prod?.nome || plugin.nome, canonical, summary, '', ...rows.map(([k, v, key]) => `${k}${key ? ` [${key}]` : ''}: ${v}`)].join('\n'))) ? 'Scheda copiata.' : 'Non riesco a copiare.');
  if (plugin.appParams) $('#labApp').onclick = async () => toast((await copyText(JSON.stringify(plugin.appParams(st), null, 2))) ? 'Parametri copiati: incollali nel generatore.' : 'Non riesco a copiare.');
  $('#labPrint').onclick = () => print();
  $('#labReset').onclick = () => viewer?.resetView();
  history.replaceState(null, '', '#c=' + canonical);
  document.body.classList.add('has-code');
  window.__lab = last;
  return last;
}

// ---------------------------------------------------------------------------- il file del cliente (immagini del coperchio)
const fileIn = $('#labFileIn'), fileMsg = $('#labFileMsg'), imgsEl = $('#labImgs'), drop = $('#labDrop');
const say = (t, cls) => { fileMsg.className = 'lab-msg' + (cls ? ' ' + cls : ''); fileMsg.textContent = t; };
async function readFile(file) {
  if (!file) return;
  say('Leggo il file…');
  imgsEl.hidden = true; imgsEl.innerHTML = '';
  try {
    const [{ readSheet }, cop] = await Promise.all([import('../configuratori/coperchio-foglio.js'), loadPlugin('coperchio')]);
    const r = await readSheet(file, {
      codeFallback: () => inp.value.trim(),
      countFor: (c) => { const u = unpackCode(c); const d = u.ok && cop.prefixes.includes(u.prefix) ? cop.decode(u) : null; return d?.ok ? cop.imageCount(d.state) : 0; },
    });
    inp.value = r.code;
    const res = await read(r.code);
    if (!res) throw new Error('Il codice del file non si legge: controlla di aver caricato il file giusto.');
    if (!res.pluginObj.attachImages) throw new Error('Questo codice non è di un coperchio: il file non serve.');
    const want = res.pluginObj.imageCount(res.state), got = r.images.filter((x) => x.canvas).length;
    const n = res.pluginObj.attachImages(res.state, r.images);
    res.repaint();
    const base = r.fromMeta ? 'Codice letto dal file.' : 'Nel file non c\'erano i dati nascosti: ho usato il codice incollato e la disposizione fissa.';
    say(`${base} ${n} ${n === 1 ? 'immagine messa' : 'immagini messe'} nell'anteprima${want !== got ? ` (il codice ne chiede ${want}, nel file ne ho trovate ${got})` : ''}.`, want === n ? 'is-ok' : 'is-warn');
    imgsEl.innerHTML = r.images.map((x, i) => x.canvas ? `<figure class="lab-img"><div class="lab-img-th"></div><figcaption>Immagine ${x.n}${x.name ? ' · ' + esc(x.name) : ''} <small>${x.canvas.width} × ${x.canvas.height} px</small></figcaption><button type="button" class="btn btn-small btn-line" data-dl="${i}">Scarica immagine ${x.n}</button></figure>` : `<figure class="lab-img"><figcaption>Immagine ${x.n}: riquadro vuoto</figcaption></figure>`).join('');
    imgsEl.querySelectorAll('.lab-img-th').forEach((th, k) => { const c = r.images.filter((x) => x.canvas)[k].canvas, t = document.createElement('img'); t.alt = ''; t.src = c.toDataURL('image/png'); th.appendChild(t); });
    imgsEl.onclick = (e) => {
      const b = e.target.closest('[data-dl]');
      if (!b) return;
      const x = r.images[+b.dataset.dl];
      x.canvas.toBlob((blob) => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob); a.download = `immagine-${x.n}-${r.code.split('-').slice(0, 2).join('-')}.png`;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      }, 'image/png');
    };
    imgsEl.hidden = false;
    window.__labFile = { code: r.code, fromMeta: r.fromMeta, images: r.images.map((x) => x.canvas && [x.canvas.width, x.canvas.height]), attached: n };
  } catch (e) {
    console.warn(e);
    say(e.message || 'Non riesco a leggere il file.', 'is-err');
  }
}
fileIn.addEventListener('change', () => { readFile(fileIn.files[0]); fileIn.value = ''; });
drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('is-over'); });
drop.addEventListener('dragleave', () => drop.classList.remove('is-over'));
drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('is-over'); readFile(e.dataTransfer.files[0]); });

$('#labForm').addEventListener('submit', (e) => { e.preventDefault(); read(inp.value); });
inp.addEventListener('paste', () => setTimeout(() => read(inp.value), 0));
const h = codeFromHash();
if (h) { inp.value = h; read(h); }
// un altro codice incollato nell'indirizzo
addEventListener('hashchange', () => { const c = codeFromHash(); if (c && c !== last?.code) { inp.value = c; read(c); } });
window.__read = read;
