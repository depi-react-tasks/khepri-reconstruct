/* Khepri — interface */

const CASES = [
  {
    id: 'statue',
    name: 'Limestone seated statue',
    kicker: 'Case 01',
    type: 'Statue',
    period: 'Old Kingdom, c. 2500–2350 BCE',
    material: 'Painted limestone',
    note: 'Head, right forearm and the front of the base are broken away, and part of the inscription is lost. The surviving left side carries the whole silhouette.',
    frag: 'assets/img/frag-statue.jpg',
    recon: 'assets/img/recon-statue.jpg',
    damaged: 'assets/img/damaged-statue.jpg',
    axis: 0.55,
    damage: 'Missing right forearm, chipped face, base loss'
  },
  {
    id: 'mask',
    name: 'Cartonnage mummy mask',
    kicker: 'Case 02',
    type: 'Coffin / mask',
    period: 'Late Period – Ptolemaic, c. 664–30 BCE',
    material: 'Gilded gesso over linen',
    note: 'Face, headdress and collar are broken into eight pieces. The gilding is lifted along every break, so the join has to respect the painted bands as well as the plaster.',
    frag: 'assets/img/frag-mask.jpg',
    recon: 'assets/img/recon-mask.jpg',
    damaged: 'assets/img/damaged-mask.jpg',
    axis: 0.55,
    damage: 'Eight pieces, broken nose, lost collar section'
  },
  {
    id: 'vessel',
    name: 'Decorated ware jar',
    kicker: 'Case 03',
    type: 'Vessel',
    period: 'Predynastic, Naqada II, c. 3500–3200 BCE',
    material: 'Nile silt with cream pigment',
    note: 'The body is shattered and the rim is gone. The painted boat and water lines survive across four sherds, which is what fixes the order of the pieces.',
    frag: 'assets/img/frag-vessel.jpg',
    recon: 'assets/img/recon-vessel.jpg',
    damaged: 'assets/img/damaged-vessel.jpg',
    axis: 0.55,
    damage: 'Rim and base lost, 31% of the body missing'
  },
  {
    id: 'relief',
    name: 'Temple relief block',
    kicker: 'Case 04',
    type: 'Relief block',
    period: 'New Kingdom, c. 1400 BCE',
    material: 'Sandstone',
    note: 'A king and a deity, cut into eight blocks and separated. The hieroglyph columns between them are interrupted, and the figure of the deity is the piece that decides the layout.',
    frag: 'assets/img/frag-relief.jpg',
    recon: 'assets/img/recon-relief.jpg',
    damaged: 'assets/img/damaged-relief.jpg',
    axis: 0.55,
    damage: 'Eight blocks, two figures incomplete'
  }
];

const S = {
  canvas: null, analysis: null, mask: null, recon: null, mode: 'mirror',
  sourceName: '', sourceKind: '', showEdges: true, showNumbers: true,
  maskPct: 0, placed: new Set(), startedAt: 0, modelResult: null, modelModel: '', pendingRoute: null, maskAuto: true
};

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const fmt = (n, d = 1) => Number(n).toFixed(d);

/* ───────── compare sliders ───────── */
function initCompare(root) {
  const range = $('.compare-range', root);
  const wrap = $('.compare-before-wrap', root);
  const line = $('.compare-line', root);
  if (!range || !wrap) return;
  const apply = () => {
    const v = Number(range.value);
    wrap.style.clipPath = `inset(0 ${100 - v}% 0 0)`;
    if (line) line.style.left = v + '%';
  };
  range.addEventListener('input', () => { range.dataset.touched = '1'; apply(); });
  /* Open showing the completed image whole. A split down the middle reads as
     "the missing part did not come back", which is exactly what happened. */
  if (!range.dataset.touched) range.value = '100';
  apply();

  /* press and hold the picture to see the original for as long as it is held */
  const hold = () => { wrap.style.clipPath = 'inset(0 0 0 0)'; if (line) line.style.left = '100%'; };
  const release = () => apply();
  root.addEventListener('pointerdown', e => { if (e.target === range) return; hold(); });
  root.addEventListener('pointerup', release);
  root.addEventListener('pointercancel', release);
  root.addEventListener('pointerleave', release);
}

/* ───────── router ───────── */
const ROUTES = ['home', 'studio', 'analyse', 'reconstruct', 'assemble', 'method', 'examples'];

function route() {
  const hash = location.hash.replace(/^#\/?/, '');
  let name = hash.split('/')[0] || 'home';
  if (!ROUTES.includes(name)) name = 'home';

  if ((name === 'analyse' || name === 'reconstruct' || name === 'assemble') && !S.canvas) {
    name = 'studio';
    history.replaceState(null, '', '#/studio');
  }

  $$('.view').forEach(v => v.classList.remove('is-active'));
  const view = $('#view-' + name);
  if (view) view.classList.add('is-active');

  $$('.nav-links a').forEach(a => {
    if (a.dataset.nav === name) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });

  window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });

  if (name === 'analyse') enterAnalyse();
  if (name === 'reconstruct') enterReconstruct();
  if (name === 'assemble') enterAssemble();
  if (name === 'home' || name === 'examples') $$('.compare').forEach(initCompare);
}

/* ───────── cases ───────── */
function caseCard(c) {
  return `<a class="case-card" href="#/examples">
    <div class="case-thumb"><img src="${c.frag}" alt="${c.name} fragments"><span class="split"></span></div>
    <div class="case-body">
      <h3>${c.name}</h3>
      <p>${c.kicker} · ${c.period}</p>
    </div>
  </a>`;
}

function caseRow(c, i) {
  const rev = i % 2 === 1 ? ' rev' : '';
  return `<article class="case-row${rev}">
    <figure class="recon-figure">
      <div class="compare" data-compare>
        <img class="compare-img after" src="${c.recon}" alt="Complete form of ${c.name}">
        <div class="compare-before-wrap"><img class="compare-img before" src="${c.frag}" alt="${c.name} fragments"></div>
        <div class="compare-line"><span class="compare-grip"></span></div>
        <input class="compare-range" type="range" min="0" max="100" value="50" aria-label="Compare fragments and complete form">
        <span class="tag tag-l">As found</span>
        <span class="tag tag-r">Complete form</span>
      </div>
    </figure>
    <div class="case-text">
      <p class="eyebrow">${c.kicker}</p>
      <h2>${c.name}</h2>
      <p>${c.note}</p>
      <dl class="spec">
        <dt>Type</dt><dd>${c.type}</dd>
        <dt>Period</dt><dd>${c.period}</dd>
        <dt>Material</dt><dd>${c.material}</dd>
        <dt>Damage</dt><dd>${c.damage}</dd>
      </dl>
      <div class="btn-row">
        <button class="btn btn-sm run-example" data-case="${c.id}" data-kind="photo">Complete this object</button>
        <button class="btn btn-ghost btn-sm run-example" data-case="${c.id}" data-kind="fragments">Number the fragments</button>
      </div>
    </div>
  </article>`;
}

function renderCases() {
  const strip = $('#home-cases');
  if (strip) strip.innerHTML = CASES.map(caseCard).join('');
  const list = $('#case-list');
  if (list) list.innerHTML = CASES.map(caseRow).join('');
  const mini = $('#mini-cases');
  if (mini) mini.innerHTML = CASES.map(c => `
    <button class="mini-case" data-case="${c.id}">
      <img src="${c.frag}" alt="${c.name}">
      <span>${c.kicker} · ${c.type}</span>
    </button>`).join('');
  $$('.compare').forEach(initCompare);
}

/* ───────── studio ───────── */
function wireStudio() {
  const homePick = $('#home-pick');
  if (homePick) homePick.addEventListener('click', () => {
    const inp = $('#file-input');
    if (inp) setTimeout(() => inp.click(), 0);
  });
  const dz = $('#dropzone');
  const input = $('#file-input');
  if (!dz) return;
  // The whole box is a <label for="file-input">, so a tap anywhere in it opens
  // the picker on a phone without any script in the way.
  input.addEventListener('change', () => {
    const f = input.files && input.files[0];
    if (f) startFromFile(f);
    input.value = '';
  });
  ['dragenter', 'dragover'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.add('is-over'); }));
  ['dragleave', 'drop'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.remove('is-over'); }));
  dz.addEventListener('drop', e => {
    const f = e.dataTransfer.files && e.dataTransfer.files[0];
    if (f) startFromFile(f);
  });
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-case]');
    if (b) { e.preventDefault(); startFromCase(b.dataset.case, b.dataset.kind || 'photo'); }
  });
}

function busy(on, title) {
  const el = $('#busy');
  if (!el) return;
  if (title) $('#busy-title').textContent = title;
  el.hidden = !on;
  document.body.classList.toggle('is-busy', !!on);
}

function loadError(msg) {
  const el = $('#load-error');
  if (!el) return;
  $('#load-error-text').textContent = msg;
  el.hidden = false;
  el.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

function clearLoadError() {
  const el = $('#load-error');
  if (el) el.hidden = true;
}

function withTimeout(promise, ms, message) {
  let t;
  const guard = new Promise((_, reject) => { t = setTimeout(() => reject(new Error(message)), ms); });
  return Promise.race([promise, guard]).finally(() => clearTimeout(t));
}

async function startFromFile(file) {
  if (!file) return;
  clearLoadError();
  const name = file.name || 'photograph';
  const looksImage = (file.type && file.type.startsWith('image/')) ||
    /\.(jpe?g|jfif|png|webp|heic|heif|bmp|gif|tiff?|avif)$/i.test(name);
  if (!looksImage) {
    loadError('That file is not a photograph. Choose a JPG, PNG or HEIC image.');
    return;
  }
  busy(true, 'Reading your photograph');
  try {
    const img = await withTimeout(Engine.loadImageFromFile(file), 30000,
      'This photograph is taking too long to open on this device. Try a smaller version of it.');
    let canvas;
    try {
      canvas = Engine.toWorkingCanvas(img);
    } catch (e) {
      throw new Error('The photograph opened but could not be prepared on this device. Try a smaller version or a JPEG.');
    }
    S.canvas = canvas;
    S.sourceName = name;
    S.sourceKind = 'upload';
    S.mask = null; S.analysis = null; S.recon = null; S.axis = null; S.placed.clear();
    S.modelResult = null;
    S.autoRouted = false;
    S.pendingRoute = null;
    location.hash = '#/analyse';
    window.scrollTo({ top: 0 });
  } catch (err) {
    const msg = err && err.message
      ? err.message
      : 'That image could not be opened. Some HEIC files need converting first; a JPEG or PNG always works.';
    loadError(msg);
  } finally {
    busy(false);
  }
}

async function startFromCase(id, kind = 'photo') {
  const c = CASES.find(x => x.id === id);
  if (!c) return;
  S.sourceName = c.name;
  S.sourceKind = 'example';
  const img = await Engine.loadImageFromURL(kind === 'fragments' ? c.frag : c.damaged);
  S.canvas = Engine.toWorkingCanvas(img);
  S.mask = null; S.analysis = null; S.recon = null; S.axis = null; S.placed.clear();
  S.modelResult = null;
  S.pendingRoute = kind === 'fragments' ? 'assemble' : null;
  S.autoRouted = false;
  location.hash = '#/analyse';
}

/* ───────── analysis view ───────── */
let brushCtx = null, brushDown = false, brushMode = 'brush', brushSize = 42;

function enterAnalyse() {
  if (!S.canvas) return;
  const base = $('#an-base'), maskC = $('#an-mask'), over = $('#an-overlay');
  const w = S.canvas.width, h = S.canvas.height;

  [base, maskC, over].forEach(c => { c.width = w; c.height = h; c.style.aspectRatio = `${w} / ${h}`; });
  base.getContext('2d').drawImage(S.canvas, 0, 0);
  $('#an-empty').style.display = 'none';

  const t0 = performance.now();
  if (!S.analysis) {
    S.analysis = Engine.analyse(S.canvas);
    S.startedAt = t0;
  }
  const A = S.analysis;

  if (!S.mask) {
    if (S.sourceKind === 'example' && S.maskAuto) {
      const c = CASES.find(x => x.name === S.sourceName);
      if (c && c.axis) {
        A.axis = { x: A.w * c.axis, score: A.axis.score, support: A.axis.support };
        A.mask = Engine.suggestMask(A.fg, A.w, A.h, A.comps, A.axis);
      }
    }
    S.mask = A.mask.slice();
  }
  Engine.paintMaskCanvas(maskC, S.mask, w, h);
  updateMaskPct();
  drawOverlay();
  fillAnalysisPanel(A, performance.now() - t0);
  brushCtx = maskC.getContext('2d', { willReadFrequently: true });
  updateReconButton();
  $('#an-title').textContent = S.sourceKind === 'example' ? 'Reading the example' : 'Reading the photograph';
  if (S.pendingRoute) { const r = S.pendingRoute; S.pendingRoute = null; location.hash = '#/' + r; return; }
  // Never stop on a zero state: if a damage region was found, rebuild the form
  // straight away and show it. The region stays adjustable from the brush.
  if (!S.autoRouted && S.maskPct > 0) {
    S.autoRouted = true;
    const hint = $('#mask-hint');
    if (hint) hint.textContent = 'Rebuilding the complete form...';
    setTimeout(() => {
      if (location.hash.indexOf('analyse') > -1) { location.hash = '#/reconstruct'; window.scrollTo({ top: 0 }); }
    }, 900);
  }
}

function fillAnalysisPanel(A, ms) {
  const kv = $('#an-kv');
  const frags = A.comps.length;
  const axisPct = Math.round((A.axis.x / A.w) * 100);
  kv.innerHTML = `
    <dt>Resolution</dt><dd>${A.w} × ${A.h}</dd>
    <dt>Object area</dt><dd>${fmt(A.fgFrac * 100)}%</dd>
    <dt>Pieces detected</dt><dd class="hot">${frags}</dd>
    <dt>Fracture pixels</dt><dd>${A.edgeCount.toLocaleString()}</dd>
    <dt>Symmetry axis</dt><dd>${axisPct}% from left</dd>
    <dt>Axis disagreement</dt><dd>${fmt(A.axis.score / 3, 1)} / 255</dd>
    <dt>Analysis time</dt><dd>${Math.max(1, Math.round(ms))} ms</dd>`;
  const typeSel = $('#obj-type'), matSel = $('#obj-material');
  if (S.sourceKind === 'example') {
    const c = CASES.find(x => x.name === S.sourceName);
    if (c) { typeSel.value = c.type; matSel.value = c.material.split(' ')[0]; }
  }
}

function drawOverlay() {
  const over = $('#an-overlay');
  const ctx = over.getContext('2d');
  const A = S.analysis;
  if (!A) return;
  ctx.clearRect(0, 0, over.width, over.height);

  if (S.showEdges) {
    const img = ctx.createImageData(A.w, A.h);
    for (let i = 0; i < A.edgeMag.length; i++) {
      const m = A.edgeMag[i];
      if (m < 105) continue;
      const a = Math.min(190, (m - 105) * 1.6);
      img.data[i * 4] = 192;
      img.data[i * 4 + 1] = 138;
      img.data[i * 4 + 2] = 74;
      img.data[i * 4 + 3] = a;
    }
    const tmp = Engine.makeCanvas(A.w, A.h);
    tmp.getContext('2d').putImageData(img, 0, 0);
    ctx.drawImage(tmp, 0, 0);
  }

  if (S.showNumbers && A.comps.length > 1) {
    ctx.font = '500 13px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    A.comps.forEach(c => {
      const x = c.cx, y = c.cy;
      ctx.beginPath();
      ctx.arc(x, y, 13, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(11,10,9,0.78)';
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(192,138,74,0.9)';
      ctx.stroke();
      ctx.fillStyle = '#F2ECE1';
      ctx.fillText(String(c.no).padStart(2, '0'), x, y + 0.5);
    });
  }

  // axis, with a grip you can drag
  ctx.beginPath();
  ctx.setLineDash([7, 7]);
  ctx.moveTo(A.axis.x, 0);
  ctx.lineTo(A.axis.x, A.h);
  ctx.strokeStyle = 'rgba(111,179,168,0.8)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.setLineDash([]);
  const gy = Math.max(26, A.h * 0.045);
  ctx.beginPath();
  ctx.arc(A.axis.x, gy, 17, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(11,10,9,0.85)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(111,179,168,0.95)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(111,179,168,1)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(A.axis.x - 8, gy); ctx.lineTo(A.axis.x + 8, gy);
  ctx.moveTo(A.axis.x - 5, gy - 4); ctx.lineTo(A.axis.x - 9, gy); ctx.lineTo(A.axis.x - 5, gy + 4);
  ctx.moveTo(A.axis.x + 5, gy - 4); ctx.lineTo(A.axis.x + 9, gy); ctx.lineTo(A.axis.x + 5, gy + 4);
  ctx.stroke();
}

function updateMaskPct() {
  let n = 0;
  for (let i = 0; i < S.mask.length; i++) if (S.mask[i]) n++;
  S.maskPct = n / S.mask.length;
  $('#mask-pct').textContent = fmt(S.maskPct * 100) + '%';
  updateReconButton();
}

function updateReconButton() {
  const btn = $('#to-reconstruct');
  if (!btn) return;
  const A = S.analysis;
  let multi = false;
  if (A && A.comps.length >= 3) {
    let total = 0;
    for (const c of A.comps) total += c.area;
    multi = A.comps[0].area / Math.max(1, total) < 0.45;
  }
  const empty = !S.mask || S.maskPct === 0;
  btn.disabled = empty;
  const hint = $('#mask-hint');
  if (!hint) return;
  if (multi && empty) {
    hint.textContent = 'This photograph is a set of loose pieces, so no damage region is suggested. Number them in the assembly view, or paint the area you want completed.';
  } else if (empty) {
    hint.textContent = 'Paint over what is missing or wrong, then rebuild the form.';
  } else {
    hint.textContent = 'The teal area is what will be completed. Adjust it with the brush before rebuilding.';
  }
}

function wireAnalyse() {
  const maskC = $('#an-mask');
  const wrap = $('#an-wrap');
  let axisDrag = false;
  const coords = (e) => {
    const r = maskC.getBoundingClientRect();
    return {
      x: (e.clientX - r.left) * (maskC.width / r.width),
      y: (e.clientY - r.top) * (maskC.height / r.height),
      scale: maskC.width / r.width
    };
  };
  const paint = (e) => {
    if (axisDrag) {
      const c = coords(e);
      const A = S.analysis;
      A.axis.x = Math.min(A.w * 0.92, Math.max(A.w * 0.08, c.x));
      if (S.maskAuto) {
        S.mask = Engine.suggestMask(A.fg, A.w, A.h, A.comps, A.axis);
        Engine.paintMaskCanvas(maskC, S.mask, A.w, A.h);
        updateMaskPct();
      }
      drawOverlay();
      return;
    }
    if (!brushDown || !brushCtx) return;
    const r = maskC.getBoundingClientRect();
    const x = (e.clientX - r.left) * (maskC.width / r.width);
    const y = (e.clientY - r.top) * (maskC.height / r.height);
    brushCtx.globalCompositeOperation = brushMode === 'erase' ? 'destination-out' : 'source-over';
    brushCtx.fillStyle = brushMode === 'erase' ? 'rgba(0,0,0,1)' : 'rgba(111,179,168,0.42)';
    brushCtx.beginPath();
    brushCtx.arc(x, y, brushSize / 2, 0, Math.PI * 2);
    brushCtx.fill();
  };
  wrap.addEventListener('pointerdown', e => {
    if (e.target.closest('.toolbar')) return;
    const c = coords(e);
    if (S.analysis && Math.abs(c.x - S.analysis.axis.x) < 16 * c.scale) {
      axisDrag = true;
      wrap.classList.add('painting');
      maskC.setPointerCapture?.(e.pointerId);
      return;
    }
    brushDown = true; wrap.classList.add('painting'); paint(e);
    maskC.setPointerCapture?.(e.pointerId);
  });
  wrap.addEventListener('pointermove', paint);
  wrap.addEventListener('pointerup', () => {
    if (axisDrag) { axisDrag = false; wrap.classList.remove('painting'); return; }
    if (!brushDown) return;
    brushDown = false; wrap.classList.remove('painting');
    S.mask = Engine.maskFromCanvas(maskC);
    S.maskAuto = false;
    updateMaskPct();
  });

  $$('#an-toolbar [data-tool]').forEach(b => b.addEventListener('click', () => {
    brushMode = b.dataset.tool;
    $$('#an-toolbar [data-tool]').forEach(x => x.classList.toggle('is-on', x === b));
  }));
  $('#brush-size').addEventListener('input', e => { brushSize = Number(e.target.value); });
  $('#auto-mask').addEventListener('click', () => {
    if (!S.analysis) return;
    S.mask = S.analysis.mask.slice();
    S.maskAuto = true;
    Engine.paintMaskCanvas(maskC, S.mask, maskC.width, maskC.height);
    updateMaskPct();
  });
  $('#clear-mask').addEventListener('click', () => {
    S.mask = new Uint8Array(maskC.width * maskC.height);
    S.maskAuto = false;
    maskC.getContext('2d').clearRect(0, 0, maskC.width, maskC.height);
    updateMaskPct();
  });
  $('#toggle-edges').addEventListener('change', e => { S.showEdges = e.target.checked; drawOverlay(); });
  $('#toggle-numbers').addEventListener('change', e => { S.showNumbers = e.target.checked; drawOverlay(); });
  $('#to-reconstruct').addEventListener('click', () => {
    S.axis = null;
    S.mask = Engine.maskFromCanvas(maskC);
    location.hash = '#/reconstruct';
  });
}

/* ───────── reconstruction view ───────── */
function enterReconstruct() {
  if (!S.canvas || !S.analysis) return;
  if (!S.engineChosen) S.mode = 'model';
  $$('.eng').forEach(b => b.classList.toggle('is-on', b.dataset.eng === S.mode));
  if (S.mode === 'model') {
    renderModelPanel();
    /* Show the mirrored estimate at once so the panel is never empty, then let
       the generative pass replace it when it lands. */
    if (!S.axis) S.axis = Object.assign({}, S.analysis.axis, { manual: false });
    if (!S.modelResult && !S.modelBusy) {
      const keep = S.mode;
      S.mode = 'mirror';
      renderRecon();
      S.mode = keep;
      runModel();
    }
    return;
  }
  if (!S.axis) S.axis = Object.assign({}, S.analysis.axis, { manual: false });
  syncAxisControl();
  renderRecon();
}

function syncAxisControl() {
  const A = S.analysis;
  const range = $('#axis-range');
  if (!range || !A) return;
  const pct = (S.axis.x / A.w) * 100;
  range.min = Math.round(((A.comps[0] ? A.comps[0].x + A.comps[0].w * 0.12 : A.w * 0.15) / A.w) * 100);
  range.max = Math.round(((A.comps[0] ? A.comps[0].x + A.comps[0].w * 0.88 : A.w * 0.85) / A.w) * 100);
  range.value = pct.toFixed(1);
  const out = $('#axis-val');
  if (out) out.textContent = Math.round(pct) + '%';
}

function renderRecon() {
  const A = Object.assign({}, S.analysis, { axis: S.axis });
  const t0 = performance.now();
  const res = Engine.reconstruct(S.canvas, A, S.mask, S.mode);
  const ms = performance.now() - t0;
  S.recon = res;

  const before = S.canvas.toDataURL('image/jpeg', 0.9);
  const afterPlain = res.canvas.toDataURL('image/jpeg', 0.92);

  // tinted version, so the inferred area is visible
  const tint = Engine.makeCanvas(res.canvas.width, res.canvas.height);
  const tctx = tint.getContext('2d');
  tctx.drawImage(res.canvas, 0, 0);
  const img = tctx.getImageData(0, 0, tint.width, tint.height);
  for (let i = 0; i < res.filled.length; i++) {
    if (!res.filled[i]) continue;
    img.data[i * 4] = img.data[i * 4] * 0.62 + 111 * 0.38;
    img.data[i * 4 + 1] = img.data[i * 4 + 1] * 0.62 + 179 * 0.38;
    img.data[i * 4 + 2] = img.data[i * 4 + 2] * 0.62 + 168 * 0.38;
  }
  tctx.putImageData(img, 0, 0);
  S.reconTinted = tint.toDataURL('image/jpeg', 0.92);

  /* Fit the panel to the photograph instead of cropping it: a landscape
     upload was being stretched into a tall box, which distorts the object and
     makes a real completion look like nothing happened. */
  const cmp = document.querySelector('#view-reconstruct .compare');
  if (cmp && S.analysis) {
    cmp.classList.add('compare-fit');
    cmp.style.aspectRatio = S.analysis.w + ' / ' + S.analysis.h;
  }

  const note = $('#rec-note');
  if (note) {
    const objPx = (S.analysis.comps[0] && S.analysis.comps[0].area) || 0;
    const covered = objPx ? res.count / objPx : 1;
    if (res.pct < 0.004 || covered < 0.08) {
      note.hidden = false;
      note.textContent = 'Only a small part of this break could be mirrored, so the panel still shows most of it as photographed. Drag the midline onto the object, mark the broken area on the Analysis screen, or try a straight-on shot.';
    } else {
      note.hidden = true;
      note.textContent = '';
    }
  }

  const axisCtl = document.querySelector('.axis-ctl');
  if (axisCtl) axisCtl.hidden = false;
  const legend = document.querySelector('.recon-caption .legend-inline');
  if (legend) legend.textContent = 'The completed surface is mirrored across the axis and inferred, not attested. A conservator must verify it.';

  $('#rec-before').src = before;
  $('#rec-after').src = $('#toggle-inferred').checked ? S.reconTinted : afterPlain;
  $('#rec-after').dataset.plain = afterPlain;
  $$('.compare').forEach(initCompare);

  $('#rec-kv').innerHTML = `
    <dt>Engine</dt><dd class="hot">${res.used === 'patch' ? 'repetition' : 'symmetry'}</dd>
    <dt>Inferred area</dt><dd>${fmt(res.pct * 100)}%</dd>
    <dt>Pixels completed</dt><dd>${res.count.toLocaleString()}</dd>
    <dt>Pieces in the record</dt><dd>${A.comps.length}</dd>
    <dt>Symmetry axis</dt><dd>${Math.round((S.axis.x / A.w) * 100)}%</dd>
    <dt>Reconstruction time</dt><dd>${Math.max(1, Math.round(ms))} ms</dd>`;
}

/* Place the midline by hand. The automatic reading is only a starting point:
   on a three-quarter view or an off-centre crop it lands off the object's own
   axis, and the restorer can see the midline in a glance where no estimator can. */
let axisQueued = false;
function onAxisInput() {
  const range = $('#axis-range');
  if (!range || !S.analysis) return;
  const A = S.analysis;
  const x = (Number(range.value) / 100) * A.w;
  S.axis = Object.assign({}, A.axis, { x, manual: true });
  const out = $('#axis-val');
  if (out) out.textContent = Math.round(Number(range.value)) + '%';
  if (axisQueued) return;
  axisQueued = true;
  requestAnimationFrame(() => {
    axisQueued = false;
    S.mask = Engine.suggestMask(A.fg, A.w, A.h, A.comps, S.axis, A.edgeMag);
    renderRecon();
  });
}

function wireReconstruct() {
  $$('.eng').forEach(b => b.addEventListener('click', () => {
    S.mode = b.dataset.eng;
    S.engineChosen = true;
    enterReconstruct();
  }));
  const axisRange = $('#axis-range');
  if (axisRange) axisRange.addEventListener('input', onAxisInput);
  $('#toggle-inferred').addEventListener('change', e => {
    const after = $('#rec-after');
    after.src = e.target.checked ? S.reconTinted : after.dataset.plain;
  });
  $('#key-save').addEventListener('click', () => {
    const v = $('#key-input').value.trim();
    if (v.length < 10) { $('#key-note').textContent = 'That does not look like a key.'; return; }
    ModelEngine.setKey(v);
    $('#key-input').value = '';
    renderModelPanel();
  });
  $('#key-forget').addEventListener('click', () => {
    ModelEngine.clearKey();
    S.modelResult = null;
    renderModelPanel();
  });
  $('#run-model').addEventListener('click', runModel);
  const hfSave = $('#hf-save');
  if (hfSave) hfSave.addEventListener('click', () => {
    const v = $('#hf-input').value.trim();
    if (v.length < 10) { $('#hf-note').textContent = 'That does not look like a token.'; return; }
    FreeEngine.setToken(v);
    $('#hf-input').value = '';
    $('#hf-note').textContent = 'Token saved in this browser.';
  });
  const hfForget = $('#hf-forget');
  if (hfForget) hfForget.addEventListener('click', () => {
    FreeEngine.clearToken();
    $('#hf-note').textContent = 'Token removed.';
  });
  const holdBtn = $('#hold-original');
  if (holdBtn) {
    const wrap = $('#rec-before').parentElement;
    const show = () => { wrap.style.clipPath = 'inset(0 0 0 0)'; };
    const hide = () => { wrap.style.clipPath = 'inset(0 100% 0 0)'; };
    ['pointerdown'].forEach(ev => holdBtn.addEventListener(ev, e => { e.preventDefault(); show(); }));
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => holdBtn.addEventListener(ev, hide));
  }
  $('#print-report').addEventListener('click', openReport);
  $('#report-close').addEventListener('click', () => { $('#report-modal').hidden = true; });
  $('#report-print').addEventListener('click', () => window.print());
}

/* ───────── generative engine ───────── */
function renderModelPanel() {
  const before = S.canvas.toDataURL('image/jpeg', 0.9);
  const after = S.modelResult || before;
  $('#rec-before').src = before;
  $('#rec-after').src = after;
  $('#rec-after').dataset.plain = after;
  $$('.compare').forEach(initCompare);

  const axisCtl = document.querySelector('.axis-ctl');
  if (axisCtl) axisCtl.hidden = true;
  const legend = document.querySelector('.recon-caption .legend-inline');
  if (legend) legend.textContent = S.modelResult
    ? 'The completed surface was generated by an AI model and is inferred, not attested. A conservator must verify it.'
    : 'The completed surface shown while the model runs is mirrored across the axis and inferred. A conservator must verify it.';

  /* the mirror's caveat belongs to the mirror; in the generative panel it is
     stale and reads as if the model had failed */
  const note = $('#rec-note');
  if (note) { note.hidden = true; note.textContent = ''; }

  const kv = $('#rec-kv');
  if (S.modelResult) {
    kv.innerHTML = `
      <dt>Engine</dt><dd class="hot">generative</dd>
      <dt>Model</dt><dd>${S.modelModel || '—'}</dd>
      <dt>Time</dt><dd>${(S.modelSecs || 0).toFixed(1)} s</dd>
      <dt>Pieces in the record</dt><dd>${S.analysis.comps.length}</dd>`;
  } else {
    kv.innerHTML = `
      <dt>Engine</dt><dd class="hot">generative</dd>
      <dt>Model</dt><dd>free Kontext spaces</dd>
      <dt>Status</dt><dd>${S.modelBusy ? 'running' : 'not run'}</dd>`;
  }
}

function annotatedMask() {
  if (!S.mask) return null;
  let any = false;
  for (let i = 0; i < S.mask.length; i++) if (S.mask[i]) { any = true; break; }
  if (!any) return null;
  const c = Engine.makeCanvas(S.canvas.width, S.canvas.height);
  const ctx = c.getContext('2d');
  ctx.drawImage(S.canvas, 0, 0);
  const img = ctx.getImageData(0, 0, c.width, c.height);
  for (let i = 0; i < S.mask.length; i++) {
    if (!S.mask[i]) continue;
    img.data[i * 4] = img.data[i * 4] * 0.35 + 111 * 0.65;
    img.data[i * 4 + 1] = img.data[i * 4 + 1] * 0.35 + 179 * 0.65;
    img.data[i * 4 + 2] = img.data[i * 4 + 2] * 0.35 + 168 * 0.65;
  }
  ctx.putImageData(img, 0, 0);
  return c.toDataURL('image/jpeg', 0.9);
}

async function runModel() {
  const btn = $('#run-model');
  const status = $('#model-status');
  if (S.modelBusy) return;
  S.modelBusy = true;
  if (btn) btn.disabled = true;
  const t0 = performance.now();
  let stage = 'Starting...';
  const setStage = (t) => { stage = t; if (status) status.textContent = t; };
  const tick = setInterval(() => {
    if (status) status.textContent = `${stage} ${((performance.now() - t0) / 1000).toFixed(0)} s`;
  }, 1000);
  setStage('Uploading the photograph to the model...');
  try {
    let res;
    if (ModelEngine.hasKey()) {
      setStage('Sending the photograph to Gemini...');
      res = await ModelEngine.reconstruct({
        photoDataUrl: S.canvas.toDataURL('image/jpeg', 0.9),
        maskDataUrl: annotatedMask()
      });
      res.secs = (performance.now() - t0) / 1000;
    } else {
      res = await FreeEngine.complete({
        dataUrl: S.canvas.toDataURL('image/jpeg', 0.95),
        onStage: setStage,
        kind: window.__khepriKind || ($('#surface-kind') || {}).value || 'sculpture'
      });
    }
    S.modelResult = res.dataUrl;
    S.modelModel = res.model;
    S.modelSecs = res.secs;
    S.modelFailed = false;
    clearInterval(tick);
    if (status) status.textContent = `${res.model} · ${res.secs.toFixed(1)} s`;
    S.modelBusy = false;
    if (btn) btn.disabled = false;
    enterReconstruct();
  } catch (err) {
    clearInterval(tick);
    S.modelBusy = false;
    S.modelResult = null;
    S.modelFailed = true;
    if (btn) btn.disabled = false;
    const m = (err.message || String(err));
    if (status) {
      status.textContent = /quota|429|billing/i.test(m)
        ? 'Google refused the image call: this key has no image quota. The panel below shows the mirrored estimate.'
        : 'The free model is unavailable right now, so the panel shows the mirrored estimate. Press Complete with AI to try again.';
      status.title = m;
    }
    S.mode = 'mirror';
    enterReconstruct();
  }
}

/* ───────── assembly view ───────── */
function enterAssemble() {
  if (!S.analysis) return;
  const A = S.analysis;
  const tray = $('#tray');
  const board = $('#board');
  const hint = $('#board-hint');
  const log = $('#join-log');
  board.querySelectorAll('.placed').forEach(n => n.remove());
  log.innerHTML = '';
  S.placed.clear();
  $('#reveal-form').disabled = true;

  if (A.comps.length < 2) {
    tray.innerHTML = `<p class="hint" style="grid-column:1/-1">One object found in this photograph, so there is no fragment tray. The reconstruction view is where the work happens for a single piece.</p>`;
    $('#tray-count').textContent = '';
    hint.textContent = 'Single object — nothing to assemble';
    return;
  }

  $('#tray-count').textContent = `· ${A.comps.length} pieces`;
  tray.innerHTML = A.comps.map(c => {
    const thumb = cropThumb(S.canvas, c);
    return `<button class="chip" data-no="${c.no}">
      <span class="n">${String(c.no).padStart(2, '0')}</span>
      <img src="${thumb}" alt="Fragment ${c.no}">
      <span class="m">${fmt((c.area / (A.w * A.h)) * 100, 2)}% of frame</span>
    </button>`;
  }).join('');
  hint.style.display = '';

  $$('.chip', tray).forEach(chip => {
    chip.addEventListener('click', () => placeFragment(Number(chip.dataset.no)));
    chip.addEventListener('dragstart', e => e.dataTransfer.setData('text/plain', chip.dataset.no));
  });
  board.addEventListener('dragover', e => e.preventDefault());
  board.addEventListener('drop', e => {
    e.preventDefault();
    const no = Number(e.dataTransfer.getData('text/plain'));
    if (no) placeFragment(no);
  });
}

function cropThumb(src, c) {
  const size = 220;
  const canvas = Engine.makeCanvas(size, size);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#0B0A09';
  ctx.fillRect(0, 0, size, size);
  const s = Math.max(c.w, c.h);
  const dw = (c.w / s) * size * 0.94;
  const dh = (c.h / s) * size * 0.94;
  ctx.drawImage(src, c.x, c.y, c.w, c.h, (size - dw) / 2, (size - dh) / 2, dw, dh);
  return canvas.toDataURL('image/jpeg', 0.86);
}

function placeFragment(no) {
  if (S.placed.has(no)) return;
  const A = S.analysis;
  const c = A.comps.find(x => x.no === no);
  if (!c) return;
  S.placed.add(no);

  const board = $('#board');
  const b = board.getBoundingClientRect();
  const n = S.placed.size - 1;
  const cols = Math.ceil(Math.sqrt(A.comps.length));
  const slotW = 100 / cols;
  const col = n % cols, row = Math.floor(n / cols);
  const wPct = Math.min(slotW * 0.82, 34);
  const hPct = wPct * 0.92;
  const left = col * slotW + slotW * 0.09 + (c.cx / A.w - 0.5) * 4;
  const top = row * (100 / Math.ceil(A.comps.length / cols)) + 4;

  const div = document.createElement('div');
  div.className = 'placed';
  div.style.left = left + '%';
  div.style.top = top + '%';
  div.style.width = wPct + '%';
  div.style.height = hPct + '%';
  div.innerHTML = `<img src="${cropThumb(S.canvas, c)}" alt="Fragment ${no}"><span class="n">${String(no).padStart(2, '0')}</span>`;
  board.appendChild(div);

  const chip = $(`.chip[data-no="${no}"]`);
  if (chip) chip.classList.add('is-placed');

  const partner = Engine.bestPartner(A.sigs, no);
  const log = $('#join-log');
  if (partner) {
    log.innerHTML += `<div>Fragment <b>${String(no).padStart(2, '0')}</b> → best edge match <b>${String(partner.no).padStart(2, '0')}</b> · colour continuity ${Math.round(partner.sim * 100)}%</div>`;
  } else {
    log.innerHTML += `<div>Fragment <b>${String(no).padStart(2, '0')}</b> placed</div>`;
  }

  const done = S.placed.size >= A.comps.length;
  $('#reveal-form').disabled = !done;
  if (done) {
    $('#board-hint').style.display = 'none';
    board.classList.add('is-complete');
    log.innerHTML += `<div><b>All ${A.comps.length} fragments placed.</b> Reveal the complete form.</div>`;
  } else {
    $('#board-hint').style.display = 'none';
  }
}

function wireAssemble() {
  $('#reveal-form').addEventListener('click', () => { location.hash = '#/reconstruct'; });
}

/* ───────── condition report ───────── */
function openReport() {
  if (!S.recon) return;
  const A = S.analysis;
  const type = $('#obj-type').value;
  const material = $('#obj-material').value;
  const date = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  const ref = 'KHP-' + String(Math.abs(hashCode(S.sourceName + A.w + A.h))).slice(0, 6);

  $('#report-sheet').innerHTML = `
    <h1>Condition &amp; reconstruction report</h1>
    <p class="small" style="color:#6B5B45;margin:0">Reference ${ref} · ${date} · Khepri prototype, team NOVA</p>
    <h2>Object</h2>
    <table>
      <tr><td>Type</td><td>${type}</td></tr>
      <tr><td>Material</td><td>${material}</td></tr>
      <tr><td>Source</td><td>${S.sourceKind === 'example' ? 'Prepared example' : 'Field photograph'}</td></tr>
      <tr><td>Image</td><td>${A.w} × ${A.h} px</td></tr>
    </table>
    <h2>Measured condition</h2>
    <table>
      <tr><td>Pieces detected</td><td>${A.comps.length}</td></tr>
      <tr><td>Object area in frame</td><td>${fmt(A.fgFrac * 100)}%</td></tr>
      <tr><td>Fracture pixels</td><td>${A.edgeCount.toLocaleString()}</td></tr>
      <tr><td>Symmetry axis</td><td>${Math.round((A.axis.x / A.w) * 100)}% from left</td></tr>
      <tr><td>Inferred area</td><td>${fmt(S.recon.pct * 100)}%</td></tr>
      <tr><td>Engine</td><td>${S.recon.used === 'patch' ? 'repetition' : 'symmetry'}</td></tr>
    </table>
    <h2>Reconstruction</h2>
    <img src="${S.recon.canvas.toDataURL('image/jpeg', 0.9)}" alt="Reconstruction">
    <div class="note"><strong>Status of this image:</strong> surfaces completed by the tool are inferred from surviving geometry only. They carry no evidence of what was actually there. This report is a planning document and must be verified by a conservator before any physical treatment.</div>`;
  $('#report-modal').hidden = false;
}

function hashCode(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) { h = ((h << 5) - h + s.charCodeAt(i)) | 0; }
  return h;
}

/* ───────── boot ───────── */
function boot() {
  renderCases();
  wireStudio();
  wireAnalyse();
  wireReconstruct();
  wireAssemble();
  window.addEventListener('hashchange', route);
  route();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();
