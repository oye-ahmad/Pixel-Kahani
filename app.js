{
const { B, step, defaults, python, closeness, at } = Engine;
const $ = id => document.getElementById(id);
const CATS = { tone: 'Light', colour: 'Colour', smooth: 'Smooth', edge: 'Edges', cut: 'Segment', shape: 'Shapes', freq: 'Frequency', feature: 'Features', geo: 'Geometry', mix: 'Mix' };
const TOPICS = CHAPTERS.flatMap(c => c[2]), SHADES = ['cut', 'tone', 'colour', 'smooth', 'edge', 'cut', 'shape', 'freq', 'feature', 'geo', 'mix'];
const chapterOf = id => CHAPTERS.findIndex(c => c[2].includes(id)), nameOf = id => LESSONS[id].name || B[id].name;
const PHOTOS = { cat: 'Cat', astronaut: 'Astronaut', rocket: 'Rocket', coins: 'Coins', page: 'Shaded page' };
const mk = (id, p = {}) => ({ id, p: { ...defaults(id), ...p } });
const RECIPES = [
  ['Count the coins', 'coins', () => [mk('gauss', { k: 3 }), mk('sobel'), mk('thresh', { t: 30 }), mk('combo', { op: 'close', k: 5 }), mk('combo', { op: 'open', k: 19 }), mk('count')]],
  ['Pencil sketch', 'cat', () => [mk('gauss', { k: 21 }), mk('blend', { how: 'divide' }), mk('gray'), mk('gamma', { g: 2 })]],
  ['Outlines in real colour', 'cat', () => [mk('gauss'), mk('sobel'), mk('light', { b: 60, c: 2.5 }), mk('blend', { how: 'multiply' })]],
  ['Rocket at night', 'rocket', () => [mk('gauss'), mk('sobel'), mk('light', { b: 60, c: 2.5 }), mk('blend', { how: 'multiply' }), mk('gamma', { g: 0.5 })]],
  ['Rescue a shaded page', 'page', () => [mk('gauss', { k: 3 }), mk('adapt', { k: 25, c: 12 })]],
  ['Repair a speckled photo', 'astronaut', () => [mk('noise', { n: 12 }), mk('median', { k: 5 }), mk('sharp', { a: 0.4 })]],
  ['Screen print', 'astronaut', () => [mk('median', { k: 9 }), mk('poster', { n: 3 })]],
];
const MYSTERIES = [
  ['astronaut', [mk('invert')], 'One block did all of this.'],
  ['cat', [mk('median', { k: 11 }), mk('poster', { n: 3 })], 'Flat patches of colour with smooth borders.'],
  ['coins', [mk('gauss', { k: 9 }), mk('otsu')], 'Clean shapes, and nobody picked the cut-off by hand.'],
  ['rocket', [mk('gray'), mk('combo', { op: 'gradient', k: 5 }), mk('invert')], 'Dark outlines on white paper, but no edge block was used.'],
  ['page', [mk('adapt', { k: 21, c: 10 }), mk('erode', { k: 3 })], 'The shadow is gone and the ink got heavier.'],
  ['astronaut', [mk('canny', { lo: 60, hi: 150 }), mk('dilate', { k: 5 }), mk('blend', { how: 'mask' })], 'The original colours came back, but only in some places.'],
  ['rocket', [mk('pixelate', { k: 12 }), mk('gauss', { k: 21 })], 'Detail was thrown away first and softened second.'],
  ['cat', [mk('lowpass', { r: 12, type: 'ideal' })], 'Look for ripples beside the edges.'],
  ['astronaut', [mk('range', { h: 6, w: 8, s: 150, v: 80 }), mk('combo', { op: 'close', k: 5 }), mk('blend', { how: 'mask' })], 'Only one colour was allowed to stay.'],
  ['cat', [mk('gauss', { k: 5 }), mk('dog', { a: 3, b: 9, g: 6 }), mk('invert')], 'Pencil lines of one particular thickness.'],
];

let S = { mode: 'learn', topic: null, done: [], photo: 'cat', tphoto: '', chain: RECIPES[2][2](), sel: 1, px: [150, 120], q: 1, view: 'after', level: 0, solved: [] };
let free = { chain: RECIPES[2][2](), sel: 1 }, src, srcName = '', scaled = false, steps = [], goal = null, base = 0, past = [], future = [], own = null, dirty = 0, raf = 0, loadId = 0;
const clone = x => JSON.parse(JSON.stringify(x));

// ---- drawing helpers ----
function paint(cv, im) {
  cv.width = im.w; cv.height = im.h;
  const o = new ImageData(im.w, im.h), d = o.data;
  for (let i = 0, j = 0; j < d.length; i += im.c, j += 4) { d[j] = im.d[i]; d[j + 1] = im.d[i + (im.c > 1 ? 1 : 0)]; d[j + 2] = im.d[i + (im.c > 1 ? 2 : 0)]; d[j + 3] = 255; }
  cv.getContext('2d').putImageData(o, 0, 0);
}
const rgb = im => [0, 1, 2].map(q => at(im, ...S.px, q));
const valText = im => im.c === 1 ? String(at(im, ...S.px, 0)) : rgb(im).join(', ');
const css = im => `rgb(${rgb(im)})`;
const photoNow = () => S.mode === 'mystery' ? MYSTERIES[S.level][0] : S.mode === 'learn' ? S.tphoto || LESSONS[S.topic].photo : S.photo;
const setPhoto = n => { if (S.mode === 'learn') S.tphoto = n; else S.photo = n; };
const imgAt = i => i < 0 ? src : steps[i].img;
const say = t => { $('msg').textContent = t; clearTimeout(say.t); say.t = setTimeout(() => $('msg').textContent = '', 5000); };

// ---- photos ----
function decode(url) {
  return new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = url; }).then(i => {
    const f = Math.min(1, 640 / Math.max(i.naturalWidth, i.naturalHeight)), w = Math.max(3, Math.round(i.naturalWidth * f)), h = Math.max(3, Math.round(i.naturalHeight * f));
    const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d', { willReadFrequently: true });
    x.imageSmoothingQuality = 'high'; x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.drawImage(i, 0, 0, w, h);
    const d = x.getImageData(0, 0, w, h).data; let grey = true;
    for (let j = 0; j < d.length && grey; j += 4) grey = d[j] === d[j + 1] && d[j] === d[j + 2];
    const n = grey ? 1 : 3, o = { w, h, c: n, d: new Uint8ClampedArray(w * h * n) };
    for (let j = 0, k = 0; j < d.length; j += 4) for (let q = 0; q < n; q++) o.d[k++] = d[j + q];
    return { im: o, scaled: f < 1 };
  });
}
async function usePhoto(name) {
  const id = ++loadId;
  const r = name === 'own' && own ? own : await decode(SAMPLE_DATA[name] || SAMPLE_DATA.cat);
  if (id !== loadId) return false;
  src = r.im; scaled = r.scaled; srcName = name;
  S.px = [Math.min(S.px[0], src.w - 1), Math.min(S.px[1], src.h - 1)];
  return true;
}
async function openFile(f) {
  if (!f) return;
  if (!src || $('work').hidden) return say('Open a lesson or Free play first, then add your photo.');
  if (S.mode === 'mystery') return say('Mysteries use their own photo. Open Free play or a lesson to use yours.');
  const url = URL.createObjectURL(f);
  try { own = await decode(url); } catch { return say('That file could not be opened. Try a JPG, PNG or WebP picture.'); } finally { URL.revokeObjectURL(url); }
  setPhoto('own'); if (!await usePhoto('own')) return;
  S.px = [src.w >> 1, src.h >> 1]; photoList(); rebuild();
}
const photoList = () => { $('photo').innerHTML = Object.entries(PHOTOS).concat(own ? [['own', 'Your photo']] : []).map(([k, v]) => `<option value="${k}">${v}</option>`).join(''); $('photo').value = photoNow(); };

// ---- running the chain ----
function run(fromStep = 0) {
  steps.length = Math.min(steps.length, S.chain.length);
  for (let i = fromStep; i < S.chain.length; i++) steps[i] = step(S.chain[i], imgAt(i - 1), src);
}
function later(i) { dirty = raf ? Math.min(dirty, i) : i; if (!raf) raf = requestAnimationFrame(() => { raf = 0; run(dirty); refresh(dirty); }); }
function summary(b) {
  if (b.off) return 'Turned off';
  return B[b.id].p.slice(0, 1).map(p => p.opts ? p.opts[b.p[p.key]] : p.label === 'Window size' ? `${b.p[p.key]} × ${b.p[p.key]}` : (p.unit === '×' ? '×' : '') + b.p[p.key] + (p.unit === '×' ? '' : p.unit)).join('') || '\u00a0';
}
function rebuild(focus) {
  if (raf) { cancelAnimationFrame(raf); raf = 0; }
  S.sel = Math.max(-1, Math.min(S.sel, S.chain.length - 1));
  steps = []; run();
  const ol = $('chain'), sc = ol.scrollLeft;
  ol.innerHTML = [null, ...S.chain].map((b, i) => `<li data-i="${i - 1}" ${b ? 'draggable="true"' : ''} class="${b?.off ? 'isoff' : ''}" style="--c:var(--${b ? B[b.id].cat : 'cut'})"><button class="piece"><canvas></canvas><span class="body"><b>${b ? B[b.id].name : 'Photo'}</b><small></small></span><span class="val"><i></i><span></span></span></button></li>`).join('');
  ol.scrollLeft = sc;
  controls(); refresh(-1); select(S.sel, focus); lesson();
}
function refresh(fromStep) {
  document.querySelectorAll('#chain li').forEach(li => {
    const i = +li.dataset.i; if (i < fromStep) return;
    paint(li.querySelector('canvas'), imgAt(i));
    li.querySelector('small').textContent = i < 0 ? `${src.w} × ${src.h}` : steps[i].info.badge || summary(S.chain[i]);
  });
  pixel(); view(); $('py').textContent = python(S.chain, src, scaled); score(); store();
}
function select(i, focus) {
  S.sel = i;
  document.querySelectorAll('#chain li').forEach(li => { const on = +li.dataset.i === i, b = li.firstElementChild; b.setAttribute('aria-current', on);
    if (on) { const ol = $('chain'); if (li.offsetLeft - ol.offsetLeft < ol.scrollLeft || li.offsetLeft - ol.offsetLeft + li.offsetWidth > ol.scrollLeft + ol.clientWidth) ol.scrollLeft = li.offsetLeft - ol.offsetLeft - 60; if (focus) b.focus({ preventScroll: true }); } });
}
function pick(i) { select(i); controls(); view(); maths(); lesson(); store(); }

// ---- the selected block ----
function controls() {
  const b = S.chain[S.sel], d = b && B[b.id];
  $('b-name').textContent = d ? d.name : 'Your starting photo';
  $('b-about').textContent = d ? d.about : 'Pick a block in the chain to change it, or add a new one.';
  $('b-tools').hidden = !b;
  const about = b ? b.id : 'pixels', learn = S.mode === 'learn';
  $('b-learn').hidden = learn && (S.topic === about || !b); $('b-learn').textContent = learn ? `Open the ${nameOf(about)} lesson` : 'Read the lesson below';
  if (b && !learn) group(B[b.id].cat);
  if (b) { $('left').disabled = S.sel === 0; $('right').disabled = S.sel === S.chain.length - 1; $('off').textContent = b.off ? 'Turn on' : 'Turn off'; }
  $('controls').innerHTML = !d ? '' : d.p.map(p => p.opts
    ? `<label for="c-${p.key}">${p.label}<select id="c-${p.key}" data-k="${p.key}">${Object.entries(p.opts).map(([k, v]) => `<option value="${k}" ${k === b.p[p.key] ? 'selected' : ''}>${v}</option>`).join('')}</select></label>`
    : `<label for="c-${p.key}">${p.label}<output>${b.p[p.key]}${p.unit}</output><input type="range" id="c-${p.key}" data-k="${p.key}" min="${p.min}" max="${p.max}" step="${p.step}" value="${b.p[p.key]}"></label>`).join('');
}
let before = null;
$('controls').addEventListener('input', e => {
  const b = S.chain[S.sel], k = e.target.dataset.k, p = B[b.id].p.find(x => x.key === k);
  before ??= JSON.stringify(S.chain);
  b.p[k] = p.opts ? e.target.value : +e.target.value;
  if (!p.opts) e.target.previousElementSibling.textContent = b.p[k] + p.unit;
  later(S.sel);
});
$('controls').addEventListener('change', () => { if (before && before !== JSON.stringify(S.chain)) { past.push(before); future = []; hist(); } before = null; });
const hist = () => { $('undo').disabled = !past.length; $('redo').disabled = !future.length; $('clear').disabled = !S.chain.length; };
function edit(f, focus) { past.push(JSON.stringify(S.chain)); if (past.length > 100) past.shift(); future = []; f(S.chain); hist(); rebuild(focus); }
function move(a, z) { if (a === z || z < 0 || z >= S.chain.length) return; edit(c => { c.splice(z, 0, ...c.splice(a, 1)); S.sel = z; }); }
const travel = (a, b) => { if (!a.length) return; b.push(JSON.stringify(S.chain)); S.chain = JSON.parse(a.pop()); hist(); rebuild(); };
$('undo').onclick = () => travel(past, future); $('redo').onclick = () => travel(future, past);
$('clear').onclick = () => edit(c => { c.length = 0; S.sel = -1; });
$('left').onclick = () => move(S.sel, S.sel - 1); $('right').onclick = () => move(S.sel, S.sel + 1);
$('off').onclick = () => edit(c => { c[S.sel].off = !c[S.sel].off; });
$('del').onclick = () => edit(c => { c.splice(S.sel, 1); S.sel = Math.min(S.sel, c.length - 1); }, true);
let shownCat = '';
function group(cat) {
  if (cat === shownCat) return; shownCat = cat;
  $('cats').innerHTML = Object.entries(CATS).map(([c, n]) => `<button data-c="${c}" aria-pressed="${c === cat}" style="--c:var(--${c})">${n}</button>`).join('');
  $('palette').innerHTML = Object.entries(B).filter(([, b]) => b.cat === cat).map(([id, b]) => `<button data-id="${id}" title="${b.about}" style="--c:var(--${cat})">${b.name}</button>`).join('');
}
$('cats').onclick = e => { const c = e.target.dataset.c; if (c) { group(c); $('cats').querySelector('[aria-pressed=true]').focus(); } };
group('smooth');
$('b-learn').onclick = () => { if (S.mode === 'learn') location.hash = 'lesson-' + S.chain[S.sel].id; else $('lesson').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); };
$('palette').onclick = e => { const id = e.target.dataset.id; if (id) { S.view = 'after'; edit(c => c.splice(++S.sel, 0, mk(id))); say(`${B[id].name} added.`); } };

// ---- chain clicks and dragging ----
const liOf = e => e.target.closest('#chain li'); let drag = null;
$('chain').onclick = e => { const l = liOf(e); if (l) pick(+l.dataset.i); };
$('chain').addEventListener('dragstart', e => { drag = +liOf(e).dataset.i; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', 'block'); });
$('chain').addEventListener('dragover', e => { if (drag === null) return; e.preventDefault(); const l = liOf(e); document.querySelectorAll('.over').forEach(x => x.classList.remove('over')); if (l && +l.dataset.i >= 0) l.classList.add('over'); });
$('chain').addEventListener('drop', e => { if (drag === null) return; e.preventDefault(); const l = liOf(e); const a = drag; drag = null; if (l) { const t = +l.dataset.i; move(a, Math.max(0, t > a ? t - 1 : t)); } else move(a, S.chain.length - 1); document.querySelectorAll('.over').forEach(x => x.classList.remove('over')); });
$('chain').addEventListener('dragend', () => { drag = null; document.querySelectorAll('.over').forEach(x => x.classList.remove('over')); });

// ---- big picture and chosen pixel ----
const shown = () => S.view === 'photo' ? src : imgAt(S.view === 'before' ? Math.max(-1, S.sel - 1) : S.sel);
function view() {
  for (const v of ['after', 'before', 'photo']) $('v-' + v).setAttribute('aria-pressed', S.view === v);
  $('v-before').disabled = S.sel < 0;
  paint($('main'), shown()); $('main').parentElement.style.width = `min(100%, ${Math.round(Math.max(src.w * 1.6, 560))}px, ${Math.round(78 * src.w / src.h)}vh)`;
}
function pixel() {
  $('cross').style.left = (S.px[0] + .5) / src.w * 100 + '%'; $('cross').style.top = (S.px[1] + .5) / src.h * 100 + '%';
  document.querySelectorAll('#chain li').forEach(li => { const im = imgAt(+li.dataset.i); li.querySelector('i').style.background = css(im); li.querySelector('.val span').textContent = valText(im); });
  $('pos').textContent = `Following the pixel at column ${S.px[0]}, row ${S.px[1]}. Click anywhere on the picture to follow another one, or use the arrow keys.`;
  maths();
}
for (const v of ['after', 'before', 'photo']) $('v-' + v).onclick = () => { S.view = v; view(); store(); };
const cv = $('main');
const grab = e => { const r = cv.getBoundingClientRect(), f = (v, n) => Math.max(0, Math.min(n - 1, Math.floor(v * n))); S.px = [f((e.clientX - r.left) / r.width, src.w), f((e.clientY - r.top) / r.height, src.h)]; pixel(); };
cv.onpointerdown = e => { cv.setPointerCapture(e.pointerId); grab(e); }; cv.onpointermove = e => { if (e.buttons) grab(e); }; cv.onpointerup = () => store();
cv.onkeydown = e => { const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!d) return; e.preventDefault(); const n = e.shiftKey ? 10 : 1; S.px = [Math.max(0, Math.min(src.w - 1, S.px[0] + d[0] * n)), Math.max(0, Math.min(src.h - 1, S.px[1] + d[1] * n))]; pixel(); store(); };

// ---- the maths panel ----
$('chs').onclick = e => { if (e.target.dataset.q) { S.q = +e.target.dataset.q; maths(); store(); } };
function chip(el, im) { el.innerHTML = '<i></i><b></b>'; el.firstChild.style.background = css(im); el.lastChild.textContent = valText(im); }
function maths() {
  const b = S.chain[S.sel], g = $('grid'); $('g-note').textContent = '';
  document.querySelector('.io').hidden = !b; g.hidden = true; $('chs').hidden = true;
  if (!b) { const p = rgb(src); $('maths').textContent = src.c === 1 ? `This pixel starts at ${p[0]}, where 0 is black and 255 is white.` : `This pixel starts as ${p[0]} red, ${p[1]} green and ${p[2]} blue. Each runs from 0 to 255.`; return; }
  const s = steps[S.sel]; chip($('in'), s.input); chip($('out'), s.img);
  if (b.off) { $('maths').textContent = 'This block is turned off, so the pixel passes through unchanged.'; return; }
  const colour = s.img.c === 3 && B[b.id].out !== 3; $('chs').hidden = !colour;
  $('chs').querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', +x.dataset.q === S.q));
  const e = B[b.id].explain(s, ...S.px, colour ? S.q : 0, b.p);
  $('maths').textContent = (s.used !== s.input ? `First the colour is dropped, giving ${at(s.used, ...S.px, 0)}. ` : '') + e.text;
  if (e.cells) drawGrid(g, e); else if (e.hist) drawHist(g, e);
}
function prep(g, ratio) {
  g.hidden = false; const w = Math.min(340, g.parentElement.clientWidth) || 300, h = w * ratio, r = devicePixelRatio || 1;
  g.width = w * r; g.height = h * r; g.style.height = h + 'px'; const x = g.getContext('2d'); x.scale(r, r); return [x, w, h];
}
function drawGrid(g, { k, cells, weights, pick }) {
  const num = k <= 7, [x, w] = prep(g, 1), s = w / k, fam = '"Atkinson Hyperlegible",sans-serif', mid = k * k >> 1; let done = false;
  const maxW = weights && Math.max(...weights.map(Math.abs));
  x.textAlign = 'center'; x.textBaseline = 'middle';
  cells.forEach((v, i) => {
    const a = i % k * s, b = (i / k | 0) * s; x.fillStyle = `rgb(${v},${v},${v})`; x.fillRect(a, b, s + .5, s + .5);
    x.fillStyle = v > 128 ? '#000' : '#fff';
    if (num) { const wt = weights && k <= 5; x.font = `700 ${s * (k > 5 ? .4 : .32)}px ${fam}`; x.fillText(v, a + s / 2, b + s * (wt ? .38 : .52));
      if (wt) { x.font = `${Math.max(11, s * .19)}px ${fam}`; const u = weights[i]; x.fillText('× ' + (Math.abs(u) < 1 && u ? u.toFixed(3).replace(/0+$/, '') : Math.round(u * 100) / 100).toString().replace('-', '\u2212'), a + s / 2, b + s * .72); } }
    if (pick === v && !done && (cells[mid] !== pick || i === mid)) { done = true; x.strokeStyle = '#ff2d55'; x.lineWidth = 4; x.strokeRect(a + 2, b + 2, s - 4, s - 4); }
  });
  x.strokeStyle = '#1f7bff'; x.lineWidth = 3; const c = (k >> 1) * s, o = done && cells[mid] === pick ? 6 : 1.5; x.strokeRect(c + o, c + o, s - 2 * o, s - 2 * o);
  $('g-note').textContent = `Blue marks this pixel${pick !== undefined ? ', red marks the value that was chosen' : ''}.` + (weights && k > 5 && maxW ? ' Weights are hidden at this window size.' : '');
}
function drawHist(g, { hist, mark, cut }) {
  const [x, w, h] = prep(g, .45), st = getComputedStyle(document.body), ink = st.color, sorted = [...hist].sort((a, b) => b - a), top = Math.max(1, sorted[2] || sorted[0]), base = h - 16;
  x.fillStyle = ink; hist.forEach((n, i) => { if (n) { const y = Math.max(1, Math.min(1, n / top) * (base - 6)); x.globalAlpha = cut !== undefined && i <= cut ? .45 : 1; x.fillRect(i / 256 * w, base - y, w / 256 + .3, y); } }); x.globalAlpha = 1;
  const line = (v, c) => { x.fillStyle = c; x.fillRect(v / 256 * w - 1, 0, 3, base); };
  if (cut !== undefined) line(cut, '#e8304a'); line(mark, '#1f7bff');
  for (let i = 0; i < w; i++) { const v = i / w * 255; x.fillStyle = `rgb(${v},${v},${v})`; x.fillRect(i, base + 3, 1.5, 12); }
  $('g-note').textContent = `How many pixels have each brightness, dark to light. Blue marks this pixel${cut !== undefined ? ', red marks the cut-off' : ''}.`;
}

// ---- mysteries ----
function setGoal() {
  const [, c] = MYSTERIES[S.level]; let im = src; for (const b of c) im = step(b, im, src).img;
  goal = im; base = closeness(src, goal); paint($('target'), goal);
}
function score() {
  if (S.mode !== 'mystery' || !goal) return;
  const c = closeness(imgAt(S.chain.length - 1), goal), v = Math.max(0, Math.min(1, (c - base) / (1 - base))), n = Math.floor(v * 100), won = v >= .97;
  if (won && !S.solved.includes(S.level)) S.solved.push(S.level);
  mysteryPanel(shownRecipe);
  $('m-bar').style.width = n + '%'; $('m-score').textContent = won ? `Solved with a ${n}% match. ${S.solved.length} of ${MYSTERIES.length} mysteries cracked.` : `${n}% of the way from the photo to the mystery picture`;
}
let shownRecipe = false;
function mysteryPanel(reveal = false) {
  shownRecipe = reveal;
  const [p, c, t] = MYSTERIES[S.level]; $('m-title').textContent = `Mystery ${S.level + 1} of ${MYSTERIES.length}`;
  $('m-text').textContent = `${t} It was made from the ${PHOTOS[p].toLowerCase()} photo. The colours show which kind of block goes where, and a name appears when you place the right one.`;
  $('m-hint').innerHTML = c.map((b, i) => { const d = B[b.id].p.map(q => q.opts ? q.opts[b.p[q.key]] : `${q.label.toLowerCase()} ${b.p[q.key]}`).join(', '); return `<span style="--c:var(--${B[b.id].cat})">${reveal ? B[b.id].name + (d ? ': ' + d : '') : S.chain[i]?.id === b.id ? B[b.id].name : ''}</span>`; }).join('');
  $('m-prev').disabled = S.level === 0; $('m-next').disabled = S.level === MYSTERIES.length - 1;
}
async function level(n) { S.level = n; S.chain = []; S.sel = -1; S.view = 'after'; past = []; future = []; await enter(); }
async function enter() {
  const m = S.mode === 'mystery', learn = S.mode === 'learn', home = learn && !S.topic, l = learn && LESSONS[S.topic];
  for (const k of ['learn', 'free', 'mystery']) { if (S.mode === k) $('nav-' + k).setAttribute('aria-current', 'page'); else $('nav-' + k).removeAttribute('aria-current'); }
  $('home').hidden = !home; $('work').hidden = $('chain').hidden = home; document.querySelector('.tools').hidden = home;
  $('freebar').hidden = m || home; $('recipebox').hidden = learn; $('mystery').hidden = !m; $('crumb').hidden = !l; document.querySelector('.palette').hidden = learn;
  $('work').insertBefore($('lesson'), l ? document.querySelector('.bench') : $('quiz'));
  document.title = l ? `${nameOf(S.topic)} | Pixel-Kahani` : 'Pixel-Kahani';
  if (home) { homePage(); store(); return; }
  if (!await usePhoto(photoNow())) return;
  if (l) { const c = chapterOf(S.topic); $('l-title').textContent = nameOf(S.topic); $('l-place').textContent = `Lesson ${CHAPTERS[c][2].indexOf(S.topic) + 1} of ${CHAPTERS[c][2].length} in ${CHAPTERS[c][0]}`; }
  if (m) { mysteryPanel(); setGoal(); } else { goal = null; photoList(); }
  hist(); rebuild();
}

// ---- lessons ----
const build = c => c.map(([id, p]) => mk(id, p)), startSel = id => LESSONS[id].sel ?? LESSONS[id].chain.findIndex(c => c[0] === id);
function openTopic(id) { S.topic = id; S.tphoto = ''; S.chain = build(LESSONS[id].chain); S.sel = startSel(id); S.view = 'after'; S.px = LESSONS[id].px || [150, 120]; past = []; future = []; }
const current = () => S.mode === 'learn' ? S.topic : S.sel < 0 || !S.chain[S.sel] ? 'pixels' : S.chain[S.sel].id;
let lessonShown = '';
function lesson() {
  const id = current(), key = S.mode + id; if (key === lessonShown || !id) return; lessonShown = key;
  const l = LESSONS[id], n = TOPICS.indexOf(id);
  $('ls-name').textContent = S.mode === 'learn' ? 'The idea' : nameOf(id); $('ls-idea').textContent = l.idea; $('ls-how').textContent = l.how; $('ls-howtext').textContent = l.howText; $('ls-use').textContent = l.use; $('ls-watch').textContent = l.watch;
  $('ls-tries').innerHTML = ''; [...l.tries, ...(S.mode === 'mystery' ? [] : [[S.mode === 'learn' ? 'Back to the start' : 'Load the lesson chain', l.chain]])].forEach(([t, x]) => { const b = document.createElement('button'); b.className = 'btn'; b.textContent = t; b.onclick = () => attempt(id, x, b); $('ls-tries').append(b); });
  $('ls-tries').parentElement.hidden = S.mode === 'mystery';
  const learn = S.mode === 'learn'; $('turn').hidden = !learn;
  if (learn) { const p = TOPICS[n - 1], x = TOPICS[n + 1]; $('prev').hidden = !p; if (p) { $('prev').href = '#lesson-' + p; $('prev').textContent = 'Back: ' + nameOf(p); } $('next').href = x ? '#lesson-' + x : '#mysteries'; $('next').textContent = x ? 'Next: ' + nameOf(x) : 'Try the mysteries'; }
  quiz(id);
}
async function attempt(id, x, b) {
  $('ls-tries').querySelectorAll('.btn').forEach(e => e.setAttribute('aria-pressed', e === b));
  const l = LESSONS[id], own = l.chain[startSel(id)][0]; S.view = 'after';
  if (Array.isArray(x)) {
    if (S.mode === 'free' && S.photo !== 'own' && S.photo !== l.photo) { S.photo = l.photo; if (!await usePhoto(l.photo)) return; photoList(); }
    edit(c => { c.splice(0, c.length, ...build(x)); const i = c.findIndex(k => k.id === own); S.sel = x === l.chain ? startSel(id) : i < 0 ? c.length - 1 : i; });
  } else edit(c => {
    let i = S.mode === 'learn' ? c.findIndex(k => k.id === own) : S.sel;
    if (!c[i] || c[i].id !== own) { c.splice(0, c.length, ...build(l.chain)); i = startSel(id); }
    Object.assign(c[i].p, S.mode === 'learn' ? { ...defaults(own), ...l.chain[startSel(id)][1] } : {}, x); S.sel = i;
  });
}
function quiz(id) {
  const [text, right, w1, w2, why] = LESSONS[id].quiz, n = id.length + id.charCodeAt(0), opts = [right, w1, w2]; for (let i = 0; i < n % 3; i++) opts.push(opts.shift()); if (n % 2) opts.reverse();
  const passed = S.done.includes(id); $('q-text').textContent = text; $('q-opts').innerHTML = ''; $('q-why').textContent = passed ? 'You have answered this one correctly before.' : '';
  opts.forEach(o => { const b = document.createElement('button'); b.className = 'btn'; b.textContent = o; b.onclick = () => {
    const ok = o === right; b.classList.add(ok ? 'right' : 'wrong'); if (!ok) { b.disabled = true; $('q-why').textContent = 'Not quite. Try another answer.'; return; }
    $('q-opts').querySelectorAll('.btn').forEach(e => e.disabled = e !== b); $('q-why').textContent = 'Correct. ' + why; if (!S.done.includes(id)) S.done.push(id); store(); }; $('q-opts').append(b); });
}
function homePage() {
  lessonShown = ''; const n = S.done.length, next = TOPICS.find(t => !S.done.includes(t));
  $('p-bar').style.width = 100 * n / TOPICS.length + '%'; $('p-text').textContent = n ? `${n} of ${TOPICS.length} lessons passed. A lesson is passed when you answer its question.` : `${TOPICS.length} lessons in ${CHAPTERS.length} chapters. No experience needed.`;
  $('continue').href = '#lesson-' + (next || 'pixels'); $('continue').textContent = !n ? 'Start the first lesson' : next ? `Continue: ${nameOf(next)}` : 'All passed. Start again';
  const card = id => `<a class="card" href="#lesson-${id}" style="--c:var(--${SHADES[chapterOf(id)]})"><img src="thumbs/${id}.jpg" alt="" width="240" height="160" loading="lazy"><b>${nameOf(id)}</b>${S.done.includes(id) ? '<small>Passed</small>' : ''}</a>`;
  $('trio').innerHTML = ['gauss', 'sobel', 'canny'].map(card).join('');
  const f = $('search').value.trim().toLowerCase().split(/\s+/).filter(Boolean), hit = id => { const l = LESSONS[id], t = `${nameOf(id)} ${l.idea} ${l.use} ${CHAPTERS[chapterOf(id)][0]}`.toLowerCase(); return f.every(w => t.includes(w)); };
  $('chapters').innerHTML = CHAPTERS.map(([t, d, ids]) => { const v = ids.filter(hit); return v.length ? `<section class="band chapter"><h2>${t}</h2><p>${d}${f.length ? '' : `. ${ids.filter(i => S.done.includes(i)).length} of ${ids.length} passed.`}</p><div class="cards">${v.map(card).join('')}</div></section>` : ''; }).join('') || '<section class="band chapter"><h2>No topic matches that</h2><p>Try a simpler word, such as edge, blur or colour.</p></section>';
}
$('search').oninput = homePage;

// ---- moving between pages ----
function leave() { if (S.mode === 'free') free = clone({ chain: S.chain, sel: S.sel }); }
function route(first) {
  const h = location.hash.slice(1), id = h.startsWith('lesson-') && h.slice(7), was = S.mode + S.topic;
  if (id && LESSONS[id]) { if (!first && S.mode === 'learn' && S.topic === id) return; leave(); const keep = first && S.mode === 'learn' && S.topic === id && S.chain.length; S.mode = 'learn'; if (!keep) openTopic(id); }
  else if (h === 'lessons') { leave(); S.mode = 'learn'; S.topic = null; }
  else if (h === 'play') { if (S.mode !== 'free') { S.mode = 'free'; Object.assign(S, free); S.topic = null; S.view = 'after'; past = []; future = []; } }
  else if (h === 'mysteries') { if (S.mode !== 'mystery') { leave(); S.mode = 'mystery'; S.topic = null; level(S.level); scrollTo(0, 0); return; } }
  else if (!first) return;
  else if (S.mode === 'learn') S.topic = null;
  if (!first) { scrollTo(0, 0); if (was === S.mode + S.topic) return; }
  enter();
}
addEventListener('hashchange', () => route(false));
$('m-prev').onclick = () => level(S.level - 1); $('m-next').onclick = () => level(S.level + 1); $('m-reveal').onclick = () => mysteryPanel(true);

// ---- photos, recipes, copy, save ----
$('photo').onchange = async e => { setPhoto(e.target.value); if (await usePhoto(e.target.value)) rebuild(); };
$('own').onchange = e => { openFile(e.target.files[0]); e.target.value = ''; };
addEventListener('dragover', e => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); });
addEventListener('drop', e => { if (e.dataTransfer?.files.length) { e.preventDefault(); openFile(e.dataTransfer.files[0]); } });
addEventListener('paste', e => { const f = [...(e.clipboardData?.files || [])].find(x => x.type.startsWith('image/')); if (f) openFile(f); });
$('recipe').innerHTML = '<option value="">Choose one</option>' + RECIPES.map((r, i) => `<option value="${i}">${r[0]}</option>`).join('');
$('recipe').onchange = async e => {
  const r = RECIPES[e.target.value]; e.target.value = ''; if (!r) return;
  if (S.photo !== 'own') { S.photo = r[1]; if (!await usePhoto(r[1])) return; photoList(); }
  S.view = 'after'; edit(c => { c.splice(0, c.length, ...r[2]()); S.sel = c.length - 1; }); say(`${r[0]} loaded.`);
};
$('copy').onclick = async () => { try { await navigator.clipboard.writeText($('py').textContent); $('copy').textContent = 'Copied'; } catch { getSelection().selectAllChildren($('py')); $('copy').textContent = 'Selected, press Ctrl+C'; } setTimeout(() => $('copy').textContent = 'Copy code', 2500); };
const savePicture = save => {
  $('save').hidden = false;
  $('save').onclick = () => { const c = document.createElement('canvas'); paint(c, imgAt(S.chain.length - 1)); c.toBlob(async b => { try { await save(b); say('Picture saved.'); } catch { say('The picture was not saved.'); } }); };
};
if (window.claude?.use) window.claude.use('downloads').then(d => d && savePicture(b => d.save({ filename: 'pixel-kahani.png', data: b }))).catch(() => {});
else savePicture(b => { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'pixel-kahani.png'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); });

// ---- remembering work in this browser ----
const KEY = 'pixel-trail-1', pack = () => ({ ...S, free, photo: S.photo === 'own' ? 'cat' : S.photo, tphoto: S.tphoto === 'own' ? '' : S.tphoto });
function store() { try { localStorage.setItem(KEY, JSON.stringify(pack())); } catch {} }
function restore(d) {
  if (!d || !Array.isArray(d.chain)) return;
  const ok = c => (Array.isArray(c) ? c : []).filter(b => b && B[b.id]).map(b => ({ id: b.id, p: { ...defaults(b.id), ...b.p }, ...(b.off ? { off: true } : {}) }));
  if (!('topic' in d)) { d.mode = 'learn'; d.topic = null; if (!d.free) d.free = { chain: d.chain, sel: d.sel }; } // saved before lessons existed
  if (d.free) free = { chain: ok(d.free.chain), sel: d.free.sel }; delete d.free;
  S = { ...S, ...d, chain: ok(d.chain) }; if (!PHOTOS[S.photo]) S.photo = 'cat'; if (S.topic && !LESSONS[S.topic]) S.topic = null; S.done = (Array.isArray(S.done) ? S.done : []).filter(t => LESSONS[t]); if (!MYSTERIES[S.level]) S.level = 0;
}
window.claude?.hot?.snapshot?.(pack);
function start(d) { let old = d; if (!old?.chain) try { old = JSON.parse(localStorage.getItem(KEY)); } catch {} try { restore(old); } catch {} route(true); }
let rz; const onSize = new ResizeObserver(() => { clearTimeout(rz); rz = setTimeout(() => src && steps.length && maths(), 100); }); onSize.observe(document.querySelector('.side'));
if (window.claude?.hot?.ready) window.claude.hot.ready(start); else start(window.claude?.hot?.data);
}
